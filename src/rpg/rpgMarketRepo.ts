// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Player Market / Auction House Repository
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { getGlobalEconomyRpgConfig } from '../database/repositories/botSettingsRepo.js';
import { addBalance, logTransaction, removeBalancePreferCashThenBank } from '../database/repositories/economyRepo.js';
import {
  addToInventory,
  getInventoryItem,
  getItemDefinition,
  removeFromInventory,
  scaleCritStat,
  scaleItemStat,
  setInventoryUpgradeLevel,
} from '../database/repositories/inventoryRepo.js';
import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import { unlockAchievement } from './rpgAchievements.js';

export interface MarketListing {
  id: number;
  guildId: string;
  sellerId: string;
  itemId: number;
  itemName: string;
  itemType: string;
  itemDescription: string;
  itemRarity: string;
  attackBonus: number;
  defenseBonus: number;
  healthBonus: number;
  critChanceBonus: number;
  energyRestore: number;
  moodRestore: number;
  upgradeLevel: number;
  price: number;
  status: 'active' | 'sold' | 'cancelled' | 'expired';
  buyerId: string | null;
  createdAt: number;
  expiresAt: number;
}

export function formatMarketItemStats(listing: Pick<
  MarketListing,
  'upgradeLevel' | 'attackBonus' | 'defenseBonus' | 'healthBonus' | 'critChanceBonus' | 'energyRestore' | 'moodRestore'
>): string {
  const lv = Math.max(0, listing.upgradeLevel ?? 0);
  const parts: string[] = [];
  if (listing.attackBonus > 0) parts.push(`⚔️ ATK +${scaleItemStat(listing.attackBonus, lv)}`);
  if (listing.defenseBonus > 0) parts.push(`🛡️ DEF +${scaleItemStat(listing.defenseBonus, lv)}`);
  if (listing.healthBonus > 0) parts.push(`❤️ HP +${scaleItemStat(listing.healthBonus, lv)}`);
  if (listing.critChanceBonus > 0) parts.push(`💥 CRIT +${scaleCritStat(listing.critChanceBonus, lv)}%`);
  if (listing.energyRestore > 0) parts.push(`⚡ +${listing.energyRestore}`);
  if (listing.moodRestore > 0) parts.push(`😊 +${listing.moodRestore}`);
  return parts.join(' • ');
}

