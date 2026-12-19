// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Tickets Repository
// Licensed under MIT License

import { getDb } from '../db.js';
import { invalidateGuildSettingsCache } from './settingsRepo.js';

export type TicketMode = 'thread' | 'channel';
export type TicketStatus = 'open' | 'closed';

export interface TicketRecord {
  id: number;
  guildId: string;
  ticketNumber: number;
  channelId: string;
  mode: TicketMode;
  creatorId: string;
  claimedBy: string | null;
  topic: string;
  status: TicketStatus;
  closeReason: string | null;
  transcriptUrl: string | null;
  createdAt: number;
  closedAt: number | null;
  closedBy: string | null;
}

function mapTicket(row: any): TicketRecord {
  return {
    id: row.id,
    guildId: row.guild_id,
    ticketNumber: row.ticket_number,
    channelId: row.channel_id,
    mode: (row.mode === 'channel' ? 'channel' : 'thread'),
    creatorId: row.creator_id,
    claimedBy: row.claimed_by ?? null,
    topic: row.topic,
    status: row.status === 'closed' ? 'closed' : 'open',
    closeReason: row.close_reason ?? null,
    transcriptUrl: row.transcript_url ?? null,
    createdAt: row.created_at,
    closedAt: row.closed_at ?? null,
    closedBy: row.closed_by ?? null,
  };
}

export function allocateTicketNumber(guildId: string): number {
  const db = getDb();
  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO guild_settings (guildId, language, managerRoles, rolePreset, ticketsCounter)
      VALUES (?, 'en', '[]', 'en', 1)
      ON CONFLICT(guildId) DO UPDATE SET ticketsCounter = COALESCE(ticketsCounter, 0) + 1
    `).run(guildId);
    const row = db.prepare(`SELECT ticketsCounter FROM guild_settings WHERE guildId = ?`).get(guildId) as { ticketsCounter: number };
    return row.ticketsCounter;
  });
  const ticketNumber = tx();
  invalidateGuildSettingsCache(guildId);
  return ticketNumber;
}

export function createTicketRecord(input: {
  guildId: string;
  ticketNumber: number;
  channelId: string;
  mode: TicketMode;
  creatorId: string;
  topic: string;
}): TicketRecord {
  const db = getDb();
  const now = Date.now();
  const result = db.prepare(`
    INSERT INTO tickets (guild_id, ticket_number, channel_id, mode, creator_id, topic, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'open', ?)
  `).run(input.guildId, input.ticketNumber, input.channelId, input.mode, input.creatorId, input.topic, now);
  return getTicketById(Number(result.lastInsertRowid))!;
}

export function getTicketById(id: number): TicketRecord | null {
  const row = getDb().prepare(`SELECT * FROM tickets WHERE id = ?`).get(id);
  return row ? mapTicket(row) : null;
}

export function getTicketByChannelId(channelId: string): TicketRecord | null {
  const row = getDb().prepare(`SELECT * FROM tickets WHERE channel_id = ?`).get(channelId);
  return row ? mapTicket(row) : null;
}

export function listGuildTickets(guildId: string, status?: TicketStatus, limit = 50): TicketRecord[] {
  const db = getDb();
  const rows = status
    ? db.prepare(`SELECT * FROM tickets WHERE guild_id = ? AND status = ? ORDER BY created_at DESC LIMIT ?`).all(guildId, status, limit)
    : db.prepare(`SELECT * FROM tickets WHERE guild_id = ? ORDER BY status ASC, created_at DESC LIMIT ?`).all(guildId, limit);
  return (rows as any[]).map(mapTicket);
}

export function countOpenTicketsByUser(guildId: string, userId: string): number {
  const row = getDb().prepare(`SELECT COUNT(*) as cnt FROM tickets WHERE guild_id = ? AND creator_id = ? AND status = 'open'`).get(guildId, userId) as { cnt: number };
  return row.cnt;
}

export function claimTicketRecord(id: number, staffUserId: string): TicketRecord | null {
  getDb().prepare(`UPDATE tickets SET claimed_by = ? WHERE id = ?`).run(staffUserId, id);
  return getTicketById(id);
}

export function closeTicketRecord(
  id: number,
  closedBy: string,
  closeReason: string | null = null,
  transcriptUrl: string | null = null
): TicketRecord | null {
  getDb().prepare(`
    UPDATE tickets
    SET status = 'closed',
        closed_at = ?,
        closed_by = ?,
        close_reason = COALESCE(?, close_reason),
        transcript_url = COALESCE(?, transcript_url)
    WHERE id = ?
  `).run(Date.now(), closedBy, closeReason, transcriptUrl, id);
  return getTicketById(id);
}
