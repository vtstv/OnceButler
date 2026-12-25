// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Bot Admin Routes
// Licensed under MIT License

import { REST, Routes, type Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { commands } from '../../bot/commands/definitions.js';
import { getAnyGeminiApiKey } from '../../bot/commands/steamAdmin.js';
import {
  addToAdminOverride,
  getAdminOverrideGuilds,
  removeFromAdminOverride,
} from '../../database/repositories/adminOverrideRepo.js';
import { addToBlacklist, getBlacklist, removeFromBlacklist } from '../../database/repositories/blacklistRepo.js';
import { isBotModuleKey } from '../../config/moduleAccess.js';
import {
  getGlobalAiDigestConfig,
  getGlobalSetting,
  getGlobalTwitchConfig,
  getGlobalTwitchDropsConfig,
  getSelectedSteamNewsModel,
  setGlobalAiDigestConfig,
  setGlobalTwitchConfig,
  setGlobalTwitchDropsConfig,
  setSelectedSteamNewsModel,
} from '../../database/repositories/botSettingsRepo.js';
import {
  addGuildToModuleAllowlist,
  listModuleAccessPolicies,
  removeGuildFromModuleAllowlist,
  setModulePublicAccess,
} from '../../database/repositories/moduleAccessRepo.js';
import { chat } from '../../ai/aiService.js';
import { DEFAULT_MODELS } from '../../ai/types.js';
import { fetchTokenHarborModels } from '../../ai/tokenHarborProvider.js';
import { getGuildSettings } from '../../database/repositories/settingsRepo.js';
import {
  addToVertexWhitelist,
  getVertexWhitelist,
  removeFromVertexWhitelist,
} from '../../database/repositories/vertexWhitelistRepo.js';
import { fetchAvailableGeminiModels } from '../../steamnews/geminiModelsService.js';
import { testGeminiModel } from '../../steamnews/geminiService.js';
import { fetchTwitchLiveStreams } from '../../streams/feedParser.js';
import { testGlobalTwitchDropsNotifier } from '../../twitchdrops/twitchDropsService.js';
import { invalidateGuildRbacCache, requireBotAdmin } from '../auth/rbac.js';
import { sendError, sendOk } from '../utils/httpHelpers.js';
import { maskSecret, resolveSecretUpdate } from '../utils/secretMask.js';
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

const twitchConfigPutSchema = z.object({
  clientId: z.string().max(128).nullable().optional(),
  clientSecret: z.string().max(256).nullable().optional(),
}).strict();

const twitchDropsNotifierPutSchema = z.object({
  apiUrl: z
    .string()
    .trim()
    .url('Invalid Twitch Drops API URL')
    .max(512)
    .refine(u => /^https?:\/\//i.test(u), 'API URL must use http:// or https://')
    .optional(),
  apiKey: z.string().max(512).nullable().optional(),
  checkIntervalMinutes: z.number().int().min(5).max(1440).optional(),
}).strict();

const modulePublicPutSchema = z.object({
  isPublic: z.boolean(),
}).strict();

const globalAiDigestPutSchema = z.object({
  provider: z.enum(['gemini', 'tokenharbor', 'cloudflare']).optional(),
  apiKey: z.string().max(512).nullable().optional(),
  accountId: z.string().max(128).nullable().optional(),
  model: z.string().trim().max(120).nullable().optional(),
  enabledForAllGuilds: z.boolean().optional(),
}).strict();

function buildGlobalAiDigestPayload() {
  const cfg = getGlobalAiDigestConfig();
  return {
    provider: cfg.provider,
    apiKey: maskSecret(cfg.apiKey),
    accountId: cfg.accountId || null,
    model: cfg.model || null,
    enabledForAllGuilds: cfg.enabledForAllGuilds,
  };
}

function buildGlobalTwitchPayload() {
  const cfg = getGlobalTwitchConfig();
  return {
    clientId: cfg.clientId || null,
    clientSecret: maskSecret(cfg.clientSecret),
    source: cfg.source,
    hasEnvFallback: cfg.hasEnvFallback,
  };
}

function buildGlobalTwitchDropsPayload() {
  const cfg = getGlobalTwitchDropsConfig();
  return {
    apiUrl: cfg.apiUrl,
    apiKey: maskSecret(cfg.apiKey),
    checkIntervalMinutes: cfg.checkIntervalMinutes,
  };
}

export function registerAdminRoutes(
  app: FastifyInstance,
  client: Client,
  botAdminIds: string[] = env.botAdminIds
): void {
  const botAdminGuard = requireBotAdmin(botAdminIds);

  app.get('/api/v1/admin/guilds', { preHandler: botAdminGuard }, async (_req, reply) => {
    const overriddenSet = new Set(getAdminOverrideGuilds().map(e => e.guild_id));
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
        adminOverride: overriddenSet.has(guild.id),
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

  // ==================== ADMIN ACCESS OVERRIDE ====================
  app.get('/api/v1/admin/admin-override', { preHandler: botAdminGuard }, async (_req, reply) => {
    return sendOk(reply, { entries: getAdminOverrideGuilds() });
  });

  app.post('/api/v1/admin/admin-override', { preHandler: botAdminGuard }, async (req, reply) => {
    const parsed = vertexBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid admin override payload', parsed.error.flatten());
    }
    addToAdminOverride(parsed.data.guildId, req.obUserId!, parsed.data.note ?? '');
    invalidateGuildRbacCache(parsed.data.guildId);
    return sendOk(reply, { entries: getAdminOverrideGuilds() }, 201);
  });

  app.delete('/api/v1/admin/admin-override/:guildId', { preHandler: botAdminGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    if (!SNOWFLAKE_REGEX.test(guildId)) {
      return sendError(reply, 400, 'BAD_REQUEST', 'Invalid guild ID');
    }
    removeFromAdminOverride(guildId);
    invalidateGuildRbacCache(guildId);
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

  // ==================== GLOBAL TWITCH CREDENTIALS ====================
  app.get('/api/v1/admin/twitch', { preHandler: botAdminGuard }, async (_req, reply) => {
    return sendOk(reply, buildGlobalTwitchPayload());
  });

  app.put('/api/v1/admin/twitch', { preHandler: botAdminGuard }, async (req, reply) => {
    const parsed = twitchConfigPutSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid Twitch config payload', parsed.error.flatten());
    }

    const existingDbSecret = getGlobalSetting('twitch_client_secret', '').trim() || null;
    const nextSecret = parsed.data.clientSecret !== undefined
      ? resolveSecretUpdate(parsed.data.clientSecret, existingDbSecret)
      : undefined;

    setGlobalTwitchConfig({
      clientId: parsed.data.clientId,
      clientSecret: nextSecret === undefined ? undefined : (nextSecret ?? ''),
    });

    return sendOk(reply, buildGlobalTwitchPayload());
  });

  app.post('/api/v1/admin/twitch/test', { preHandler: botAdminGuard }, async (_req, reply) => {
    const cfg = getGlobalTwitchConfig();
    if (!cfg.clientId || !cfg.clientSecret) {
      return sendOk(reply, { ok: false, message: 'Twitch Client ID / Secret not configured' });
    }
    const start = Date.now();
    try {
      await fetchTwitchLiveStreams(cfg.clientId, cfg.clientSecret, ['twitchdev']);
      return sendOk(reply, {
        ok: true,
        latencyMs: Date.now() - start,
        message: 'Twitch API credentials verified successfully',
      });
    } catch (err) {
      return sendOk(reply, {
        ok: false,
        latencyMs: Date.now() - start,
        message: err instanceof Error ? err.message : 'Twitch API test failed',
      });
    }
  });

  // ==================== GLOBAL TWITCH DROPS NOTIFIER ====================
  app.get('/api/v1/admin/twitch-drops', { preHandler: botAdminGuard }, async (_req, reply) => {
    return sendOk(reply, buildGlobalTwitchDropsPayload());
  });

  app.put('/api/v1/admin/twitch-drops', { preHandler: botAdminGuard }, async (req, reply) => {
    const parsed = twitchDropsNotifierPutSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid Twitch Drops Notifier payload', parsed.error.flatten());
    }

    const existingDbKey = getGlobalSetting('twitch_drops_api_key', '').trim() || null;
    const nextKey = parsed.data.apiKey !== undefined
      ? resolveSecretUpdate(parsed.data.apiKey, existingDbKey)
      : undefined;

    setGlobalTwitchDropsConfig({
      apiUrl: parsed.data.apiUrl,
      apiKey: nextKey === undefined ? undefined : (nextKey ?? ''),
      checkIntervalMinutes: parsed.data.checkIntervalMinutes,
    });

    return sendOk(reply, buildGlobalTwitchDropsPayload());
  });

  app.post('/api/v1/admin/twitch-drops/test', { preHandler: botAdminGuard }, async (_req, reply) => {
    const result = await testGlobalTwitchDropsNotifier();
    return sendOk(reply, result);
  });

  // ==================== GLOBAL MODULE ACCESS CONTROL ====================
  app.get('/api/v1/admin/modules', { preHandler: botAdminGuard }, async (_req, reply) => {
    return sendOk(reply, { modules: listModuleAccessPolicies() });
  });

  app.put('/api/v1/admin/modules/:moduleKey', { preHandler: botAdminGuard }, async (req, reply) => {
    const { moduleKey } = req.params as { moduleKey: string };
    if (!isBotModuleKey(moduleKey)) {
      return sendError(reply, 404, 'NOT_FOUND', `Unknown module key: ${moduleKey}`);
    }
    const parsed = modulePublicPutSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid module policy payload', parsed.error.flatten());
    }
    setModulePublicAccess(moduleKey, parsed.data.isPublic, req.obUserId!);
    return sendOk(reply, { modules: listModuleAccessPolicies() });
  });

  app.post('/api/v1/admin/modules/:moduleKey/allowlist', { preHandler: botAdminGuard }, async (req, reply) => {
    const { moduleKey } = req.params as { moduleKey: string };
    if (!isBotModuleKey(moduleKey)) {
      return sendError(reply, 404, 'NOT_FOUND', `Unknown module key: ${moduleKey}`);
    }
    const parsed = vertexBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid allowlist payload', parsed.error.flatten());
    }
    addGuildToModuleAllowlist(moduleKey, parsed.data.guildId, req.obUserId!, parsed.data.note ?? '');
    return sendOk(reply, { modules: listModuleAccessPolicies() }, 201);
  });

  app.delete('/api/v1/admin/modules/:moduleKey/allowlist/:guildId', { preHandler: botAdminGuard }, async (req, reply) => {
    const { moduleKey, guildId } = req.params as { moduleKey: string; guildId: string };
    if (!isBotModuleKey(moduleKey)) {
      return sendError(reply, 404, 'NOT_FOUND', `Unknown module key: ${moduleKey}`);
    }
    if (!SNOWFLAKE_REGEX.test(guildId)) {
      return sendError(reply, 400, 'BAD_REQUEST', 'Invalid guild ID');
    }
    removeGuildFromModuleAllowlist(moduleKey, guildId);
    return sendOk(reply, { deleted: true, moduleKey, guildId, modules: listModuleAccessPolicies() });
  });

  // ==================== GLOBAL AI DIGEST FALLBACK ====================
  app.get('/api/v1/admin/ai-digest', { preHandler: botAdminGuard }, async (_req, reply) => {
    return sendOk(reply, buildGlobalAiDigestPayload());
  });

  app.put('/api/v1/admin/ai-digest', { preHandler: botAdminGuard }, async (req, reply) => {
    const parsed = globalAiDigestPutSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid global AI Digest payload', parsed.error.flatten());
    }
    const existingKey = getGlobalSetting('ai_digest_global_api_key', '').trim() || null;
    const nextKey = parsed.data.apiKey !== undefined
      ? resolveSecretUpdate(parsed.data.apiKey, existingKey)
      : undefined;

    setGlobalAiDigestConfig({
      provider: parsed.data.provider,
      apiKey: nextKey === undefined ? undefined : (nextKey ?? ''),
      accountId: parsed.data.accountId,
      model: parsed.data.model,
      enabledForAllGuilds: parsed.data.enabledForAllGuilds,
    });
    return sendOk(reply, buildGlobalAiDigestPayload());
  });

  app.get('/api/v1/admin/ai-digest/models', { preHandler: botAdminGuard }, async (req, reply) => {
    const query = (req.query ?? {}) as { provider?: string; refresh?: string };
    const cfg = getGlobalAiDigestConfig();
    const provider =
      query.provider === 'gemini' || query.provider === 'tokenharbor' || query.provider === 'cloudflare'
        ? query.provider
        : cfg.provider;
    const forceRefresh = query.refresh === 'true';
    const apiKey = provider === cfg.provider ? cfg.apiKey : '';

    if (provider === 'tokenharbor') {
      const { models, source } = await fetchTokenHarborModels(apiKey, forceRefresh);
      return sendOk(reply, {
        provider,
        defaultModel: DEFAULT_MODELS.tokenharbor,
        activeModel: (provider === cfg.provider ? cfg.model : '') || DEFAULT_MODELS.tokenharbor,
        hasKey: Boolean(apiKey),
        source,
        models,
      });
    }

    if (provider === 'gemini') {
      const geminiModels = await fetchAvailableGeminiModels(apiKey, forceRefresh);
      return sendOk(reply, {
        provider,
        defaultModel: DEFAULT_MODELS.gemini,
        activeModel: (provider === cfg.provider ? cfg.model : '') || DEFAULT_MODELS.gemini,
        hasKey: Boolean(apiKey),
        source: apiKey ? 'api' : 'fallback',
        models: geminiModels.map(m => ({ ...m, isFree: false })),
      });
    }

    return sendOk(reply, {
      provider: 'cloudflare',
      defaultModel: DEFAULT_MODELS.cloudflare,
      activeModel: (provider === cfg.provider ? cfg.model : '') || DEFAULT_MODELS.cloudflare,
      hasKey: Boolean(apiKey && cfg.accountId),
      source: 'static',
      models: [
        { id: '@cf/meta/llama-3.1-8b-instruct', name: 'Llama 3.1 8B Instruct', description: 'Fast default Cloudflare Workers AI model', isRecommended: true, isFree: true },
        { id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', name: 'Llama 3.3 70B Instruct FP8', description: 'Higher quality summaries', isRecommended: true, isFree: false },
        { id: '@cf/qwen/qwen2.5-7b-instruct-fp8-fast', name: 'Qwen 2.5 7B Instruct', description: 'Multilingual summaries (RU/EN/DE/ZH)', isRecommended: false, isFree: true },
      ],
    });
  });

  app.post('/api/v1/admin/ai-digest/test', { preHandler: botAdminGuard }, async (_req, reply) => {
    const cfg = getGlobalAiDigestConfig();
    if (!cfg.apiKey) {
      return sendOk(reply, { ok: false, message: 'Global AI Digest API key is not configured' });
    }
    const start = Date.now();
    const res = await chat(
      {
        provider: cfg.provider,
        apiKey: cfg.apiKey,
        accountId: cfg.accountId || undefined,
        model: cfg.model || undefined,
      },
      { prompt: 'Reply with OK.', maxTokens: 16, temperature: 0 }
    );
    return sendOk(reply, {
      ok: res.success,
      latencyMs: Date.now() - start,
      message: res.success ? `Connected (${cfg.provider})` : (res.error || 'AI provider test failed'),
    });
  });

  // ==================== SLASH COMMANDS REGISTRATION ====================
  app.post('/api/v1/admin/commands/register', { preHandler: botAdminGuard }, async (_req, reply) => {
    const rest = new REST({ version: '10' }).setToken(env.discordToken);
    const body = commands.map(cmd => cmd.toJSON());
    await rest.put(Routes.applicationCommands(env.clientId), { body });
    return sendOk(reply, { registeredCount: body.length });
  });
}
