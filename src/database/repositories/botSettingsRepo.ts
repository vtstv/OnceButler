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

// ==================== GLOBAL ECONOMY & RPG LIMITS ====================

export interface GlobalEconomyRpgConfig {
  maxDailyReward: number;
  maxWorkReward: number;
  minWorkCooldownMinutes: number;
  maxBankInterest: number;
  maxTransferFee: number;
  maxDuelBet: number;
  minHuntCooldownMinutes: number;
  minDropIntervalMinutes: number;
  maxDropCoins: number;
  allowPveGlobal: boolean;
  allowDropsGlobal: boolean;
  allowDuelsCoinsGlobal: boolean;
}

export const DEFAULT_GLOBAL_ECONOMY_RPG_CONFIG: GlobalEconomyRpgConfig = {
  maxDailyReward: 10000,
  maxWorkReward: 5000,
  minWorkCooldownMinutes: 1,
  maxBankInterest: 0.25,
  maxTransferFee: 0.5,
  maxDuelBet: 100000,
  minHuntCooldownMinutes: 5,
  minDropIntervalMinutes: 30,
  maxDropCoins: 5000,
  allowPveGlobal: true,
  allowDropsGlobal: true,
  allowDuelsCoinsGlobal: true,
};

function clampNumber(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function getGlobalEconomyRpgConfig(): GlobalEconomyRpgConfig {
  const raw = getGlobalSetting('economy_rpg_config', '');
  if (!raw) return { ...DEFAULT_GLOBAL_ECONOMY_RPG_CONFIG };
  try {
    const parsed = JSON.parse(raw) as Partial<GlobalEconomyRpgConfig>;
    return {
      maxDailyReward: Math.round(clampNumber(parsed.maxDailyReward, DEFAULT_GLOBAL_ECONOMY_RPG_CONFIG.maxDailyReward, 10, 1_000_000)),
      maxWorkReward: Math.round(clampNumber(parsed.maxWorkReward, DEFAULT_GLOBAL_ECONOMY_RPG_CONFIG.maxWorkReward, 10, 1_000_000)),
      minWorkCooldownMinutes: Math.round(clampNumber(parsed.minWorkCooldownMinutes, DEFAULT_GLOBAL_ECONOMY_RPG_CONFIG.minWorkCooldownMinutes, 1, 1440)),
      maxBankInterest: clampNumber(parsed.maxBankInterest, DEFAULT_GLOBAL_ECONOMY_RPG_CONFIG.maxBankInterest, 0, 1),
      maxTransferFee: clampNumber(parsed.maxTransferFee, DEFAULT_GLOBAL_ECONOMY_RPG_CONFIG.maxTransferFee, 0, 0.5),
      maxDuelBet: Math.round(clampNumber(parsed.maxDuelBet, DEFAULT_GLOBAL_ECONOMY_RPG_CONFIG.maxDuelBet, 10, 10_000_000)),
      minHuntCooldownMinutes: Math.round(clampNumber(parsed.minHuntCooldownMinutes, DEFAULT_GLOBAL_ECONOMY_RPG_CONFIG.minHuntCooldownMinutes, 1, 1440)),
      minDropIntervalMinutes: Math.round(clampNumber(parsed.minDropIntervalMinutes, DEFAULT_GLOBAL_ECONOMY_RPG_CONFIG.minDropIntervalMinutes, 10, 1440)),
      maxDropCoins: Math.round(clampNumber(parsed.maxDropCoins, DEFAULT_GLOBAL_ECONOMY_RPG_CONFIG.maxDropCoins, 10, 1_000_000)),
      allowPveGlobal: parsed.allowPveGlobal !== undefined ? Boolean(parsed.allowPveGlobal) : true,
      allowDropsGlobal: parsed.allowDropsGlobal !== undefined ? Boolean(parsed.allowDropsGlobal) : true,
      allowDuelsCoinsGlobal: parsed.allowDuelsCoinsGlobal !== undefined ? Boolean(parsed.allowDuelsCoinsGlobal) : true,
    };
  } catch {
    return { ...DEFAULT_GLOBAL_ECONOMY_RPG_CONFIG };
  }
}

export function setGlobalEconomyRpgConfig(updates: Partial<GlobalEconomyRpgConfig>): GlobalEconomyRpgConfig {
  const current = getGlobalEconomyRpgConfig();
  const next: GlobalEconomyRpgConfig = {
    maxDailyReward: Math.round(clampNumber(updates.maxDailyReward ?? current.maxDailyReward, current.maxDailyReward, 10, 1_000_000)),
    maxWorkReward: Math.round(clampNumber(updates.maxWorkReward ?? current.maxWorkReward, current.maxWorkReward, 10, 1_000_000)),
    minWorkCooldownMinutes: Math.round(clampNumber(updates.minWorkCooldownMinutes ?? current.minWorkCooldownMinutes, current.minWorkCooldownMinutes, 1, 1440)),
    maxBankInterest: clampNumber(updates.maxBankInterest ?? current.maxBankInterest, current.maxBankInterest, 0, 1),
    maxTransferFee: clampNumber(updates.maxTransferFee ?? current.maxTransferFee, current.maxTransferFee, 0, 0.5),
    maxDuelBet: Math.round(clampNumber(updates.maxDuelBet ?? current.maxDuelBet, current.maxDuelBet, 10, 10_000_000)),
    minHuntCooldownMinutes: Math.round(clampNumber(updates.minHuntCooldownMinutes ?? current.minHuntCooldownMinutes, current.minHuntCooldownMinutes, 1, 1440)),
    minDropIntervalMinutes: Math.round(clampNumber(updates.minDropIntervalMinutes ?? current.minDropIntervalMinutes, current.minDropIntervalMinutes, 10, 1440)),
    maxDropCoins: Math.round(clampNumber(updates.maxDropCoins ?? current.maxDropCoins, current.maxDropCoins, 10, 1_000_000)),
    allowPveGlobal: updates.allowPveGlobal !== undefined ? Boolean(updates.allowPveGlobal) : current.allowPveGlobal,
    allowDropsGlobal: updates.allowDropsGlobal !== undefined ? Boolean(updates.allowDropsGlobal) : current.allowDropsGlobal,
    allowDuelsCoinsGlobal: updates.allowDuelsCoinsGlobal !== undefined ? Boolean(updates.allowDuelsCoinsGlobal) : current.allowDuelsCoinsGlobal,
  };
  setGlobalSetting('economy_rpg_config', JSON.stringify(next));
  return next;
}

// ==================== GLOBAL AI DIGEST FALLBACK CONFIG ====================

export interface GlobalAiDigestConfig {
  provider: 'gemini' | 'tokenharbor' | 'cloudflare';
  apiKey: string;
  accountId: string;
  model: string;
  enabledForAllGuilds: boolean;
}

export function getGlobalAiDigestConfig(): GlobalAiDigestConfig {
  const rawProvider = getGlobalSetting('ai_digest_global_provider', 'gemini').trim().toLowerCase();
  const provider: GlobalAiDigestConfig['provider'] =
    rawProvider === 'tokenharbor' || rawProvider === 'cloudflare' ? rawProvider : 'gemini';
  return {
    provider,
    apiKey: getGlobalSetting('ai_digest_global_api_key', '').trim(),
    accountId: getGlobalSetting('ai_digest_global_account_id', '').trim(),
    model: getGlobalSetting('ai_digest_global_model', '').trim(),
    enabledForAllGuilds: getGlobalSetting('ai_digest_global_allow_all', '0') === '1',
  };
}

export function setGlobalAiDigestConfig(updates: {
  provider?: 'gemini' | 'tokenharbor' | 'cloudflare';
  apiKey?: string | null;
  accountId?: string | null;
  model?: string | null;
  enabledForAllGuilds?: boolean;
}): GlobalAiDigestConfig {
  if (updates.provider !== undefined) {
    setGlobalSetting('ai_digest_global_provider', updates.provider);
  }
  if (updates.apiKey !== undefined) {
    setGlobalSetting('ai_digest_global_api_key', (updates.apiKey ?? '').trim());
  }
  if (updates.accountId !== undefined) {
    setGlobalSetting('ai_digest_global_account_id', (updates.accountId ?? '').trim());
  }
  if (updates.model !== undefined) {
    setGlobalSetting('ai_digest_global_model', (updates.model ?? '').trim());
  }
  if (updates.enabledForAllGuilds !== undefined) {
    setGlobalSetting('ai_digest_global_allow_all', updates.enabledForAllGuilds ? '1' : '0');
  }
  return getGlobalAiDigestConfig();
}
