// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler - Topic-Agnostic AI Digest Summarizer & Discord Formatter
// Licensed under MIT License

import { chat } from '../ai/aiService.js';
import type { AIProvider } from '../ai/types.js';
import { getGlobalAiDigestConfig } from '../database/repositories/botSettingsRepo.js';
import { isGuildExplicitlyAllowlisted } from '../database/repositories/moduleAccessRepo.js';
import { isInVertexWhitelist } from '../database/repositories/vertexWhitelistRepo.js';
import type { AiDigestEmojiMode, AiDigestSourceRecord } from '../database/repositories/aiDigestRepo.js';
import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import type { Locale } from '../utils/i18n.js';
import { truncateAtWord } from './transcriptFetcher.js';

export const DISCORD_DIGEST_MAX_CHARS = 1900;

export interface ResolvedDigestAiConfig {
  provider: AIProvider;
  apiKey: string;
  accountId?: string;
  model?: string;
  source: 'guild_digest' | 'guild_shared' | 'global';
}

export function resolveAiDigestConfig(settings: GuildSettings): ResolvedDigestAiConfig | null {
  const provider = settings.aiDigestProvider ?? 'gemini';

  // 1. Dedicated AI Digest key for this guild
  if (settings.aiDigestApiKey?.trim()) {
    if (provider === 'cloudflare' && !(settings.aiDigestAccountId?.trim() || settings.aiAccountId?.trim())) {
      return null;
    }
    return {
      provider,
      apiKey: settings.aiDigestApiKey.trim(),
      accountId: settings.aiDigestAccountId?.trim() || settings.aiAccountId?.trim() || undefined,
      model: settings.aiDigestModel?.trim() || undefined,
      source: 'guild_digest',
    };
  }

  // 2. Shared guild key for the chosen provider (from AI Chat or Steam News settings)
  if (provider === 'gemini') {
    const key = settings.steamNewsGeminiKey?.trim()
      || (settings.aiProvider === 'gemini' ? settings.aiApiKey?.trim() : '');
    if (key) {
      return {
        provider: 'gemini',
        apiKey: key,
        model: settings.aiDigestModel?.trim() || undefined,
        source: 'guild_shared',
      };
    }
  } else if (provider === 'tokenharbor') {
    const key = settings.steamNewsTokenHarborKey?.trim()
      || (settings.aiProvider === 'tokenharbor' ? settings.aiApiKey?.trim() : '');
    if (key) {
      return {
        provider: 'tokenharbor',
        apiKey: key,
        model: settings.aiDigestModel?.trim() || settings.steamNewsTokenHarborModel?.trim() || undefined,
        source: 'guild_shared',
      };
    }
  } else if (provider === 'cloudflare') {
    const key = settings.aiProvider === 'cloudflare' ? settings.aiApiKey?.trim() : '';
    const acct = settings.aiDigestAccountId?.trim() || settings.aiAccountId?.trim() || '';
    if (key && acct) {
      return {
        provider: 'cloudflare',
        apiKey: key,
        accountId: acct,
        model: settings.aiDigestModel?.trim() || undefined,
        source: 'guild_shared',
      };
    }
  }

  // 3. Global bot admin fallback (for trusted/allowlisted guilds, or all guilds if enabled globally)
  if (settings.aiDigestUseGlobalKey) {
    const global = getGlobalAiDigestConfig();
    const canUseGlobal =
      global.enabledForAllGuilds ||
      isGuildExplicitlyAllowlisted(settings.guildId, 'aiDigest') ||
      isInVertexWhitelist(settings.guildId);
    if (canUseGlobal && global.apiKey) {
      if (global.provider === 'cloudflare' && !global.accountId) return null;
      return {
        provider: global.provider,
        apiKey: global.apiKey,
        accountId: global.accountId || undefined,
        model: global.model || undefined,
        source: 'global',
      };
    }
  }

  return null;
}

const LANG_LABEL: Record<Locale, string> = {
  ru: 'Russian',
  en: 'English',
  de: 'German',
};

const SOURCE_FOOTER_LABEL: Record<Locale, string> = {
  ru: 'Источник',
  en: 'Source',
  de: 'Quelle',
};

export function clampDiscordMessage(text: string, footer: string, maxChars = DISCORD_DIGEST_MAX_CHARS): string {
  const cleanFooter = footer.trim();
  const suffix = cleanFooter ? `\n\n${cleanFooter}` : '';
  const budget = Math.max(200, maxChars - suffix.length);
  const body = text.trim();
  if (body.length <= budget) {
    return `${body}${suffix}`;
  }
  const clipped = truncateAtWord(body, budget - 3).replace(/[,:;—–-]+$/, '').trim();
  return `${clipped}...${suffix}`;
}

