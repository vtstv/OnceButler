// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - LFG / Squad Signups Repository
// Licensed under MIT License

import { getDb } from '../db.js';

export type LfgRoleKey = 'tank' | 'healer' | 'dps' | 'flex' | 'member';
export type LfgStatus = 'open' | 'full' | 'closed' | 'cancelled';

export interface LfgRolesConfig {
  tank?: number;
  healer?: number;
  dps?: number;
  flex?: number;
}

export interface LfgEventRecord {
  id: number;
  guildId: string;
  channelId: string;
  messageId: string | null;
  creatorId: string;
  title: string;
  game: string | null;
  description: string | null;
  activityType: string;
  maxSlots: number;
  startsAt: number | null;
  rolesConfig: LfgRolesConfig | null;
  status: LfgStatus;
  reminderSent: boolean;
  createdAt: number;
}

export interface LfgSignupRecord {
  id: number;
  eventId: number;
  userId: string;
  roleKey: LfgRoleKey;
  status: 'joined' | 'standby';
  joinedAt: number;
}

function mapEvent(row: any): LfgEventRecord {
  let rolesConfig: LfgRolesConfig | null = null;
  if (row.roles_config) {
    try {
      rolesConfig = JSON.parse(row.roles_config);
    } catch {
      rolesConfig = null;
    }
  }
  return {
    id: row.id,
    guildId: row.guild_id,
    channelId: row.channel_id,
    messageId: row.message_id ?? null,
    creatorId: row.creator_id,
    title: row.title,
    game: row.game ?? null,
    description: row.description ?? null,
    activityType: row.activity_type,
    maxSlots: row.max_slots,
    startsAt: row.starts_at ?? null,
    rolesConfig,
    status: row.status as LfgStatus,
    reminderSent: row.reminder_sent === 1,
    createdAt: row.created_at,
  };
}

function mapSignup(row: any): LfgSignupRecord {
  return {
    id: row.id,
    eventId: row.event_id,
    userId: row.user_id,
    roleKey: row.role_key as LfgRoleKey,
    status: row.status === 'standby' ? 'standby' : 'joined',
    joinedAt: row.joined_at,
  };
}

export function createLfgEvent(input: {
  guildId: string;
  channelId: string;
  creatorId: string;
  title: string;
  game?: string | null;
  description?: string | null;
  activityType?: string;
  maxSlots: number;
  startsAt?: number | null;
  rolesConfig?: LfgRolesConfig | null;
}): LfgEventRecord {
  const db = getDb();
  const result = db.prepare(`
    INSERT INTO lfg_events (guild_id, channel_id, creator_id, title, game, description, activity_type, max_slots, starts_at, roles_config, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
  `).run(
    input.guildId,
    input.channelId,
    input.creatorId,
    input.title,
    input.game ?? null,
    input.description ?? null,
    input.activityType ?? 'raid',
    input.maxSlots,
    input.startsAt ?? null,
    input.rolesConfig ? JSON.stringify(input.rolesConfig) : null,
    Date.now()
  );
  return getLfgEventById(Number(result.lastInsertRowid))!;
}

export function setLfgEventMessageId(eventId: number, messageId: string): void {
  getDb().prepare(`UPDATE lfg_events SET message_id = ? WHERE id = ?`).run(messageId, eventId);
}

export function getLfgEventById(id: number): LfgEventRecord | null {
  const row = getDb().prepare(`SELECT * FROM lfg_events WHERE id = ?`).get(id);
  return row ? mapEvent(row) : null;
}

export function getLfgEventByMessageId(messageId: string): LfgEventRecord | null {
  const row = getDb().prepare(`SELECT * FROM lfg_events WHERE message_id = ?`).get(messageId);
  return row ? mapEvent(row) : null;
}

export function listGuildLfgEvents(guildId: string, includeClosed = false, limit = 50): LfgEventRecord[] {
  const db = getDb();
  const rows = includeClosed
    ? db.prepare(`SELECT * FROM lfg_events WHERE guild_id = ? ORDER BY created_at DESC LIMIT ?`).all(guildId, limit)
    : db.prepare(`SELECT * FROM lfg_events WHERE guild_id = ? AND status IN ('open', 'full') ORDER BY COALESCE(starts_at, created_at) ASC LIMIT ?`).all(guildId, limit);
  return (rows as any[]).map(mapEvent);
}

export function getLfgSignups(eventId: number): LfgSignupRecord[] {
  const rows = getDb().prepare(`SELECT * FROM lfg_signups WHERE event_id = ? ORDER BY joined_at ASC`).all(eventId) as any[];
  return rows.map(mapSignup);
}

export function upsertLfgSignup(eventId: number, userId: string, roleKey: LfgRoleKey, status: 'joined' | 'standby'): void {
  getDb().prepare(`
    INSERT INTO lfg_signups (event_id, user_id, role_key, status, joined_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(event_id, user_id) DO UPDATE SET
      role_key = excluded.role_key,
      status = excluded.status,
      joined_at = excluded.joined_at
  `).run(eventId, userId, roleKey, status, Date.now());
}

export function removeLfgSignup(eventId: number, userId: string): boolean {
  const res = getDb().prepare(`DELETE FROM lfg_signups WHERE event_id = ? AND user_id = ?`).run(eventId, userId);
  return res.changes > 0;
}

export function updateLfgEventStatus(eventId: number, status: LfgStatus): LfgEventRecord | null {
  getDb().prepare(`UPDATE lfg_events SET status = ? WHERE id = ?`).run(status, eventId);
  return getLfgEventById(eventId);
}

export function deleteLfgEvent(eventId: number): boolean {
  const res = getDb().prepare(`DELETE FROM lfg_events WHERE id = ?`).run(eventId);
  return res.changes > 0;
}

export function getUpcomingUnremindedLfgEvents(windowEndMs: number): LfgEventRecord[] {
  const now = Date.now();
  const rows = getDb().prepare(`
    SELECT * FROM lfg_events
    WHERE status IN ('open', 'full')
      AND reminder_sent = 0
      AND starts_at IS NOT NULL
      AND starts_at > ?
      AND starts_at <= ?
  `).all(now - 60_000, windowEndMs) as any[];
  return rows.map(mapEvent);
}

export function markLfgReminderSent(eventId: number): void {
  getDb().prepare(`UPDATE lfg_events SET reminder_sent = 1 WHERE id = ?`).run(eventId);
}
