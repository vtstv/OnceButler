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
import { randomInt } from '../utils/random.js';
import { unlockAchievement } from './rpgAchievements.js';
import { getActiveModifiers } from './rpgClassesPets.js';
import { pickRandomLootItem } from './rpgCombat.js';
import { getCurrencyEmoji, localizeRpgItemName, resolveEconomyLocale, tRpg } from './rpgFormat.js';
import { incrementQuestProgress } from './rpgQuestsService.js';
import { recordRpgEvent } from './rpgFeedRepo.js';

const BOSS_NAME_KEYS = [
  'rpg.boss.name0',
  'rpg.boss.name1',
  'rpg.boss.name2',
  'rpg.boss.name3',
  'rpg.boss.name4',
];

function hpBar(cur: number, max: number): string {
  const ratio = max > 0 ? Math.max(0, Math.min(1, cur / max)) : 0;
  const filled = Math.round(ratio * 12);
  return `${'█'.repeat(filled)}${'░'.repeat(12 - filled)} ${Math.round(ratio * 100)}%`;
}

export function getActiveBoss(guildId: string): any | null {
  const db = getDb();
  return db.prepare(`SELECT * FROM rpg_raid_bosses WHERE guild_id = ? AND status = 'active' ORDER BY id DESC LIMIT 1`).get(guildId) ?? null;
}

export async function spawnRaidBoss(
  client: Client,
  guildId: string,
  channelOverride?: string | null
): Promise<{ ok: boolean; bossId?: number; error?: string }> {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return { ok: false, error: 'Guild not found' };
  const settings = getGuildSettings(guildId);
  if (!settings.enableEconomy || !settings.economyEnableBoss) return { ok: false, error: 'Raid bosses are disabled.' };
  const channelId = channelOverride || settings.economyBossChannelId || settings.economyHubChannelId;
  if (!channelId) return { ok: false, error: 'No boss channel configured.' };
  const channel = guild.channels.cache.get(channelId);
  if (!channel || !(channel instanceof TextChannel)) return { ok: false, error: 'Invalid text channel.' };

  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const nameKey = BOSS_NAME_KEYS[randomInt(0, BOSS_NAME_KEYS.length - 1)];
  const name = tRpg(locale, nameKey);
  const maxHp = Math.max(200, settings.economyBossBaseHp ?? 1200);
  const rewardPool = Math.max(100, settings.economyBossRewardPool ?? 1500);
  const now = Date.now();
  const endsAt = now + 6 * 60 * 60 * 1000;

  const embed = new EmbedBuilder()
    .setColor(0xDC2626)
    .setTitle(tRpg(locale, 'rpg.boss.spawnTitle', { name }))
    .setDescription(
      `❤️ **HP:** \`${hpBar(maxHp, maxHp)}\` (${maxHp}/${maxHp})\n` +
      `💰 **${tRpg(locale, 'rpg.boss.poolLabel')}:** **${rewardPool.toLocaleString()}** ${emoji}\n` +
      `⏱️ <t:${Math.floor(endsAt / 1000)}:R>`
    );

  const msg = await channel.send({ embeds: [embed] });
  const db = getDb();
  const res = db.prepare(`
    INSERT INTO rpg_raid_bosses (guild_id, channel_id, message_id, name, max_hp, current_hp, reward_pool, status, spawned_at, ends_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
  `).run(guildId, channel.id, msg.id, name, maxHp, maxHp, rewardPool, now, endsAt);
  const bossId = Number(res.lastInsertRowid);

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`rpg_boss:hit:${bossId}`).setLabel(tRpg(locale, 'rpg.boss.strikeBtn')).setEmoji('⚔️').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`rpg_boss:heavy:${bossId}`).setLabel(tRpg(locale, 'rpg.boss.heavyBtn')).setEmoji('💥').setStyle(ButtonStyle.Primary)
  );
  await msg.edit({ embeds: [embed], components: [row] }).catch(() => {});
  updateGuildSettings(guildId, { economyLastBossAt: now });
  return { ok: true, bossId };
}

