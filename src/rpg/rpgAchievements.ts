// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - RPG Achievements & Titles Service
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { addBalance, addRpgXp, getWallet, logTransaction } from '../database/repositories/economyRepo.js';
import type { Locale } from '../utils/i18n.js';

export interface RpgAchievementDef {
  id: string;
  emoji: string;
  title: Record<Locale, string>;
  desc: Record<Locale, string>;
  rewardCoins: number;
  rewardXp: number;
}

export const RPG_ACHIEVEMENTS: RpgAchievementDef[] = [
  { id: 'first_hunt', emoji: '⚔️', title: { en: 'First Blood', ru: 'Первая кровь', de: 'Erstes Blut' }, desc: { en: 'Win 1 PvE hunt', ru: '1 победа на охоте', de: '1 PvE-Sieg' }, rewardCoins: 50, rewardXp: 30 },
  { id: 'hunter_10', emoji: '🏹', title: { en: 'Seasoned Hunter', ru: 'Опытный охотник', de: 'Erfahrener Jäger' }, desc: { en: 'Win 10 PvE hunts', ru: '10 побед на охоте', de: '10 PvE-Siege' }, rewardCoins: 250, rewardXp: 100 },
  { id: 'streak_7', emoji: '🔥', title: { en: 'Weekly Flame', ru: 'Огонь недели', de: 'Wochenflamme' }, desc: { en: '7-day daily streak', ru: 'Серия 7 дней подряд', de: '7 Tage Serie' }, rewardCoins: 200, rewardXp: 80 },
  { id: 'streak_30', emoji: '🌟', title: { en: 'Unstoppable', ru: 'Неудержимый', de: 'Unaufhaltsam' }, desc: { en: '30-day daily streak', ru: 'Серия 30 дней подряд', de: '30 Tage Serie' }, rewardCoins: 1000, rewardXp: 250 },
  { id: 'rich_10k', emoji: '💎', title: { en: 'Tycoon', ru: 'Магнат', de: 'Tycoon' }, desc: { en: 'Hold 10,000+ total coins', ru: '10 000+ монет на счетах', de: '10.000+ Münzen' }, rewardCoins: 500, rewardXp: 120 },
  { id: 'first_upgrade', emoji: '⚒️', title: { en: 'Blacksmith', ru: 'Кузнец', de: 'Schmied' }, desc: { en: 'Upgrade an item to +1', ru: 'Улучшить предмет до +1', de: 'Item auf +1 aufwerten' }, rewardCoins: 100, rewardXp: 50 },
  { id: 'max_upgrade', emoji: '👑', title: { en: 'Master Forger', ru: 'Мастер ковки', de: 'Meisterschmied' }, desc: { en: 'Upgrade an item to +5', ru: 'Улучшить предмет до +5', de: 'Item auf +5 aufwerten' }, rewardCoins: 600, rewardXp: 200 },
  { id: 'boss_slayer', emoji: '🐉', title: { en: 'Boss Slayer', ru: 'Убийца боссов', de: 'Boss-Schlächter' }, desc: { en: 'Defeat a server raid boss', ru: 'Победить рейд-босса', de: 'Raid-Boss besiegen' }, rewardCoins: 300, rewardXp: 150 },
  { id: 'clan_founder', emoji: '🏰', title: { en: 'Founder', ru: 'Основатель', de: 'Gründer' }, desc: { en: 'Create a clan', ru: 'Создать клан', de: 'Clan gründen' }, rewardCoins: 200, rewardXp: 80 },
  { id: 'market_trader', emoji: '🛒', title: { en: 'Merchant', ru: 'Торговец', de: 'Händler' }, desc: { en: 'Complete a market trade', ru: 'Совершить сделку на рынке', de: 'Markthandel abschließen' }, rewardCoins: 120, rewardXp: 60 },
  { id: 'robber_lucky', emoji: '🦹', title: { en: 'Smooth Criminal', ru: 'Удачливый вор', de: 'Meisterdieb' }, desc: { en: 'Succeed in a robbery', ru: 'Успешное ограбление', de: 'Erfolgreicher Raub' }, rewardCoins: 100, rewardXp: 50 },
];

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
