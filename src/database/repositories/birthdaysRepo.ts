// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Birthdays & Member Profiles Repository
// Licensed under MIT License

import { getDb } from '../db.js';

export interface GuildBirthdayRecord {
  guildId: string;
  userId: string;
  month: number;
  day: number;
  year: number | null;
  zodiac: string;
  isPublic: boolean;
  lastCelebratedYear: number | null;
  lastRemindedYear: number | null;
  activeRoleUntil: number | null;
  updatedAt: number;
}

export interface MemberProfileRecord {
  guildId: string;
  userId: string;
  inGameName: string | null;
  favoriteGame: string | null;
  timezone: string | null;
  bio: string | null;
  updatedAt: number;
}

function mapBirthday(row: any): GuildBirthdayRecord {
  return {
    guildId: row.guild_id,
    userId: row.user_id,
    month: row.month,
    day: row.day,
    year: row.year ?? null,
    zodiac: row.zodiac,
    isPublic: row.is_public === 1,
    lastCelebratedYear: row.last_celebrated_year ?? null,
    lastRemindedYear: row.last_reminded_year ?? null,
    activeRoleUntil: row.active_role_until ?? null,
    updatedAt: row.updated_at,
  };
}

export function computeZodiacSign(month: number, day: number): string {
  if ((month === 3 && day >= 21) || (month === 4 && day <= 19)) return 'aries';
  if ((month === 4 && day >= 20) || (month === 5 && day <= 20)) return 'taurus';
  if ((month === 5 && day >= 21) || (month === 6 && day <= 20)) return 'gemini';
  if ((month === 6 && day >= 21) || (month === 7 && day <= 22)) return 'cancer';
  if ((month === 7 && day >= 23) || (month === 8 && day <= 22)) return 'leo';
  if ((month === 8 && day >= 23) || (month === 9 && day <= 22)) return 'virgo';
  if ((month === 9 && day >= 23) || (month === 10 && day <= 22)) return 'libra';
  if ((month === 10 && day >= 23) || (month === 11 && day <= 21)) return 'scorpio';
  if ((month === 11 && day >= 22) || (month === 12 && day <= 21)) return 'sagittarius';
  if ((month === 12 && day >= 22) || (month === 1 && day <= 19)) return 'capricorn';
  if ((month === 1 && day >= 20) || (month === 2 && day <= 18)) return 'aquarius';
  return 'pisces';
}

export function upsertBirthday(input: {
  guildId: string;
  userId: string;
  month: number;
  day: number;
  year?: number | null;
  isPublic?: boolean;
}): GuildBirthdayRecord {
  const zodiac = computeZodiacSign(input.month, input.day);
  const existing = getBirthday(input.guildId, input.userId);
  const isPublic = input.isPublic ?? existing?.isPublic ?? true;

  getDb().prepare(`
    INSERT INTO guild_birthdays (guild_id, user_id, month, day, year, zodiac, is_public, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(guild_id, user_id) DO UPDATE SET
      month = excluded.month,
      day = excluded.day,
      year = excluded.year,
      zodiac = excluded.zodiac,
      is_public = excluded.is_public,
      updated_at = excluded.updated_at
  `).run(input.guildId, input.userId, input.month, input.day, input.year ?? null, zodiac, isPublic ? 1 : 0, Date.now());

  return getBirthday(input.guildId, input.userId)!;
}

export function getBirthday(guildId: string, userId: string): GuildBirthdayRecord | null {
  const row = getDb().prepare(`SELECT * FROM guild_birthdays WHERE guild_id = ? AND user_id = ?`).get(guildId, userId);
  return row ? mapBirthday(row) : null;
}

export function setBirthdayVisibility(guildId: string, userId: string, isPublic: boolean): GuildBirthdayRecord | null {
  getDb().prepare(`UPDATE guild_birthdays SET is_public = ?, updated_at = ? WHERE guild_id = ? AND user_id = ?`)
    .run(isPublic ? 1 : 0, Date.now(), guildId, userId);
  return getBirthday(guildId, userId);
}