export interface BossHitResult {
  ok: boolean;
  error?: 'disabled' | 'no_boss' | 'cooldown' | 'no_energy';
  retryAfterMs?: number;
  requiredEnergy?: number;
  damage?: number;
  crit?: boolean;
  energySpent?: number;
  bossId?: number;
  bossName?: string;
  newHp?: number;
  maxHp?: number;
  rewardPool?: number;
  defeated?: boolean;
  topDamagers?: Array<{ user_id: string; damage: number; hits?: number }>;
}

export function getBossLeaderboard(bossId: number, limit = 10): Array<{ user_id: string; damage: number; hits: number }> {
  const db = getDb();
  return db
    .prepare(`SELECT user_id, damage, hits FROM rpg_raid_damage WHERE boss_id = ? ORDER BY damage DESC LIMIT ?`)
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
  explicitBossId?: number
): BossHitResult {
  if (!settings.enableEconomy || !settings.economyEnableRpg || !settings.economyEnableBoss) {
    return { ok: false, error: 'disabled' };
  }

  const db = getDb();
  const boss = explicitBossId
    ? (db.prepare(`SELECT * FROM rpg_raid_bosses WHERE id = ? AND guild_id = ?`).get(explicitBossId, guildId) as any)
    : getActiveBoss(guildId);

  if (!boss || boss.status !== 'active') {
    return { ok: false, error: 'no_boss' };
  }

  const bossId = boss.id as number;
  const now = Date.now();
  const cdMs = Math.max(5, settings.economyBossHitCooldownSec ?? 30) * 1000;
  const prev = db
    .prepare(`SELECT last_hit_at FROM rpg_raid_damage WHERE boss_id = ? AND user_id = ?`)
    .get(bossId, userId) as { last_hit_at: number } | undefined;
  if (prev && now < prev.last_hit_at + cdMs) {
    return { ok: false, error: 'cooldown', retryAfterMs: prev.last_hit_at + cdMs - now };
  }

  const baseCost = Math.max(1, settings.economyBossEnergyCost ?? 10);
  const cost = mode === 'heavy' ? Math.round(baseCost * 1.8) : baseCost;
  const stats = getMemberStats(guildId, userId);
  if (stats.energy < cost) {
    return { ok: false, error: 'no_energy', requiredEnergy: cost };
  }

  const wallet = getWallet(guildId, userId);
  const combat = getCombatStats(guildId, userId);
  const mods = getActiveModifiers(guildId, userId);
  const crit = randomInt(1, 100) <= Math.min(80, 10 + combat.critChanceBonus + mods.critBonus);
  const rawDmg =
    (28 + (wallet.rpgLevel - 1) * 5 + combat.attackBonus * 1.6) *
    mods.atkMult *
    mods.bossDmgMult *
    (mode === 'heavy' ? 1.75 : 1) *
    (crit ? 1.45 : 1);
  const damage = Math.max(5, Math.round(rawDmg + randomInt(0, 18)));

  stats.energy = Math.max(0, stats.energy - cost);
  upsertMemberStats(stats);

  let defeated = false;
  let newHp = boss.current_hp as number;
  let topDamagers: Array<{ user_id: string; damage: number; hits: number }> = [];

  const tx = db.transaction(() => {
    const fresh = db.prepare(`SELECT current_hp, status FROM rpg_raid_bosses WHERE id = ?`).get(bossId) as any;
    if (!fresh || fresh.status !== 'active') return;
    newHp = Math.max(0, fresh.current_hp - damage);
    db.prepare(`
      INSERT INTO rpg_raid_damage (boss_id, user_id, damage, hits, last_hit_at)
      VALUES (?, ?, ?, 1, ?)
      ON CONFLICT(boss_id, user_id) DO UPDATE SET
        damage = damage + excluded.damage,
        hits = hits + 1,
        last_hit_at = excluded.last_hit_at
    `).run(bossId, userId, damage, now);
    db.prepare(`UPDATE rpg_raid_bosses SET current_hp = ? WHERE id = ?`).run(newHp, bossId);

    topDamagers = db
      .prepare(`SELECT user_id, damage, hits FROM rpg_raid_damage WHERE boss_id = ? ORDER BY damage DESC LIMIT 5`)
      .all(bossId) as any[];

    if (newHp <= 0) {
      defeated = true;
      db.prepare(`UPDATE rpg_raid_bosses SET status = 'defeated' WHERE id = ?`).run(bossId);
      const allDmg = db
        .prepare(`SELECT user_id, damage FROM rpg_raid_damage WHERE boss_id = ? ORDER BY damage DESC`)
        .all(bossId) as Array<{ user_id: string; damage: number }>;
      const totalDmg = Math.max(1, allDmg.reduce((s, r) => s + r.damage, 0));
      for (let i = 0; i < allDmg.length; i++) {
        const p = allDmg[i];
        const share = Math.max(25, Math.round((p.damage / totalDmg) * boss.reward_pool));
        addBalance(guildId, p.user_id, share);
        addRpgXp(guildId, p.user_id, i < 3 ? 120 : 60);
        addShards(guildId, p.user_id, i < 3 ? 5 : 2);
        logTransaction(guildId, p.user_id, 'boss', share, `Raid boss ${boss.name} reward`);
        unlockAchievement(guildId, p.user_id, 'boss_slayer');
        if (i < 3) {
          const loot = pickRandomLootItem(guildId, 'hard');
          if (loot) addToInventory(guildId, p.user_id, loot.id, 1);
        }
      }
      recordRpgEvent({
        guildId,
        eventType: 'boss_defeat',
        actorId: userId,
        summary: boss.name,
        meta: { bossName: boss.name, rewardPool: boss.reward_pool, participants: allDmg.length },
      });
    }
  });
  tx();

  incrementQuestProgress(guildId, userId, 'boss', 1, settings);

  return {
    ok: true,
    bossId,
    bossName: boss.name,
    damage,
    crit,
    energySpent: cost,
    newHp,
    maxHp: boss.max_hp,
    rewardPool: boss.reward_pool,
    defeated,
    topDamagers,
  };
}

