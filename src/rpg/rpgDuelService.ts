// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Persistent Web/Cross-Platform PvP Duel Service
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { getGlobalEconomyRpgConfig } from '../database/repositories/botSettingsRepo.js';
import { addRpgXp, getWallet, recordDuelOutcome } from '../database/repositories/economyRepo.js';
import { getCombatStats, getEquippedItems } from '../database/repositories/inventoryRepo.js';
import { getMemberStats, upsertMemberStats } from '../database/repositories/memberStatsRepo.js';
import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import { randomInt } from '../utils/random.js';
import { checkWalletAchievements } from './rpgAchievements.js';
import { getActiveModifiers } from './rpgClassesPets.js';
import { calculatePowerScore } from './rpgPowerService.js';
import { incrementQuestProgress } from './rpgQuestsService.js';
import { insertRpgEventStrict } from './rpgFeedRepo.js';
import { flushRpgEventById } from './rpgFeedPublisher.js';
import { t, type Locale } from '../utils/i18n.js';
import {
  generateBattleLog,
  parseBattleLog,
  resolveWeaponPerk,
  resolveWeaponRarity,
  type BattleChoreography,
} from './rpgBattleChoreography.js';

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
  battleLog: BattleChoreography | null;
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
    battleLog: parseBattleLog(row.battle_log_json),
  };
}

