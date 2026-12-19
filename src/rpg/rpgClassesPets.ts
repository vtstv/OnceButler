// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - RPG Classes & Pets Service
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { getWallet, logTransaction, removeBalance, removeShards, updateWallet } from '../database/repositories/economyRepo.js';
import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import type { Locale } from '../utils/i18n.js';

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
    label: { en: 'Warrior', ru: 'Воин', de: 'Krieger' },
    desc: { en: '+15% ATK', ru: '+15% к атаке', de: '+15% ANG' },
    atkMult: 1.15, defMult: 1, hpMult: 1, critBonus: 0, lootBonus: 0, xpMult: 1, bossDmgMult: 1.05,
  },
  rogue: {
    key: 'rogue', emoji: '🗡️',
    label: { en: 'Rogue', ru: 'Разбойник', de: 'Schurke' },
    desc: { en: '+10% Crit, +10% Loot', ru: '+10% крит, +10% лут', de: '+10% Krit, +10% Beute' },
    atkMult: 1.05, defMult: 0.95, hpMult: 1, critBonus: 10, lootBonus: 10, xpMult: 1, bossDmgMult: 1.05,
  },
  mage: {
    key: 'mage', emoji: '🔮',
    label: { en: 'Mage', ru: 'Маг', de: 'Magier' },
    desc: { en: '+15% XP, +15% Boss DMG', ru: '+15% XP, +15% урон по боссу', de: '+15% XP, +15% Boss-Schaden' },
    atkMult: 1.05, defMult: 0.9, hpMult: 1, critBonus: 3, lootBonus: 0, xpMult: 1.15, bossDmgMult: 1.15,
  },
  guardian: {
    key: 'guardian', emoji: '🛡️',
    label: { en: 'Guardian', ru: 'Страж', de: 'Wächter' },
    desc: { en: '+20% DEF, +15% HP', ru: '+20% защита, +15% HP', de: '+20% VER, +15% HP' },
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
    label: { en: 'Fox', ru: 'Лиса', de: 'Fuchs' },
    desc: { en: '+10% work coins / lv', ru: '+10% монет с работы / ур.', de: '+10% Arbeitslohn / Lv' },
    workBonusPct: 10, huntAtkPct: 0, xpBonusPct: 0, lootBonusPct: 0,
  },
  wolf: {
    key: 'wolf', emoji: '🐺',
    label: { en: 'Wolf', ru: 'Волк', de: 'Wolf' },
    desc: { en: '+8% hunt ATK / lv', ru: '+8% атака на охоте / ур.', de: '+8% Jagd-ANG / Lv' },
    workBonusPct: 0, huntAtkPct: 8, xpBonusPct: 0, lootBonusPct: 0,
  },
  owl: {
    key: 'owl', emoji: '🦉',
    label: { en: 'Owl', ru: 'Сова', de: 'Eule' },
    desc: { en: '+10% RPG XP / lv', ru: '+10% XP RPG / ур.', de: '+10% RPG-XP / Lv' },
    workBonusPct: 0, huntAtkPct: 0, xpBonusPct: 10, lootBonusPct: 0,
  },
  cat: {
    key: 'cat', emoji: '🐈',
    label: { en: 'Lucky Cat', ru: 'Кот удачи', de: 'Glückskatze' },
    desc: { en: '+5% loot luck / lv', ru: '+5% шанс лута / ур.', de: '+5% Beutechance / Lv' },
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
    if (cost > 0 && !removeBalance(guildId, userId, cost)) {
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
      if (!removeBalance(guildId, userId, costCoins)) return { ok: false, error: 'Insufficient balance.' };
      removeShards(guildId, userId, costShards);
      const nextLv = w.petLevel + 1;
      updateWallet(guildId, userId, { petLevel: nextLv });
      logTransaction(guildId, userId, 'pet', -costCoins, `Upgraded pet ${petKey} to Lv.${nextLv}`);
      return { ok: true, level: nextLv, costCoins, costShards };
    }

    const costCoins = Math.max(0, settings.economyPetUnlockCost ?? 500);
    if (costCoins > 0 && !removeBalance(guildId, userId, costCoins)) {
      return { ok: false, error: 'Insufficient balance.' };
    }
    updateWallet(guildId, userId, { petKey, petLevel: 1, petXp: 0 });
    if (costCoins > 0) logTransaction(guildId, userId, 'pet', -costCoins, `Adopted pet ${petKey}`);
    return { ok: true, level: 1, costCoins, costShards: 0 };
  });
  return tx();
}
