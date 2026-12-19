// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Persistent Web/Cross-Platform PvP Duel Service
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { getGlobalEconomyRpgConfig } from '../database/repositories/botSettingsRepo.js';
import { addRpgXp, getWallet, recordDuelOutcome } from '../database/repositories/economyRepo.js';
import { getCombatStats } from '../database/repositories/inventoryRepo.js';
import { getMemberStats, upsertMemberStats } from '../database/repositories/memberStatsRepo.js';
import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import { randomInt } from '../utils/random.js';
import { checkWalletAchievements } from './rpgAchievements.js';
import { getActiveModifiers } from './rpgClassesPets.js';
import { incrementQuestProgress } from './rpgQuestsService.js';
import { recordRpgEvent } from './rpgFeedRepo.js';

export const MIN_ENERGY_TO_DUEL = 10;
const WEB_DUEL_EXPIRE_MS = 10 * 60 * 1000; // 10 min for async web challenges
const WEB_DUEL_COOLDOWN_MS = 5 * 60 * 1000;

export interface RpgDuelRecord {
  id: number;
  guildId: string;
  challengerId: string;
  opponentId: string;
  betCoins: number;
  betEnergy: number;
  status: 'pending' | 'completed' | 'declined' | 'cancelled' | 'expired';
  winnerId: string | null;
  loserId: string | null;
  energyWon: number;
  energyLost: number;
  crit: boolean;
  createdAt: number;
  expiresAt: number;
  resolvedAt: number | null;
}

function mapDuel(row: any): RpgDuelRecord {
  return {
    id: row.id,
    guildId: row.guild_id,
    challengerId: row.challenger_id,
    opponentId: row.opponent_id,
    betCoins: row.bet_coins ?? 0,
    betEnergy: row.bet_energy ?? MIN_ENERGY_TO_DUEL,
    status: row.status,
    winnerId: row.winner_id ?? null,
    loserId: row.loser_id ?? null,
    energyWon: row.energy_won ?? 0,
    energyLost: row.energy_lost ?? 0,
    crit: row.crit === 1,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    resolvedAt: row.resolved_at ?? null,
  };
}

export function expireOldDuels(guildId?: string): void {
  const db = getDb();
  const now = Date.now();
  if (guildId) {
    db.prepare(`UPDATE rpg_duels SET status = 'expired' WHERE guild_id = ? AND status = 'pending' AND expires_at <= ?`).run(guildId, now);
  } else {
    db.prepare(`UPDATE rpg_duels SET status = 'expired' WHERE status = 'pending' AND expires_at <= ?`).run(now);
  }
}

export function getPlayerDuels(guildId: string, userId: string, limit = 15): RpgDuelRecord[] {
  expireOldDuels(guildId);
  const db = getDb();
  const rows = db.prepare(`
    SELECT * FROM rpg_duels
    WHERE guild_id = ? AND (challenger_id = ? OR opponent_id = ?)
    ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, id DESC
    LIMIT ?
  `).all(guildId, userId, userId, limit) as any[];
  return rows.map(mapDuel);
}