export function expireOldDuels(guildId?: string, nowMs: number = Date.now()): void {
  const db = getDb();
  if (guildId) {
    db.prepare(`UPDATE rpg_duels SET status = 'expired' WHERE guild_id = ? AND status = 'pending' AND expires_at <= ?`).run(guildId, nowMs);
  } else {
    db.prepare(`UPDATE rpg_duels SET status = 'expired' WHERE status = 'pending' AND expires_at <= ?`).run(nowMs);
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

export interface ResolveDiscordDuelParams {
  guildId: string;
  externalId: string;
  challengerId: string;
  opponentId: string;
  betCoins: number;
  betEnergy: number;
  taxRate?: number;
  settings: GuildSettings;
  locale: Locale;
  nowMs?: number;
}

export interface ResolveDiscordDuelResult {
  ok: boolean;
  alreadyProcessed: boolean;
  code?: 'CHALLENGER_NO_ENERGY' | 'OPPONENT_NO_ENERGY' | 'INSUFFICIENT_FUNDS';
  duel?: RpgDuelRecord;
  eventId?: number;
  coinOutcome?: { winnerGain: number; loserLoss: number; tax: number };
  winnerCrit?: boolean;
  narrative?: string;
  winnerItems?: ReturnType<typeof getEquippedItems>;
  loserItems?: ReturnType<typeof getEquippedItems>;
  winnerCombat?: ReturnType<typeof getCombatStats>;
  loserCombat?: ReturnType<typeof getCombatStats>;
  winnerTotalPower?: number;
  loserTotalPower?: number;
}

/**
 * Atomically resolves a Discord `/duel`: validates resources, computes outcome,
 * updates energy/mood, coins, XP, quests, achievements, `rpg_duels`, and `rpg_events`
 * (with durable `needs_discord_publish = 1` flag) inside a SINGLE SQLite transaction.
 * Zero Discord API calls happen inside the transaction.
 * Idempotent by `(guild_id, external_id)`.
 */
export function resolveDiscordDuelAtomic(params: ResolveDiscordDuelParams): ResolveDiscordDuelResult {
  const { guildId, externalId, challengerId, opponentId, betCoins, betEnergy, settings, locale } = params;
  const taxRate = params.taxRate ?? 0.05;
  const nowMs = params.nowMs ?? Date.now();
  const db = getDb();

  const tx = db.transaction((): ResolveDiscordDuelResult => {
    // 1. Idempotency check by stable external duel ID
    const existingRow = db
      .prepare(`SELECT * FROM rpg_duels WHERE guild_id = ? AND external_id = ?`)
      .get(guildId, externalId) as any;
    if (existingRow) {
      const existingDuel = mapDuel(existingRow);
      const existingEv = db
        .prepare(`SELECT id FROM rpg_events WHERE guild_id = ? AND external_id = ?`)
        .get(guildId, externalId) as { id: number } | undefined;
      const safeBet = Math.max(0, existingDuel.betCoins);
      const tax = safeBet > 0 ? Math.floor(safeBet * Math.min(0.5, Math.max(0, taxRate))) : 0;
      const winnerGain = Math.max(0, safeBet - tax);
      return {
        ok: true,
        alreadyProcessed: true,
        duel: existingDuel,
        eventId: existingEv?.id,
        coinOutcome: { winnerGain, loserLoss: safeBet, tax },
        winnerCrit: existingDuel.crit,
      };
    }

    // 2. Validate energies and wager balances inside the transaction
    const challengerStats = getMemberStats(guildId, challengerId);
    const opponentStats = getMemberStats(guildId, opponentId);
    if (challengerStats.energy < MIN_ENERGY_TO_DUEL) {
      return { ok: false, alreadyProcessed: false, code: 'CHALLENGER_NO_ENERGY' };
    }
    if (opponentStats.energy < MIN_ENERGY_TO_DUEL) {
      return { ok: false, alreadyProcessed: false, code: 'OPPONENT_NO_ENERGY' };
    }
    const cleanBet = Math.max(0, Math.round(betCoins));
    if (cleanBet > 0) {
      if (getWallet(guildId, challengerId).balance < cleanBet || getWallet(guildId, opponentId).balance < cleanBet) {
        return { ok: false, alreadyProcessed: false, code: 'INSUFFICIENT_FUNDS' };
      }
    }

    // 3. Compute battle outcome
    const challengerCombat = getCombatStats(guildId, challengerId);
    const opponentCombat = getCombatStats(guildId, opponentId);
    const challengerAttack = challengerStats.energy + challengerStats.mood / 5 + challengerCombat.attackBonus;
    const opponentAttack = opponentStats.energy + opponentStats.mood / 5 + opponentCombat.attackBonus;
    const challengerEff = Math.max(1, challengerAttack - opponentCombat.defenseBonus * 0.5);
    const opponentEff = Math.max(1, opponentAttack - challengerCombat.defenseBonus * 0.5);

    const challengerCrit = randomInt(1, 100) <= challengerCombat.critChanceBonus;
    const opponentCrit = randomInt(1, 100) <= opponentCombat.critChanceBonus;
    const challengerPower = (challengerEff + randomInt(0, 30)) * (challengerCrit ? 1.5 : 1);
    const opponentPower = (opponentEff + randomInt(0, 30)) * (opponentCrit ? 1.5 : 1);

    const challengerWins = challengerPower > opponentPower;
    const winnerId = challengerWins ? challengerId : opponentId;
    const loserId = challengerWins ? opponentId : challengerId;
    const winnerStats = challengerWins ? challengerStats : opponentStats;
    const loserStats = challengerWins ? opponentStats : challengerStats;
    const winnerCrit = challengerWins ? challengerCrit : opponentCrit;
    const winnerCombat = challengerWins ? challengerCombat : opponentCombat;
    const loserCombat = challengerWins ? opponentCombat : challengerCombat;

    const actualLoss = Math.min(loserStats.energy, betEnergy);
    const prize = Math.floor(actualLoss * 0.8);
    const adjustedPrize = Math.floor(prize * (1 + winnerCombat.healthBonus / 100));

    // 4. Persist energy/mood changes
    winnerStats.energy = Math.min(100, winnerStats.energy + adjustedPrize);
    winnerStats.mood = Math.min(100, winnerStats.mood + randomInt(3, 8));
    loserStats.energy = Math.max(0, loserStats.energy - actualLoss);
    loserStats.mood = Math.max(0, loserStats.mood - randomInt(2, 5));
    upsertMemberStats(winnerStats);
    upsertMemberStats(loserStats);

    // 5. Persist coins & duel win/loss counters
    const coinOutcome = cleanBet > 0 || settings.enableEconomy
      ? recordDuelOutcome(guildId, winnerId, loserId, cleanBet, taxRate)
      : { winnerGain: 0, loserLoss: 0, tax: 0 };

    // 6. Persist XP & quests
    if (settings.enableEconomy && settings.economyEnableRpg) {
      addRpgXp(guildId, winnerId, 30);
      addRpgXp(guildId, loserId, 10);
      if (settings.economyEnableQuests) {
        incrementQuestProgress(guildId, challengerId, 'duel', 1, settings, nowMs);
        incrementQuestProgress(guildId, opponentId, 'duel', 1, settings, nowMs);
      }
    }

    // 7. Build choreography & narrative
    const winnerItems = getEquippedItems(guildId, winnerId);
    const loserItems = getEquippedItems(guildId, loserId);
    const challengerItems = challengerWins ? winnerItems : loserItems;
    const opponentItems = challengerWins ? loserItems : winnerItems;
    const challengerWallet = getWallet(guildId, challengerId);
    const opponentWallet = getWallet(guildId, opponentId);
    const winnerWallet = challengerWins ? challengerWallet : opponentWallet;
    const loserWallet = challengerWins ? opponentWallet : challengerWallet;
    const winnerTotalPower = calculatePowerScore({
      rpgLevel: winnerWallet.rpgLevel,
      rpgClass: winnerWallet.rpgClass,
      petKey: winnerWallet.petKey,
      petLevel: winnerWallet.petLevel,
      attackBonus: winnerCombat.attackBonus,
      defenseBonus: winnerCombat.defenseBonus,
      healthBonus: winnerCombat.healthBonus,
      critChanceBonus: winnerCombat.critChanceBonus,
    });
    const loserTotalPower = calculatePowerScore({
      rpgLevel: loserWallet.rpgLevel,
      rpgClass: loserWallet.rpgClass,
      petKey: loserWallet.petKey,
      petLevel: loserWallet.petLevel,
      attackBonus: loserCombat.attackBonus,
      defenseBonus: loserCombat.defenseBonus,
      healthBonus: loserCombat.healthBonus,
      critChanceBonus: loserCombat.critChanceBonus,
    });
    const battleLog = generateBattleLog({
      playerWon: challengerWins,
      winnerCrit,
      playerClass: challengerWallet.rpgClass,
      enemyClass: opponentWallet.rpgClass,
      playerPet: challengerWallet.petKey,
      enemyPet: opponentWallet.petKey,
      playerWeaponRarity: resolveWeaponRarity(challengerItems),
      enemyWeaponRarity: resolveWeaponRarity(opponentItems),
      playerWeaponPerk: resolveWeaponPerk(challengerItems, challengerWallet.rpgClass),
      enemyWeaponPerk: resolveWeaponPerk(opponentItems, opponentWallet.rpgClass),
      playerPower: challengerPower,
      enemyPower: opponentPower,
      playerDefense: challengerCombat.defenseBonus,
      enemyDefense: opponentCombat.defenseBonus,
      playerCritChance: challengerCombat.critChanceBonus,
      enemyCritChance: opponentCombat.critChanceBonus,
      playerHealthBonus: challengerCombat.healthBonus,
      enemyHealthBonus: opponentCombat.healthBonus,
    });

    const phraseIndex = randomInt(1, 8);
    let narrative = t(locale, `duel.battle${phraseIndex}`);
    if (winnerCrit) {
      narrative += '\n\n💥 **CRITICAL HIT!**';
    }

    // 8. Persist completed duel row with stable external_id
    const info = db.prepare(`
      INSERT INTO rpg_duels (
        guild_id, external_id, challenger_id, opponent_id, bet_coins, bet_energy,
        status, winner_id, loser_id, energy_won, energy_lost, crit,
        created_at, expires_at, resolved_at, battle_log_json
      ) VALUES (?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      guildId,
      externalId,
      challengerId,
      opponentId,
      cleanBet,
      betEnergy,
      winnerId,
      loserId,
      adjustedPrize,
      actualLoss,
      winnerCrit ? 1 : 0,
      nowMs,
      nowMs,
      nowMs,
      JSON.stringify(battleLog)
    );

    if (settings.economyEnableRpg) {
      checkWalletAchievements(guildId, winnerId);
    }

    // 9. Strictly persist feed event inside the SAME transaction (outbox pattern, NO Discord call here)
    const eventId = insertRpgEventStrict({
      guildId,
      externalId,
      eventType: 'duel_win',
      actorId: winnerId,
      targetId: loserId,
      summary: cleanBet > 0 ? `+${cleanBet}` : 'energy',
      meta: { betCoins: cleanBet, crit: winnerCrit, source: 'discord' },
      needsDiscordPublish: true,
      createdAt: nowMs,
    });

    const row = db.prepare(`SELECT * FROM rpg_duels WHERE id = ?`).get(Number(info.lastInsertRowid)) as any;
    return {
      ok: true,
      alreadyProcessed: false,
      duel: mapDuel(row),
      eventId,
      coinOutcome,
      winnerCrit,
      narrative,
      winnerItems,
      loserItems,
      winnerCombat,
      loserCombat,
      winnerTotalPower,
      loserTotalPower,
    };
  });

  return tx.immediate();
}

/**
 * Persists a completed Discord `/duel` match into `rpg_duels` and records the
 * corresponding server feed event atomically in one transaction.
 */
export function recordCompletedDiscordDuel(params: {
  guildId: string;
  externalId?: string;
  challengerId: string;
  opponentId: string;
  winnerId: string;
  loserId: string;
  betCoins: number;
  betEnergy: number;
  energyWon: number;
  energyLost: number;
  crit: boolean;
  battleLog?: BattleChoreography | null;
  settings: GuildSettings;
  nowMs?: number;
}): RpgDuelRecord {
  const nowMs = params.nowMs ?? Date.now();
  const db = getDb();
  let eventId: number | null = null;
  const duel = db.transaction(() => {
    if (params.externalId) {
      const existing = db
        .prepare(`SELECT * FROM rpg_duels WHERE guild_id = ? AND external_id = ?`)
        .get(params.guildId, params.externalId) as any;
      if (existing) return mapDuel(existing);
    }

    const info = db.prepare(`
      INSERT INTO rpg_duels (
        guild_id, external_id, challenger_id, opponent_id, bet_coins, bet_energy,
        status, winner_id, loser_id, energy_won, energy_lost, crit,
        created_at, expires_at, resolved_at, battle_log_json
      ) VALUES (?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      params.guildId,
      params.externalId ?? null,
      params.challengerId,
      params.opponentId,
      params.betCoins,
      params.betEnergy,
      params.winnerId,
      params.loserId,
      params.energyWon,
      params.energyLost,
      params.crit ? 1 : 0,
      nowMs,
      nowMs,
      nowMs,
      params.battleLog ? JSON.stringify(params.battleLog) : null
    );

    if (params.settings.economyEnableRpg) {
      checkWalletAchievements(params.guildId, params.winnerId);
    }

    eventId = insertRpgEventStrict({
      guildId: params.guildId,
      externalId: params.externalId ?? null,
      eventType: 'duel_win',
      actorId: params.winnerId,
      targetId: params.loserId,
      summary: params.betCoins > 0 ? `+${params.betCoins}` : 'energy',
      meta: { betCoins: params.betCoins, crit: params.crit, source: 'discord' },
      needsDiscordPublish: true,
      createdAt: nowMs,
    });

    const row = db.prepare(`SELECT * FROM rpg_duels WHERE id = ?`).get(Number(info.lastInsertRowid)) as any;
    return mapDuel(row);
  }).immediate();

  if (eventId !== null) {
    void flushRpgEventById(eventId).catch(() => {});
  }
  return duel;
}

export function createWebDuelChallenge(
  guildId: string,
  challengerId: string,
  opponentId: string,
  betCoins: number,
  settings: GuildSettings,
  nowMs: number = Date.now()
): { ok: boolean; error?: string; code?: string; retryAfterMs?: number; duel?: RpgDuelRecord } {
  if (!settings.enableEconomy) {
    return { ok: false, code: 'MODULE_DISABLED', error: 'Economy module is disabled on this server' };
  }
  if (challengerId === opponentId) return { ok: false, code: 'INVALID_TARGET', error: 'Cannot duel yourself' };
  const globalCfg = getGlobalEconomyRpgConfig();
  const cleanBet = Math.max(0, Math.round(betCoins));

  if (cleanBet > 0) {
    if (!settings.economyEnableDuels || !globalCfg.allowDuelsCoinsGlobal) {
      return { ok: false, code: 'MODULE_DISABLED', error: 'Coin wager duels are disabled on this server' };
    }
    const maxBet = Math.min(globalCfg.maxDuelBet, settings.economyDuelMaxBet ?? 1000);
    if (cleanBet > maxBet) {
      return { ok: false, code: 'BET_TOO_HIGH', error: `Max duel wager is ${maxBet}` };
    }
    if (getWallet(guildId, challengerId).balance < cleanBet) {
      return { ok: false, code: 'INSUFFICIENT_FUNDS', error: 'Insufficient balance for wager' };
    }
    if (getWallet(guildId, opponentId).balance < cleanBet) {
      return { ok: false, code: 'OPPONENT_INSUFFICIENT_FUNDS', error: 'Opponent does not have enough coins for this wager' };
    }
  }

  expireOldDuels(guildId, nowMs);
  const db = getDb();
  const last = db.prepare(`
    SELECT created_at FROM rpg_duels
    WHERE guild_id = ? AND challenger_id = ? AND status IN ('pending', 'completed')
    ORDER BY id DESC LIMIT 1
  `).get(guildId, challengerId) as { created_at: number } | undefined;

  if (last && nowMs - last.created_at < WEB_DUEL_COOLDOWN_MS) {
    return { ok: false, code: 'COOLDOWN', error: 'Duel cooldown active', retryAfterMs: last.created_at + WEB_DUEL_COOLDOWN_MS - nowMs };
  }

  const cStats = getMemberStats(guildId, challengerId);
  if (cStats.energy < MIN_ENERGY_TO_DUEL) {
    return { ok: false, code: 'NO_ENERGY', error: `Need at least ${MIN_ENERGY_TO_DUEL} energy to duel` };
  }

  const betEnergy = Math.max(MIN_ENERGY_TO_DUEL, Math.floor(cStats.energy * (randomInt(10, 30) / 100)));
  const res = db.prepare(`
    INSERT INTO rpg_duels (guild_id, challenger_id, opponent_id, bet_coins, bet_energy, status, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
  `).run(guildId, challengerId, opponentId, cleanBet, betEnergy, nowMs, nowMs + WEB_DUEL_EXPIRE_MS);

  const row = db.prepare(`SELECT * FROM rpg_duels WHERE id = ?`).get(Number(res.lastInsertRowid)) as any;
  return { ok: true, duel: mapDuel(row) };
}

export function acceptWebDuel(
  guildId: string,
  duelId: number,
  userId: string,
  settings: GuildSettings,
  nowMs: number = Date.now()
): { ok: boolean; error?: string; code?: string; duel?: RpgDuelRecord } {
  if (!settings.enableEconomy) {
    return { ok: false, code: 'MODULE_DISABLED', error: 'Economy module is disabled on this server' };
  }

  expireOldDuels(guildId, nowMs);
  const db = getDb();
  const tx = db.transaction(() => {
    const row = db.prepare(`SELECT * FROM rpg_duels WHERE id = ? AND guild_id = ?`).get(duelId, guildId) as any;
    if (!row || row.status !== 'pending') return { ok: false, code: 'DUEL_NOT_PENDING', error: 'Duel is no longer pending' };
    if (row.expires_at <= nowMs) {
      db.prepare(`UPDATE rpg_duels SET status = 'expired' WHERE id = ? AND status = 'pending'`).run(duelId);
      return { ok: false, code: 'DUEL_EXPIRED', error: 'Duel challenge has expired' };
    }
    if (row.opponent_id !== userId) return { ok: false, code: 'FORBIDDEN', error: 'Only the challenged player can accept' };

    const challengerId = row.challenger_id as string;
    const opponentId = row.opponent_id as string;
    const betCoins = Math.max(0, row.bet_coins ?? 0);
    const betEnergy = Math.max(MIN_ENERGY_TO_DUEL, row.bet_energy ?? MIN_ENERGY_TO_DUEL);

    // Re-validate coin wager permissions and max bet at completion time
    if (betCoins > 0) {
      const globalCfg = getGlobalEconomyRpgConfig();
      if (!settings.economyEnableDuels || !globalCfg.allowDuelsCoinsGlobal) {
        return { ok: false, code: 'MODULE_DISABLED', error: 'Coin wager duels are disabled on this server' };
      }
      const maxBet = Math.min(globalCfg.maxDuelBet, settings.economyDuelMaxBet ?? 1000);
      if (betCoins > maxBet) {
        return { ok: false, code: 'BET_TOO_HIGH', error: `Max duel wager is ${maxBet}` };
      }
    }

    const cStats = getMemberStats(guildId, challengerId);
    const oStats = getMemberStats(guildId, opponentId);
    // Policy: both participants must still meet MIN_ENERGY_TO_DUEL when resolving the duel
    if (cStats.energy < MIN_ENERGY_TO_DUEL) {
      return { ok: false, code: 'CHALLENGER_NO_ENERGY', error: 'Challenger no longer has enough energy' };
    }
    if (oStats.energy < MIN_ENERGY_TO_DUEL) {
      return { ok: false, code: 'NO_ENERGY', error: `Need at least ${MIN_ENERGY_TO_DUEL} energy` };
    }
    if (betCoins > 0) {
      if (getWallet(guildId, challengerId).balance < betCoins || getWallet(guildId, opponentId).balance < betCoins) {
        return { ok: false, code: 'INSUFFICIENT_FUNDS', error: 'Insufficient coins for wager' };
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

    const cWallet = getWallet(guildId, challengerId);
    const oWallet = getWallet(guildId, opponentId);
    const cEquipped = getEquippedItems(guildId, challengerId);
    const oEquipped = getEquippedItems(guildId, opponentId);
    const battleLog = generateBattleLog({
      playerWon: cWins,
      winnerCrit,
      playerClass: cWallet.rpgClass,
      enemyClass: oWallet.rpgClass,
      playerPet: cWallet.petKey,
      enemyPet: oWallet.petKey,
      playerWeaponRarity: resolveWeaponRarity(cEquipped),
      enemyWeaponRarity: resolveWeaponRarity(oEquipped),
      playerWeaponPerk: resolveWeaponPerk(cEquipped, cWallet.rpgClass),
      enemyWeaponPerk: resolveWeaponPerk(oEquipped, oWallet.rpgClass),
      playerPower: cPower,
      enemyPower: oPower,
      playerDefense: cCombat.defenseBonus,
      enemyDefense: oCombat.defenseBonus,
      playerCritChance: cCombat.critChanceBonus + cMods.critBonus,
      enemyCritChance: oCombat.critChanceBonus + oMods.critBonus,
      playerHealthBonus: cCombat.healthBonus,
      enemyHealthBonus: oCombat.healthBonus,
    });

    const updatedRow = db.prepare(`
      UPDATE rpg_duels
      SET status = 'completed', winner_id = ?, loser_id = ?, energy_won = ?, energy_lost = ?, crit = ?, resolved_at = ?, battle_log_json = ?
      WHERE id = ? AND status = 'pending'
    `).run(winnerId, loserId, energyWon, actualLoss, winnerCrit ? 1 : 0, nowMs, JSON.stringify(battleLog), duelId);
    if (updatedRow.changes !== 1) {
      return { ok: false, code: 'DUEL_NOT_PENDING', error: 'Duel is no longer pending' };
    }

    winnerStats.energy = Math.min(100, winnerStats.energy + energyWon);
    winnerStats.mood = Math.min(100, winnerStats.mood + randomInt(3, 8));
    loserStats.energy = Math.max(0, loserStats.energy - actualLoss);
    loserStats.mood = Math.max(0, loserStats.mood - randomInt(2, 5));
    upsertMemberStats(winnerStats);
    upsertMemberStats(loserStats);

    recordDuelOutcome(guildId, winnerId, loserId, betCoins);

    if (settings.economyEnableRpg) {
      addRpgXp(guildId, winnerId, 30);
      addRpgXp(guildId, loserId, 10);
      incrementQuestProgress(guildId, challengerId, 'duel', 1, settings, nowMs);
      incrementQuestProgress(guildId, opponentId, 'duel', 1, settings, nowMs);
      checkWalletAchievements(guildId, winnerId);
    }

    const eventId = insertRpgEventStrict({
      guildId,
      externalId: `web_duel:${duelId}`,
      eventType: 'duel_win',
      actorId: winnerId,
      targetId: loserId,
      summary: betCoins > 0 ? `+${betCoins}` : 'energy',
      meta: { betCoins, crit: winnerCrit },
      needsDiscordPublish: true,
      createdAt: nowMs,
    });

    const updated = db.prepare(`SELECT * FROM rpg_duels WHERE id = ?`).get(duelId) as any;
    return { ok: true, duel: mapDuel(updated), _eventId: eventId };
  });
  const res = tx.immediate();
  if ('_eventId' in res && typeof res._eventId === 'number') {
    void flushRpgEventById(res._eventId).catch(() => {});
  }
  if (!res.ok) return { ok: res.ok, error: res.error, code: res.code };
  return { ok: res.ok, duel: res.duel };
}

export function cancelOrDeclineWebDuel(
  guildId: string,
  duelId: number,
  userId: string,
  action: 'decline' | 'cancel',
  nowMs: number = Date.now()
): { ok: boolean; error?: string; code?: string } {
  expireOldDuels(guildId, nowMs);
  const db = getDb();
  const tx = db.transaction(() => {
    const row = db.prepare(`SELECT * FROM rpg_duels WHERE id = ? AND guild_id = ?`).get(duelId, guildId) as any;
    if (!row || row.status !== 'pending') return { ok: false, code: 'DUEL_NOT_PENDING', error: 'Duel is no longer pending' };
    if (action === 'decline' && row.opponent_id !== userId) return { ok: false, code: 'FORBIDDEN', error: 'Forbidden' };
    if (action === 'cancel' && row.challenger_id !== userId) return { ok: false, code: 'FORBIDDEN', error: 'Forbidden' };

    const status = action === 'decline' ? 'declined' : 'cancelled';
    const res = db
      .prepare(`UPDATE rpg_duels SET status = ?, resolved_at = ? WHERE id = ? AND status = 'pending'`)
      .run(status, nowMs, duelId);
    if (res.changes !== 1) return { ok: false, code: 'DUEL_NOT_PENDING', error: 'Duel is no longer pending' };
    return { ok: true };
  });
  return tx.immediate();
}
