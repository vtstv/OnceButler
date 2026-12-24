// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Inventory Repository
// Licensed under MIT License

import { getDb } from '../db.js';
import { removeBalancePreferCashThenBank } from './economyRepo.js';

export type EquipSlot =
  | 'head'
  | 'amulet'
  | 'armor'
  | 'weapon'
  | 'offhand'
  | 'gloves'
  | 'boots'
  | 'ring1'
  | 'ring2';

export type ItemType =
  | 'weapon'
  | 'offhand'
  | 'head'
  | 'armor'
  | 'gloves'
  | 'boots'
  | 'amulet'
  | 'ring'
  | 'accessory'
  | 'potion';

export type ItemRarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';

export const EQUIP_SLOTS: readonly EquipSlot[] = [
  'head',
  'amulet',
  'armor',
  'weapon',
  'offhand',
  'gloves',
  'boots',
  'ring1',
  'ring2',
];

export const ITEM_TYPES: readonly ItemType[] = [
  'weapon',
  'offhand',
  'head',
  'armor',
  'gloves',
  'boots',
  'amulet',
  'ring',
  'accessory',
  'potion',
];

export function isValidEquipSlot(slot: string): slot is EquipSlot {
  return (EQUIP_SLOTS as readonly string[]).includes(slot);
}

export function getAllowedSlotsForType(type: ItemType): EquipSlot[] {
  switch (type) {
    case 'weapon':
      return ['weapon'];
    case 'offhand':
      return ['offhand'];
    case 'head':
      return ['head'];
    case 'armor':
      return ['armor'];
    case 'gloves':
      return ['gloves'];
    case 'boots':
      return ['boots'];
    case 'amulet':
      return ['amulet'];
    case 'ring':
      return ['ring1', 'ring2'];
    case 'accessory':
      return ['amulet', 'ring1', 'ring2', 'offhand', 'head'];
    case 'potion':
      return [];
  }
}

export interface InventoryItem {
  id: number;
  guildId: string;
  userId: string;
  itemId: number;
  quantity: number;
  equipped: boolean;
  equipSlot: EquipSlot | null;
  upgradeLevel: number;
  acquiredAt: string;
}

export interface ItemDefinition {
  id: number;
  guildId: string;
  name: string;
  description: string;
  type: ItemType;
  rarity: ItemRarity;
  price: number;
  // Combat stats
  attackBonus: number;
  defenseBonus: number;
  healthBonus: number;
  critChanceBonus: number;
  // Potion effects (one-time use)
  energyRestore: number;
  moodRestore: number;
  // Metadata
  isDefault: boolean;
  enabled: boolean;
  requiredClass: string | null;
  weaponPerk: string | null;
  createdAt: string;
}

// ==================== ITEM DEFINITIONS ====================

export function createItemDefinition(
  guildId: string,
  name: string,
  description: string,
  type: ItemType,
  rarity: ItemRarity,
  price: number,
  stats: {
    attackBonus?: number;
    defenseBonus?: number;
    healthBonus?: number;
    critChanceBonus?: number;
    energyRestore?: number;
    moodRestore?: number;
  } = {},
  isDefault: boolean = false
): number {
  const db = getDb();
  const result = db.prepare(`
    INSERT INTO item_definitions 
    (guild_id, name, description, type, rarity, price, attack_bonus, defense_bonus, 
     health_bonus, crit_chance_bonus, energy_restore, mood_restore, is_default, enabled)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `).run(
    guildId, name, description, type, rarity, price,
    stats.attackBonus ?? 0, stats.defenseBonus ?? 0,
    stats.healthBonus ?? 0, stats.critChanceBonus ?? 0,
    stats.energyRestore ?? 0, stats.moodRestore ?? 0,
    isDefault ? 1 : 0
  );
  return result.lastInsertRowid as number;
}

export function getItemDefinition(id: number): ItemDefinition | null {
  const db = getDb();
  const row = db.prepare(`
    SELECT * FROM item_definitions WHERE id = ?
  `).get(id) as any;
  return row ? mapRowToItemDef(row) : null;
}

