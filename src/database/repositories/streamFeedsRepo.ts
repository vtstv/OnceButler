// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Stream & Feed Alerts Repository
// Licensed under MIT License

import { getDb } from '../db.js';

export type StreamPlatform = 'twitch' | 'youtube' | 'rss';
export type StreamAlertImageMode = 'auto' | 'custom' | 'none';
export type YouTubeFeedMode = 'live' | 'videos' | 'both';

export interface StreamFeedRecord {
  id: number;
  guildId: string;
  platform: StreamPlatform;
  sourceId: string;
  displayName: string;
  channelId: string | null;
  mentionRoleId: string | null;
  customMessage: string | null;
  imageMode: StreamAlertImageMode;
  customImageUrl: string | null;
  youtubeMode: YouTubeFeedMode;
  enabled: boolean;
  lastItemId: string | null;
  lastMessageId: string | null;
  lastMessageChannelId: string | null;
  isLive: boolean;
  lastCheckedAt: number | null;
  lastError: string | null;
  createdAt: number;
}

function normalizeYouTubeMode(raw: unknown): YouTubeFeedMode {
  return raw === 'videos' || raw === 'both' ? raw : 'live';
}

function mapFeed(row: any): StreamFeedRecord {
  return {
    id: row.id,
    guildId: row.guild_id,
    platform: row.platform as StreamPlatform,
    sourceId: row.source_id,
    displayName: row.display_name,
    channelId: row.channel_id ?? null,
    mentionRoleId: row.mention_role_id ?? null,
    customMessage: row.custom_message ?? null,
    imageMode: (row.image_mode === 'custom' || row.image_mode === 'none' ? row.image_mode : 'auto') as StreamAlertImageMode,
    customImageUrl: row.custom_image_url ?? null,
    youtubeMode: normalizeYouTubeMode(row.youtube_mode),
    enabled: row.enabled === 1,
    lastItemId: row.last_item_id ?? null,
    lastMessageId: row.last_message_id ?? null,
    lastMessageChannelId: row.last_message_channel_id ?? null,
    isLive: row.is_live === 1,
    lastCheckedAt: row.last_checked_at ?? null,
    lastError: row.last_error ?? null,
    createdAt: row.created_at,
  };
}

export function createStreamFeed(input: {
  guildId: string;
  platform: StreamPlatform;
  sourceId: string;
  displayName: string;
  channelId?: string | null;
  mentionRoleId?: string | null;
  customMessage?: string | null;
  imageMode?: StreamAlertImageMode;
  customImageUrl?: string | null;
  youtubeMode?: YouTubeFeedMode;
}): StreamFeedRecord {
  const db = getDb();
  const result = db.prepare(`
    INSERT INTO stream_feeds (guild_id, platform, source_id, display_name, channel_id, mention_role_id, custom_message, image_mode, custom_image_url, youtube_mode, enabled, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `).run(
    input.guildId,
    input.platform,
    input.sourceId.trim(),
    input.displayName.trim(),
    input.channelId ?? null,
    input.mentionRoleId ?? null,
    input.customMessage ?? null,
    input.imageMode ?? 'auto',
    input.customImageUrl ?? null,
    normalizeYouTubeMode(input.youtubeMode),
    Date.now()
  );
  return getStreamFeedById(Number(result.lastInsertRowid))!;
}

export function getStreamFeedById(id: number): StreamFeedRecord | null {
  const row = getDb().prepare(`SELECT * FROM stream_feeds WHERE id = ?`).get(id);
  return row ? mapFeed(row) : null;
}

export function listGuildStreamFeeds(guildId: string): StreamFeedRecord[] {
  const rows = getDb().prepare(`SELECT * FROM stream_feeds WHERE guild_id = ? ORDER BY created_at DESC`).all(guildId) as any[];
  return rows.map(mapFeed);
}

