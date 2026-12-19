// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - RPG Classes & Pets Service
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { getWallet, logTransaction, removeBalancePreferCashThenBank, removeShards, updateWallet } from '../database/repositories/economyRepo.js';
import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import type { Locale } from '../utils/i18n.js';
import { buildLocaleRecord } from './rpgFormat.js';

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
    atkMult: 1.15, defMult: 1, hpMult: 1, critBonus: 0, lootBonus: 0, xpMult: 1, bossDmgMult: 1.05,
  },
  rogue: {
    key: 'rogue', emoji: '🗡️',
    get label() { return buildLocaleRecord('rpg.class.rogue.label'); },
    get desc() { return buildLocaleRecord('rpg.class.rogue.desc'); },
    atkMult: 1.05, defMult: 0.95, hpMult: 1, critBonus: 10, lootBonus: 10, xpMult: 1, bossDmgMult: 1.05,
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
    atkMult: 1, defMult: 1.2, hpMult: 1.15, critBonus: 0, lootBonus: 0, xpMult: 1, bossDmgMult: 1,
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
    workBonusPct: 10, huntAtkPct: 0, xpBonusPct: 0, lootBonusPct: 0,
  },
  wolf: {
    key: 'wolf', emoji: '🐺',
    get label() { return buildLocaleRecord('rpg.pet.wolf.label'); },
    get desc() { return buildLocaleRecord('rpg.pet.wolf.desc'); },
    workBonusPct: 0, huntAtkPct: 8, xpBonusPct: 0, lootBonusPct: 0,
  },
  owl: {
    key: 'owl', emoji: '🦉',
    get label() { return buildLocaleRecord('rpg.pet.owl.label'); },
    get desc() { return buildLocaleRecord('rpg.pet.owl.desc'); },
    workBonusPct: 0, huntAtkPct: 0, xpBonusPct: 10, lootBonusPct: 0,
  },
  cat: {
    key: 'cat', emoji: '🐈',
    get label() { return buildLocaleRecord('rpg.pet.cat.label'); },
    get desc() { return buildLocaleRecord('rpg.pet.cat.desc'); },
    workBonusPct: 0, huntAtkPct: 0, xpBonusPct: 0, lootBonusPct: 5,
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
} {
  const w = getWallet(guildId, userId);
  const cls = w.rpgClass !== 'none' ? RPG_CLASSES[w.rpgClass] : null;
  const pet = w.petKey ? RPG_PETS[w.petKey] : null;
  const petLv = Math.max(1, w.petLevel || 1);

  return {
    atkMult: (cls?.atkMult ?? 1) + (pet ? (pet.huntAtkPct * petLv) / 100 : 0),
    defMult: cls?.defMult ?? 1,
    hpMult: cls?.hpMult ?? 1,
    critBonus: cls?.critBonus ?? 0,
    lootBonus: (cls?.lootBonus ?? 0) + (pet ? pet.lootBonusPct * petLv : 0),
    xpMult: (cls?.xpMult ?? 1) + (pet ? (pet.xpBonusPct * petLv) / 100 : 0),
    workMult: 1 + (pet ? (pet.workBonusPct * petLv) / 100 : 0),
    bossDmgMult: cls?.bossDmgMult ?? 1,
  };
}

export function selectRpgClass(
  guildId: string,
  userId: string,
  cls: RpgClassKey,
  settings: GuildSettings
): { ok: boolean; error?: string; cost?: number } {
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
    return { ok: true, cost };
  });
  return tx();
}

export function adoptOrUpgradePet(
  guildId: string,
  userId: string,
  petKey: RpgPetKey,
  settings: GuildSettings
): { ok: boolean; error?: string; level?: number; costCoins?: number; costShards?: number } {
  if (!settings.economyEnableRpg || !settings.economyEnablePets) {
    return { ok: false, error: 'Pets are disabled on this server.' };
  }
  const db = getDb();
  const tx = db.transaction(() => {
    const w = getWallet(guildId, userId);
    if (w.petKey === petKey) {
      if (w.petLevel >= 5) return { ok: false, error: 'Pet is already max level (5).' };
      const costCoins = Math.round((settings.economyPetUnlockCost ?? 500) * 0.6 * w.petLevel);
      const costShards = w.petLevel * 3;
      if (w.shards < costShards) return { ok: false, error: `Need ${costShards} shards.` };
      if (!removeBalancePreferCashThenBank(guildId, userId, costCoins).ok) return { ok: false, error: 'Insufficient balance.' };
      removeShards(guildId, userId, costShards);
      const nextLv = w.petLevel + 1;
      updateWallet(guildId, userId, { petLevel: nextLv });
      logTransaction(guildId, userId, 'pet', -costCoins, `Upgraded pet ${petKey} to Lv.${nextLv}`);
      return { ok: true, level: nextLv, costCoins, costShards };
    }

    const costCoins = Math.max(0, settings.economyPetUnlockCost ?? 500);
    if (costCoins > 0 && !removeBalancePreferCashThenBank(guildId, userId, costCoins).ok) {
      return { ok: false, error: 'Insufficient balance.' };
    }
    updateWallet(guildId, userId, { petKey, petLevel: 1, petXp: 0 });
    if (costCoins > 0) logTransaction(guildId, userId, 'pet', -costCoins, `Adopted pet ${petKey}`);
    return { ok: true, level: 1, costCoins, costShards: 0 };
  });
  return tx();
}