export async function handleBossInteraction(interaction: ButtonInteraction): Promise<void> {
  if (!interaction.guild) return;
  const [, mode, rawId] = interaction.customId.split(':');
  const bossId = Number.parseInt(rawId ?? '', 10);
  if (!Number.isInteger(bossId)) return;

  const guild = interaction.guild;
  const settings = getGuildSettings(guild.id);
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);

  const result = executeBossHit(
    guild.id,
    interaction.user.id,
    mode === 'heavy' ? 'heavy' : 'hit',
    settings,
    bossId
  );

  if (!result.ok) {
    const msg =
      result.error === 'cooldown'
        ? tRpg(locale, 'rpg.boss.cooldown', { ts: Math.ceil((Date.now() + (result.retryAfterMs ?? 0)) / 1000) })
        : result.error === 'no_energy'
          ? tRpg(locale, 'rpg.boss.noEnergy', { energy: result.requiredEnergy ?? 0 })
          : tRpg(locale, 'rpg.boss.inactive');
    await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
    return;
  }

  const board = (result.topDamagers ?? []).map((d, i) => `${i + 1}. <@${d.user_id}> — **${d.damage}**`).join('\n');
  const updatedEmbed = EmbedBuilder.from(interaction.message.embeds[0] ?? new EmbedBuilder())
    .setColor(result.defeated ? 0x10B981 : 0xDC2626)
    .setTitle(
      result.defeated
        ? `🏆 ${result.bossName} ${tRpg(locale, 'rpg.boss.defeatedBadge')}`
        : `👑 ${result.bossName}`
    )
    .setDescription(
      `❤️ **HP:** \`${hpBar(result.newHp ?? 0, result.maxHp ?? 1)}\` (${result.newHp}/${result.maxHp})\n` +
      `💰 **${tRpg(locale, 'rpg.boss.poolLabel')}:** **${(result.rewardPool ?? 0).toLocaleString()}** ${emoji}\n\n` +
      `**${tRpg(locale, 'rpg.boss.topDamageLabel')}**\n${board}`
    );

  await interaction.update({ embeds: [updatedEmbed], components: result.defeated ? [] : interaction.message.components }).catch(() => {});
  await interaction.followUp({
    content: `${result.crit ? '💥 **CRIT!** ' : '⚔️ '}${tRpg(locale, 'rpg.boss.hitReply', {
      damage: result.damage ?? 0,
      name: result.bossName ?? '',
      energy: result.energySpent ?? 0,
    })}`,
    flags: MessageFlags.Ephemeral,
  }).catch(() => {});
}
