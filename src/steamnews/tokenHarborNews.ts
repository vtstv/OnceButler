// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Token Harbor adapter for Steam News
// Licensed under MIT License

import { tokenHarborChat, resolveTokenHarborModel } from '../ai/tokenHarborProvider.js';
import { buildNewsPrompt } from './geminiService.js';
import type { SteamNewsItem } from './types.js';

export async function translateAndSummarizeWithTokenHarbor(
  content: string,
  apiKey: string,
  newsItem?: SteamNewsItem | { date?: number; appid?: number },
  gameName?: string,
  customModel?: string | null,
  mode: 'localized' | 'original' = 'localized'
): Promise<string | null> {
  const publishTimestamp = newsItem?.date ?? Math.floor(Date.now() / 1000);
  const appId = (newsItem as { appid?: number } | undefined)?.appid ?? 2139460;
  const prompt = buildNewsPrompt(content, publishTimestamp, appId, gameName ?? 'Once Human', mode);
  const model = resolveTokenHarborModel(customModel);

  const res = await tokenHarborChat(
    apiKey,
    {
      prompt,
      maxTokens: 2500,
      temperature: 0.2,
    },
    model,
    30000
  );

  if (res.success && res.content) {
    console.log(`[STEAM NEWS] Successfully processed news via Token Harbor (${model})`);
    return res.content.trim();
  }

  console.warn(`[STEAM NEWS] Token Harbor (${model}) failed: ${res.error ?? 'unknown error'}`);
  return null;
}