export interface EffectiveDigestOptions {
  displayName: string;
  topicPrompt: string | null;
  maxInputChars: number;
  maxOutputWords: number;
  maxVideoDurationMinutes: number;
  minAgeMinutes: number;
  postMode: 'per_item' | 'digest';
  deletePrevious: boolean;
  emojiMode: AiDigestEmojiMode;
  youtubeMode: 'transcript' | 'gemini_video' | 'auto';
  videoFps: number;
}

export function resolveEffectiveDigestOptions(
  source: AiDigestSourceRecord,
  settings: GuildSettings
): EffectiveDigestOptions {
  return {
    displayName: source.displayName,
    topicPrompt: source.topicPrompt,
    maxInputChars: source.maxInputChars ?? settings.aiDigestMaxInputChars ?? 65000,
    maxOutputWords: source.maxOutputWords ?? settings.aiDigestMaxOutputWords ?? 250,
    maxVideoDurationMinutes: source.maxVideoDurationMinutes ?? settings.aiDigestMaxVideoMinutes ?? 100,
    minAgeMinutes: source.minAgeMinutes ?? settings.aiDigestMinAgeMinutes ?? 20,
    postMode: source.postMode ?? settings.aiDigestPostMode ?? 'per_item',
    deletePrevious: source.deletePrevious ?? settings.aiDigestDeletePrevious ?? false,
    emojiMode: source.emojiMode ?? settings.aiDigestEmojiMode ?? 'minimal',
    youtubeMode: source.youtubeMode ?? settings.aiDigestYoutubeMode ?? 'transcript',
    videoFps: Math.max(0.02, Math.min(1, source.videoFps ?? settings.aiDigestVideoFps ?? 0.05)),
  };
}

