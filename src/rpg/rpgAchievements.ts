// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - RPG Achievements & Titles Service
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { addBalance, addRpgXp, getWallet, logTransaction } from '../database/repositories/economyRepo.js';
import type { Locale } from '../utils/i18n.js';
import { buildLocaleRecord } from './rpgFormat.js';

export interface RpgAchievementDef {
  id: string;
  emoji: string;
  title: Record<Locale, string>;
  desc: Record<Locale, string>;
  rewardCoins: number;
  rewardXp: number;
}

const ACHIEVEMENT_SPECS: Array<{ id: string; emoji: string; rewardCoins: number; rewardXp: number }> = [
  { id: 'first_hunt', emoji: '⚔️', rewardCoins: 50, rewardXp: 30 },
  { id: 'hunter_10', emoji: '🏹', rewardCoins: 250, rewardXp: 100 },
  { id: 'streak_7', emoji: '🔥', rewardCoins: 200, rewardXp: 80 },
  { id: 'streak_30', emoji: '🌟', rewardCoins: 1000, rewardXp: 250 },
  { id: 'rich_10k', emoji: '💎', rewardCoins: 500, rewardXp: 120 },
  { id: 'first_upgrade', emoji: '⚒️', rewardCoins: 100, rewardXp: 50 },
  { id: 'max_upgrade', emoji: '👑', rewardCoins: 600, rewardXp: 200 },
  { id: 'boss_slayer', emoji: '🐉', rewardCoins: 300, rewardXp: 150 },
  { id: 'clan_founder', emoji: '🏰', rewardCoins: 200, rewardXp: 80 },
  { id: 'market_trader', emoji: '🛒', rewardCoins: 120, rewardXp: 60 },
  { id: 'robber_lucky', emoji: '🦹', rewardCoins: 100, rewardXp: 50 },
  { id: 'contract_champion', emoji: '📜', rewardCoins: 0, rewardXp: 0 },
];

export const RPG_ACHIEVEMENTS: RpgAchievementDef[] = ACHIEVEMENT_SPECS.map((s) => ({
  ...s,
  get title() {
    return buildLocaleRecord(`rpg.ach.${s.id}.title`);
  },
  get desc() {
    return buildLocaleRecord(`rpg.ach.${s.id}.desc`);
  },
}));

export function getUnlockedAchievements(guildId: string, userId: string): string[] {
  const db = getDb();
  const rows = db.prepare(
    `SELECT achievement_id FROM rpg_user_achievements WHERE guild_id = ? AND user_id = ?`
  ).all(guildId, userId) as Array<{ achievement_id: string }>;
  return rows.map(r => r.achievement_id);
}

export function unlockAchievement(
  guildId: string,
  userId: string,
  achievementId: string
): RpgAchievementDef | null {
  const def = RPG_ACHIEVEMENTS.find(a => a.id === achievementId);
  if (!def) return null;

  const db = getDb();
  const res = db.prepare(
    `INSERT OR IGNORE INTO rpg_user_achievements (guild_id, user_id, achievement_id, unlocked_at)
     VALUES (?, ?, ?, ?)`
  ).run(guildId, userId, achievementId, Date.now());

  if (res.changes === 0) return null;

  addBalance(guildId, userId, def.rewardCoins);
  addRpgXp(guildId, userId, def.rewardXp);
  logTransaction(guildId, userId, 'achievement', def.rewardCoins, `Achievement: ${def.title.en}`);
  return def;
}

export function checkWalletAchievements(guildId: string, userId: string): RpgAchievementDef[] {
  const w = getWallet(guildId, userId);
  const unlocked: RpgAchievementDef[] = [];
  const tryUnlock = (id: string, cond: boolean) => {
    if (!cond) return;
    const hit = unlockAchievement(guildId, userId, id);
    if (hit) unlocked.push(hit);
  };
  tryUnlock('first_hunt', w.pveWins >= 1);
  tryUnlock('hunter_10', w.pveWins >= 10);
  tryUnlock('streak_7', w.dailyStreak >= 7);
  tryUnlock('streak_30', w.dailyStreak >= 30);
  tryUnlock('rich_10k', w.balance + w.bank >= 10_000);
  tryUnlock('robber_lucky', w.robWins >= 1);
  return unlocked;
}
