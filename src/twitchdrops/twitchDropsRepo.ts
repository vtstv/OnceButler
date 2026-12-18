// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Twitch Drops Repository
// Licensed under MIT License

import { getDb } from '../database/db.js';
import type { PostedCampaignRecord } from './types.js';

/**
 * Initialize the twitch_drops_posted table with composite primary key
 */
export function initTwitchDropsTable(): void {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS twitch_drops_posted (
      campaign_id TEXT NOT NULL,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      campaign_name TEXT NOT NULL,
      game_name TEXT NOT NULL,
      query_game_name TEXT DEFAULT NULL,
      message_id TEXT DEFAULT NULL,
      end_at INTEGER DEFAULT NULL,
      deleted_at INTEGER DEFAULT NULL,
      posted_at INTEGER NOT NULL,
      PRIMARY KEY (campaign_id, guild_id, channel_id)
    );

    CREATE INDEX IF NOT EXISTS idx_twitch_drops_campaign
    ON twitch_drops_posted(campaign_id);

    CREATE INDEX IF NOT EXISTS idx_twitch_drops_guild
    ON twitch_drops_posted(guild_id);

    CREATE INDEX IF NOT EXISTS idx_twitch_drops_guild_channel
    ON twitch_drops_posted(guild_id, channel_id);
  `);

  const columns = [
    'ALTER TABLE twitch_drops_posted ADD COLUMN query_game_name TEXT DEFAULT NULL',
    'ALTER TABLE twitch_drops_posted ADD COLUMN message_id TEXT DEFAULT NULL',
    'ALTER TABLE twitch_drops_posted ADD COLUMN end_at INTEGER DEFAULT NULL',
    'ALTER TABLE twitch_drops_posted ADD COLUMN deleted_at INTEGER DEFAULT NULL',
  ];
  for (const sql of columns) {
    try {
      db.exec(sql);
    } catch (e: any) {
      if (!e.message.includes('duplicate column')) throw e;
    }
  }
}

/**
 * Check if a campaign has already been posted to a specific guild/channel combination
 */
export function isCampaignPosted(campaignId: string, guildId: string, channelId: string): boolean {
  const db = getDb();
  const row = db.prepare(`
    SELECT 1 FROM twitch_drops_posted
    WHERE campaign_id = ? AND guild_id = ? AND channel_id = ?
  `).get(campaignId, guildId, channelId);
  return !!row;
}

/**
 * Mark a campaign as posted to a specific guild/channel combination
 */
export function markCampaignPosted(
  campaignId: string,
  guildId: string,
  channelId: string,
  campaignName: string,
  gameName: string,
  opts?: {
    queryGameName?: string | null;
    messageId?: string | null;
    endAt?: number | null;
  }
): void {
  const db = getDb();
  db.prepare(`
    INSERT OR REPLACE INTO twitch_drops_posted
    (campaign_id, guild_id, channel_id, campaign_name, game_name, query_game_name, message_id, end_at, deleted_at, posted_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
  `).run(
    campaignId,
    guildId,
    channelId,
    campaignName,
    gameName,
    opts?.queryGameName ?? gameName,
    opts?.messageId ?? null,
    opts?.endAt ?? null,
    Date.now()
  );
}

/**
 * Get posted campaigns with active (not yet deleted) Discord messages for a guild/channel
 * optionally filtered by configured queryGameName or display gameName.
 */
export function getActivePostedMessages(
  guildId: string,
  channelId: string,
  gameName?: string
): PostedCampaignRecord[] {
  const db = getDb();
  const selectCols = `
    campaign_id as campaignId,
    guild_id as guildId,
    channel_id as channelId,
    campaign_name as campaignName,
    game_name as gameName,
    query_game_name as queryGameName,
    message_id as messageId,
    end_at as endAt,
    deleted_at as deletedAt,
    posted_at as postedAt
  `;

  if (gameName) {
    const clean = gameName.trim().toLowerCase();
    return db.prepare(`
      SELECT ${selectCols}
      FROM twitch_drops_posted
      WHERE guild_id = ?
        AND channel_id = ?
        AND message_id IS NOT NULL
        AND TRIM(message_id) != ''
        AND (LOWER(COALESCE(query_game_name, game_name)) = ? OR LOWER(game_name) = ?)
    `).all(guildId, channelId, clean, clean) as PostedCampaignRecord[];
  }

  return db.prepare(`
    SELECT ${selectCols}
    FROM twitch_drops_posted
    WHERE guild_id = ?
      AND channel_id = ?
      AND message_id IS NOT NULL
      AND TRIM(message_id) != ''
  `).all(guildId, channelId) as PostedCampaignRecord[];
}

/**
 * Mark a posted campaign's Discord message as deleted while keeping the row so it won't be re-posted.
 */
export function markCampaignMessageDeleted(
  campaignId: string,
  guildId: string,
  channelId: string
): void {
  const db = getDb();
  db.prepare(`
    UPDATE twitch_drops_posted
    SET message_id = NULL, deleted_at = ?
    WHERE campaign_id = ? AND guild_id = ? AND channel_id = ?
  `).run(Date.now(), campaignId, guildId, channelId);
}

/**
 * Get posted campaigns for a specific guild, ordered by most recent first
 */
export function getPostedCampaignsForGuild(guildId: string, limit = 20): PostedCampaignRecord[] {
  const db = getDb();
  return db.prepare(`
    SELECT
      campaign_id as campaignId,
      guild_id as guildId,
      channel_id as channelId,
      campaign_name as campaignName,
      game_name as gameName,
      query_game_name as queryGameName,
      message_id as messageId,
      end_at as endAt,
      deleted_at as deletedAt,
      posted_at as postedAt
    FROM twitch_drops_posted
    WHERE guild_id = ?
    ORDER BY posted_at DESC
    LIMIT ?
  `).all(guildId, limit) as PostedCampaignRecord[];
}

/**
 * Clear old posted campaign records older than the specified number of days
 * @returns Number of records deleted
 */
export function clearOldPostedCampaigns(daysToKeep = 30): number {
  const db = getDb();
  const cutoff = Date.now() - daysToKeep * 24 * 60 * 60 * 1000;
  const result = db.prepare(`
    DELETE FROM twitch_drops_posted WHERE posted_at < ?
  `).run(cutoff);
  return result.changes;
}
