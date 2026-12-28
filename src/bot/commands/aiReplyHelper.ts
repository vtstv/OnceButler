// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - AI Reply Chain & Vision Helper
// Licensed under MIT License

import type { Message } from 'discord.js';
import {
  AI_CONFIG,
  chat,
  createMediaBudget,
  downloadCandidatesWithinBudget,
  extractImageCandidatesFromMessage,
  extractTextFromMessage,
  formatMediaWarning,
  type AIConfig,
  type AIResponse,
  type ChatImage,
  type ChatMessage,
  type MediaBudget,
} from '../../ai/index.js';

export interface ReplyChainContext {
  prompt: string;
  history: ChatMessage[];
  images: ChatImage[];
  budget: MediaBudget;
  hasAnyText: boolean;
}

export function stripLeadingAiPrefix(content: string): string {
  const match = content.match(/^\s*\/ai(?:\s+([\s\S]*))?$/i);
  return match ? (match[1] ?? '').trim() : content.trim();
}

export function getVisionUnsupportedNotice(lang: string, hasTextFallback: boolean): string {
  const code = lang.toLowerCase().slice(0, 2);
  if (hasTextFallback) {
    if (code === 'ru') return '⚠️ Текущая модель не поддерживает изображения — отвечаю только по тексту.';
    if (code === 'de') return '⚠️ Das aktuelle Modell unterstützt keine Bilder — ich antworte nur anhand des Textes.';
    return '⚠️ The current model does not support images — answering based on text only.';
  }
  if (code === 'ru') {
    return '⚠️ Текущая модель не поддерживает изображения. Выберите vision-модель (например, Gemini или deepseek-v4.1-flash:free) в настройках AI.';
  }
  if (code === 'de') {
    return '⚠️ Das aktuelle Modell unterstützt keine Bilder. Bitte wähle in den AI-Einstellungen ein Vision-Modell (z. B. Gemini oder deepseek-v4.1-flash:free).';
  }
  return '⚠️ The current model does not support images. Ask a server admin to pick a vision model (e.g. Gemini or deepseek-v4.1-flash:free) in AI settings.';
}

export function getEmptyQuotedNotice(lang: string): string {
  const code = lang.toLowerCase().slice(0, 2);
  if (code === 'ru') return '❌ В сообщении нет читаемого текста или поддерживаемых изображений.';
  if (code === 'de') return '❌ Die Nachricht enthält keinen lesbaren Text und keine unterstützten Bilder.';
  return '❌ Quoted message has no readable text or supported images.';
}

async function safeFetchReferenced(message: Message): Promise<Message | null> {
  if (!message.reference?.messageId) return null;
  try {
    return await message.fetchReference();
  } catch {
    return null;
  }
}

export async function collectReplyChain(
  currentMessage: Message,
  botUserId: string,
  maxHistoryMessages = AI_CONFIG.maxHistoryMessages
): Promise<Message[]> {
  const chain: Message[] = [];
  let cursor = await safeFetchReferenced(currentMessage);
  const seen = new Set<string>([currentMessage.id]);

  while (cursor && chain.length < maxHistoryMessages) {
    if (seen.has(cursor.id)) break;
    seen.add(cursor.id);
    chain.push(cursor);
    if (!cursor.reference?.messageId) break;
    cursor = await safeFetchReferenced(cursor);
  }

  return chain;
}

