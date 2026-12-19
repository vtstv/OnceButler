// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Server RPG Event Feed Repository (Bounded per-guild log)
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { publishRpgEventToDiscord } from './rpgFeedPublisher.js';

export type RpgEventType =
  | 'loot'
  | 'boss_defeat'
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
  createdAt: number;
}

const MAX_EVENTS_PER_GUILD = 200;

export function recordRpgEvent(data: {
  guildId: string;
  eventType: RpgEventType;
  actorId?: string | null;
  targetId?: string | null;
  summary: string;
  meta?: Record<string, unknown>;
}): void {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO rpg_events (guild_id, event_type, actor_id, target_id, summary, meta_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      data.guildId,
      data.eventType,
      data.actorId ?? null,
      data.targetId ?? null,
      data.summary.slice(0, 240),
      JSON.stringify(data.meta ?? {}),
      Date.now()
    );

    // Keep table bounded per guild (runs fast on indexed guild_id + id)
    db.prepare(`
      DELETE FROM rpg_events
      WHERE guild_id = ? AND id NOT IN (
        SELECT id FROM rpg_events WHERE guild_id = ? ORDER BY id DESC LIMIT ?
      )
    `).run(data.guildId, data.guildId, MAX_EVENTS_PER_GUILD);

    publishRpgEventToDiscord(data);
  } catch (err) {
    console.error('[RPG FEED] Failed to record event:', err);
  }
}

export function getRecentRpgEvents(guildId: string, limit = 30): RpgEventRecord[] {
  const db = getDb();
  const safeLimit = Math.min(100, Math.max(1, limit));
  const rows = db.prepare(`
    SELECT id, guild_id, event_type, actor_id, target_id, summary, meta_json, created_at
    FROM rpg_events
    WHERE guild_id = ?
    ORDER BY id DESC
    LIMIT ?
  `).all(guildId, safeLimit) as any[];

  return rows.map((r) => {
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
      createdAt: r.created_at,
    };
  });
}
