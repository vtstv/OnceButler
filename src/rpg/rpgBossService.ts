// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Co-op Server Raid Boss Service
// Licensed under MIT License

import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  TextChannel,
  type ButtonInteraction,
  type Client,
} from 'discord.js';
import { getDb } from '../database/db.js';
import { addBalance, addRpgXp, addShards, getWallet, logTransaction } from '../database/repositories/economyRepo.js';
import { addToInventory, getCombatStats } from '../database/repositories/inventoryRepo.js';
import { getMemberStats, upsertMemberStats } from '../database/repositories/memberStatsRepo.js';
import { getGuildSettings, updateGuildSettings, type GuildSettings } from '../database/repositories/settingsRepo.js';
import type { Locale } from '../utils/i18n.js';
import { randomInt } from '../utils/random.js';
import { unlockAchievement } from './rpgAchievements.js';
import { getActiveModifiers } from './rpgClassesPets.js';
import { rollBossClassWeaponDrops, type BossClassWeaponDropAward } from './rpgClassWeapons.js';
import { pickRandomLootItem } from './rpgCombat.js';
import { recordRpgEvent } from './rpgFeedRepo.js';
import { getCurrencyEmoji, localizeRpgItemName, resolveEconomyLocale, resolveNonHubChannelId, tRpg } from './rpgFormat.js';
import { getRpgItemEmojiString, stripLeadingEmoji } from './rpgItemEmojis.js';
import { incrementQuestProgress } from './rpgQuestsService.js';

const BOSS_NAME_KEYS = [
  'rpg.boss.name0',
  'rpg.boss.name1',
  'rpg.boss.name2',
  'rpg.boss.name3',
  'rpg.boss.name4',
];

const BOSS_DURATION_MS = 6 * 60 * 60 * 1000;
const activeSpawns = new Set<string>();

export interface BossRow {
  id: number;
  guild_id: string;
  channel_id: string;
  message_id: string;
  name: string;
  max_hp: number;
  current_hp: number;
  reward_pool: number;
  status: 'active' | 'defeated' | 'expired' | 'cancelled';
  spawned_at: number;
  ends_at: number;
  ended_at?: number | null;
  message_sync_failed?: number;
  discord_close_synced?: number;
}

export interface BossDamager {
  user_id: string;
  damage: number;
  hits?: number;
}

function hpBar(cur: number, max: number): string {
  const ratio = max > 0 ? Math.max(0, Math.min(1, cur / max)) : 0;
  const filled = Math.round(ratio * 12);
  return `${'█'.repeat(filled)}${'░'.repeat(12 - filled)} ${Math.round(ratio * 100)}%`;
}

/**
 * Exact largest-remainder (Hamilton) apportionment of the announced reward pool.
 * Policy: sum of coin payouts ALWAYS equals exactly `rewardPool` (no phantom bonus coins).
 * Ties in fractional remainder break by higher damage, then ascending user_id.
 */