export function getShopItemDefinitions(guildId: string): ItemDefinition[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT * FROM item_definitions 
    WHERE (guild_id = ? OR is_default = 1) AND enabled = 1 AND required_class IS NULL
    ORDER BY type, price ASC
  `).all(guildId) as any[];
  return rows.map(mapRowToItemDef);
}

export function getAllItemDefinitions(guildId: string): ItemDefinition[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT * FROM item_definitions 
    WHERE guild_id = ? OR is_default = 1
    ORDER BY type, rarity, price ASC
  `).all(guildId) as any[];
  return rows.map(mapRowToItemDef);
}

export function deleteItemDefinition(id: number): boolean {
  const db = getDb();
  const result = db.prepare(`DELETE FROM item_definitions WHERE id = ? AND is_default = 0`).run(id);
  return result.changes > 0;
}

export function deleteAnyItemDefinition(id: number): boolean {
  const db = getDb();
  const result = db.prepare(`DELETE FROM item_definitions WHERE id = ?`).run(id);
  return result.changes > 0;
}

export function getDefaultItemDefinitions(): ItemDefinition[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT * FROM item_definitions
    WHERE is_default = 1
    ORDER BY type, price ASC
  `).all() as any[];
  return rows.map(mapRowToItemDef);
}

export function getGuildCustomItemDefinitions(guildId: string): ItemDefinition[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT * FROM item_definitions
    WHERE guild_id = ? AND is_default = 0
    ORDER BY type, price ASC
  `).all(guildId) as any[];
  return rows.map(mapRowToItemDef);
}

export function updateItemDefinition(
  id: number,
  updates: Partial<{
    name: string;
    description: string;
    type: ItemType;
    rarity: ItemRarity;
    price: number;
    attackBonus: number;
    defenseBonus: number;
    healthBonus: number;
    critChanceBonus: number;
    energyRestore: number;
    moodRestore: number;
    enabled: boolean;
  }>
): boolean {
  const db = getDb();
  const sets: string[] = [];
  const vals: any[] = [];
  if (updates.name !== undefined) { sets.push('name = ?'); vals.push(updates.name); }
  if (updates.description !== undefined) { sets.push('description = ?'); vals.push(updates.description); }
  if (updates.type !== undefined) { sets.push('type = ?'); vals.push(updates.type); }
  if (updates.rarity !== undefined) { sets.push('rarity = ?'); vals.push(updates.rarity); }
  if (updates.price !== undefined) { sets.push('price = ?'); vals.push(updates.price); }
  if (updates.attackBonus !== undefined) { sets.push('attack_bonus = ?'); vals.push(updates.attackBonus); }
  if (updates.defenseBonus !== undefined) { sets.push('defense_bonus = ?'); vals.push(updates.defenseBonus); }
  if (updates.healthBonus !== undefined) { sets.push('health_bonus = ?'); vals.push(updates.healthBonus); }
  if (updates.critChanceBonus !== undefined) { sets.push('crit_chance_bonus = ?'); vals.push(updates.critChanceBonus); }
  if (updates.energyRestore !== undefined) { sets.push('energy_restore = ?'); vals.push(updates.energyRestore); }
  if (updates.moodRestore !== undefined) { sets.push('mood_restore = ?'); vals.push(updates.moodRestore); }
  if (updates.enabled !== undefined) { sets.push('enabled = ?'); vals.push(updates.enabled ? 1 : 0); }
  if (sets.length === 0) return false;
  vals.push(id);
  const result = db.prepare(`UPDATE item_definitions SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
  return result.changes > 0;
}

export function purchaseItemDefinition(
  guildId: string,
  userId: string,
  itemId: number,
  quantity: number = 1
): { success: boolean; error?: string; item?: ItemDefinition; quantity?: number; totalCost?: number } {
  const qty = Math.min(99, Math.max(1, Math.floor(quantity || 1)));
  const db = getDb();
  const tx = db.transaction(() => {
    const item = getItemDefinition(itemId);
    if (!item || (!item.isDefault && item.guildId !== guildId)) {
      return { success: false, error: 'Item not found' };
    }
    if (!item.enabled) {
      return { success: false, error: 'Item is disabled' };
    }
    const totalCost = item.price * qty;
    const spend = removeBalancePreferCashThenBank(guildId, userId, totalCost);
    if (!spend.ok) {
      return { success: false, error: 'Insufficient balance' };
    }
    addToInventory(guildId, userId, itemId, qty);
    db.prepare(
      `INSERT INTO economy_transactions (guild_id, user_id, type, amount, description)
       VALUES (?, ?, 'purchase', ?, ?)`
    ).run(guildId, userId, -totalCost, qty > 1 ? `Bought ${item.name} ×${qty}` : `Bought ${item.name}`);
    return { success: true, item, quantity: qty, totalCost };
  });
  return tx();
}

// ==================== INVENTORY ====================

export function getInventory(guildId: string, userId: string): InventoryItem[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT * FROM user_inventory 
    WHERE guild_id = ? AND user_id = ?
    ORDER BY equipped DESC, acquired_at DESC
  `).all(guildId, userId) as any[];
  return rows.map(mapRowToInventory);
}

