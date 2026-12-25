// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Fastify HTTP Server
// Licensed under MIT License

import Fastify, { type FastifyInstance } from 'fastify';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import type { Client } from 'discord.js';
import { env } from '../config/env.js';
import './types.js';
import type { BotModuleKey } from '../config/moduleAccess.js';
import { isModuleAllowedForGuild } from '../database/repositories/moduleAccessRepo.js';
import { isBotAdmin } from './auth/rbac.js';
import { SNOWFLAKE_REGEX } from './utils/validators.js';
import { createHmacAuthHook, NonceReplayCache } from './middleware/hmacAuth.js';
import { registerAuthRoutes } from './routes/authRoutes.js';
import { registerAdminRoutes } from './routes/adminRoutes.js';
import { registerAdminEconomyRoutes } from './routes/adminEconomyRoutes.js';
import { registerGuildCommunityRoutes } from './routes/guildCommunityRoutes.js';
import { registerGuildEconomyRoutes } from './routes/guildEconomyRoutes.js';
import { registerGuildRpgV2Routes } from './routes/guildRpgV2Routes.js';
import { registerGuildRpgGameRoutes } from './routes/guildRpgGameRoutes.js';
import { registerGuildRpgGameActionsRoutes } from './routes/guildRpgGameActionsRoutes.js';
import { registerGuildMetaRoutes } from './routes/guildMetaRoutes.js';
import { registerGuildModulesRoutes } from './routes/guildModulesRoutes.js';
import { registerGuildExtendedModulesRoutes } from './routes/guildExtendedModulesRoutes.js';
import { registerGuildTwitchDropsRoutes } from './routes/guildTwitchDropsRoutes.js';
import { registerGuildAiRoutes } from './routes/guildAiRoutes.js';
import { registerGuildAiDigestRoutes } from './routes/guildAiDigestRoutes.js';
import { registerHealthRoutes } from './routes/healthRoutes.js';
import { setRpgFeedClient } from '../rpg/rpgFeedPublisher.js';

export interface ControlApiOptions {
  hmacSecret?: string;
  botAdminIds?: string[];
  logger?: boolean;
  nonceCache?: NonceReplayCache;
}

let activeServer: FastifyInstance | null = null;

