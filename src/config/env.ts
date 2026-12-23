// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Environment Configuration
// Licensed under MIT License

import { config } from 'dotenv';
config();

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) throw new Error(`Missing environment variable: ${key}`);
  return value;
}

function parseAdminIds(): string[] {
  const combined = [process.env.ADMIN || '', process.env.BOT_ADMIN_IDS || '']
    .join(',')
    .split(',')
    .map(id => id.trim())
    .filter(id => /^\d{17,20}$/.test(id));
  return Array.from(new Set(combined));
}

export const env = {
  discordToken: requireEnv('DISCORD_TOKEN'),
  clientId: requireEnv('DISCORD_CLIENT_ID'),
  adminId: process.env.ADMIN || '',
  botAdminIds: parseAdminIds(),
  dataPath: process.env.DATA_PATH || './data',
  tickIntervalMs: 60_000,
  roleUpdateCooldownMs: 30_000,
  chaosIntervalMs: 6 * 60 * 60 * 1000,
  chaosDurationMs: 60 * 60 * 1000,
  chaosChance: 0.05,
  // Gemini image model (configurable)
  geminiImageModel: process.env.GEMINI_IMAGE_MODEL || 'gemini-3.1-flash-image',
  // Remote HTTP Control API
  apiEnabled: process.env.API_ENABLED === 'true',
  apiPort: Number.parseInt(process.env.API_PORT || '8787', 10) || 8787,
  apiBindHost: process.env.API_BIND_HOST || '127.0.0.1',
  apiHmacSecret: process.env.API_HMAC_SECRET || '',
  apiAllowedOrigins: (process.env.API_ALLOWED_ORIGINS || '')
    .split(',')
    .map(o => o.trim())
    .filter(Boolean),
  disableSchedulers: process.env.DISABLE_SCHEDULERS === 'true',
  // Experimental Discord PNG Card UI (default OFF; comma-separated guild IDs or '*')
  rpgCardUiAll: process.env.RPG_CARD_UI_GUILD_IDS?.trim() === '*',
  rpgCardUiGuildIds: new Set(
    (process.env.RPG_CARD_UI_GUILD_IDS || '')
      .split(',')
      .map(id => id.trim())
      .filter(id => /^\d{17,20}$/.test(id))
  ),
};