export function distributeBossRewardPool(
  participants: Array<{ user_id: string; damage: number }>,
  rewardPool: number
): Array<{ user_id: string; damage: number; share: number }> {
  const pool = Math.max(0, Math.floor(rewardPool));
  const valid = participants.filter((p) => p.damage > 0);
  if (valid.length === 0 || pool === 0) {
    return participants.map((p) => ({ ...p, share: 0 }));
  }

  // Anti-monopoly share cap (redistributed proportionally to remaining raiders):
  //   1 player -> 100%, 2 players -> max 70%, 3+ players -> max 50%
  const maxPct = valid.length >= 3 ? 0.5 : valid.length === 2 ? 0.7 : 1;
  const cap = maxPct < 1 ? Math.max(Math.ceil(pool / valid.length), Math.floor(pool * maxPct)) : pool;

  const fixedShares = new Map<string, number>();
  let remainingPool = pool;
  let open = [...valid];

  while (open.length > 0 && maxPct < 1) {
    const openDmg = open.reduce((sum, p) => sum + p.damage, 0);
    if (openDmg <= 0) break;
    const overflowing = open.filter((p) => (p.damage * remainingPool) / openDmg > cap + 1e-9);
    if (overflowing.length === 0) break;
    for (const p of overflowing) {
      fixedShares.set(p.user_id, cap);
      remainingPool -= cap;
    }
    const overflowIds = new Set(overflowing.map((p) => p.user_id));
    open = open.filter((p) => !overflowIds.has(p.user_id));
  }

  if (open.length > 0 && remainingPool > 0) {
    const openDmg = open.reduce((sum, p) => sum + p.damage, 0);
    const allocations = open.map((p) => {
      const exact = (p.damage * remainingPool) / openDmg;
      const base = Math.floor(exact);
      return {
        user_id: p.user_id,
        damage: p.damage,
        base,
        remainder: exact - base,
      };
    });

    const distributed = allocations.reduce((sum, a) => sum + a.base, 0);
    let remaining = remainingPool - distributed;

    const byRemainder = [...allocations].sort((a, b) => {
      if (Math.abs(b.remainder - a.remainder) > 1e-12) return b.remainder - a.remainder;
      if (b.damage !== a.damage) return b.damage - a.damage;
      return a.user_id.localeCompare(b.user_id);
    });

    for (let i = 0; i < byRemainder.length && remaining > 0; i++) {
      const rec = allocations.find((a) => a.user_id === byRemainder[i].user_id);
      if (rec) {
        rec.base += 1;
        remaining -= 1;
      }
    }

    for (const a of allocations) {
      fixedShares.set(a.user_id, a.base);
    }
  }

  return valid.map((p) => ({
    user_id: p.user_id,
    damage: p.damage,
    share: fixedShares.get(p.user_id) ?? 0,
  }));
}

export function expireDueBosses(guildId?: string, nowMs: number = Date.now()): BossRow[] {
  const db = getDb();
  const tx = db.transaction(() => {
    const due = guildId
      ? (db
          .prepare(`SELECT * FROM rpg_raid_bosses WHERE guild_id = ? AND status = 'active' AND ends_at <= ?`)
          .all(guildId, nowMs) as BossRow[])
      : (db
          .prepare(`SELECT * FROM rpg_raid_bosses WHERE status = 'active' AND ends_at <= ?`)
          .all(nowMs) as BossRow[]);

    if (due.length === 0) return [] as BossRow[];

    const stmt = db.prepare(
      `UPDATE rpg_raid_bosses SET status = 'expired', ended_at = ? WHERE id = ? AND status = 'active'`
    );
    const closed: BossRow[] = [];
    for (const row of due) {
      const res = stmt.run(nowMs, row.id);
      if (res.changes === 1) {
        closed.push({ ...row, status: 'expired', ended_at: nowMs });
      }
    }
    return closed;
  });

  return tx.immediate();
}

