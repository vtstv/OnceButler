// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Stream & Feed Alerts Scheduler Service
// Licensed under MIT License

import { Client, EmbedBuilder, TextChannel } from 'discord.js';
import {
  hasSeenFeedItem,
  listGuildStreamFeeds,
  markFeedItemSeen,
  updateStreamFeedState,
  type StreamFeedRecord,
} from '../database/repositories/streamFeedsRepo.js';
import { getGuildSettings } from '../database/repositories/settingsRepo.js';
import { getGlobalTwitchConfig } from '../database/repositories/botSettingsRepo.js';
import { getDb } from '../database/db.js';
import { isSafeExternalHttpUrl } from '../api/utils/validators.js';
import {
  fetchTwitchLiveStreams,
  parseRssOrAtomItems,
  resolveYouTubeChannelFeedUrl,
  safeFetchText,
} from './feedParser.js';

const lastGuildCheckMap = new Map<string, number>();

function resolveTargetChannel(client: Client, guildId: string, overrideChannelId: string | null): TextChannel | null {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return null;
  const settings = getGuildSettings(guildId);
  const targetId = overrideChannelId || settings.streamAlertsChannelId;
  if (!targetId) return null;
  const ch = guild.channels.cache.get(targetId) as TextChannel | undefined;
  return ch && ch.isTextBased() ? ch : null;
}

function buildMentionText(feed: StreamFeedRecord, fallback: string): string {
  const roleMention = feed.mentionRoleId ? `<@&${feed.mentionRoleId}> ` : '';
  const body = (feed.customMessage?.trim() || fallback)
    .replace(/\{name\}/g, feed.displayName)
    .replace(/\{platform\}/g, feed.platform.toUpperCase());
  return `${roleMention}${body}`.trim();
}

async function processRssOrYouTubeFeed(client: Client, feed: StreamFeedRecord, previewOnly = false): Promise<{ posted: number; error?: string }> {
  let feedUrl = feed.sourceId;
  if (feed.platform === 'youtube') {
    if (feed.sourceId.startsWith('UC')) {
      feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${feed.sourceId}`;
    } else {
      const resolved = await resolveYouTubeChannelFeedUrl(feed.sourceId);
      feedUrl = resolved.feedUrl;
    }
  }

  const xml = await safeFetchText(feedUrl);
  const items = parseRssOrAtomItems(xml, 10);
  if (items.length === 0) {
    updateStreamFeedState(feed.id, { lastError: null });
    return { posted: 0 };
  }

  const ch = resolveTargetChannel(client, feed.guildId, feed.channelId);
  if (!ch) {
    return { posted: 0, error: 'No target channel configured' };
  }

  // Initial seed: avoid flooding channel with historical items unless previewOnly (manual test)
  if (!feed.lastItemId && !previewOnly) {
    for (const item of items) {
      markFeedItemSeen(feed.id, item.id);
    }
    updateStreamFeedState(feed.id, { lastItemId: items[0].id, lastError: null });
    return { posted: 0 };
  }

  const itemsToPost = previewOnly ? [items[0]] : items.filter(i => !hasSeenFeedItem(feed.id, i.id)).reverse().slice(0, 3);
  let posted = 0;

  for (const item of itemsToPost) {
    const isYt = feed.platform === 'youtube';
    const embed = new EmbedBuilder()
      .setColor(isYt ? 0xff0000 : 0xf59e0b)
      .setAuthor({ name: feed.displayName })
      .setTitle(item.title.slice(0, 250))
      .setTimestamp(item.publishedAt ? new Date(item.publishedAt) : new Date());

    if (item.link && isSafeExternalHttpUrl(item.link)) {
      embed.setURL(item.link);
    }
    if (item.summary) {
      embed.setDescription(item.summary);
    }
    if (item.thumbnail && isSafeExternalHttpUrl(item.thumbnail)) {
      embed.setImage(item.thumbnail);
    }

    const fallbackMsg = isYt
      ? `📺 **${feed.displayName}** uploaded a new video!`
      : `📰 New update from **${feed.displayName}**!`;

    await ch.send({
      content: `${buildMentionText(feed, fallbackMsg)}${item.link ? `\n${item.link}` : ''}`,
      embeds: [embed],
    });

    if (!previewOnly) {
      markFeedItemSeen(feed.id, item.id);
    }
    posted++;
  }

  updateStreamFeedState(feed.id, { lastItemId: items[0].id, lastError: null });
  return { posted };
}

function resolveTwitchCredentials(guildId: string): { clientId: string; clientSecret: string } {
  const settings = getGuildSettings(guildId);
  const globalCfg = getGlobalTwitchConfig();
  return {
    clientId: settings.streamAlertsTwitchClientId?.trim() || globalCfg.clientId,
    clientSecret: settings.streamAlertsTwitchClientSecret?.trim() || globalCfg.clientSecret,
  };
}

async function processGuildTwitchFeeds(client: Client, guildId: string, feeds: StreamFeedRecord[]): Promise<void> {
  if (feeds.length === 0) return;
  const { clientId, clientSecret } = resolveTwitchCredentials(guildId);

  if (!clientId || !clientSecret) {
    for (const f of feeds) {
      updateStreamFeedState(f.id, { lastError: 'Twitch Client ID / Secret not configured' });
    }
    return;
  }

  const liveMap = await fetchTwitchLiveStreams(clientId, clientSecret, feeds.map(f => f.sourceId));
  for (const feed of feeds) {
    const stream = liveMap.get(feed.sourceId.toLowerCase());
    if (!stream) {
      updateStreamFeedState(feed.id, { isLive: false, lastError: null });
      continue;
    }

    const isNewLive = !feed.isLive || feed.lastItemId !== stream.id;
    if (!isNewLive) {
      updateStreamFeedState(feed.id, { isLive: true, lastError: null });
      continue;
    }

    const ch = resolveTargetChannel(client, guildId, feed.channelId);
    if (ch) {
      const streamUrl = `https://twitch.tv/${encodeURIComponent(stream.userLogin)}`;
      const embed = new EmbedBuilder()
        .setColor(0x9146ff)
        .setTitle(`🟣 ${stream.userName} is LIVE on Twitch!`)
        .setURL(streamUrl)
        .setDescription(stream.title)
        .addFields(
          { name: 'Category', value: stream.gameName, inline: true },
          { name: 'Viewers', value: String(stream.viewerCount), inline: true }
        )
        .setTimestamp();

      if (stream.thumbnailUrl) {
        embed.setImage(`${stream.thumbnailUrl}?t=${Date.now()}`);
      }

      await ch.send({
        content: `${buildMentionText(feed, `🔴 **${stream.userName}** is now live!`)}\n${streamUrl}`,
        embeds: [embed],
      }).catch(() => {});
    }

    updateStreamFeedState(feed.id, { isLive: true, lastItemId: stream.id, lastError: null });
  }
}

