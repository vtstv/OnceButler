// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Steam News Synthetic Test & Preview Service
// Licensed under MIT License

import type { Client, TextChannel } from 'discord.js';
import { getGuildSettings } from '../database/repositories/settingsRepo.js';
import { getGuildSteamGames } from '../database/repositories/guildSteamGamesRepo.js';
import { replaceDatesWithTimestamps } from './dateParser.js';
import { translateAndSummarize } from './geminiService.js';
import { fetchSteamAppDetails } from './steamDetailsApi.js';
import {
  cleanSteamContent,
  fetchSteamNews,
  filterRaidZoneContent,
  isUpdateNews,
  shouldExcludeNews,
} from './steamNewsApi.js';
import { buildNewsMessages, sanitizeNewsDates } from './steamNewsService.js';
import { getGameConfig } from './types.js';

export interface SteamNewsPreviewInput {
  client: Client;
  guildId: string;
  appId: number;
  gameName?: string;
  mode?: 'localized' | 'original';
  channelId?: string | null;
  sendToDiscord?: boolean;
}

export interface SteamNewsPreviewResult {
  ok: boolean;
  error?: string;
  warning?: string;
  appId: number;
  gameName: string;
  mode: 'localized' | 'original';
  hasGeminiKey: boolean;
  usedGemini: boolean;
  matchedFilter: 'update' | 'fallback' | null;
  totalFetched: number;
  sourceTitle: string | null;
  sourceUrl: string | null;
  sourceDate: number | null;
  messages: string[];
  charCount: number;
  postedCount: number;
  postedChannelName: string | null;
}

const MAX_FALLBACK_PREVIEW_CHARS = 3500;

function truncateCleanly(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const cut = text.lastIndexOf('\n', maxChars);
  const idx = cut > maxChars * 0.5 ? cut : maxChars;
  return `${text.slice(0, idx).trim()}\n\n… *(truncated for preview)*`;
}

export async function previewSteamNewsForGuild(
  input: SteamNewsPreviewInput
): Promise<SteamNewsPreviewResult> {
  const settings = getGuildSettings(input.guildId);
  const guildGames = getGuildSteamGames(input.guildId);
  const configuredGame = guildGames.find(g => g.appId === input.appId);
  const effectiveMode: 'localized' | 'original' = input.mode ?? settings.steamNewsMode ?? 'localized';
  const hasGeminiKey = Boolean(settings.steamNewsGeminiKey?.trim());

  let gameName = input.gameName?.trim() || configuredGame?.gameName || '';
  if (!gameName) {
    const details = await fetchSteamAppDetails(input.appId);
    gameName = details?.name || `Steam App ${input.appId}`;
  }

  const config = getGameConfig(input.appId);
  const newsItems = await fetchSteamNews(config);
  if (newsItems.length === 0) {
    return {
      ok: false,
      error: `No Steam news items found for AppID ${input.appId}.`,
      appId: input.appId,
      gameName,
      mode: effectiveMode,
      hasGeminiKey,
      usedGemini: false,
      matchedFilter: null,
      totalFetched: 0,
      sourceTitle: null,
      sourceUrl: null,
      sourceDate: null,
      messages: [],
      charCount: 0,
      postedCount: 0,
      postedChannelName: null,
    };
  }

  const updateNews = newsItems.filter(item =>
    isUpdateNews(item, config) && !shouldExcludeNews(item, config)
  );
  const matchedFilter: 'update' | 'fallback' = updateNews.length > 0 ? 'update' : 'fallback';
  const item = updateNews.length > 0
    ? updateNews[0]
    : (newsItems.find(n => !shouldExcludeNews(n, config)) ?? newsItems[0]);

  const rawCleaned = cleanSteamContent(item.contents);
  const cleanedContent = input.appId === 2139460 ? filterRaidZoneContent(rawCleaned) : rawCleaned;
  const contentWithTimestamps = replaceDatesWithTimestamps(cleanedContent, item.date);

  let usedGemini = false;
  let warning: string | undefined;
  let formattedBody = truncateCleanly(contentWithTimestamps, MAX_FALLBACK_PREVIEW_CHARS);

  if (hasGeminiKey) {
    const translated = await translateAndSummarize(
      contentWithTimestamps,
      settings.steamNewsGeminiKey!,
      { ...item, appid: input.appId },
      gameName,
      undefined,
      effectiveMode
    );
    if (translated) {
      usedGemini = true;
      formattedBody = sanitizeNewsDates(translated, item.date);
    } else {
      warning = 'Gemini processing failed or timed out; showing deterministic Discord formatting fallback.';
    }
  } else {
    warning = effectiveMode === 'localized'
      ? 'No Gemini API key configured on this server (translation requires Gemini). Automatic Steam News posting is paused; showing deterministic Discord formatting of the original text.'
      : 'No Gemini API key configured on this server. Automatic Steam News posting is paused until a key is set; showing deterministic Discord formatting of the original text.';
  }

  const messages = buildNewsMessages(item, formattedBody, gameName);
  const charCount = messages.reduce((sum, m) => sum + m.length, 0);

  let postedCount = 0;
  let postedChannelName: string | null = null;

  if (input.sendToDiscord) {
    const targetChannelId = input.channelId || configuredGame?.channelId || settings.steamNewsChannelId;
    if (!targetChannelId) {
      return {
        ok: false,
        error: 'No target Discord channel selected or configured for Steam News.',
        warning,
        appId: input.appId,
        gameName,
        mode: effectiveMode,
        hasGeminiKey,
        usedGemini,
        matchedFilter,
        totalFetched: newsItems.length,
        sourceTitle: item.title,
        sourceUrl: item.url,
        sourceDate: item.date,
        messages,
        charCount,
        postedCount: 0,
        postedChannelName: null,
      };
    }

    const guild = input.client.guilds.cache.get(input.guildId);
    const ch = guild?.channels.cache.get(targetChannelId) as TextChannel | undefined;
    if (!ch || !ch.isTextBased()) {
      return {
        ok: false,
        error: 'Selected Discord channel was not found in this server.',
        warning,
        appId: input.appId,
        gameName,
        mode: effectiveMode,
        hasGeminiKey,
        usedGemini,
        matchedFilter,
        totalFetched: newsItems.length,
        sourceTitle: item.title,
        sourceUrl: item.url,
        sourceDate: item.date,
        messages,
        charCount,
        postedCount: 0,
        postedChannelName: null,
      };
    }

    for (const msg of messages) {
      await ch.send(msg);
      postedCount++;
    }
    postedChannelName = ch.name;
  }

  return {
    ok: true,
    warning,
    appId: input.appId,
    gameName,
    mode: effectiveMode,
    hasGeminiKey,
    usedGemini,
    matchedFilter,
    totalFetched: newsItems.length,
    sourceTitle: item.title,
    sourceUrl: item.url,
    sourceDate: item.date,
    messages,
    charCount,
    postedCount,
    postedChannelName,
  };
}