function mapListing(row: any): MarketListing {
  return {
    id: row.id,
    guildId: row.guild_id,
    sellerId: row.seller_id,
    itemId: row.item_id,
    itemName: row.item_name ?? `#${row.item_id}`,
    itemType: row.item_type ?? 'accessory',
    itemDescription: row.item_description ?? '',
    itemRarity: row.item_rarity ?? 'common',
    attackBonus: row.attack_bonus ?? 0,
    defenseBonus: row.defense_bonus ?? 0,
    healthBonus: row.health_bonus ?? 0,
    critChanceBonus: row.crit_chance_bonus ?? 0,
    energyRestore: row.energy_restore ?? 0,
    moodRestore: row.mood_restore ?? 0,
    upgradeLevel: row.upgrade_level ?? 0,
    price: row.price,
    status: row.status,
    buyerId: row.buyer_id ?? null,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

export function getActiveMarketListings(guildId: string, limit = 25): MarketListing[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT m.*,
      id.name AS item_name,
      id.type AS item_type,
      id.description AS item_description,
      id.rarity AS item_rarity,
      id.attack_bonus AS attack_bonus,
      id.defense_bonus AS defense_bonus,
      id.health_bonus AS health_bonus,
      id.crit_chance_bonus AS crit_chance_bonus,
      id.energy_restore AS energy_restore,
      id.mood_restore AS mood_restore
    FROM rpg_market_listings m
    LEFT JOIN item_definitions id ON id.id = m.item_id
    WHERE m.guild_id = ? AND m.status = 'active' AND m.expires_at > ?
    ORDER BY m.price ASC LIMIT ?
  `).all(guildId, Date.now(), Math.min(100, Math.max(1, limit))) as any[];
  return rows.map(mapListing);
}

export function createMarketListing(
  guildId: string,
  sellerId: string,
  itemId: number,
  price: number,
  settings: GuildSettings
): { ok: boolean; error?: string; listingId?: number } {
  if (!settings.enableEconomy || !settings.economyEnableMarket) {
    return { ok: false, error: 'Market is disabled on this server.' };
  }
  const safePrice = Math.round(price);
  if (!Number.isInteger(safePrice) || safePrice <= 0) {
    return { ok: false, error: 'Price must be a positive number.' };
  }
  const db = getDb();
  const tx = db.transaction(() => {
    const activeCount = (db.prepare(
      `SELECT COUNT(*) AS c FROM rpg_market_listings WHERE guild_id = ? AND seller_id = ? AND status = 'active'`
    ).get(guildId, sellerId) as { c: number }).c;
    const maxListings = Math.max(1, settings.economyMarketMaxListings ?? 5);
    if (activeCount >= maxListings) {
      return { ok: false as const, error: `Maximum ${maxListings} active listings reached.` };
    }

    const inv = getInventoryItem(guildId, sellerId, itemId);
    if (!inv || inv.quantity <= 0) return { ok: false as const, error: 'Item not in inventory.' };
    if (inv.equipped && inv.quantity <= 1) return { ok: false as const, error: 'Unequip the item first.' };

    const upgradeLevel = inv.quantity === 1 ? (inv.upgradeLevel ?? 0) : 0;
    removeFromInventory(guildId, sellerId, itemId, 1);
    if (inv.quantity === 1 && upgradeLevel > 0) {
      // already deleted row by removeFromInventory
    }

    const now = Date.now();
    const ttlMs = Math.max(1, settings.economyMarketTtlHours ?? 72) * 60 * 60 * 1000;
    const res = db.prepare(`
      INSERT INTO rpg_market_listings (guild_id, seller_id, item_id, upgrade_level, price, status, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, 'active', ?, ?)
    `).run(guildId, sellerId, itemId, upgradeLevel, safePrice, now, now + ttlMs);
    return { ok: true as const, listingId: Number(res.lastInsertRowid) };
  });
  return tx();
}

export function buyMarketListing(
  guildId: string,
  buyerId: string,
  listingId: number,
  settings: GuildSettings
): { ok: boolean; error?: string; itemName?: string; price?: number; fee?: number } {
  const db = getDb();
  const tx = db.transaction(() => {
    const row = db.prepare(
      `SELECT * FROM rpg_market_listings WHERE id = ? AND guild_id = ?`
    ).get(listingId, guildId) as any;
    if (!row) return { ok: false as const, error: 'Listing not found.' };
    if (row.status !== 'active' || row.expires_at <= Date.now()) {
      return { ok: false as const, error: 'Listing is no longer available.' };
    }
    if (row.seller_id === buyerId) {
      return { ok: false as const, error: 'Cannot buy your own listing.' };
    }

    if (!removeBalancePreferCashThenBank(guildId, buyerId, row.price).ok) {
      return { ok: false as const, error: 'Insufficient balance.' };
    }

    const globalCfg = getGlobalEconomyRpgConfig();
    const feeRate = Math.min(globalCfg.maxTransferFee, Math.max(0, settings.economyTransferFee ?? 0));
    const fee = Math.floor(row.price * feeRate);
    const sellerGain = Math.max(0, row.price - fee);

    addBalance(guildId, row.seller_id, sellerGain);
    addToInventory(guildId, buyerId, row.item_id, 1);
    if ((row.upgrade_level ?? 0) > 0) {
      const buyerInv = getInventoryItem(guildId, buyerId, row.item_id);
      if (buyerInv && row.upgrade_level > (buyerInv.upgradeLevel ?? 0)) {
        setInventoryUpgradeLevel(guildId, buyerId, row.item_id, row.upgrade_level);
      }
    }

    db.prepare(`UPDATE rpg_market_listings SET status = 'sold', buyer_id = ? WHERE id = ?`).run(buyerId, listingId);

    const def = getItemDefinition(row.item_id);
    const name = def?.name ?? `#${row.item_id}`;
    logTransaction(guildId, buyerId, 'market', -row.price, `Bought ${name} from market #${listingId}`);
    logTransaction(guildId, row.seller_id, 'market', sellerGain, `Sold ${name} on market #${listingId}${fee > 0 ? ` (fee ${fee})` : ''}`);

    unlockAchievement(guildId, buyerId, 'market_trader');
    unlockAchievement(guildId, row.seller_id, 'market_trader');

    return { ok: true as const, itemName: name, price: row.price, fee };
  });
  return tx();
}

export function cancelMarketListing(
  guildId: string,
  listingId: number,
  actorId: string,
  isModerator = false
): { ok: boolean; error?: string } {
  const db = getDb();
  const tx = db.transaction(() => {
    const row = db.prepare(
      `SELECT * FROM rpg_market_listings WHERE id = ? AND guild_id = ?`
    ).get(listingId, guildId) as any;
    if (!row) return { ok: false as const, error: 'Listing not found.' };
    if (row.status !== 'active') return { ok: false as const, error: 'Listing is not active.' };
    if (!isModerator && row.seller_id !== actorId) return { ok: false as const, error: 'Not your listing.' };

    db.prepare(`UPDATE rpg_market_listings SET status = 'cancelled' WHERE id = ?`).run(listingId);
    addToInventory(guildId, row.seller_id, row.item_id, 1);
    if ((row.upgrade_level ?? 0) > 0) {
      const sellerInv = getInventoryItem(guildId, row.seller_id, row.item_id);
      if (sellerInv && row.upgrade_level > (sellerInv.upgradeLevel ?? 0)) {
        setInventoryUpgradeLevel(guildId, row.seller_id, row.item_id, row.upgrade_level);
      }
    }
    return { ok: true as const };
  });
  return tx();
}

export function expireOldMarketListings(): number {
  const db = getDb();
  const now = Date.now();
  const expired = db.prepare(
    `SELECT id, guild_id, seller_id, item_id, upgrade_level FROM rpg_market_listings WHERE status = 'active' AND expires_at <= ? LIMIT 20`
  ).all(now) as any[];
  let count = 0;
  for (const row of expired) {
    const res = cancelMarketListing(row.guild_id, row.id, row.seller_id, true);
    if (res.ok) {
      db.prepare(`UPDATE rpg_market_listings SET status = 'expired' WHERE id = ?`).run(row.id);
      count += 1;
    }
  }
  return count;
}
