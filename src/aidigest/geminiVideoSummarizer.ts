// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler - Official Gemini API YouTube Video URL Summarizer
// Licensed under MIT License

import { getGlobalAiDigestConfig } from '../database/repositories/botSettingsRepo.js';
import { isGuildExplicitlyAllowlisted } from '../database/repositories/moduleAccessRepo.js';
import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import { isInVertexWhitelist } from '../database/repositories/vertexWhitelistRepo.js';
import type { Locale } from '../utils/i18n.js';
import {
  buildDigestSystemPrompt,
  clampDiscordMessage,
  DISCORD_DIGEST_MAX_CHARS,
  enforceWordLimit,
  type EffectiveDigestOptions,
} from './digestSummarizer.js';

export const DEFAULT_GEMINI_VIDEO_MODEL = 'gemini-2.5-flash';
export const DEFAULT_GEMINI_VIDEO_FPS = 0.05;

export interface ResolvedGeminiVideoKey {
  apiKey: string;
  model: string;
  source: 'guild_digest' | 'guild_shared' | 'global';
}

export function resolveGeminiVideoConfig(settings: GuildSettings): ResolvedGeminiVideoKey | null {
  const customGeminiModel =
    settings.aiDigestProvider === 'gemini' && settings.aiDigestModel?.trim()
      ? settings.aiDigestModel.trim()
      : '';

  if (settings.aiDigestProvider === 'gemini' && settings.aiDigestApiKey?.trim()) {
    return {
      apiKey: settings.aiDigestApiKey.trim(),
      model: customGeminiModel || DEFAULT_GEMINI_VIDEO_MODEL,
      source: 'guild_digest',
    };
  }

  const sharedKey =
    settings.steamNewsGeminiKey?.trim() ||
    (settings.aiProvider === 'gemini' ? settings.aiApiKey?.trim() : '');
  if (sharedKey) {
    return {
      apiKey: sharedKey,
      model: customGeminiModel || DEFAULT_GEMINI_VIDEO_MODEL,
      source: 'guild_shared',
    };
  }

  if (settings.aiDigestUseGlobalKey) {
    const global = getGlobalAiDigestConfig();
    const canUseGlobal =
      global.enabledForAllGuilds ||
      isGuildExplicitlyAllowlisted(settings.guildId, 'aiDigest') ||
      isInVertexWhitelist(settings.guildId);
    if (canUseGlobal && global.provider === 'gemini' && global.apiKey) {
      return {
        apiKey: global.apiKey,
        model: customGeminiModel || global.model || DEFAULT_GEMINI_VIDEO_MODEL,
        source: 'global',
      };
    }
  }

  return null;
}

const SOURCE_FOOTER_LABEL: Record<Locale, string> = {
  ru: 'Источник',
  en: 'Source',
  de: 'Quelle',
};

export async function summarizeYouTubeViaGeminiVideo(params: {
  geminiConfig: ResolvedGeminiVideoKey;
  locale: Locale;
  source: Pick<EffectiveDigestOptions, 'displayName' | 'topicPrompt' | 'maxOutputWords' | 'emojiMode' | 'videoFps'>;
  videoId: string;
  title: string;
  url: string;
  mentionPrefix?: string;
}): Promise<
  | { ok: true; message: string; body: string; promptTokens: number; outputTokens: number; model: string }
  | { ok: false; error: string }
> {
  const fps = Math.max(0.02, Math.min(1, Number(params.source.videoFps) || DEFAULT_GEMINI_VIDEO_FPS));
  const baseSystemPrompt = buildDigestSystemPrompt({
    locale: params.locale,
    maxOutputWords: params.source.maxOutputWords,
    emojiMode: params.source.emojiMode,
    topicPrompt: params.source.topicPrompt,
  });
  const systemPrompt = [
    baseSystemPrompt,
    'When reading a video with slides and accented speech, ALWAYS trust exact text written on slides over spoken audio for weapon names, item names, scenarios, numbers, dates, and promo codes.',
    'Do not confuse visually/phonetically similar names; carefully double-check each proper noun against the slides.',
  ].join('\n');

  const maxOutputTokens = Math.min(2048, Math.max(350, Math.round(params.source.maxOutputWords * 4)));
  const videoUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(params.videoId)}`;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.geminiConfig.model)}:generateContent?key=${encodeURIComponent(params.geminiConfig.apiKey)}`;

  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(120_000),
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [
          {
            role: 'user',
            parts: [
              {
                file_data: { file_uri: videoUrl, mime_type: 'video/mp4' },
                video_metadata: { fps },
              },
              {
                text: `Source channel: ${params.source.displayName}\nVideo title: ${params.title}\n\nProvide a concise, accurate, structured summary of all key news, announcements, dates, and promo codes from this video.`,
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens,
          mediaResolution: 'MEDIA_RESOLUTION_LOW',
        },
      }),
    });

    const rawText = await resp.text();
    let data: any = {};
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      // ignore non-JSON body
    }

    if (!resp.ok) {
      const apiMsg = data?.error?.message?.trim() || rawText.slice(0, 220);
      return { ok: false, error: `Gemini Video API error (${resp.status}): ${apiMsg}` };
    }

    const content = data?.candidates?.[0]?.content?.parts
      ?.map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
      .join('')
      .trim();

    if (!content) {
      return { ok: false, error: 'Gemini Video API returned an empty summary' };
    }

    const limitedBody = enforceWordLimit(content, params.source.maxOutputWords);
    const footerLabel = SOURCE_FOOTER_LABEL[params.locale] ?? 'Source';
    const safeTitle = params.title.replace(/[\[\]]/g, '').slice(0, 70);
    const footer = params.url ? `-# ${footerLabel}: [${safeTitle}](${params.url})` : `-# ${params.source.displayName}`;
    const prefix = params.mentionPrefix?.trim() ? `${params.mentionPrefix.trim()}\n` : '';
    const message = `${prefix}${clampDiscordMessage(limitedBody, footer, DISCORD_DIGEST_MAX_CHARS - prefix.length)}`;

    const promptTokens = Number(data?.usageMetadata?.promptTokenCount ?? 0);
    const outputTokens = Number(data?.usageMetadata?.candidatesTokenCount ?? 0);

    return {
      ok: true,
      message,
      body: limitedBody,
      promptTokens,
      outputTokens,
      model: params.geminiConfig.model,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `Gemini Video request failed: ${err.message}` : 'Gemini Video request failed',
    };
  }
}