export async function createControlApiServer(
  client: Client,
  options: ControlApiOptions = {}
): Promise<FastifyInstance> {
  const secret = options.hmacSecret ?? env.apiHmacSecret;
  const botAdminIds = options.botAdminIds ?? env.botAdminIds;
  setRpgFeedClient(client);

  const app = Fastify({
    logger: options.logger ?? {
      level: 'info',
      redact: [
        'req.headers["x-ob-signature"]',
        'req.headers.authorization',
        'req.headers.cookie',
        'req.body.requestSecret',
        'req.body.previousRequestSecret',
        'req.body.code',
        'req.body.steamNewsGeminiKey',
        'req.body.steamNewsTokenHarborKey',
        'req.body.aiApiKey',
        'req.body.aiDigestApiKey',
        'req.body.imageGenApiKey',
        'req.body.twitchDropsApiKey',
        'req.body.streamAlertsTwitchClientSecret',
      ],
    },
    bodyLimit: 256 * 1024, // 256 KB strict cap
    trustProxy: true,
  });

  await app.register(helmet, {
    contentSecurityPolicy: false,
  });

  await app.register(rateLimit, {
    max: 120,
    timeWindow: '1 minute',
  });

  // Preserve exact raw bytes for HMAC body digest verification
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_req, body, done) => {
    const raw = Buffer.isBuffer(body) ? body : Buffer.from(body);
    _req.rawBody = raw;
    if (raw.length === 0) {
      done(null, {});
      return;
    }
    try {
      done(null, JSON.parse(raw.toString('utf8')));
    } catch (err) {
      const parseErr = err as Error & { statusCode?: number };
      parseErr.statusCode = 400;
      done(parseErr, undefined);
    }
  });

  app.addHook('preValidation', createHmacAuthHook(secret, options.nonceCache));

  const ROUTE_MODULE_RULES: Array<[RegExp, BotModuleKey]> = [
    [/^\/api\/v1\/guilds\/(\d{17,20})\/(?:economy|rpg)(?:\/|$)/, 'economy'],
    [/^\/api\/v1\/guilds\/(\d{17,20})\/ai-digest(?:\/|$)/, 'aiDigest'],
    [/^\/api\/v1\/guilds\/(\d{17,20})\/ai(?:\/|$)/, 'ai'],
    [/^\/api\/v1\/guilds\/(\d{17,20})\/steam-games(?:\/|$)/, 'steamNews'],
    [/^\/api\/v1\/guilds\/(\d{17,20})\/events(?:\/|$)/, 'eventNotifications'],
    [/^\/api\/v1\/guilds\/(\d{17,20})\/(?:triggers|roles|custom-roles)(?:\/|$)/, 'dynamicRoles'],
    [/^\/api\/v1\/guilds\/(\d{17,20})\/reaction-roles(?:\/|$)/, 'reactionRoles'],
    [/^\/api\/v1\/guilds\/(\d{17,20})\/giveaways(?:\/|$)/, 'giveaways'],
    [/^\/api\/v1\/guilds\/(\d{17,20})\/leveling(?:\/|$)/, 'leveling'],
    [/^\/api\/v1\/guilds\/(\d{17,20})\/twitch-drops(?:\/|$)/, 'twitchDrops'],
    [/^\/api\/v1\/guilds\/(\d{17,20})\/tickets(?:\/|$)/, 'tickets'],
    [/^\/api\/v1\/guilds\/(\d{17,20})\/lfg(?:\/|$)/, 'lfg'],
    [/^\/api\/v1\/guilds\/(\d{17,20})\/stream-feeds(?:\/|$)/, 'streamAlerts'],
    [/^\/api\/v1\/guilds\/(\d{17,20})\/birthdays(?:\/|$)/, 'birthdays'],
  ];

  app.addHook('preHandler', async (request, reply) => {
    const userId = request.obUserId;
    if (userId && isBotAdmin(userId, botAdminIds)) return;
    const rawPath = (request.url || '').split('?')[0];
    for (const [regex, moduleKey] of ROUTE_MODULE_RULES) {
      const m = rawPath.match(regex);
      if (m && SNOWFLAKE_REGEX.test(m[1])) {
        if (!isModuleAllowedForGuild(m[1], moduleKey)) {
          reply.code(403).send({
            success: false,
            error: {
              code: 'MODULE_RESTRICTED',
              message: `Module "${moduleKey}" is not enabled for this server`,
            },
            meta: { timestamp: Date.now() },
          });
          return reply;
        }
        return;
      }
    }
  });

  app.setErrorHandler((error, _request, reply) => {
    const err = error as Error & { statusCode?: number; code?: string };
    const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
    const code = status === 429 ? 'RATE_LIMITED' : status === 400 ? 'BAD_REQUEST' : 'INTERNAL_ERROR';
    const message = status >= 500 ? 'Internal server error' : err.message;

    if (status >= 500) {
      app.log.error(error);
    }

    reply.code(status).send({
      success: false,
      error: { code, message },
      meta: { timestamp: Date.now() },
    });
  });

  app.setNotFoundHandler((_request, reply) => {
    reply.code(404).send({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Endpoint not found' },
      meta: { timestamp: Date.now() },
    });
  });

  registerHealthRoutes(app, client);
  registerAuthRoutes(app, client, botAdminIds);
  registerGuildMetaRoutes(app, client, botAdminIds);
  registerGuildModulesRoutes(app, client, botAdminIds);
  registerGuildCommunityRoutes(app, client, botAdminIds);
  registerGuildEconomyRoutes(app, client, botAdminIds);
  registerGuildRpgV2Routes(app, client, botAdminIds);
  registerGuildRpgGameRoutes(app, client, botAdminIds);
  registerGuildRpgGameActionsRoutes(app, client, botAdminIds);
  registerGuildExtendedModulesRoutes(app, client, botAdminIds);
  registerGuildTwitchDropsRoutes(app, client, botAdminIds);
  registerGuildAiRoutes(app, client, botAdminIds);
  registerGuildAiDigestRoutes(app, client, botAdminIds);
  registerAdminRoutes(app, client, botAdminIds);
  registerAdminEconomyRoutes(app, botAdminIds);

  return app;
}

export async function startControlApi(client: Client): Promise<FastifyInstance | null> {
  if (!env.apiEnabled) {
    return null;
  }

  const app = await createControlApiServer(client);
  await app.listen({ port: env.apiPort, host: env.apiBindHost });
  activeServer = app;
  console.log(`[CONTROL API] Listening on http://${env.apiBindHost}:${env.apiPort}`);
  return app;
}

export async function stopControlApi(): Promise<void> {
  if (activeServer) {
    await activeServer.close();
    activeServer = null;
  }
}
