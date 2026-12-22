// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Web RPG Contracts Routes
// Licensed under MIT License

import type { Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { getGuildSettings } from '../../database/repositories/settingsRepo.js';
import {
  claimContractTierReward,
  exchangeContractTokens,
  executeContractAttempt,
  getContractsState,
} from '../../rpg/rpgContractsService.js';
import { requireGuildMember } from '../auth/rbac.js';
import { sendError, sendOk } from '../utils/httpHelpers.js';

const attemptSchema = z.object({
  targetId: z.string().trim().min(1).max(64),
  approach: z.enum(['attack', 'stealth', 'scout']),
  expectedEnergyCost: z.number().int().positive().max(500),
  expectedEnemyPower: z.number().int().positive().max(5000),
  idempotencyKey: z.string().trim().min(4).max(128),
});

const rewardSchema = z.object({
  tier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  choice: z.enum(['shards', 'tokens']),
});

const exchangeSchema = z.object({
  offerId: z.enum(['shards_small', 'shards_pack']),
});

export function registerGuildRpgContractsRoutes(
  app: FastifyInstance,
  client: Client,
  botAdminIds: string[] = env.botAdminIds
): void {
  const guard = requireGuildMember(client, botAdminIds);
  const base = '/api/v1/guilds/:guildId/rpg-game/contracts';

  function getContext(request: { params: unknown; obUserId?: string }) {
    const guildId = (request.params as { guildId: string }).guildId;
    const userId = request.obUserId!;
    const settings = getGuildSettings(guildId);
    return { guildId, userId, settings };
  }

  app.get(base, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    return sendOk(reply, getContractsState(guildId, userId, settings));
  });

  app.post(`${base}/attempt`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    const parsed = attemptSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'BAD_REQUEST', 'Invalid contract attempt payload');
    }
    const res = executeContractAttempt({
      guildId,
      userId,
      ...parsed.data,
      settings,
    });
    if (!res.ok) {
      const httpStatus = res.code === 'DISABLED' ? 403 : 409;
      return sendError(reply, httpStatus, res.code ?? 'CONTRACT_FAILED', res.error ?? 'Contract attempt failed', {
        requiredEnergy: res.requiredEnergy,
        actualOffer: res.actualOffer,
        nextAttemptAtMs: res.nextAttemptAtMs,
        dailyResetAtMs: res.dailyResetAtMs,
        dailyWinsUsed: res.dailyWinsUsed,
        dailyWinLimit: res.dailyWinLimit,
      });
    }
    return sendOk(reply, res);
  });

  app.post(`${base}/reward`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    const parsed = rewardSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'BAD_REQUEST', 'Invalid contract reward payload');
    }
    const res = claimContractTierReward({
      guildId,
      userId,
      tier: parsed.data.tier,
      choice: parsed.data.choice,
      settings,
    });
    if (!res.ok) {
      return sendError(reply, res.code === 'DISABLED' ? 403 : 409, res.code ?? 'REWARD_FAILED', res.error ?? 'Reward claim failed');
    }
    return sendOk(reply, res);
  });

  app.post(`${base}/exchange`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    const parsed = exchangeSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'BAD_REQUEST', 'Invalid exchange payload');
    }
    const res = exchangeContractTokens({
      guildId,
      userId,
      offerId: parsed.data.offerId,
      settings,
    });
    if (!res.ok) {
      return sendError(reply, res.code === 'DISABLED' ? 403 : 409, res.code ?? 'EXCHANGE_FAILED', res.error ?? 'Exchange failed');
    }
    return sendOk(reply, res);
  });
}
