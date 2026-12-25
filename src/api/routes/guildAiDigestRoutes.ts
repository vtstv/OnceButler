// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - AI Digest / Summarizer Routes
// Licensed under MIT License

import type { Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { runAiDigestForGuild, testSingleAiDigestSource } from '../../aidigest/aiDigestService.js';
import { resolveAiDigestConfig } from '../../aidigest/digestSummarizer.js';
import { DEFAULT_MODELS } from '../../ai/types.js';
import { fetchTokenHarborModels } from '../../ai/tokenHarborProvider.js';
import { fetchAvailableGeminiModels } from '../../steamnews/geminiModelsService.js';
import { getGuildSettings } from '../../database/repositories/settingsRepo.js';
import {
  createAiDigestSource,
  deleteAiDigestSource,
  getAiDigestSourceById,
  listGuildAiDigestSources,
  updateAiDigestSource,
} from '../../database/repositories/aiDigestRepo.js';
import { assertSafePublicUrl, resolveYouTubeChannelFeedUrl } from '../../streams/feedParser.js';
import { requireGuildRole, requireModuleAccess } from '../auth/rbac.js';
import { assertGuildOwnership, parseIntIdOrReply, sendError, sendOk } from '../utils/httpHelpers.js';
import { nullableSnowflakeSchema } from '../utils/validators.js';

const createSourceSchema = z.object({
  platform: z.enum(['youtube', 'rss']),
  sourceId: z.string().trim().min(1).max(300),
  displayName: z.string().trim().min(1).max(80).optional(),
  channelId: nullableSnowflakeSchema,
  mentionRoleId: nullableSnowflakeSchema,
  language: z.enum(['auto', 'en', 'ru', 'de']).default('auto'),
  topicPrompt: z.string().max(1000).nullable().optional(),
  includeKeywords: z.string().max(400).nullable().optional(),
  excludeKeywords: z.string().max(400).nullable().optional(),
  maxInputChars: z.number().int().min(1000).max(120000).nullable().optional(),
  maxOutputWords: z.number().int().min(15).max(400).nullable().optional(),
  maxVideoDurationMinutes: z.number().int().min(0).max(360).nullable().optional(),
  minAgeMinutes: z.number().int().min(0).max(1440).nullable().optional(),
  postMode: z.enum(['per_item', 'digest']).nullable().optional(),
  deletePrevious: z.boolean().nullable().optional(),
  emojiMode: z.enum(['none', 'minimal', 'normal']).nullable().optional(),
  youtubeMode: z.enum(['transcript', 'gemini_video', 'auto']).nullable().optional(),
  videoFps: z.number().min(0.02).max(1).nullable().optional(),
}).strict();

const patchSourceSchema = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  channelId: nullableSnowflakeSchema,
  mentionRoleId: nullableSnowflakeSchema,
  language: z.enum(['auto', 'en', 'ru', 'de']).optional(),
  topicPrompt: z.string().max(1000).nullable().optional(),
  includeKeywords: z.string().max(400).nullable().optional(),
  excludeKeywords: z.string().max(400).nullable().optional(),
  maxInputChars: z.number().int().min(1000).max(120000).nullable().optional(),
  maxOutputWords: z.number().int().min(15).max(400).nullable().optional(),
  maxVideoDurationMinutes: z.number().int().min(0).max(360).nullable().optional(),
  minAgeMinutes: z.number().int().min(0).max(1440).nullable().optional(),
  postMode: z.enum(['per_item', 'digest']).nullable().optional(),
  deletePrevious: z.boolean().nullable().optional(),
  emojiMode: z.enum(['none', 'minimal', 'normal']).nullable().optional(),
  youtubeMode: z.enum(['transcript', 'gemini_video', 'auto']).nullable().optional(),
  videoFps: z.number().min(0.02).max(1).nullable().optional(),
  enabled: z.boolean().optional(),
}).strict();

const testSourceSchema = z.object({
  sendToDiscord: z.boolean().default(false),
}).strict();