export function getPendingBossCloseSyncs(guildId: string, limit = 5): BossRow[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT * FROM rpg_raid_bosses
       WHERE guild_id = ?
         AND status IN ('expired', 'defeated', 'cancelled')
         AND COALESCE(discord_close_synced, 0) = 0
         AND channel_id IS NOT NULL
         AND message_id IS NOT NULL
         AND TRIM(message_id) != ''
       ORDER BY id DESC
       LIMIT ?`
    )
    .all(guildId, limit) as BossRow[];
}

export function getActiveBoss(guildId: string, nowMs: number = Date.now()): BossRow | null {
  expireDueBosses(guildId, nowMs);
  const db = getDb();
  return (
    (db
      .prepare(
        `SELECT * FROM rpg_raid_bosses WHERE guild_id = ? AND status = 'active' AND ends_at > ? ORDER BY id DESC LIMIT 1`
      )
      .get(guildId, nowMs) as BossRow | undefined) ?? null
  );
}

export function getBossById(bossId: number, guildId?: string): BossRow | null {
  const db = getDb();
  const row = guildId
    ? (db.prepare(`SELECT * FROM rpg_raid_bosses WHERE id = ? AND guild_id = ?`).get(bossId, guildId) as BossRow | undefined)
    : (db.prepare(`SELECT * FROM rpg_raid_bosses WHERE id = ?`).get(bossId) as BossRow | undefined);
  return row ?? null;
}

export function buildBossMessagePayload(
  boss: Pick<BossRow, 'id' | 'name' | 'max_hp' | 'current_hp' | 'reward_pool' | 'status' | 'ends_at' | 'ended_at'>,
  topDamagers: BossDamager[],
  settings: GuildSettings,
  locale: Locale,
  nowMs: number = Date.now()
): { embeds: EmbedBuilder[]; components: ActionRowBuilder<ButtonBuilder>[] } {
  const emoji = getCurrencyEmoji(settings);
  const isExpired = boss.status === 'expired' || (boss.status === 'active' && nowMs >= boss.ends_at);
  const isDefeated = boss.status === 'defeated';
  const isClosed = isDefeated || isExpired || boss.status === 'cancelled';

  const color = isDefeated ? 0x10B981 : isExpired || boss.status === 'cancelled' ? 0x6B7280 : 0xDC2626;
  const title = isDefeated
    ? `🏆 ${boss.name} ${tRpg(locale, 'rpg.boss.defeatedBadge')}`
    : isExpired
      ? `⌛ ${boss.name} ${tRpg(locale, 'rpg.boss.expiredBadge')}`
      : tRpg(locale, 'rpg.boss.spawnTitle', { name: boss.name });

  const endTs = Math.floor((isClosed ? (boss.ended_at ?? boss.ends_at) : boss.ends_at) / 1000);
  const timeLine = isClosed
    ? `⏱️ ${tRpg(locale, 'rpg.boss.endedLabel')}: <t:${endTs}:R>`
    : `⏱️ <t:${endTs}:R>`;

  const board =
    topDamagers.length > 0
      ? `\n\n**${tRpg(locale, 'rpg.boss.topDamageLabel')}**\n` +
        topDamagers.map((d, i) => `${i + 1}. <@${d.user_id}> — **${d.damage}**`).join('\n')
      : '';

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(
      `❤️ **HP:** \`${hpBar(boss.current_hp, boss.max_hp)}\` (${boss.current_hp}/${boss.max_hp})\n` +
      `💰 **${tRpg(locale, 'rpg.boss.poolLabel')}:** **${boss.reward_pool.toLocaleString()}** ${emoji}\n` +
      `${timeLine}${board}`
    );

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`rpg_boss:hit:${boss.id}`)
      .setLabel(tRpg(locale, 'rpg.boss.strikeBtn'))
      .setEmoji('⚔️')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(isClosed),
    new ButtonBuilder()
      .setCustomId(`rpg_boss:heavy:${boss.id}`)
      .setLabel(tRpg(locale, 'rpg.boss.heavyBtn'))
      .setEmoji('💥')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(isClosed)
  );

  return { embeds: [embed], components: [row] };
}

function isDiscordNotFoundError(err: any): boolean {
  const code = err?.code;
  const status = err?.status;
  return code === 10008 || code === 10003 || status === 404;
}

export async function syncBossDiscordMessage(
  client: Client,
  bossId: number,
  settingsOverride?: GuildSettings
): Promise<{ ok: boolean; deleted?: boolean; error?: string }> {
  const boss = getBossById(bossId);
  if (!boss) return { ok: false, error: 'Boss not found' };
  if (!boss.channel_id || !boss.message_id) return { ok: false, error: 'No message linked' };

  const guild = client.guilds.cache.get(boss.guild_id);
  if (!guild) return { ok: false, error: 'Guild not found' };
  const isClosed = boss.status !== 'active';
  const channel = guild.channels.cache.get(boss.channel_id);
  if (!channel || !(channel instanceof TextChannel)) {
    if (isClosed) {
      getDb().prepare(`UPDATE rpg_raid_bosses SET message_sync_failed = 1, discord_close_synced = 1 WHERE id = ?`).run(bossId);
    } else {
      getDb().prepare(`UPDATE rpg_raid_bosses SET message_sync_failed = 1 WHERE id = ?`).run(bossId);
    }
    return { ok: false, deleted: true, error: 'Channel not found' };
  }

  try {
    const msg = await channel.messages.fetch(boss.message_id);
    const settings = settingsOverride ?? getGuildSettings(boss.guild_id);
    const locale = resolveEconomyLocale(settings, guild.preferredLocale);
    const topDamagers = getBossLeaderboard(bossId, 5);
    const payload = buildBossMessagePayload(boss, topDamagers, settings, locale);
    await msg.edit(payload);
    if (isClosed) {
      getDb().prepare(`UPDATE rpg_raid_bosses SET message_sync_failed = 0, discord_close_synced = 1 WHERE id = ?`).run(bossId);
    } else {
      getDb().prepare(`UPDATE rpg_raid_bosses SET message_sync_failed = 0 WHERE id = ?`).run(bossId);
    }
    return { ok: true };
  } catch (err: any) {
    const deleted = isDiscordNotFoundError(err);
    if (isClosed && deleted) {
      getDb().prepare(`UPDATE rpg_raid_bosses SET message_sync_failed = 1, discord_close_synced = 1 WHERE id = ?`).run(bossId);
    } else {
      getDb().prepare(`UPDATE rpg_raid_bosses SET message_sync_failed = 1 WHERE id = ?`).run(bossId);
    }
    return { ok: false, deleted, error: err?.message ?? 'Failed to edit Discord boss message' };
  }
}

