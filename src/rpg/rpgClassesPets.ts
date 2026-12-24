// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - RPG Classes & Pets Service
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { getWallet, logTransaction, removeBalancePreferCashThenBank, removeShards, updateWallet } from '../database/repositories/economyRepo.js';
import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import type { Locale } from '../utils/i18n.js';
import { buildLocaleRecord } from './rpgFormat.js';
import { getActiveTitleBonus } from './rpgAchievements.js';
import { getClassWeaponSpecByPerk, type WeaponPerkKey } from './rpgClassWeapons.js';
import { getMountBonusModifiers } from './rpgMounts.js';

export type RpgClassKey = 'warrior' | 'rogue' | 'mage' | 'guardian';
export type RpgPetKey = 'fox' | 'wolf' | 'owl' | 'cat';

export const RPG_CLASSES: Record<RpgClassKey, {
  key: RpgClassKey;
  emoji: string;
  label: Record<Locale, string>;
  desc: Record<Locale, string>;
  atkMult: number;
  defMult: number;
  hpMult: number;
  critBonus: number;
  lootBonus: number;
  xpMult: number;
  bossDmgMult: number;
}> = {
  warrior: {
    key: 'warrior', emoji: '⚔️',
    get label() { return buildLocaleRecord('rpg.class.warrior.label'); },
    get desc() { return buildLocaleRecord('rpg.class.warrior.desc'); },
    atkMult: 1.12, defMult: 1, hpMult: 1, critBonus: 5, lootBonus: 0, xpMult: 1, bossDmgMult: 1.10,
  },
  rogue: {
    key: 'rogue', emoji: '🗡️',
    get label() { return buildLocaleRecord('rpg.class.rogue.label'); },
    get desc() { return buildLocaleRecord('rpg.class.rogue.desc'); },
    atkMult: 1.05, defMult: 0.95, hpMult: 1, critBonus: 10, lootBonus: 5, xpMult: 1, bossDmgMult: 1.05,
  },
  mage: {
    key: 'mage', emoji: '🔮',
    get label() { return buildLocaleRecord('rpg.class.mage.label'); },
    get desc() { return buildLocaleRecord('rpg.class.mage.desc'); },
    atkMult: 1.05, defMult: 0.9, hpMult: 1, critBonus: 3, lootBonus: 0, xpMult: 1.15, bossDmgMult: 1.15,
  },
  guardian: {
    key: 'guardian', emoji: '🛡️',
    get label() { return buildLocaleRecord('rpg.class.guardian.label'); },
    get desc() { return buildLocaleRecord('rpg.class.guardian.desc'); },
    atkMult: 1, defMult: 1.2, hpMult: 1.15, critBonus: 0, lootBonus: 0, xpMult: 1, bossDmgMult: 1.05,
  },
};

export const RPG_PETS: Record<RpgPetKey, {
  key: RpgPetKey;
  emoji: string;
  label: Record<Locale, string>;
  desc: Record<Locale, string>;
  workBonusPct: number;
  huntAtkPct: number;
  xpBonusPct: number;
  lootBonusPct: number;
}> = {
  fox: {
    key: 'fox', emoji: '🦊',
    get label() { return buildLocaleRecord('rpg.pet.fox.label'); },
    get desc() { return buildLocaleRecord('rpg.pet.fox.desc'); },
    workBonusPct: 15, huntAtkPct: 0, xpBonusPct: 0, lootBonusPct: 0,
  },
  wolf: {
    key: 'wolf', emoji: '🐺',
    get label() { return buildLocaleRecord('rpg.pet.wolf.label'); },
    get desc() { return buildLocaleRecord('rpg.pet.wolf.desc'); },
    workBonusPct: 0, huntAtkPct: 3, xpBonusPct: 0, lootBonusPct: 0,
  },
  owl: {
    key: 'owl', emoji: '🦉',
    get label() { return buildLocaleRecord('rpg.pet.owl.label'); },
    get desc() { return buildLocaleRecord('rpg.pet.owl.desc'); },
    workBonusPct: 0, huntAtkPct: 0, xpBonusPct: 4, lootBonusPct: 0,
  },
  cat: {
    key: 'cat', emoji: '🐈',
    get label() { return buildLocaleRecord('rpg.pet.cat.label'); },
    get desc() { return buildLocaleRecord('rpg.pet.cat.desc'); },
    workBonusPct: 0, huntAtkPct: 0, xpBonusPct: 0, lootBonusPct: 2,
  },
};

