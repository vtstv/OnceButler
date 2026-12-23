// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Discord Card UI Guild & Per-User Preference Helpers
// Licensed under MIT License

import { getDb } from '../../database/db.js';
import { updateWallet } from '../../database/repositories/economyRepo.js';
import type { GuildSettings } from '../../database/repositories/settingsRepo.js';

export type DiscordUiMode = 'default' | 'cards' | 'text';

export function isCardUiEnabled(settings: Pick<GuildSettings, 'economyDiscordCardUi'>): boolean {
  return settings.economyDiscordCardUi !== false;
}

export function getUserDiscordUiMode(guildId: string, userId: string): DiscordUiMode {
  const row = getDb()
    .prepare(`SELECT discord_ui_mode FROM economy_wallets WHERE guild_id = ? AND user_id = ?`)
    .get(guildId, userId) as { discord_ui_mode?: string | null } | undefined;
  const val = row?.discord_ui_mode;
  if (val === 'cards' || val === 'text') return val;
  return 'default';
}

export function setUserDiscordUiMode(guildId: string, userId: string, mode: DiscordUiMode): void {
  const safeMode: DiscordUiMode = mode === 'cards' || mode === 'text' ? mode : 'default';
  // Persist wallet row if this player does not have one yet
  updateWallet(guildId, userId, {});
  getDb()
    .prepare(`UPDATE economy_wallets SET discord_ui_mode = ? WHERE guild_id = ? AND user_id = ?`)
    .run(safeMode, guildId, userId);
}

/** Resolves effective UI mode for personal ephemeral screens (user override > guild default). */
export function isCardUiEnabledForUser(
  guildId: string,
  userId: string,
  settings: Pick<GuildSettings, 'economyDiscordCardUi'>
): boolean {
  const pref = getUserDiscordUiMode(guildId, userId);
  if (pref === 'cards') return true;
  if (pref === 'text') return false;
  return isCardUiEnabled(settings);
}

export function hasAnyCardUiGuild(): boolean {
  return true;
}
