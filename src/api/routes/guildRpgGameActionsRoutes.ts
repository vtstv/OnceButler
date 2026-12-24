// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Web RPG Player Mutation Routes
// Licensed under MIT License

import { EmbedBuilder, TextChannel, type Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import {
  addBalance,
  depositToBank,
  getShopItem,
  logTransaction,
  removeBalance,
  updateWallet,
  withdrawFromBank,
} from '../../database/repositories/economyRepo.js';
import {
  equipItem,
  getItemDefinition,
  isValidEquipSlot,
  purchaseItemDefinition,
} from '../../database/repositories/inventoryRepo.js';
import { getGuildSettings } from '../../database/repositories/settingsRepo.js';
import { doUnequip, doUse } from '../../bot/commands/inventory/actions.js';
import { checkWalletAchievements, selectActiveTitle } from '../../rpg/rpgAchievements.js';
import { executeDailyClaim, executePlayerTransfer, executeWorkClaim } from '../../rpg/rpgActions.js';
import { executeBankDeposit, executeBankWithdraw } from '../../rpg/rpgBankService.js';
import { executeBossHit, syncBossDiscordMessage } from '../../rpg/rpgBossService.js';
import { createClan, donateToClan, joinClan, leaveClan, upgradeClan } from '../../rpg/rpgClansRepo.js';
import { performPetAction, selectRpgClass } from '../../rpg/rpgClassesPets.js';
import { MOUNT_KEYS, performMountAction } from '../../rpg/rpgMounts.js';
import { executeHunt } from '../../rpg/rpgCombat.js';
import { craftMinorEnergyPotion, salvageBulkItems, salvageItem, upgradeItem } from '../../rpg/rpgCraftService.js';
import { executeCampfireRest } from '../../rpg/rpgEnergyService.js';
import { flushRpgEventById } from '../../rpg/rpgFeedPublisher.js';
import { claimRpgDropAtomic } from '../../rpg/rpgDropsRepo.js';
import { buildDuelChallengeButtons } from '../../rpg/rpgDuelButtonHandler.js';
import { registerWebRpgCasinoRoutes } from './guildRpgCasinoRoutes.js';
import { registerWebRpgMpRoutes } from './guildRpgMpRoutes.js';
import { registerGuildRpgContractsRoutes } from './guildRpgContractsRoutes.js';
import { acceptWebDuel, cancelOrDeclineWebDuel, createWebDuelChallenge } from '../../rpg/rpgDuelService.js';
import { getCurrencyEmoji, localizeRpgItemName, resolveChallengeChannelId, resolveEconomyLocale, tRpg } from '../../rpg/rpgFormat.js';
import { buyMarketListing, cancelMarketListing, createMarketListing } from '../../rpg/rpgMarketRepo.js';
import { claimDailyQuest, incrementQuestProgress, type QuestKey } from '../../rpg/rpgQuestsService.js';
import { executeRobbery } from '../../rpg/rpgRobService.js';
import {
  fulfillRolePurchase,
  getRolePurchaseById,
  getRolePurchasesForUser,
  purchaseShopRoleSafe,
} from '../../rpg/rpgRolePurchaseService.js';
import { randomInt } from '../../utils/random.js';
import { requireGuildMember } from '../auth/rbac.js';
import { sendError, sendOk } from '../utils/httpHelpers.js';
import { SNOWFLAKE_REGEX } from '../utils/validators.js';

const amountSchema = z.object({ amount: z.number().int().positive().max(1_000_000_000) });
const paySchema = z.object({
  toUserId: z.string().regex(SNOWFLAKE_REGEX),
  amount: z.number().int().positive().max(1_000_000_000),
});
const huntSchema = z.object({
  difficulty: z.enum(['easy', 'normal', 'hard', 'boss']),
  encounter: z.enum(['attack', 'stealth', 'scout']).optional().default('attack'),
});
const bossHitSchema = z.object({
  mode: z.enum(['hit', 'heavy']).optional().default('hit'),
  bossId: z.number().int().positive().optional(),
});
const craftUpgradeSchema = z.object({
  itemId: z.number().int().positive(),
  inventoryId: z.number().int().positive().optional(),
  safe: z.boolean().optional().default(false),
});
const itemIdSchema = z.object({
  itemId: z.number().int().positive(),
  inventoryId: z.number().int().positive().optional(),
});
const salvageBulkSchema = z.object({
  mode: z.enum(['duplicates', 'common', 'common_uncommon']),
});
const marketListSchema = z.object({
  itemId: z.number().int().positive(),
  inventoryId: z.number().int().positive().optional(),
  price: z.number().int().positive().max(100_000_000),
});
const clanCreateSchema = z.object({ name: z.string().trim().min(2).max(28) });
const classSchema = z.object({ classKey: z.enum(['warrior', 'rogue', 'mage', 'guardian']) });
const genderSchema = z.object({ gender: z.enum(['male', 'female']) });
const avatarModeSchema = z.object({ avatarMode: z.enum(['discord', 'class']) });
const petSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('buy'),
    petKey: z.enum(['fox', 'wolf', 'owl', 'cat']),
  }),
  z.object({
    action: z.literal('select'),
    petKey: z.enum(['fox', 'wolf', 'owl', 'cat']),
  }),
  z.object({
    action: z.literal('upgrade'),
    petKey: z.enum(['fox', 'wolf', 'owl', 'cat']),
    expectedLevel: z.number().int().min(1).max(5),
    expectedCostCoins: z.number().int().min(0),
    expectedCostShards: z.number().int().min(0),
  }),
]);
const mountKeySchema = z.enum(MOUNT_KEYS as unknown as [string, ...string[]]);
const mountSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('buy'),
    mountKey: mountKeySchema,
  }),
  z.object({
    action: z.literal('select'),
    mountKey: mountKeySchema,
  }),
  z.object({
    action: z.literal('upgrade'),
    mountKey: mountKeySchema,
    expectedLevel: z.number().int().min(1).max(5),
    expectedCostCoins: z.number().int().min(0),
    expectedCostShards: z.number().int().min(0),
  }),
]);
const titleSchema = z.object({
  titleId: z.string().trim().max(64).nullable(),
});
const robSchema = z.object({ targetUserId: z.string().regex(SNOWFLAKE_REGEX) });
const duelChallengeSchema = z.object({
  opponentId: z.string().regex(SNOWFLAKE_REGEX),
  betCoins: z.number().int().min(0).max(1_000_000).optional().default(0),
});
const shopBuySchema = z.object({ quantity: z.number().int().min(1).max(99).default(1) });
const roleBuySchema = z.object({ idempotencyKey: z.string().trim().min(1).max(128).optional() });
const flipSchema = z.object({
  bet: z.number().int().positive().max(1_000_000),
  choice: z.enum(['heads', 'tails']),
});
const slotsSchema = z.object({ bet: z.number().int().positive().max(1_000_000) });

