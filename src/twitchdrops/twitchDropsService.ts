// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Twitch Drops Service
// Licensed under MIT License

import { Client, EmbedBuilder, TextChannel } from 'discord.js';
import type {
  TwitchDropsAPIResponse,
  TwitchDropsCampaign,
  TwitchDropsConfig,
  TwitchDropsFetchResult,
} from './types.js';
import { fetchAllDrops, fetchDropsForGameDetailed } from './twitchDropsApi.js';
import {
  getActivePostedMessages,
  initTwitchDropsTable,
  isCampaignPosted,
  markCampaignMessageDeleted,
  markCampaignPosted,
} from './twitchDropsRepo.js';
import { getGuildSettings } from '../database/repositories/settingsRepo.js';
import { isModuleAllowedForGuild } from '../database/repositories/moduleAccessRepo.js';
import { getGlobalTwitchDropsConfig } from '../database/repositories/botSettingsRepo.js';
import {
  DEFAULT_TWITCH_DROPS_GAME,
  getEffectiveGuildTwitchDropsGames,
  getGuildTwitchDropsGames,
  type EffectiveTwitchDropsGame,
} from '../database/repositories/guildTwitchDropsGamesRepo.js';

let initialized = false;
let tickInFlight = false;
let lastGlobalCheckAt = 0;

/**
 * Reset internal scheduler timer state (intended for tests).
 */
export function resetTwitchDropsSchedulerState(): void {
  lastGlobalCheckAt = 0;
  tickInFlight = false;
}

/**
 * Initialize the Twitch Drops module
 */
export function initTwitchDrops(): void {
  if (initialized) return;
  initTwitchDropsTable();
  initialized = true;
  console.log('[TWITCH DROPS] Initialized');
}

/**
 * Single global scheduler tick respecting the global checkIntervalMinutes.
 * Deduplicates API requests across all enabled guilds within the same tick.
 */
export async function processTwitchDropsTick(client: Client): Promise<void> {
  initTwitchDrops();
  if (tickInFlight) return;
  tickInFlight = true;
  const now = Date.now();

  try {
    const globalCfg = getGlobalTwitchDropsConfig();
    if (!globalCfg.apiUrl || !globalCfg.apiKey) {
      return;
    }

    const intervalMs = Math.max(5, globalCfg.checkIntervalMinutes || 60) * 60_000;
    if (now - lastGlobalCheckAt < intervalMs) {
      return;
    }

    lastGlobalCheckAt = now;
    const fetchCache: TickFetchCache = {
      perGame: new Map(),
      allDrops: undefined,
    };

    for (const guild of client.guilds.cache.values()) {
      const settings = getGuildSettings(guild.id);
      if (!settings.enableTwitchDrops) {
        continue;
      }

      const games = getEffectiveGuildTwitchDropsGames(guild.id);
      if (games.length === 0) {
        continue;
      }

      try {
        await processDropsForGuild(client, {
          guildId: guild.id,
          defaultChannelId: settings.twitchDropsChannelId,
          customized: settings.twitchDropsCustomized || getGuildTwitchDropsGames(guild.id).length > 0,
          games,
          config: globalCfg,
        }, fetchCache);
      } catch (error) {
        console.error(`[TWITCH DROPS] Error processing guild ${guild.id}:`, error);
      }
    }
  } finally {
    tickInFlight = false;
  }
}

/**
 * Main processing function for Twitch Drops
 * Checks all guilds with the module enabled immediately using the global notifier and posts new campaigns.
 */
export async function processTwitchDrops(client: Client): Promise<void> {
  initTwitchDrops();

  const globalCfg = getGlobalTwitchDropsConfig();
  if (!globalCfg.apiUrl || !globalCfg.apiKey) {
    console.log('[TWITCH DROPS] Global notifier URL or API key not configured');
    return;
  }

  const guildsWithDrops = getGuildsWithTwitchDrops(client, globalCfg);
  if (guildsWithDrops.length === 0) {
    console.log('[TWITCH DROPS] No configured guilds found');
    return;
  }

  const fetchCache: TickFetchCache = {
    perGame: new Map(),
    allDrops: undefined,
  };

  for (const guild of guildsWithDrops) {
    if (!isModuleAllowedForGuild(guild.guildId, 'twitchDrops')) continue;
    try {
      await processDropsForGuild(client, guild, fetchCache);
    } catch (error) {
      console.error(`[TWITCH DROPS] Error processing guild ${guild.guildId}:`, error);
    }
  }
}

