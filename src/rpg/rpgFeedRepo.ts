// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Server RPG Event Feed Repository (Bounded per-guild log)
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { publishRpgEventToDiscord } from './rpgFeedPublisher.js';

export type RpgEventType =
  | 'loot'
  | 'boss_spawn'
  | 'boss_defeat'
  | 'boss_class_drop'
  | 'duel_win'
  | 'rob'
  | 'upgrade'
  | 'clan_create'
  | 'chest';

export interface RpgEventRecord {
  id: number;
  guildId: string;
  eventType: RpgEventType;
  actorId: string | null;
  targetId: string | null;
  summary: string;
  meta: Record<string, unknown>;
  externalId?: string | null;
  needsDiscordPublish?: boolean;
  discordPublishedAt?: number | null;
  createdAt: number;
}

export interface RpgEventInput {
  guildId: string;
  eventType: RpgEventType;
  actorId?: string | null;
  targetId?: string | null;
  summary: string;
  meta?: Record<string, unknown>;
  externalId?: string | null;
  needsDiscordPublish?: boolean;
  createdAt?: number;
}

const MAX_EVENTS_PER_GUILD = 200;

/**
 * Inserts an RPG event strictly (throws on DB failure) WITHOUT calling Discord.
 * Safe to invoke inside SQLite transactions so rewards and history commit atomically.
 * Returns the event row ID (or the existing ID if `externalId` already exists).
 */
export function insertRpgEventStrict(data: RpgEventInput): number {
  const db = getDb();
  const createdAt = data.createdAt ?? Date.now();
  const needsPublish = data.needsDiscordPublish ? 1 : 0;

  if (data.externalId) {
    const existing = db
      .prepare(`SELECT id FROM rpg_events WHERE guild_id = ? AND external_id = ?`)
      .get(data.guildId, data.externalId) as { id: number } | undefined;
    if (existing) return existing.id;
  }

  const info = db
    .prepare(
      `INSERT INTO rpg_events (guild_id, event_type, actor_id, target_id, summary, meta_json, external_id, needs_discord_publish, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      data.guildId,
      data.eventType,
      data.actorId ?? null,
      data.targetId ?? null,
      data.summary.slice(0, 240),
      JSON.stringify(data.meta ?? {}),
      data.externalId ?? null,
      needsPublish,
      createdAt
    );

  // Keep table bounded per guild without dropping unpublished outbox rows
  db.prepare(
    `DELETE FROM rpg_events
     WHERE guild_id = ?
       AND needs_discord_publish = 0
       AND id NOT IN (
         SELECT id FROM rpg_events WHERE guild_id = ? ORDER BY id DESC LIMIT ?
       )`
  ).run(data.guildId, data.guildId, MAX_EVENTS_PER_GUILD);

  return Number(info.lastInsertRowid);
}

export function getRpgEventById(id: number): RpgEventRecord | null {
  const db = getDb();
  const r = db
    .prepare(
      `SELECT id, guild_id, event_type, actor_id, target_id, summary, meta_json, external_id, needs_discord_publish, discord_published_at, created_at
       FROM rpg_events
       WHERE id = ?`
    )
    .get(id) as any;
  return r ? mapEventRow(r) : null;
}

export function getPendingPublishRpgEvents(limit = 20): RpgEventRecord[] {
  const db = getDb();
  const safeLimit = Math.min(100, Math.max(1, limit));
  const rows = db
    .prepare(
      `SELECT id, guild_id, event_type, actor_id, target_id, summary, meta_json, external_id, needs_discord_publish, discord_published_at, created_at
       FROM rpg_events
       WHERE needs_discord_publish = 1 AND discord_published_at IS NULL
       ORDER BY id ASC
       LIMIT ?`
    )
    .all(safeLimit) as any[];
  return rows.map(mapEventRow);
}

export function markRpgEventPublished(id: number, delivered: boolean, nowMs: number = Date.now()): void {
  const db = getDb();
  db.prepare(
    `UPDATE rpg_events
     SET needs_discord_publish = 0,
         discord_published_at = CASE WHEN ? THEN ? ELSE discord_published_at END
     WHERE id = ?`
  ).run(delivered ? 1 : 0, nowMs, id);
}

function mapEventRow(r: any): RpgEventRecord {
  let meta: Record<string, unknown> = {};
  try {
    meta = JSON.parse(r.meta_json || '{}');
  } catch {
    meta = {};
  }
  return {
    id: r.id,
    guildId: r.guild_id,
    eventType: r.event_type as RpgEventType,
    actorId: r.actor_id ?? null,
    targetId: r.target_id ?? null,
    summary: r.summary,
    meta,
    externalId: r.external_id ?? null,
    needsDiscordPublish: r.needs_discord_publish === 1,
    discordPublishedAt: r.discord_published_at ?? null,
    createdAt: r.created_at,
  };
}

export function recordRpgEvent(data: RpgEventInput): void {
  if (data.eventType === 'loot') return;
  try {
    insertRpgEventStrict({ ...data, needsDiscordPublish: false });
    publishRpgEventToDiscord(data);
  } catch (err) {
    console.error('[RPG FEED] Failed to record event:', err);
  }
}

export function getRecentRpgEvents(guildId: string, limit = 30): RpgEventRecord[] {
  const db = getDb();
  const safeLimit = Math.min(100, Math.max(1, limit));
  const rows = db.prepare(`
    SELECT id, guild_id, event_type, actor_id, target_id, summary, meta_json, external_id, needs_discord_publish, discord_published_at, created_at
    FROM rpg_events
    WHERE guild_id = ? AND event_type != 'loot'
    ORDER BY id DESC
    LIMIT ?
  `).all(guildId, safeLimit) as any[];

  return rows.map(mapEventRow);
}