export function getActiveModifiers(guildId: string, userId: string): {
  atkMult: number;
  defMult: number;
  hpMult: number;
  critBonus: number;
  lootBonus: number;
  xpMult: number;
  workMult: number;
  bossDmgMult: number;
  huntCoinsPct: number;
  huntCdReductionPct: number;
  titleAtkFlat: number;
  titleDefFlat: number;
  titleHpFlat: number;
  weaponPerk: WeaponPerkKey | null;
} {
  const w = getWallet(guildId, userId);
  const cls = w.rpgClass !== 'none' ? RPG_CLASSES[w.rpgClass] : null;
  const pet = w.petKey ? RPG_PETS[w.petKey] : null;
  const petLv = Math.max(1, w.petLevel || 1);
  const mount = getMountBonusModifiers(w.mountKey, w.mountLevel);
  const title = getActiveTitleBonus(guildId, userId);

  // Check if equipped weapon has a matching class-bound perk
  const db = getDb();
  const weaponRow = db
    .prepare(
      `SELECT id.required_class, id.weapon_perk
       FROM user_inventory ui
       JOIN item_definitions id ON id.id = ui.item_id
       WHERE ui.guild_id = ? AND ui.user_id = ? AND ui.equipped = 1 AND ui.equip_slot = 'weapon'
         AND id.weapon_perk IS NOT NULL
       LIMIT 1`
    )
    .get(guildId, userId) as { required_class: string | null; weapon_perk: string | null } | undefined;
  const perkSpec =
    weaponRow && weaponRow.weapon_perk && (!weaponRow.required_class || weaponRow.required_class === w.rpgClass)
      ? getClassWeaponSpecByPerk(weaponRow.weapon_perk)
      : null;

  return {
    atkMult: (cls?.atkMult ?? 1) + (pet ? (pet.huntAtkPct * petLv) / 100 : 0) + (perkSpec ? perkSpec.passiveAtkPct / 100 : 0),
    defMult: (cls?.defMult ?? 1) + (perkSpec ? perkSpec.passiveDefPct / 100 : 0),
    hpMult: cls?.hpMult ?? 1,
    critBonus: (cls?.critBonus ?? 0) + mount.critBonus + (title.critFlat ?? 0) + (perkSpec?.passiveCritFlat ?? 0),
    lootBonus: (cls?.lootBonus ?? 0) + (pet ? pet.lootBonusPct * petLv : 0) + mount.lootBonus + (title.lootBonusPct ?? 0),
    xpMult: (cls?.xpMult ?? 1) + (pet ? (pet.xpBonusPct * petLv) / 100 : 0) + mount.xpBonusPct / 100 + (title.xpPct ?? 0) / 100,
    workMult: 1 + (pet ? (pet.workBonusPct * petLv) / 100 : 0) + (title.workPct ?? 0) / 100,
    bossDmgMult: (cls?.bossDmgMult ?? 1) + (title.bossDmgPct ?? 0) / 100 + (perkSpec ? perkSpec.passiveBossDmgPct / 100 : 0),
    huntCoinsPct: mount.huntCoinsPct + (title.huntCoinsPct ?? 0),
    huntCdReductionPct: mount.huntCdReductionPct,
    titleAtkFlat: title.atkFlat ?? 0,
    titleDefFlat: title.defFlat ?? 0,
    titleHpFlat: title.hpFlat ?? 0,
    weaponPerk: perkSpec?.perk ?? null,
  };
}

