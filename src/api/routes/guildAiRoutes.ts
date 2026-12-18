// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Guild AI / Token Harbor Routes
// Licensed under MIT License

import type { Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { DEFAULT_MODELS } from '../../ai/types.js';
import {
  fetchTokenHarborModels,
  resolveTokenHarborModel,
  testTokenHarborModel,
} from '../../ai/tokenHarborProvider.js';
import { getGuildSettings } from '../../database/repositories/settingsRepo.js';
import { requireGuildRole } from '../auth/rbac.js';
import { sendError, sendOk } from '../utils/httpHelpers.js';

const testTokenHarborBodySchema = z.object({
  scope: z.enum(['ai', 'steam']).default('ai'),
  model: z.string().trim().min(1).max(120).optional(),
}).strict();

export function registerGuildAiRoutes(
  app: FastifyInstance,
  client: Client,
  botAdminIds: string[] = env.botAdminIds
): void {
  const managerGuard = requireGuildRole(client, 'guild_manager', botAdminIds);

  app.get('/api/v1/guilds/:guildId/ai/tokenharbor/models', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const query = (req.query ?? {}) as { scope?: string; refresh?: string };
    const scope = query.scope === 'steam' ? 'steam' : 'ai';
    const forceRefresh = query.refresh === 'true';

    const settings = getGuildSettings(guildId);
    const apiKey = scope === 'steam'
      ? settings.steamNewsTokenHarborKey
      : (settings.aiProvider === 'tokenharbor' ? settings.aiApiKey : null);
    const activeModel = scope === 'steam'
      ? resolveTokenHarborModel(settings.steamNewsTokenHarborModel)
      : resolveTokenHarborModel(settings.aiModel);

    const { models, source } = await fetchTokenHarborModels(apiKey, forceRefresh);
    return sendOk(reply, {
      scope,
      defaultModel: DEFAULT_MODELS.tokenharbor,
      activeModel,
      hasKey: Boolean(apiKey?.trim()),
      source,
      models,
    });
  });

  app.post('/api/v1/guilds/:guildId/ai/tokenharbor/test', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = testTokenHarborBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid Token Harbor test payload', parsed.error.flatten());
    }

    const { scope, model } = parsed.data;
    const settings = getGuildSettings(guildId);
    const apiKey = scope === 'steam'
      ? settings.steamNewsTokenHarborKey
      : (settings.aiProvider === 'tokenharbor' ? settings.aiApiKey : null);

    if (!apiKey?.trim()) {
      return sendError(
        reply,
        400,
        'NO_TOKENHARBOR_KEY',
        'No saved Token Harbor API key for this module. Save the key first.'
      );
    }

    const targetModel = model ?? (scope === 'steam' ? settings.steamNewsTokenHarborModel : settings.aiModel);
    const result = await testTokenHarborModel(apiKey, targetModel);
    return sendOk(reply, result);
  });
}