interface GuildDropsConfig {
  guildId: string;
  defaultChannelId: string | null;
  customized: boolean;
  games: EffectiveTwitchDropsGame[];
  config: TwitchDropsConfig;
}

interface TickFetchCache {
  perGame: Map<string, TwitchDropsFetchResult>;
  allDrops: TwitchDropsAPIResponse | null | undefined;
}

function getGuildsWithTwitchDrops(client: Client, globalCfg: TwitchDropsConfig): GuildDropsConfig[] {
  const result: GuildDropsConfig[] = [];

  for (const guild of client.guilds.cache.values()) {
    const settings = getGuildSettings(guild.id);
    if (!settings.enableTwitchDrops) {
      continue;
    }

    const games = getEffectiveGuildTwitchDropsGames(guild.id);
    if (games.length === 0) {
      continue;
    }

    result.push({
      guildId: guild.id,
      defaultChannelId: settings.twitchDropsChannelId,
      customized: settings.twitchDropsCustomized || getGuildTwitchDropsGames(guild.id).length > 0,
      games,
      config: globalCfg,
    });
  }

  return result;
}

/**
 * Filters campaigns returned by Twitch Drops API for a target game name.
 * Prefers exact case-insensitive displayName matches when present, otherwise keeps partial matches.
 */
export function filterCampaignsForGame(
  campaigns: TwitchDropsCampaign[],
  configuredGameName: string
): TwitchDropsCampaign[] {
  const target = configuredGameName.trim().toLowerCase();
  if (!target) return campaigns;

  const exact = campaigns.filter(
    c => c.game?.displayName?.trim().toLowerCase() === target
  );
  if (exact.length > 0) {
    return exact;
  }

  return campaigns.filter(
    c => !c.game?.displayName || c.game.displayName.toLowerCase().includes(target)
  );
}

async function resolveTextChannel(
  client: Client,
  cache: Map<string, TextChannel | null>,
  channelId: string,
  guildId: string
): Promise<TextChannel | null> {
  if (cache.has(channelId)) {
    return cache.get(channelId) ?? null;
  }
  const channel = await client.channels.fetch(channelId).catch(() => null) as TextChannel | null;
  if (!channel || !channel.isTextBased()) {
    console.error(`[TWITCH DROPS] Channel ${channelId} not found for guild ${guildId}`);
    cache.set(channelId, null);
    return null;
  }
  cache.set(channelId, channel);
  return channel;
}

function parseCampaignEndMs(endAt: string | undefined | null): number | null {
  if (!endAt) return null;
  const ms = Date.parse(endAt);
  return Number.isFinite(ms) ? ms : null;
}

async function deleteMessageIdsFromChannel(
  channel: TextChannel,
  rawMessageId: string | null | undefined
): Promise<void> {
  if (!rawMessageId) return;
  const ids = rawMessageId.split(',').map(s => s.trim()).filter(Boolean);
  for (const id of ids) {
    try {
      const msg = await channel.messages.fetch(id);
      await msg.delete();
    } catch {
      // Message may already be deleted manually or missing permissions; still clear DB state
    }
  }
}

/**
 * Deletes tracked Discord messages for campaigns that are no longer active in a successful API response
 * or whose endAt timestamp has already passed. Never called when the API returned an error.
 */
async function cleanupExpiredCampaignMessages(
  client: Client,
  channelCache: Map<string, TextChannel | null>,
  guildId: string,
  channelId: string,
  queryGameName: string | undefined,
  activeCampaigns: TwitchDropsCampaign[]
): Promise<number> {
  const settings = getGuildSettings(guildId);
  if (!settings.twitchDropsDeleteExpired) return 0;

  const tracked = getActivePostedMessages(guildId, channelId, queryGameName);
  if (tracked.length === 0) return 0;

  const now = Date.now();
  const activeIds = new Set(
    activeCampaigns
      .filter(c => {
        const endMs = parseCampaignEndMs(c.endAt);
        return endMs === null || endMs > now;
      })
      .map(c => c.id)
  );

  const expired = tracked.filter(rec => {
    if (!activeIds.has(rec.campaignId)) return true;
    return typeof rec.endAt === 'number' && rec.endAt <= now;
  });
  if (expired.length === 0) return 0;

  const channel = await resolveTextChannel(client, channelCache, channelId, guildId);
  let deletedCount = 0;

  for (const rec of expired) {
    if (channel) {
      await deleteMessageIdsFromChannel(channel, rec.messageId);
    }
    markCampaignMessageDeleted(rec.campaignId, guildId, channelId);
    deletedCount++;
  }

  console.log(`[TWITCH DROPS] Cleaned up ${deletedCount} expired message(s) for guild ${guildId}${queryGameName ? ` (${queryGameName})` : ''}`);
  return deletedCount;
}

