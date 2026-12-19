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
  imageUrl: string | null;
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
    imageUrl: row.image_url ?? null,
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
  imageUrl?: string | null;
}): LfgEventRecord {
  const db = getDb();
  const result = db.prepare(`
    INSERT INTO lfg_events (guild_id, channel_id, creator_id, title, game, description, activity_type, max_slots, starts_at, roles_config, image_url, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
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
    input.imageUrl?.trim() || null,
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

export function updateLfgEvent(
  eventId: number,
  updates: {
    title?: string;
    game?: string | null;
    description?: string | null;
    activityType?: string;
    maxSlots?: number;
    startsAt?: number | null;
    rolesConfig?: LfgRolesConfig | null;
    imageUrl?: string | null;
  }
): LfgEventRecord | null {
  const cur = getLfgEventById(eventId);
  if (!cur) return null;

  const nextTitle = (updates.title !== undefined ? updates.title : cur.title).trim().slice(0, 100) || cur.title;
  const nextGame = updates.game !== undefined ? (updates.game?.trim().slice(0, 80) || null) : cur.game;
  const nextDesc = updates.description !== undefined ? (updates.description?.trim().slice(0, 400) || null) : cur.description;
  const nextActivity = updates.activityType ?? cur.activityType;
  const nextMaxSlots = Math.max(2, Math.min(50, updates.maxSlots ?? cur.maxSlots));
  const nextStartsAt = updates.startsAt !== undefined ? updates.startsAt : cur.startsAt;
  const nextRolesConfig = updates.rolesConfig !== undefined ? updates.rolesConfig : cur.rolesConfig;
  const nextImageUrl = updates.imageUrl !== undefined ? (updates.imageUrl?.trim() || null) : cur.imageUrl;

  const startsAtChanged = nextStartsAt !== cur.startsAt;
  const nextReminderSent = startsAtChanged ? 0 : (cur.reminderSent ? 1 : 0);

  let nextStatus = cur.status;
  if (cur.status === 'open' || cur.status === 'full') {
    const joinedCount = getLfgSignups(eventId).filter(s => s.status === 'joined').length;
    nextStatus = joinedCount >= nextMaxSlots ? 'full' : 'open';
  }

  getDb().prepare(`
    UPDATE lfg_events
    SET title = ?, game = ?, description = ?, activity_type = ?,
        max_slots = ?, starts_at = ?, roles_config = ?, image_url = ?, status = ?, reminder_sent = ?
    WHERE id = ?
  `).run(
    nextTitle,
    nextGame,
    nextDesc,
    nextActivity,
    nextMaxSlots,
    nextStartsAt,
    nextRolesConfig ? JSON.stringify(nextRolesConfig) : null,
    nextImageUrl,
    nextStatus,
    nextReminderSent,
    eventId
  );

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

export interface LfgTemplateRecord {
  id: number;
  guildId: string;
  name: string;
  title: string;
  game: string | null;
  description: string | null;
  activityType: string;
  channelId: string | null;
  maxSlots: number;
  rolesConfig: LfgRolesConfig | null;
  defaultTime: string | null;
  imageUrl: string | null;
  createdBy: string;
  createdAt: number;
}

function mapTemplate(row: any): LfgTemplateRecord {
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
    name: row.name,
    title: row.title,
    game: row.game ?? null,
    description: row.description ?? null,
    activityType: row.activity_type,
    channelId: row.channel_id ?? null,
    maxSlots: row.max_slots,
    rolesConfig,
    defaultTime: row.default_time ?? null,
    imageUrl: row.image_url ?? null,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

export function createLfgTemplate(input: {
  guildId: string;
  name: string;
  title: string;
  game?: string | null;
  description?: string | null;
  activityType?: string;
  channelId?: string | null;
  maxSlots: number;
  rolesConfig?: LfgRolesConfig | null;
  defaultTime?: string | null;
  imageUrl?: string | null;
  createdBy: string;
}): LfgTemplateRecord {
  const db = getDb();
  const res = db.prepare(`
    INSERT INTO lfg_templates (
      guild_id, name, title, game, description, activity_type, channel_id,
      max_slots, roles_config, default_time, image_url, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    input.guildId,
    input.name.trim(),
    input.title.trim(),
    input.game?.trim() || null,
    input.description?.trim() || null,
    input.activityType ?? 'raid',
    input.channelId || null,
    Math.max(2, Math.min(50, input.maxSlots)),
    input.rolesConfig ? JSON.stringify(input.rolesConfig) : null,
    input.defaultTime?.trim() || null,
    input.imageUrl?.trim() || null,
    input.createdBy,
    Date.now()
  );
  return getLfgTemplateById(Number(res.lastInsertRowid))!;
}

export function getLfgTemplateById(id: number): LfgTemplateRecord | null {
  const row = getDb().prepare(`SELECT * FROM lfg_templates WHERE id = ?`).get(id);
  return row ? mapTemplate(row) : null;
}

export function listGuildLfgTemplates(guildId: string): LfgTemplateRecord[] {
  const rows = getDb()
    .prepare(`SELECT * FROM lfg_templates WHERE guild_id = ? ORDER BY name ASC, id ASC`)
    .all(guildId) as any[];
  return rows.map(mapTemplate);
}

export function updateLfgTemplate(
  id: number,
  updates: {
    name?: string;
    title?: string;
    game?: string | null;
    description?: string | null;
    activityType?: string;
    channelId?: string | null;
    maxSlots?: number;
    rolesConfig?: LfgRolesConfig | null;
    defaultTime?: string | null;
    imageUrl?: string | null;
  }
): LfgTemplateRecord | null {
  const cur = getLfgTemplateById(id);
  if (!cur) return null;
  getDb().prepare(`
    UPDATE lfg_templates
    SET name = ?, title = ?, game = ?, description = ?, activity_type = ?,
        channel_id = ?, max_slots = ?, roles_config = ?, default_time = ?, image_url = ?
    WHERE id = ?
  `).run(
    (updates.name ?? cur.name).trim(),
    (updates.title ?? cur.title).trim(),
    updates.game !== undefined ? (updates.game?.trim() || null) : cur.game,
    updates.description !== undefined ? (updates.description?.trim() || null) : cur.description,
    updates.activityType ?? cur.activityType,
    updates.channelId !== undefined ? (updates.channelId || null) : cur.channelId,
    Math.max(2, Math.min(50, updates.maxSlots ?? cur.maxSlots)),
    updates.rolesConfig !== undefined
      ? (updates.rolesConfig ? JSON.stringify(updates.rolesConfig) : null)
      : (cur.rolesConfig ? JSON.stringify(cur.rolesConfig) : null),
    updates.defaultTime !== undefined ? (updates.defaultTime?.trim() || null) : cur.defaultTime,
    updates.imageUrl !== undefined ? (updates.imageUrl?.trim() || null) : cur.imageUrl,
    id
  );
  return getLfgTemplateById(id);
}

export function deleteLfgTemplate(id: number): boolean {
  const res = getDb().prepare(`DELETE FROM lfg_templates WHERE id = ?`).run(id);
  return res.changes > 0;
}
