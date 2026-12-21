// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - RPG Crafting, Salvage & Upgrade (+1..+5) Service
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { addBalance, addShards, getWallet, logTransaction, removeBalancePreferCashThenBank, removeShards } from '../database/repositories/economyRepo.js';
import { getInventoryItem, getItemDefinition, addToInventory, removeFromInventory, setInventoryUpgradeLevel, type ItemRarity } from '../database/repositories/inventoryRepo.js';
import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import { randomInt } from '../utils/random.js';
import { unlockAchievement } from './rpgAchievements.js';
import { recordRpgEvent } from './rpgFeedRepo.js';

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

export type BulkSalvageMode = 'duplicates' | 'common' | 'common_uncommon';

export function salvageBulkItems(
  guildId: string,
  userId: string,
  mode: BulkSalvageMode,
  settings: GuildSettings
): { ok: boolean; error?: string; count?: number; coins?: number; shards?: number } {
  if (!settings.economyEnableRpg || !settings.economyEnableCrafting) {
    return { ok: false, error: 'Crafting is disabled on this server.' };
  }
  const db = getDb();
  const tx = db.transaction(() => {
    const rows = db.prepare(`
      SELECT ui.item_id, ui.quantity, ui.equipped, ui.upgrade_level, id.name, id.type, id.rarity, id.price
      FROM user_inventory ui
      JOIN item_definitions id ON ui.item_id = id.id
      WHERE ui.guild_id = ? AND ui.user_id = ? AND id.type != 'potion' AND ui.quantity > 0
    `).all(guildId, userId) as Array<{
      item_id: number;
      quantity: number;
      equipped: number;
      upgrade_level: number;
      name: string;
      type: string;
      rarity: ItemRarity;
      price: number;
    }>;

    const pct = Math.min(90, Math.max(5, settings.economySalvageCoinPct ?? 35));
    let totalCount = 0;
    let totalCoins = 0;
    let totalShards = 0;

    for (const row of rows) {
      // Never auto-salvage upgraded items (+1 or higher)
      if ((row.upgrade_level ?? 0) > 0) continue;

      let qtyToSalvage = 0;
      if (mode === 'duplicates') {
        qtyToSalvage = Math.max(0, row.quantity - 1);
      } else if (mode === 'common') {
        if (row.rarity === 'common') {
          qtyToSalvage = row.equipped === 1 ? Math.max(0, row.quantity - 1) : row.quantity;
        }
      } else if (mode === 'common_uncommon') {
        if (row.rarity === 'common' || row.rarity === 'uncommon') {
          qtyToSalvage = row.equipped === 1 ? Math.max(0, row.quantity - 1) : row.quantity;
        }
      }

      if (qtyToSalvage <= 0) continue;

      const unitCoins = Math.max(5, Math.floor(row.price * (pct / 100)));
      const unitShards = RARITY_SHARDS[row.rarity] ?? 1;

      removeFromInventory(guildId, userId, row.item_id, qtyToSalvage);
      totalCount += qtyToSalvage;
      totalCoins += unitCoins * qtyToSalvage;
      totalShards += unitShards * qtyToSalvage;
    }

    if (totalCount === 0) {
      return { ok: false, error: 'No matching spare items to salvage.' };
    }

    addBalance(guildId, userId, totalCoins);
    addShards(guildId, userId, totalShards);
    logTransaction(guildId, userId, 'salvage', totalCoins, `Bulk salvage (${mode}): ${totalCount} items (+${totalShards} shards)`);
    return { ok: true, count: totalCount, coins: totalCoins, shards: totalShards };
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
  if (!removeBalancePreferCashThenBank(guildId, userId, costCoins).ok) return { ok: false, error: `Need ${costCoins} coins.` };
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
    if (newLevel >= 5) {
      recordRpgEvent({
        guildId,
        eventType: 'upgrade',
        actorId: userId,
        summary: `${def.name} +${newLevel}`,
        meta: { itemName: def.name, level: newLevel, rarity: def.rarity },
      });
    }
  }

  return { ok: true, succeeded, newLevel, costCoins, costShards, itemName: def.name, achievement };
}

export function craftMinorEnergyPotion(
  guildId: string,
  userId: string,
  settings: GuildSettings
): { ok: boolean; error?: string; itemName?: string; costShards?: number; energyRestore?: number; remainingShards?: number } {
  if (!settings.economyEnableRpg || !settings.economyEnableCrafting) {
    return { ok: false, error: 'Crafting is disabled on this server.' };
  }

  const costShards = Math.max(1, Math.min(500, settings.economyCraftPotionShardCost ?? 12));
  const db = getDb();
  const tx = db.transaction(() => {
    const w = getWallet(guildId, userId);
    if (w.shards < costShards) {
      return { ok: false, error: `Need ${costShards} shards (you have ${w.shards}).` };
    }

    let potionRow = db.prepare(
      `SELECT id, name, energy_restore FROM item_definitions
       WHERE type = 'potion' AND energy_restore = 15 AND enabled = 1
         AND (guild_id = ? OR is_default = 1)
       ORDER BY (guild_id = ?) DESC, id ASC LIMIT 1`
    ).get(guildId, guildId) as { id: number; name: string; energy_restore: number } | undefined;

    if (!potionRow) {
      const created = db.prepare(
        `INSERT INTO item_definitions (guild_id, name, description, type, rarity, price, energy_restore, is_default, enabled)
         VALUES ('global', '🧪 Minor Energy Potion', 'Restores 15 energy', 'potion', 'common', 50, 15, 1, 1)`
      ).run();
      potionRow = { id: Number(created.lastInsertRowid), name: '🧪 Minor Energy Potion', energy_restore: 15 };
    }

    removeShards(guildId, userId, costShards);
    addToInventory(guildId, userId, potionRow.id, 1);
    logTransaction(guildId, userId, 'craft', 0, `Crafted ${potionRow.name} (-${costShards} shards)`);

    return {
      ok: true,
      itemName: potionRow.name,
      costShards,
      energyRestore: potionRow.energy_restore,
      remainingShards: Math.max(0, w.shards - costShards),
    };
  });

  return tx();
}