export function getInventoryItem(guildId: string, userId: string, itemId: number): InventoryItem | null {
  const db = getDb();
  const row = db.prepare(`
    SELECT * FROM user_inventory 
    WHERE guild_id = ? AND user_id = ? AND item_id = ?
    ORDER BY equipped DESC, upgrade_level DESC, id ASC
    LIMIT 1
  `).get(guildId, userId, itemId) as any;
  return row ? mapRowToInventory(row) : null;
}

export function getInventoryItemById(guildId: string, userId: string, inventoryId: number): InventoryItem | null {
  const db = getDb();
  const row = db.prepare(`
    SELECT * FROM user_inventory
    WHERE id = ? AND guild_id = ? AND user_id = ?
  `).get(inventoryId, guildId, userId) as any;
  return row ? mapRowToInventory(row) : null;
}

export function addToInventory(
  guildId: string,
  userId: string,
  itemId: number,
  quantity: number = 1,
  upgradeLevel: number = 0
): void {
  const db = getDb();
  const qty = Math.max(1, Math.floor(quantity || 1));
  const itemDef = getItemDefinition(itemId);
  const isPotion = itemDef?.type === 'potion';

  if (isPotion) {
    const existing = getInventoryItem(guildId, userId, itemId);
    if (existing) {
      db.prepare(`
        UPDATE user_inventory SET quantity = quantity + ?
        WHERE id = ?
      `).run(qty, existing.id);
    } else {
      db.prepare(`
        INSERT INTO user_inventory (guild_id, user_id, item_id, quantity, equipped, equip_slot, upgrade_level)
        VALUES (?, ?, ?, ?, 0, NULL, 0)
      `).run(guildId, userId, itemId, qty);
    }
    return;
  }

  // Equippable gear is stored as individual instances (quantity = 1) so
  // duplicate items (e.g., two identical rings) have independent equip slots & upgrade levels.
  const lv = Math.max(0, Math.round(upgradeLevel || 0));
  const insert = db.prepare(`
    INSERT INTO user_inventory (guild_id, user_id, item_id, quantity, equipped, equip_slot, upgrade_level)
    VALUES (?, ?, ?, 1, 0, NULL, ?)
  `);
  for (let i = 0; i < qty; i++) {
    insert.run(guildId, userId, itemId, lv);
  }
}

export function removeFromInventory(
  guildId: string,
  userId: string,
  itemId: number,
  quantity: number = 1,
  inventoryId?: number
): boolean {
  const db = getDb();
  const qty = Math.max(1, Math.floor(quantity || 1));

  if (inventoryId !== undefined) {
    const existing = getInventoryItemById(guildId, userId, inventoryId);
    if (!existing || existing.itemId !== itemId || existing.quantity < qty) return false;
    if (existing.quantity === qty) {
      db.prepare(`DELETE FROM user_inventory WHERE id = ? AND guild_id = ? AND user_id = ?`)
        .run(existing.id, guildId, userId);
    } else {
      db.prepare(`UPDATE user_inventory SET quantity = quantity - ? WHERE id = ? AND guild_id = ? AND user_id = ?`)
        .run(qty, existing.id, guildId, userId);
    }
    return true;
  }

  const itemDef = getItemDefinition(itemId);
  if (itemDef?.type === 'potion') {
    const existing = getInventoryItem(guildId, userId, itemId);
    if (!existing || existing.quantity < qty) return false;
    if (existing.quantity === qty) {
      db.prepare(`DELETE FROM user_inventory WHERE id = ? AND guild_id = ? AND user_id = ?`)
        .run(existing.id, guildId, userId);
    } else {
      db.prepare(`UPDATE user_inventory SET quantity = quantity - ? WHERE id = ? AND guild_id = ? AND user_id = ?`)
        .run(qty, existing.id, guildId, userId);
    }
    return true;
  }

  // Prefer removing unequipped, lowest-upgrade instances first when no explicit inventoryId is given
  const rows = db.prepare(`
    SELECT id, quantity FROM user_inventory
    WHERE guild_id = ? AND user_id = ? AND item_id = ?
    ORDER BY equipped ASC, upgrade_level ASC, id DESC
  `).all(guildId, userId, itemId) as Array<{ id: number; quantity: number }>;

  const totalAvail = rows.reduce((s, r) => s + r.quantity, 0);
  if (totalAvail < qty) return false;

  let remaining = qty;
  for (const r of rows) {
    if (remaining <= 0) break;
    if (r.quantity <= remaining) {
      db.prepare(`DELETE FROM user_inventory WHERE id = ?`).run(r.id);
      remaining -= r.quantity;
    } else {
      db.prepare(`UPDATE user_inventory SET quantity = quantity - ? WHERE id = ?`).run(remaining, r.id);
      remaining = 0;
    }
  }
  return true;
}

