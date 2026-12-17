/**
 * API client for TwithDropsNotifier API
 * Handles HTTP communication with the external drops API service
 */

import type {
  TwitchDropsAPIResponse,
  TwitchDropsConfig,
  TwitchDropsFetchResult,
  TwitchDropsSingleGameResponse,
} from './types.js';

function normalizeBaseUrl(apiUrl: string): string {
  return apiUrl.trim().replace(/\/+$/, '');
}

/**
 * Fetches all monitored drops from the TwithDropsNotifier API
 *
 * @param config - API configuration including URL, API key, and check interval
 * @returns Promise resolving to API response or null on failure
 */
export async function fetchAllDrops(config: TwitchDropsConfig): Promise<TwitchDropsAPIResponse | null> {
  try {
    const apiUrl = `${normalizeBaseUrl(config.apiUrl)}/api/drops/all`;

    const response = await fetch(apiUrl, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      console.error(`[TwitchDropsAPI] API request failed: ${response.status} ${response.statusText}`, {
        apiUrl,
        status: response.status,
      });
      return null;
    }

    return await response.json() as TwitchDropsAPIResponse;
  } catch (error) {
    if (error instanceof Error) {
      console.error(`[TwitchDropsAPI] Error fetching drops:`, {
        apiUrl: config.apiUrl,
        error: error.message,
        name: error.name,
      });
    } else {
      console.error(`[TwitchDropsAPI] Unknown error fetching drops:`, {
        apiUrl: config.apiUrl,
        error,
      });
    }
    return null;
  }
}

/**
 * Fetches active drops for a specific game via POST /api/drops with detailed status/error info.
 */
export async function fetchDropsForGameDetailed(
  config: TwitchDropsConfig,
  gameName: string
): Promise<TwitchDropsFetchResult> {
  const apiUrl = `${normalizeBaseUrl(config.apiUrl)}/api/drops`;
  try {
    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ gameName }),
      signal: AbortSignal.timeout(10000),
    });

    const rawBody = await response.text();
    let parsed: any = null;
    try {
      parsed = rawBody ? JSON.parse(rawBody) : null;
    } catch {
      parsed = null;
    }

    if (!response.ok) {
      const msg = parsed?.message || parsed?.error || `${response.status} ${response.statusText}`;
      console.error(`[TwitchDropsAPI] Game request failed for "${gameName}": ${msg}`, {
        apiUrl,
        status: response.status,
      });
      return { ok: false, status: response.status, message: msg };
    }

    if (!parsed || typeof parsed !== 'object' || !parsed.success) {
      return {
        ok: false,
        status: response.status,
        message: parsed?.message || parsed?.error || 'Invalid response from Twitch Drops API',
      };
    }

    const data: TwitchDropsSingleGameResponse = {
      success: Boolean(parsed.success),
      hasDrops: Boolean(parsed.hasDrops),
      gameName: typeof parsed.gameName === 'string' ? parsed.gameName : gameName,
      campaigns: Array.isArray(parsed.campaigns) ? parsed.campaigns : [],
      timestamp: typeof parsed.timestamp === 'string' ? parsed.timestamp : new Date().toISOString(),
    };

    return { ok: true, data };
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Unknown network error';
    console.error(`[TwitchDropsAPI] Error fetching drops for "${gameName}":`, {
      apiUrl: config.apiUrl,
      error: msg,
    });
    return { ok: false, message: msg };
  }
}

/**
 * Fetches active drops for a specific game, returning null on failure.
 */
export async function fetchDropsForGame(
  config: TwitchDropsConfig,
  gameName: string
): Promise<TwitchDropsSingleGameResponse | null> {
  const result = await fetchDropsForGameDetailed(config, gameName);
  return result.ok ? result.data : null;
}
