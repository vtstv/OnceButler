// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Community Routes (Reaction Roles, Economy Shop, Giveaways, Leveling)
// Licensed under MIT License

import { EmbedBuilder, TextChannel, type Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import {
  addReactionRole,
  createReactionRolePanel,
  deleteReactionRolePanel,
  getReactionRoleById,
  getReactionRolePanelById,
  getReactionRolePanels,
  getReactionRolesByPanel,
  removeReactionRole,
  updateReactionRolePanel,
} from '../../database/repositories/reactionRolesRepo.js';
import {
  createShopItem,
  deleteShopItem,
  getShopItem,
  getShopItems,
  updateShopItem,
} from '../../database/repositories/economyRepo.js';
import {
  createGiveaway,
  deleteGiveaway,
  endGiveaway,
  getGiveaway,
  getGuildGiveaways,
  selectWinners,
} from '../../database/repositories/giveawaysRepo.js';
import { getGuildSettings } from '../../database/repositories/settingsRepo.js';
import { createGiveawayButton, createGiveawayEmbed } from '../../bot/commands/giveaway.js';
import type { Locale } from '../../utils/i18n.js';
import {
  addLevelRole,
  getLevelRoleById,
  getLevelRoles,
  removeLevelRole,
} from '../../database/repositories/levelingRepo.js';
import { requireGuildRole } from '../auth/rbac.js';
import { assertGuildOwnership, parseIntIdOrReply, sendError, sendOk } from '../utils/httpHelpers.js';
import { nullableSnowflakeSchema, snowflakeSchema } from '../utils/validators.js';

const createPanelSchema = z.object({
  channelId: snowflakeSchema,
  title: z.string().min(1).max(200),
  description: z.string().max(2000).nullable().optional(),
}).strict();

const updatePanelSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  description: z.string().max(2000).nullable().optional(),
}).strict();

const addMappingSchema = z.object({
  emoji: z.string().min(1).max(64),
  roleId: snowflakeSchema,
}).strict();

const createShopSchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(300).default(''),
  price: z.number().int().min(1).max(10_000_000),
  roleId: nullableSnowflakeSchema,
  stock: z.number().int().min(-1).max(1_000_000).default(-1),
}).strict();

const updateShopSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  description: z.string().max(300).optional(),
  price: z.number().int().min(1).max(10_000_000).optional(),
  roleId: nullableSnowflakeSchema,
  stock: z.number().int().min(-1).max(1_000_000).optional(),
  enabled: z.boolean().optional(),
}).strict();

const createGiveawaySchema = z
  .object({
    channelId: snowflakeSchema,
    prize: z.string().min(1).max(250),
    winnersCount: z.number().int().min(1).max(50).default(1),
    durationMinutes: z.number().int().min(1).max(525_600).optional(),
    endsAt: z.string().min(1).max(64).optional(),
  })
  .strict()
  .refine(
    (data) => data.durationMinutes !== undefined || data.endsAt !== undefined,
    'Either durationMinutes or endsAt must be provided'
  );

const upsertLevelRoleSchema = z.object({
  level: z.number().int().min(1).max(1000),
  roleId: snowflakeSchema,
}).strict();