async function postCampaignGroups(
  client: Client,
  channelCache: Map<string, TextChannel | null>,
  guildId: string,
  channelId: string,
  fallbackGameName: string,
  campaigns: TwitchDropsCampaign[]
): Promise<void> {
  const newCampaigns = filterNewCampaigns(campaigns, guildId, channelId);
  if (newCampaigns.length === 0) return;

  const channel = await resolveTextChannel(client, channelCache, channelId, guildId);
  if (!channel) return;

  // Variant A: post one Discord message per campaign so expired campaigns can be deleted individually
  for (const campaign of newCampaigns) {
    const displayName = campaign.game?.displayName?.trim() || fallbackGameName;
    const embeds = buildGameEmbeds(displayName, [campaign]);
    const sentIds: string[] = [];

    for (let i = 0; i < embeds.length; i += 10) {
      const sent = await channel.send({ embeds: embeds.slice(i, i + 10) });
      if (sent?.id) {
        sentIds.push(sent.id);
      }
    }

    markCampaignPosted(campaign.id, guildId, channelId, campaign.name, displayName, {
      queryGameName: fallbackGameName,
      messageId: sentIds.length > 0 ? sentIds.join(',') : null,
      endAt: parseCampaignEndMs(campaign.endAt),
    });

    console.log(`[TWITCH DROPS] Posted campaign "${campaign.name}" for ${displayName} to guild ${guildId}`);
    await delay(500);
  }
}

/**
 * Process drops for a single guild using the shared global notifier cache for this tick.
 */
async function processDropsForGuild(
  client: Client,
  guildConfig: GuildDropsConfig,
  fetchCache: TickFetchCache
): Promise<void> {
  const { guildId, defaultChannelId, customized, games, config } = guildConfig;
  const channelCache = new Map<string, TextChannel | null>();

  const getCachedAllDrops = async (): Promise<TwitchDropsAPIResponse | null> => {
    if (fetchCache.allDrops === undefined) {
      fetchCache.allDrops = await fetchAllDrops(config);
    }
    return fetchCache.allDrops;
  };

  // Legacy uncustomized path: keep GET /api/drops/all wire behavior intact
  if (!customized && defaultChannelId) {
    const apiResponse = await getCachedAllDrops();
    if (!apiResponse || !apiResponse.success) {
      console.log(`[TWITCH DROPS] No valid response for guild ${guildId}`);
      return;
    }

    const allReturnedCampaigns = apiResponse.games.flatMap(g => g.campaigns);
    await cleanupExpiredCampaignMessages(client, channelCache, guildId, defaultChannelId, undefined, allReturnedCampaigns);

    for (const game of apiResponse.games) {
      try {
        await postCampaignGroups(client, channelCache, guildId, defaultChannelId, game.gameName, game.campaigns);
      } catch (error) {
        console.error(`[TWITCH DROPS] Error processing game ${game.gameName} for guild ${guildId}:`, error);
      }
    }
    return;
  }

  // Multi-game path: query POST /api/drops per configured active game (deduplicated per tick)
  for (const game of games) {
    try {
      const cacheKey = game.gameName.trim().toLowerCase();
      let res = fetchCache.perGame.get(cacheKey);
      if (!res) {
        res = await fetchDropsForGameDetailed(config, game.gameName);
        fetchCache.perGame.set(cacheKey, res);
      }

      let campaigns: TwitchDropsCampaign[] = [];
      let authoritative = false;

      if (res.ok) {
        campaigns = filterCampaignsForGame(res.data.campaigns, game.gameName);
        authoritative = true;
      } else if (res.status === 404) {
        // Fallback for servers that only expose GET /api/drops/all
        const allDrops = await getCachedAllDrops();
        if (allDrops?.success) {
          const allCampaigns = allDrops.games.flatMap(g => g.campaigns);
          campaigns = filterCampaignsForGame(allCampaigns, game.gameName);
          authoritative = true;
        }
      } else {
        console.log(`[TWITCH DROPS] Failed fetching "${game.gameName}" for guild ${guildId}: ${res.message}`);
        if (res.status === 401 || res.status === undefined) {
          break;
        }
        continue;
      }

      // Only clean up expired messages when the API returned an authoritative successful response
      if (authoritative) {
        await cleanupExpiredCampaignMessages(client, channelCache, guildId, game.channelId, game.gameName, campaigns);
      }

      if (campaigns.length === 0) {
        continue;
      }

      await postCampaignGroups(client, channelCache, guildId, game.channelId, game.gameName, campaigns);
    } catch (error) {
      console.error(`[TWITCH DROPS] Error processing game ${game.gameName} for guild ${guildId}:`, error);
    }
  }
}

