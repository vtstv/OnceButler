// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Guild Twitch Drops Games Repository
// Licensed under MIT License

import { getDb } from '../db.js';
import { getGuildSettings, updateGuildSettings } from './settingsRepo.js';

export interface GuildTwitchDropsGame {
  id: number;
  guildId: string;
  gameName: string;
  channelId: string | null;
  isActive: boolean;
  createdAt: number;
}

export const DEFAULT_TWITCH_DROPS_GAME = 'Once Human';

function mapRow(row: any): GuildTwitchDropsGame {
  return {
    id: row.id,
    guildId: row.guildId,
    gameName: row.gameName,
    channelId: row.channelId ?? null,
    isActive: Boolean(row.isActive),
    createdAt: row.createdAt,
  };
}

export function getGuildTwitchDropsGames(guildId: string): GuildTwitchDropsGame[] {
  try {
    const db = getDb();
    const rows = db.prepare(`
      SELECT id, guild_id as guildId, game_name as gameName,
             channel_id as channelId, is_active as isActive, created_at as createdAt
      FROM guild_twitch_drops_games
      WHERE guild_id = ?
      ORDER BY id ASC
    `).all(guildId) as any[];

    return rows.map(mapRow);
  } catch (error) {
    console.error(`[TWITCH DROPS GAMES REPO] Failed to get games for guild ${guildId}:`, error);
    return [];
  }
}

export function getGuildTwitchDropsGameById(id: number): GuildTwitchDropsGame | null {
  const db = getDb();
  const row = db.prepare(`
    SELECT id, guild_id as guildId, game_name as gameName,
           channel_id as channelId, is_active as isActive, created_at as createdAt
    FROM guild_twitch_drops_games
    WHERE id = ?
  `).get(id) as any;

  return row ? mapRow(row) : null;
}

export function getActiveGuildTwitchDropsGames(guildId: string): GuildTwitchDropsGame[] {
  return getGuildTwitchDropsGames(guildId).filter(g => g.isActive);
}

/**
 * Materializes the legacy default 'Once Human' entry into guild_twitch_drops_games
 * for guilds that already had Twitch Drops enabled before customizing games,
 * so viewing or adding another game never silently drops Once Human monitoring.
 */
export function ensureDefaultTwitchDropsGameMaterialized(guildId: string): void {
  const settings = getGuildSettings(guildId);
  if (settings.twitchDropsCustomized) return;
  if (!settings.enableTwitchDrops || !settings.twitchDropsChannelId) return;

  const existing = getGuildTwitchDropsGames(guildId);
  if (existing.length > 0) return;

  const db = getDb();
  db.prepare(`
    INSERT OR IGNORE INTO guild_twitch_drops_games (guild_id, game_name, channel_id, is_active, created_at)
    VALUES (?, ?, NULL, 1, ?)
  `).run(guildId, DEFAULT_TWITCH_DROPS_GAME, Date.now());
}

export function addGuildTwitchDropsGame(
  guildId: string,
  gameName: string,
  channelId: string | null = null
): GuildTwitchDropsGame {
  const trimmedName = gameName.trim();
  const db = getDb();
  const now = Date.now();

  if (trimmedName.toLowerCase() !== DEFAULT_TWITCH_DROPS_GAME.toLowerCase()) {
    ensureDefaultTwitchDropsGameMaterialized(guildId);
  }

  db.prepare(`
    INSERT INTO guild_twitch_drops_games (guild_id, game_name, channel_id, is_active, created_at)
    VALUES (?, ?, ?, 1, ?)
    ON CONFLICT(guild_id, game_name) DO UPDATE SET
      game_name = excluded.game_name,
      channel_id = excluded.channel_id,
      is_active = 1
  `).run(guildId, trimmedName, channelId || null, now);

  updateGuildSettings(guildId, { twitchDropsCustomized: true });

  const row = db.prepare(`
    SELECT id, guild_id as guildId, game_name as gameName,
           channel_id as channelId, is_active as isActive, created_at as createdAt
    FROM guild_twitch_drops_games
    WHERE guild_id = ? AND game_name = ? COLLATE NOCASE
  `).get(guildId, trimmedName) as any;

  return mapRow(row);
}

export function updateGuildTwitchDropsGame(
  id: number,
  updates: {
    gameName?: string;
    channelId?: string | null;
    isActive?: boolean;
  }
): GuildTwitchDropsGame | null {
  const existing = getGuildTwitchDropsGameById(id);
  if (!existing) return null;

  const nextName = updates.gameName !== undefined ? updates.gameName.trim() : existing.gameName;
  const nextChannelId = updates.channelId !== undefined ? (updates.channelId || null) : existing.channelId;
  const nextActive = updates.isActive !== undefined ? updates.isActive : existing.isActive;

  const db = getDb();
  db.prepare(`
    UPDATE guild_twitch_drops_games
    SET game_name = ?, channel_id = ?, is_active = ?
    WHERE id = ?
  `).run(nextName, nextChannelId, nextActive ? 1 : 0, id);

  updateGuildSettings(existing.guildId, { twitchDropsCustomized: true });
  return getGuildTwitchDropsGameById(id);
}

export function removeGuildTwitchDropsGame(id: number): boolean {
  const existing = getGuildTwitchDropsGameById(id);
  if (!existing) return false;

  const db = getDb();
  const result = db.prepare(`
    DELETE FROM guild_twitch_drops_games
    WHERE id = ?
  `).run(id);

  updateGuildSettings(existing.guildId, { twitchDropsCustomized: true });
  return result.changes > 0;
}

export interface EffectiveTwitchDropsGame {
  id: number | null;
  gameName: string;
  channelId: string;
}

/**
 * Returns effective Twitch Drops games for a guild.
 * - If custom games are configured, returns active ones whose effective channel (game override or default) is set.
 * - If the guild customized their list (e.g. deleted all games), returns [].
 * - Otherwise falls back to legacy Once Human using twitchDropsChannelId.
 */
export function getEffectiveGuildTwitchDropsGames(guildId: string): EffectiveTwitchDropsGame[] {
  const settings = getGuildSettings(guildId);
  const allCustom = getGuildTwitchDropsGames(guildId);

  if (allCustom.length > 0) {
    const resolved: EffectiveTwitchDropsGame[] = [];
    for (const game of allCustom) {
      if (!game.isActive) continue;
      const targetChannel = game.channelId || settings.twitchDropsChannelId;
      if (!targetChannel) continue;
      resolved.push({
        id: game.id,
        gameName: game.gameName,
        channelId: targetChannel,
      });
    }
    return resolved;
  }

  if (settings.twitchDropsCustomized) {
    return [];
  }

  if (settings.enableTwitchDrops && settings.twitchDropsChannelId) {
    return [{
      id: null,
      gameName: DEFAULT_TWITCH_DROPS_GAME,
      channelId: settings.twitchDropsChannelId,
    }];
  }

  return [];
}