const SLOT_SYMBOLS = ['🍒', '🍋', '🔔', '💎', '7️⃣', '⚔️'];

export function registerGuildRpgGameActionsRoutes(
  app: FastifyInstance,
  client: Client,
  botAdminIds: string[] = env.botAdminIds
): void {
  const guard = requireGuildMember(client, botAdminIds);
  const base = '/api/v1/guilds/:guildId/rpg-game';

  function getContext(request: { params: unknown; obUserId?: string }) {
    const guildId = (request.params as { guildId: string }).guildId;
    const userId = request.obUserId!;
    const settings = getGuildSettings(guildId);
    return { guildId, userId, settings };
  }

  app.post(`${base}/daily`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.enableEconomy) return sendError(reply, 403, 'MODULE_DISABLED', 'Economy disabled');
    const result = executeDailyClaim(guildId, userId, settings);
    if (!result.ok) return sendError(reply, 409, 'COOLDOWN', 'Daily reward not ready yet', { nextReadyAtMs: result.nextDailyAtMs });
    return sendOk(reply, result);
  });

  app.post(`${base}/work`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.enableEconomy) return sendError(reply, 403, 'MODULE_DISABLED', 'Economy disabled');
    const result = executeWorkClaim(guildId, userId, settings);
    if (!result.ok) return sendError(reply, 409, 'COOLDOWN', 'Work cooldown active', { nextReadyAtMs: result.nextWorkAtMs });
    return sendOk(reply, result);
  });

  app.post(`${base}/bank/deposit`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.enableEconomy || !settings.economyEnableBank) return sendError(reply, 403, 'MODULE_DISABLED', 'Bank disabled');
    const parsed = amountSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid amount');
    const res = executeBankDeposit(guildId, userId, parsed.data.amount, settings, 'web');
    if (!res.ok) {
      const code =
        res.error === 'cooldown'
          ? 'BANK_COOLDOWN'
          : res.error === 'daily_limit'
            ? 'BANK_DAILY_LIMIT'
            : 'INSUFFICIENT_FUNDS';
      return sendError(reply, 409, code, res.error ?? 'Deposit failed', {
        nextReadyAtMs: res.nextReadyAtMs,
        opsUsedToday: res.opsUsedToday,
        dailyLimit: res.dailyLimit,
      });
    }
    return sendOk(reply, { deposited: res.amount, opsUsedToday: res.opsUsedToday, dailyLimit: res.dailyLimit, nextReadyAtMs: res.nextReadyAtMs });
  });

  app.post(`${base}/bank/withdraw`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.enableEconomy || !settings.economyEnableBank) return sendError(reply, 403, 'MODULE_DISABLED', 'Bank disabled');
    const parsed = amountSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid amount');
    const res = executeBankWithdraw(guildId, userId, parsed.data.amount, settings, 'web');
    if (!res.ok) {
      const code =
        res.error === 'cooldown'
          ? 'BANK_COOLDOWN'
          : res.error === 'daily_limit'
            ? 'BANK_DAILY_LIMIT'
            : 'INSUFFICIENT_FUNDS';
      return sendError(reply, 409, code, res.error ?? 'Withdraw failed', {
        nextReadyAtMs: res.nextReadyAtMs,
        opsUsedToday: res.opsUsedToday,
        dailyLimit: res.dailyLimit,
      });
    }
    return sendOk(reply, {
      withdrawn: res.amount,
      fee: res.fee,
      netReceived: res.netReceived,
      opsUsedToday: res.opsUsedToday,
      dailyLimit: res.dailyLimit,
      nextReadyAtMs: res.nextReadyAtMs,
    });
  });

  app.post(`${base}/pay`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.enableEconomy) return sendError(reply, 403, 'MODULE_DISABLED', 'Economy disabled');
    const parsed = paySchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid transfer payload');
    if (parsed.data.toUserId === userId) return sendError(reply, 400, 'BAD_REQUEST', 'Cannot pay yourself');
    const guild = client.guilds.cache.get(guildId);
    const fromName = guild?.members.cache.get(userId)?.displayName ?? userId;
    const toName = guild?.members.cache.get(parsed.data.toUserId)?.displayName ?? parsed.data.toUserId;
    const result = executePlayerTransfer(guildId, userId, parsed.data.toUserId, parsed.data.amount, fromName, toName, settings);
    if (!result.success) return sendError(reply, 409, 'TRANSFER_FAILED', 'Insufficient balance');
    return sendOk(reply, result);
  });

  app.post(`${base}/hunt`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    const parsed = huntSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid hunt payload');
    const guild = client.guilds.cache.get(guildId);
    const locale = resolveEconomyLocale(settings, guild?.preferredLocale);
    const outcome = executeHunt(guildId, userId, parsed.data.difficulty, settings, locale, parsed.data.encounter);
    if (!outcome.ok) {
      return sendError(reply, outcome.error === 'disabled' ? 403 : 409, outcome.error?.toUpperCase() ?? 'HUNT_FAILED', outcome.error ?? 'Hunt failed', {
        nextReadyAtMs: outcome.nextHuntAtMs,
        requiredEnergy: outcome.requiredEnergy,
      });
    }
    return sendOk(reply, outcome);
  });

  app.post(`${base}/boss/hit`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    const parsed = bossHitSchema.safeParse(request.body ?? {});
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid boss hit payload');
    const result = executeBossHit(guildId, userId, parsed.data.mode, settings, parsed.data.bossId);
    if (!result.ok) {
      const status = result.error === 'disabled' ? 403 : 409;
      const code =
        result.error === 'disabled'
          ? 'MODULE_DISABLED'
          : result.error === 'expired'
            ? 'BOSS_EXPIRED'
            : result.error === 'defeated'
              ? 'BOSS_DEFEATED'
              : result.error === 'no_boss' && parsed.data.bossId && result.activeBossId && result.activeBossId !== parsed.data.bossId
                ? 'BOSS_CHANGED'
                : result.error?.toUpperCase() ?? 'BOSS_FAILED';
      // Best-effort sync Discord message if boss just transitioned to expired
      if (result.error === 'expired' && result.bossId) {
        await syncBossDiscordMessage(client, result.bossId, settings).catch(() => {});
      }
      return sendError(reply, status, code, result.error ?? 'Boss hit failed', {
        retryAfterMs: result.retryAfterMs,
        requiredEnergy: result.requiredEnergy,
        bossId: result.bossId ?? null,
        activeBossId: result.activeBossId ?? null,
      });
    }

    // Best-effort Discord post sync OUTSIDE transaction; never fail or retry combat hit
    let discordSynced = false;
    let discordMessageDeleted = false;
    if (result.bossId) {
      const syncRes = await syncBossDiscordMessage(client, result.bossId, settings).catch(() => ({
        ok: false,
        deleted: false,
      }));
      discordSynced = Boolean(syncRes.ok);
      discordMessageDeleted = Boolean(syncRes.deleted);
    }

    return sendOk(reply, { ...result, discordSynced, discordMessageDeleted });
  });

  app.post(`${base}/drops/:dropId/claim`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    const dropId = Number.parseInt((request.params as { dropId: string }).dropId, 10);
    if (!Number.isInteger(dropId) || dropId <= 0) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid drop ID');
    const res = claimRpgDropAtomic(dropId, guildId, userId, { source: 'web' });
    if (!res.success || !res.drop) return sendError(reply, 409, 'DROP_UNAVAILABLE', res.reason ?? 'already_claimed');

    if (res.eventId !== undefined) {
      void flushRpgEventById(res.eventId).catch(() => {});
    }

    // Best-effort sync to Discord drop message
    const guild = client.guilds.cache.get(guildId);
    const ch = guild?.channels.cache.get(res.drop.channelId);
    if (ch instanceof TextChannel) {
      const msg = await ch.messages.fetch(res.drop.messageId).catch(() => null);
      if (msg && msg.embeds[0]) {
        const locale = resolveEconomyLocale(settings, guild?.preferredLocale);
        const emoji = getCurrencyEmoji(settings);
        const item = res.drop.rewardItemId ? getItemDefinition(res.drop.rewardItemId) : null;
        const itemPart = item ? ` + **${localizeRpgItemName(item.name, locale)}**` : '';
        const embed = EmbedBuilder.from(msg.embeds[0])
          .setColor(0x10B981)
          .setDescription(
            tRpg(locale, 'rpg.drop.claimedWeb', {
              userId,
              coins: res.drop.rewardCoins.toLocaleString(),
              emoji,
              itemPart,
            })
          )
          .setFooter({ text: tRpg(locale, 'rpg.drop.claimedWebFooter') });
        await msg.edit({ embeds: [embed], components: [] }).catch(() => {});
      }
    }
    const item = res.drop.rewardItemId ? getItemDefinition(res.drop.rewardItemId) : null;
    return sendOk(reply, { dropId, rewardCoins: res.drop.rewardCoins, rewardItemName: item?.name ?? null });
  });

  app.post(`${base}/shop/role/:itemId/buy`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.enableEconomy || !settings.economyEnableShop) return sendError(reply, 403, 'MODULE_DISABLED', 'Shop disabled');
    const itemId = Number.parseInt((request.params as { itemId: string }).itemId, 10);
    if (!Number.isInteger(itemId) || itemId <= 0) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid item ID');
    const parsedBody = roleBuySchema.safeParse(request.body ?? {});
    const headerKey = typeof request.headers['idempotency-key'] === 'string' ? request.headers['idempotency-key'] : undefined;
    const idempotencyKey = (parsedBody.success ? parsedBody.data.idempotencyKey : undefined) ?? headerKey ?? null;

    const shopItem = getShopItem(itemId);
    if (!shopItem && !idempotencyKey) return sendError(reply, 404, 'NOT_FOUND', 'Shop item not found');
    if (shopItem && shopItem.guildId !== guildId) return sendError(reply, 404, 'NOT_FOUND', 'Shop item not found');

    const res = await purchaseShopRoleSafe(client, guildId, userId, itemId, idempotencyKey);
    if (!res.ok) {
      const httpStatus =
        res.code === 'NOT_FOUND'
          ? 404
          : res.code === 'DISCORD_UNAVAILABLE'
            ? 503
            : 409;
      const errCode = res.code === 'ALREADY_OWNED' ? 'ROLE_ALREADY_OWNED' : res.code;
      return sendError(reply, httpStatus, errCode, res.error);
    }

    if (res.status === 'granted') {
      return sendOk(reply, {
        purchaseId: res.purchase.id,
        status: 'granted',
        purchased: res.purchase.itemName,
        price: res.purchase.price,
        roleAssigned: true,
        refunded: false,
        fromCash: res.purchase.fromCash,
        fromBank: res.purchase.fromBank,
        reused: res.kind === 'existing',
      });
    }

    if (res.status === 'pending_role') {
      return sendOk(
        reply,
        {
          purchaseId: res.purchase.id,
          status: 'pending_role',
          purchased: res.purchase.itemName,
          price: res.purchase.price,
          roleAssigned: false,
          refunded: false,
          error: res.error ?? 'Discord role assignment pending retry',
          reused: res.kind === 'existing',
        },
        202
      );
    }

    return sendError(
      reply,
      409,
      'ROLE_ASSIGN_FAILED_REFUNDED',
      res.error ?? 'Discord role could not be assigned; payment refunded',
      {
        purchaseId: res.purchase.id,
        status: 'refunded',
        refunded: true,
        fromCash: res.purchase.fromCash,
        fromBank: res.purchase.fromBank,
        stockRestored: res.stockRestored,
      }
    );
  });

  app.get(`${base}/shop/role/purchases`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId } = getContext(request);
    return sendOk(reply, { purchases: getRolePurchasesForUser(guildId, userId, 20) });
  });

  app.post(`${base}/shop/role/purchases/:purchaseId/retry`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId } = getContext(request);
    const purchaseId = Number.parseInt((request.params as { purchaseId: string }).purchaseId, 10);
    if (!Number.isInteger(purchaseId) || purchaseId <= 0) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid purchase ID');
    const existing = getRolePurchaseById(purchaseId);
    if (!existing || existing.guildId !== guildId || existing.userId !== userId) {
      return sendError(reply, 404, 'NOT_FOUND', 'Purchase not found');
    }
    const res = await fulfillRolePurchase(client, purchaseId);
    if (res.status === 'granted') {
      return sendOk(reply, {
        purchaseId: res.purchase.id,
        status: 'granted',
        purchased: res.purchase.itemName,
        price: res.purchase.price,
        roleAssigned: true,
        refunded: false,
      });
    }
    if (res.status === 'pending_role') {
      return sendOk(
        reply,
        {
          purchaseId: res.purchase.id,
          status: 'pending_role',
          purchased: res.purchase.itemName,
          price: res.purchase.price,
          roleAssigned: false,
          refunded: false,
          error: res.error ?? 'Discord role assignment pending retry',
        },
        202
      );
    }
    return sendError(
      reply,
      409,
      'ROLE_ASSIGN_FAILED_REFUNDED',
      res.error ?? 'Discord role could not be assigned; payment refunded',
      {
        purchaseId: res.purchase.id,
        status: 'refunded',
        refunded: true,
        fromCash: res.purchase.fromCash,
        fromBank: res.purchase.fromBank,
        stockRestored: res.stockRestored,
      }
    );
  });

  app.post(`${base}/shop/item/:itemId/buy`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.enableEconomy || !settings.economyEnableShop) return sendError(reply, 403, 'MODULE_DISABLED', 'Shop disabled');
    const itemId = Number.parseInt((request.params as { itemId: string }).itemId, 10);
    if (!Number.isInteger(itemId) || itemId <= 0) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid item ID');
    const parsedBody = shopBuySchema.safeParse(request.body ?? {});
    const qty = parsedBody.success ? parsedBody.data.quantity : 1;
    const res = purchaseItemDefinition(guildId, userId, itemId, qty);
    if (!res.success) return sendError(reply, 409, 'PURCHASE_FAILED', res.error ?? 'Purchase failed');
    return sendOk(reply, res);
  });

  app.post(`${base}/inventory/:itemId/use`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId } = getContext(request);
    const itemId = Number.parseInt((request.params as { itemId: string }).itemId, 10);
    if (!Number.isInteger(itemId) || itemId <= 0) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid item ID');
    const ok = await doUse(guildId, userId, itemId);
    if (!ok) return sendError(reply, 409, 'USE_FAILED', 'Item cannot be used or not in inventory');
    return sendOk(reply, { used: true, itemId });
  });

  app.post(`${base}/inventory/:itemId/equip`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId } = getContext(request);
    const itemId = Number.parseInt((request.params as { itemId: string }).itemId, 10);
    if (!Number.isInteger(itemId) || itemId <= 0) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid item ID');
    const body = (request.body ?? {}) as { equip?: boolean; slot?: string; inventoryId?: number };
    const slot = typeof body.slot === 'string' && body.slot.length > 0 ? body.slot : undefined;
    const inventoryId =
      typeof body.inventoryId === 'number' && Number.isInteger(body.inventoryId) && body.inventoryId > 0
        ? body.inventoryId
        : undefined;
    if (slot && !isValidEquipSlot(slot)) {
      return sendError(reply, 400, 'BAD_REQUEST', 'Invalid equipment slot');
    }
    if (body.equip === false) {
      const ok = await doUnequip(guildId, userId, itemId, inventoryId);
      if (!ok) return sendError(reply, 409, 'EQUIP_FAILED', 'Could not toggle item equip state');
      return sendOk(reply, { itemId, inventoryId: inventoryId ?? null, equipped: false, slot: null });
    }
    const res = equipItem(guildId, userId, itemId, slot && isValidEquipSlot(slot) ? slot : undefined, inventoryId);
    if (!res.success) {
      if (res.error?.startsWith('CLASS_RESTRICTED:')) {
        const requiredClass = res.error.split(':')[1] ?? '';
        return sendError(reply, 409, 'CLASS_RESTRICTED', `Only ${requiredClass} can equip this weapon`, { requiredClass });
      }
      return sendError(reply, 409, 'EQUIP_FAILED', res.error ?? 'Could not toggle item equip state');
    }
    return sendOk(reply, { itemId, inventoryId: res.inventoryId ?? inventoryId ?? null, equipped: true, slot: res.slot ?? slot ?? null });
  });

  app.post(`${base}/craft/upgrade`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.economyEnableCrafting) return sendError(reply, 403, 'MODULE_DISABLED', 'Forge disabled');
    const parsed = craftUpgradeSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid upgrade payload');
    const res = upgradeItem(guildId, userId, parsed.data.itemId, parsed.data.safe, settings, parsed.data.inventoryId);
    if (!res.ok) return sendError(reply, 409, 'UPGRADE_FAILED', res.error ?? 'Upgrade failed');
    return sendOk(reply, res);
  });

  app.post(`${base}/craft/salvage`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.economyEnableCrafting) return sendError(reply, 403, 'MODULE_DISABLED', 'Forge disabled');
    const parsed = itemIdSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid salvage payload');
    const res = salvageItem(guildId, userId, parsed.data.itemId, settings, parsed.data.inventoryId);
    if (!res.ok) return sendError(reply, 409, 'SALVAGE_FAILED', res.error ?? 'Salvage failed');
    return sendOk(reply, res);
  });

  app.post(`${base}/craft/salvage-bulk`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.economyEnableCrafting) return sendError(reply, 403, 'MODULE_DISABLED', 'Forge disabled');
    const parsed = salvageBulkSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid bulk salvage payload');
    const res = salvageBulkItems(guildId, userId, parsed.data.mode, settings);
    if (!res.ok) return sendError(reply, 409, 'SALVAGE_FAILED', res.error ?? 'Nothing to salvage');
    return sendOk(reply, res);
  });

  app.post(`${base}/quests/:questKey/claim`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    const questKey = (request.params as { questKey: string }).questKey as QuestKey;
    const res = claimDailyQuest(guildId, userId, questKey, settings);
    if (!res.ok) {
      const status = res.code === 'MODULE_DISABLED' ? 403 : 409;
      return sendError(reply, status, res.code ?? 'CLAIM_FAILED', res.error ?? 'Quest not claimable');
    }
    return sendOk(reply, res);
  });

  app.post(`${base}/market/list`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.economyEnableMarket) return sendError(reply, 403, 'MODULE_DISABLED', 'Market disabled');
    const parsed = marketListSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid listing payload');
    const res = createMarketListing(guildId, userId, parsed.data.itemId, parsed.data.price, settings, parsed.data.inventoryId);
    if (!res.ok) return sendError(reply, 409, 'LIST_FAILED', res.error ?? 'Could not create listing');
    return sendOk(reply, res);
  });

  app.post(`${base}/market/:listingId/buy`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.economyEnableMarket) return sendError(reply, 403, 'MODULE_DISABLED', 'Market disabled');
    const listingId = Number.parseInt((request.params as { listingId: string }).listingId, 10);
    if (!Number.isInteger(listingId) || listingId <= 0) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid listing ID');
    const res = buyMarketListing(guildId, userId, listingId, settings);
    if (!res.ok) return sendError(reply, 409, 'BUY_FAILED', res.error ?? 'Purchase failed');
    return sendOk(reply, res);
  });

  app.post(`${base}/market/:listingId/cancel`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId } = getContext(request);
    const listingId = Number.parseInt((request.params as { listingId: string }).listingId, 10);
    if (!Number.isInteger(listingId) || listingId <= 0) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid listing ID');
    const res = cancelMarketListing(guildId, listingId, userId);
    if (!res.ok) return sendError(reply, 409, 'CANCEL_FAILED', res.error ?? 'Cancel failed');
    return sendOk(reply, res);
  });

  app.post(`${base}/clans/create`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.economyEnableClans) return sendError(reply, 403, 'MODULE_DISABLED', 'Clans disabled');
    const parsed = clanCreateSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Clan name must be 2–28 chars');
    const res = createClan(guildId, userId, parsed.data.name, settings);
    if (!res.ok) return sendError(reply, 409, 'CLAN_CREATE_FAILED', res.error ?? 'Could not create clan');
    return sendOk(reply, res);
  });

  app.post(`${base}/clans/:clanId/join`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.economyEnableClans) return sendError(reply, 403, 'MODULE_DISABLED', 'Clans disabled');
    const clanId = Number.parseInt((request.params as { clanId: string }).clanId, 10);
    if (!Number.isInteger(clanId) || clanId <= 0) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid clan ID');
    const res = joinClan(guildId, userId, clanId, settings);
    if (!res.ok) return sendError(reply, 409, 'CLAN_JOIN_FAILED', res.error ?? 'Could not join clan');
    return sendOk(reply, res);
  });

  app.post(`${base}/clans/leave`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId } = getContext(request);
    const res = leaveClan(guildId, userId);
    if (!res.ok) return sendError(reply, 409, 'CLAN_LEAVE_FAILED', res.error ?? 'Could not leave clan');
    return sendOk(reply, res);
  });

  app.post(`${base}/clans/donate`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId } = getContext(request);
    const parsed = amountSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid donation amount');
    const res = donateToClan(guildId, userId, parsed.data.amount);
    if (!res.ok) return sendError(reply, 409, 'CLAN_DONATE_FAILED', res.error ?? 'Could not donate');
    return sendOk(reply, res);
  });

  app.post(`${base}/clans/upgrade`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    const res = upgradeClan(guildId, userId, settings);
    if (!res.ok) return sendError(reply, 409, 'CLAN_UPGRADE_FAILED', res.error ?? 'Could not upgrade clan');
    return sendOk(reply, res);
  });

  app.post(`${base}/hero/class`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.economyEnableClasses) return sendError(reply, 403, 'MODULE_DISABLED', 'Classes disabled');
    const parsed = classSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid class');
    const res = selectRpgClass(guildId, userId, parsed.data.classKey, settings);
    if (!res.ok) return sendError(reply, 409, 'CLASS_FAILED', res.error ?? 'Could not switch class');
    return sendOk(reply, res);
  });

  app.post(`${base}/rest`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.economyRestEnabled) return sendError(reply, 403, 'MODULE_DISABLED', 'Campfire rest is disabled on this server');
    const res = executeCampfireRest(guildId, userId, settings);
    if (!res.ok) {
      const code = res.error === 'cooldown' ? 'REST_COOLDOWN' : res.error === 'energy_full' ? 'ENERGY_FULL' : 'REST_FAILED';
      const msg =
        res.error === 'cooldown'
          ? 'Campfire rest is on cooldown'
          : res.error === 'energy_full'
            ? 'Energy is already full'
            : 'Could not rest';
      return sendError(reply, 409, code, msg, { nextReadyAtMs: res.nextRestAtMs });
    }
    return sendOk(reply, res);
  });

  app.post(`${base}/craft/potion`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.economyEnableCrafting) return sendError(reply, 403, 'MODULE_DISABLED', 'Crafting disabled');
    const res = craftMinorEnergyPotion(guildId, userId, settings);
    if (!res.ok) return sendError(reply, 409, 'CRAFT_FAILED', res.error ?? 'Could not craft potion');
    return sendOk(reply, res);
  });

  app.post(`${base}/hero/gender`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId } = getContext(request);
    const parsed = genderSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid gender');
    updateWallet(guildId, userId, { rpgGender: parsed.data.gender });
    return sendOk(reply, { ok: true, gender: parsed.data.gender });
  });

  app.post(`${base}/hero/avatar-mode`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId } = getContext(request);
    const parsed = avatarModeSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid avatar mode');
    updateWallet(guildId, userId, { rpgAvatarMode: parsed.data.avatarMode });
    return sendOk(reply, { ok: true, avatarMode: parsed.data.avatarMode });
  });

  app.post(`${base}/hero/pet`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.economyEnablePets) return sendError(reply, 403, 'MODULE_DISABLED', 'Pets disabled');
    const parsed = petSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'PET_ACTION_REQUIRED', 'Explicit pet action (buy, select, or upgrade with expectedLevel and cost) is required');
    }
    const res = performPetAction(guildId, userId, parsed.data.petKey, parsed.data, settings);
    if (!res.ok) {
      const httpStatus = res.code === 'DISABLED' ? 403 : res.code === 'ACTION_REQUIRED' ? 400 : 409;
      return sendError(reply, httpStatus, res.code ?? 'PET_FAILED', res.error ?? 'Could not perform pet action', {
        currentLevel: res.currentLevel,
        actualCostCoins: res.actualCostCoins,
        actualCostShards: res.actualCostShards,
      });
    }
    return sendOk(reply, res);
  });

  app.post(`${base}/hero/mount`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.economyEnableRpg) return sendError(reply, 403, 'MODULE_DISABLED', 'RPG disabled');
    const parsed = mountSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'MOUNT_ACTION_REQUIRED', 'Explicit mount action (buy, select, or upgrade with expectedLevel and cost) is required');
    }
    const res = performMountAction(guildId, userId, parsed.data.mountKey as any, parsed.data, settings);
    if (!res.ok) {
      const httpStatus = res.code === 'DISABLED' ? 403 : res.code === 'ACTION_REQUIRED' ? 400 : 409;
      return sendError(reply, httpStatus, res.code ?? 'MOUNT_FAILED', res.error ?? 'Could not perform mount action', {
        currentLevel: res.currentLevel,
        actualCostCoins: res.actualCostCoins,
        actualCostShards: res.actualCostShards,
      });
    }
    return sendOk(reply, res);
  });

  app.post(`${base}/hero/title`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.economyEnableRpg) return sendError(reply, 403, 'MODULE_DISABLED', 'RPG disabled');
    const parsed = titleSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid title payload');
    const res = selectActiveTitle(guildId, userId, parsed.data.titleId);
    if (!res.ok) return sendError(reply, 409, 'TITLE_FAILED', res.error ?? 'Could not set title');
    return sendOk(reply, res);
  });

  app.post(`${base}/rob`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.economyEnableRob) return sendError(reply, 403, 'MODULE_DISABLED', 'Robbery disabled');
    const parsed = robSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid target');
    const res = executeRobbery(guildId, userId, parsed.data.targetUserId, settings);
    if (!res.ok) return sendError(reply, 409, res.error?.toUpperCase() ?? 'ROB_FAILED', res.error ?? 'Robbery failed', { nextReadyAtMs: res.nextRobAtMs });
    return sendOk(reply, res);
  });

  app.post(`${base}/casino/flip`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.enableEconomy || !settings.economyEnableCasino) return sendError(reply, 403, 'MODULE_DISABLED', 'Casino disabled');
    const parsed = flipSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid bet');
    if (!removeBalance(guildId, userId, parsed.data.bet)) return sendError(reply, 409, 'INSUFFICIENT_CASH', 'Not enough cash coins (casino uses wallet cash only)');
    const result: 'heads' | 'tails' = randomInt(0, 1) === 0 ? 'heads' : 'tails';
    const won = result === parsed.data.choice;
    const payout = won ? parsed.data.bet * 2 : 0;
    if (won) addBalance(guildId, userId, payout);
    logTransaction(guildId, userId, 'gamble', won ? parsed.data.bet : -parsed.data.bet, `Coinflip ${result} (${won ? 'win' : 'loss'})`);
    incrementQuestProgress(guildId, userId, 'casino', 1, settings);
    checkWalletAchievements(guildId, userId);
    return sendOk(reply, { won, result, bet: parsed.data.bet, payout, net: won ? parsed.data.bet : -parsed.data.bet });
  });

  app.post(`${base}/casino/slots`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.enableEconomy || !settings.economyEnableCasino) return sendError(reply, 403, 'MODULE_DISABLED', 'Casino disabled');
    const parsed = slotsSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid bet');
    if (!removeBalance(guildId, userId, parsed.data.bet)) return sendError(reply, 409, 'INSUFFICIENT_CASH', 'Not enough cash coins (casino uses wallet cash only)');
    const reels = [
      SLOT_SYMBOLS[randomInt(0, SLOT_SYMBOLS.length - 1)],
      SLOT_SYMBOLS[randomInt(0, SLOT_SYMBOLS.length - 1)],
      SLOT_SYMBOLS[randomInt(0, SLOT_SYMBOLS.length - 1)],
    ];
    let mult = 0;
    if (reels[0] === reels[1] && reels[1] === reels[2]) {
      mult = reels[0] === '7️⃣' ? 8 : reels[0] === '💎' ? 5 : 3;
    } else if (reels[0] === reels[1] || reels[1] === reels[2] || reels[0] === reels[2]) {
      mult = 1.5;
    }
    const payout = Math.round(parsed.data.bet * mult);
    const won = payout > 0;
    if (won) addBalance(guildId, userId, payout);
    logTransaction(guildId, userId, 'gamble', payout - parsed.data.bet, `Slots ${reels.join('')}`);
    incrementQuestProgress(guildId, userId, 'casino', 1, settings);
    checkWalletAchievements(guildId, userId);
    return sendOk(reply, { won, reels, mult, bet: parsed.data.bet, payout, net: payout - parsed.data.bet });
  });

  registerWebRpgCasinoRoutes(app, base, guard, getContext);
  registerWebRpgMpRoutes(app, base, client, guard, getContext);
  registerGuildRpgContractsRoutes(app, client, botAdminIds);

  app.post(`${base}/duel/challenge`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.enableEconomy) return sendError(reply, 403, 'MODULE_DISABLED', 'Economy disabled');
    const parsed = duelChallengeSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid duel payload');
    const res = createWebDuelChallenge(guildId, userId, parsed.data.opponentId, parsed.data.betCoins, settings);
    if (!res.ok) {
      return sendError(reply, res.code === 'MODULE_DISABLED' ? 403 : 409, res.code ?? 'DUEL_FAILED', res.error ?? 'Could not create duel', { retryAfterMs: res.retryAfterMs });
    }

    // Best-effort Discord DM notification to challenged player
    if (res.duel) {
      const guild = client.guilds.cache.get(guildId);
      const locale = resolveEconomyLocale(settings, guild?.preferredLocale);
      const emoji = getCurrencyEmoji(settings);
      const challengerName = guild?.members.cache.get(userId)?.displayName ?? userId;
      const guildName = guild?.name ?? 'Discord';
      const duel = res.duel;
      const betLine = duel.betCoins > 0
        ? tRpg(locale, 'rpg.duel.dmBetLine', { bet: duel.betCoins.toLocaleString(), emoji })
        : '';
      const duelButtonRow = buildDuelChallengeButtons(locale, guildId, duel.id);

      // 1. Announce ONLY in the dedicated challenge Discord channel (never in the RPG hub channel)
      const gameChannelId = resolveChallengeChannelId(settings);
      if (gameChannelId) {
        const gameCh = guild?.channels.cache.get(gameChannelId);
        if (gameCh instanceof TextChannel) {
          const chEmbed = new EmbedBuilder()
            .setColor(0xD9A441)
            .setTitle(tRpg(locale, 'rpg.duel.dmTitle'))
            .setDescription(
              tRpg(locale, 'rpg.duel.channelDesc', {
                challengerId: userId,
                opponentId: parsed.data.opponentId,
                energy: duel.betEnergy,
                betLine,
              })
            );
          await gameCh.send({
            content: `<@${parsed.data.opponentId}>`,
            embeds: [chEmbed],
            components: [duelButtonRow],
            allowedMentions: { users: [parsed.data.opponentId] },
          }).catch(() => {});
        }
      }

      // 2. Optional best-effort DM invite to the opponent (disabled by default in guild settings)
      if (settings.economyDuelDmNotifications && typeof client.users?.fetch === 'function') {
        void client.users.fetch(parsed.data.opponentId).then((opponent) => {
          const dmEmbed = new EmbedBuilder()
            .setColor(0xD9A441)
            .setTitle(tRpg(locale, 'rpg.duel.dmTitle'))
            .setDescription(
              tRpg(locale, 'rpg.duel.dmDesc', {
                challenger: challengerName,
                guild: guildName,
                energy: duel.betEnergy,
                betLine,
              })
            );
          return opponent.send({ embeds: [dmEmbed], components: [duelButtonRow] });
        }).catch(() => {
          // Ignore closed DMs / mock clients
        });
      }
    }

    return sendOk(reply, res);
  });

  app.post(`${base}/duel/:duelId/accept`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    const duelId = Number.parseInt((request.params as { duelId: string }).duelId, 10);
    if (!Number.isInteger(duelId) || duelId <= 0) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid duel ID');
    const res = acceptWebDuel(guildId, duelId, userId, settings);
    if (!res.ok) return sendError(reply, res.code === 'MODULE_DISABLED' ? 403 : 409, res.code ?? 'DUEL_FAILED', res.error ?? 'Could not accept duel');
    return sendOk(reply, res);
  });

  app.post(`${base}/duel/:duelId/decline`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId } = getContext(request);
    const duelId = Number.parseInt((request.params as { duelId: string }).duelId, 10);
    if (!Number.isInteger(duelId) || duelId <= 0) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid duel ID');
    const res = cancelOrDeclineWebDuel(guildId, duelId, userId, 'decline');
    if (!res.ok) return sendError(reply, 409, 'DUEL_FAILED', res.error ?? 'Could not decline duel');
    return sendOk(reply, res);
  });

  app.post(`${base}/duel/:duelId/cancel`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId } = getContext(request);
    const duelId = Number.parseInt((request.params as { duelId: string }).duelId, 10);
    if (!Number.isInteger(duelId) || duelId <= 0) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid duel ID');
    const res = cancelOrDeclineWebDuel(guildId, duelId, userId, 'cancel');
    if (!res.ok) return sendError(reply, 409, 'DUEL_FAILED', res.error ?? 'Could not cancel duel');
    return sendOk(reply, res);
  });
}