export async function spawnRaidBoss(
  client: Client,
  guildId: string,
  channelOverride?: string | null,
  nowMs: number = Date.now()
): Promise<{ ok: boolean; bossId?: number; error?: string }> {
  if (activeSpawns.has(guildId)) {
    return { ok: false, error: 'Boss spawn already in progress.' };
  }

  activeSpawns.add(guildId);
  try {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) return { ok: false, error: 'Guild not found' };
    const settings = getGuildSettings(guildId);
    if (!settings.enableEconomy || !settings.economyEnableBoss) {
      return { ok: false, error: 'Raid bosses are disabled.' };
    }
    if (getActiveBoss(guildId, nowMs)) {
      return { ok: false, error: 'An active raid boss already exists.' };
    }

    const rawChannelId = channelOverride || settings.economyBossChannelId;
    if (rawChannelId && settings.economyHubChannelId && rawChannelId === settings.economyHubChannelId) {
      return { ok: false, error: 'Boss channel cannot be the RPG hub channel.' };
    }
    const channelId = resolveNonHubChannelId(rawChannelId, settings.economyHubChannelId);
    if (!channelId) return { ok: false, error: 'No boss channel configured.' };
    const channel = guild.channels.cache.get(channelId);
    if (!channel || !(channel instanceof TextChannel)) return { ok: false, error: 'Invalid text channel.' };

    const locale = resolveEconomyLocale(settings, guild.preferredLocale);
    const nameKey = BOSS_NAME_KEYS[randomInt(0, BOSS_NAME_KEYS.length - 1)];
    const name = tRpg(locale, nameKey);
    const maxHp = Math.max(200, settings.economyBossBaseHp ?? 1200);
    const rewardPool = Math.max(100, settings.economyBossRewardPool ?? 1500);
    const endsAt = nowMs + BOSS_DURATION_MS;

    // 1. Send placeholder post outside any DB transaction
    const previewPayload = buildBossMessagePayload(
      { id: 0, name, max_hp: maxHp, current_hp: maxHp, reward_pool: rewardPool, status: 'active', ends_at: endsAt },
      [],
      settings,
      locale,
      nowMs
    );
    let msg: Awaited<ReturnType<TextChannel['send']>>;
    try {
      msg = await channel.send({ embeds: previewPayload.embeds });
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Failed to post boss message.' };
    }

    // 2. Atomically insert active boss row (guarded by partial unique index)
    const db = getDb();
    let bossId = 0;
    try {
      const insertTx = db.transaction(() => {
        const due = db
          .prepare(`SELECT id FROM rpg_raid_bosses WHERE guild_id = ? AND status = 'active' AND ends_at <= ?`)
          .all(guildId, nowMs) as Array<{ id: number }>;
        for (const r of due) {
          db.prepare(`UPDATE rpg_raid_bosses SET status = 'expired', ended_at = ? WHERE id = ? AND status = 'active'`).run(
            nowMs,
            r.id
          );
        }
        const existing = db
          .prepare(`SELECT id FROM rpg_raid_bosses WHERE guild_id = ? AND status = 'active' AND ends_at > ? LIMIT 1`)
          .get(guildId, nowMs);
        if (existing) return 0;

        const res = db
          .prepare(
            `INSERT INTO rpg_raid_bosses (guild_id, channel_id, message_id, name, max_hp, current_hp, reward_pool, status, spawned_at, ends_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`
          )
          .run(guildId, channel.id, msg.id, name, maxHp, maxHp, rewardPool, nowMs, endsAt);
        return Number(res.lastInsertRowid);
      });
      bossId = insertTx.immediate();
    } catch (err: any) {
      await msg.delete().catch(() => {});
      return { ok: false, error: err?.message ?? 'Active boss already exists.' };
    }

    if (!bossId) {
      await msg.delete().catch(() => {});
      return { ok: false, error: 'An active raid boss already exists.' };
    }

    // 3. Attach interactive buttons carrying the concrete bossId; roll back if edit fails
    const livePayload = buildBossMessagePayload(
      { id: bossId, name, max_hp: maxHp, current_hp: maxHp, reward_pool: rewardPool, status: 'active', ends_at: endsAt },
      [],
      settings,
      locale,
      nowMs
    );
    try {
      await msg.edit(livePayload);
    } catch (err: any) {
      db.prepare(`UPDATE rpg_raid_bosses SET status = 'cancelled', ended_at = ? WHERE id = ?`).run(nowMs, bossId);
      await msg.delete().catch(() => {});
      return { ok: false, error: err?.message ?? 'Failed to attach raid boss controls.' };
    }

    updateGuildSettings(guildId, { economyLastBossAt: nowMs });
    // Record in the web RPG feed without duplicating the Discord boss post in the log channel
    recordRpgEvent({
      guildId,
      eventType: 'boss_spawn',
      summary: name,
      meta: { bossId, bossName: name, maxHp, rewardPool, channelId: channel.id, skipDiscordLog: true },
    });
    return { ok: true, bossId };
  } finally {
    activeSpawns.delete(guildId);
  }
}

