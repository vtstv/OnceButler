// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Class Weapons, Perks & Loot Weight Balance Tables
// Licensed under MIT License

import { getDb } from '../database/db.js';
import type { ItemRarity } from '../database/repositories/inventoryRepo.js';
import type { RpgClassKey } from './rpgClassesPets.js';
import { randomInt } from '../utils/random.js';

export type WeaponPerkKey = 'cleave' | 'venom' | 'tempest' | 'aegis';
export type BossClassWeaponMode = 'top_n_random' | 'top_n_class' | 'single_raid_roll';
export type LootTierKey = 'easy' | 'normal' | 'hard' | 'boss';

export type RarityWeights = Record<ItemRarity, number>;
export type LootWeightsTable = Record<LootTierKey, RarityWeights>;

export const ITEM_RARITIES: readonly ItemRarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
export const LOOT_TIERS: readonly LootTierKey[] = ['easy', 'normal', 'hard', 'boss'];
export const CLASS_KEYS: readonly RpgClassKey[] = ['warrior', 'rogue', 'mage', 'guardian'];

export const DEFAULT_LOOT_WEIGHTS: LootWeightsTable = {
  easy:   { common: 80, uncommon: 20, rare: 0,  epic: 0,  legendary: 0 },
  normal: { common: 60, uncommon: 32, rare: 8,  epic: 0,  legendary: 0 },
  hard:   { common: 0,  uncommon: 60, rare: 32, epic: 8,  legendary: 0 },
  boss:   { common: 0,  uncommon: 0,  rare: 65, epic: 27, legendary: 8 },
};

export interface ClassWeaponSpec {
  requiredClass: RpgClassKey;
  perk: WeaponPerkKey;
  name: string;
  description: string;
  rarity: ItemRarity;
  price: number;
  attackBonus: number;
  defenseBonus: number;
  healthBonus: number;
  critChanceBonus: number;
  // Passive bonuses active ONLY when equipped by matching class
  passiveBossDmgPct: number;
  passiveAtkPct: number;
  passiveDefPct: number;
  passiveCritFlat: number;
  // Combat trigger parameters (used in battle choreography)
  triggerChancePct: number;
}

export const CLASS_WEAPONS: Record<RpgClassKey, ClassWeaponSpec> = {
  warrior: {
    requiredClass: 'warrior',
    perk: 'cleave',
    name: '🗡️ Thronebreaker Greatsword',
    description: 'Raid relic for Warriors. Sundering Cleave shreds armor for bonus strike damage and boosts raid boss damage.',
    rarity: 'legendary',
    price: 4500,
    attackBonus: 46,
    defenseBonus: 0,
    healthBonus: 12,
    critChanceBonus: 8,
    passiveBossDmgPct: 15,
    passiveAtkPct: 0,
    passiveDefPct: 0,
    passiveCritFlat: 0,
    triggerChancePct: 28,
  },
  rogue: {
    requiredClass: 'rogue',
    perk: 'venom',
    name: '🗡️ Venomfang Daggers',
    description: 'Raid relic for Rogues. Venomous Edge coats blades in toxin, inflicting poison damage over 2-3 turns.',
    rarity: 'legendary',
    price: 4500,
    attackBonus: 40,
    defenseBonus: 0,
    healthBonus: 0,
    critChanceBonus: 14,
    passiveBossDmgPct: 5,
    passiveAtkPct: 0,
    passiveDefPct: 0,
    passiveCritFlat: 5,
    triggerChancePct: 32,
  },
  mage: {
    requiredClass: 'mage',
    perk: 'tempest',
    name: '🔮 Tempest Archstaff',
    description: 'Raid relic for Mages. Tempest Surge unleashes chain lightning or frostbind to disrupt the enemy.',
    rarity: 'legendary',
    price: 4500,
    attackBonus: 42,
    defenseBonus: 0,
    healthBonus: 8,
    critChanceBonus: 10,
    passiveBossDmgPct: 10,
    passiveAtkPct: 5,
    passiveDefPct: 0,
    passiveCritFlat: 0,
    triggerChancePct: 28,
  },
  guardian: {
    requiredClass: 'guardian',
    perk: 'aegis',
    name: '🛡️ Dawnbreak Aegisblade',
    description: 'Raid relic for Guardians. Aegis Reflect absorbs heavy blows and reflects part of the strike back.',
    rarity: 'legendary',
    price: 4500,
    attackBonus: 28,
    defenseBonus: 26,
    healthBonus: 30,
    critChanceBonus: 0,
    passiveBossDmgPct: 5,
    passiveAtkPct: 0,
    passiveDefPct: 10,
    passiveCritFlat: 0,
    triggerChancePct: 32,
  },
};

