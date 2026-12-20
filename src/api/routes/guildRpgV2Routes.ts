// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Guild RPG v2 Routes (Boss, Market, Clans, Seasons)
// Equal access for guild_admin and guild_manager
// Licensed under MIT License

import type { Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { getActiveBoss, getBossById, spawnRaidBoss, syncBossDiscordMessage } from '../../rpg/rpgBossService.js';
import { deleteClanAdmin, getGuildClans } from '../../rpg/rpgClansRepo.js';
import { cancelMarketListing, getActiveMarketListings } from '../../rpg/rpgMarketRepo.js';
import {
  awardSeasonPrizeRoles,
  getSeasonArchive,
  previewNewSeason,
  startNewSeason,
} from '../../rpg/rpgSeasonsRepo.js';
import {
  WIPE_CONFIRMATION_PHRASE,
  previewServerWipe,
  wipeGuildRpgServer,
} from '../../rpg/rpgWipeRepo.js';
import { requireGuildRole } from '../auth/rbac.js';
import { parseIntIdOrReply, sendError, sendOk } from '../utils/httpHelpers.js';
import { nullableSnowflakeSchema } from '../utils/validators.js';

const spawnBossSchema = z.object({ channelId: nullableSnowflakeSchema.optional() }).strict();

const seasonOptionsSchema = {
  keepItems: z.boolean(),
  resetWallets: z.boolean(),
  resetTransactions: z.boolean(),
  resetQuests: z.boolean(),
  resetDrops: z.boolean(),
  cancelPendingDuels: z.boolean(),
  closeActiveBoss: z.boolean(),
  settleMarketListings: z.boolean(),
};

const previewSeasonSchema = z.object(seasonOptionsSchema).strict();

const startSeasonSchema = z
  .object({
    confirm: z.literal(true),
    expectedSeasonNumber: z.number().int().positive(),
    previewToken: z.string().min(16).max(1024),
    ...seasonOptionsSchema,
  })
  .strict();

const wipeOptionsSchema = {
  includeShop: z.boolean(),
  includeCustomItems: z.boolean(),
};

const previewWipeSchema = z.object(wipeOptionsSchema).strict();

const executeWipeSchema = z
  .object({
    confirm: z.literal(true),
    confirmText: z.literal(WIPE_CONFIRMATION_PHRASE),
    previewToken: z.string().min(16).max(1024),
    ...wipeOptionsSchema,
  })
  .strict();

export function registerGuildRpgV2Routes(
  app: FastifyInstance,
  client: Client,
  botAdminIds: string[] = env.botAdminIds
): void {
  const accessGuard = requireGuildRole(client, 'guild_manager', botAdminIds);
  const adminGuard = requireGuildRole(client, 'guild_admin', botAdminIds);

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

  app.post('/api/v1/guilds/:guildId/economy/boss/:bossId/sync', { preHandler: accessGuard }, async (req, reply) => {
    const { guildId, bossId: rawId } = req.params as { guildId: string; bossId: string };
    const bossId = parseIntIdOrReply(rawId, reply, 'boss ID');
    if (bossId === null) return reply;
    const boss = getBossById(bossId, guildId);
    if (!boss) return sendError(reply, 404, 'NOT_FOUND', 'Boss not found in this guild');
    const syncRes = await syncBossDiscordMessage(client, bossId);
    return sendOk(reply, { bossId, ...syncRes });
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

  app.post('/api/v1/guilds/:guildId/economy/seasons/preview', { preHandler: accessGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = previewSeasonSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid season preview payload', parsed.error.flatten());
    }
    return sendOk(reply, previewNewSeason(guildId, parsed.data));
  });

  app.post('/api/v1/guilds/:guildId/economy/seasons/start', { preHandler: accessGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = startSeasonSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        'Explicit reset flags, expectedSeasonNumber, previewToken, and confirm: true are required',
        parsed.error.flatten()
      );
    }
    const res = await startNewSeason(client, guildId, {
      keepItems: parsed.data.keepItems,
      resetWallets: parsed.data.resetWallets,
      resetTransactions: parsed.data.resetTransactions,
      resetQuests: parsed.data.resetQuests,
      resetDrops: parsed.data.resetDrops,
      cancelPendingDuels: parsed.data.cancelPendingDuels,
      closeActiveBoss: parsed.data.closeActiveBoss,
      settleMarketListings: parsed.data.settleMarketListings,
      expectedSeasonNumber: parsed.data.expectedSeasonNumber,
      previewToken: parsed.data.previewToken,
      actorId: req.obUserId ?? null,
    });
    if (!res.ok) {
      return sendError(reply, 409, res.code ?? 'SEASON_CONFLICT', res.error ?? 'Season transition rejected');
    }
    return sendOk(reply, res, 201);
  });

  app.post(
    '/api/v1/guilds/:guildId/economy/seasons/:seasonNumber/retry-prizes',
    { preHandler: accessGuard },
    async (req, reply) => {
      const { guildId, seasonNumber: rawNum } = req.params as { guildId: string; seasonNumber: string };
      const seasonNumber = parseIntIdOrReply(rawNum, reply, 'season number');
      if (seasonNumber === null) return reply;
      const res = await awardSeasonPrizeRoles(client, guildId, seasonNumber);
      if (res.prizeResults.length === 0 && !res.ok) {
        return sendError(reply, 404, 'NOT_FOUND', 'Archived season not found');
      }
      return sendOk(reply, { seasonNumber, ...res });
    }
  );

  // ==================== FULL SERVER WIPE (guild_admin only) ====================
  app.post('/api/v1/guilds/:guildId/economy/wipe/preview', { preHandler: adminGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = previewWipeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid server wipe preview payload', parsed.error.flatten());
    }
    return sendOk(reply, previewServerWipe(guildId, parsed.data));
  });

  app.post('/api/v1/guilds/:guildId/economy/wipe', { preHandler: adminGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = executeWipeSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        `Explicit wipe flags, previewToken, confirm: true, and confirmText: "${WIPE_CONFIRMATION_PHRASE}" are required`,
        parsed.error.flatten()
      );
    }
    const res = await wipeGuildRpgServer(client, guildId, {
      includeShop: parsed.data.includeShop,
      includeCustomItems: parsed.data.includeCustomItems,
      previewToken: parsed.data.previewToken,
      confirmText: parsed.data.confirmText,
      actorId: req.obUserId ?? null,
    });
    if (!res.ok) {
      return sendError(reply, 409, res.code ?? 'WIPE_CONFLICT', res.error ?? 'Server wipe rejected');
    }
    return sendOk(reply, res);
  });
}
