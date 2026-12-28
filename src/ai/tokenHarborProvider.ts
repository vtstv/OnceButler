// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Token Harbor AI Provider (OpenAI-compatible)
// Licensed under MIT License

import { createHash } from 'node:crypto';
import {
  AI_CONFIG,
  DEFAULT_MODELS,
  LANGUAGE_CODES,
  TOKEN_HARBOR_FREE_MODELS,
  type AIResponse,
  type ChatImage,
  type ChatRequest,
  type TokenHarborModelInfo,
  type TranslationRequest,
} from './types.js';

type OpenAIContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

type OpenAIMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string | OpenAIContentPart[];
};

function buildOpenAIContent(text: string, images?: ChatImage[]): string | OpenAIContentPart[] {
  if (!images || images.length === 0) {
    return text;
  }
  const parts: OpenAIContentPart[] = [];
  if (text.trim()) {
    parts.push({ type: 'text', text });
  }
  for (const img of images) {
    parts.push({
      type: 'image_url',
      image_url: { url: `data:${img.mimeType};base64,${img.base64}` },
    });
  }
  if (parts.length === 0) {
    parts.push({ type: 'text', text: 'Describe the attached image.' });
  }
  return parts;
}

function isTokenHarborVisionRejection(status: number, message: string, hasImages: boolean): boolean {
  if (!hasImages) return false;
  if (status !== 400 && status !== 422) return false;
  const lower = message.toLowerCase();
  return (
    lower.includes('rejected this request as invalid') ||
    lower.includes('image') ||
    lower.includes('vision') ||
    lower.includes('multimodal') ||
    lower.includes('modality') ||
    lower.includes('unsupported') ||
    lower.includes('content must be a string')
  );
}

export const TOKEN_HARBOR_API_BASE = 'https://tokenharbor.ai/v1';

interface OpenAIChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
      reasoning_content?: string | null;
    };
    finish_reason?: string | null;
  }>;
  usage?: {
    total_tokens?: number;
  };
  error?: {
    message?: string;
    type?: string;
    code?: string;
  };
}

interface TokenHarborModelsApiEntry {
  id?: string;
  label?: string;
  blurb?: string;
  context_length?: number;
  pricing?: {
    input_usd_per_1m?: number;
    output_usd_per_1m?: number;
  };
}

interface TokenHarborModelsApiResponse {
  data?: TokenHarborModelsApiEntry[];
}

interface ModelsCacheEntry {
  models: TokenHarborModelInfo[];
  timestamp: number;
}

const MODELS_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const MODELS_CACHE_MAX_ENTRIES = 50;
const modelsCache = new Map<string, ModelsCacheEntry>();

function hashKeyForCache(apiKey: string): string {
  return createHash('sha256').update(apiKey.trim()).digest('hex').slice(0, 16);
}

function storeModelsCache(cacheKey: string, models: TokenHarborModelInfo[]): void {
  if (modelsCache.size >= MODELS_CACHE_MAX_ENTRIES) {
    const oldestKey = modelsCache.keys().next().value;
    if (oldestKey) modelsCache.delete(oldestKey);
  }
  modelsCache.set(cacheKey, { models, timestamp: Date.now() });
}

export function resolveTokenHarborModel(model?: string | null): string {
  const trimmed = model?.trim();
  return trimmed ? trimmed : DEFAULT_MODELS.tokenharbor;
}

export async function tokenHarborChat(
  apiKey: string,
  request: ChatRequest,
  model?: string | null,
  timeoutMs = 25000
): Promise<AIResponse> {
  const resolvedModel = resolveTokenHarborModel(model);
  const url = `${TOKEN_HARBOR_API_BASE}/chat/completions`;

  try {
    const hasImages = Boolean(request.images?.length || request.history?.some((m) => m.images?.length));
    const messages: OpenAIMessage[] = [];
    if (request.systemPrompt) {
      messages.push({ role: 'system', content: request.systemPrompt });
    }
    for (const msg of request.history ?? []) {
      messages.push({
        role: msg.role,
        content: buildOpenAIContent(msg.content, msg.images),
      });
    }
    messages.push({ role: 'user', content: buildOpenAIContent(request.prompt, request.images) });

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey.trim()}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        model: resolvedModel,
        messages,
        max_tokens: request.maxTokens ?? AI_CONFIG.maxTokens,
        temperature: request.temperature ?? AI_CONFIG.temperature,
      }),
    });

    const rawText = await response.text();
    let data: OpenAIChatCompletionResponse = {};
    try {
      data = rawText ? (JSON.parse(rawText) as OpenAIChatCompletionResponse) : {};
    } catch {
      // Non-JSON upstream error body
    }

    if (!response.ok) {
      const apiMsg = data.error?.message?.trim();
      const errorMsg = apiMsg ? `Token Harbor error (${response.status}): ${apiMsg}` : `Token Harbor API error: ${response.status}`;
      console.error(`[TOKEN HARBOR] ${resolvedModel} HTTP ${response.status}:`, apiMsg ?? rawText.slice(0, 200));
      if (isTokenHarborVisionRejection(response.status, apiMsg ?? rawText, hasImages)) {
        return {
          success: false,
          error: `Model ${resolvedModel} does not support images.`,
          errorCode: 'VISION_NOT_SUPPORTED',
          provider: 'tokenharbor',
        };
      }
      return {
        success: false,
        error: errorMsg,
        errorCode: 'API_ERROR',
        provider: 'tokenharbor',
      };
    }

    if (data.error) {
      const errorMsg = data.error.message ?? 'Unknown Token Harbor error';
      console.error(`[TOKEN HARBOR] ${resolvedModel} error:`, errorMsg);
      return {
        success: false,
        error: errorMsg,
        provider: 'tokenharbor',
      };
    }

    const text = data.choices?.[0]?.message?.content?.trim();
    if (!text) {
      return {
        success: false,
        error: 'No response generated',
        provider: 'tokenharbor',
      };
    }

    return {
      success: true,
      content: text,
      provider: 'tokenharbor',
      tokensUsed: data.usage?.total_tokens,
    };
  } catch (error) {
    const err = error as Error;
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError' || err?.message?.includes('timeout');
    const errorMsg = isTimeout
      ? `Token Harbor request timed out after ${Math.round(timeoutMs / 1000)}s`
      : err?.message ?? 'Unknown error';
    console.error(`[TOKEN HARBOR] Exception (${resolvedModel}):`, errorMsg);
    return {
      success: false,
      error: errorMsg,
      provider: 'tokenharbor',
    };
  }
}

