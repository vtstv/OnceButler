// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - RPG Achievements & Titles Service
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { addBalance, addRpgXp, getWallet, logTransaction } from '../database/repositories/economyRepo.js';
import type { Locale } from '../utils/i18n.js';
import { buildLocaleRecord } from './rpgFormat.js';

export interface TitleBonus {
  atkFlat?: number;
  defFlat?: number;
  hpFlat?: number;
  critFlat?: number;
  lootBonusPct?: number;
  xpPct?: number;
  huntCoinsPct?: number;
  workPct?: number;
  bossDmgPct?: number;
}

export interface RpgAchievementDef {
  id: string;
  emoji: string;
  tier: 'common' | 'rare' | 'hard';
  title: Record<Locale, string>;
  desc: Record<Locale, string>;
  rewardCoins: number;
  rewardXp: number;
  titleBonus: TitleBonus;
}

const ACHIEVEMENT_SPECS: Array<{
  id: string;
  emoji: string;
  tier: 'common' | 'rare' | 'hard';
  rewardCoins: number;
  rewardXp: number;
  titleBonus: TitleBonus;
}> = [
  { id: 'first_hunt', emoji: '⚔️', tier: 'common', rewardCoins: 50, rewardXp: 30, titleBonus: { atkFlat: 1 } },
  { id: 'first_upgrade', emoji: '⚒️', tier: 'common', rewardCoins: 100, rewardXp: 50, titleBonus: { defFlat: 1 } },
  { id: 'market_trader', emoji: '🛒', tier: 'common', rewardCoins: 120, rewardXp: 60, titleBonus: { lootBonusPct: 1 } },
  { id: 'robber_lucky', emoji: '🦹', tier: 'common', rewardCoins: 100, rewardXp: 50, titleBonus: { critFlat: 1 } },
  { id: 'clan_founder', emoji: '🏰', tier: 'common', rewardCoins: 200, rewardXp: 80, titleBonus: { huntCoinsPct: 2 } },
  { id: 'hunter_10', emoji: '🏹', tier: 'rare', rewardCoins: 250, rewardXp: 100, titleBonus: { atkFlat: 2, hpFlat: 2 } },
  { id: 'streak_7', emoji: '🔥', tier: 'rare', rewardCoins: 200, rewardXp: 80, titleBonus: { xpPct: 2 } },
  { id: 'boss_slayer', emoji: '🐉', tier: 'rare', rewardCoins: 300, rewardXp: 150, titleBonus: { bossDmgPct: 3 } },
  { id: 'rich_10k', emoji: '💎', tier: 'rare', rewardCoins: 500, rewardXp: 120, titleBonus: { workPct: 3 } },
  { id: 'max_upgrade', emoji: '👑', tier: 'hard', rewardCoins: 600, rewardXp: 200, titleBonus: { atkFlat: 3, defFlat: 3, critFlat: 1 } },
  { id: 'streak_30', emoji: '🌟', tier: 'hard', rewardCoins: 1000, rewardXp: 250, titleBonus: { xpPct: 4, huntCoinsPct: 3 } },
  { id: 'contract_champion', emoji: '📜', tier: 'hard', rewardCoins: 0, rewardXp: 0, titleBonus: { atkFlat: 4, defFlat: 3, hpFlat: 5, critFlat: 2 } },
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

export function getAchievementDef(id: string | null | undefined): RpgAchievementDef | null {
  if (!id) return null;
  return RPG_ACHIEVEMENTS.find((a) => a.id === id) ?? null;
}

export function getTitleBonusById(titleId: string | null | undefined): TitleBonus {
  return getAchievementDef(titleId)?.titleBonus ?? {};
}

export function getActiveTitleBonus(guildId: string, userId: string): TitleBonus {
  const db = getDb();
  const row = db
    .prepare(`SELECT active_title FROM economy_wallets WHERE guild_id = ? AND user_id = ?`)
    .get(guildId, userId) as { active_title: string | null } | undefined;
  if (!row?.active_title) return {};
  const hasAch = db
    .prepare(`SELECT 1 FROM rpg_user_achievements WHERE guild_id = ? AND user_id = ? AND achievement_id = ?`)
    .get(guildId, userId, row.active_title);
  if (!hasAch) return {};
  return getTitleBonusById(row.active_title);
}

export function selectActiveTitle(
  guildId: string,
  userId: string,
  titleId: string | null
): { ok: boolean; error?: string; activeTitle?: string | null } {
  const db = getDb();
  if (titleId === null || titleId === '') {
    db.prepare(`UPDATE economy_wallets SET active_title = NULL WHERE guild_id = ? AND user_id = ?`).run(guildId, userId);
    return { ok: true, activeTitle: null };
  }
  const def = getAchievementDef(titleId);
  if (!def) return { ok: false, error: 'Unknown title.' };
  const unlocked = db
    .prepare(`SELECT 1 FROM rpg_user_achievements WHERE guild_id = ? AND user_id = ? AND achievement_id = ?`)
    .get(guildId, userId, titleId);
  if (!unlocked) return { ok: false, error: 'Title is not unlocked yet.' };
  db.prepare(
    `INSERT INTO economy_wallets (guild_id, user_id, active_title)
     VALUES (?, ?, ?)
     ON CONFLICT(guild_id, user_id) DO UPDATE SET active_title = excluded.active_title`
  ).run(guildId, userId, titleId);
  return { ok: true, activeTitle: titleId };
}

export function getUnlockedAchievements(guildId: string, userId: string): string[] {
  const db = getDb();
  const rows = db.prepare(
    `SELECT achievement_id FROM rpg_user_achievements WHERE guild_id = ? AND user_id = ?`
  ).all(guildId, userId) as Array<{ achievement_id: string }>;
  return rows.map(r => r.achievement_id);
}

export interface AchievementProgress {
  current: number;
  target: number;
}

/**
 * Returns factual progress toward each achievement based on current persisted DB state.
 */
export function getAchievementProgressMap(
  guildId: string,
  userId: string
): Record<string, AchievementProgress> {
  const db = getDb();
  const w = getWallet(guildId, userId);

  const maxUpgradeRow = db
    .prepare(`SELECT COALESCE(MAX(upgrade_level), 0) AS m FROM user_inventory WHERE guild_id = ? AND user_id = ?`)
    .get(guildId, userId) as { m: number } | undefined;
  const maxUpgrade = Math.max(0, maxUpgradeRow?.m ?? 0);

  const bossRow = db
    .prepare(
      `SELECT COUNT(*) AS c
       FROM rpg_raid_damage d
       JOIN rpg_raid_bosses b ON b.id = d.boss_id
       WHERE b.guild_id = ? AND d.user_id = ? AND b.status = 'defeated'`
    )
    .get(guildId, userId) as { c: number } | undefined;

  const clanRow = db
    .prepare(`SELECT COUNT(*) AS c FROM rpg_clans WHERE guild_id = ? AND owner_id = ?`)
    .get(guildId, userId) as { c: number } | undefined;

  const marketRow = db
    .prepare(
      `SELECT COUNT(*) AS c
       FROM rpg_market_listings
       WHERE guild_id = ? AND status = 'sold' AND (buyer_id = ? OR seller_id = ?)`
    )
    .get(guildId, userId, userId) as { c: number } | undefined;

  const challengeRow = db
    .prepare(
      `SELECT challenge_cleared_at FROM rpg_contract_progress WHERE guild_id = ? AND user_id = ?`
    )
    .get(guildId, userId) as { challenge_cleared_at: number | null } | undefined;

  const wealth = Math.max(0, w.balance + w.bank);

  return {
    first_hunt: { current: Math.min(1, w.pveWins), target: 1 },
    hunter_10: { current: Math.min(10, w.pveWins), target: 10 },
    streak_7: { current: Math.min(7, w.dailyStreak), target: 7 },
    streak_30: { current: Math.min(30, w.dailyStreak), target: 30 },
    rich_10k: { current: Math.min(10_000, wealth), target: 10_000 },
    first_upgrade: { current: Math.min(1, maxUpgrade), target: 1 },
    max_upgrade: { current: Math.min(5, maxUpgrade), target: 5 },
    boss_slayer: { current: Math.min(1, bossRow?.c ?? 0), target: 1 },
    clan_founder: { current: Math.min(1, clanRow?.c ?? 0), target: 1 },
    market_trader: { current: Math.min(1, marketRow?.c ?? 0), target: 1 },
    robber_lucky: { current: Math.min(1, w.robWins), target: 1 },
    contract_champion: { current: challengeRow?.challenge_cleared_at ? 1 : 0, target: 1 },
  };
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