export type BossHitError =
  | 'disabled'
  | 'no_boss'
  | 'expired'
  | 'defeated'
  | 'cooldown'
  | 'no_energy';

export interface BossHitResult {
  ok: boolean;
  error?: BossHitError;
  retryAfterMs?: number;
  requiredEnergy?: number;
  activeBossId?: number | null;
  damage?: number;
  rawDamage?: number;
  overkill?: number;
  crit?: boolean;
  energySpent?: number;
  bossId?: number;
  bossName?: string;
  newHp?: number;
  maxHp?: number;
  endsAt?: number;
  rewardPool?: number;
  defeated?: boolean;
  status?: 'active' | 'defeated' | 'expired';
  topDamagers?: Array<{ user_id: string; damage: number; hits?: number }>;
  payouts?: Array<{ user_id: string; damage: number; share: number }>;
  classWeaponDrops?: BossClassWeaponDropAward[];
}

export function getBossLeaderboard(bossId: number, limit = 10): Array<{ user_id: string; damage: number; hits: number }> {
  const db = getDb();
  return db
    .prepare(`SELECT user_id, damage, hits FROM rpg_raid_damage WHERE boss_id = ? ORDER BY damage DESC, user_id ASC LIMIT ?`)
    .all(bossId, limit) as Array<{ user_id: string; damage: number; hits: number }>;
}

export function getPlayerBossDamage(bossId: number, userId: string): { damage: number; hits: number; lastHitAt: number } {
  const db = getDb();
  const row = db
    .prepare(`SELECT damage, hits, last_hit_at FROM rpg_raid_damage WHERE boss_id = ? AND user_id = ?`)
    .get(bossId, userId) as { damage: number; hits: number; last_hit_at: number } | undefined;
  return { damage: row?.damage ?? 0, hits: row?.hits ?? 0, lastHitAt: row?.last_hit_at ?? 0 };
}

