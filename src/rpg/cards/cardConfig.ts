// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Discord Card UI Feature Flag
// Licensed under MIT License

import { env } from '../../config/env.js';

export function isCardUiEnabled(guildId: string): boolean {
  if (env.rpgCardUiAll) return true;
  if (env.rpgCardUiGuildIds.size === 0) return false;
  return env.rpgCardUiGuildIds.has(guildId);
}

export function hasAnyCardUiGuild(): boolean {
  return env.rpgCardUiAll || env.rpgCardUiGuildIds.size > 0;
}