export async function tokenHarborTranslate(
  apiKey: string,
  request: TranslationRequest,
  model?: string | null
): Promise<AIResponse> {
  const targetLang = LANGUAGE_CODES[request.targetLanguage.toLowerCase()] ?? request.targetLanguage;
  const prompt = `Translate the following text to ${targetLang}.
Only output the translation, nothing else. Do not add any explanations or notes.
Preserve the original formatting, including line breaks and paragraphs.

Text to translate:
${request.text}`;

  return tokenHarborChat(
    apiKey,
    {
      prompt,
      systemPrompt:
        'You are a professional translator. Translate accurately while preserving the original tone and style. Only output the translation.',
      maxTokens: AI_CONFIG.translationMaxTokens,
      temperature: 0.3,
    },
    model
  );
}

function cleanBlurb(text?: string): string {
  if (!text) return '';
  const trimmed = text.trim();
  return trimmed.length > 110 ? `${trimmed.slice(0, 107)}...` : trimmed;
}

export async function fetchTokenHarborModels(
  apiKey?: string | null,
  forceRefresh = false
): Promise<{ models: TokenHarborModelInfo[]; source: 'api' | 'fallback' }> {
  const trimmedKey = apiKey?.trim();
  if (!trimmedKey) {
    return { models: TOKEN_HARBOR_FREE_MODELS, source: 'fallback' };
  }

  const cacheKey = hashKeyForCache(trimmedKey);
  const cached = modelsCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.timestamp < MODELS_CACHE_TTL_MS) {
    return { models: cached.models, source: 'api' };
  }

  try {
    const response = await fetch(`${TOKEN_HARBOR_API_BASE}/models`, {
      headers: {
        Authorization: `Bearer ${trimmedKey}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      console.warn(`[TOKEN HARBOR] /models returned HTTP ${response.status}. Using fallback list.`);
      return cached
        ? { models: cached.models, source: 'api' }
        : { models: TOKEN_HARBOR_FREE_MODELS, source: 'fallback' };
    }

    const data = (await response.json()) as TokenHarborModelsApiResponse;
    const rawModels = Array.isArray(data.data) ? data.data : [];
    const seen = new Set<string>();
    const discovered: TokenHarborModelInfo[] = [];

    for (const entry of rawModels) {
      const id = entry.id?.trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);

      const inputPrice = entry.pricing?.input_usd_per_1m;
      const outputPrice = entry.pricing?.output_usd_per_1m;
      const isFree = id.endsWith(':free') || (inputPrice === 0 && outputPrice === 0);
      const isRecommended = id === DEFAULT_MODELS.tokenharbor || id === 'mimo-v2.6-flash:free';

      discovered.push({
        id,
        name: entry.label?.trim() || id,
        description: cleanBlurb(entry.blurb) || (isFree ? 'Free-tier model' : id),
        isFree,
        isRecommended,
        contextLength: typeof entry.context_length === 'number' ? entry.context_length : undefined,
        inputPricePer1m: typeof inputPrice === 'number' ? inputPrice : undefined,
        outputPricePer1m: typeof outputPrice === 'number' ? outputPrice : undefined,
      });
    }

    if (discovered.length > 0) {
      discovered.sort((a, b) => {
        if (a.id === DEFAULT_MODELS.tokenharbor) return -1;
        if (b.id === DEFAULT_MODELS.tokenharbor) return 1;
        if (a.isFree !== b.isFree) return a.isFree ? -1 : 1;
        if (a.isRecommended !== b.isRecommended) return a.isRecommended ? -1 : 1;
        return a.id.localeCompare(b.id);
      });
      storeModelsCache(cacheKey, discovered);
      return { models: discovered, source: 'api' };
    }
  } catch (error) {
    console.error('[TOKEN HARBOR] Error fetching models:', error);
  }

  return cached
    ? { models: cached.models, source: 'api' }
    : { models: TOKEN_HARBOR_FREE_MODELS, source: 'fallback' };
}

export async function testTokenHarborModel(
  apiKey: string,
  model?: string | null
): Promise<{ ok: boolean; model: string; latencyMs: number; error?: string }> {
  const resolvedModel = resolveTokenHarborModel(model);
  const start = Date.now();
  const res = await tokenHarborChat(
    apiKey,
    {
      prompt: 'Say "OK" if you receive this message.',
      maxTokens: 32,
      temperature: 0.1,
    },
    resolvedModel,
    12000
  );
  const latencyMs = Date.now() - start;

  if (res.success && res.content) {
    return { ok: true, model: resolvedModel, latencyMs };
  }
  return {
    ok: false,
    model: resolvedModel,
    latencyMs,
    error: res.error ?? 'Model failed or returned empty text',
  };
}
