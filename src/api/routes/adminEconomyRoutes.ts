// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Bot Admin Global Economy & RPG Routes
// Licensed under MIT License

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import {
  getGlobalEconomyRpgConfig,
  setGlobalEconomyRpgConfig,
} from '../../database/repositories/botSettingsRepo.js';
import {
  createItemDefinition,
  deleteAnyItemDefinition,
  getDefaultItemDefinitions,
  getItemDefinition,
  updateItemDefinition,
} from '../../database/repositories/inventoryRepo.js';
import { requireBotAdmin } from '../auth/rbac.js';
import { parseIntIdOrReply, sendError, sendOk } from '../utils/httpHelpers.js';

const globalConfigPutSchema = z
  .object({
    maxDailyReward: z.number().int().min(10).max(1_000_000).optional(),
    maxWorkReward: z.number().int().min(10).max(1_000_000).optional(),
    minWorkCooldownMinutes: z.number().int().min(1).max(1440).optional(),
    maxBankInterest: z.number().min(0).max(1).optional(),
    maxTransferFee: z.number().min(0).max(0.5).optional(),
    maxDuelBet: z.number().int().min(10).max(10_000_000).optional(),
    minHuntCooldownMinutes: z.number().int().min(1).max(1440).optional(),
    minDropIntervalMinutes: z.number().int().min(10).max(1440).optional(),
    maxDropCoins: z.number().int().min(10).max(1_000_000).optional(),
    allowPveGlobal: z.boolean().optional(),
    allowDropsGlobal: z.boolean().optional(),
    allowDuelsCoinsGlobal: z.boolean().optional(),
  })
  .strict();

export const rpgItemCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(300).default(''),
    type: z.enum(['weapon', 'offhand', 'head', 'armor', 'gloves', 'boots', 'amulet', 'ring', 'accessory', 'potion']),
    rarity: z.enum(['common', 'uncommon', 'rare', 'epic', 'legendary']).default('common'),
    price: z.number().int().min(1).max(10_000_000),
    attackBonus: z.number().int().min(0).max(500).default(0),
    defenseBonus: z.number().int().min(0).max(500).default(0),
    healthBonus: z.number().int().min(0).max(500).default(0),
    critChanceBonus: z.number().int().min(0).max(100).default(0),
    energyRestore: z.number().int().min(0).max(100).default(0),
    moodRestore: z.number().int().min(0).max(100).default(0),
  })
  .strict();

export const rpgItemPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().max(300).optional(),
    type: z.enum(['weapon', 'offhand', 'head', 'armor', 'gloves', 'boots', 'amulet', 'ring', 'accessory', 'potion']).optional(),
    rarity: z.enum(['common', 'uncommon', 'rare', 'epic', 'legendary']).optional(),
    price: z.number().int().min(1).max(10_000_000).optional(),
    attackBonus: z.number().int().min(0).max(500).optional(),
    defenseBonus: z.number().int().min(0).max(500).optional(),
    healthBonus: z.number().int().min(0).max(500).optional(),
    critChanceBonus: z.number().int().min(0).max(100).optional(),
    energyRestore: z.number().int().min(0).max(100).optional(),
    moodRestore: z.number().int().min(0).max(100).optional(),
    enabled: z.boolean().optional(),
  })
  .strict();

export function registerAdminEconomyRoutes(
  app: FastifyInstance,
  botAdminIds: string[] = env.botAdminIds
): void {
  const botAdminGuard = requireBotAdmin(botAdminIds);

  app.get('/api/v1/admin/economy/config', { preHandler: botAdminGuard }, async (_req, reply) => {
    return sendOk(reply, { config: getGlobalEconomyRpgConfig() });
  });

  app.put('/api/v1/admin/economy/config', { preHandler: botAdminGuard }, async (req, reply) => {
    const parsed = globalConfigPutSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid global economy config', parsed.error.flatten());
    }
    const config = setGlobalEconomyRpgConfig(parsed.data);
    return sendOk(reply, { config });
  });

  app.get('/api/v1/admin/economy/default-items', { preHandler: botAdminGuard }, async (_req, reply) => {
    return sendOk(reply, { items: getDefaultItemDefinitions() });
  });

  app.post('/api/v1/admin/economy/default-items', { preHandler: botAdminGuard }, async (req, reply) => {
    const parsed = rpgItemCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid RPG item payload', parsed.error.flatten());
    }
    const d = parsed.data;
    const id = createItemDefinition(
      'global',
      d.name,
      d.description,
      d.type,
      d.rarity,
      d.price,
      {
        attackBonus: d.attackBonus,
        defenseBonus: d.defenseBonus,
        healthBonus: d.healthBonus,
        critChanceBonus: d.critChanceBonus,
        energyRestore: d.energyRestore,
        moodRestore: d.moodRestore,
      },
      true
    );
    return sendOk(reply, { item: getItemDefinition(id) }, 201);
  });

  app.patch('/api/v1/admin/economy/default-items/:id', { preHandler: botAdminGuard }, async (req, reply) => {
    const { id: rawId } = req.params as { id: string };
    const id = parseIntIdOrReply(rawId, reply, 'item ID');
    if (id === null) return reply;

    const existing = getItemDefinition(id);
    if (!existing || !existing.isDefault) {
      return sendError(reply, 404, 'NOT_FOUND', 'Default RPG item not found');
    }

    const parsed = rpgItemPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid RPG item update', parsed.error.flatten());
    }
    updateItemDefinition(id, parsed.data);
    return sendOk(reply, { item: getItemDefinition(id) });
  });

  app.delete('/api/v1/admin/economy/default-items/:id', { preHandler: botAdminGuard }, async (req, reply) => {
    const { id: rawId } = req.params as { id: string };
    const id = parseIntIdOrReply(rawId, reply, 'item ID');
    if (id === null) return reply;

    const existing = getItemDefinition(id);
    if (!existing || !existing.isDefault) {
      return sendError(reply, 404, 'NOT_FOUND', 'Default RPG item not found');
    }
    deleteAnyItemDefinition(id);
    return sendOk(reply, { deleted: true, id });
  });
}
