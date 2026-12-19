// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - RPG Energy Recovery Service (Campfire Rest, Bonuses & Passive Regen)
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { getWallet, updateWallet } from '../database/repositories/economyRepo.js';
import { getMemberStats, upsertMemberStats } from '../database/repositories/memberStatsRepo.js';
import { updateGuildSettings, type GuildSettings } from '../database/repositories/settingsRepo.js';

export interface RestoreEnergyResult {
  before: number;
  after: number;
  restored: number;
}

/**
 * Safely adds energy to a member's stats (clamped to [0, 100]).
 * Creates the member_stats row if it doesn't exist yet.
 */
export function restoreEnergy(
  guildId: string,
  userId: string,
  amount: number
): RestoreEnergyResult {
  const delta = Math.max(0, Number.isFinite(amount) ? amount : 0);
  if (delta <= 0) {
    const cur = getMemberStats(guildId, userId);
    const val = Math.round(cur.energy);
    return { before: val, after: val, restored: 0 };
  }

  const stats = getMemberStats(guildId, userId);
  const before = Math.max(0, Math.min(100, stats.energy));
  const after = Math.min(100, before + delta);
  stats.energy = after;
  upsertMemberStats(stats);

  return {
    before: Math.round(before),
    after: Math.round(after),
    restored: Math.round(after - before),
  };
}

export interface CampfireRestResult {
  ok: boolean;
  error?: 'disabled' | 'cooldown' | 'energy_full';
  nextRestAtMs?: number;
  energyRestored?: number;
  newEnergy?: number;
}

/**
 * Campfire / Tavern rest: restores configured energy on a cooldown.
 * Does not consume cooldown if the player is already at 100 energy.
 */
export function executeCampfireRest(
  guildId: string,
  userId: string,
  settings: GuildSettings,
  nowMs: number = Date.now()
): CampfireRestResult {
  if (!settings.enableEconomy || !settings.economyRestEnabled) {
    return { ok: false, error: 'disabled' };
  }

  const wallet = getWallet(guildId, userId);
  const cooldownMinutes = Math.max(5, Math.min(1440, settings.economyRestCooldownMinutes ?? 180));
  const cooldownMs = cooldownMinutes * 60 * 1000;
  const lastRestMs = wallet.lastRest ?? 0;

  if (lastRestMs > 0 && nowMs < lastRestMs + cooldownMs) {
    return { ok: false, error: 'cooldown', nextRestAtMs: lastRestMs + cooldownMs };
  }

  const stats = getMemberStats(guildId, userId);
  if (stats.energy >= 100) {
    return { ok: false, error: 'energy_full', newEnergy: 100 };
  }

  const restoreAmount = Math.max(1, Math.min(100, settings.economyRestEnergy ?? 25));
  const res = restoreEnergy(guildId, userId, restoreAmount);
  updateWallet(guildId, userId, { lastRest: nowMs });

  return {
    ok: true,
    energyRestored: res.restored,
    newEnergy: res.after,
    nextRestAtMs: nowMs + cooldownMs,
  };
}

/**
 * Exact wall-clock passive energy regeneration for a guild.
 * Default: 72 hours (3 days) to recover from 0% to 100% energy (~1.39/hr, ~33.3/day).
 * Works independently of Dynamic Roles / Auto Leaderboard / Achievements.
 */
export function processPassiveEnergyRegenForGuild(
  guildId: string,
  settings: GuildSettings,
  nowMs: number = Date.now()
): { updatedRows: number; gain: number } {
  if (!settings.enableEconomy || !settings.economyPassiveEnergyRegenEnabled) {
    return { updatedRows: 0, gain: 0 };
  }

  const hoursToFull = Math.max(1, Math.min(720, settings.economyPassiveEnergyRegenHoursToFull ?? 72));
  const lastAt = settings.economyLastEnergyRegenAt ?? 0;

  // First run after enabling/migration: anchor timestamp without granting a sudden jump
  if (lastAt <= 0 || nowMs <= lastAt) {
    updateGuildSettings(guildId, { economyLastEnergyRegenAt: nowMs });
    return { updatedRows: 0, gain: 0 };
  }

  const elapsedHours = Math.min(hoursToFull, (nowMs - lastAt) / 3_600_000);
  const gain = (100 * elapsedHours) / hoursToFull;

  // Wait until at least 0.05 energy accumulates to avoid unnecessary SQLite writes
  if (gain < 0.05) {
    return { updatedRows: 0, gain: 0 };
  }

  const db = getDb();
  const info = db
    .prepare(
      `UPDATE member_stats
       SET energy = MIN(100, energy + ?)
       WHERE guild_id = ? AND energy < 100`
    )
    .run(gain, guildId);

  updateGuildSettings(guildId, { economyLastEnergyRegenAt: nowMs });
  return { updatedRows: info.changes, gain };
}
