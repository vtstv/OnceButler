// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Daily Quests Service (Up to 3 Rotating Quests / Day)
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { getGlobalEconomyRpgConfig } from '../database/repositories/botSettingsRepo.js';
import { addBalance, addRpgXp, addShards, logTransaction } from '../database/repositories/economyRepo.js';
import { getGuildSettings, type GuildSettings } from '../database/repositories/settingsRepo.js';
import { t, type Locale } from '../utils/i18n.js';
import { restoreEnergy } from './rpgEnergyService.js';

export type QuestKey = 'hunt' | 'work' | 'messages' | 'duel' | 'casino' | 'boss';

export const QUEST_TIMEZONE = 'Europe/Berlin';

export interface DailyQuestRow {
  questKey: QuestKey;
  target: number;
  progress: number;
  rewardCoins: number;
  rewardXp: number;
  claimed: boolean;
}

interface QuestDefinition {
  key: QuestKey;
  target: number;
  baseCoins: number;
  baseXp: number;
}

const QUEST_POOL: QuestDefinition[] = [
  { key: 'hunt', target: 2, baseCoins: 90, baseXp: 40 },
  { key: 'work', target: 2, baseCoins: 75, baseXp: 30 },
  { key: 'messages', target: 10, baseCoins: 60, baseXp: 25 },
  { key: 'duel', target: 1, baseCoins: 85, baseXp: 35 },
  { key: 'casino', target: 1, baseCoins: 55, baseXp: 20 },
  { key: 'boss', target: 2, baseCoins: 110, baseXp: 50 },
];

const berlinDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: QUEST_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function getQuestLabel(key: QuestKey, locale: Locale): string {
  return t(locale, `rpg.quest.${key}`);
}

export function getQuestDateKey(nowMs: number = Date.now()): string {
  // en-CA formats deterministically as YYYY-MM-DD in Europe/Berlin
  return berlinDateFormatter.format(new Date(nowMs));
}

export function getNextQuestResetAt(nowMs: number = Date.now()): number {
  const curKey = getQuestDateKey(nowMs);
  let lo = nowMs;
  let hi = nowMs + 28 * 3_600_000;
  // Binary search to exact millisecond boundary handles CET/CEST DST transitions (23h / 25h days)
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (getQuestDateKey(mid) === curKey) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return hi;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let r = Math.imul(a ^ (a >>> 15), 1 | a);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function hasLiveActiveBoss(guildId: string, nowMs: number): boolean {
  const db = getDb();
  const row = db
    .prepare(`SELECT 1 FROM rpg_raid_bosses WHERE guild_id = ? AND status = 'active' AND ends_at > ? LIMIT 1`)
    .get(guildId, nowMs);
  return Boolean(row);
}

export function getEligibleQuestPool(
  guildId: string,
  settings: GuildSettings,
  options?: { nowMs?: number; hasActiveBoss?: boolean }
): QuestDefinition[] {
  if (!settings.enableEconomy || !settings.economyEnableRpg || !settings.economyEnableQuests) {
    return [];
  }
  const nowMs = options?.nowMs ?? Date.now();
  const globalCfg = getGlobalEconomyRpgConfig();
  const bossActive = options?.hasActiveBoss ?? hasLiveActiveBoss(guildId, nowMs);
  const quietMode = Boolean(settings.economyQuestQuietMode);

  return QUEST_POOL.filter((q) => {
    switch (q.key) {
      case 'hunt':
        return Boolean(settings.economyEnablePve && globalCfg.allowPveGlobal);
      case 'work':
        return true;
      case 'messages':
        return !quietMode;
      case 'duel':
        return !quietMode && Boolean(settings.economyEnableDuels && globalCfg.allowDuelsCoinsGlobal);
      case 'casino':
        return !quietMode && Boolean(settings.economyEnableCasino);
      case 'boss':
        return Boolean(settings.economyEnableBoss && globalCfg.allowPveGlobal && bossActive);
      default:
        return false;
    }
  });
}

function readQuestRows(guildId: string, userId: string, dateStr: string): DailyQuestRow[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT quest_key, target, progress, reward_coins, reward_xp, claimed
       FROM rpg_daily_quests WHERE guild_id = ? AND user_id = ? AND quest_date = ?`
    )
    .all(guildId, userId, dateStr) as any[];

  return rows.map((r) => ({
    questKey: r.quest_key as QuestKey,
    target: r.target,
    progress: r.progress,
    rewardCoins: r.reward_coins,
    rewardXp: r.reward_xp,
    claimed: r.claimed === 1,
  }));
}

export function ensureDailyQuests(
  guildId: string,
  userId: string,
  settings: GuildSettings,
  nowMs: number = Date.now(),
  options?: { hasActiveBoss?: boolean }
): DailyQuestRow[] {
  const dateStr = getQuestDateKey(nowMs);
  const existing = readQuestRows(guildId, userId, dateStr);
  if (existing.length > 0) {
    return existing;
  }

  const eligible = getEligibleQuestPool(guildId, settings, {
    nowMs,
    hasActiveBoss: options?.hasActiveBoss,
  });
  if (eligible.length === 0) {
    return [];
  }

  // Deterministic Fisher-Yates shuffle without duplicates
  const pool = [...eligible];
  const rand = mulberry32(hashSeed(`${guildId}:${userId}:${dateStr}`));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const selected = pool.slice(0, Math.min(3, pool.length));
  const mult = Math.max(0.1, Math.min(5, settings.economyQuestRewardMult ?? 1));

  const db = getDb();
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO rpg_daily_quests
     (guild_id, user_id, quest_date, quest_key, target, progress, reward_coins, reward_xp, claimed)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?, 0)`
  );
  const tx = db.transaction(() => {
    for (const q of selected) {
      stmt.run(guildId, userId, dateStr, q.key, q.target, Math.round(q.baseCoins * mult), Math.round(q.baseXp * mult));
    }
  });
  tx();

  return readQuestRows(guildId, userId, dateStr);
}

