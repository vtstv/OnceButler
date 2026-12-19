// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Daily Quests Service (3 Rotating Quests / Day)
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { addBalance, addRpgXp, addShards, logTransaction } from '../database/repositories/economyRepo.js';
import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import { t, type Locale } from '../utils/i18n.js';

export type QuestKey = 'hunt' | 'work' | 'messages' | 'duel' | 'casino' | 'boss';

export interface DailyQuestRow {
  questKey: QuestKey;
  target: number;
  progress: number;
  rewardCoins: number;
  rewardXp: number;
  claimed: boolean;
}

const QUEST_POOL: Array<{
  key: QuestKey;
  target: number;
  baseCoins: number;
  baseXp: number;
}> = [
  { key: 'hunt', target: 2, baseCoins: 90, baseXp: 40 },
  { key: 'work', target: 2, baseCoins: 75, baseXp: 30 },
  { key: 'messages', target: 10, baseCoins: 60, baseXp: 25 },
  { key: 'duel', target: 1, baseCoins: 85, baseXp: 35 },
  { key: 'casino', target: 1, baseCoins: 55, baseXp: 20 },
  { key: 'boss', target: 2, baseCoins: 110, baseXp: 50 },
];

export function getQuestLabel(key: QuestKey, locale: Locale): string {
  return t(locale, `rpg.quest.${key}`);
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function ensureDailyQuests(guildId: string, userId: string, settings: GuildSettings): DailyQuestRow[] {
  const db = getDb();
  const dateStr = todayKey();
  const existing = db.prepare(
    `SELECT quest_key, target, progress, reward_coins, reward_xp, claimed
     FROM rpg_daily_quests WHERE guild_id = ? AND user_id = ? AND quest_date = ?`
  ).all(guildId, userId, dateStr) as any[];

  if (existing.length > 0) {
    return existing.map(r => ({
      questKey: r.quest_key as QuestKey,
      target: r.target,
      progress: r.progress,
      rewardCoins: r.reward_coins,
      rewardXp: r.reward_xp,
      claimed: r.claimed === 1,
    }));
  }

  // Deterministic daily rotation per user + guild so everyone gets 3 quests without random flicker
  const seed = [...`${guildId}:${userId}:${dateStr}`].reduce((a, c) => a + c.charCodeAt(0), 0);
  const picked: typeof QUEST_POOL = [];
  for (let i = 0; i < QUEST_POOL.length && picked.length < 3; i++) {
    picked.push(QUEST_POOL[(seed + i * 2) % QUEST_POOL.length]);
  }
  const unique = Array.from(new Map(picked.map(q => [q.key, q])).values());
  const mult = Math.max(0.1, Math.min(5, settings.economyQuestRewardMult ?? 1));

  const stmt = db.prepare(
    `INSERT OR IGNORE INTO rpg_daily_quests
     (guild_id, user_id, quest_date, quest_key, target, progress, reward_coins, reward_xp, claimed)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?, 0)`
  );
  for (const q of unique) {
    stmt.run(guildId, userId, dateStr, q.key, q.target, Math.round(q.baseCoins * mult), Math.round(q.baseXp * mult));
  }
  return ensureDailyQuests(guildId, userId, settings);
}

export function incrementQuestProgress(
  guildId: string,
  userId: string,
  questKey: QuestKey,
  delta: number = 1,
  settings?: GuildSettings
): void {
  const db = getDb();
  const dateStr = todayKey();
  const res = db.prepare(
    `UPDATE rpg_daily_quests
     SET progress = MIN(target, progress + ?)
     WHERE guild_id = ? AND user_id = ? AND quest_date = ? AND quest_key = ? AND claimed = 0`
  ).run(delta, guildId, userId, dateStr, questKey);

  if (res.changes === 0 && settings?.economyEnableQuests && settings.enableEconomy) {
    ensureDailyQuests(guildId, userId, settings);
    db.prepare(
      `UPDATE rpg_daily_quests
       SET progress = MIN(target, progress + ?)
       WHERE guild_id = ? AND user_id = ? AND quest_date = ? AND quest_key = ? AND claimed = 0`
    ).run(delta, guildId, userId, dateStr, questKey);
  }
}

export function claimDailyQuest(
  guildId: string,
  userId: string,
  questKey: QuestKey
): { ok: boolean; error?: string; coins?: number; xp?: number; shards?: number } {
  const db = getDb();
  const dateStr = todayKey();
  const tx = db.transaction(() => {
    const row = db.prepare(
      `SELECT target, progress, reward_coins, reward_xp, claimed
       FROM rpg_daily_quests WHERE guild_id = ? AND user_id = ? AND quest_date = ? AND quest_key = ?`
    ).get(guildId, userId, dateStr, questKey) as any;

    if (!row) return { ok: false, error: 'Quest not found.' };
    if (row.claimed === 1) return { ok: false, error: 'Already claimed.' };
    if (row.progress < row.target) return { ok: false, error: `Progress ${row.progress}/${row.target}.` };

    db.prepare(
      `UPDATE rpg_daily_quests SET claimed = 1
       WHERE guild_id = ? AND user_id = ? AND quest_date = ? AND quest_key = ?`
    ).run(guildId, userId, dateStr, questKey);

    addBalance(guildId, userId, row.reward_coins);
    addRpgXp(guildId, userId, row.reward_xp);
    addShards(guildId, userId, 1);
    logTransaction(guildId, userId, 'quest', row.reward_coins, `Daily quest: ${questKey}`);
    return { ok: true, coins: row.reward_coins, xp: row.reward_xp, shards: 1 };
  });
  return tx();
}
