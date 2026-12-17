// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Twitch Drops Service
// Licensed under MIT License

import { Client, EmbedBuilder, TextChannel } from 'discord.js';
import type { TwitchDropsAPIResponse, TwitchDropsCampaign, TwitchDropsConfig } from './types.js';
import { fetchAllDrops, fetchDropsForGameDetailed } from './twitchDropsApi.js';
import { initTwitchDropsTable, isCampaignPosted, markCampaignPosted } from './twitchDropsRepo.js';
import { getGuildSettings } from '../database/repositories/settingsRepo.js';
import {
  DEFAULT_TWITCH_DROPS_GAME,
  getEffectiveGuildTwitchDropsGames,
  getGuildTwitchDropsGames,
  type EffectiveTwitchDropsGame,
} from '../database/repositories/guildTwitchDropsGamesRepo.js';

let initialized = false;
const lastGuildCheckMap = new Map<string, number>();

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
 * Scheduler tick entrypoint respecting each guild's twitchDropsCheckInterval.
 */
export async function processTwitchDropsTick(client: Client): Promise<void> {
  initTwitchDrops();
  const now = Date.now();

  for (const guild of client.guilds.cache.values()) {
    const settings = getGuildSettings(guild.id);
    if (!settings.enableTwitchDrops || !settings.twitchDropsApiUrl || !settings.twitchDropsApiKey) {
      continue;
    }

    const intervalMs = Math.max(5, settings.twitchDropsCheckInterval || 60) * 60_000;
    const lastCheck = lastGuildCheckMap.get(guild.id) ?? 0;
    if (now - lastCheck < intervalMs) {
      continue;
    }

    lastGuildCheckMap.set(guild.id, now);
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
        config: {
          apiUrl: settings.twitchDropsApiUrl,
          apiKey: settings.twitchDropsApiKey,
          checkIntervalMinutes: settings.twitchDropsCheckInterval,
        },
      });
    } catch (error) {
      console.error(`[TWITCH DROPS] Error processing guild ${guild.id}:`, error);
    }
  }
}

/**
 * Main processing function for Twitch Drops
 * Checks all guilds with the module enabled immediately and posts new campaigns.
 */
