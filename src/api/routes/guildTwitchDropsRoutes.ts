// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Twitch Drops Games Routes
// Licensed under MIT License

import type { Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import {
  addGuildTwitchDropsGame,
  ensureDefaultTwitchDropsGameMaterialized,
  getGuildTwitchDropsGameById,
  getGuildTwitchDropsGames,
  removeGuildTwitchDropsGame,
  updateGuildTwitchDropsGame,
} from '../../database/repositories/guildTwitchDropsGamesRepo.js';
import { testTwitchDropsForGuild } from '../../twitchdrops/twitchDropsService.js';
import { requireGuildRole } from '../auth/rbac.js';
import { assertGuildOwnership, parseIntIdOrReply, sendError, sendOk } from '../utils/httpHelpers.js';
import { nullableSnowflakeSchema } from '../utils/validators.js';

const addTwitchDropsGameSchema = z.object({
  gameName: z.string().trim().min(1).max(120),
  channelId: nullableSnowflakeSchema,
}).strict();

const patchTwitchDropsGameSchema = z.object({
  gameName: z.string().trim().min(1).max(120).optional(),
  channelId: nullableSnowflakeSchema,
  isActive: z.boolean().optional(),
}).strict();

const testTwitchDropsSchema = z.object({
  gameName: z.string().trim().min(1).max(120).optional(),
  sendPreview: z.boolean().optional(),
}).strict();

export function registerGuildTwitchDropsRoutes(
  app: FastifyInstance,
  client: Client,
  botAdminIds: string[] = env.botAdminIds
): void {
  const managerGuard = requireGuildRole(client, 'guild_manager', botAdminIds);

  app.get('/api/v1/guilds/:guildId/twitch-drops/games', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    ensureDefaultTwitchDropsGameMaterialized(guildId);
    return sendOk(reply, { games: getGuildTwitchDropsGames(guildId) });
  });

  app.post('/api/v1/guilds/:guildId/twitch-drops/games', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = addTwitchDropsGameSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid Twitch Drops game payload', parsed.error.flatten());
    }

    const game = addGuildTwitchDropsGame(guildId, parsed.data.gameName, parsed.data.channelId ?? null);
    return sendOk(reply, { game, games: getGuildTwitchDropsGames(guildId) }, 201);
  });

  app.patch('/api/v1/guilds/:guildId/twitch-drops/games/:id', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId, id: rawId } = req.params as { guildId: string; id: string };
    const id = parseIntIdOrReply(rawId, reply, 'game ID');
    if (id === null) return reply;

    const existing = getGuildTwitchDropsGameById(id);
    if (!assertGuildOwnership(existing, guildId, reply, 'Twitch Drops game')) return reply;

    const parsed = patchTwitchDropsGameSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid Twitch Drops game update', parsed.error.flatten());
    }

    try {
      const updated = updateGuildTwitchDropsGame(id, parsed.data);
      return sendOk(reply, { game: updated, games: getGuildTwitchDropsGames(guildId) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update game';
      const isUnique = msg.includes('UNIQUE constraint');
      return sendError(reply, isUnique ? 409 : 400, isUnique ? 'CONFLICT' : 'BAD_REQUEST', msg);
    }
  });

  app.delete('/api/v1/guilds/:guildId/twitch-drops/games/:id', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId, id: rawId } = req.params as { guildId: string; id: string };
    const id = parseIntIdOrReply(rawId, reply, 'game ID');
    if (id === null) return reply;

    const existing = getGuildTwitchDropsGameById(id);
    if (!assertGuildOwnership(existing, guildId, reply, 'Twitch Drops game')) return reply;

    removeGuildTwitchDropsGame(id);
    return sendOk(reply, { deleted: true, id, games: getGuildTwitchDropsGames(guildId) });
  });

  app.post('/api/v1/guilds/:guildId/twitch-drops/test', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = testTwitchDropsSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid test payload', parsed.error.flatten());
    }

    const result = await testTwitchDropsForGuild(client, guildId, parsed.data);
    return sendOk(reply, result);
  });
}