export const CLASS_WEAPON_LIST: readonly ClassWeaponSpec[] = CLASS_KEYS.map((k) => CLASS_WEAPONS[k]);

export function getClassWeaponSpecByPerk(perk: string | null | undefined): ClassWeaponSpec | null {
  if (!perk) return null;
  return CLASS_WEAPON_LIST.find((w) => w.perk === perk) ?? null;
}

export function getClassWeaponSpecByClass(cls: string | null | undefined): ClassWeaponSpec | null {
  if (!cls || !(cls in CLASS_WEAPONS)) return null;
  return CLASS_WEAPONS[cls as RpgClassKey];
}

export function isValidWeaponPerk(perk: string | null | undefined): perk is WeaponPerkKey {
  return perk === 'cleave' || perk === 'venom' || perk === 'tempest' || perk === 'aegis';
}

export function isValidClassKey(cls: string | null | undefined): cls is RpgClassKey {
  return cls === 'warrior' || cls === 'rogue' || cls === 'mage' || cls === 'guardian';
}

/**
 * Normalizes and validates guild loot rarity weights JSON, filling any missing tiers/rarities from defaults.
 */
export function parseLootWeightsTable(raw: string | null | undefined): LootWeightsTable {
  const result: LootWeightsTable = {
    easy: { ...DEFAULT_LOOT_WEIGHTS.easy },
    normal: { ...DEFAULT_LOOT_WEIGHTS.normal },
    hard: { ...DEFAULT_LOOT_WEIGHTS.hard },
    boss: { ...DEFAULT_LOOT_WEIGHTS.boss },
  };
  if (!raw || typeof raw !== 'string') return result;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return result;
    for (const tier of LOOT_TIERS) {
      const tierObj = (parsed as Record<string, unknown>)[tier];
      if (!tierObj || typeof tierObj !== 'object') continue;
      for (const rarity of ITEM_RARITIES) {
        const val = (tierObj as Record<string, unknown>)[rarity];
        if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
          result[tier][rarity] = Math.min(1000, Math.round(val));
        }
      }
    }
  } catch {
    return result;
  }
  return result;
}

export function serializeLootWeightsTable(raw: unknown): string {
  if (typeof raw === 'string') {
    return JSON.stringify(parseLootWeightsTable(raw));
  }
  if (!raw || typeof raw !== 'object') {
    return JSON.stringify(DEFAULT_LOOT_WEIGHTS);
  }
  return JSON.stringify(parseLootWeightsTable(JSON.stringify(raw)));
}

/**
 * Ensures the 4 default global class weapon definitions exist in `item_definitions`.
 * Safe to call repeatedly (idempotent by `is_default = 1 AND required_class = ? AND weapon_perk = ?`).
 */
export function seedDefaultClassWeapons(targetDb?: ReturnType<typeof getDb>): void {
  const db = targetDb ?? getDb();
  const findStmt = db.prepare(
    `SELECT id FROM item_definitions WHERE is_default = 1 AND required_class = ? AND weapon_perk = ? LIMIT 1`
  );
  const insertStmt = db.prepare(`
    INSERT INTO item_definitions
    (guild_id, name, description, type, rarity, price, attack_bonus, defense_bonus,
     health_bonus, crit_chance_bonus, energy_restore, mood_restore, is_default, enabled,
     required_class, weapon_perk)
    VALUES ('global', ?, ?, 'weapon', ?, ?, ?, ?, ?, ?, 0, 0, 1, 1, ?, ?)
  `);

  for (const w of CLASS_WEAPON_LIST) {
    const existing = findStmt.get(w.requiredClass, w.perk) as { id: number } | undefined;
    if (!existing) {
      insertStmt.run(
        w.name,
        w.description,
        w.rarity,
        w.price,
        w.attackBonus,
        w.defenseBonus,
        w.healthBonus,
        w.critChanceBonus,
        w.requiredClass,
        w.perk
      );
    }
  }
}

export interface ClassWeaponItemRow {
  id: number;
  name: string;
  rarity: ItemRarity;
  requiredClass: RpgClassKey;
  weaponPerk: WeaponPerkKey;
}

/**
 * Returns the persisted `item_definitions` rows for the 4 class weapons (seeding them first if missing).
 */