export function executeBossHit(
  guildId: string,
  userId: string,
  mode: 'hit' | 'heavy',
  settings: GuildSettings,
  explicitBossId?: number,
  nowMs: number = Date.now()
): BossHitResult {
  if (!settings.enableEconomy || !settings.economyEnableRpg || !settings.economyEnableBoss) {
    return { ok: false, error: 'disabled' };
  }

  const db = getDb();
  const cdMs = Math.max(5, settings.economyBossHitCooldownSec ?? 30) * 1000;
  const baseCost = Math.max(1, settings.economyBossEnergyCost ?? 10);
  const cost = mode === 'heavy' ? Math.round(baseCost * 1.8) : baseCost;

  const tx = db.transaction((): BossHitResult => {
    const activeRow = db
      .prepare(
        `SELECT id, ends_at FROM rpg_raid_bosses WHERE guild_id = ? AND status = 'active' ORDER BY id DESC LIMIT 1`
      )
      .get(guildId) as { id: number; ends_at: number } | undefined;

    let activeBossId: number | null = activeRow?.id ?? null;
    if (activeRow && nowMs >= activeRow.ends_at) {
      db.prepare(`UPDATE rpg_raid_bosses SET status = 'expired', ended_at = ? WHERE id = ? AND status = 'active'`).run(
        nowMs,
        activeRow.id
      );
      activeBossId = null;
    }

    const boss = explicitBossId
      ? (db
          .prepare(`SELECT * FROM rpg_raid_bosses WHERE id = ? AND guild_id = ?`)
          .get(explicitBossId, guildId) as BossRow | undefined)
      : activeBossId
        ? (db
            .prepare(`SELECT * FROM rpg_raid_bosses WHERE id = ? AND guild_id = ?`)
            .get(activeBossId, guildId) as BossRow | undefined)
        : undefined;

    if (!boss) {
      return { ok: false, error: 'no_boss', activeBossId };
    }

    if (boss.status === 'defeated') {
      return { ok: false, error: 'defeated', bossId: boss.id, activeBossId };
    }

    if (boss.status === 'expired' || (boss.status === 'active' && nowMs >= boss.ends_at)) {
      if (boss.status === 'active') {
        db.prepare(`UPDATE rpg_raid_bosses SET status = 'expired', ended_at = ? WHERE id = ? AND status = 'active'`).run(
          nowMs,
          boss.id
        );
      }
      return {
        ok: false,
        error: 'expired',
        bossId: boss.id,
        activeBossId: activeBossId === boss.id ? null : activeBossId,
      };
    }

    if (boss.status !== 'active' || boss.current_hp <= 0) {
      return { ok: false, error: 'no_boss', bossId: boss.id, activeBossId };
    }

    const bossId = boss.id;
    const prev = db
      .prepare(`SELECT last_hit_at FROM rpg_raid_damage WHERE boss_id = ? AND user_id = ?`)
      .get(bossId, userId) as { last_hit_at: number } | undefined;
    if (prev && nowMs < prev.last_hit_at + cdMs) {
      return { ok: false, error: 'cooldown', bossId, retryAfterMs: prev.last_hit_at + cdMs - nowMs };
    }

    const stats = getMemberStats(guildId, userId);
    if (stats.energy < cost) {
      return { ok: false, error: 'no_energy', bossId, requiredEnergy: cost };
    }

    const wallet = getWallet(guildId, userId);
    const combat = getCombatStats(guildId, userId);
    const mods = getActiveModifiers(guildId, userId);
    const crit = randomInt(1, 100) <= Math.min(80, 10 + combat.critChanceBonus + mods.critBonus);
    const rawFloat =
      (28 + (wallet.rpgLevel - 1) * 5 + combat.attackBonus * 1.6) *
      mods.atkMult *
      mods.bossDmgMult *
      (mode === 'heavy' ? 1.75 : 1) *
      (crit ? 1.45 : 1);
    const rawDamage = Math.max(5, Math.round(rawFloat + randomInt(0, 18)));
    // Cap applied damage to remaining HP so overkill never inflates total damage or reward share
    const damage = Math.min(rawDamage, boss.current_hp);
    const overkill = Math.max(0, rawDamage - damage);
    const newHp = Math.max(0, boss.current_hp - damage);

    // Deduct energy inside the same transaction as the accepted hit
    stats.energy = Math.max(0, stats.energy - cost);
    upsertMemberStats(stats);

    db.prepare(
      `INSERT INTO rpg_raid_damage (boss_id, user_id, damage, hits, last_hit_at)
       VALUES (?, ?, ?, 1, ?)
       ON CONFLICT(boss_id, user_id) DO UPDATE SET
         damage = damage + excluded.damage,
         hits = hits + 1,
         last_hit_at = excluded.last_hit_at`
    ).run(bossId, userId, damage, nowMs);

    db.prepare(`UPDATE rpg_raid_bosses SET current_hp = ? WHERE id = ?`).run(newHp, bossId);

    // Quest progress updated inside the same transaction (only when hit is accepted)
    incrementQuestProgress(guildId, userId, 'boss', 1, settings, nowMs);

    const topDamagers = db
      .prepare(
        `SELECT user_id, damage, hits FROM rpg_raid_damage WHERE boss_id = ? ORDER BY damage DESC, user_id ASC LIMIT 5`
      )
      .all(bossId) as Array<{ user_id: string; damage: number; hits: number }>;

    let defeated = false;
    let payouts: Array<{ user_id: string; damage: number; share: number }> | undefined;
    let classWeaponDrops: BossClassWeaponDropAward[] | undefined;

    if (newHp <= 0) {
      const closed = db
        .prepare(`UPDATE rpg_raid_bosses SET status = 'defeated', ended_at = ? WHERE id = ? AND status = 'active'`)
        .run(nowMs, bossId);
      if (closed.changes === 1) {
        defeated = true;
        const allDmg = db
          .prepare(`SELECT user_id, damage FROM rpg_raid_damage WHERE boss_id = ? ORDER BY damage DESC, user_id ASC`)
          .all(bossId) as Array<{ user_id: string; damage: number }>;
        payouts = distributeBossRewardPool(allDmg, boss.reward_pool);

        const regularLootTopN = Math.max(0, Math.min(10, settings.economyBossLootTopN ?? 3));
        const regularLootChance = Math.max(0, Math.min(100, settings.economyBossLootChance ?? 100));
        const regularLootTier = settings.economyBossLootTier ?? 'hard';

        for (let i = 0; i < payouts.length; i++) {
          const p = payouts[i];
          if (p.share > 0) {
            addBalance(guildId, p.user_id, p.share);
            logTransaction(guildId, p.user_id, 'boss', p.share, `Raid boss ${boss.name} reward`);
          }
          addRpgXp(guildId, p.user_id, i < 3 ? 120 : 60);
          addShards(guildId, p.user_id, i < 3 ? 5 : 2);
          unlockAchievement(guildId, p.user_id, 'boss_slayer');
          if (i < regularLootTopN && randomInt(1, 100) <= regularLootChance) {
            const loot = pickRandomLootItem(guildId, regularLootTier, settings.economyLootWeightsJson);
            if (loot) addToInventory(guildId, p.user_id, loot.id, 1);
          }
        }

        // Configurable class weapon drops from raid boss
        classWeaponDrops = rollBossClassWeaponDrops({
          enabled: settings.economyBossClassWeaponEnabled !== false,
          chancePct: settings.economyBossClassWeaponChance ?? 8,
          mode: settings.economyBossClassWeaponMode ?? 'top_n_random',
          topN: settings.economyBossClassWeaponTopN ?? 3,
          minDmgPct: settings.economyBossClassWeaponMinDmgPct ?? 5,
          participants: allDmg,
          getPlayerClass: (uid) => getWallet(guildId, uid).rpgClass,
        });
        for (const drop of classWeaponDrops) {
          addToInventory(guildId, drop.user_id, drop.itemId, 1);
          recordRpgEvent({
            guildId,
            eventType: 'boss_class_drop',
            actorId: drop.user_id,
            summary: drop.itemName,
            meta: {
              bossName: boss.name,
              itemId: drop.itemId,
              itemName: drop.itemName,
              requiredClass: drop.requiredClass,
              weaponPerk: drop.weaponPerk,
            },
          });
        }

        recordRpgEvent({
          guildId,
          eventType: 'boss_defeat',
          actorId: userId,
          summary: boss.name,
          meta: {
            bossName: boss.name,
            rewardPool: boss.reward_pool,
            participants: payouts.length,
            classWeaponDrops: classWeaponDrops.map((d) => ({
              userId: d.user_id,
              itemName: d.itemName,
              requiredClass: d.requiredClass,
            })),
          },
        });
      }
    }

    return {
      ok: true,
      bossId,
      bossName: boss.name,
      damage,
      rawDamage,
      overkill,
      crit,
      energySpent: cost,
      newHp,
      maxHp: boss.max_hp,
      endsAt: boss.ends_at,
      rewardPool: boss.reward_pool,
      defeated,
      status: defeated ? 'defeated' : 'active',
      topDamagers,
      payouts,
      classWeaponDrops,
    };
  });

  return tx.immediate();
}