export function registerGuildAiDigestRoutes(
  app: FastifyInstance,
  client: Client,
  botAdminIds: string[] = env.botAdminIds
): void {
  const guards = [
    requireGuildRole(client, 'guild_manager', botAdminIds),
    requireModuleAccess('aiDigest', botAdminIds),
  ];

  app.get('/api/v1/guilds/:guildId/ai-digest/sources', { preHandler: guards }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    return sendOk(reply, { sources: listGuildAiDigestSources(guildId) });
  });

  app.post('/api/v1/guilds/:guildId/ai-digest/sources', { preHandler: guards }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = createSourceSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid AI Digest source payload', parsed.error.flatten());
    }

    const d = parsed.data;
    let sourceId = d.sourceId;
    let displayName = d.displayName?.trim() || d.sourceId;

    try {
      if (d.platform === 'rss') {
        await assertSafePublicUrl(sourceId);
      } else {
        const resolved = await resolveYouTubeChannelFeedUrl(sourceId);
        sourceId = resolved.channelId;
        if (resolved.title && (!d.displayName?.trim() || d.displayName.trim() === d.sourceId)) {
          displayName = resolved.title.slice(0, 80);
        }
      }

      const source = createAiDigestSource({
        guildId,
        platform: d.platform,
        sourceId,
        displayName,
        channelId: d.channelId ?? null,
        mentionRoleId: d.mentionRoleId ?? null,
        language: d.language,
        topicPrompt: d.topicPrompt ?? null,
        includeKeywords: d.includeKeywords ?? null,
        excludeKeywords: d.excludeKeywords ?? null,
        maxInputChars: d.maxInputChars,
        maxOutputWords: d.maxOutputWords,
        maxVideoDurationMinutes: d.maxVideoDurationMinutes,
        minAgeMinutes: d.minAgeMinutes,
        postMode: d.postMode,
        deletePrevious: d.deletePrevious,
        emojiMode: d.emojiMode,
        youtubeMode: d.youtubeMode,
        videoFps: d.videoFps,
      });
      return sendOk(reply, { source }, 201);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create AI Digest source';
      if (msg.includes('UNIQUE constraint')) {
        return sendError(reply, 409, 'CONFLICT', 'This source is already added on this server.');
      }
      return sendError(reply, 400, 'BAD_REQUEST', msg);
    }
  });

  app.patch('/api/v1/guilds/:guildId/ai-digest/sources/:sourceId', { preHandler: guards }, async (req, reply) => {
    const { guildId, sourceId } = req.params as { guildId: string; sourceId: string };
    const id = parseIntIdOrReply(sourceId, reply, 'source ID');
    if (id === null) return;
    const existing = getAiDigestSourceById(id);
    if (!assertGuildOwnership(existing, guildId, reply, 'AI Digest source')) return;

    const parsed = patchSourceSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid source update payload', parsed.error.flatten());
    }
    const updated = updateAiDigestSource(id, parsed.data);
    return sendOk(reply, { source: updated });
  });

  app.post('/api/v1/guilds/:guildId/ai-digest/sources/:sourceId/test', { preHandler: guards }, async (req, reply) => {
    const { guildId, sourceId } = req.params as { guildId: string; sourceId: string };
    const id = parseIntIdOrReply(sourceId, reply, 'source ID');
    if (id === null) return;
    const existing = getAiDigestSourceById(id);
    if (!assertGuildOwnership(existing, guildId, reply, 'AI Digest source')) return;

    const parsed = testSourceSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid test payload', parsed.error.flatten());
    }
    try {
      const res = await testSingleAiDigestSource(client, existing, parsed.data.sendToDiscord);
      return sendOk(reply, res);
    } catch (err) {
      return sendOk(reply, { ok: false, message: err instanceof Error ? err.message : 'Test failed' });
    }
  });

  app.delete('/api/v1/guilds/:guildId/ai-digest/sources/:sourceId', { preHandler: guards }, async (req, reply) => {
    const { guildId, sourceId } = req.params as { guildId: string; sourceId: string };
    const id = parseIntIdOrReply(sourceId, reply, 'source ID');
    if (id === null) return;
    const existing = getAiDigestSourceById(id);
    if (!assertGuildOwnership(existing, guildId, reply, 'AI Digest source')) return;

    deleteAiDigestSource(id);
    return sendOk(reply, { deleted: true });
  });

  app.post('/api/v1/guilds/:guildId/ai-digest/run', { preHandler: guards }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const result = await runAiDigestForGuild(client, guildId);
    return sendOk(reply, result);
  });

  app.get('/api/v1/guilds/:guildId/ai-digest/models', { preHandler: guards }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const query = (req.query ?? {}) as { provider?: string; refresh?: string };
    const settings = getGuildSettings(guildId);
    const effective = resolveAiDigestConfig(settings);
    const provider =
      query.provider === 'gemini' || query.provider === 'tokenharbor' || query.provider === 'cloudflare'
        ? query.provider
        : (effective?.provider ?? settings.aiDigestProvider);
    const forceRefresh = query.refresh === 'true';

    const apiKey =
      effective && effective.provider === provider
        ? effective.apiKey
        : provider === 'gemini'
          ? (settings.steamNewsGeminiKey?.trim() || (settings.aiProvider === 'gemini' ? settings.aiApiKey?.trim() : '') || '')
          : provider === 'tokenharbor'
            ? (settings.steamNewsTokenHarborKey?.trim() || (settings.aiProvider === 'tokenharbor' ? settings.aiApiKey?.trim() : '') || '')
            : (settings.aiProvider === 'cloudflare' ? settings.aiApiKey?.trim() || '' : '');

    const keySource = effective && effective.provider === provider ? effective.source : (apiKey ? 'guild_shared' : null);

    if (provider === 'tokenharbor') {
      const { models, source } = await fetchTokenHarborModels(apiKey, forceRefresh);
      return sendOk(reply, {
        provider,
        defaultModel: DEFAULT_MODELS.tokenharbor,
        activeModel: settings.aiDigestModel?.trim() || effective?.model || DEFAULT_MODELS.tokenharbor,
        hasKey: Boolean(apiKey),
        keySource,
        source,
        models,
      });
    }

    if (provider === 'gemini') {
      const geminiModels = await fetchAvailableGeminiModels(apiKey, forceRefresh);
      return sendOk(reply, {
        provider,
        defaultModel: DEFAULT_MODELS.gemini,
        activeModel: settings.aiDigestModel?.trim() || effective?.model || DEFAULT_MODELS.gemini,
        hasKey: Boolean(apiKey),
        keySource,
        source: apiKey ? 'api' : 'fallback',
        models: geminiModels.map(m => ({ ...m, isFree: false })),
      });
    }

    return sendOk(reply, {
      provider: 'cloudflare',
      defaultModel: DEFAULT_MODELS.cloudflare,
      activeModel: settings.aiDigestModel?.trim() || effective?.model || DEFAULT_MODELS.cloudflare,
      hasKey: Boolean(apiKey),
      keySource,
      source: 'static',
      models: [
        { id: '@cf/meta/llama-3.1-8b-instruct', name: 'Llama 3.1 8B Instruct', description: 'Fast default Cloudflare Workers AI model', isRecommended: true, isFree: true },
        { id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', name: 'Llama 3.3 70B Instruct FP8', description: 'Higher quality summaries', isRecommended: true, isFree: false },
        { id: '@cf/qwen/qwen2.5-7b-instruct-fp8-fast', name: 'Qwen 2.5 7B Instruct', description: 'Multilingual summaries (RU/EN/DE/ZH)', isRecommended: false, isFree: true },
      ],
    });
  });

  app.get('/api/v1/guilds/:guildId/ai-digest/status', { preHandler: guards }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const settings = getGuildSettings(guildId);
    const effective = resolveAiDigestConfig(settings);
    return sendOk(reply, {
      configured: Boolean(effective),
      provider: effective?.provider ?? null,
      model: effective?.model ?? null,
      source: effective?.source ?? null,
    });
  });
}
