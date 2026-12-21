// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Steam News Repository
// Licensed under MIT License

import { getDb } from '../database/db.js';

export interface ProcessedNewsRecord {
  gid: string;
  guildId: string;
  title: string;
  processedAt: number;
  channelId: string;
}

export function initSteamNewsTable(): void {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS steam_news_processed (
      gid TEXT NOT NULL,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      title TEXT NOT NULL,
      processed_at INTEGER NOT NULL,
      app_id INTEGER,
      PRIMARY KEY (gid, guild_id, channel_id)
    );

    CREATE INDEX IF NOT EXISTS idx_steam_news_gid
    ON steam_news_processed(gid);

    CREATE INDEX IF NOT EXISTS idx_steam_news_guild
    ON steam_news_processed(guild_id);

    CREATE TABLE IF NOT EXISTS steam_news_last_messages (
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      app_id INTEGER NOT NULL,
      category TEXT NOT NULL,
      gid TEXT NOT NULL,
      message_ids_json TEXT NOT NULL,
      posted_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, channel_id, app_id, category)
    );
  `);

  try {
    db.exec('ALTER TABLE steam_news_processed ADD COLUMN app_id INTEGER');
  } catch (e: any) {
    if (!e.message.includes('duplicate column')) throw e;
  }
}

export function isNewsProcessed(gid: string, guildId: string, channelId: string): boolean {
  const db = getDb();
  const row = db.prepare(`
    SELECT 1 FROM steam_news_processed 
    WHERE gid = ? AND guild_id = ? AND channel_id = ?
  `).get(gid, guildId, channelId);
  return !!row;
}

export function markNewsProcessed(
  gid: string,
  guildId: string,
  channelId: string,
  title: string,
  appId: number | null = null
): void {
  const db = getDb();
  db.prepare(`
    INSERT OR REPLACE INTO steam_news_processed (gid, guild_id, channel_id, title, processed_at, app_id)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(gid, guildId, channelId, title, Date.now(), appId);
}

export function getProcessedNewsForGuild(guildId: string, limit = 20): ProcessedNewsRecord[] {
  const db = getDb();
  return db.prepare(`
    SELECT gid, guild_id as guildId, channel_id as channelId, title, processed_at as processedAt
    FROM steam_news_processed
    WHERE guild_id = ?
    ORDER BY processed_at DESC
    LIMIT ?
  `).all(guildId, limit) as ProcessedNewsRecord[];
}

export function clearOldProcessedNews(daysToKeep = 30): number {
  const db = getDb();
  const cutoff = Date.now() - daysToKeep * 24 * 60 * 60 * 1000;
  const result = db.prepare(`
    DELETE FROM steam_news_processed WHERE processed_at < ?
  `).run(cutoff);
  return result.changes;
}

export interface LastNewsMessageRecord {
  gid: string;
  messageIds: string[];
  postedAt: number;
}

export function getLastNewsMessages(
  guildId: string,
  channelId: string,
  appId: number,
  category: string
): LastNewsMessageRecord | null {
  const db = getDb();
  const row = db.prepare(`
    SELECT gid, message_ids_json, posted_at
    FROM steam_news_last_messages
    WHERE guild_id = ? AND channel_id = ? AND app_id = ? AND category = ?
  `).get(guildId, channelId, appId, category) as {
    gid: string;
    message_ids_json: string;
    posted_at: number;
  } | undefined;
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.message_ids_json);
    const messageIds = Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : [];
    return { gid: row.gid, messageIds, postedAt: row.posted_at };
  } catch {
    return null;
  }
}

export function setLastNewsMessages(
  guildId: string,
  channelId: string,
  appId: number,
  category: string,
  gid: string,
  messageIds: string[]
): void {
  const db = getDb();
  const cleanIds = messageIds.filter((id): id is string => typeof id === 'string' && id.length > 0);
  db.prepare(`
    INSERT OR REPLACE INTO steam_news_last_messages
      (guild_id, channel_id, app_id, category, gid, message_ids_json, posted_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(guildId, channelId, appId, category, gid, JSON.stringify(cleanIds), Date.now());
}
