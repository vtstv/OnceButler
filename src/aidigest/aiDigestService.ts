// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler - AI Digest / Summarizer Scheduler & Runner Service
// Licensed under MIT License

import type { Client, TextChannel } from 'discord.js';
import { getDb } from '../database/db.js';
import {
  hasAnyAiDigestSeenItem,
  hasSeenAiDigestItem,
  listGuildAiDigestSources,
  markAiDigestItemSeen,
  updateAiDigestSourceState,
  type AiDigestSourceRecord,
} from '../database/repositories/aiDigestRepo.js';
import { isModuleAllowedForGuild } from '../database/repositories/moduleAccessRepo.js';
import { getGuildSettings, type GuildSettings } from '../database/repositories/settingsRepo.js';
import {
  parseRssOrAtomItems,
  resolveYouTubeChannelFeedUrl,
  safeFetchText,
  type ParsedFeedItem,
} from '../streams/feedParser.js';
import { resolveModuleLocale, type Locale } from '../utils/i18n.js';
import {
  resolveAiDigestConfig,
  resolveEffectiveDigestOptions,
  summarizeDigestBatch,
  summarizeDigestItem,
  type EffectiveDigestOptions,
} from './digestSummarizer.js';
import { resolveGeminiVideoConfig, summarizeYouTubeViaGeminiVideo } from './geminiVideoSummarizer.js';
import { extractYouTubeVideoId, fetchArticleTextSafe, fetchYouTubeVideoMetaAndTranscript } from './transcriptFetcher.js';

const lastGuildDigestCheckMap = new Map<string, number>();

export function matchesKeywordFilters(
  text: string,
  includeKeywords: string | null,
  excludeKeywords: string | null
): boolean {
  const haystack = text.toLowerCase();
  const excludes = (excludeKeywords ?? '')
    .split(',')
    .map(k => k.trim().toLowerCase())
    .filter(Boolean);
  if (excludes.some(k => haystack.includes(k))) {
    return false;
  }
  const includes = (includeKeywords ?? '')
    .split(',')
    .map(k => k.trim().toLowerCase())
    .filter(Boolean);
  if (includes.length > 0 && !includes.some(k => haystack.includes(k))) {
    return false;
  }
  return true;
}

function resolveDigestLocale(client: Client, settings: GuildSettings, source: AiDigestSourceRecord): Locale {
  const guild = client.guilds.cache.get(source.guildId);
  const effectiveSetting = source.language !== 'auto' ? source.language : settings.aiDigestLanguage;
  return resolveModuleLocale({
    moduleLocale: effectiveSetting,
    serverLocale: settings.language,
    guildPreferredLocale: guild?.preferredLocale,
    hintTexts: [source.topicPrompt],
  });
}

function resolveTargetChannel(client: Client, guildId: string, overrideChannelId: string | null): TextChannel | null {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return null;
  const settings = getGuildSettings(guildId);
  const targetId = overrideChannelId || settings.aiDigestChannelId;
  if (!targetId) return null;
  const ch = guild.channels.cache.get(targetId) as TextChannel | undefined;
  return ch && ch.isTextBased() ? ch : null;
}

async function deletePreviousDigestMessage(client: Client, source: AiDigestSourceRecord): Promise<void> {
  if (!source.lastMessageId) return;
  const ch = resolveTargetChannel(client, source.guildId, source.lastMessageChannelId || source.channelId);
  if (!ch) return;
  try {
    const msg = await ch.messages.fetch(source.lastMessageId);
    await msg.delete();
  } catch {
    // Message or channel already removed
  }
}