export function registerGuildCommunityRoutes(
  app: FastifyInstance,
  client: Client,
  botAdminIds: string[] = env.botAdminIds
): void {
  const managerGuard = requireGuildRole(client, 'guild_manager', botAdminIds);

  // ==================== REACTION ROLES ====================
  app.get('/api/v1/guilds/:guildId/reaction-roles', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const panels = getReactionRolePanels(guildId).map(panel => ({
      ...panel,
      mappings: getReactionRolesByPanel(panel.id),
    }));
    return sendOk(reply, { panels });
  });

  app.post('/api/v1/guilds/:guildId/reaction-roles', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = createPanelSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid reaction role panel payload', parsed.error.flatten());
    }

    const guild = client.guilds.cache.get(guildId)!;
    const channel = guild.channels.cache.get(parsed.data.channelId);
    if (!channel || !(channel instanceof TextChannel)) {
      return sendError(reply, 400, 'INVALID_CHANNEL', 'Target channel must be a text channel');
    }

    const embed = new EmbedBuilder()
      .setTitle(parsed.data.title)
      .setDescription(parsed.data.description || 'React to get a role!')
      .setColor(0x5865f2)
      .setFooter({ text: 'Click a reaction to toggle the role' });

    const message = await channel.send({ embeds: [embed] });
    const panelId = createReactionRolePanel(
      guildId,
      channel.id,
      message.id,
      parsed.data.title,
      parsed.data.description ?? null
    );
    return sendOk(reply, { panel: { ...getReactionRolePanelById(panelId), mappings: [] } }, 201);
  });

  app.patch('/api/v1/guilds/:guildId/reaction-roles/:panelId', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId, panelId: rawId } = req.params as { guildId: string; panelId: string };
    const panelId = parseIntIdOrReply(rawId, reply, 'panel ID');
    if (panelId === null) return reply;

    const existing = getReactionRolePanelById(panelId);
    if (!assertGuildOwnership(existing, guildId, reply, 'Reaction role panel')) return reply;

    const parsed = updatePanelSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid panel update', parsed.error.flatten());
    }

    updateReactionRolePanel(panelId, parsed.data);
    const updated = getReactionRolePanelById(panelId)!;

    const guild = client.guilds.cache.get(guildId);
    const ch = guild?.channels.cache.get(updated.channelId);
    if (ch instanceof TextChannel) {
      const msg = await ch.messages.fetch(updated.messageId).catch(() => null);
      if (msg && msg.embeds[0]) {
        const nextEmbed = EmbedBuilder.from(msg.embeds[0])
          .setTitle(updated.title)
          .setDescription(updated.description || 'React to get a role!');
        await msg.edit({ embeds: [nextEmbed] }).catch(() => {});
      }
    }

    return sendOk(reply, { panel: { ...updated, mappings: getReactionRolesByPanel(panelId) } });
  });

  app.delete('/api/v1/guilds/:guildId/reaction-roles/:panelId', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId, panelId: rawId } = req.params as { guildId: string; panelId: string };
    const panelId = parseIntIdOrReply(rawId, reply, 'panel ID');
    if (panelId === null) return reply;

    const existing = getReactionRolePanelById(panelId);
    if (!assertGuildOwnership(existing, guildId, reply, 'Reaction role panel')) return reply;

    const guild = client.guilds.cache.get(guildId);
    const ch = guild?.channels.cache.get(existing.channelId);
    if (ch instanceof TextChannel) {
      const msg = await ch.messages.fetch(existing.messageId).catch(() => null);
      if (msg) await msg.delete().catch(() => {});
    }

    deleteReactionRolePanel(panelId);
    return sendOk(reply, { deleted: true, id: panelId });
  });

  app.post('/api/v1/guilds/:guildId/reaction-roles/:panelId/mappings', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId, panelId: rawId } = req.params as { guildId: string; panelId: string };
    const panelId = parseIntIdOrReply(rawId, reply, 'panel ID');
    if (panelId === null) return reply;

    const existing = getReactionRolePanelById(panelId);
    if (!assertGuildOwnership(existing, guildId, reply, 'Reaction role panel')) return reply;

    const parsed = addMappingSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid mapping payload', parsed.error.flatten());
    }

    const guild = client.guilds.cache.get(guildId)!;
    if (!guild.roles.cache.has(parsed.data.roleId)) {
      return sendError(reply, 404, 'ROLE_NOT_FOUND', 'Role not found in this guild');
    }

    const mappingId = addReactionRole(guildId, panelId, parsed.data.emoji, parsed.data.roleId);
    const ch = guild.channels.cache.get(existing.channelId);
    if (ch instanceof TextChannel) {
      const msg = await ch.messages.fetch(existing.messageId).catch(() => null);
      if (msg) await msg.react(parsed.data.emoji).catch(() => {});
    }

    return sendOk(reply, { mappingId, mappings: getReactionRolesByPanel(panelId) }, 201);
  });

  app.delete('/api/v1/guilds/:guildId/reaction-roles/:panelId/mappings/:mappingId', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId, panelId: rawPanelId, mappingId: rawMappingId } = req.params as {
      guildId: string;
      panelId: string;
      mappingId: string;
    };
    const panelId = parseIntIdOrReply(rawPanelId, reply, 'panel ID');
    const mappingId = parseIntIdOrReply(rawMappingId, reply, 'mapping ID');
    if (panelId === null || mappingId === null) return reply;

    const mapping = getReactionRoleById(mappingId);
    if (!assertGuildOwnership(mapping, guildId, reply, 'Reaction role mapping') || mapping.panelId !== panelId) {
      return sendError(reply, 404, 'NOT_FOUND', 'Reaction role mapping not found in this panel');
    }

    removeReactionRole(mappingId);
    return sendOk(reply, { deleted: true, id: mappingId });
  });

  // ==================== ECONOMY SHOP ====================
  app.get('/api/v1/guilds/:guildId/economy/shop', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    return sendOk(reply, { items: getShopItems(guildId, false) });
  });

  app.post('/api/v1/guilds/:guildId/economy/shop', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = createShopSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid shop item payload', parsed.error.flatten());
    }
    const id = createShopItem(
      guildId,
      parsed.data.name,
      parsed.data.description,
      parsed.data.price,
      parsed.data.roleId ?? null,
      parsed.data.stock
    );
    return sendOk(reply, { item: getShopItem(id) }, 201);
  });

  app.patch('/api/v1/guilds/:guildId/economy/shop/:itemId', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId, itemId: rawId } = req.params as { guildId: string; itemId: string };
    const itemId = parseIntIdOrReply(rawId, reply, 'item ID');
    if (itemId === null) return reply;

    const existing = getShopItem(itemId);
    if (!assertGuildOwnership(existing, guildId, reply, 'Shop item')) return reply;

    const parsed = updateShopSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid shop item update', parsed.error.flatten());
    }

    updateShopItem(itemId, parsed.data);
    return sendOk(reply, { item: getShopItem(itemId) });
  });

  app.delete('/api/v1/guilds/:guildId/economy/shop/:itemId', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId, itemId: rawId } = req.params as { guildId: string; itemId: string };
    const itemId = parseIntIdOrReply(rawId, reply, 'item ID');
    if (itemId === null) return reply;

    const existing = getShopItem(itemId);
    if (!assertGuildOwnership(existing, guildId, reply, 'Shop item')) return reply;

    deleteShopItem(itemId);
    return sendOk(reply, { deleted: true, id: itemId });
  });

  // ==================== GIVEAWAYS ====================
  app.get('/api/v1/guilds/:guildId/giveaways', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    return sendOk(reply, { giveaways: getGuildGiveaways(guildId) });
  });

  app.post('/api/v1/guilds/:guildId/giveaways', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = createGiveawaySchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid giveaway payload', parsed.error.flatten());
    }

    const guild = client.guilds.cache.get(guildId)!;
    const channel = guild.channels.cache.get(parsed.data.channelId);
    if (!channel || !(channel instanceof TextChannel)) {
      return sendError(reply, 400, 'INVALID_CHANNEL', 'Target channel must be a text channel');
    }

    let endsAt: Date;
    if (parsed.data.endsAt) {
      const parsedEnd = new Date(parsed.data.endsAt);
      const diffMs = parsedEnd.getTime() - Date.now();
      if (Number.isNaN(parsedEnd.getTime()) || diffMs < 30_000 || diffMs > 365 * 24 * 60 * 60_000) {
        return sendError(
          reply,
          400,
          'VALIDATION_ERROR',
          'endsAt must be a valid future timestamp (between 1 minute and 365 days from now)'
        );
      }
      endsAt = parsedEnd;
    } else {
      endsAt = new Date(Date.now() + parsed.data.durationMinutes! * 60_000);
    }

    const locale = (getGuildSettings(guildId).language || 'en') as Locale;
    const embed = createGiveawayEmbed(
      parsed.data.prize,
      endsAt,
      parsed.data.winnersCount,
      req.obUserId!,
      0,
      false,
      undefined,
      locale
    );
    const buttonRow = createGiveawayButton(false, locale);

    const msg = await channel.send({ embeds: [embed], components: [buttonRow] });
    const id = createGiveaway(
      guildId,
      channel.id,
      msg.id,
      req.obUserId!,
      parsed.data.prize,
      parsed.data.winnersCount,
      endsAt
    );
    return sendOk(reply, { giveaway: getGiveaway(id) }, 201);
  });

  app.post('/api/v1/guilds/:guildId/giveaways/:id/end', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId, id: rawId } = req.params as { guildId: string; id: string };
    const id = parseIntIdOrReply(rawId, reply, 'giveaway ID');
    if (id === null) return reply;

    const existing = getGiveaway(id);
    if (!assertGuildOwnership(existing, guildId, reply, 'Giveaway')) return reply;

    const winners = selectWinners(id, existing.winnersCount);
    endGiveaway(id, winners);
    return sendOk(reply, { giveaway: getGiveaway(id), winners });
  });

  app.post('/api/v1/guilds/:guildId/giveaways/:id/reroll', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId, id: rawId } = req.params as { guildId: string; id: string };
    const id = parseIntIdOrReply(rawId, reply, 'giveaway ID');
    if (id === null) return reply;

    const existing = getGiveaway(id);
    if (!assertGuildOwnership(existing, guildId, reply, 'Giveaway')) return reply;

    const winners = selectWinners(id, existing.winnersCount);
    endGiveaway(id, winners);
    return sendOk(reply, { giveaway: getGiveaway(id), winners });
  });

  app.delete('/api/v1/guilds/:guildId/giveaways/:id', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId, id: rawId } = req.params as { guildId: string; id: string };
    const id = parseIntIdOrReply(rawId, reply, 'giveaway ID');
    if (id === null) return reply;

    const existing = getGiveaway(id);
    if (!assertGuildOwnership(existing, guildId, reply, 'Giveaway')) return reply;

    deleteGiveaway(id);
    return sendOk(reply, { deleted: true, id });
  });

  // ==================== LEVELING ROLES ====================
  app.get('/api/v1/guilds/:guildId/leveling/roles', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    return sendOk(reply, { levelRoles: getLevelRoles(guildId) });
  });

  app.post('/api/v1/guilds/:guildId/leveling/roles', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = upsertLevelRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid level role payload', parsed.error.flatten());
    }
    const guild = client.guilds.cache.get(guildId)!;
    if (!guild.roles.cache.has(parsed.data.roleId)) {
      return sendError(reply, 404, 'ROLE_NOT_FOUND', 'Role not found in this guild');
    }
    const id = addLevelRole(guildId, parsed.data.level, parsed.data.roleId);
    return sendOk(reply, { id, levelRoles: getLevelRoles(guildId) }, 201);
  });

  app.delete('/api/v1/guilds/:guildId/leveling/roles/:id', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId, id: rawId } = req.params as { guildId: string; id: string };
    const id = parseIntIdOrReply(rawId, reply, 'level role ID');
    if (id === null) return reply;

    const existing = getLevelRoleById(id);
    if (!assertGuildOwnership(existing, guildId, reply, 'Level role')) return reply;

    removeLevelRole(id);
    return sendOk(reply, { deleted: true, id });
  });
}
