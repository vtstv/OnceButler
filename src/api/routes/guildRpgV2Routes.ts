// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Guild RPG v2 Routes (Boss, Market, Clans, Seasons)
// Equal access for guild_admin and guild_manager
// Licensed under MIT License

import type { Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { getActiveBoss, spawnRaidBoss } from '../../rpg/rpgBossService.js';
import { deleteClanAdmin, getGuildClans } from '../../rpg/rpgClansRepo.js';
import { cancelMarketListing, getActiveMarketListings } from '../../rpg/rpgMarketRepo.js';
import { getSeasonArchive, startNewSeason } from '../../rpg/rpgSeasonsRepo.js';
import { requireGuildRole } from '../auth/rbac.js';
import { parseIntIdOrReply, sendError, sendOk } from '../utils/httpHelpers.js';
import { nullableSnowflakeSchema } from '../utils/validators.js';

const spawnBossSchema = z.object({ channelId: nullableSnowflakeSchema.optional() }).strict();
const startSeasonSchema = z.object({ confirm: z.literal(true), keepItems: z.boolean().default(true) }).strict();

export function registerGuildRpgV2Routes(
  app: FastifyInstance,
  client: Client,
  botAdminIds: string[] = env.botAdminIds
): void {
  const accessGuard = requireGuildRole(client, 'guild_manager', botAdminIds);

  // ==================== RAID BOSS ====================
  app.get('/api/v1/guilds/:guildId/economy/boss', { preHandler: accessGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    return sendOk(reply, { boss: getActiveBoss(guildId) });
  });

  app.post('/api/v1/guilds/:guildId/economy/boss/spawn', { preHandler: accessGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = spawnBossSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid boss spawn payload', parsed.error.flatten());
    }
    const res = await spawnRaidBoss(client, guildId, parsed.data.channelId ?? undefined);
    if (!res.ok) return sendError(reply, 400, 'SPAWN_FAILED', res.error ?? 'Failed to spawn boss');
    return sendOk(reply, res, 201);
  });

  // ==================== MARKET MODERATION ====================
  app.get('/api/v1/guilds/:guildId/economy/market', { preHandler: accessGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    return sendOk(reply, { listings: getActiveMarketListings(guildId, 50) });
  });

  app.delete('/api/v1/guilds/:guildId/economy/market/:listingId', { preHandler: accessGuard }, async (req, reply) => {
    const { guildId, listingId: rawId } = req.params as { guildId: string; listingId: string };
    const listingId = parseIntIdOrReply(rawId, reply, 'listing ID');
    if (listingId === null) return reply;
    const res = cancelMarketListing(guildId, listingId, req.obUserId!, true);
    if (!res.ok) return sendError(reply, 400, 'CANCEL_FAILED', res.error ?? 'Failed to cancel listing');
    return sendOk(reply, { cancelled: true, id: listingId });
  });

  // ==================== CLANS ====================
  app.get('/api/v1/guilds/:guildId/economy/clans', { preHandler: accessGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    return sendOk(reply, { clans: getGuildClans(guildId) });
  });

  app.delete('/api/v1/guilds/:guildId/economy/clans/:clanId', { preHandler: accessGuard }, async (req, reply) => {
    const { guildId, clanId: rawId } = req.params as { guildId: string; clanId: string };
    const clanId = parseIntIdOrReply(rawId, reply, 'clan ID');
    if (clanId === null) return reply;
    const deleted = deleteClanAdmin(guildId, clanId);
    if (!deleted) return sendError(reply, 404, 'NOT_FOUND', 'Clan not found');
    return sendOk(reply, { deleted: true, id: clanId });
  });

  // ==================== SEASONS ====================
  app.get('/api/v1/guilds/:guildId/economy/seasons', { preHandler: accessGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    return sendOk(reply, { seasons: getSeasonArchive(guildId) });
  });

  app.post('/api/v1/guilds/:guildId/economy/seasons/start', { preHandler: accessGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = startSeasonSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Confirmation { confirm: true } required');
    }
    const res = await startNewSeason(client, guildId, parsed.data.keepItems);
    return sendOk(reply, res, 201);
  });
}