export async function processTwitchDrops(client: Client): Promise<void> {
  initTwitchDrops();

  const guildsWithDrops = getGuildsWithTwitchDrops(client);
  if (guildsWithDrops.length === 0) {
    console.log('[TWITCH DROPS] No configured guilds found');
    return;
  }

  for (const guild of guildsWithDrops) {
    try {
      await processDropsForGuild(client, guild);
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

function getGuildsWithTwitchDrops(client: Client): GuildDropsConfig[] {
  const result: GuildDropsConfig[] = [];

  for (const guild of client.guilds.cache.values()) {
    const settings = getGuildSettings(guild.id);
    if (!settings.enableTwitchDrops || !settings.twitchDropsApiUrl || !settings.twitchDropsApiKey) {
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
      config: {
        apiUrl: settings.twitchDropsApiUrl,
        apiKey: settings.twitchDropsApiKey,
        checkIntervalMinutes: settings.twitchDropsCheckInterval,
      },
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

function groupCampaignsByDisplayName(
  campaigns: TwitchDropsCampaign[],
  fallbackGameName: string
): Array<{ gameName: string; campaigns: TwitchDropsCampaign[] }> {
  const map = new Map<string, TwitchDropsCampaign[]>();
  for (const campaign of campaigns) {
    const displayName = campaign.game?.displayName?.trim() || fallbackGameName;
    const list = map.get(displayName);
    if (list) {
      list.push(campaign);
    } else {
      map.set(displayName, [campaign]);
    }
  }
  return Array.from(map.entries()).map(([gameName, list]) => ({ gameName, campaigns: list }));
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

  const grouped = groupCampaignsByDisplayName(newCampaigns, fallbackGameName);
  for (const group of grouped) {
    const embed = buildGameEmbed(group.gameName, group.campaigns);
    await channel.send({ embeds: [embed] });

    for (const campaign of group.campaigns) {
      markCampaignPosted(campaign.id, guildId, channelId, campaign.name, group.gameName);
    }

    console.log(`[TWITCH DROPS] Posted ${group.campaigns.length} campaign(s) for ${group.gameName} to guild ${guildId}`);
    await delay(500);
  }
}

/**
 * Process drops for a single guild
 */
async function processDropsForGuild(
  client: Client,
  guildConfig: GuildDropsConfig
): Promise<void> {
  const { guildId, defaultChannelId, customized, games, config } = guildConfig;
  const channelCache = new Map<string, TextChannel | null>();

  // Legacy uncustomized path: keep GET /api/drops/all wire behavior intact
  if (!customized && defaultChannelId) {
    const apiResponse = await fetchAllDrops(config);
    if (!apiResponse || !apiResponse.success) {
      console.log(`[TWITCH DROPS] No valid response for guild ${guildId}`);
      return;
    }

    for (const game of apiResponse.games) {
      try {
        await postCampaignGroups(client, channelCache, guildId, defaultChannelId, game.gameName, game.campaigns);
      } catch (error) {
        console.error(`[TWITCH DROPS] Error processing game ${game.gameName} for guild ${guildId}:`, error);
      }
    }
    return;
  }

  // Multi-game path: query POST /api/drops per configured active game
  let allDropsFallback: TwitchDropsAPIResponse | null | undefined;

  for (const game of games) {
    try {
      const res = await fetchDropsForGameDetailed(config, game.gameName);
      let campaigns: TwitchDropsCampaign[] = [];

      if (res.ok) {
        campaigns = filterCampaignsForGame(res.data.campaigns, game.gameName);
      } else if (res.status === 404) {
        // Fallback for servers that only expose GET /api/drops/all
        if (allDropsFallback === undefined) {
          allDropsFallback = await fetchAllDrops(config);
        }
        if (allDropsFallback?.success) {
          const allCampaigns = allDropsFallback.games.flatMap(g => g.campaigns);
          campaigns = filterCampaignsForGame(allCampaigns, game.gameName);
        }
      } else {
        console.log(`[TWITCH DROPS] Failed fetching "${game.gameName}" for guild ${guildId}: ${res.message}`);
        continue;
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
  error?: string;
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
  if (!settings.twitchDropsApiUrl || !settings.twitchDropsApiKey) {
    return {
      ok: false,
      message: 'Twitch Drops API URL or API key is not configured.',
      results: [],
    };
  }

  const config: TwitchDropsConfig = {
    apiUrl: settings.twitchDropsApiUrl,
    apiKey: settings.twitchDropsApiKey,
    checkIntervalMinutes: settings.twitchDropsCheckInterval,
  };

  const configuredGames = getEffectiveGuildTwitchDropsGames(guildId);
  const requestedName = options.gameName?.trim();
  const matchedConfigured = requestedName
    ? configuredGames.find(g => g.gameName.trim().toLowerCase() === requestedName.toLowerCase())
    : undefined;
  const targetGames: Array<{ gameName: string; channelId: string | null }> = requestedName
    ? [{ gameName: requestedName, channelId: matchedConfigured?.channelId ?? settings.twitchDropsChannelId }]
    : configuredGames.length > 0
      ? configuredGames
      : [{ gameName: DEFAULT_TWITCH_DROPS_GAME, channelId: settings.twitchDropsChannelId }];

  const results: TwitchDropsTestGameResult[] = [];
  let anySuccess = false;
  let totalCampaigns = 0;

  for (const target of targetGames) {
    const res = await fetchDropsForGameDetailed(config, target.gameName);
    if (!res.ok) {
      results.push({
        gameName: target.gameName,
        hasDrops: false,
        campaignsCount: 0,
        campaigns: [],
        error: res.message,
      });
      continue;
    }

    anySuccess = true;
    const filtered = filterCampaignsForGame(res.data.campaigns, target.gameName);
    totalCampaigns += filtered.length;

    const resolvedName = filtered[0]?.game?.displayName || res.data.gameName || target.gameName;
    results.push({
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
    });

    if (options.sendPreview && filtered.length > 0 && target.channelId) {
      const ch = await client.channels.fetch(target.channelId).catch(() => null) as TextChannel | null;
      if (ch && ch.isTextBased()) {
        const embed = buildGameEmbed(resolvedName, filtered);
        embed.setFooter({ text: '🧪 Twitch Drops Preview Test' });
        await ch.send({ embeds: [embed] }).catch(() => {});
      }
    }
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

/**
 * Build Discord embed for a game's campaigns
 */
export function buildGameEmbed(gameName: string, campaigns: TwitchDropsCampaign[]): EmbedBuilder {
  const capped = campaigns.slice(0, 25);
  const embed = new EmbedBuilder()
    .setColor(0x9146FF) // Twitch purple
    .setTitle(`🎮 New Twitch Drops: ${gameName}`)
    .setDescription(`${campaigns.length} active campaign(s) available!`)
    .setTimestamp()
    .setFooter({ text: 'Twitch Drops Notifier' });

  for (const campaign of capped) {
    const rawValue = buildCampaignFieldValue(campaign);
    const fieldValue = rawValue.length > 1024 ? `${rawValue.slice(0, 1021)}...` : rawValue;
    embed.addFields({
      name: (campaign.name || 'Campaign').slice(0, 256),
      value: fieldValue || 'Details unavailable',
      inline: false,
    });
  }

  return embed;
}

/**
 * Build a single campaign embed (for testing/preview)
 */
export function buildCampaignEmbed(gameName: string, campaign: TwitchDropsCampaign): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(0x9146FF) // Twitch purple
    .setTitle(`🎮 ${gameName} - Active Drops`)
    .setDescription(campaign.name)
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

  lines.push(`Status: ${campaign.status}`);

  const startDate = new Date(campaign.startAt);
  const endDate = new Date(campaign.endAt);
  const formatDate = (date: Date) => {
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return `${day}/${month}/${year}`;
  };
  lines.push(`Period: ${formatDate(startDate)} - ${formatDate(endDate)}`);

  if (campaign.timeBasedDrops && campaign.timeBasedDrops.length > 0) {
    lines.push('Drops:');

    for (const drop of campaign.timeBasedDrops) {
      const rewards = drop.benefitEdges.map(edge => edge.benefit.name).join(', ');
      lines.push(`⏱️ ${rewards} - Watch ${drop.requiredMinutesWatched} minutes`);
    }
  }

  return lines.join('\n');
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
