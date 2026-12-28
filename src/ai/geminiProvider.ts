// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Google Gemini AI Provider
// Licensed under MIT License

import { AIResponse, ChatImage, ChatRequest, TranslationRequest, DEFAULT_MODELS, AI_CONFIG, LANGUAGE_CODES } from './types.js';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

interface GeminiPart {
  text?: string;
  inline_data?: {
    mime_type: string;
    data: string;
  };
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
  error?: {
    message?: string;
    code?: number;
  };
}

function buildGeminiParts(text: string, images?: ChatImage[]): GeminiPart[] {
  const parts: GeminiPart[] = [];
  if (text.trim()) {
    parts.push({ text });
  }
  for (const img of images ?? []) {
    parts.push({
      inline_data: {
        mime_type: img.mimeType,
        data: img.base64,
      },
    });
  }
  if (parts.length === 0) {
    parts.push({ text: 'Describe the attached image.' });
  }
  return parts;
}

function looksLikeVisionError(status: number, bodyText: string, hasImages: boolean): boolean {
  if (!hasImages) return false;
  if (status !== 400 && status !== 422) return false;
  const lower = bodyText.toLowerCase();
  return (
    lower.includes('image') ||
    lower.includes('inline_data') ||
    lower.includes('multimodal') ||
    lower.includes('modality') ||
    lower.includes('unsupported') ||
    lower.includes('invalid argument')
  );
}

export async function geminiChat(
  apiKey: string,
  request: ChatRequest,
  model?: string | null,
  timeoutMs = 30000
): Promise<AIResponse> {
  const resolvedModel = model?.trim() || DEFAULT_MODELS.gemini;
  const url = `${GEMINI_API_BASE}/${resolvedModel}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;
  const hasImages = Boolean(request.images?.length || request.history?.some((m) => m.images?.length));

  try {
    const contents: Array<{ role: string; parts: GeminiPart[] }> = [];

    for (const msg of request.history ?? []) {
      const role = msg.role === 'assistant' ? 'model' : 'user';
      contents.push({
        role,
        parts: buildGeminiParts(msg.content, msg.images),
      });
    }

    contents.push({
      role: 'user',
      parts: buildGeminiParts(request.prompt, request.images),
    });

    const payload: Record<string, unknown> = {
      contents,
      generationConfig: {
        maxOutputTokens: request.maxTokens ?? AI_CONFIG.maxTokens,
        temperature: request.temperature ?? AI_CONFIG.temperature,
      },
    };
    if (request.systemPrompt) {
      payload.systemInstruction = {
        parts: [{ text: request.systemPrompt }],
      };
    }

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('[GEMINI AI] API Error:', response.status, errorText.slice(0, 300));
      if (looksLikeVisionError(response.status, errorText, hasImages)) {
        return {
          success: false,
          error: `Current Gemini model (${resolvedModel}) does not support images.`,
          errorCode: 'VISION_NOT_SUPPORTED',
          provider: 'gemini',
        };
      }
      return {
        success: false,
        error: `Gemini API error: ${response.status}`,
        errorCode: 'API_ERROR',
        provider: 'gemini',
      };
    }

    const data = (await response.json()) as GeminiResponse;

    if (data.error) {
      console.error('[GEMINI AI] Response error:', data.error.message);
      return {
        success: false,
        error: data.error.message ?? 'Unknown error',
        errorCode: 'API_ERROR',
        provider: 'gemini',
      };
    }

    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      return {
        success: false,
        error: 'No response generated',
        errorCode: 'NO_RESPONSE',
        provider: 'gemini',
      };
    }

    return {
      success: true,
      content: text,
      provider: 'gemini',
    };
  } catch (error) {
    console.error('[GEMINI AI] Exception:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
      errorCode: 'API_ERROR',
      provider: 'gemini',
    };
  }
}

export async function geminiTranslate(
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

  return geminiChat(
    apiKey,
    {
      prompt,
      systemPrompt: 'You are a professional translator. Translate accurately while preserving the original tone and style. Only output the translation.',
      maxTokens: AI_CONFIG.translationMaxTokens,
      temperature: 0.3,
    },
    model
  );
}