export function listAllEnabledStreamFeeds(): StreamFeedRecord[] {
  const rows = getDb().prepare(`
    SELECT sf.* FROM stream_feeds sf
    JOIN guild_settings gs ON gs.guildId = sf.guild_id
    WHERE sf.enabled = 1 AND gs.enableStreamAlerts = 1
  `).all() as any[];
  return rows.map(mapFeed);
}

export function updateStreamFeed(
  id: number,
  updates: Partial<{
    displayName: string;
    channelId: string | null;
    mentionRoleId: string | null;
    customMessage: string | null;
    imageMode: StreamAlertImageMode;
    customImageUrl: string | null;
    youtubeMode: YouTubeFeedMode;
    enabled: boolean;
  }>
): StreamFeedRecord | null {
  const current = getStreamFeedById(id);
  if (!current) return null;

  getDb().prepare(`
    UPDATE stream_feeds
    SET display_name = ?, channel_id = ?, mention_role_id = ?, custom_message = ?, image_mode = ?, custom_image_url = ?, youtube_mode = ?, enabled = ?
    WHERE id = ?
  `).run(
    updates.displayName ?? current.displayName,
    updates.channelId !== undefined ? updates.channelId : current.channelId,
    updates.mentionRoleId !== undefined ? updates.mentionRoleId : current.mentionRoleId,
    updates.customMessage !== undefined ? updates.customMessage : current.customMessage,
    updates.imageMode ?? current.imageMode,
    updates.customImageUrl !== undefined ? updates.customImageUrl : current.customImageUrl,
    updates.youtubeMode !== undefined ? normalizeYouTubeMode(updates.youtubeMode) : current.youtubeMode,
    (updates.enabled ?? current.enabled) ? 1 : 0,
    id
  );
  return getStreamFeedById(id);
}

export function updateStreamFeedState(
  id: number,
  state: {
    lastItemId?: string | null;
    lastMessageId?: string | null;
    lastMessageChannelId?: string | null;
    isLive?: boolean;
    lastError?: string | null;
  }
): void {
  const current = getStreamFeedById(id);
  if (!current) return;
  getDb().prepare(`
    UPDATE stream_feeds
    SET last_item_id = ?, last_message_id = ?, last_message_channel_id = ?, is_live = ?, last_checked_at = ?, last_error = ?
    WHERE id = ?
  `).run(
    state.lastItemId !== undefined ? state.lastItemId : current.lastItemId,
    state.lastMessageId !== undefined ? state.lastMessageId : current.lastMessageId,
    state.lastMessageChannelId !== undefined ? state.lastMessageChannelId : current.lastMessageChannelId,
    (state.isLive !== undefined ? state.isLive : current.isLive) ? 1 : 0,
    Date.now(),
    state.lastError !== undefined ? state.lastError : null,
    id
  );
}

export function deleteStreamFeed(id: number): boolean {
  const res = getDb().prepare(`DELETE FROM stream_feeds WHERE id = ?`).run(id);
  return res.changes > 0;
}

export function hasAnySeenFeedItem(feedId: number): boolean {
  const row = getDb().prepare(`SELECT 1 FROM stream_feed_seen WHERE feed_id = ? LIMIT 1`).get(feedId);
  return Boolean(row);
}

export function hasSeenFeedItem(feedId: number, itemKey: string): boolean {
  const row = getDb().prepare(`SELECT 1 FROM stream_feed_seen WHERE feed_id = ? AND item_key = ?`).get(feedId, itemKey);
  return Boolean(row);
}

export function markFeedItemSeen(feedId: number, itemKey: string): void {
  const db = getDb();
  db.prepare(`
    INSERT OR IGNORE INTO stream_feed_seen (feed_id, item_key, seen_at)
    VALUES (?, ?, ?)
  `).run(feedId, itemKey, Date.now());

  // Cap stored keys per feed to 50 to keep DB minimal on 256MB container
  db.prepare(`
    DELETE FROM stream_feed_seen
    WHERE feed_id = ? AND item_key NOT IN (
      SELECT item_key FROM stream_feed_seen WHERE feed_id = ? ORDER BY seen_at DESC LIMIT 50
    )
  `).run(feedId, feedId);
}