export async function runStreamAlertsForGuild(client: Client, guildId: string): Promise<{ checked: number; errors: number }> {
  const feeds = listGuildStreamFeeds(guildId).filter(f => f.enabled);
  if (feeds.length === 0) return { checked: 0, errors: 0 };

  let errors = 0;
  const twitchFeeds = feeds.filter(f => f.platform === 'twitch');
  if (twitchFeeds.length > 0) {
    try {
      await processGuildTwitchFeeds(client, guildId, twitchFeeds);
    } catch (err) {
      errors++;
      const msg = err instanceof Error ? err.message : 'Twitch fetch failed';
      for (const f of twitchFeeds) updateStreamFeedState(f.id, { lastError: msg });
    }
  }

  for (const feed of feeds.filter(f => f.platform !== 'twitch')) {
    try {
      await processRssOrYouTubeFeed(client, feed, false);
    } catch (err) {
      errors++;
      const msg = err instanceof Error ? err.message : 'Feed fetch failed';
      updateStreamFeedState(feed.id, { lastError: msg });
    }
  }

  return { checked: feeds.length, errors };
}

export async function testSingleStreamFeed(client: Client, feed: StreamFeedRecord): Promise<{ ok: boolean; message: string }> {
  try {
    if (feed.platform === 'twitch') {
      const { clientId, clientSecret } = resolveTwitchCredentials(feed.guildId);
      if (!clientId || !clientSecret) {
        return { ok: false, message: 'Twitch Client ID / Secret not configured' };
      }
      const live = await fetchTwitchLiveStreams(clientId, clientSecret, [feed.sourceId]);
      const stream = live.get(feed.sourceId.toLowerCase());
      return {
        ok: true,
        message: stream ? `Live now: "${stream.title}" (${stream.viewerCount} viewers)` : 'Credentials valid; channel is currently offline.',
      };
    }

    const res = await processRssOrYouTubeFeed(client, feed, true);
    return res.error
      ? { ok: false, message: res.error }
      : { ok: true, message: `Posted latest item (${res.posted}) to configured channel.` };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'Feed test failed' };
  }
}

export async function processStreamAlertsTick(client: Client): Promise<void> {
  const rows = getDb()
    .prepare(`SELECT guildId, streamAlertsCheckInterval FROM guild_settings WHERE enableStreamAlerts = 1`)
    .all() as Array<{ guildId: string; streamAlertsCheckInterval: number }>;

  const now = Date.now();
  for (const row of rows) {
    if (!client.guilds.cache.has(row.guildId)) continue;
    const intervalMs = Math.max(2, row.streamAlertsCheckInterval || 10) * 60_000;
    const lastCheck = lastGuildCheckMap.get(row.guildId) ?? 0;
    if (now - lastCheck < intervalMs) continue;

    lastGuildCheckMap.set(row.guildId, now);
    await runStreamAlertsForGuild(client, row.guildId).catch(err => {
      console.error(`[STREAM ALERTS] Error checking guild ${row.guildId}:`, err);
    });
  }
}
