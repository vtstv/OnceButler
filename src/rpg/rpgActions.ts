// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Shared Economy & RPG Actions (Daily Streak, Work, Transfer)
// Licensed under MIT License

import { getGlobalEconomyRpgConfig } from '../database/repositories/botSettingsRepo.js';
import {
  addBalance,
  addRpgXp,
  getWallet,
  logTransaction,
  transferBalanceDetailed,
  updateWallet,
} from '../database/repositories/economyRepo.js';
import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import { randomInt } from '../utils/random.js';
import { checkWalletAchievements } from './rpgAchievements.js';
import { getActiveModifiers } from './rpgClassesPets.js';
import { restoreEnergy } from './rpgEnergyService.js';
import { incrementQuestProgress } from './rpgQuestsService.js';

export interface DailyResult {
  ok: boolean;
  error?: 'cooldown';
  nextDailyAtMs?: number;
  baseAmount?: number;
  bonusAmount?: number;
  totalAmount?: number;
  streak?: number;
  xpEarned?: number;
  energyRestored?: number;
  leveledUp?: boolean;
  newLevel?: number;
}

export function executeDailyClaim(guildId: string, userId: string, settings: GuildSettings): DailyResult {
  const wallet = getWallet(guildId, userId);
  const now = Date.now();
  const DAY_MS = 24 * 60 * 60 * 1000;
  const STREAK_GRACE_MS = 48 * 60 * 60 * 1000;

  let nextStreak = 1;
  if (wallet.lastDaily) {
    const lastMs = new Date(wallet.lastDaily).getTime();
    if (!Number.isNaN(lastMs)) {
      if (now < lastMs + DAY_MS) {
        return { ok: false, error: 'cooldown', nextDailyAtMs: lastMs + DAY_MS };
      }
      if (now <= lastMs + STREAK_GRACE_MS) {
        nextStreak = Math.max(1, (wallet.dailyStreak ?? 0) + 1);
      }
    }
  }

  const globalCfg = getGlobalEconomyRpgConfig();
  const configuredDaily = settings.economyDailyAmount ?? settings.economyDailyReward ?? 100;
  const baseAmount = Math.max(1, Math.min(globalCfg.maxDailyReward, configuredDaily));
  const perDayPct = Math.max(0, settings.economyDailyStreakBonus ?? 10);
  const maxBonusPct = Math.max(0, settings.economyDailyMaxStreakBonus ?? 100);
  const bonusPct = Math.min(maxBonusPct, (nextStreak - 1) * perDayPct);
  const bonusAmount = Math.floor(baseAmount * (bonusPct / 100));
  const totalAmount = Math.min(globalCfg.maxDailyReward * 2, baseAmount + bonusAmount);

  addBalance(guildId, userId, totalAmount);
  updateWallet(guildId, userId, { lastDaily: new Date(now).toISOString(), dailyStreak: nextStreak });
  logTransaction(
    guildId,
    userId,
    'daily',
    totalAmount,
    nextStreak > 1 ? `Daily reward (streak ${nextStreak}, +${bonusPct}%)` : 'Daily reward'
  );

  const xpEarned = settings.economyEnableRpg ? 15 + Math.min(35, (nextStreak - 1) * 5) : 0;
  const xpRes = xpEarned > 0 ? addRpgXp(guildId, userId, xpEarned) : { leveledUp: false, level: wallet.rpgLevel };
  const dailyEnergy = Math.max(0, Math.min(100, settings.economyDailyEnergyBonus ?? 20));
  const energyRes = dailyEnergy > 0 ? restoreEnergy(guildId, userId, dailyEnergy) : { restored: 0 };
  checkWalletAchievements(guildId, userId);

  return {
    ok: true,
    baseAmount,
    bonusAmount,
    totalAmount,
    streak: nextStreak,
    xpEarned,
    energyRestored: energyRes.restored,
    leveledUp: xpRes.leveledUp,
    newLevel: xpRes.level,
  };
}

export interface WorkResult {
  ok: boolean;
  error?: 'cooldown';
  nextWorkAtMs?: number;
  amount?: number;
  xpEarned?: number;
  energyRestored?: number;
  leveledUp?: boolean;
  newLevel?: number;
}

export function executeWorkClaim(guildId: string, userId: string, settings: GuildSettings): WorkResult {
  const globalCfg = getGlobalEconomyRpgConfig();
  const wallet = getWallet(guildId, userId);
  const cooldownMinutes = Math.max(globalCfg.minWorkCooldownMinutes, settings.economyWorkCooldown ?? 30);
  const cooldownMs = cooldownMinutes * 60 * 1000;
  const now = Date.now();

  if (wallet.lastWork) {
    const lastMs = new Date(wallet.lastWork).getTime();
    if (!Number.isNaN(lastMs) && now < lastMs + cooldownMs) {
      return { ok: false, error: 'cooldown', nextWorkAtMs: lastMs + cooldownMs };
    }
  }

  const minWork = Math.max(1, Math.min(globalCfg.maxWorkReward, settings.economyWorkMin ?? 10));
  const maxWork = Math.max(minWork, Math.min(globalCfg.maxWorkReward, settings.economyWorkMax ?? 50));
  const mods = settings.economyEnableRpg ? getActiveModifiers(guildId, userId) : { workMult: 1, xpMult: 1 };
  const amount = Math.round(randomInt(minWork, maxWork) * mods.workMult);

  addBalance(guildId, userId, amount);
  updateWallet(guildId, userId, { lastWork: new Date(now).toISOString() });
  logTransaction(guildId, userId, 'work', amount, 'Work income');

  const xpEarned = settings.economyEnableRpg ? Math.round(10 * mods.xpMult) : 0;
  const xpRes = xpEarned > 0 ? addRpgXp(guildId, userId, xpEarned) : { leveledUp: false, level: wallet.rpgLevel };
  if (settings.economyEnableQuests) {
    incrementQuestProgress(guildId, userId, 'work', 1, settings);
  }
  checkWalletAchievements(guildId, userId);

  return {
    ok: true,
    amount,
    xpEarned,
    leveledUp: xpRes.leveledUp,
    newLevel: xpRes.level,
  };
}

export function executePlayerTransfer(
  guildId: string,
  fromUserId: string,
  toUserId: string,
  amount: number,
  fromUsername: string,
  toUsername: string,
  settings: GuildSettings
): { success: boolean; fee: number; netAmount: number } {
  const globalCfg = getGlobalEconomyRpgConfig();
  const feeRate = Math.min(globalCfg.maxTransferFee, Math.max(0, settings.economyTransferFee ?? 0));
  const res = transferBalanceDetailed(guildId, fromUserId, toUserId, amount, feeRate);
  if (!res.success) return res;

  logTransaction(guildId, fromUserId, 'pay', -amount, `Paid ${toUsername}${res.fee > 0 ? ` (fee: ${res.fee})` : ''}`);
  logTransaction(guildId, toUserId, 'receive', res.netAmount, `Received from ${fromUsername}`);
  if (res.fee > 0) {
    logTransaction(guildId, fromUserId, 'fee', -res.fee, `Transfer fee (${(feeRate * 100).toFixed(1)}%)`);
  }
  return res;
}