export function equipItem(
  guildId: string,
  userId: string,
  itemId: number,
  targetSlot?: EquipSlot,
  inventoryId?: number
): { success: boolean; error?: string; slot?: EquipSlot; inventoryId?: number } {
  const db = getDb();
  let item: InventoryItem | null = null;
  if (inventoryId !== undefined) {
    item = getInventoryItemById(guildId, userId, inventoryId);
    if (!item || item.itemId !== itemId) return { success: false, error: 'Item not in inventory' };
  } else {
    // Prefer an unequipped copy when no explicit instance ID is supplied (allows filling ring2 cleanly)
    const row = db.prepare(`
      SELECT * FROM user_inventory
      WHERE guild_id = ? AND user_id = ? AND item_id = ?
      ORDER BY equipped ASC, upgrade_level DESC, id ASC
      LIMIT 1
    `).get(guildId, userId, itemId) as any;
    item = row ? mapRowToInventory(row) : null;
  }
  if (!item) return { success: false, error: 'Item not in inventory' };

  const itemDef = getItemDefinition(item.itemId);
  if (!itemDef) return { success: false, error: 'Item definition not found' };

  if (itemDef.type === 'potion') {
    return { success: false, error: 'Potions cannot be equipped, use /inventory use' };
  }

  if (itemDef.requiredClass) {
    const walletRow = db
      .prepare(`SELECT rpg_class FROM economy_wallets WHERE guild_id = ? AND user_id = ?`)
      .get(guildId, userId) as { rpg_class?: string } | undefined;
    const currentClass = walletRow?.rpg_class ?? 'none';
    if (currentClass !== itemDef.requiredClass) {
      return { success: false, error: `CLASS_RESTRICTED:${itemDef.requiredClass}` };
    }
  }

  const allowedSlots = getAllowedSlotsForType(itemDef.type);
  if (allowedSlots.length === 0) {
    return { success: false, error: 'Item cannot be equipped' };
  }

  let slot: EquipSlot;
  if (targetSlot) {
    if (!allowedSlots.includes(targetSlot)) {
      return { success: false, error: `Item cannot be equipped in slot ${targetSlot}` };
    }
    slot = targetSlot;
  } else if (itemDef.type === 'ring') {
    // Pick the first free ring slot, excluding this exact instance row ID (NOT item_id!)
    const occupied = db
      .prepare(
        `SELECT equip_slot FROM user_inventory
         WHERE guild_id = ? AND user_id = ? AND equipped = 1 AND equip_slot IN ('ring1', 'ring2') AND id != ?`
      )
      .all(guildId, userId, item.id) as Array<{ equip_slot: string }>;
    const occupiedSet = new Set(occupied.map((r) => r.equip_slot));
    if (!occupiedSet.has('ring1')) slot = 'ring1';
    else if (!occupiedSet.has('ring2')) slot = 'ring2';
    else slot = 'ring1';
  } else {
    slot = allowedSlots[0];
  }

  // Unequip whatever is currently in the target slot (excluding this exact instance row ID)
  db.prepare(`
    UPDATE user_inventory SET equipped = 0, equip_slot = NULL
    WHERE guild_id = ? AND user_id = ? AND equipped = 1 AND id != ? AND (
      equip_slot = ?
      OR (equip_slot IS NULL AND item_id IN (SELECT id FROM item_definitions WHERE type = ?))
    )
  `).run(guildId, userId, item.id, slot, itemDef.type);

  // Equip this exact instance into the resolved slot
  db.prepare(`
    UPDATE user_inventory SET equipped = 1, equip_slot = ?
    WHERE id = ? AND guild_id = ? AND user_id = ?
  `).run(slot, item.id, guildId, userId);

  return { success: true, slot, inventoryId: item.id };
}

