// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Guild Economy & RPG Routes (Equal access for guild_admin and guild_manager)
// Licensed under MIT License

import type { Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { getGlobalEconomyRpgConfig } from '../../database/repositories/botSettingsRepo.js';
import {
  addBalance,
  getEconomySummary,
  getRecentTransactions,
  getWallet,
  logTransaction,
  removeBalance,
  resetGuildEconomy,
  searchWallets,
  setWalletBalances,
} from '../../database/repositories/economyRepo.js';
import {
  createItemDefinition,
  deleteItemDefinition,
  getDefaultItemDefinitions,
  getGuildCustomItemDefinitions,
  getItemDefinition,
  updateItemDefinition,
} from '../../database/repositories/inventoryRepo.js';
import { getGuildSettings } from '../../database/repositories/settingsRepo.js';
import { spawnChestDrop } from '../../rpg/rpgDropsService.js';
import { publishRpgHub } from '../../rpg/rpgHubService.js';
import { requireGuildRole } from '../auth/rbac.js';
import { parseIntIdOrReply, sendError, sendOk } from '../utils/httpHelpers.js';
import { nullableSnowflakeSchema, snowflakeSchema } from '../utils/validators.js';
import { rpgItemCreateSchema, rpgItemPatchSchema } from './adminEconomyRoutes.js';

const adjustWalletSchema = z
  .object({
    action: z.enum(['give', 'take', 'set']),
    target: z.enum(['cash', 'bank']).default('cash'),
    amount: z.number().int().min(0).max(100_000_000),
    reason: z.string().trim().max(160).optional(),
  })
  .strict();

const resetSchema = z.object({ confirm: z.literal(true) }).strict();

const channelOverrideSchema = z
  .object({ channelId: nullableSnowflakeSchema.optional() })
  .strict();

export function registerGuildEconomyRoutes(
  app: FastifyInstance,
  client: Client,
  botAdminIds: string[] = env.botAdminIds
): void {
  // Per user specification: Owner/Admin and Bot Manager have equal rights for Economy & RPG
  const accessGuard = requireGuildRole(client, 'guild_manager', botAdminIds);

  app.get('/api/v1/guilds/:guildId/economy/overview', { preHandler: accessGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const settings = getGuildSettings(guildId);
    return sendOk(reply, {
      summary: getEconomySummary(guildId),
      globalLimits: getGlobalEconomyRpgConfig(),
      currency: {
        name: settings.economyCurrencyName,
        emoji: settings.economyCurrencyEmoji,
      },
    });
  });

  app.get('/api/v1/guilds/:guildId/economy/wallets', { preHandler: accessGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const query = req.query as { q?: string; limit?: string };
    const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit ?? '25', 10) || 25));
    const guild = client.guilds.cache.get(guildId);
    const wallets = searchWallets(guildId, query.q ?? '', limit).map(w => {
      const member = guild?.members.cache.get(w.userId);
      const user = member?.user ?? client.users.cache.get(w.userId);
      return {
        ...w,
        username: member?.displayName ?? user?.username ?? null,
        avatarUrl: user?.displayAvatarURL({ size: 64 }) ?? null,
      };
    });
    return sendOk(reply, { wallets });
  });

  app.post('/api/v1/guilds/:guildId/economy/wallets/:userId/adjust', { preHandler: accessGuard }, async (req, reply) => {
    const { guildId, userId } = req.params as { guildId: string; userId: string };
    if (!snowflakeSchema.safeParse(userId).success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid Discord user ID');
    }
    const parsed = adjustWalletSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid wallet adjustment payload', parsed.error.flatten());
    }
    const { action, target, amount, reason } = parsed.data;
    const label = reason || `Panel ${action} (${target}) by ${req.obUserId}`;

    if (action === 'set') {
      const current = getWallet(guildId, userId);
      const nextWallet =
        target === 'bank'
          ? setWalletBalances(guildId, userId, current.balance, amount)
          : setWalletBalances(guildId, userId, amount, current.bank);
      logTransaction(guildId, userId, 'admin', amount - (target === 'bank' ? current.bank : current.balance), label);
      return sendOk(reply, { wallet: nextWallet });
    }

    if (amount <= 0) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Amount must be greater than 0 for give/take');
    }

    if (target === 'cash') {
      if (action === 'give') {
        addBalance(guildId, userId, amount);
        logTransaction(guildId, userId, 'admin', amount, label);
      } else {
        const ok = removeBalance(guildId, userId, amount);
        if (!ok) return sendError(reply, 400, 'INSUFFICIENT_BALANCE', 'User does not have enough cash');
        logTransaction(guildId, userId, 'admin', -amount, label);
      }
    } else {
      const current = getWallet(guildId, userId);
      if (action === 'give') {
        setWalletBalances(guildId, userId, current.balance, current.bank + amount);
        logTransaction(guildId, userId, 'admin', amount, label);
      } else {
        if (current.bank < amount) return sendError(reply, 400, 'INSUFFICIENT_BALANCE', 'User does not have enough in bank');
        setWalletBalances(guildId, userId, current.balance, current.bank - amount);
        logTransaction(guildId, userId, 'admin', -amount, label);
      }
    }

    return sendOk(reply, { wallet: getWallet(guildId, userId) });
  });

  app.get('/api/v1/guilds/:guildId/economy/transactions', { preHandler: accessGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const query = req.query as { userId?: string; limit?: string };
    const limit = Math.min(200, Math.max(1, Number.parseInt(query.limit ?? '50', 10) || 50));
    const userId = query.userId && snowflakeSchema.safeParse(query.userId).success ? query.userId : undefined;
    return sendOk(reply, { transactions: getRecentTransactions(guildId, limit, userId) });
  });

  app.post('/api/v1/guilds/:guildId/economy/reset', { preHandler: accessGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = resetSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Confirmation flag { confirm: true } is required');
    }
    const result = resetGuildEconomy(guildId);
    return sendOk(reply, result);
  });

  // ==================== RPG ITEMS (Custom per-guild + read-only global) ====================
  app.get('/api/v1/guilds/:guildId/economy/items', { preHandler: accessGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    return sendOk(reply, {
      customItems: getGuildCustomItemDefinitions(guildId),
      defaultItems: getDefaultItemDefinitions(),
    });
  });

  app.post('/api/v1/guilds/:guildId/economy/items', { preHandler: accessGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = rpgItemCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid RPG item payload', parsed.error.flatten());
    }
    const d = parsed.data;
    const id = createItemDefinition(
      guildId,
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
      false
    );
    return sendOk(reply, { item: getItemDefinition(id) }, 201);
  });

  app.patch('/api/v1/guilds/:guildId/economy/items/:itemId', { preHandler: accessGuard }, async (req, reply) => {
    const { guildId, itemId: rawId } = req.params as { guildId: string; itemId: string };
    const itemId = parseIntIdOrReply(rawId, reply, 'item ID');
    if (itemId === null) return reply;

    const existing = getItemDefinition(itemId);
    if (!existing || existing.guildId !== guildId || existing.isDefault) {
      return sendError(reply, 404, 'NOT_FOUND', 'Custom RPG item not found in this guild');
    }

    const parsed = rpgItemPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid RPG item update', parsed.error.flatten());
    }
    updateItemDefinition(itemId, parsed.data);
    return sendOk(reply, { item: getItemDefinition(itemId) });
  });

  app.delete('/api/v1/guilds/:guildId/economy/items/:itemId', { preHandler: accessGuard }, async (req, reply) => {
    const { guildId, itemId: rawId } = req.params as { guildId: string; itemId: string };
    const itemId = parseIntIdOrReply(rawId, reply, 'item ID');
    if (itemId === null) return reply;

    const existing = getItemDefinition(itemId);
    if (!existing || existing.guildId !== guildId || existing.isDefault) {
      return sendError(reply, 404, 'NOT_FOUND', 'Custom RPG item not found in this guild');
    }
    deleteItemDefinition(itemId);
    return sendOk(reply, { deleted: true, id: itemId });
  });

  // ==================== HUB & DROPS ====================
  app.post('/api/v1/guilds/:guildId/economy/hub/publish', { preHandler: accessGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = channelOverrideSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid hub publish payload', parsed.error.flatten());
    }
    const res = await publishRpgHub(client, guildId, parsed.data.channelId ?? undefined);
    if (!res.ok) return sendError(reply, 400, 'PUBLISH_FAILED', res.error ?? 'Failed to publish hub');
    return sendOk(reply, res);
  });

  app.post('/api/v1/guilds/:guildId/economy/drops/spawn', { preHandler: accessGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = channelOverrideSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid drop spawn payload', parsed.error.flatten());
    }
    const res = await spawnChestDrop(client, guildId, parsed.data.channelId ?? undefined);
    if (!res.ok) return sendError(reply, 400, 'SPAWN_FAILED', res.error ?? 'Failed to spawn drop');
    return sendOk(reply, res, 201);
  });
}