export interface TwitchDropsTestGameResult {
  gameName: string;
  resolvedGameName?: string;
  hasDrops: boolean;
  campaignsCount: number;
  campaigns: Array<{
    id: string;
    name: string;
    status: string;
    startAt: string;
    endAt: string;
    dropsCount: number;
  }>;
  previewSent?: boolean;
  previewChannelId?: string | null;
  previewError?: string;
  error?: string;
}

/**
 * Tests global Twitch Drops notifier connection from Bot Admin Console.
 */
export async function testGlobalTwitchDropsNotifier(
  gameName = DEFAULT_TWITCH_DROPS_GAME
): Promise<{ ok: boolean; latencyMs: number; message: string; campaignsCount?: number }> {
  const globalCfg = getGlobalTwitchDropsConfig();
  if (!globalCfg.apiUrl || !globalCfg.apiKey) {
    return {
      ok: false,
      latencyMs: 0,
      message: 'Global Twitch Drops Notifier URL or API key is not configured.',
    };
  }

  const start = Date.now();
  const res = await fetchDropsForGameDetailed(globalCfg, gameName);
  if (res.ok) {
    return {
      ok: true,
      latencyMs: Date.now() - start,
      campaignsCount: res.data.campaigns.length,
      message: `Connected to ${globalCfg.apiUrl} (${res.data.campaigns.length} active campaign(s) for ${res.data.gameName}).`,
    };
  }

  if (res.status === 404) {
    const fallback = await fetchAllDrops(globalCfg);
    if (fallback?.success) {
      const count = fallback.games.reduce((sum, g) => sum + g.campaigns.length, 0);
      return {
        ok: true,
        latencyMs: Date.now() - start,
        campaignsCount: count,
        message: `Connected to ${globalCfg.apiUrl} (${count} active campaign(s) across ${fallback.games.length} game(s)).`,
      };
    }
  }

  return {
    ok: false,
    latencyMs: Date.now() - start,
    message: res.message || 'Failed to reach Twitch Drops Notifier API.',
  };
}

/**
 * Tests Twitch Drops API connection (and optionally a specific game or preview embed) for a guild.
 */
