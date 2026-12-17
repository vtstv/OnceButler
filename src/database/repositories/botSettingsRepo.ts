// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Global Bot Settings Repository
// Licensed under MIT License

import { getDb } from '../db.js';

export const DEFAULT_STEAM_NEWS_MODEL = 'gemini-2.5-flash';

export function getGlobalSetting(key: string, defaultValue = ''): string {
  try {
    const db = getDb();
    const row = db.prepare('SELECT value FROM bot_global_settings WHERE key = ?').get(key) as { value: string } | undefined;
    return row ? row.value : defaultValue;
  } catch (error) {
    console.error(`[BOT SETTINGS] Failed to get setting ${key}:`, error);
    return defaultValue;
  }
}

export function setGlobalSetting(key: string, value: string): void {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO bot_global_settings (key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(key, value, Date.now());
  } catch (error) {
    console.error(`[BOT SETTINGS] Failed to set setting ${key}:`, error);
  }
}

export function getSelectedSteamNewsModel(): string {
  return getGlobalSetting('steam_news_gemini_model', DEFAULT_STEAM_NEWS_MODEL);
}

export function setSelectedSteamNewsModel(model: string): void {
  setGlobalSetting('steam_news_gemini_model', model);
}

export interface GlobalTwitchConfig {
  clientId: string;
  clientSecret: string;
  source: 'db' | 'env' | 'none';
  hasEnvFallback: boolean;
}

export function getGlobalTwitchConfig(): GlobalTwitchConfig {
  const dbClientId = getGlobalSetting('twitch_client_id', '').trim();
  const dbClientSecret = getGlobalSetting('twitch_client_secret', '').trim();
  const envClientId = (process.env.TWITCH_CLIENT_ID ?? '').trim();
  const envClientSecret = (process.env.TWITCH_CLIENT_SECRET ?? '').trim();

  const clientId = dbClientId || envClientId;
  const clientSecret = dbClientSecret || envClientSecret;
  const source: GlobalTwitchConfig['source'] =
    dbClientId || dbClientSecret
      ? 'db'
      : envClientId || envClientSecret
        ? 'env'
        : 'none';

  return {
    clientId,
    clientSecret,
    source,
    hasEnvFallback: Boolean(envClientId && envClientSecret),
  };
}

export function setGlobalTwitchConfig(updates: { clientId?: string | null; clientSecret?: string | null }): void {
  if (updates.clientId !== undefined) {
    setGlobalSetting('twitch_client_id', (updates.clientId ?? '').trim());
  }
  if (updates.clientSecret !== undefined) {
    setGlobalSetting('twitch_client_secret', (updates.clientSecret ?? '').trim());
  }
}

export const DEFAULT_TWITCH_DROPS_API_URL = 'http://twitch-drops-notifier:7080';
export const DEFAULT_TWITCH_DROPS_CHECK_INTERVAL = 60;

export interface GlobalTwitchDropsConfig {
  apiUrl: string;
  apiKey: string;
  checkIntervalMinutes: number;
}

export function getGlobalTwitchDropsConfig(): GlobalTwitchDropsConfig {
  const apiUrl = getGlobalSetting('twitch_drops_api_url', DEFAULT_TWITCH_DROPS_API_URL).trim() || DEFAULT_TWITCH_DROPS_API_URL;
  const apiKey = getGlobalSetting('twitch_drops_api_key', '').trim();
  const rawInterval = Number.parseInt(getGlobalSetting('twitch_drops_check_interval', String(DEFAULT_TWITCH_DROPS_CHECK_INTERVAL)), 10);
  const checkIntervalMinutes = Number.isFinite(rawInterval)
    ? Math.min(1440, Math.max(5, rawInterval))
    : DEFAULT_TWITCH_DROPS_CHECK_INTERVAL;

  return {
    apiUrl,
    apiKey,
    checkIntervalMinutes,
  };
}

export function setGlobalTwitchDropsConfig(updates: {
  apiUrl?: string | null;
  apiKey?: string | null;
  checkIntervalMinutes?: number;
}): void {
  if (updates.apiUrl !== undefined) {
    const clean = (updates.apiUrl ?? '').trim() || DEFAULT_TWITCH_DROPS_API_URL;
    setGlobalSetting('twitch_drops_api_url', clean);
  }
  if (updates.apiKey !== undefined) {
    setGlobalSetting('twitch_drops_api_key', (updates.apiKey ?? '').trim());
  }
  if (updates.checkIntervalMinutes !== undefined) {
    const clamped = Math.min(1440, Math.max(5, Math.round(updates.checkIntervalMinutes)));
    setGlobalSetting('twitch_drops_check_interval', String(clamped));
  }
}
