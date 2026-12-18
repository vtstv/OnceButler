// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Steam News Synthetic Test & Preview Service
// Licensed under MIT License

import type { Client, TextChannel } from 'discord.js';
import { getGuildSettings } from '../database/repositories/settingsRepo.js';
import { getGuildSteamGames } from '../database/repositories/guildSteamGamesRepo.js';
import { replaceDatesWithTimestamps } from './dateParser.js';
import { translateAndSummarize } from './geminiService.js';
import { translateAndSummarizeWithTokenHarbor } from './tokenHarborNews.js';
import { resolveTokenHarborModel } from '../ai/tokenHarborProvider.js';
import { getSelectedSteamNewsModel } from '../database/repositories/botSettingsRepo.js';
import { fetchSteamAppDetails } from './steamDetailsApi.js';
import {
  cleanSteamContent,
  classifySteamNews,
  fetchSteamNews,
  filterRaidZoneContent,
  matchesNewsCategories,
  shouldExcludeNews,
} from './steamNewsApi.js';
import { buildNewsMessages, formatOriginalNewsBody, sanitizeNewsDates } from './steamNewsService.js';
import { getGameConfig, normalizeSteamNewsCategories, type SteamNewsCategory } from './types.js';

export interface SteamNewsPreviewInput {
  client: Client;
  guildId: string;
  appId: number;
  gameName?: string;
  mode?: 'localized' | 'original';
  useAi?: boolean;
  aiProvider?: 'gemini' | 'tokenharbor';
  tokenHarborModel?: string;
  categories?: SteamNewsCategory[];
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
  useAi: boolean;
  aiProvider: 'gemini' | 'tokenharbor';
  aiModel: string;
  categories: SteamNewsCategory[];
  category: SteamNewsCategory | null;
  hasGeminiKey: boolean;
  hasTokenHarborKey: boolean;
  usedGemini: boolean;
  usedAi: boolean;
  usedProvider: 'gemini' | 'tokenharbor' | null;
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

export async function previewSteamNewsForGuild(
  input: SteamNewsPreviewInput
): Promise<SteamNewsPreviewResult> {
  const settings = getGuildSettings(input.guildId);
  const guildGames = getGuildSteamGames(input.guildId);
  const configuredGame = guildGames.find(g => g.appId === input.appId);
  const effectiveMode: 'localized' | 'original' = input.mode ?? settings.steamNewsMode ?? 'localized';
  const effectiveUseAi = input.useAi ?? (settings.steamNewsUseAi !== false);
  const effectiveProvider: 'gemini' | 'tokenharbor' =
    input.aiProvider ?? (settings.steamNewsAiProvider === 'tokenharbor' ? 'tokenharbor' : 'gemini');
  const effectiveModel =
    effectiveProvider === 'tokenharbor'
      ? resolveTokenHarborModel(input.tokenHarborModel ?? settings.steamNewsTokenHarborModel)
      : getSelectedSteamNewsModel();
  const effectiveCategories = normalizeSteamNewsCategories(input.categories ?? settings.steamNewsCategories);
  const hasGeminiKey = Boolean(settings.steamNewsGeminiKey?.trim());
  const hasTokenHarborKey = Boolean(settings.steamNewsTokenHarborKey?.trim());
  const hasActiveKey = effectiveProvider === 'tokenharbor' ? hasTokenHarborKey : hasGeminiKey;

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
      useAi: effectiveUseAi,
      aiProvider: effectiveProvider,
      aiModel: effectiveModel,
      categories: effectiveCategories,
      category: null,
      hasGeminiKey,
      hasTokenHarborKey,
      usedGemini: false,
      usedAi: false,
      usedProvider: null,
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

  const sortedNews = [...newsItems].sort((a, b) => b.date - a.date);
  const matchedNews = sortedNews.filter(item => {
    if (input.appId === 2139460 && !effectiveCategories.includes('announcements') && shouldExcludeNews(item, config)) {
      return false;
    }
    return matchesNewsCategories(item, effectiveCategories);
  });
  const matchedFilter: 'update' | 'fallback' = matchedNews.length > 0 ? 'update' : 'fallback';
  const item = matchedNews.length > 0
    ? matchedNews[0]
    : (sortedNews.find(n => !shouldExcludeNews(n, config)) ?? sortedNews[0]);
  const itemCategory = classifySteamNews(item);

  const rawCleaned = cleanSteamContent(item.contents);
  const cleanedContent = input.appId === 2139460 ? filterRaidZoneContent(rawCleaned) : rawCleaned;
  const contentWithTimestamps = replaceDatesWithTimestamps(cleanedContent, item.date);

  let usedGemini = false;
  let usedAi = false;
  let usedProvider: 'gemini' | 'tokenharbor' | null = null;
  let warning: string | undefined;
  let formattedBody = formatOriginalNewsBody(contentWithTimestamps);

  if (effectiveUseAi && hasActiveKey) {
    const translated = effectiveProvider === 'tokenharbor'
      ? await translateAndSummarizeWithTokenHarbor(
          contentWithTimestamps,
          settings.steamNewsTokenHarborKey!,
          { ...item, appid: input.appId },
          gameName,
          effectiveModel,
          effectiveMode
        )
      : await translateAndSummarize(
          contentWithTimestamps,
          settings.steamNewsGeminiKey!,
          { ...item, appid: input.appId },
          gameName,
          undefined,
          effectiveMode
        );
    if (translated) {
      usedAi = true;
      usedProvider = effectiveProvider;
      usedGemini = effectiveProvider === 'gemini';
      formattedBody = sanitizeNewsDates(translated, item.date);
    } else {
      const providerLabel = effectiveProvider === 'tokenharbor' ? 'Token Harbor' : 'Gemini';
      warning = `${providerLabel} processing failed or timed out; showing deterministic Discord formatting fallback.`;
    }
  } else if (effectiveUseAi && effectiveMode === 'localized') {
    const providerLabel = effectiveProvider === 'tokenharbor' ? 'Token Harbor' : 'Gemini';
    warning = `No ${providerLabel} API key configured on this server (translation requires ${providerLabel}). Showing deterministic Discord formatting of the original text.`;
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
        useAi: effectiveUseAi,
        aiProvider: effectiveProvider,
        aiModel: effectiveModel,
        categories: effectiveCategories,
        category: itemCategory,
        hasGeminiKey,
        hasTokenHarborKey,
        usedGemini,
        usedAi,
        usedProvider,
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
        useAi: effectiveUseAi,
        aiProvider: effectiveProvider,
        aiModel: effectiveModel,
        categories: effectiveCategories,
        category: itemCategory,
        hasGeminiKey,
        hasTokenHarborKey,
        usedGemini,
        usedAi,
        usedProvider,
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
    useAi: effectiveUseAi,
    aiProvider: effectiveProvider,
    aiModel: effectiveModel,
    categories: effectiveCategories,
    category: itemCategory,
    hasGeminiKey,
    hasTokenHarborKey,
    usedGemini,
    usedAi,
    usedProvider,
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