export function createWebDuelChallenge(
  guildId: string,
  challengerId: string,
  opponentId: string,
  betCoins: number,
  settings: GuildSettings
): { ok: boolean; error?: string; retryAfterMs?: number; duel?: RpgDuelRecord } {
  if (challengerId === opponentId) return { ok: false, error: 'Cannot duel yourself' };
  const globalCfg = getGlobalEconomyRpgConfig();
  const cleanBet = Math.max(0, Math.round(betCoins));

  if (cleanBet > 0) {
    if (!settings.enableEconomy || !settings.economyEnableDuels || !globalCfg.allowDuelsCoinsGlobal) {
      return { ok: false, error: 'Coin wager duels are disabled on this server' };
    }
    const maxBet = Math.min(globalCfg.maxDuelBet, settings.economyDuelMaxBet ?? 1000);
    if (cleanBet > maxBet) {
      return { ok: false, error: `Max duel wager is ${maxBet}` };
    }
    if (getWallet(guildId, challengerId).balance < cleanBet) {
      return { ok: false, error: 'Insufficient balance for wager' };
    }
    if (getWallet(guildId, opponentId).balance < cleanBet) {
      return { ok: false, error: 'Opponent does not have enough coins for this wager' };
    }
  }

  expireOldDuels(guildId);
  const db = getDb();
  const now = Date.now();
  const last = db.prepare(`
    SELECT created_at FROM rpg_duels
    WHERE guild_id = ? AND challenger_id = ? AND status IN ('pending', 'completed')
    ORDER BY id DESC LIMIT 1
  `).get(guildId, challengerId) as { created_at: number } | undefined;

  if (last && now - last.created_at < WEB_DUEL_COOLDOWN_MS) {
    return { ok: false, error: 'Duel cooldown active', retryAfterMs: last.created_at + WEB_DUEL_COOLDOWN_MS - now };
  }

  const cStats = getMemberStats(guildId, challengerId);
  if (cStats.energy < MIN_ENERGY_TO_DUEL) {
    return { ok: false, error: `Need at least ${MIN_ENERGY_TO_DUEL} energy to duel` };
  }

  const betEnergy = Math.max(MIN_ENERGY_TO_DUEL, Math.floor(cStats.energy * (randomInt(10, 30) / 100)));
  const res = db.prepare(`
    INSERT INTO rpg_duels (guild_id, challenger_id, opponent_id, bet_coins, bet_energy, status, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
  `).run(guildId, challengerId, opponentId, cleanBet, betEnergy, now, now + WEB_DUEL_EXPIRE_MS);

  const row = db.prepare(`SELECT * FROM rpg_duels WHERE id = ?`).get(Number(res.lastInsertRowid)) as any;
  return { ok: true, duel: mapDuel(row) };
}