export function getClassWeaponDefinitions(): ClassWeaponItemRow[] {
  seedDefaultClassWeapons();
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, name, rarity, required_class, weapon_perk
       FROM item_definitions
       WHERE is_default = 1 AND required_class IS NOT NULL AND weapon_perk IS NOT NULL AND enabled = 1
       ORDER BY id ASC`
    )
    .all() as Array<{
      id: number;
      name: string;
      rarity: ItemRarity;
      required_class: RpgClassKey;
      weapon_perk: WeaponPerkKey;
    }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    rarity: r.rarity,
    requiredClass: r.required_class,
    weaponPerk: r.weapon_perk,
  }));
}

export function getClassWeaponDefForClass(cls: RpgClassKey): ClassWeaponItemRow | null {
  const all = getClassWeaponDefinitions();
  return all.find((w) => w.requiredClass === cls) ?? null;
}

export function pickRandomClassWeaponDef(): ClassWeaponItemRow | null {
  const all = getClassWeaponDefinitions();
  if (all.length === 0) return null;
  return all[randomInt(0, all.length - 1)] ?? null;
}

export interface BossClassWeaponDropAward {
  user_id: string;
  itemId: number;
  itemName: string;
  requiredClass: RpgClassKey;
  weaponPerk: WeaponPerkKey;
}

/**
 * Pure selector for raid-boss class weapon drops supporting all 3 configurable modes:
 * - `top_n_random`: each player in top-N (meeting minDmgPct) independently rolls for a random class weapon
 * - `top_n_class`: each player in top-N (meeting minDmgPct) independently rolls for their own class weapon (fallback random if class='none')
 * - `single_raid_roll`: single roll for the whole raid; if it hits, one eligible player wins weighted by damage dealt
 */
export function rollBossClassWeaponDrops(params: {
  enabled: boolean;
  chancePct: number;
  mode: BossClassWeaponMode;
  topN: number;
  minDmgPct: number;
  participants: Array<{ user_id: string; damage: number }>;
  getPlayerClass: (userId: string) => string;
  rollFn?: (min: number, max: number) => number;
}): BossClassWeaponDropAward[] {
  const { enabled, chancePct, mode, topN, minDmgPct, participants, getPlayerClass } = params;
  const rng = params.rollFn ?? randomInt;
  if (!enabled || chancePct <= 0 || participants.length === 0) return [];

  const defs = getClassWeaponDefinitions();
  if (defs.length === 0) return [];

  const totalDamage = participants.reduce((s, p) => s + Math.max(0, p.damage), 0);
  if (totalDamage <= 0) return [];

  const minDmg = (Math.max(0, minDmgPct) / 100) * totalDamage;
  const sorted = [...participants]
    .filter((p) => p.damage > 0 && p.damage + 1e-9 >= minDmg)
    .sort((a, b) => (b.damage !== a.damage ? b.damage - a.damage : a.user_id.localeCompare(b.user_id)));

  if (sorted.length === 0) return [];

  const pickForUser = (userId: string): ClassWeaponItemRow => {
    if (mode === 'top_n_class') {
      const cls = getPlayerClass(userId);
      const matched = defs.find((d) => d.requiredClass === cls);
      if (matched) return matched;
    }
    return defs[rng(0, defs.length - 1)] ?? defs[0];
  };

  const awards: BossClassWeaponDropAward[] = [];
  const safeChance = Math.min(100, Math.max(0, chancePct));

  if (mode === 'single_raid_roll') {
    if (rng(1, 100) <= safeChance) {
      const eligibleTotal = sorted.reduce((s, p) => s + p.damage, 0);
      let ticket = rng(1, Math.max(1, Math.round(eligibleTotal)));
      let winner = sorted[0];
      for (const p of sorted) {
        ticket -= p.damage;
        if (ticket <= 0) {
          winner = p;
          break;
        }
      }
      const chosen = defs[rng(0, defs.length - 1)] ?? defs[0];
      awards.push({
        user_id: winner.user_id,
        itemId: chosen.id,
        itemName: chosen.name,
        requiredClass: chosen.requiredClass,
        weaponPerk: chosen.weaponPerk,
      });
    }
    return awards;
  }

  const limit = Math.max(1, Math.min(20, topN));
  for (const p of sorted.slice(0, limit)) {
    if (rng(1, 100) <= safeChance) {
      const chosen = pickForUser(p.user_id);
      awards.push({
        user_id: p.user_id,
        itemId: chosen.id,
        itemName: chosen.name,
        requiredClass: chosen.requiredClass,
        weaponPerk: chosen.weaponPerk,
      });
    }
  }
  return awards;
}
