// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Unified RPG Total Power Calculator & Leaderboard
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { getWallet } from '../database/repositories/economyRepo.js';
import { getCombatStats, scaleCritStat, scaleItemStat } from '../database/repositories/inventoryRepo.js';
import { RPG_CLASSES, RPG_PETS, type RpgClassKey, type RpgPetKey } from './rpgClassesPets.js';
import { getActiveTitleBonus, getTitleBonusById } from './rpgAchievements.js';
import { isValidMountKey, MOUNT_MAX_LEVEL } from './rpgMounts.js';

/**
 * Shared combat power weights aligned with `rpgCombat.ts`.
 * Every active pet grants an equal flat rating bonus per level so
 * non-combat pets (fox, owl, cat) rank fairly alongside the wolf.
 */
export const POWER_WEIGHTS = {
  baseHeroPower: 30,
  levelBonus: 4,
  atkWeight: 1.4,
  defWeight: 0.9,
  hpWeight: 0.5,
  baseCritPct: 5,
  maxCritPct: 85,
  critDamageBonusMult: 0.45, // matches 1.45x crit multiplier in rpgCombat.ts
  petPowerPerLevel: 12,
  maxPetLevel: 5,
  mountPowerPerLevel: 8,
  maxMountLevel: MOUNT_MAX_LEVEL,
} as const;

/**
 * Extensible modifier hook for future temporary/permanent buffs, perks, or titles.
 */
export interface PowerBuffModifiers {
  atkFlat?: number;
  defFlat?: number;
  hpFlat?: number;
  critFlat?: number;
  powerFlat?: number;
  atkMult?: number;
  defMult?: number;
  hpMult?: number;
  powerMult?: number;
}

export interface PowerInput {
  rpgLevel: number;
  rpgClass: 'none' | RpgClassKey | string;
  petKey: RpgPetKey | string | null;
  petLevel: number;
  mountKey?: string | null;
  mountLevel?: number;
  attackBonus: number;
  defenseBonus: number;
  healthBonus: number;
  critChanceBonus: number;
  buffs?: PowerBuffModifiers;
}

export interface PowerLeaderboardEntry {
  userId: string;
  power: number;
  balance: number;
  bank: number;
  rpgLevel: number;
}

/**
 * Extension point for RPG buffs (equipped achievement titles, future shrines/potions).
 */
export function getActivePowerBuffs(guildId: string, userId: string): PowerBuffModifiers {
  const titleBonus = getActiveTitleBonus(guildId, userId);
  return {
    atkFlat: titleBonus.atkFlat ?? 0,
    defFlat: titleBonus.defFlat ?? 0,
    hpFlat: titleBonus.hpFlat ?? 0,
    critFlat: titleBonus.critFlat ?? 0,
  };
}

/**
 * Batch extension point for leaderboard queries to avoid N+1 reads.
 */
