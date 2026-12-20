// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Robbery (/rob) Service (Cash Only; Bank is Protected)
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { addBalance, getWallet, logTransaction, removeBalance, updateWallet } from '../database/repositories/economyRepo.js';
import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import { randomInt } from '../utils/random.js';
import { checkWalletAchievements } from './rpgAchievements.js';
import { recordRpgEvent } from './rpgFeedRepo.js';

export interface RobOutcome {
  ok: boolean;
  error?: 'disabled' | 'cooldown' | 'self' | 'target_poor' | 'robber_poor';
  nextRobAtMs?: number;
  succeeded?: boolean;
  amount?: number;
}

export function executeRobbery(
  guildId: string,
  robberId: string,
  targetId: string,
  settings: GuildSettings
): RobOutcome {
  if (!settings.enableEconomy || !settings.economyEnableRob) {
    return { ok: false, error: 'disabled' };
  }
  if (robberId === targetId) return { ok: false, error: 'self' };

  const db = getDb();
  const tx = db.transaction(() => {
    const robber = getWallet(guildId, robberId);
    const target = getWallet(guildId, targetId);
    const cooldownMs = Math.max(1, settings.economyRobCooldownMinutes ?? 60) * 60 * 1000;
    const now = Date.now();

    if (robber.lastRob && now < robber.lastRob + cooldownMs) {
      return { ok: false as const, error: 'cooldown' as const, nextRobAtMs: robber.lastRob + cooldownMs };
    }

    const minCash = Math.max(10, settings.economyRobMinTargetCash ?? 100);
    if (target.balance < minCash) {
      return { ok: false as const, error: 'target_poor' as const };
    }

    const chance = Math.min(95, Math.max(5, settings.economyRobSuccessChance ?? 40));
    const maxStealPct = Math.min(50, Math.max(5, settings.economyRobMaxStealPct ?? 20));
    const finePct = Math.min(50, Math.max(5, settings.economyRobFinePct ?? 15));

    const succeeded = randomInt(1, 100) <= chance;
    if (succeeded) {
      const pct = randomInt(Math.max(1, Math.floor(maxStealPct / 2)), maxStealPct);
      const stolen = Math.max(1, Math.floor(target.balance * (pct / 100)));
      removeBalance(guildId, targetId, stolen);
      addBalance(guildId, robberId, stolen);
      updateWallet(guildId, robberId, { lastRob: now, robWins: robber.robWins + 1 });
      logTransaction(guildId, robberId, 'rob', stolen, `Robbed ${targetId}`);
      logTransaction(guildId, targetId, 'rob', -stolen, `Robbed by ${robberId}`);
      recordRpgEvent({
        guildId,
        eventType: 'rob',
        actorId: robberId,
        targetId,
        summary: String(stolen),
        meta: { amount: stolen },
      });
      return { ok: true as const, succeeded: true, amount: stolen };
    } else {
      const fine = Math.max(10, Math.min(robber.balance, Math.floor(target.balance * (finePct / 100))));
      if (fine > 0) {
        removeBalance(guildId, robberId, fine);
        addBalance(guildId, targetId, fine);
        logTransaction(guildId, robberId, 'rob', -fine, `Robbery fine paid to ${targetId}`);
        logTransaction(guildId, targetId, 'rob', fine, `Received robbery fine from ${robberId}`);
      }
      updateWallet(guildId, robberId, { lastRob: now, robLosses: robber.robLosses + 1 });
      recordRpgEvent({
        guildId,
        eventType: 'rob',
        actorId: robberId,
        targetId,
        summary: String(fine),
        meta: { amount: fine, failed: true },
      });
      return { ok: true as const, succeeded: false, amount: fine };
    }
  });

  const result = tx();
  if (result.ok && result.succeeded) {
    checkWalletAchievements(guildId, robberId);
  }
  return result;
}
