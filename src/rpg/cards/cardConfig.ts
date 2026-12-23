// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Discord Card UI Setting Helper
// Licensed under MIT License

import type { GuildSettings } from '../../database/repositories/settingsRepo.js';

export function isCardUiEnabled(settings: Pick<GuildSettings, 'economyDiscordCardUi'>): boolean {
  return settings.economyDiscordCardUi !== false;
}

export function hasAnyCardUiGuild(): boolean {
  return true;
}