export function selectRpgClass(
  guildId: string,
  userId: string,
  cls: RpgClassKey,
  settings: GuildSettings
): { ok: boolean; error?: string; cost?: number; unequippedItems?: string[] } {
  if (!settings.economyEnableRpg || !settings.economyEnableClasses) {
    return { ok: false, error: 'Classes are disabled on this server.' };
  }
  const db = getDb();
  const tx = db.transaction(() => {
    const w = getWallet(guildId, userId);
    if (w.rpgClass === cls) return { ok: false, error: 'Already selected.' };
    const isFirst = w.rpgClass === 'none';
    const cost = isFirst ? 0 : Math.max(0, settings.economyClassSwitchCost ?? 200);
    if (cost > 0 && !removeBalancePreferCashThenBank(guildId, userId, cost).ok) {
      return { ok: false, error: 'Insufficient balance.' };
    }
    updateWallet(guildId, userId, { rpgClass: cls, lastClassChange: Date.now() });
    if (cost > 0) logTransaction(guildId, userId, 'class', -cost, `Switched class to ${cls}`);

    // Strictly enforce class-bound gear: auto-unequip any item bound to another class
    const incompatible = db
      .prepare(
        `SELECT ui.id AS inv_id, id.name
         FROM user_inventory ui
         JOIN item_definitions id ON id.id = ui.item_id
         WHERE ui.guild_id = ? AND ui.user_id = ? AND ui.equipped = 1
           AND id.required_class IS NOT NULL AND id.required_class != ?`
      )
      .all(guildId, userId, cls) as Array<{ inv_id: number; name: string }>;
    const unequippedItems: string[] = [];
    if (incompatible.length > 0) {
      const unequipStmt = db.prepare(`UPDATE user_inventory SET equipped = 0, equip_slot = NULL WHERE id = ?`);
      for (const row of incompatible) {
        unequipStmt.run(row.inv_id);
        unequippedItems.push(row.name);
      }
    }

    return { ok: true, cost, unequippedItems };
  });
  return tx();
}

export interface OwnedPetRecord {
  petKey: RpgPetKey;
  level: number;
  xp: number;
  acquiredAt: number;
}