export function acceptWebDuel(
  guildId: string,
  duelId: number,
  userId: string,
  settings: GuildSettings
): { ok: boolean; error?: string; duel?: RpgDuelRecord } {
  expireOldDuels(guildId);
  const db = getDb();
  const tx = db.transaction(() => {
    const row = db.prepare(`SELECT * FROM rpg_duels WHERE id = ? AND guild_id = ?`).get(duelId, guildId) as any;
    if (!row || row.status !== 'pending') return { ok: false, error: 'Duel is no longer pending' };
    if (row.opponent_id !== userId) return { ok: false, error: 'Only the challenged player can accept' };

    const challengerId = row.challenger_id as string;
    const opponentId = row.opponent_id as string;
    const betCoins = Math.max(0, row.bet_coins ?? 0);
    const betEnergy = Math.max(MIN_ENERGY_TO_DUEL, row.bet_energy ?? MIN_ENERGY_TO_DUEL);

    const cStats = getMemberStats(guildId, challengerId);
    const oStats = getMemberStats(guildId, opponentId);
    if (oStats.energy < MIN_ENERGY_TO_DUEL) return { ok: false, error: `Need at least ${MIN_ENERGY_TO_DUEL} energy` };
    if (betCoins > 0) {
      if (getWallet(guildId, challengerId).balance < betCoins || getWallet(guildId, opponentId).balance < betCoins) {
        return { ok: false, error: 'Insufficient coins for wager' };
      }
    }

    const cCombat = getCombatStats(guildId, challengerId);
    const oCombat = getCombatStats(guildId, opponentId);
    const cMods = getActiveModifiers(guildId, challengerId);
    const oMods = getActiveModifiers(guildId, opponentId);

    const cBase = (cStats.energy + cStats.mood / 5 + cCombat.attackBonus) * cMods.atkMult;
    const oBase = (oStats.energy + oStats.mood / 5 + oCombat.attackBonus) * oMods.atkMult;
    const cEff = Math.max(1, cBase - oCombat.defenseBonus * 0.5 * oMods.defMult);
    const oEff = Math.max(1, oBase - cCombat.defenseBonus * 0.5 * cMods.defMult);

    const cCrit = randomInt(1, 100) <= Math.min(80, cCombat.critChanceBonus + cMods.critBonus);
    const oCrit = randomInt(1, 100) <= Math.min(80, oCombat.critChanceBonus + oMods.critBonus);
    const cPower = (cEff + randomInt(0, 30)) * (cCrit ? 1.5 : 1);
    const oPower = (oEff + randomInt(0, 30)) * (oCrit ? 1.5 : 1);

    const cWins = cPower >= oPower;
    const winnerId = cWins ? challengerId : opponentId;
    const loserId = cWins ? opponentId : challengerId;
    const winnerStats = cWins ? cStats : oStats;
    const loserStats = cWins ? oStats : cStats;
    const winnerCombat = cWins ? cCombat : oCombat;
    const winnerCrit = cWins ? cCrit : oCrit;

    const actualLoss = Math.min(loserStats.energy, betEnergy);
    const energyWon = Math.floor(actualLoss * 0.8 * (1 + winnerCombat.healthBonus / 100));

    winnerStats.energy = Math.min(100, winnerStats.energy + energyWon);
    winnerStats.mood = Math.min(100, winnerStats.mood + randomInt(3, 8));
    loserStats.energy = Math.max(0, loserStats.energy - actualLoss);
    loserStats.mood = Math.max(0, loserStats.mood - randomInt(2, 5));
    upsertMemberStats(winnerStats);
    upsertMemberStats(loserStats);

    if (betCoins > 0) {
      recordDuelOutcome(guildId, winnerId, loserId, betCoins);
    } else {
      recordDuelOutcome(guildId, winnerId, loserId, 0);
    }

    if (settings.economyEnableRpg) {
      addRpgXp(guildId, winnerId, 30);
      addRpgXp(guildId, loserId, 10);
      incrementQuestProgress(guildId, challengerId, 'duel', 1, settings);
      incrementQuestProgress(guildId, opponentId, 'duel', 1, settings);
      checkWalletAchievements(guildId, winnerId);
    }

    const now = Date.now();
    db.prepare(`
      UPDATE rpg_duels
      SET status = 'completed', winner_id = ?, loser_id = ?, energy_won = ?, energy_lost = ?, crit = ?, resolved_at = ?
      WHERE id = ?
    `).run(winnerId, loserId, energyWon, actualLoss, winnerCrit ? 1 : 0, now, duelId);

    recordRpgEvent({
      guildId,
      eventType: 'duel_win',
      actorId: winnerId,
      targetId: loserId,
      summary: betCoins > 0 ? `+${betCoins}` : 'energy',
      meta: { betCoins, crit: winnerCrit },
    });

    const updated = db.prepare(`SELECT * FROM rpg_duels WHERE id = ?`).get(duelId) as any;
    return { ok: true, duel: mapDuel(updated) };
  });
  return tx();
}

export function cancelOrDeclineWebDuel(
  guildId: string,
  duelId: number,
  userId: string,
  action: 'decline' | 'cancel'
): { ok: boolean; error?: string } {
  expireOldDuels(guildId);
  const db = getDb();
  const row = db.prepare(`SELECT * FROM rpg_duels WHERE id = ? AND guild_id = ?`).get(duelId, guildId) as any;
  if (!row || row.status !== 'pending') return { ok: false, error: 'Duel is no longer pending' };
  if (action === 'decline' && row.opponent_id !== userId) return { ok: false, error: 'Forbidden' };
  if (action === 'cancel' && row.challenger_id !== userId) return { ok: false, error: 'Forbidden' };

  const status = action === 'decline' ? 'declined' : 'cancelled';
  db.prepare(`UPDATE rpg_duels SET status = ?, resolved_at = ? WHERE id = ?`).run(status, Date.now(), duelId);
  return { ok: true };
}
