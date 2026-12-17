// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Bot Admin Routes
// Licensed under MIT License

import { REST, Routes, type Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { commands } from '../../bot/commands/definitions.js';
import { getAnyGeminiApiKey } from '../../bot/commands/steamAdmin.js';
import { addToBlacklist, getBlacklist, removeFromBlacklist } from '../../database/repositories/blacklistRepo.js';
import { getSelectedSteamNewsModel, setSelectedSteamNewsModel } from '../../database/repositories/botSettingsRepo.js';
import { getGuildSettings } from '../../database/repositories/settingsRepo.js';
import {
  addToVertexWhitelist,
  getVertexWhitelist,
  removeFromVertexWhitelist,
} from '../../database/repositories/vertexWhitelistRepo.js';
import { fetchAvailableGeminiModels } from '../../steamnews/geminiModelsService.js';
import { testGeminiModel } from '../../steamnews/geminiService.js';
import { requireBotAdmin } from '../auth/rbac.js';
import { sendError, sendOk } from '../utils/httpHelpers.js';
import { SNOWFLAKE_REGEX, snowflakeSchema } from '../utils/validators.js';

const blacklistBodySchema = z.object({
  guildId: snowflakeSchema,
  reason: z.string().max(300).optional(),
}).strict();

const vertexBodySchema = z.object({
  guildId: snowflakeSchema,
  note: z.string().max(300).optional(),
}).strict();

const steamModelPutSchema = z.object({
  model: z.string().min(3).max(100),
}).strict();

const steamModelTestSchema = z.object({
  model: z.string().min(3).max(100).optional(),
  guildId: snowflakeSchema.optional(),
}).strict();

export function registerAdminRoutes(
  app: FastifyInstance,
  client: Client,
  botAdminIds: string[] = env.botAdminIds
): void {
  const botAdminGuard = requireBotAdmin(botAdminIds);

  app.get('/api/v1/admin/guilds', { preHandler: botAdminGuard }, async (_req, reply) => {
    const guilds = Array.from(client.guilds.cache.values()).map(guild => {
      const settings = getGuildSettings(guild.id);
      return {
        guildId: guild.id,
        name: guild.name,
        iconUrl: guild.iconURL({ size: 128 }),
        memberCount: guild.memberCount,
        setupComplete: settings.setupComplete,
        language: settings.language,
        enableSteamNews: settings.enableSteamNews,
        enableEventNotifications: settings.enableEventNotifications,
        enableDynamicRoles: settings.enableDynamicRoles,
        enableEconomy: settings.enableEconomy,
        enableLeveling: settings.enableLeveling,
      };
    });
    return sendOk(reply, { guilds });
  });

  app.post('/api/v1/admin/guilds/:guildId/leave', { preHandler: botAdminGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    if (!SNOWFLAKE_REGEX.test(guildId)) {
      return sendError(reply, 400, 'BAD_REQUEST', 'Invalid guild ID');
    }
    const guild = client.guilds.cache.get(guildId);
    if (!guild) {
      return sendError(reply, 404, 'GUILD_NOT_FOUND', 'Bot is not in target guild');
    }
    const name = guild.name;
    await guild.leave();
    return sendOk(reply, { left: true, guildId, name });
  });

  // ==================== BLACKLIST ====================
  app.get('/api/v1/admin/blacklist', { preHandler: botAdminGuard }, async (_req, reply) => {
    return sendOk(reply, { entries: getBlacklist() });
  });

  app.post('/api/v1/admin/blacklist', { preHandler: botAdminGuard }, async (req, reply) => {
    const parsed = blacklistBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid blacklist payload', parsed.error.flatten());
    }
    addToBlacklist(parsed.data.guildId, parsed.data.reason);
    const guild = client.guilds.cache.get(parsed.data.guildId);
    if (guild) {
      await guild.leave().catch(() => {});
    }
    return sendOk(reply, { entries: getBlacklist() }, 201);
  });

  app.delete('/api/v1/admin/blacklist/:guildId', { preHandler: botAdminGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    if (!SNOWFLAKE_REGEX.test(guildId)) {
      return sendError(reply, 400, 'BAD_REQUEST', 'Invalid guild ID');
    }
    removeFromBlacklist(guildId);
    return sendOk(reply, { deleted: true, guildId });
  });

  // ==================== VERTEX WHITELIST ====================
  app.get('/api/v1/admin/vertex-whitelist', { preHandler: botAdminGuard }, async (_req, reply) => {
    return sendOk(reply, { entries: getVertexWhitelist() });
  });

  app.post('/api/v1/admin/vertex-whitelist', { preHandler: botAdminGuard }, async (req, reply) => {
    const parsed = vertexBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid vertex whitelist payload', parsed.error.flatten());
    }
    addToVertexWhitelist(parsed.data.guildId, req.obUserId!, parsed.data.note ?? '');
    return sendOk(reply, { entries: getVertexWhitelist() }, 201);
  });

  app.delete('/api/v1/admin/vertex-whitelist/:guildId', { preHandler: botAdminGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    if (!SNOWFLAKE_REGEX.test(guildId)) {
      return sendError(reply, 400, 'BAD_REQUEST', 'Invalid guild ID');
    }
    removeFromVertexWhitelist(guildId);
    return sendOk(reply, { deleted: true, guildId });
  });

  // ==================== STEAM NEWS GEMINI MODEL ====================
  app.get('/api/v1/admin/steam/model', { preHandler: botAdminGuard }, async (req, reply) => {
    const query = req.query as { refresh?: string };
    const apiKey = getAnyGeminiApiKey(client);
    const models = await fetchAvailableGeminiModels(apiKey, query.refresh === 'true');
    return sendOk(reply, {
      activeModel: getSelectedSteamNewsModel(),
      hasGeminiKey: Boolean(apiKey),
      models,
    });
  });

  app.put('/api/v1/admin/steam/model', { preHandler: botAdminGuard }, async (req, reply) => {
    const parsed = steamModelPutSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid model name', parsed.error.flatten());
    }
    setSelectedSteamNewsModel(parsed.data.model);
    return sendOk(reply, { activeModel: getSelectedSteamNewsModel() });
  });

  app.post('/api/v1/admin/steam/model/test', { preHandler: botAdminGuard }, async (req, reply) => {
    const parsed = steamModelTestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid test request', parsed.error.flatten());
    }
    const apiKey = getAnyGeminiApiKey(client, parsed.data.guildId);
    if (!apiKey) {
      return sendError(reply, 400, 'NO_GEMINI_KEY', 'No Gemini API key configured');
    }
    const model = parsed.data.model ?? getSelectedSteamNewsModel();
    const result = await testGeminiModel(model, apiKey);
    return sendOk(reply, { model, ...result });
  });

  // ==================== SLASH COMMANDS REGISTRATION ====================
  app.post('/api/v1/admin/commands/register', { preHandler: botAdminGuard }, async (_req, reply) => {
    const rest = new REST({ version: '10' }).setToken(env.discordToken);
    const body = commands.map(cmd => cmd.toJSON());
    await rest.put(Routes.applicationCommands(env.clientId), { body });
    return sendOk(reply, { registeredCount: body.length });
  });
}
