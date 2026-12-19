// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - RPG Crafting, Salvage & Upgrade (+1..+5) Service
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { addBalance, addShards, getWallet, logTransaction, removeBalance, removeShards } from '../database/repositories/economyRepo.js';
import { getInventoryItem, getItemDefinition, removeFromInventory, setInventoryUpgradeLevel, type ItemRarity } from '../database/repositories/inventoryRepo.js';
import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import { randomInt } from '../utils/random.js';
import { unlockAchievement } from './rpgAchievements.js';

const RARITY_SHARDS: Record<ItemRarity, number> = {
  common: 1,
  uncommon: 2,
  rare: 4,
  epic: 8,
  legendary: 16,
};

export function salvageItem(
  guildId: string,
  userId: string,
  itemId: number,
  settings: GuildSettings
): { ok: boolean; error?: string; coins?: number; shards?: number; itemName?: string } {
  if (!settings.economyEnableRpg || !settings.economyEnableCrafting) {
    return { ok: false, error: 'Crafting is disabled on this server.' };
  }
  const db = getDb();
  const tx = db.transaction(() => {
    const inv = getInventoryItem(guildId, userId, itemId);
    if (!inv || inv.quantity <= 0) return { ok: false, error: 'Item not found in inventory.' };
    if (inv.equipped && inv.quantity <= 1) return { ok: false, error: 'Unequip the item before salvaging.' };
    const def = getItemDefinition(itemId);
    if (!def) return { ok: false, error: 'Item definition missing.' };

    const pct = Math.min(90, Math.max(5, settings.economySalvageCoinPct ?? 35));
    const coins = Math.max(5, Math.floor(def.price * (pct / 100)));
    const shards = RARITY_SHARDS[def.rarity] ?? 1;

    removeFromInventory(guildId, userId, itemId, 1);
    addBalance(guildId, userId, coins);
    addShards(guildId, userId, shards);
    logTransaction(guildId, userId, 'salvage', coins, `Salvaged ${def.name} (+${shards} shards)`);
    return { ok: true, coins, shards, itemName: def.name };
  });
  return tx();
}

export function upgradeItem(
  guildId: string,
  userId: string,
  itemId: number,
  safeMode: boolean,
  settings: GuildSettings
): {
  ok: boolean;
  error?: string;
  succeeded?: boolean;
  newLevel?: number;
  costCoins?: number;
  costShards?: number;
  itemName?: string;
  achievement?: string | null;
} {
  if (!settings.economyEnableRpg || !settings.economyEnableCrafting) {
    return { ok: false, error: 'Crafting is disabled on this server.' };
  }
  const maxLv = Math.min(10, Math.max(1, settings.economyUpgradeMaxLevel ?? 5));
  const inv = getInventoryItem(guildId, userId, itemId);
  if (!inv) return { ok: false, error: 'Item not in inventory.' };
  const def = getItemDefinition(itemId);
  if (!def) return { ok: false, error: 'Item not found.' };
  if (def.type === 'potion') return { ok: false, error: 'Potions cannot be upgraded.' };

  const curLv = Math.max(0, (inv as any).upgradeLevel ?? 0);
  if (curLv >= maxLv) return { ok: false, error: `Already at max level (+${maxLv}).` };

  const baseCost = Math.max(10, settings.economyUpgradeBaseCost ?? 75);
  const costCoins = baseCost * (curLv + 1);
  const costShards = (curLv + 1) * 2 + (safeMode ? 3 : 0);

  const w = getWallet(guildId, userId);
  if (w.shards < costShards) return { ok: false, error: `Need ${costShards} shards (you have ${w.shards}).` };
  if (!removeBalance(guildId, userId, costCoins)) return { ok: false, error: `Need ${costCoins} coins.` };
  removeShards(guildId, userId, costShards);

  const baseRate = Math.min(100, Math.max(10, settings.economyUpgradeSuccessRate ?? 75));
  const chance = Math.max(20, baseRate - curLv * 8);
  const succeeded = randomInt(1, 100) <= chance;

  let newLevel = curLv;
  if (succeeded) {
    newLevel = curLv + 1;
    setInventoryUpgradeLevel(guildId, userId, itemId, newLevel);
  } else if (!safeMode && curLv > 0) {
    newLevel = curLv - 1;
    setInventoryUpgradeLevel(guildId, userId, itemId, newLevel);
  }

  logTransaction(
    guildId,
    userId,
    'craft',
    -costCoins,
    succeeded ? `Upgraded ${def.name} to +${newLevel}` : `Upgrade failed on ${def.name} (+${newLevel})`
  );

  let achievement: string | null = null;
  if (succeeded) {
    if (newLevel >= 1 && unlockAchievement(guildId, userId, 'first_upgrade')) achievement = 'first_upgrade';
    if (newLevel >= 5 && unlockAchievement(guildId, userId, 'max_upgrade')) achievement = 'max_upgrade';
  }

  return { ok: true, succeeded, newLevel, costCoins, costShards, itemName: def.name, achievement };
}
