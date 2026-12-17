// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Admin Override Guilds Repository
// Licensed under MIT License

import { getDb } from '../db.js';

export interface AdminOverrideEntry {
  guild_id: string;
  added_at: number;
  added_by: string;
  note: string;
}

export function addToAdminOverride(guildId: string, addedBy: string, note: string = ''): void {
  const db = getDb();
  db.prepare(`
    INSERT OR REPLACE INTO admin_override_guilds (guild_id, added_at, added_by, note)
    VALUES (?, ?, ?, ?)
  `).run(guildId, Date.now(), addedBy, note);
}

export function removeFromAdminOverride(guildId: string): void {
  const db = getDb();
  db.prepare('DELETE FROM admin_override_guilds WHERE guild_id = ?').run(guildId);
}

export function isGuildAdminOverridden(guildId: string): boolean {
  const db = getDb();
  const row = db.prepare('SELECT 1 FROM admin_override_guilds WHERE guild_id = ?').get(guildId);
  return !!row;
}

export function getAdminOverrideGuilds(): AdminOverrideEntry[] {
  const db = getDb();
  return db.prepare('SELECT * FROM admin_override_guilds ORDER BY added_at DESC').all() as AdminOverrideEntry[];
}