export function deleteBirthday(guildId: string, userId: string): boolean {
  const res = getDb().prepare(`DELETE FROM guild_birthdays WHERE guild_id = ? AND user_id = ?`).run(guildId, userId);
  return res.changes > 0;
}

export function listGuildBirthdays(guildId: string): GuildBirthdayRecord[] {
  const rows = getDb().prepare(`
    SELECT * FROM guild_birthdays
    WHERE guild_id = ?
    ORDER BY month ASC, day ASC, user_id ASC
  `).all(guildId) as any[];
  return rows.map(mapBirthday);
}

export function getBirthdaysForDate(guildId: string, month: number, day: number): GuildBirthdayRecord[] {
  const rows = getDb().prepare(`
    SELECT * FROM guild_birthdays WHERE guild_id = ? AND month = ? AND day = ?
  `).all(guildId, month, day) as any[];
  return rows.map(mapBirthday);
}

export function markBirthdayCelebrated(guildId: string, userId: string, year: number, roleUntil: number | null): void {
  getDb().prepare(`
    UPDATE guild_birthdays
    SET last_celebrated_year = ?, active_role_until = ?
    WHERE guild_id = ? AND user_id = ?
  `).run(year, roleUntil, guildId, userId);
}

export function markBirthdayReminded(guildId: string, userId: string, year: number): void {
  getDb().prepare(`
    UPDATE guild_birthdays
    SET last_reminded_year = ?
    WHERE guild_id = ? AND user_id = ?
  `).run(year, guildId, userId);
}

export function getExpiredBirthdayRoles(nowMs: number): GuildBirthdayRecord[] {
  const rows = getDb().prepare(`
    SELECT * FROM guild_birthdays
    WHERE active_role_until IS NOT NULL AND active_role_until <= ?
  `).all(nowMs) as any[];
  return rows.map(mapBirthday);
}

export function clearBirthdayRoleExpiry(guildId: string, userId: string): void {
  getDb().prepare(`UPDATE guild_birthdays SET active_role_until = NULL WHERE guild_id = ? AND user_id = ?`).run(guildId, userId);
}

export function getMemberProfile(guildId: string, userId: string): MemberProfileRecord | null {
  const row = getDb().prepare(`SELECT * FROM member_profiles WHERE guild_id = ? AND user_id = ?`).get(guildId, userId) as any;
  if (!row) return null;
  return {
    guildId: row.guild_id,
    userId: row.user_id,
    inGameName: row.in_game_name ?? null,
    favoriteGame: row.favorite_game ?? null,
    timezone: row.timezone ?? null,
    bio: row.bio ?? null,
    updatedAt: row.updated_at,
  };
}

export function upsertMemberProfile(input: {
  guildId: string;
  userId: string;
  inGameName?: string | null;
  favoriteGame?: string | null;
  timezone?: string | null;
  bio?: string | null;
}): MemberProfileRecord {
  const current = getMemberProfile(input.guildId, input.userId);
  const next = {
    inGameName: input.inGameName !== undefined ? input.inGameName : (current?.inGameName ?? null),
    favoriteGame: input.favoriteGame !== undefined ? input.favoriteGame : (current?.favoriteGame ?? null),
    timezone: input.timezone !== undefined ? input.timezone : (current?.timezone ?? null),
    bio: input.bio !== undefined ? input.bio : (current?.bio ?? null),
  };

  getDb().prepare(`
    INSERT INTO member_profiles (guild_id, user_id, in_game_name, favorite_game, timezone, bio, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(guild_id, user_id) DO UPDATE SET
      in_game_name = excluded.in_game_name,
      favorite_game = excluded.favorite_game,
      timezone = excluded.timezone,
      bio = excluded.bio,
      updated_at = excluded.updated_at
  `).run(input.guildId, input.userId, next.inGameName, next.favoriteGame, next.timezone, next.bio, Date.now());

  return getMemberProfile(input.guildId, input.userId)!;
}