export function unequipItem(
  guildId: string,
  userId: string,
  itemId: number,
  inventoryId?: number
): boolean {
  const db = getDb();
  if (inventoryId !== undefined) {
    const result = db.prepare(`
      UPDATE user_inventory SET equipped = 0, equip_slot = NULL
      WHERE id = ? AND guild_id = ? AND user_id = ? AND item_id = ?
    `).run(inventoryId, guildId, userId, itemId);
    return result.changes > 0;
  }
  const result = db.prepare(`
    UPDATE user_inventory SET equipped = 0, equip_slot = NULL
    WHERE guild_id = ? AND user_id = ? AND item_id = ?
  `).run(guildId, userId, itemId);
  return result.changes > 0;
}

export function getEquippedItems(guildId: string, userId: string): (InventoryItem & { definition: ItemDefinition })[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT ui.*, id.name, id.description, id.type, id.rarity, id.price,
           id.attack_bonus, id.defense_bonus, id.health_bonus, id.crit_chance_bonus,
           id.energy_restore, id.mood_restore, id.is_default, id.enabled,
           id.required_class, id.weapon_perk, id.created_at as def_created_at
    FROM user_inventory ui
    JOIN item_definitions id ON ui.item_id = id.id
    WHERE ui.guild_id = ? AND ui.user_id = ? AND ui.equipped = 1
  `).all(guildId, userId) as any[];
  
  return rows.map(row => ({
    ...mapRowToInventory(row),
    definition: {
      id: row.item_id,
      guildId: row.guild_id,
      name: row.name,
      description: row.description,
      type: row.type as ItemType,
      rarity: row.rarity as ItemRarity,
      price: row.price,
      attackBonus: row.attack_bonus,
      defenseBonus: row.defense_bonus,
      healthBonus: row.health_bonus,
      critChanceBonus: row.crit_chance_bonus,
      energyRestore: row.energy_restore,
      moodRestore: row.mood_restore,
      isDefault: row.is_default === 1,
      enabled: row.enabled === 1,
      requiredClass: row.required_class ?? null,
      weaponPerk: row.weapon_perk ?? null,
      createdAt: row.def_created_at,
    }
  }));
}

export function setInventoryUpgradeLevel(
  guildId: string,
  userId: string,
  itemId: number,
  upgradeLevel: number,
  inventoryId?: number
): void {
  const db = getDb();
  if (inventoryId !== undefined) {
    db.prepare(`
      UPDATE user_inventory SET upgrade_level = ?
      WHERE id = ? AND guild_id = ? AND user_id = ? AND item_id = ?
    `).run(Math.max(0, Math.round(upgradeLevel)), inventoryId, guildId, userId, itemId);
    return;
  }
  db.prepare(`
    UPDATE user_inventory SET upgrade_level = ?
    WHERE guild_id = ? AND user_id = ? AND item_id = ?
  `).run(Math.max(0, Math.round(upgradeLevel)), guildId, userId, itemId);
}

export function scaleItemStat(base: number, level: number): number {
  const lv = Math.max(0, level);
  if (base <= 0 || lv <= 0) return base;
  return Math.max(base + lv, Math.round(base * (1 + lv * 0.15)));
}

export function scaleCritStat(base: number, level: number): number {
  const lv = Math.max(0, level);
  if (base <= 0 || lv <= 0) return base;
  return base + lv;
}

export function getCombatStats(guildId: string, userId: string): {
  attackBonus: number;
  defenseBonus: number;
  healthBonus: number;
  critChanceBonus: number;
} {
  const equipped = getEquippedItems(guildId, userId);
  return {
    attackBonus: equipped.reduce((sum, item) => sum + scaleItemStat(item.definition.attackBonus, item.upgradeLevel), 0),
    defenseBonus: equipped.reduce((sum, item) => sum + scaleItemStat(item.definition.defenseBonus, item.upgradeLevel), 0),
    healthBonus: equipped.reduce((sum, item) => sum + scaleItemStat(item.definition.healthBonus, item.upgradeLevel), 0),
    critChanceBonus: equipped.reduce((sum, item) => sum + scaleCritStat(item.definition.critChanceBonus, item.upgradeLevel), 0),
  };
}

// ==================== DEFAULT ITEMS ====================

export interface DefaultItemSeed {
  name: string;
  description: string;
  type: ItemType;
  rarity: ItemRarity;
  price: number;
  stats: {
    attackBonus?: number;
    defenseBonus?: number;
    healthBonus?: number;
    critChanceBonus?: number;
    energyRestore?: number;
    moodRestore?: number;
  };
}

export const DEFAULT_RPG_ITEMS: DefaultItemSeed[] = [
  // WEAPONS
  { name: '🗡️ Wooden Sword', description: 'A basic training sword', type: 'weapon', rarity: 'common', price: 100, stats: { attackBonus: 5 } },
  { name: '⚔️ Iron Sword', description: 'A sturdy iron blade', type: 'weapon', rarity: 'uncommon', price: 300, stats: { attackBonus: 10 } },
  { name: '🔱 Steel Trident', description: 'Triple the damage potential', type: 'weapon', rarity: 'rare', price: 750, stats: { attackBonus: 16, critChanceBonus: 3 } },
  { name: '🪓 Battle Axe', description: 'Heavy but devastating', type: 'weapon', rarity: 'rare', price: 900, stats: { attackBonus: 22 } },
  { name: '⚡ Lightning Blade', description: 'Crackles with electric energy', type: 'weapon', rarity: 'epic', price: 2000, stats: { attackBonus: 28, critChanceBonus: 6 } },
  { name: '🔥 Inferno Sword', description: 'Burns with eternal flame', type: 'weapon', rarity: 'legendary', price: 5000, stats: { attackBonus: 36, critChanceBonus: 8 } },

  // OFFHAND (SHIELDS & RELICS)
  { name: '🪵 Wooden Buckler', description: 'A light round shield', type: 'offhand', rarity: 'common', price: 130, stats: { defenseBonus: 4, healthBonus: 2 } },
  { name: '🛡️ Iron Shield', description: 'Reinforced iron defender', type: 'offhand', rarity: 'uncommon', price: 360, stats: { defenseBonus: 8, healthBonus: 4 } },
  { name: '📘 Rune Focus', description: 'Arcane tome channeling embers', type: 'offhand', rarity: 'rare', price: 820, stats: { attackBonus: 7, defenseBonus: 5, critChanceBonus: 3 } },
  { name: '🛡️ Aegis Shield', description: 'Bulwark forged for wardens', type: 'offhand', rarity: 'epic', price: 2100, stats: { attackBonus: 7, defenseBonus: 12, healthBonus: 8, critChanceBonus: 3 } },
  { name: '🔮 Orb of Eternity', description: 'Contains infinite power', type: 'offhand', rarity: 'legendary', price: 6000, stats: { attackBonus: 13, defenseBonus: 13, healthBonus: 11, critChanceBonus: 5 } },

  // HEAD (HELMS & CROWNS)
  { name: '🧢 Leather Hood', description: 'Weathered traveler hood', type: 'head', rarity: 'common', price: 120, stats: { defenseBonus: 3, healthBonus: 2 } },
  { name: '🪖 Iron Helm', description: 'Protects skull and brow', type: 'head', rarity: 'uncommon', price: 320, stats: { defenseBonus: 6, healthBonus: 4 } },
  { name: '👑 Crown of Valor', description: 'Worn by champions', type: 'head', rarity: 'rare', price: 1000, stats: { attackBonus: 4, defenseBonus: 7, healthBonus: 7, critChanceBonus: 2 } },
  { name: '💠 Archmage Circlet', description: 'Sharpens focus and resolve', type: 'head', rarity: 'epic', price: 1900, stats: { attackBonus: 6, defenseBonus: 9, healthBonus: 9, critChanceBonus: 3 } },
  { name: '💀 Dragonbone Crown', description: 'Carved from an ancient wyrm', type: 'head', rarity: 'legendary', price: 4200, stats: { attackBonus: 8, defenseBonus: 13, healthBonus: 12, critChanceBonus: 4 } },

  // ARMOR
  { name: '🥋 Leather Vest', description: 'Basic protection', type: 'armor', rarity: 'common', price: 100, stats: { defenseBonus: 5 } },
  { name: '🛡️ Chainmail', description: 'Interlocking metal rings', type: 'armor', rarity: 'uncommon', price: 350, stats: { defenseBonus: 10, healthBonus: 4 } },
  { name: '🦺 Knight Armor', description: 'Full plate protection', type: 'armor', rarity: 'rare', price: 800, stats: { defenseBonus: 17, healthBonus: 7 } },
  { name: '💎 Crystal Armor', description: 'Magically enhanced protection', type: 'armor', rarity: 'epic', price: 1800, stats: { defenseBonus: 25, healthBonus: 11 } },
  { name: '🐉 Dragon Scale Mail', description: 'Made from actual dragon scales', type: 'armor', rarity: 'legendary', price: 4500, stats: { defenseBonus: 34, healthBonus: 18 } },

  // GLOVES
  { name: '🧤 Cloth Wraps', description: 'Simple hand bindings', type: 'gloves', rarity: 'common', price: 110, stats: { attackBonus: 2, defenseBonus: 1 } },
  { name: '🥊 Leather Gauntlets', description: 'Firm grip for strikes', type: 'gloves', rarity: 'uncommon', price: 290, stats: { attackBonus: 4, defenseBonus: 3, critChanceBonus: 1 } },
  { name: '✊ Steel Vambraces', description: 'Plated forearm guards', type: 'gloves', rarity: 'rare', price: 700, stats: { attackBonus: 6, defenseBonus: 5, critChanceBonus: 2 } },
  { name: '🧤 Shadow Grips', description: 'Supple gloves of night', type: 'gloves', rarity: 'epic', price: 1700, stats: { attackBonus: 9, defenseBonus: 6, critChanceBonus: 3 } },
  { name: '🔥 Titan Gauntlets', description: 'Crushing force of giants', type: 'gloves', rarity: 'legendary', price: 3900, stats: { attackBonus: 12, defenseBonus: 7, healthBonus: 5, critChanceBonus: 4 } },

  // BOOTS
  { name: '🥾 Worn Boots', description: 'Dusty road boots', type: 'boots', rarity: 'common', price: 110, stats: { defenseBonus: 2, healthBonus: 3 } },
  { name: '👢 Swift Boots', description: 'Light and nimble', type: 'boots', rarity: 'uncommon', price: 300, stats: { defenseBonus: 4, healthBonus: 5, critChanceBonus: 1 } },
  { name: '🥾 Knight Greaves', description: 'Heavy steel leg guards', type: 'boots', rarity: 'rare', price: 720, stats: { defenseBonus: 7, healthBonus: 7, critChanceBonus: 1 } },
  { name: '👢 Windwalker Sabatons', description: 'Steps lighter than ash', type: 'boots', rarity: 'epic', price: 1750, stats: { defenseBonus: 9, healthBonus: 10, critChanceBonus: 2 } },
  { name: '🔥 Emberstep Boots', description: 'Leaves sparks in its wake', type: 'boots', rarity: 'legendary', price: 3800, stats: { defenseBonus: 11, healthBonus: 13, critChanceBonus: 3 } },

  // AMULETS
  { name: '📿 Copper Talisman', description: 'A plain ward on twine', type: 'amulet', rarity: 'common', price: 140, stats: { attackBonus: 2, defenseBonus: 2 } },
  { name: '📿 Power Amulet', description: 'Enhances combat prowess', type: 'amulet', rarity: 'uncommon', price: 400, stats: { attackBonus: 4, defenseBonus: 4 } },
  { name: '🧿 Wardstone Charm', description: 'Resists deadly blows', type: 'amulet', rarity: 'rare', price: 880, stats: { attackBonus: 5, defenseBonus: 6, healthBonus: 5, critChanceBonus: 2 } },
  { name: '🌟 Star Pendant', description: 'Blessed by the cosmos', type: 'amulet', rarity: 'epic', price: 2500, stats: { attackBonus: 7, defenseBonus: 7, critChanceBonus: 4 } },
  { name: '❤️‍🔥 Heart of Ash', description: 'Pulses with citadel flame', type: 'amulet', rarity: 'legendary', price: 4600, stats: { attackBonus: 9, defenseBonus: 9, healthBonus: 9, critChanceBonus: 4 } },

  // RINGS (2 slots: ring1 & ring2)
  { name: '💍 Lucky Ring', description: 'Brings good fortune', type: 'ring', rarity: 'common', price: 150, stats: { critChanceBonus: 2 } },
  { name: '💍 Iron Signet', description: 'Mark of the outer watch', type: 'ring', rarity: 'common', price: 140, stats: { attackBonus: 2, defenseBonus: 2 } },
  { name: '💍 Hunter Band', description: 'Steady aim in combat', type: 'ring', rarity: 'uncommon', price: 340, stats: { attackBonus: 4, critChanceBonus: 2 } },
  { name: '💍 Crimson Ring', description: 'Hungers for battle', type: 'ring', rarity: 'rare', price: 780, stats: { attackBonus: 5, healthBonus: 4, critChanceBonus: 2 } },
  { name: '💍 Frostfire Signet', description: 'Dual-tempered alloy', type: 'ring', rarity: 'epic', price: 1850, stats: { attackBonus: 6, defenseBonus: 5, healthBonus: 5, critChanceBonus: 3 } },
  { name: '💍 Phoenix Band', description: 'Rises unbroken from cinder', type: 'ring', rarity: 'legendary', price: 4100, stats: { attackBonus: 8, defenseBonus: 6, healthBonus: 7, critChanceBonus: 4 } },

  // POTIONS (bulk-discount pricing: larger potions give better cost per point)
  { name: '🧪 Minor Energy Potion', description: 'Restores 15 energy', type: 'potion', rarity: 'common', price: 50, stats: { energyRestore: 15 } },
  { name: '🧪 Energy Potion', description: 'Restores 30 energy', type: 'potion', rarity: 'uncommon', price: 90, stats: { energyRestore: 30 } },
  { name: '🧪 Greater Energy Potion', description: 'Restores 50 energy', type: 'potion', rarity: 'rare', price: 135, stats: { energyRestore: 50 } },
  { name: '💊 Mood Booster', description: 'Restores 20 mood', type: 'potion', rarity: 'common', price: 60, stats: { moodRestore: 20 } },
  { name: '💊 Greater Mood Booster', description: 'Restores 40 mood', type: 'potion', rarity: 'uncommon', price: 105, stats: { moodRestore: 40 } },
  { name: '✨ Elixir of Restoration', description: 'Restores 50 energy and 50 mood', type: 'potion', rarity: 'epic', price: 235, stats: { energyRestore: 50, moodRestore: 50 } },
];

export function seedDefaultItems(_guildId: string = 'global'): void {
  const db = getDb();

  // Check if regular default shop/loot items are already seeded (ignore class-bound raid relics)
  const existing = db.prepare(`SELECT COUNT(*) as count FROM item_definitions WHERE is_default = 1 AND required_class IS NULL`).get() as any;
  if (existing.count > 0) return;

  for (const item of DEFAULT_RPG_ITEMS) {
    createItemDefinition('global', item.name, item.description, item.type, item.rarity, item.price, item.stats, true);
  }
}

// ==================== HELPERS ====================

function mapRowToItemDef(row: any): ItemDefinition {
  return {
    id: row.id,
    guildId: row.guild_id,
    name: row.name,
    description: row.description,
    type: row.type as ItemType,
    rarity: row.rarity as ItemRarity,
    price: row.price,
    attackBonus: row.attack_bonus,
    defenseBonus: row.defense_bonus,
    healthBonus: row.health_bonus,
    critChanceBonus: row.crit_chance_bonus,
    energyRestore: row.energy_restore,
    moodRestore: row.mood_restore,
    isDefault: row.is_default === 1,
    enabled: row.enabled === 1,
    requiredClass: row.required_class ?? null,
    weaponPerk: row.weapon_perk ?? null,
    createdAt: row.created_at,
  };
}

function mapRowToInventory(row: any): InventoryItem {
  return {
    id: row.id,
    guildId: row.guild_id,
    userId: row.user_id,
    itemId: row.item_id,
    quantity: row.quantity,
    equipped: row.equipped === 1,
    equipSlot: (row.equip_slot ?? null) as EquipSlot | null,
    upgradeLevel: row.upgrade_level ?? 0,
    acquiredAt: row.acquired_at,
  };
}
