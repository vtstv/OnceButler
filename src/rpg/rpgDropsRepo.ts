// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - RPG Chest Drops Repository
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { addToInventory, getItemDefinition } from '../database/repositories/inventoryRepo.js';
import { insertRpgEventStrict } from './rpgFeedRepo.js';

export interface RpgDropRecord {
  id: number;
  guildId: string;
  channelId: string;
  messageId: string;
  rewardCoins: number;
  rewardItemId: number | null;
  claimedBy: string | null;
  claimedAt: number | null;
  expiresAt: number;
  createdAt: number;
}

function mapRow(row: any): RpgDropRecord {
  return {
    id: row.id,
    guildId: row.guild_id,
    channelId: row.channel_id,
    messageId: row.message_id,
    rewardCoins: row.reward_coins,
    rewardItemId: row.reward_item_id ?? null,
    claimedBy: row.claimed_by ?? null,
    claimedAt: row.claimed_at ?? null,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  };
}

export function createRpgDrop(data: {
  guildId: string;
  channelId: string;
  messageId: string;
  rewardCoins: number;
  rewardItemId?: number | null;
  ttlMs?: number;
}): number {
  const db = getDb();
  const now = Date.now();
  const expiresAt = now + (data.ttlMs ?? 30 * 60 * 1000);
  const res = db.prepare(`
    INSERT INTO rpg_drops (guild_id, channel_id, message_id, reward_coins, reward_item_id, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.guildId,
    data.channelId,
    data.messageId,
    Math.max(1, Math.round(data.rewardCoins)),
    data.rewardItemId ?? null,
    expiresAt,
    now
  );
  return Number(res.lastInsertRowid);
}

export function getRpgDropById(id: number): RpgDropRecord | null {
  const db = getDb();
  const row = db.prepare(`SELECT * FROM rpg_drops WHERE id = ?`).get(id) as any;
  return row ? mapRow(row) : null;
}

export function claimRpgDropAtomic(
  dropId: number,
  guildId: string,
  userId: string,
  options?: { source?: 'discord' | 'web' }
): { success: boolean; reason?: 'not_found' | 'already_claimed' | 'expired'; drop?: RpgDropRecord; eventId?: number } {
  const db = getDb();
  const now = Date.now();
  const source = options?.source ?? 'discord';

  const tx = db.transaction(() => {
    const existing = getRpgDropById(dropId);
    if (!existing || existing.guildId !== guildId) {
      return { success: false as const, reason: 'not_found' as const };
    }
    if (existing.claimedBy) {
      return { success: false as const, reason: 'already_claimed' as const, drop: existing };
    }
    if (existing.expiresAt <= now) {
      return { success: false as const, reason: 'expired' as const, drop: existing };
    }

    const res = db.prepare(`
      UPDATE rpg_drops
      SET claimed_by = ?, claimed_at = ?
      WHERE id = ? AND guild_id = ? AND claimed_by IS NULL AND expires_at > ?
    `).run(userId, now, dropId, guildId, now);

    if (res.changes === 0) {
      return { success: false as const, reason: 'already_claimed' as const, drop: existing };
    }

    db.prepare(`
      INSERT INTO economy_wallets (guild_id, user_id, balance, total_earned)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(guild_id, user_id) DO UPDATE SET
        balance = balance + excluded.balance,
        total_earned = total_earned + excluded.total_earned
    `).run(guildId, userId, existing.rewardCoins, existing.rewardCoins);

    db.prepare(`
      INSERT INTO economy_transactions (guild_id, user_id, type, amount, description)
      VALUES (?, ?, 'drop', ?, ?)
    `).run(guildId, userId, existing.rewardCoins, `Claimed chest drop #${dropId}`);

    if (existing.rewardItemId) {
      addToInventory(guildId, userId, existing.rewardItemId, 1);
    }

    // Write chest event atomically in the SAME transaction (no Discord call inside tx!)
    const item = existing.rewardItemId ? getItemDefinition(existing.rewardItemId) : null;
    const eventId = insertRpgEventStrict({
      guildId,
      externalId: `drop:${dropId}`,
      eventType: 'chest',
      actorId: userId,
      summary: item ? `${existing.rewardCoins} + ${item.name}` : String(existing.rewardCoins),
      meta: {
        coins: existing.rewardCoins,
        itemName: item?.name ?? null,
        rarity: item?.rarity ?? null,
        source,
        channelId: existing.channelId,
      },
      needsDiscordPublish: true,
      createdAt: now,
    });

    return {
      success: true as const,
      drop: { ...existing, claimedBy: userId, claimedAt: now },
      eventId,
    };
  });

  return tx.immediate();
}

export function getActiveUnclaimedDrops(guildId: string, limit = 10): RpgDropRecord[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT * FROM rpg_drops
    WHERE guild_id = ? AND claimed_by IS NULL AND expires_at > ?
    ORDER BY created_at DESC LIMIT ?
  `).all(guildId, Date.now(), limit) as any[];
  return rows.map(mapRow);
}

export function getExpiredUnclaimedDrops(limit = 20): RpgDropRecord[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT * FROM rpg_drops
    WHERE claimed_by IS NULL AND expires_at <= ?
    ORDER BY expires_at ASC LIMIT ?
  `).all(Date.now(), limit) as any[];
  return rows.map(mapRow);
}

export function markDropExpired(dropId: number): void {
  const db = getDb();
  db.prepare(`UPDATE rpg_drops SET claimed_by = 'EXPIRED', claimed_at = ? WHERE id = ? AND claimed_by IS NULL`)
    .run(Date.now(), dropId);
}
