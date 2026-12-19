// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - RPG Clans / Squads Repository
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { logTransaction, removeBalancePreferCashThenBank } from '../database/repositories/economyRepo.js';
import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import { unlockAchievement } from './rpgAchievements.js';
import { recordRpgEvent } from './rpgFeedRepo.js';

export interface RpgClan {
  id: number;
  guildId: string;
  name: string;
  ownerId: string;
  treasury: number;
  level: number;
  huntBonusPct: number;
  membersCount: number;
  createdAt: number;
}

export function getGuildClans(guildId: string): RpgClan[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT c.*, COUNT(m.user_id) AS members_count
    FROM rpg_clans c
    LEFT JOIN rpg_clan_members m ON m.clan_id = c.id
    WHERE c.guild_id = ?
    GROUP BY c.id
    ORDER BY c.level DESC, c.treasury DESC
  `).all(guildId) as any[];
  return rows.map(r => ({
    id: r.id,
    guildId: r.guild_id,
    name: r.name,
    ownerId: r.owner_id,
    treasury: r.treasury,
    level: r.level,
    huntBonusPct: r.hunt_bonus_pct,
    membersCount: r.members_count ?? 0,
    createdAt: r.created_at,
  }));
}

export function getUserClan(guildId: string, userId: string): RpgClan | null {
  const db = getDb();
  const row = db.prepare(`
    SELECT c.*, (SELECT COUNT(*) FROM rpg_clan_members WHERE clan_id = c.id) AS members_count
    FROM rpg_clan_members m
    JOIN rpg_clans c ON c.id = m.clan_id
    WHERE m.guild_id = ? AND m.user_id = ?
  `).get(guildId, userId) as any;
  if (!row) return null;
  return {
    id: row.id,
    guildId: row.guild_id,
    name: row.name,
    ownerId: row.owner_id,
    treasury: row.treasury,
    level: row.level,
    huntBonusPct: row.hunt_bonus_pct,
    membersCount: row.members_count ?? 1,
    createdAt: row.created_at,
  };
}

export function getUserClanHuntBonusPct(guildId: string, userId: string): number {
  const clan = getUserClan(guildId, userId);
  return clan ? clan.huntBonusPct : 0;
}

export function createClan(
  guildId: string,
  ownerId: string,
  name: string,
  settings: GuildSettings
): { ok: boolean; error?: string; clanId?: number } {
  if (!settings.economyEnableClans) return { ok: false, error: 'Clans are disabled on this server.' };
  const cleanName = name.trim().slice(0, 32);
  if (cleanName.length < 2) return { ok: false, error: 'Clan name must be at least 2 characters.' };

  const db = getDb();
  const tx = db.transaction(() => {
    if (getUserClan(guildId, ownerId)) return { ok: false as const, error: 'You are already in a clan.' };
    const exists = db.prepare(`SELECT id FROM rpg_clans WHERE guild_id = ? AND name = ?`).get(guildId, cleanName);
    if (exists) return { ok: false as const, error: 'Clan name already taken.' };

    const cost = Math.max(0, settings.economyClanCreateCost ?? 1000);
    if (cost > 0 && !removeBalancePreferCashThenBank(guildId, ownerId, cost).ok) {
      return { ok: false as const, error: `Need ${cost} coins to found a clan.` };
    }

    const now = Date.now();
    const res = db.prepare(`
      INSERT INTO rpg_clans (guild_id, name, owner_id, treasury, level, hunt_bonus_pct, created_at)
      VALUES (?, ?, ?, 0, 1, 5, ?)
    `).run(guildId, cleanName, ownerId, now);
    const clanId = Number(res.lastInsertRowid);
    db.prepare(`
      INSERT INTO rpg_clan_members (guild_id, user_id, clan_id, role, donated, joined_at)
      VALUES (?, ?, ?, 'owner', 0, ?)
    `).run(guildId, ownerId, clanId, now);

    if (cost > 0) logTransaction(guildId, ownerId, 'clan', -cost, `Founded clan ${cleanName}`);
    unlockAchievement(guildId, ownerId, 'clan_founder');
    recordRpgEvent({
      guildId,
      eventType: 'clan_create',
      actorId: ownerId,
      summary: cleanName,
      meta: { clanName: cleanName },
    });
    return { ok: true as const, clanId };
  });
  return tx();
}

export function joinClan(guildId: string, userId: string, clanId: number, settings: GuildSettings): { ok: boolean; error?: string } {
  if (!settings.economyEnableClans) return { ok: false, error: 'Clans are disabled.' };
  const db = getDb();
  const tx = db.transaction(() => {
    if (getUserClan(guildId, userId)) return { ok: false as const, error: 'Leave your current clan first.' };
    const clan = db.prepare(`SELECT id FROM rpg_clans WHERE id = ? AND guild_id = ?`).get(clanId, guildId);
    if (!clan) return { ok: false as const, error: 'Clan not found.' };
    const count = (db.prepare(`SELECT COUNT(*) AS c FROM rpg_clan_members WHERE clan_id = ?`).get(clanId) as { c: number }).c;
    const maxMembers = Math.max(2, settings.economyClanMaxMembers ?? 20);
    if (count >= maxMembers) return { ok: false as const, error: 'Clan is full.' };
    db.prepare(`
      INSERT INTO rpg_clan_members (guild_id, user_id, clan_id, role, donated, joined_at)
      VALUES (?, ?, ?, 'member', 0, ?)
    `).run(guildId, userId, clanId, Date.now());
    return { ok: true as const };
  });
  return tx();
}

export function leaveClan(guildId: string, userId: string): { ok: boolean; error?: string } {
  const db = getDb();
  const tx = db.transaction(() => {
    const clan = getUserClan(guildId, userId);
    if (!clan) return { ok: false as const, error: 'You are not in a clan.' };
    if (clan.ownerId === userId) {
      db.prepare(`DELETE FROM rpg_clan_members WHERE clan_id = ?`).run(clan.id);
      db.prepare(`DELETE FROM rpg_clans WHERE id = ?`).run(clan.id);
    } else {
      db.prepare(`DELETE FROM rpg_clan_members WHERE guild_id = ? AND user_id = ?`).run(guildId, userId);
    }
    return { ok: true as const };
  });
  return tx();
}

export function donateToClan(guildId: string, userId: string, amount: number): { ok: boolean; error?: string; treasury?: number } {
  const safe = Math.round(amount);
  if (safe <= 0) return { ok: false, error: 'Invalid amount.' };
  const db = getDb();
  const tx = db.transaction(() => {
    const clan = getUserClan(guildId, userId);
    if (!clan) return { ok: false as const, error: 'You are not in a clan.' };
    if (!removeBalancePreferCashThenBank(guildId, userId, safe).ok) return { ok: false as const, error: 'Insufficient balance.' };
    db.prepare(`UPDATE rpg_clans SET treasury = treasury + ? WHERE id = ?`).run(safe, clan.id);
    db.prepare(`UPDATE rpg_clan_members SET donated = donated + ? WHERE guild_id = ? AND user_id = ?`).run(safe, guildId, userId);
    logTransaction(guildId, userId, 'clan', -safe, `Donated to clan ${clan.name}`);
    return { ok: true as const, treasury: clan.treasury + safe };
  });
  return tx();
}

export function upgradeClan(guildId: string, userId: string, settings: GuildSettings): { ok: boolean; error?: string; newLevel?: number; bonusPct?: number; cost?: number } {
  const db = getDb();
  const tx = db.transaction(() => {
    const clan = getUserClan(guildId, userId);
    if (!clan) return { ok: false as const, error: 'You are not in a clan.' };
    if (clan.ownerId !== userId) return { ok: false as const, error: 'Only the clan owner can upgrade.' };
    const maxLv = Math.max(2, settings.economyClanMaxLevel ?? 5);
    if (clan.level >= maxLv) return { ok: false as const, error: `Clan is already max level (${maxLv}).` };
    const cost = Math.round((settings.economyClanCreateCost ?? 1000) * clan.level * 1.2);
    if (clan.treasury < cost) return { ok: false as const, error: `Need ${cost} coins in clan treasury.` };

    const nextLv = clan.level + 1;
    const bonusPct = nextLv * 5;
    db.prepare(`UPDATE rpg_clans SET treasury = treasury - ?, level = ?, hunt_bonus_pct = ? WHERE id = ?`).run(cost, nextLv, bonusPct, clan.id);
    return { ok: true as const, newLevel: nextLv, bonusPct, cost };
  });
  return tx();
}

export interface RpgClanMember {
  userId: string;
  role: 'owner' | 'member';
  donated: number;
  joinedAt: number;
}

export function getClanMembers(guildId: string, clanId: number): RpgClanMember[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT user_id, role, donated, joined_at
    FROM rpg_clan_members
    WHERE guild_id = ? AND clan_id = ?
    ORDER BY CASE WHEN role = 'owner' THEN 0 ELSE 1 END, donated DESC, joined_at ASC
  `).all(guildId, clanId) as any[];
  return rows.map((r) => ({
    userId: r.user_id,
    role: r.role === 'owner' ? 'owner' : 'member',
    donated: r.donated ?? 0,
    joinedAt: r.joined_at ?? 0,
  }));
}

export function deleteClanAdmin(guildId: string, clanId: number): boolean {
  const db = getDb();
  const tx = db.transaction(() => {
    const res = db.prepare(`DELETE FROM rpg_clans WHERE id = ? AND guild_id = ?`).run(clanId, guildId);
    if (res.changes > 0) db.prepare(`DELETE FROM rpg_clan_members WHERE clan_id = ?`).run(clanId);
    return res.changes > 0;
  });
  return tx();
}