export function getGuildActivePowerBuffs(guildId: string): Map<string, PowerBuffModifiers> {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT ew.user_id, ew.active_title
       FROM economy_wallets ew
       JOIN rpg_user_achievements a
         ON a.guild_id = ew.guild_id AND a.user_id = ew.user_id AND a.achievement_id = ew.active_title
       WHERE ew.guild_id = ? AND ew.active_title IS NOT NULL AND ew.active_title != ''`
    )
    .all(guildId) as Array<{ user_id: string; active_title: string }>;
  const map = new Map<string, PowerBuffModifiers>();
  for (const r of rows) {
    const tb = getTitleBonusById(r.active_title);
    map.set(r.user_id, {
      atkFlat: tb.atkFlat ?? 0,
      defFlat: tb.defFlat ?? 0,
      hpFlat: tb.hpFlat ?? 0,
      critFlat: tb.critFlat ?? 0,
    });
  }
  return map;
}

/**
 * Pure deterministic calculation of a character's Total Power score.
 * Uses class multipliers (excluding wolf's combat-only atk% so all pets
 * receive an identical per-level rating contribution).
 */
export function calculatePowerScore(input: PowerInput): number {
  const cls =
    input.rpgClass && input.rpgClass !== 'none' && input.rpgClass in RPG_CLASSES
      ? RPG_CLASSES[input.rpgClass as RpgClassKey]
      : null;

  const buffs = input.buffs;
  const buffAtkFlat = buffs?.atkFlat ?? 0;
  const buffDefFlat = buffs?.defFlat ?? 0;
  const buffHpFlat = buffs?.hpFlat ?? 0;
  const buffCritFlat = buffs?.critFlat ?? 0;
  const buffPowerFlat = buffs?.powerFlat ?? 0;
  const buffAtkMult = buffs?.atkMult ?? 1;
  const buffDefMult = buffs?.defMult ?? 1;
  const buffHpMult = buffs?.hpMult ?? 1;
  const buffPowerMult = buffs?.powerMult ?? 1;

  const level = Math.max(1, Number(input.rpgLevel) || 1);
  const levelScore = (level - 1) * POWER_WEIGHTS.levelBonus;

  const atkScore = (Math.max(0, input.attackBonus) + buffAtkFlat)
    * POWER_WEIGHTS.atkWeight
    * (cls?.atkMult ?? 1)
    * buffAtkMult;
  const defScore = (Math.max(0, input.defenseBonus) + buffDefFlat)
    * POWER_WEIGHTS.defWeight
    * (cls?.defMult ?? 1)
    * buffDefMult;
  const hpScore = (Math.max(0, input.healthBonus) + buffHpFlat)
    * POWER_WEIGHTS.hpWeight
    * (cls?.hpMult ?? 1)
    * buffHpMult;

  const totalCritPct = Math.min(
    POWER_WEIGHTS.maxCritPct,
    Math.max(0, POWER_WEIGHTS.baseCritPct + input.critChanceBonus + (cls?.critBonus ?? 0) + buffCritFlat)
  );
  const critMult = 1 + (totalCritPct / 100) * POWER_WEIGHTS.critDamageBonusMult;

  const hasValidPet = Boolean(input.petKey && input.petKey in RPG_PETS);
  const clampedPetLv = hasValidPet
    ? Math.max(1, Math.min(POWER_WEIGHTS.maxPetLevel, Math.round(input.petLevel || 1)))
    : 0;
  const petScore = clampedPetLv * POWER_WEIGHTS.petPowerPerLevel;

  const hasValidMount = isValidMountKey(input.mountKey);
  const clampedMountLv = hasValidMount
    ? Math.max(1, Math.min(POWER_WEIGHTS.maxMountLevel, Math.round(input.mountLevel || 1)))
    : 0;
  const mountScore = clampedMountLv * POWER_WEIGHTS.mountPowerPerLevel;

  const coreScore = (POWER_WEIGHTS.baseHeroPower + levelScore + atkScore + defScore + hpScore) * critMult;
  return Math.max(1, Math.round((coreScore + petScore + mountScore + buffPowerFlat) * buffPowerMult));
}

/**
 * Computes Total Power for a single player in a guild.
 */
export function getPlayerPowerScore(guildId: string, userId: string): number {
  const wallet = getWallet(guildId, userId);
  const combat = getCombatStats(guildId, userId);
  const buffs = getActivePowerBuffs(guildId, userId);
  return calculatePowerScore({
    rpgLevel: wallet.rpgLevel,
    rpgClass: wallet.rpgClass,
    petKey: wallet.petKey,
    petLevel: wallet.petLevel,
    mountKey: wallet.mountKey,
    mountLevel: wallet.mountLevel,
    attackBonus: combat.attackBonus,
    defenseBonus: combat.defenseBonus,
    healthBonus: combat.healthBonus,
    critChanceBonus: combat.critChanceBonus,
    buffs,
  });
}

/**
 * Returns the guild's top players ranked by Total Power using only 2 SQL queries.
 */
export function getTopPower(guildId: string, limit: number = 10): PowerLeaderboardEntry[] {
  const db = getDb();
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));

  const wallets = db
    .prepare(
      `SELECT user_id, balance, bank, rpg_level, rpg_class, pet_key, pet_level, mount_key, mount_level
       FROM economy_wallets
       WHERE guild_id = ?`
    )
    .all(guildId) as Array<{
    user_id: string;
    balance: number;
    bank: number;
    rpg_level: number | null;
    rpg_class: string | null;
    pet_key: string | null;
    pet_level: number | null;
    mount_key: string | null;
    mount_level: number | null;
  }>;

  if (wallets.length === 0) return [];

  const equippedRows = db
    .prepare(
      `SELECT ui.user_id, ui.upgrade_level,
              id.attack_bonus, id.defense_bonus, id.health_bonus, id.crit_chance_bonus
       FROM user_inventory ui
       JOIN item_definitions id ON id.id = ui.item_id
       WHERE ui.guild_id = ? AND ui.equipped = 1`
    )
    .all(guildId) as Array<{
    user_id: string;
    upgrade_level: number | null;
    attack_bonus: number | null;
    defense_bonus: number | null;
    health_bonus: number | null;
    crit_chance_bonus: number | null;
  }>;

  const gearByUser = new Map<string, { atk: number; def: number; hp: number; crit: number }>();
  for (const row of equippedRows) {
    const lv = row.upgrade_level ?? 0;
    let bucket = gearByUser.get(row.user_id);
    if (!bucket) {
      bucket = { atk: 0, def: 0, hp: 0, crit: 0 };
      gearByUser.set(row.user_id, bucket);
    }
    bucket.atk += scaleItemStat(row.attack_bonus ?? 0, lv);
    bucket.def += scaleItemStat(row.defense_bonus ?? 0, lv);
    bucket.hp += scaleItemStat(row.health_bonus ?? 0, lv);
    bucket.crit += scaleCritStat(row.crit_chance_bonus ?? 0, lv);
  }

  const guildBuffs = getGuildActivePowerBuffs(guildId);

  const scored: PowerLeaderboardEntry[] = wallets.map((w) => {
    const gear = gearByUser.get(w.user_id);
    const power = calculatePowerScore({
      rpgLevel: w.rpg_level ?? 1,
      rpgClass: w.rpg_class ?? 'none',
      petKey: w.pet_key ?? null,
      petLevel: w.pet_level ?? 1,
      mountKey: w.mount_key ?? null,
      mountLevel: w.mount_level ?? 1,
      attackBonus: gear?.atk ?? 0,
      defenseBonus: gear?.def ?? 0,
      healthBonus: gear?.hp ?? 0,
      critChanceBonus: gear?.crit ?? 0,
      buffs: guildBuffs.get(w.user_id),
    });
    return {
      userId: w.user_id,
      power,
      balance: w.balance ?? 0,
      bank: w.bank ?? 0,
      rpgLevel: w.rpg_level ?? 1,
    };
  });

  scored.sort((a, b) => {
    if (b.power !== a.power) return b.power - a.power;
    if (b.rpgLevel !== a.rpgLevel) return b.rpgLevel - a.rpgLevel;
    const totalDiff = (b.balance + b.bank) - (a.balance + a.bank);
    if (totalDiff !== 0) return totalDiff;
    return a.userId.localeCompare(b.userId);
  });

  return scored.slice(0, safeLimit);
}
