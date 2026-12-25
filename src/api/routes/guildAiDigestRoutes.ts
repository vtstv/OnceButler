// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - AI Digest / Summarizer Routes
// Licensed under MIT License

import type { Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { runAiDigestForGuild, testSingleAiDigestSource } from '../../aidigest/aiDigestService.js';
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
  maxInputChars: z.number().int().min(1000).max(120000).default(24000),
  maxOutputWords: z.number().int().min(15).max(400).default(180),
  maxVideoDurationMinutes: z.number().int().min(0).max(360).default(120),
  minAgeMinutes: z.number().int().min(0).max(1440).default(20),
  postMode: z.enum(['per_item', 'digest']).default('per_item'),
  deletePrevious: z.boolean().default(false),
  emojiMode: z.enum(['none', 'minimal', 'normal']).default('minimal'),
}).strict();

const patchSourceSchema = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  channelId: nullableSnowflakeSchema,
  mentionRoleId: nullableSnowflakeSchema,
  language: z.enum(['auto', 'en', 'ru', 'de']).optional(),
  topicPrompt: z.string().max(1000).nullable().optional(),
  includeKeywords: z.string().max(400).nullable().optional(),
  excludeKeywords: z.string().max(400).nullable().optional(),
  maxInputChars: z.number().int().min(1000).max(120000).optional(),
  maxOutputWords: z.number().int().min(15).max(400).optional(),
  maxVideoDurationMinutes: z.number().int().min(0).max(360).optional(),
  minAgeMinutes: z.number().int().min(0).max(1440).optional(),
  postMode: z.enum(['per_item', 'digest']).optional(),
  deletePrevious: z.boolean().optional(),
  emojiMode: z.enum(['none', 'minimal', 'normal']).optional(),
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
}