async function loadFeedItems(source: AiDigestSourceRecord): Promise<ParsedFeedItem[]> {
  let feedUrl = source.sourceId;
  if (source.platform === 'youtube') {
    if (source.sourceId.startsWith('UC')) {
      feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${source.sourceId}`;
    } else {
      const resolved = await resolveYouTubeChannelFeedUrl(source.sourceId);
      feedUrl = resolved.feedUrl;
    }
  }
  const xml = await safeFetchText(feedUrl);
  return parseRssOrAtomItems(xml, 10);
}

interface ExtractedItem {
  status: 'ready' | 'gemini_video' | 'defer' | 'skip' | 'error';
  reason?: string;
  content?: string;
  videoId?: string;
  durationSec?: number;
}

async function extractItemContent(
  source: AiDigestSourceRecord,
  opts: EffectiveDigestOptions,
  settings: GuildSettings,
  item: ParsedFeedItem,
  locale: Locale
): Promise<ExtractedItem> {
  if (source.platform === 'youtube') {
    const videoId = extractYouTubeVideoId(item.id) || extractYouTubeVideoId(item.link);
    if (!videoId) {
      return { status: 'skip', reason: 'Could not extract YouTube video ID' };
    }

    const geminiVideoCfg = resolveGeminiVideoConfig(settings);

    // Explicit Gemini Video URL mode: skip YouTube HTML/InnerTube completely
    if (opts.youtubeMode === 'gemini_video') {
      if (!geminiVideoCfg) {
        return {
          status: 'error',
          reason: 'Gemini Video URL mode requires a Gemini API key (dedicated, shared AI/Steam, or global Gemini key).',
        };
      }
      return { status: 'gemini_video', videoId };
    }

    const meta = await fetchYouTubeVideoMetaAndTranscript(videoId, {
      preferredLang: locale,
      maxChars: opts.maxInputChars,
    });
    if (meta.isLiveNow) {
      return { status: 'defer', reason: 'Livestream is still ongoing' };
    }
    if (opts.maxVideoDurationMinutes > 0 && meta.durationSec > opts.maxVideoDurationMinutes * 60) {
      return {
        status: 'skip',
        reason: `Video too long (${Math.round(meta.durationSec / 60)}m > ${opts.maxVideoDurationMinutes}m limit)`,
        durationSec: meta.durationSec,
      };
    }
    if (meta.transcriptText) {
      return { status: 'ready', content: meta.transcriptText, durationSec: meta.durationSec };
    }

    const publishedMs = item.publishedAt ? Date.parse(item.publishedAt) : 0;
    const ageMin = publishedMs > 0 ? (Date.now() - publishedMs) / 60_000 : Infinity;
    if (meta.wasLive && ageMin < Math.max(opts.minAgeMinutes, 15)) {
      return { status: 'defer', reason: 'Waiting for stream auto-captions to become available' };
    }

    // Auto mode: fallback to official Gemini YouTube URL when transcript is unavailable or blocked
    if (opts.youtubeMode === 'auto' && geminiVideoCfg) {
      return { status: 'gemini_video', videoId, durationSec: meta.durationSec };
    }

    if (meta.blockedByBotCheck) {
      return {
        status: 'error',
        reason: 'YouTube blocked transcript download from this server IP (LOGIN_REQUIRED). Switch YouTube mode to "Auto" or "Gemini Video URL".',
        durationSec: meta.durationSec,
      };
    }
    return {
      status: 'error',
      reason: 'No YouTube captions available for this video (switch YouTube mode to "Auto" or "Gemini Video URL").',
      durationSec: meta.durationSec,
    };
  }

  // RSS / Atom / Reddit
  let content = [item.title, item.summary].filter(Boolean).join('\n\n').trim();
  if (content.length < 300 && item.link) {
    const article = await fetchArticleTextSafe(item.link, opts.maxInputChars);
    if (article && article.length > content.length) {
      content = article;
    }
  }
  if (!content) {
    return { status: 'skip', reason: 'Empty feed item content' };
  }
  return { status: 'ready', content };
}

export async function runAiDigestForSource(
  client: Client,
  source: AiDigestSourceRecord,
  settings: GuildSettings
): Promise<{ posted: number; skipped: number; error?: string }> {
  const items = await loadFeedItems(source);
  if (!items.length) {
    updateAiDigestSourceState(source.id, { lastError: null });
    return { posted: 0, skipped: 0 };
  }

  if (!hasAnyAiDigestSeenItem(source.id)) {
    for (const item of items) {
      markAiDigestItemSeen(source.id, item.id, 'seeded');
    }
    updateAiDigestSourceState(source.id, { lastItemId: items[0].id, lastError: null });
    return { posted: 0, skipped: items.length };
  }

  const locale = resolveDigestLocale(client, settings, source);
  const opts = resolveEffectiveDigestOptions(source, settings);
  const aiConfig = resolveAiDigestConfig(settings);
  const geminiVideoCfg = resolveGeminiVideoConfig(settings);

  if (opts.youtubeMode !== 'gemini_video' && !aiConfig && !(opts.youtubeMode === 'auto' && geminiVideoCfg)) {
    const msg = 'No AI API key configured for AI Digest';
    updateAiDigestSourceState(source.id, { lastError: msg });
    return { posted: 0, skipped: 0, error: msg };
  }

  const ch = resolveTargetChannel(client, source.guildId, source.channelId);
  if (!ch) {
    const msg = 'No target channel configured';
    updateAiDigestSourceState(source.id, { lastError: msg });
    return { posted: 0, skipped: 0, error: msg };
  }

  const candidates = items
    .filter(item => !hasSeenAiDigestItem(source.id, item.id))
    .reverse()
    .slice(0, 5);

  let posted = 0;
  let skipped = 0;
  let lastMessageId = source.lastMessageId;
  let lastMessageChannelId = source.lastMessageChannelId;
  const readyTextBatch: Array<{ item: ParsedFeedItem; content: string }> = [];
  const mentionPrefix = source.mentionRoleId ? `<@&${source.mentionRoleId}>` : '';

  for (const item of candidates) {
    const publishedMs = item.publishedAt ? Date.parse(item.publishedAt) : 0;
    if (opts.minAgeMinutes > 0 && publishedMs > 0) {
      const ageMin = (Date.now() - publishedMs) / 60_000;
      if (ageMin < opts.minAgeMinutes) {
        markAiDigestItemSeen(source.id, item.id, 'deferred');
        continue;
      }
    }

    if (!matchesKeywordFilters(`${item.title} ${item.summary ?? ''}`, source.includeKeywords, source.excludeKeywords)) {
      markAiDigestItemSeen(source.id, item.id, 'skipped');
      skipped++;
      continue;
    }

    const extracted = await extractItemContent(source, opts, settings, item, locale);
    if (extracted.status === 'defer') {
      markAiDigestItemSeen(source.id, item.id, 'deferred');
      continue;
    }
    if (extracted.status === 'error') {
      updateAiDigestSourceState(source.id, { lastError: extracted.reason || 'Content extraction failed' });
      return { posted, skipped, error: extracted.reason || 'Content extraction failed' };
    }
    if (extracted.status === 'skip') {
      markAiDigestItemSeen(source.id, item.id, 'skipped');
      skipped++;
      continue;
    }

    if (extracted.status === 'gemini_video' && extracted.videoId) {
      if (!geminiVideoCfg) {
        const msg = 'No Gemini API key available for Gemini Video URL mode.';
        updateAiDigestSourceState(source.id, { lastError: msg });
        return { posted, skipped, error: msg };
      }
      const res = await summarizeYouTubeViaGeminiVideo({
        geminiConfig: geminiVideoCfg,
        locale,
        source: opts,
        videoId: extracted.videoId,
        title: item.title,
        url: item.link,
        mentionPrefix,
      });
      if (!res.ok) {
        updateAiDigestSourceState(source.id, { lastError: res.error });
        return { posted, skipped, error: res.error };
      }
      if (opts.deletePrevious && lastMessageId) {
        await deletePreviousDigestMessage(client, { ...source, lastMessageId, lastMessageChannelId });
      }
      const sent = await ch.send({ content: res.message });
      lastMessageId = sent.id;
      lastMessageChannelId = ch.id;
      markAiDigestItemSeen(source.id, item.id, 'posted');
      posted++;
      continue;
    }

    if (extracted.content) {
      readyTextBatch.push({ item, content: extracted.content });
    }
  }

  if (readyTextBatch.length > 0 && aiConfig) {
    if (opts.postMode === 'digest') {
      const res = await summarizeDigestBatch({
        aiConfig,
        locale,
        source: opts,
        items: readyTextBatch.map(b => ({ title: b.item.title, url: b.item.link, content: b.content })),
        mentionPrefix,
      });
      if (!res.ok) {
        updateAiDigestSourceState(source.id, { lastError: res.error });
        return { posted, skipped, error: res.error };
      }
      if (opts.deletePrevious && lastMessageId) {
        await deletePreviousDigestMessage(client, { ...source, lastMessageId, lastMessageChannelId });
      }
      const sent = await ch.send({ content: res.message });
      lastMessageId = sent.id;
      lastMessageChannelId = ch.id;
      for (const b of readyTextBatch) markAiDigestItemSeen(source.id, b.item.id, 'posted');
      posted += readyTextBatch.length;
    } else {
      for (const b of readyTextBatch) {
        const res = await summarizeDigestItem({
          aiConfig,
          locale,
          source: opts,
          title: b.item.title,
          url: b.item.link,
          content: b.content,
          mentionPrefix,
        });
        if (!res.ok) {
          updateAiDigestSourceState(source.id, { lastError: res.error });
          return { posted, skipped, error: res.error };
        }
        if (opts.deletePrevious && lastMessageId) {
          await deletePreviousDigestMessage(client, { ...source, lastMessageId, lastMessageChannelId });
        }
        const sent = await ch.send({ content: res.message });
        lastMessageId = sent.id;
        lastMessageChannelId = ch.id;
        markAiDigestItemSeen(source.id, b.item.id, 'posted');
        posted++;
      }
    }
  }

  updateAiDigestSourceState(source.id, {
    lastItemId: items[0].id,
    lastMessageId,
    lastMessageChannelId,
    lastError: null,
  });
  return { posted, skipped };
}

export async function runAiDigestForGuild(
  client: Client,
  guildId: string
): Promise<{ checked: number; posted: number; errors: number }> {
  if (!isModuleAllowedForGuild(guildId, 'aiDigest')) {
    return { checked: 0, posted: 0, errors: 0 };
  }
  const settings = getGuildSettings(guildId);
  const sources = listGuildAiDigestSources(guildId).filter(s => s.enabled);
  let posted = 0;
  let errors = 0;
  for (const source of sources) {
    try {
      const res = await runAiDigestForSource(client, source, settings);
      posted += res.posted;
      if (res.error) errors++;
    } catch (err) {
      errors++;
      updateAiDigestSourceState(source.id, {
        lastError: err instanceof Error ? err.message : 'AI Digest fetch failed',
      });
    }
  }
  return { checked: sources.length, posted, errors };
}

export async function testSingleAiDigestSource(
  client: Client,
  source: AiDigestSourceRecord,
  sendToDiscord = false
): Promise<{
  ok: boolean;
  message: string;
  title?: string;
  url?: string;
  summary?: string;
  durationSec?: number;
  transcriptChars?: number;
  usedProvider?: string;
  usedMode?: 'transcript' | 'gemini_video';
  promptTokens?: number;
  outputTokens?: number;
}> {
  const settings = getGuildSettings(source.guildId);
  const items = await loadFeedItems(source);
  if (!items.length) {
    return { ok: false, message: 'No items found in feed.' };
  }
  const item = items[0];
  const locale = resolveDigestLocale(client, settings, source);
  const opts = resolveEffectiveDigestOptions(source, settings);
  const extracted = await extractItemContent(source, opts, settings, item, locale);

  const mentionPrefix = source.mentionRoleId ? `<@&${source.mentionRoleId}>` : '';

  if (extracted.status === 'gemini_video' && extracted.videoId) {
    const geminiVideoCfg = resolveGeminiVideoConfig(settings);
    if (!geminiVideoCfg) {
      return { ok: false, title: item.title, url: item.link, message: 'No Gemini API key available for Gemini Video URL mode.' };
    }
    const res = await summarizeYouTubeViaGeminiVideo({
      geminiConfig: geminiVideoCfg,
      locale,
      source: opts,
      videoId: extracted.videoId,
      title: item.title,
      url: item.link,
      mentionPrefix,
    });
    if (!res.ok) {
      return { ok: false, title: item.title, url: item.link, message: res.error };
    }
    if (sendToDiscord) {
      const ch = resolveTargetChannel(client, source.guildId, source.channelId);
      if (!ch) return { ok: false, message: 'No target channel configured.' };
      await ch.send({ content: res.message });
      return {
        ok: true,
        title: item.title,
        url: item.link,
        summary: res.message,
        usedProvider: `gemini (${res.model})`,
        usedMode: 'gemini_video',
        promptTokens: res.promptTokens,
        outputTokens: res.outputTokens,
        message: `Posted Gemini Video digest to #${ch.name}.`,
      };
    }
    return {
      ok: true,
      title: item.title,
      url: item.link,
      summary: res.message,
      usedProvider: `gemini (${res.model})`,
      usedMode: 'gemini_video',
      promptTokens: res.promptTokens,
      outputTokens: res.outputTokens,
      message: `Preview generated via Gemini Video URL (fps=${opts.videoFps}, ${res.promptTokens.toLocaleString()} in / ${res.outputTokens} out tokens).`,
    };
  }

  if (!extracted.content) {
    return {
      ok: false,
      title: item.title,
      url: item.link,
      durationSec: extracted.durationSec,
      message: extracted.reason || 'Could not extract text content from latest item.',
    };
  }

  const aiConfig = resolveAiDigestConfig(settings);
  if (!aiConfig) {
    return { ok: false, message: 'No AI API key configured (set guild key, shared AI key, or global bot key).' };
  }

  const summaryRes = await summarizeDigestItem({
    aiConfig,
    locale,
    source: opts,
    title: item.title,
    url: item.link,
    content: extracted.content,
    mentionPrefix,
  });
  if (!summaryRes.ok) {
    return { ok: false, title: item.title, url: item.link, message: summaryRes.error };
  }

  if (sendToDiscord) {
    const ch = resolveTargetChannel(client, source.guildId, source.channelId);
    if (!ch) {
      return { ok: false, message: 'No target channel configured.' };
    }
    await ch.send({ content: summaryRes.message });
    return {
      ok: true,
      title: item.title,
      url: item.link,
      summary: summaryRes.message,
      durationSec: extracted.durationSec,
      transcriptChars: extracted.content.length,
      usedProvider: aiConfig.provider,
      usedMode: 'transcript',
      message: `Posted test digest to #${ch.name}.`,
    };
  }

  return {
    ok: true,
    title: item.title,
    url: item.link,
    summary: summaryRes.message,
    durationSec: extracted.durationSec,
    transcriptChars: extracted.content.length,
    usedProvider: aiConfig.provider,
    usedMode: 'transcript',
    message: 'Preview generated successfully.',
  };
}

export async function processAiDigestTick(client: Client): Promise<void> {
  const rows = getDb()
    .prepare('SELECT guildId, aiDigestCheckInterval FROM guild_settings WHERE enableAiDigest = 1')
    .all() as Array<{ guildId: string; aiDigestCheckInterval: number }>;

  const now = Date.now();
  for (const row of rows) {
    if (!client.guilds.cache.has(row.guildId)) continue;
    if (!isModuleAllowedForGuild(row.guildId, 'aiDigest')) continue;

    // Enforce minimum 60 minutes (1 hour); default 1440 minutes (24 hours)
    const intervalMin = Math.max(60, Math.min(10080, Number(row.aiDigestCheckInterval) || 1440));
    const intervalMs = intervalMin * 60_000;
    const lastCheck = lastGuildDigestCheckMap.get(row.guildId) ?? 0;
    if (now - lastCheck < intervalMs) continue;

    lastGuildDigestCheckMap.set(row.guildId, now);
    await runAiDigestForGuild(client, row.guildId).catch(err => {
      console.error(`[AI DIGEST] Error checking guild ${row.guildId}:`, err);
    });
  }
}
