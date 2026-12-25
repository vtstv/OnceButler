// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Stream & Feed Alerts Scheduler Service
// Licensed under MIT License

import { Client, EmbedBuilder, TextChannel } from 'discord.js';
import {
  hasAnySeenFeedItem,
  hasSeenFeedItem,
  listGuildStreamFeeds,
  markFeedItemSeen,
  updateStreamFeedState,
  type StreamFeedRecord,
} from '../database/repositories/streamFeedsRepo.js';
import { getGuildSettings } from '../database/repositories/settingsRepo.js';
import { isModuleAllowedForGuild } from '../database/repositories/moduleAccessRepo.js';
import { getGlobalTwitchConfig } from '../database/repositories/botSettingsRepo.js';
import { getDb } from '../database/db.js';
import { isSafeExternalHttpUrl } from '../api/utils/validators.js';
import { resolveModuleLocale, type Locale } from '../utils/i18n.js';
import {
  fetchTwitchLiveStreams,
  fetchYouTubeLiveStream,
  parseRssOrAtomItems,
  resolveYouTubeChannelFeedUrl,
  safeFetchText,
  type TwitchLiveStream,
  type YouTubeLiveStream,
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

function buildMentionText(
  feed: StreamFeedRecord,
  fallback: string,
  extra?: { title?: string; game?: string; url?: string }
): string {
  const roleMention = feed.mentionRoleId ? `<@&${feed.mentionRoleId}> ` : '';
  const body = (feed.customMessage?.trim() || fallback)
    .replace(/\{name\}/g, feed.displayName)
    .replace(/\{platform\}/g, feed.platform.toUpperCase())
    .replace(/\{title\}/g, extra?.title ?? '')
    .replace(/\{game\}/g, extra?.game ?? '')
    .replace(/\{url\}/g, extra?.url ?? '');
  return `${roleMention}${body}`.trim();
}

function buildTwitchLivePayload(
  feed: StreamFeedRecord,
  stream: TwitchLiveStream,
  lang: 'en' | 'ru' | 'de',
  defaultImageUrl: string | null,
  isPreview = false
) {
  const streamUrl = `https://twitch.tv/${encodeURIComponent(stream.userLogin)}`;
  const copy = {
    en: {
      title: `🟣 ${stream.userName} is LIVE on Twitch!`,
      cat: 'Category',
      viewers: 'Viewers',
      fallback: `🔴 **${stream.userName}** is now live on Twitch!`,
      testFooter: '🧪 Test Twitch Go-Live Alert',
    },
    ru: {
      title: `🟣 ${stream.userName} вышел в эфир на Twitch!`,
      cat: 'Категория',
      viewers: 'Зрители',
      fallback: `🔴 **${stream.userName}** сейчас в прямом эфире!`,
      testFooter: '🧪 Тестовое оповещение о стриме',
    },
    de: {
      title: `🟣 ${stream.userName} ist LIVE auf Twitch!`,
      cat: 'Kategorie',
      viewers: 'Zuschauer',
      fallback: `🔴 **${stream.userName}** ist jetzt live auf Twitch!`,
      testFooter: '🧪 Test-Stream-Benachrichtigung',
    },
  }[lang];

  const embed = new EmbedBuilder()
    .setColor(0x9146ff)
    .setTitle(copy.title)
    .setURL(streamUrl)
    .setDescription(stream.title || 'Live Stream')
    .addFields(
      { name: copy.cat, value: stream.gameName || 'Just Chatting', inline: true },
      { name: copy.viewers, value: String(stream.viewerCount ?? 0), inline: true }
    )
    .setTimestamp();

  const liveThumb = stream.thumbnailUrl ? `${stream.thumbnailUrl}?t=${Date.now()}` : null;
  const customImg = [feed.customImageUrl, defaultImageUrl].find(u => u && isSafeExternalHttpUrl(u)) ?? null;

  if (feed.imageMode === 'custom') {
    if (customImg) {
      embed.setImage(customImg);
      if (liveThumb) embed.setThumbnail(liveThumb);
    } else if (liveThumb) {
      embed.setImage(liveThumb);
    }
  } else if (feed.imageMode !== 'none') {
    if (liveThumb) {
      embed.setImage(liveThumb);
    } else if (customImg) {
      embed.setImage(customImg);
    }
  }

  if (isPreview) {
    embed.setFooter({ text: copy.testFooter });
  }

  return {
    content: `${buildMentionText(feed, copy.fallback, { title: stream.title, game: stream.gameName, url: streamUrl })}\n${streamUrl}`,
    embeds: [embed],
  };
}

function buildYouTubeLivePayload(
  feed: StreamFeedRecord,
  stream: YouTubeLiveStream,
  lang: 'en' | 'ru' | 'de',
  defaultImageUrl: string | null,
  isPreview = false
) {
  const copy = {
    en: {
      title: `🔴 ${stream.channelName} is LIVE on YouTube!`,
      viewers: 'Viewers',
      fallback: `🔴 **${stream.channelName}** is now live on YouTube!`,
      testFooter: '🧪 Test YouTube Live Alert',
    },
    ru: {
      title: `🔴 ${stream.channelName} вышел в эфир на YouTube!`,
      viewers: 'Зрители',
      fallback: `🔴 **${stream.channelName}** сейчас в прямом эфире на YouTube!`,
      testFooter: '🧪 Тестовое оповещение о стриме YouTube',
    },
    de: {
      title: `🔴 ${stream.channelName} ist LIVE auf YouTube!`,
      viewers: 'Zuschauer',
      fallback: `🔴 **${stream.channelName}** ist jetzt live auf YouTube!`,
      testFooter: '🧪 Test-YouTube-Livestream-Alert',
    },
  }[lang];

  const embed = new EmbedBuilder()
    .setColor(0xff0000)
    .setTitle(copy.title)
    .setURL(stream.url)
    .setDescription(stream.title || 'Live Stream')
    .setTimestamp();

  if (stream.viewerCount > 0) {
    embed.addFields({ name: copy.viewers, value: String(stream.viewerCount), inline: true });
  }

  const liveThumb = stream.thumbnailUrl || null;
  const customImg = [feed.customImageUrl, defaultImageUrl].find(u => u && isSafeExternalHttpUrl(u)) ?? null;

  if (feed.imageMode === 'custom') {
    if (customImg) {
      embed.setImage(customImg);
      if (liveThumb) embed.setThumbnail(liveThumb);
    } else if (liveThumb) {
      embed.setImage(liveThumb);
    }
  } else if (feed.imageMode !== 'none') {
    if (liveThumb) {
      embed.setImage(liveThumb);
    } else if (customImg) {
      embed.setImage(customImg);
    }
  }

  if (isPreview) {
    embed.setFooter({ text: copy.testFooter });
  }

  return {
    content: `${buildMentionText(feed, copy.fallback, { title: stream.title, url: stream.url })}\n${stream.url}`,
    embeds: [embed],
  };
}

export function resolveStreamAlertsLang(client: Client, guildId: string, hintTexts: Array<string | null | undefined> = []): Locale {
  const settings = getGuildSettings(guildId);
  const guild = client.guilds.cache.get(guildId);
  return resolveModuleLocale({
    moduleLocale: settings.streamAlertsLanguage,
    serverLocale: settings.language,
    guildPreferredLocale: guild?.preferredLocale,
    hintTexts,
  });
}

async function deleteTrackedStreamMessage(client: Client, feed: StreamFeedRecord): Promise<void> {
  if (!feed.lastMessageId) return;
  const targetChannelId = feed.lastMessageChannelId || feed.channelId;
  const ch = resolveTargetChannel(client, feed.guildId, targetChannelId);
  if (!ch) return;
  try {
    const msg = await ch.messages.fetch(feed.lastMessageId);
    await msg.delete();
  } catch {
    // Message or channel was already deleted; clean up DB state regardless
  }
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
  const isBothMode = feed.platform === 'youtube' && feed.youtubeMode === 'both';
  const needsSeed = isBothMode ? !hasAnySeenFeedItem(feed.id) : !feed.lastItemId;
  if (needsSeed && !previewOnly) {
    for (const item of items) {
      markFeedItemSeen(feed.id, item.id);
    }
    updateStreamFeedState(feed.id, isBothMode ? { lastError: null } : { lastItemId: items[0].id, lastError: null });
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

    const lang = resolveStreamAlertsLang(client, feed.guildId, [feed.customMessage]);
    const fallbackMsg = isYt
      ? (lang === 'ru'
          ? `📺 **${feed.displayName}** опубликовал(а) новое видео!`
          : lang === 'de'
            ? `📺 **${feed.displayName}** hat ein neues Video hochgeladen!`
            : `📺 **${feed.displayName}** uploaded a new video!`)
      : (lang === 'ru'
          ? `📰 Новая публикация от **${feed.displayName}**!`
          : lang === 'de'
            ? `📰 Neues Update von **${feed.displayName}**!`
            : `📰 New update from **${feed.displayName}**!`);

    await ch.send({
      content: `${buildMentionText(feed, fallbackMsg, { title: item.title, url: item.link })}${item.link ? `\n${item.link}` : ''}`,
      embeds: [embed],
    });

    if (!previewOnly) {
      markFeedItemSeen(feed.id, item.id);
    }
    posted++;
  }

  if (!previewOnly && !isBothMode) {
    updateStreamFeedState(feed.id, { lastItemId: items[0].id, lastError: null });
  } else {
    updateStreamFeedState(feed.id, { lastError: null });
  }
  return { posted };
}

export async function syncYouTubeLiveFeed(
  client: Client,
  feed: StreamFeedRecord,
  stream: YouTubeLiveStream | null
): Promise<{ posted: number }> {
  const settings = getGuildSettings(feed.guildId);
  if (!stream) {
    if (settings.streamAlertsDeleteOnOffline && feed.lastMessageId) {
      await deleteTrackedStreamMessage(client, feed);
    }
    updateStreamFeedState(feed.id, {
      isLive: false,
      lastError: null,
      lastMessageId: null,
      lastMessageChannelId: null,
    });
    return { posted: 0 };
  }

  const isNewLive = !feed.isLive || feed.lastItemId !== stream.id;
  if (!isNewLive) {
    updateStreamFeedState(feed.id, { isLive: true, lastError: null });
    return { posted: 0 };
  }

  if (settings.streamAlertsDeleteOnOffline && feed.lastMessageId) {
    await deleteTrackedStreamMessage(client, feed);
  }

  let postedMessageId: string | null = null;
  let postedChannelId: string | null = null;
  let posted = 0;
  const ch = resolveTargetChannel(client, feed.guildId, feed.channelId);
  if (ch) {
    const lang = resolveStreamAlertsLang(client, feed.guildId, [feed.customMessage]);
    const payload = buildYouTubeLivePayload(feed, stream, lang, settings.streamAlertsDefaultImageUrl, false);
    const sent = await ch.send(payload).catch(() => null);
    if (sent) {
      postedMessageId = sent.id;
      postedChannelId = ch.id;
      posted = 1;
    }
  }

  updateStreamFeedState(feed.id, {
    isLive: true,
    lastItemId: stream.id,
    lastMessageId: postedMessageId,
    lastMessageChannelId: postedChannelId,
    lastError: null,
  });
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

export async function syncGuildTwitchFeedsWithMap(
  client: Client,
  guildId: string,
  feeds: StreamFeedRecord[],
  liveMap: Map<string, TwitchLiveStream>
): Promise<void> {
  const settings = getGuildSettings(guildId);
  for (const feed of feeds) {
    const stream = liveMap.get(feed.sourceId.toLowerCase());
    if (!stream) {
      if (settings.streamAlertsDeleteOnOffline && feed.lastMessageId) {
        await deleteTrackedStreamMessage(client, feed);
      }
      updateStreamFeedState(feed.id, {
        isLive: false,
        lastError: null,
        lastMessageId: null,
        lastMessageChannelId: null,
      });
      continue;
    }

    const isNewLive = !feed.isLive || feed.lastItemId !== stream.id;
    if (!isNewLive) {
      updateStreamFeedState(feed.id, { isLive: true, lastError: null });
      continue;
    }

    if (settings.streamAlertsDeleteOnOffline && feed.lastMessageId) {
      await deleteTrackedStreamMessage(client, feed);
    }

    let postedMessageId: string | null = null;
    let postedChannelId: string | null = null;
    const ch = resolveTargetChannel(client, guildId, feed.channelId);
    if (ch) {
      const lang = resolveStreamAlertsLang(client, guildId, [feed.customMessage]);
      const payload = buildTwitchLivePayload(feed, stream, lang, settings.streamAlertsDefaultImageUrl, false);
      const sent = await ch.send(payload).catch(() => null);
      if (sent) {
        postedMessageId = sent.id;
        postedChannelId = ch.id;
      }
    }

    updateStreamFeedState(feed.id, {
      isLive: true,
      lastItemId: stream.id,
      lastMessageId: postedMessageId,
      lastMessageChannelId: postedChannelId,
      lastError: null,
    });
  }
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
  await syncGuildTwitchFeedsWithMap(client, guildId, feeds, liveMap);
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
      if (feed.platform === 'youtube') {
        const mode = feed.youtubeMode ?? 'live';
        if (mode === 'live' || mode === 'both') {
          const channelId = feed.sourceId.startsWith('UC')
            ? feed.sourceId
            : (await resolveYouTubeChannelFeedUrl(feed.sourceId)).channelId;
          const live = await fetchYouTubeLiveStream(channelId, feed.displayName);
          await syncYouTubeLiveFeed(client, feed, live);
        }
        if (mode === 'videos' || mode === 'both') {
          await processRssOrYouTubeFeed(client, feed, false);
        }
      } else {
        await processRssOrYouTubeFeed(client, feed, false);
      }
    } catch (err) {
      errors++;
      const msg = err instanceof Error ? err.message : 'Feed fetch failed';
      updateStreamFeedState(feed.id, { lastError: msg });
    }
  }

  return { checked: feeds.length, errors };
}