export function incrementQuestProgress(
  guildId: string,
  userId: string,
  questKey: QuestKey,
  delta: number = 1,
  settings?: GuildSettings,
  nowMs: number = Date.now()
): void {
  if (!Number.isFinite(delta) || delta <= 0) return;
  const cfg = settings ?? getGuildSettings(guildId);
  if (!cfg.enableEconomy || !cfg.economyEnableRpg || !cfg.economyEnableQuests) {
    return;
  }

  const db = getDb();
  const dateStr = getQuestDateKey(nowMs);
  const res = db
    .prepare(
      `UPDATE rpg_daily_quests
       SET progress = MIN(target, progress + ?)
       WHERE guild_id = ? AND user_id = ? AND quest_date = ? AND quest_key = ? AND claimed = 0`
    )
    .run(delta, guildId, userId, dateStr, questKey);

  if (res.changes === 0) {
    const existing = readQuestRows(guildId, userId, dateStr);
    if (existing.length === 0) {
      ensureDailyQuests(guildId, userId, cfg, nowMs);
      db.prepare(
        `UPDATE rpg_daily_quests
         SET progress = MIN(target, progress + ?)
         WHERE guild_id = ? AND user_id = ? AND quest_date = ? AND quest_key = ? AND claimed = 0`
      ).run(delta, guildId, userId, dateStr, questKey);
    }
  }
}

export function claimDailyQuest(
  guildId: string,
  userId: string,
  questKey: QuestKey,
  settings?: GuildSettings,
  nowMs: number = Date.now()
): { ok: boolean; code?: 'MODULE_DISABLED' | 'NOT_FOUND' | 'ALREADY_CLAIMED' | 'INCOMPLETE'; error?: string; coins?: number; xp?: number; shards?: number; energyRestored?: number } {
  const cfg = settings ?? getGuildSettings(guildId);
  if (!cfg.enableEconomy || !cfg.economyEnableRpg || !cfg.economyEnableQuests) {
    return { ok: false, code: 'MODULE_DISABLED', error: 'Quests are disabled on this server.' };
  }

  const db = getDb();
  const dateStr = getQuestDateKey(nowMs);
  const tx = db.transaction(() => {
    const row = db
      .prepare(
        `SELECT target, progress, reward_coins, reward_xp, claimed
         FROM rpg_daily_quests WHERE guild_id = ? AND user_id = ? AND quest_date = ? AND quest_key = ?`
      )
      .get(guildId, userId, dateStr, questKey) as any;

    if (!row) return { ok: false as const, code: 'NOT_FOUND' as const, error: 'Quest not found.' };
    if (row.claimed === 1) return { ok: false as const, code: 'ALREADY_CLAIMED' as const, error: 'Already claimed.' };
    if (row.progress < row.target) {
      return { ok: false as const, code: 'INCOMPLETE' as const, error: `Progress ${row.progress}/${row.target}.` };
    }

    const updated = db
      .prepare(
        `UPDATE rpg_daily_quests SET claimed = 1
         WHERE guild_id = ? AND user_id = ? AND quest_date = ? AND quest_key = ? AND claimed = 0`
      )
      .run(guildId, userId, dateStr, questKey);
    if (updated.changes !== 1) {
      return { ok: false as const, code: 'ALREADY_CLAIMED' as const, error: 'Already claimed.' };
    }

    addBalance(guildId, userId, row.reward_coins);
    addRpgXp(guildId, userId, row.reward_xp);
    addShards(guildId, userId, 1);
    const questEnergy = Math.max(0, Math.min(100, cfg.economyQuestEnergyBonus ?? 10));
    const energyRes = questEnergy > 0 ? restoreEnergy(guildId, userId, questEnergy) : { restored: 0 };
    logTransaction(guildId, userId, 'quest', row.reward_coins, `Daily quest: ${questKey}`);
    return { ok: true as const, coins: row.reward_coins, xp: row.reward_xp, shards: 1, energyRestored: energyRes.restored };
  });

  return tx.immediate();
}