const MARKDOWN_NOISE_RE = /^(?:#{1,6}|>+|-+|\*+|•|—|–|-#|```|\|)$/;

export function enforceWordLimit(text: string, maxWords: number): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  const tokens = trimmed.match(/\S+|\s+/g) ?? [];
  let wordCount = 0;
  let cutIndex = trimmed.length;
  let pos = 0;

  for (const tok of tokens) {
    if (!/^\s+$/.test(tok)) {
      const bare = tok.replace(/^[`"'(*_[\]()]+|[`"'.,:;!?*_[\]()]+$/g, '');
      const isMarkdownOnly = MARKDOWN_NOISE_RE.test(tok) || (!bare && !/[\p{L}\p{N}]/u.test(tok));
      if (!isMarkdownOnly) {
        wordCount++;
        if (wordCount > maxWords) {
          cutIndex = pos;
          break;
        }
      }
    }
    pos += tok.length;
  }

  if (wordCount <= maxWords) return trimmed;
  return `${trimmed.slice(0, cutIndex).replace(/[,:;—–-]+$/, '').trim()}...`;
}

function emojiRule(mode: AiDigestEmojiMode): string {
  if (mode === 'none') return 'Do NOT use any emojis.';
  if (mode === 'normal') return 'Use emojis sparingly for readability (up to 6 total).';
  return 'Avoid emoji spam (0 to 2 emojis maximum across the entire message).';
}

export function buildDigestSystemPrompt(params: {
  locale: Locale;
  maxOutputWords: number;
  emojiMode: AiDigestEmojiMode;
  topicPrompt?: string | null;
  isMultiItem?: boolean;
}): string {
  const targetLang = LANG_LABEL[params.locale] ?? 'Russian';
  const charBudget = Math.min(1650, Math.max(300, params.maxOutputWords * 9));
  const custom = params.topicPrompt?.trim();
  return [
    `You are a concise Discord news digest editor. Write the summary strictly in ${targetLang}.`,
    `Strict length limit: at most ${params.maxOutputWords} words and strictly under ${charBudget} characters.`,
    'Format with clean Discord Markdown (## title, ### sections, - bullets, **bold**, > callout for promo codes or key takeaway).',
    'Do NOT include a source footer link (it will be appended automatically).',
    emojiRule(params.emojiMode),
    'Focus on facts, dates, concrete numbers, names, promo codes, mechanics, and key announcements. Skip greetings, filler, sponsor reads, and chat chatter.',
    'Do not hallucinate or invent details absent from the source text.',
    params.isMultiItem ? 'Group all items into a single compact digest separated by short ### headings.' : '',
    custom ? `Additional channel/topic instructions:\n${custom}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function summarizeDigestItem(params: {
  aiConfig: ResolvedDigestAiConfig;
  locale: Locale;
  source: Pick<EffectiveDigestOptions, 'displayName' | 'topicPrompt' | 'maxInputChars' | 'maxOutputWords' | 'emojiMode'>;
  title: string;
  url: string;
  content: string;
  mentionPrefix?: string;
}): Promise<{ ok: true; message: string; body: string } | { ok: false; error: string }> {
  const inputText = truncateAtWord(params.content.trim(), params.source.maxInputChars);
  if (!inputText) {
    return { ok: false, error: 'Empty input content' };
  }

  const systemPrompt = buildDigestSystemPrompt({
    locale: params.locale,
    maxOutputWords: params.source.maxOutputWords,
    emojiMode: params.source.emojiMode,
    topicPrompt: params.source.topicPrompt,
  });

  const maxTokens = Math.min(1800, Math.max(250, Math.round(params.source.maxOutputWords * 3.5)));
  const prompt = `Source channel: ${params.source.displayName}\nTitle: ${params.title}\n\nContent:\n${inputText}`;

  const res = await chat(
    {
      provider: params.aiConfig.provider,
      apiKey: params.aiConfig.apiKey,
      accountId: params.aiConfig.accountId,
      model: params.aiConfig.model,
    },
    {
      systemPrompt,
      prompt,
      maxTokens,
      temperature: 0.3,
    }
  );

  if (!res.success || !res.content?.trim()) {
    return { ok: false, error: res.error || 'AI provider returned an empty response' };
  }

  const limitedBody = enforceWordLimit(res.content.trim(), params.source.maxOutputWords);
  const footerLabel = SOURCE_FOOTER_LABEL[params.locale] ?? 'Source';
  const safeTitle = params.title.replace(/[\[\]]/g, '').slice(0, 70);
  const footer = params.url ? `-# ${footerLabel}: [${safeTitle}](${params.url})` : `-# ${params.source.displayName}`;
  const prefix = params.mentionPrefix?.trim() ? `${params.mentionPrefix.trim()}\n` : '';
  const message = `${prefix}${clampDiscordMessage(limitedBody, footer, DISCORD_DIGEST_MAX_CHARS - prefix.length)}`;

  return { ok: true, message, body: limitedBody };
}

export async function summarizeDigestBatch(params: {
  aiConfig: ResolvedDigestAiConfig;
  locale: Locale;
  source: Pick<EffectiveDigestOptions, 'displayName' | 'topicPrompt' | 'maxInputChars' | 'maxOutputWords' | 'emojiMode'>;
  items: Array<{ title: string; url: string; content: string }>;
  mentionPrefix?: string;
}): Promise<{ ok: true; message: string; body: string } | { ok: false; error: string }> {
  if (params.items.length === 1) {
    return summarizeDigestItem({
      ...params,
      title: params.items[0].title,
      url: params.items[0].url,
      content: params.items[0].content,
    });
  }

  const perItemCap = Math.max(800, Math.floor(params.source.maxInputChars / params.items.length));
  const combined = params.items
    .map((item, i) => `### Item ${i + 1}: ${item.title}\n${truncateAtWord(item.content.trim(), perItemCap)}`)
    .join('\n\n');

  const systemPrompt = buildDigestSystemPrompt({
    locale: params.locale,
    maxOutputWords: params.source.maxOutputWords,
    emojiMode: params.source.emojiMode,
    topicPrompt: params.source.topicPrompt,
    isMultiItem: true,
  });

  const maxTokens = Math.min(2000, Math.max(300, Math.round(params.source.maxOutputWords * 3.8)));
  const res = await chat(
    {
      provider: params.aiConfig.provider,
      apiKey: params.aiConfig.apiKey,
      accountId: params.aiConfig.accountId,
      model: params.aiConfig.model,
    },
    {
      systemPrompt,
      prompt: `Source channel: ${params.source.displayName}\nItems count: ${params.items.length}\n\n${combined}`,
      maxTokens,
      temperature: 0.3,
    }
  );

  if (!res.success || !res.content?.trim()) {
    return { ok: false, error: res.error || 'AI provider returned an empty response' };
  }

  const limitedBody = enforceWordLimit(res.content.trim(), params.source.maxOutputWords);
  const footerLabel = SOURCE_FOOTER_LABEL[params.locale] ?? 'Source';
  const links = params.items
    .filter(i => i.url)
    .slice(0, 4)
    .map((i, idx) => `[#${idx + 1}](${i.url})`)
    .join(' · ');
  const footer = `-# ${footerLabel}: ${params.source.displayName}${links ? ` — ${links}` : ''}`;
  const prefix = params.mentionPrefix?.trim() ? `${params.mentionPrefix.trim()}\n` : '';
  const message = `${prefix}${clampDiscordMessage(limitedBody, footer, DISCORD_DIGEST_MAX_CHARS - prefix.length)}`;

  return { ok: true, message, body: limitedBody };
}