function ensureActivePetInCollection(guildId: string, userId: string): void {
  const w = getWallet(guildId, userId);
  if (!w.petKey) return;
  getDb()
    .prepare(
      `INSERT OR IGNORE INTO rpg_user_pets (guild_id, user_id, pet_key, level, xp, acquired_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(guildId, userId, w.petKey, Math.max(1, w.petLevel || 1), Math.max(0, w.petXp || 0), Date.now());
}

export function getUserPetCollection(guildId: string, userId: string): OwnedPetRecord[] {
  ensureActivePetInCollection(guildId, userId);
  const rows = getDb()
    .prepare(
      `SELECT pet_key, level, xp, acquired_at
       FROM rpg_user_pets
       WHERE guild_id = ? AND user_id = ?
       ORDER BY acquired_at ASC, pet_key ASC`
    )
    .all(guildId, userId) as Array<{ pet_key: string; level: number; xp: number; acquired_at: number }>;
  return rows
    .filter((r): r is { pet_key: RpgPetKey; level: number; xp: number; acquired_at: number } => r.pet_key in RPG_PETS)
    .map((r) => ({
      petKey: r.pet_key,
      level: Math.max(1, Math.min(5, r.level ?? 1)),
      xp: Math.max(0, r.xp ?? 0),
      acquiredAt: r.acquired_at,
    }));
}

export type PetAction = 'buy' | 'select' | 'upgrade';

export interface PetActionInput {
  action: PetAction;
  expectedLevel?: number;
  expectedCostCoins?: number;
  expectedCostShards?: number;
}

export type PetActionErrorCode =
  | 'DISABLED'
  | 'ACTION_REQUIRED'
  | 'ALREADY_OWNED'
  | 'NOT_OWNED'
  | 'NOT_ACTIVE'
  | 'MAX_LEVEL'
  | 'STALE_STATE'
  | 'COST_CHANGED'
  | 'INSUFFICIENT_SHARDS'
  | 'INSUFFICIENT_FUNDS';

export interface PetActionResult {
  ok: boolean;
  code?: PetActionErrorCode;
  action?: 'adopted' | 'upgraded' | 'equipped' | 'noop';
  error?: string;
  level?: number;
  xp?: number;
  costCoins?: number;
  costShards?: number;
  currentLevel?: number;
  actualCostCoins?: number;
  actualCostShards?: number;
}

export function getPetUpgradeCost(
  level: number,
  settings: GuildSettings
): { costCoins: number; costShards: number } {
  const curLv = Math.max(1, Math.min(5, Math.round(level || 1)));
  const baseCost = Math.max(0, settings.economyPetUnlockCost ?? 500);
  return {
    costCoins: Math.round(baseCost * 0.6 * curLv),
    costShards: curLv * 3,
  };
}

export function performPetAction(
  guildId: string,
  userId: string,
  petKey: RpgPetKey,
  input: PetActionInput | undefined | null,
  settings: GuildSettings
): PetActionResult {
  if (!settings.economyEnableRpg || !settings.economyEnablePets) {
    return { ok: false, code: 'DISABLED', error: 'Pets are disabled on this server.' };
  }
  if (!input || (input.action !== 'buy' && input.action !== 'select' && input.action !== 'upgrade')) {
    return {
      ok: false,
      code: 'ACTION_REQUIRED',
      error: 'Explicit pet action (buy, select, or upgrade) is required.',
    };
  }

  const db = getDb();
  const tx = db.transaction((): PetActionResult => {
    const w = getWallet(guildId, userId);
    // Preserve active wallet pet in collection before any switch or upgrade
    ensureActivePetInCollection(guildId, userId);

    const existing = db
      .prepare(`SELECT level, xp FROM rpg_user_pets WHERE guild_id = ? AND user_id = ? AND pet_key = ?`)
      .get(guildId, userId, petKey) as { level: number; xp: number } | undefined;

    if (input.action === 'select') {
      if (!existing) {
        return { ok: false, code: 'NOT_OWNED', error: 'Pet is not owned yet.' };
      }
      const savedLv = Math.max(1, Math.min(5, existing.level ?? 1));
      const savedXp = Math.max(0, existing.xp ?? 0);
      if (w.petKey === petKey) {
        // Repeating free selection of the currently active pet is always a no-op
        return { ok: true, action: 'noop', level: savedLv, xp: savedXp, costCoins: 0, costShards: 0 };
      }
      updateWallet(guildId, userId, { petKey, petLevel: savedLv, petXp: savedXp });
      return { ok: true, action: 'equipped', level: savedLv, xp: savedXp, costCoins: 0, costShards: 0 };
    }

    if (input.action === 'buy') {
      if (existing) {
        const savedLv = Math.max(1, Math.min(5, existing.level ?? 1));
        return {
          ok: false,
          code: 'ALREADY_OWNED',
          error: 'Pet is already owned.',
          currentLevel: savedLv,
        };
      }
      const costCoins = Math.max(0, settings.economyPetUnlockCost ?? 500);
      if (costCoins > 0 && !removeBalancePreferCashThenBank(guildId, userId, costCoins).ok) {
        return { ok: false, code: 'INSUFFICIENT_FUNDS', error: 'Insufficient balance.' };
      }
      db.prepare(
        `INSERT INTO rpg_user_pets (guild_id, user_id, pet_key, level, xp, acquired_at)
         VALUES (?, ?, ?, 1, 0, ?)`
      ).run(guildId, userId, petKey, Date.now());
      updateWallet(guildId, userId, { petKey, petLevel: 1, petXp: 0 });
      if (costCoins > 0) logTransaction(guildId, userId, 'pet', -costCoins, `Adopted pet ${petKey}`);
      return { ok: true, action: 'adopted', level: 1, xp: 0, costCoins, costShards: 0 };
    }

    // Explicit 'upgrade' action
    if (!existing) {
      return { ok: false, code: 'NOT_OWNED', error: 'Pet is not owned yet.' };
    }
    if (w.petKey !== petKey) {
      return { ok: false, code: 'NOT_ACTIVE', error: 'Pet must be selected before upgrading.' };
    }
    const curLv = Math.max(1, Math.min(5, existing.level ?? (w.petLevel || 1)));
    const savedXp = Math.max(0, existing.xp ?? 0);

    if (input.expectedLevel === undefined || !Number.isInteger(input.expectedLevel) || input.expectedLevel !== curLv) {
      return {
        ok: false,
        code: 'STALE_STATE',
        error: 'Pet level has changed; please refresh and confirm again.',
        currentLevel: curLv,
      };
    }
    if (curLv >= 5) {
      return { ok: false, code: 'MAX_LEVEL', error: 'Pet is already max level (5).', currentLevel: curLv };
    }

    const { costCoins, costShards } = getPetUpgradeCost(curLv, settings);
    if (
      input.expectedCostCoins === undefined ||
      input.expectedCostShards === undefined ||
      !Number.isFinite(input.expectedCostCoins) ||
      !Number.isFinite(input.expectedCostShards) ||
      Math.round(input.expectedCostCoins) !== costCoins ||
      Math.round(input.expectedCostShards) !== costShards
    ) {
      return {
        ok: false,
        code: 'COST_CHANGED',
        error: 'Pet upgrade cost has changed; please refresh and confirm again.',
        currentLevel: curLv,
        actualCostCoins: costCoins,
        actualCostShards: costShards,
      };
    }

    // Preserve exact debit order: check shards -> debit coins (if > 0) -> debit shards (if > 0)
    if (costShards > 0 && w.shards < costShards) {
      return { ok: false, code: 'INSUFFICIENT_SHARDS', error: `Need ${costShards} shards.` };
    }
    if (costCoins > 0 && !removeBalancePreferCashThenBank(guildId, userId, costCoins).ok) {
      return { ok: false, code: 'INSUFFICIENT_FUNDS', error: 'Insufficient balance.' };
    }
    if (costShards > 0 && !removeShards(guildId, userId, costShards)) {
      throw new Error('Failed to debit shards during pet upgrade');
    }

    const nextLv = curLv + 1;
    const upd = db
      .prepare(
        `UPDATE rpg_user_pets
         SET level = ?
         WHERE guild_id = ? AND user_id = ? AND pet_key = ? AND level = ?`
      )
      .run(nextLv, guildId, userId, petKey, curLv);
    if (upd.changes !== 1) {
      throw new Error('Concurrent pet level modification detected');
    }
    updateWallet(guildId, userId, { petLevel: nextLv });
    if (costCoins > 0) {
      logTransaction(guildId, userId, 'pet', -costCoins, `Upgraded pet ${petKey} to Lv.${nextLv}`);
    }
    return { ok: true, action: 'upgraded', level: nextLv, xp: savedXp, costCoins, costShards };
  });
  return tx.immediate();
}

/**
 * Legacy entrypoint kept strictly safe: refuses to run without an explicit action
 * so old callers/buttons can never silently trigger a paid upgrade.
 */
export function adoptOrUpgradePet(
  guildId: string,
  userId: string,
  petKey: RpgPetKey,
  settings: GuildSettings,
  input?: PetActionInput
): PetActionResult {
  return performPetAction(guildId, userId, petKey, input, settings);
}
