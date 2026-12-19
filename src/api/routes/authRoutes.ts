// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Auth Context Route
// Licensed under MIT License

import type { Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { env } from '../../config/env.js';
import { isBotAdmin, resolvePlayableRpgGuilds, resolveUserGuildContexts } from '../auth/rbac.js';
import { sendOk } from '../utils/httpHelpers.js';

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
}
