// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Tracked AI Messages Repository
// Licensed under MIT License

import { getDb } from '../db.js';

const MEMORY_CACHE_LIMIT = 500;
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_DB_ROWS = 5000;

const recentAiMessageIds = new Set<string>();
let tableEnsured = false;
let insertCountSincePrune = 0;

function ensureTable(): void {
  if (tableEnsured) return;
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_messages (
      messageId TEXT PRIMARY KEY,
      guildId TEXT NOT NULL,
      channelId TEXT NOT NULL,
      createdAt INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_messages_created ON ai_messages(createdAt);
  `);
  tableEnsured = true;
}

export function resetAiMessagesCacheForTest(): void {
  recentAiMessageIds.clear();
  tableEnsured = false;
  insertCountSincePrune = 0;
}

function addToMemoryCache(messageId: string): void {
  recentAiMessageIds.add(messageId);
  if (recentAiMessageIds.size > MEMORY_CACHE_LIMIT) {
    const oldest = recentAiMessageIds.values().next().value;
    if (oldest) recentAiMessageIds.delete(oldest);
  }
}

export function trackAiMessage(messageId: string, guildId: string, channelId: string): void {
  if (!messageId) return;
  addToMemoryCache(messageId);

  try {
    ensureTable();
    const db = getDb();
    const now = Date.now();
    db.prepare(
      'INSERT OR REPLACE INTO ai_messages (messageId, guildId, channelId, createdAt) VALUES (?, ?, ?, ?)'
    ).run(messageId, guildId, channelId, now);

    insertCountSincePrune += 1;
    if (insertCountSincePrune >= 50) {
      insertCountSincePrune = 0;
      db.prepare('DELETE FROM ai_messages WHERE createdAt < ?').run(now - RETENTION_MS);
      db.prepare(`
        DELETE FROM ai_messages
        WHERE messageId IN (
          SELECT messageId FROM ai_messages
          ORDER BY createdAt DESC
          LIMIT -1 OFFSET ?
        )
      `).run(MAX_DB_ROWS);
    }
  } catch (error) {
    console.error('[AI MSGS] Failed to persist AI message id:', error);
  }
}

export function isTrackedAiMessage(messageId: string): boolean {
  if (!messageId) return false;
  if (recentAiMessageIds.has(messageId)) return true;

  try {
    ensureTable();
    const db = getDb();
    const row = db.prepare('SELECT 1 FROM ai_messages WHERE messageId = ? LIMIT 1').get(messageId);
    if (row) {
      addToMemoryCache(messageId);
      return true;
    }
  } catch (error) {
    console.error('[AI MSGS] Failed to look up AI message id:', error);
  }
  return false;
}