export async function handleBossInteraction(interaction: ButtonInteraction): Promise<void> {
  if (!interaction.guild) return;
  const [, mode, rawId] = interaction.customId.split(':');
  const bossId = Number.parseInt(rawId ?? '', 10);
  if (!Number.isInteger(bossId) || bossId <= 0) return;

  const guild = interaction.guild;
  const settings = getGuildSettings(guild.id);
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);

  const result = executeBossHit(
    guild.id,
    interaction.user.id,
    mode === 'heavy' ? 'heavy' : 'hit',
    settings,
    bossId
  );

  if (!result.ok) {
    // If boss is closed (expired/defeated), refresh the clicked message to disable its buttons
    if (result.error === 'expired' || result.error === 'defeated') {
      const bossRow = getBossById(bossId, guild.id);
      if (bossRow) {
        const payload = buildBossMessagePayload(bossRow, getBossLeaderboard(bossId, 5), settings, locale);
        await interaction.update(payload).then(() => {
          getDb().prepare(`UPDATE rpg_raid_bosses SET message_sync_failed = 0, discord_close_synced = 1 WHERE id = ?`).run(bossId);
        }).catch(() => {});
        const msg =
          result.error === 'expired' ? tRpg(locale, 'rpg.boss.expired') : tRpg(locale, 'rpg.boss.defeated');
        await interaction.followUp({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
        return;
      }
    }

    const msg =
      result.error === 'cooldown'
        ? tRpg(locale, 'rpg.boss.cooldown', { ts: Math.ceil((Date.now() + (result.retryAfterMs ?? 0)) / 1000) })
        : result.error === 'no_energy'
          ? tRpg(locale, 'rpg.boss.noEnergy', { energy: result.requiredEnergy ?? 0 })
          : result.error === 'expired'
            ? tRpg(locale, 'rpg.boss.expired')
            : result.error === 'defeated'
              ? tRpg(locale, 'rpg.boss.defeated')
              : result.activeBossId && result.activeBossId !== bossId
                ? tRpg(locale, 'rpg.boss.stale')
                : tRpg(locale, 'rpg.boss.inactive');
    await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
    return;
  }

  const updatedRow = getBossById(bossId, guild.id);
  if (updatedRow) {
    const payload = buildBossMessagePayload(updatedRow, result.topDamagers ?? [], settings, locale);
    await interaction.update(payload).then(() => {
      if (updatedRow.status !== 'active') {
        getDb().prepare(`UPDATE rpg_raid_bosses SET message_sync_failed = 0, discord_close_synced = 1 WHERE id = ?`).run(bossId);
      }
    }).catch(() => {});
  }
  const dropLines =
    result.classWeaponDrops && result.classWeaponDrops.length > 0
      ? `\n${result.classWeaponDrops
          .map((d) =>
            tRpg(locale, 'rpg.boss.classWeaponDrop', {
              user: `<@${d.user_id}>`,
              item: `${getRpgItemEmojiString(d.itemName)} ${stripLeadingEmoji(localizeRpgItemName(d.itemName, locale))}`,
              cls: tRpg(locale, `rpg.class.${d.requiredClass}.label`),
            })
          )
          .join('\n')}`
      : '';
  await interaction
    .followUp({
      content: `${result.crit ? '💥 **CRIT!** ' : '⚔️ '}${tRpg(locale, 'rpg.boss.hitReply', {
        damage: result.damage ?? 0,
        name: result.bossName ?? '',
        energy: result.energySpent ?? 0,
      })}${dropLines}`,
      flags: MessageFlags.Ephemeral,
    })
    .catch(() => {});
}