export async function buildReplyChainContext(
  currentMessage: Message,
  extraPrompt: string,
  botUserId: string,
  maxMediaSizeMb: number,
  isDirectContinuation: boolean
): Promise<ReplyChainContext> {
  const budget = createMediaBudget(maxMediaSizeMb, AI_CONFIG.maxImagesPerRequest);
  const chain = await collectReplyChain(currentMessage, botUserId, AI_CONFIG.maxHistoryMessages);

  // Download images newest-first so the current and directly quoted images get priority within the budget.
  const currentCandidates = extractImageCandidatesFromMessage(currentMessage);
  const currentImages = currentCandidates.length
    ? await downloadCandidatesWithinBudget(currentCandidates, budget)
    : [];

  const chainImagesById = new Map<string, ChatImage[]>();
  for (const msg of chain) {
    const candidates = extractImageCandidatesFromMessage(msg);
    if (candidates.length === 0) continue;
    const imgs = await downloadCandidatesWithinBudget(candidates, budget);
    if (imgs.length > 0) {
      chainImagesById.set(msg.id, imgs);
    }
  }

  // Direct /ai reply to an arbitrary (non-bot) message: fold the quoted message into the prompt itself.
  if (!isDirectContinuation && chain.length === 1 && chain[0].author.id !== botUserId) {
    const quoted = chain[0];
    const quotedText = extractTextFromMessage(quoted);
    const quotedImages = chainImagesById.get(quoted.id) ?? [];
    const allImages = [...currentImages, ...quotedImages];

    let prompt = '';
    if (quotedText && extraPrompt) {
      prompt = `${extraPrompt}\n\nQuoted message:\n${quotedText}`;
    } else if (quotedText) {
      prompt = quotedText;
    } else if (extraPrompt) {
      prompt = extraPrompt;
    }

    return {
      prompt,
      history: [],
      images: allImages,
      budget,
      hasAnyText: prompt.trim().length > 0,
    };
  }

  // Multi-turn chain (replying to bot's AI message or deeper thread): preserve chronological history.
  const chronological = [...chain].reverse();
  const history: ChatMessage[] = [];
  let hasPriorText = false;

  for (const msg of chronological) {
    const isBot = msg.author.id === botUserId;
    const rawText = extractTextFromMessage(msg);
    const content = isBot ? rawText : stripLeadingAiPrefix(rawText);
    const images = chainImagesById.get(msg.id);

    if (!content && (!images || images.length === 0)) continue;
    if (content) hasPriorText = true;

    history.push({
      role: isBot ? 'assistant' : 'user',
      content,
      images,
    });
  }

  const prompt = extraPrompt.trim();
  return {
    prompt,
    history,
    images: currentImages,
    budget,
    hasAnyText: prompt.length > 0 || hasPriorText,
  };
}

export interface VisionAwareResult {
  response: AIResponse | null;
  prefixNotice: string | null;
  directError?: string;
}

export async function runChatWithVisionFallback(
  config: AIConfig,
  request: {
    prompt: string;
    systemPrompt: string;
    maxTokens: number;
    images: ChatImage[];
    history: ChatMessage[];
  },
  lang: string,
  budget?: MediaBudget
): Promise<VisionAwareResult> {
  const mediaNotice = budget ? formatMediaWarning(budget, lang) : null;
  const hasImages = request.images.length > 0 || request.history.some((m) => m.images?.length);
  const promptText = request.prompt.trim();
  const hasText = promptText.length > 0 || request.history.some((m) => m.content.trim().length > 0);

  const primary = await chat(config, {
    prompt: promptText || (hasImages ? 'Describe the attached image.' : ''),
    systemPrompt: request.systemPrompt,
    maxTokens: request.maxTokens,
    images: request.images.length > 0 ? request.images : undefined,
    history: request.history.length > 0 ? request.history : undefined,
  });

  if (primary.errorCode === 'VISION_NOT_SUPPORTED') {
    if (!hasText) {
      return {
        response: null,
        prefixNotice: null,
        directError: getVisionUnsupportedNotice(lang, false),
      };
    }

    const strippedHistory = request.history
      .filter((m) => m.content.trim().length > 0)
      .map(({ role, content }) => ({ role, content }));

    const fallback = await chat(config, {
      prompt: promptText,
      systemPrompt: request.systemPrompt,
      maxTokens: request.maxTokens,
      history: strippedHistory.length > 0 ? strippedHistory : undefined,
    });

    const parts = [getVisionUnsupportedNotice(lang, true), mediaNotice].filter(Boolean);
    return {
      response: fallback,
      prefixNotice: parts.join('\n'),
    };
  }

  return {
    response: primary,
    prefixNotice: mediaNotice,
  };
}