export async function testTwitchDropsForGuild(
  client: Client,
  guildId: string,
  options: { gameName?: string; sendPreview?: boolean } = {}
): Promise<{ ok: boolean; message: string; results: TwitchDropsTestGameResult[] }> {
  const settings = getGuildSettings(guildId);
  const config = getGlobalTwitchDropsConfig();
  if (!config.apiUrl || !config.apiKey) {
    return {
      ok: false,
      message: 'Global Twitch Drops API URL or API key is not configured in Bot Admin Console.',
      results: [],
    };
  }

  const allConfiguredGames = getGuildTwitchDropsGames(guildId);
  const configuredGames = getEffectiveGuildTwitchDropsGames(guildId);
  const requestedName = options.gameName?.trim();
  const matchedConfigured = requestedName
    ? allConfiguredGames.find(g => g.gameName.trim().toLowerCase() === requestedName.toLowerCase())
    : undefined;
  const targetGames: Array<{ gameName: string; channelId: string | null }> = requestedName
    ? [{ gameName: requestedName, channelId: matchedConfigured?.channelId || settings.twitchDropsChannelId }]
    : configuredGames.length > 0
      ? configuredGames
      : [{ gameName: DEFAULT_TWITCH_DROPS_GAME, channelId: settings.twitchDropsChannelId }];

  const results: TwitchDropsTestGameResult[] = [];
  let anySuccess = false;
  let totalCampaigns = 0;
  let allDropsFallback: TwitchDropsAPIResponse | null | undefined;

  for (const target of targetGames) {
    const res = await fetchDropsForGameDetailed(config, target.gameName);
    let rawCampaigns: TwitchDropsCampaign[] | null = null;
    let fallbackGameName = target.gameName;

    if (res.ok) {
      rawCampaigns = res.data.campaigns;
      fallbackGameName = res.data.gameName || target.gameName;
    } else if (res.status === 404) {
      if (allDropsFallback === undefined) {
        allDropsFallback = await fetchAllDrops(config);
      }
      if (allDropsFallback?.success) {
        rawCampaigns = allDropsFallback.games.flatMap(g => g.campaigns);
      }
    }

    if (rawCampaigns === null) {
      results.push({
        gameName: target.gameName,
        hasDrops: false,
        campaignsCount: 0,
        campaigns: [],
        error: res.ok ? 'Unknown error' : res.message,
      });
      continue;
    }

    anySuccess = true;
    const filtered = filterCampaignsForGame(rawCampaigns, target.gameName);
    totalCampaigns += filtered.length;

    const resolvedName = filtered[0]?.game?.displayName || fallbackGameName;
    const gameResult: TwitchDropsTestGameResult = {
      gameName: target.gameName,
      resolvedGameName: resolvedName,
      hasDrops: filtered.length > 0,
      campaignsCount: filtered.length,
      campaigns: filtered.map(c => ({
        id: c.id,
        name: c.name,
        status: c.status,
        startAt: c.startAt,
        endAt: c.endAt,
        dropsCount: c.timeBasedDrops?.length ?? 0,
      })),
    };

    if (options.sendPreview) {
      if (filtered.length === 0) {
        gameResult.previewSent = false;
        gameResult.previewChannelId = target.channelId;
      } else if (!target.channelId) {
        gameResult.previewSent = false;
        gameResult.previewChannelId = null;
        gameResult.previewError = 'No target channel configured for this game or server.';
      } else {
        const ch = await client.channels.fetch(target.channelId).catch(() => null) as TextChannel | null;
        if (!ch || !ch.isTextBased()) {
          gameResult.previewSent = false;
          gameResult.previewChannelId = target.channelId;
          gameResult.previewError = `Channel ${target.channelId} not found or is not a text channel.`;
        } else {
          try {
            const embeds = buildGameEmbeds(resolvedName, filtered, '🧪 Twitch Drops Preview Test');
            for (let i = 0; i < embeds.length; i += 10) {
              await ch.send({ embeds: embeds.slice(i, i + 10) });
            }
            gameResult.previewSent = true;
            gameResult.previewChannelId = target.channelId;
          } catch (err) {
            gameResult.previewSent = false;
            gameResult.previewChannelId = target.channelId;
            gameResult.previewError = err instanceof Error ? err.message : 'Failed to send preview embed.';
          }
        }
      }
    }

    results.push(gameResult);
  }

  if (!anySuccess) {
    const firstErr = results[0]?.error || 'Failed to reach Twitch Drops API';
    return {
      ok: false,
      message: firstErr,
      results,
    };
  }

  return {
    ok: true,
    message: `Checked ${targetGames.length} game(s): ${totalCampaigns} active campaign(s) found.`,
    results,
  };
}

/**
 * Filter out campaigns that have already been posted
 */
function filterNewCampaigns(
  campaigns: TwitchDropsCampaign[],
  guildId: string,
  channelId: string
): TwitchDropsCampaign[] {
  return campaigns.filter(campaign => !isCampaignPosted(campaign.id, guildId, channelId));
}

const MAX_EMBED_FIELDS = 25;
const MAX_EMBED_CHARS = 5500;

/**
 * Build one or more Discord embeds for a game's campaigns, staying safely within
 * Discord's 25-field and 6000-character limits per embed.
 */
