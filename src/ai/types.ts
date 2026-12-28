// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - AI Module Types
// Licensed under MIT License

export type AIProvider = 'cloudflare' | 'gemini' | 'tokenharbor';

export interface TokenHarborModelInfo {
  id: string;
  name: string;
  description: string;
  isFree: boolean;
  isRecommended: boolean;
  contextLength?: number;
  inputPricePer1m?: number;
  outputPricePer1m?: number;
}

export interface AIConfig {
  provider: AIProvider;
  apiKey: string;
  accountId?: string; // Required for Cloudflare
  model?: string;
}

export interface ChatImage {
  mimeType: string;
  base64: string;
  sizeBytes: number;
  name?: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  images?: ChatImage[];
}

export type AIErrorCode = 'VISION_NOT_SUPPORTED' | 'API_ERROR' | 'NO_RESPONSE';

export interface AIResponse {
  success: boolean;
  content?: string;
  error?: string;
  errorCode?: AIErrorCode;
  provider: AIProvider;
  tokensUsed?: number;
}

export interface TranslationRequest {
  text: string;
  targetLanguage: string;
  sourceLanguage?: string;
}

export interface ChatRequest {
  prompt: string;
  systemPrompt?: string;
  maxTokens?: number;
  temperature?: number;
  images?: ChatImage[];
  history?: ChatMessage[];
}

export const LANGUAGE_CODES: Record<string, string> = {
  'ru': 'Russian',
  'en': 'English',
  'de': 'German',
  'fr': 'French',
  'es': 'Spanish',
  'it': 'Italian',
  'pt': 'Portuguese',
  'ja': 'Japanese',
  'ko': 'Korean',
  'zh': 'Chinese',
  'ar': 'Arabic',
  'tr': 'Turkish',
  'pl': 'Polish',
  'nl': 'Dutch',
  'uk': 'Ukrainian',
  'cs': 'Czech',
  'sv': 'Swedish',
  'fi': 'Finnish',
  'da': 'Danish',
  'no': 'Norwegian',
  'el': 'Greek',
  'he': 'Hebrew',
  'hi': 'Hindi',
  'th': 'Thai',
  'vi': 'Vietnamese',
  'id': 'Indonesian',
};

export const DEFAULT_MODELS = {
  cloudflare: '@cf/meta/llama-3.1-8b-instruct',
  gemini: 'gemini-2.5-flash',
  tokenharbor: 'deepseek-v4.1-flash:free',
};

export const TOKEN_HARBOR_FREE_MODELS: TokenHarborModelInfo[] = [
  {
    id: 'deepseek-v4.1-flash:free',
    name: 'DeepSeek V4.1 Flash (Free)',
    description: 'Default free model — 1M context, fast responses, never billed',
    isFree: true,
    isRecommended: true,
    contextLength: 1048576,
    inputPricePer1m: 0,
    outputPricePer1m: 0,
  },
  {
    id: 'deepseek-v4-flash:free',
    name: 'DeepSeek V4 Flash (Free)',
    description: 'Free-tier DeepSeek V4 Flash — 1M context',
    isFree: true,
    isRecommended: false,
    contextLength: 1000000,
    inputPricePer1m: 0,
    outputPricePer1m: 0,
  },
  {
    id: 'mimo-v2.6-flash:free',
    name: 'MiMo V2.6 Flash (Free)',
    description: 'Free-tier Xiaomi MiMo V2.6 Flash — 1M context',
    isFree: true,
    isRecommended: true,
    contextLength: 1048576,
    inputPricePer1m: 0,
    outputPricePer1m: 0,
  },
  {
    id: 'mimo-v2.5:free',
    name: 'MiMo V2.5 (Free)',
    description: 'Free-tier Xiaomi MiMo V2.5 — 1M context',
    isFree: true,
    isRecommended: false,
    contextLength: 1048576,
    inputPricePer1m: 0,
    outputPricePer1m: 0,
  },
];

export const AI_CONFIG = {
  maxTokens: 2048,
  temperature: 0.7,
  translationMaxTokens: 4096,
  defaultMaxMediaSizeMb: 5,
  maxImagesPerRequest: 4,
  maxHistoryMessages: 8,
};
