// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Auth Context Route
// Licensed under MIT License

import type { Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import {
  cancelDeviceAuthByBrowser,
  checkDeviceAuthRateLimit,
  consumeDeviceAuthRequest,
  createDeviceAuthRequest,
  denyDeviceAuthRequest,
  getDeviceAuthStatus,
} from '../../rpg/rpgDeviceAuthRepo.js';
import { isBotAdmin, resolvePlayableRpgGuilds, resolveUserGuildContexts } from '../auth/rbac.js';
import { sendError, sendOk } from '../utils/httpHelpers.js';

const deviceStartSchema = z
  .object({
    previousRequestId: z.string().regex(/^[a-f0-9]{32}$/).optional(),
    previousRequestSecret: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  })
  .strict();

const deviceReqSchema = z
  .object({
    requestId: z.string().regex(/^[a-f0-9]{32}$/),
    requestSecret: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();

export function registerAuthRoutes(
  app: FastifyInstance,
  client: Client,
  botAdminIds: string[] = env.botAdminIds
): void {
  app.get('/api/v1/auth/context', async (request, reply) => {
    const userId = request.obUserId!;
    const guilds = await resolveUserGuildContexts(client, userId, botAdminIds);

    return sendOk(reply, {
      userId,
      isBotAdmin: isBotAdmin(userId, botAdminIds),
      guilds,
    });
  });

  app.get('/api/v1/auth/rpg-guilds', async (request, reply) => {
    const userId = request.obUserId!;
    const guilds = await resolvePlayableRpgGuilds(client, userId, botAdminIds);

    return sendOk(reply, {
      userId,
      isBotAdmin: isBotAdmin(userId, botAdminIds),
      guilds,
    });
  });

  // ==================== DESKTOP DISCORD DEVICE LOGIN (rpg.murr.li only) ====================
  app.post('/api/v1/auth/device/start', async (request, reply) => {
    if (!checkDeviceAuthRateLimit('api_device_start_global', 60, 60 * 1000)) {
      return sendError(reply, 429, 'RATE_LIMITED', 'Too many login requests, please wait');
    }
    const parsed = deviceStartSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid device login start payload');
    }
    const created = createDeviceAuthRequest({
      previousRequestId: parsed.data.previousRequestId,
      previousRequestSecret: parsed.data.previousRequestSecret,
    });
    return sendOk(reply, created, 201);
  });

  app.post('/api/v1/auth/device/status', async (request, reply) => {
    const parsed = deviceReqSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid device login status payload');
    }
    const result = getDeviceAuthStatus(parsed.data.requestId, parsed.data.requestSecret);
    if (result.status === 'not_found') {
      return sendError(reply, 404, 'DEVICE_AUTH_NOT_FOUND', 'Login request not found');
    }
    return sendOk(reply, result);
  });

  app.post('/api/v1/auth/device/cancel', async (request, reply) => {
    const parsed = deviceReqSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid device login cancel payload');
    }
    const cancelled = cancelDeviceAuthByBrowser(parsed.data.requestId, parsed.data.requestSecret);
    return sendOk(reply, { cancelled });
  });

  app.post('/api/v1/auth/device/consume', async (request, reply) => {
    const parsed = deviceReqSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid device login consume payload');
    }
    const consumed = consumeDeviceAuthRequest(parsed.data.requestId, parsed.data.requestSecret);
    if (!consumed.ok) {
      const status =
        consumed.code === 'EXPIRED'
          ? 410
          : consumed.code === 'INVALID_SECRET'
            ? 403
            : consumed.code === 'NOT_FOUND'
              ? 404
              : consumed.code === 'DENIED'
                ? 403
                : 409;
      return sendError(reply, status, consumed.code, 'Device login could not be completed');
    }

    // Re-verify live Discord guild RPG access before allowing the BFF to mint a game session
    const playableGuilds = await resolvePlayableRpgGuilds(client, consumed.user.id, botAdminIds);
    if (playableGuilds.length === 0) {
      denyDeviceAuthRequest(parsed.data.requestId, 'NO_RPG_ACCESS');
      return sendError(reply, 403, 'NO_RPG_ACCESS', 'Account does not have access to any RPG server');
    }

    return sendOk(reply, {
      user: consumed.user,
      authScope: 'rpg_game',
    });
  });
}