export async function testSingleStreamFeed(
  client: Client,
  feed: StreamFeedRecord,
  sendPreview = false
): Promise<{ ok: boolean; message: string }> {
  try {
    if (feed.platform === 'twitch') {
      const { clientId, clientSecret } = resolveTwitchCredentials(feed.guildId);
      if (!clientId || !clientSecret) {
        return { ok: false, message: 'Twitch Client ID / Secret not configured' };
      }
      const live = await fetchTwitchLiveStreams(clientId, clientSecret, [feed.sourceId]);
      const stream = live.get(feed.sourceId.toLowerCase());
      if (sendPreview) {
        const ch = resolveTargetChannel(client, feed.guildId, feed.channelId);
        if (!ch) {
          return { ok: false, message: 'No target channel configured' };
        }
        const settings = getGuildSettings(feed.guildId);
        const lang = resolveStreamAlertsLang(client, feed.guildId, [feed.customMessage]);
        const sampleStream: TwitchLiveStream = stream ?? {
          id: 'preview',
          userLogin: feed.sourceId,
          userName: feed.displayName,
          gameName: 'Just Chatting',
          title: 'Test Stream Notification Preview',
          viewerCount: 1,
          startedAt: new Date().toISOString(),
          thumbnailUrl: '',
        };
        await ch.send(buildTwitchLivePayload(feed, sampleStream, lang, settings.streamAlertsDefaultImageUrl, !stream));
        return {
          ok: true,
          message: `Posted Twitch ${stream ? 'live' : 'sample'} alert to #${ch.name}.`,
        };
      }
      return {
        ok: true,
        message: stream ? `Live now: "${stream.title}" (${stream.viewerCount} viewers)` : 'Credentials valid; channel is currently offline.',
      };
    }

    if (feed.platform === 'youtube' && (feed.youtubeMode === 'live' || feed.youtubeMode === 'both')) {
      const channelId = feed.sourceId.startsWith('UC')
        ? feed.sourceId
        : (await resolveYouTubeChannelFeedUrl(feed.sourceId)).channelId;
      const live = await fetchYouTubeLiveStream(channelId, feed.displayName);
      if (sendPreview) {
        const ch = resolveTargetChannel(client, feed.guildId, feed.channelId);
        if (!ch) {
          return { ok: false, message: 'No target channel configured' };
        }
        const settings = getGuildSettings(feed.guildId);
        const lang = resolveStreamAlertsLang(client, feed.guildId, [feed.customMessage]);
        const sampleStream: YouTubeLiveStream = live ?? {
          id: 'preview',
          channelId,
          channelName: feed.displayName,
          title: 'Test YouTube Live Notification Preview',
          viewerCount: 1,
          thumbnailUrl: '',
          url: `https://www.youtube.com/channel/${channelId}/live`,
        };
        await ch.send(buildYouTubeLivePayload(feed, sampleStream, lang, settings.streamAlertsDefaultImageUrl, !live));
        return {
          ok: true,
          message: `Posted YouTube ${live ? 'live' : 'sample'} alert to #${ch.name}.`,
        };
      }
      if (live) {
        return { ok: true, message: `Live now: "${live.title}" (${live.viewerCount} viewers)` };
      }
      return { ok: true, message: 'YouTube channel reachable; currently offline.' };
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
    if (!isModuleAllowedForGuild(row.guildId, 'streamAlerts')) continue;
    const intervalMs = Math.max(2, row.streamAlertsCheckInterval || 10) * 60_000;
    const lastCheck = lastGuildCheckMap.get(row.guildId) ?? 0;
    if (now - lastCheck < intervalMs) continue;

    lastGuildCheckMap.set(row.guildId, now);
    await runStreamAlertsForGuild(client, row.guildId).catch(err => {
      console.error(`[STREAM ALERTS] Error checking guild ${row.guildId}:`, err);
    });
  }
}