export function buildGameEmbeds(
  gameName: string,
  campaigns: TwitchDropsCampaign[],
  footerText = 'Twitch Drops Notifier'
): EmbedBuilder[] {
  const safeGameName = (gameName || 'Twitch Drops').slice(0, 200);
  const totalCount = campaigns.length;

  const createShell = (partIndex: number): { embed: EmbedBuilder; baseLen: number } => {
    const title = partIndex === 0
      ? `🎮 New Twitch Drops: ${safeGameName}`
      : `🎮 New Twitch Drops: ${safeGameName} (cont.)`;
    const description = partIndex === 0
      ? `${totalCount} active campaign(s) available!`
      : `Continued (${totalCount} total active campaign(s))`;
    const embed = new EmbedBuilder()
      .setColor(0x9146FF) // Twitch purple
      .setTitle(title.slice(0, 256))
      .setDescription(description)
      .setTimestamp()
      .setFooter({ text: footerText.slice(0, 2048) });
    const baseLen = title.length + description.length + footerText.length + 32;
    return { embed, baseLen };
  };

  if (campaigns.length === 0) {
    return [createShell(0).embed];
  }

  const embeds: EmbedBuilder[] = [];
  let current = createShell(0);
  let currentChars = current.baseLen;
  let currentFields = 0;

  for (const campaign of campaigns) {
    const fieldName = (campaign.name || 'Campaign').slice(0, 256);
    const rawValue = buildCampaignFieldValue(campaign);
    const fieldValue = (rawValue.length > 1024 ? `${rawValue.slice(0, 1021)}...` : rawValue) || 'Details unavailable';
    const fieldLen = fieldName.length + fieldValue.length;

    if (
      currentFields > 0 &&
      (currentFields >= MAX_EMBED_FIELDS || currentChars + fieldLen > MAX_EMBED_CHARS)
    ) {
      embeds.push(current.embed);
      current = createShell(embeds.length);
      currentChars = current.baseLen;
      currentFields = 0;
    }

    current.embed.addFields({
      name: fieldName,
      value: fieldValue,
      inline: false,
    });
    currentChars += fieldLen;
    currentFields++;
  }

  embeds.push(current.embed);
  return embeds;
}

/**
 * Build Discord embed for a game's campaigns (returns first embed for compatibility)
 */
export function buildGameEmbed(gameName: string, campaigns: TwitchDropsCampaign[]): EmbedBuilder {
  return buildGameEmbeds(gameName, campaigns)[0];
}

/**
 * Build a single campaign embed (for testing/preview)
 */
export function buildCampaignEmbed(gameName: string, campaign: TwitchDropsCampaign): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(0x9146FF) // Twitch purple
    .setTitle(`🎮 ${gameName} - Active Drops`.slice(0, 256))
    .setDescription((campaign.name || 'Campaign').slice(0, 4096))
    .setTimestamp()
    .setFooter({ text: 'Twitch Drops Notifier' });

  const rawValue = buildCampaignFieldValue(campaign);
  const fieldValue = rawValue.length > 1024 ? `${rawValue.slice(0, 1021)}...` : rawValue;
  embed.addFields({
    name: 'Campaign Details',
    value: fieldValue || 'Details unavailable',
    inline: false,
  });

  return embed;
}

/**
 * Build the field value for a campaign
 */
function buildCampaignFieldValue(campaign: TwitchDropsCampaign): string {
  const lines: string[] = [];

  lines.push(`Status: ${campaign.status || 'ACTIVE'}`);

  const formatDate = (raw: string | undefined) => {
    if (!raw) return 'Unknown';
    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) return 'Unknown';
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return `${day}/${month}/${year}`;
  };
  lines.push(`Period: ${formatDate(campaign.startAt)} - ${formatDate(campaign.endAt)}`);

  if (campaign.timeBasedDrops && campaign.timeBasedDrops.length > 0) {
    lines.push('Drops:');

    for (const drop of campaign.timeBasedDrops) {
      const rewards = (drop.benefitEdges ?? [])
        .map(edge => edge?.benefit?.name)
        .filter((n): n is string => Boolean(n && n.trim()))
        .join(', ') || drop.name || 'Reward';
      const minutes = typeof drop.requiredMinutesWatched === 'number' ? drop.requiredMinutesWatched : 0;
      lines.push(`⏱️ ${rewards} - Watch ${minutes} minutes`);
    }
  }

  return lines.join('\n');
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
