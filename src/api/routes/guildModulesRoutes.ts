// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Guild Modules Routes (Events, Steam, Triggers, Roles, Custom Roles)
// Licensed under MIT License

import type { Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import {
  createEventNotification,
  deleteEventNotification,
  getEventNotificationById,
  getEventNotifications,
  toggleEventNotification,
  updateEventNotification,
} from '../../database/repositories/eventNotificationsRepo.js';
import {
  addGuildSteamGame,
  getGuildSteamGames,
  removeGuildSteamGame,
  toggleGuildSteamGame,
} from '../../database/repositories/guildSteamGamesRepo.js';
import {
  createTrigger,
  deactivateTrigger,
  getTriggerById,
  listGuildTriggers,
} from '../../database/repositories/triggersRepo.js';
import {
  createCustomRoleRule,
  deleteCustomRoleRule,
  getCustomRoleRuleById,
  getCustomRoleRules,
  updateCustomRoleRule,
} from '../../database/repositories/customRolesRepo.js';
import { getGuildRolePreset } from '../../database/repositories/settingsRepo.js';
import { getRoles } from '../../roles/roleStore.js';
import { countManagedRoles, ensureRolesExist, purgeAllRoles } from '../../roles/roleEngine.js';
import { fetchSteamAppDetails } from '../../steamnews/steamDetailsApi.js';
import { previewSteamNewsForGuild } from '../../steamnews/steamNewsPreview.js';
import type { EventSchedule } from '../../events/types.js';
import { requireGuildRole } from '../auth/rbac.js';
import { createEventSchema, updateEventSchema } from '../schemas/guildSchemas.js';
import { assertGuildOwnership, parseIntIdOrReply, sendError, sendOk } from '../utils/httpHelpers.js';
import { nullableSnowflakeSchema, snowflakeSchema } from '../utils/validators.js';

const addSteamGameSchema = z.object({
  appId: z.number().int().min(1).max(100_000_000),
  channelId: snowflakeSchema,
  gameName: z.string().min(1).max(120).optional(),
}).strict();

const testSteamNewsSchema = z.object({
  appId: z.number().int().min(1).max(100_000_000),
  gameName: z.string().min(1).max(120).optional(),
  mode: z.enum(['localized', 'original']).optional(),
  useAi: z.boolean().optional(),
  aiProvider: z.enum(['gemini', 'tokenharbor']).optional(),
  tokenHarborModel: z.string().trim().max(120).optional(),
  categories: z.array(z.enum(['updates', 'hotfixes', 'announcements', 'awards_promo', 'press'])).min(1).max(5).optional(),
  channelId: nullableSnowflakeSchema.optional(),
  sendToDiscord: z.boolean().default(false),
}).strict();

const patchSteamGameSchema = z.object({
  isActive: z.boolean().optional(),
  channelId: snowflakeSchema.optional(),
}).strict();

const createTriggerSchema = z.object({
  name: z.string().min(1).max(80),
  statType: z.enum(['mood', 'energy', 'activity']),
  modifier: z.number().min(-100).max(100),
  durationMinutes: z.number().int().min(1).max(10080).nullable().optional(),
}).strict();

const createCustomRoleSchema = z.object({
  roleId: snowflakeSchema,
  statType: z.enum(['mood', 'energy', 'activity', 'voiceMinutes', 'onlineMinutes']),
  operator: z.enum(['>=', '>', '<=', '<', '==']),
  value: z.number().min(0).max(1_000_000),
  isTemporary: z.boolean().default(false),
  durationMinutes: z.number().int().min(1).max(10080).nullable().optional(),
}).strict();

const updateCustomRoleSchema = z.object({
  enabled: z.boolean().optional(),
  operator: z.enum(['>=', '>', '<=', '<', '==']).optional(),
  value: z.number().min(0).max(1_000_000).optional(),
}).strict();

export function registerGuildModulesRoutes(
  app: FastifyInstance,
  client: Client,
  botAdminIds: string[] = env.botAdminIds
): void {
  const managerGuard = requireGuildRole(client, 'guild_manager', botAdminIds);
  const adminGuard = requireGuildRole(client, 'guild_admin', botAdminIds);

  // ==================== EVENT NOTIFICATIONS ====================
  app.get('/api/v1/guilds/:guildId/events', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    return sendOk(reply, { events: getEventNotifications(guildId) });
  });

  app.post('/api/v1/guilds/:guildId/events', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = createEventSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid event payload', parsed.error.flatten());
    }
    const { eventType, eventName, channelId, roleId, messageTemplate, schedule } = parsed.data;
    const id = createEventNotification(
      guildId,
      eventType,
      eventName,
      channelId,
      roleId ?? null,
      messageTemplate,
      schedule as EventSchedule
    );
    return sendOk(reply, { event: getEventNotificationById(id) }, 201);
  });

  app.patch('/api/v1/guilds/:guildId/events/:id', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId, id: rawId } = req.params as { guildId: string; id: string };
    const id = parseIntIdOrReply(rawId, reply, 'event ID');
    if (id === null) return reply;

    const existing = getEventNotificationById(id);
    if (!assertGuildOwnership(existing, guildId, reply, 'Event notification')) return reply;

    const parsed = updateEventSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid event update', parsed.error.flatten());
    }

    updateEventNotification(id, parsed.data);
    return sendOk(reply, { event: getEventNotificationById(id) });
  });

  app.post('/api/v1/guilds/:guildId/events/:id/toggle', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId, id: rawId } = req.params as { guildId: string; id: string };
    const id = parseIntIdOrReply(rawId, reply, 'event ID');
    if (id === null) return reply;

    const existing = getEventNotificationById(id);
    if (!assertGuildOwnership(existing, guildId, reply, 'Event notification')) return reply;

    toggleEventNotification(id);
    return sendOk(reply, { event: getEventNotificationById(id) });
  });

  app.delete('/api/v1/guilds/:guildId/events/:id', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId, id: rawId } = req.params as { guildId: string; id: string };
    const id = parseIntIdOrReply(rawId, reply, 'event ID');
    if (id === null) return reply;

    const existing = getEventNotificationById(id);
    if (!assertGuildOwnership(existing, guildId, reply, 'Event notification')) return reply;

    deleteEventNotification(id);
    return sendOk(reply, { deleted: true, id });
  });

  // ==================== STEAM GAMES ====================
  app.get('/api/v1/guilds/:guildId/steam-games', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    return sendOk(reply, { games: getGuildSteamGames(guildId) });
  });

  app.post('/api/v1/guilds/:guildId/steam-games', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = addSteamGameSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid Steam game payload', parsed.error.flatten());
    }

    let resolvedName = parsed.data.gameName;
    if (!resolvedName) {
      const details = await fetchSteamAppDetails(parsed.data.appId);
      if (!details) {
        return sendError(reply, 404, 'STEAM_APP_NOT_FOUND', `Could not verify Steam AppID ${parsed.data.appId}`);
      }
      resolvedName = details.name;
    }

    addGuildSteamGame(guildId, parsed.data.appId, resolvedName, parsed.data.channelId);
    return sendOk(reply, { games: getGuildSteamGames(guildId) }, 201);
  });

  app.patch('/api/v1/guilds/:guildId/steam-games/:appId', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId, appId: rawAppId } = req.params as { guildId: string; appId: string };
    const appId = parseIntIdOrReply(rawAppId, reply, 'AppID');
    if (appId === null) return reply;

    const existing = getGuildSteamGames(guildId).find(g => g.appId === appId);
    if (!existing) {
      return sendError(reply, 404, 'NOT_FOUND', 'Steam game is not configured for this guild');
    }

    const parsed = patchSteamGameSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid Steam game update', parsed.error.flatten());
    }

    if (parsed.data.channelId) {
      addGuildSteamGame(guildId, appId, existing.gameName, parsed.data.channelId);
    }
    if (parsed.data.isActive !== undefined) {
      toggleGuildSteamGame(guildId, appId, parsed.data.isActive);
    }

    return sendOk(reply, { games: getGuildSteamGames(guildId) });
  });

  app.post('/api/v1/guilds/:guildId/steam-games/test', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = testSteamNewsSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid Steam News test payload', parsed.error.flatten());
    }
    const result = await previewSteamNewsForGuild({
      client,
      guildId,
      appId: parsed.data.appId,
      gameName: parsed.data.gameName,
      mode: parsed.data.mode,
      useAi: parsed.data.useAi,
      aiProvider: parsed.data.aiProvider,
      tokenHarborModel: parsed.data.tokenHarborModel,
      categories: parsed.data.categories,
      channelId: parsed.data.channelId ?? null,
      sendToDiscord: parsed.data.sendToDiscord,
    });
    return sendOk(reply, result);
  });

  app.delete('/api/v1/guilds/:guildId/steam-games/:appId', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId, appId: rawAppId } = req.params as { guildId: string; appId: string };
    const appId = parseIntIdOrReply(rawAppId, reply, 'AppID');
    if (appId === null) return reply;

    const removed = removeGuildSteamGame(guildId, appId);
    if (!removed) {
      return sendError(reply, 404, 'NOT_FOUND', 'Steam game is not configured for this guild');
    }
    return sendOk(reply, { deleted: true, appId });
  });

  // ==================== CUSTOM TRIGGERS ====================
  app.get('/api/v1/guilds/:guildId/triggers', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    return sendOk(reply, { triggers: listGuildTriggers(guildId) });
  });

  app.post('/api/v1/guilds/:guildId/triggers', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = createTriggerSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid trigger payload', parsed.error.flatten());
    }
    const { name, statType, modifier, durationMinutes } = parsed.data;
    const id = createTrigger(guildId, name, statType, modifier, durationMinutes ?? null);
    return sendOk(reply, { trigger: getTriggerById(id) }, 201);
  });

  app.post('/api/v1/guilds/:guildId/triggers/:id/stop', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId, id: rawId } = req.params as { guildId: string; id: string };
    const id = parseIntIdOrReply(rawId, reply, 'trigger ID');
    if (id === null) return reply;

    const existing = getTriggerById(id);
    if (!assertGuildOwnership(existing, guildId, reply, 'Trigger')) return reply;

    deactivateTrigger(id);
    return sendOk(reply, { trigger: getTriggerById(id) });
  });

  // ==================== DYNAMIC ROLES ====================
  app.get('/api/v1/guilds/:guildId/roles', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const guild = client.guilds.cache.get(guildId)!;
    const preset = getGuildRolePreset(guildId);
    const definitions = getRoles(preset);

    return sendOk(reply, {
      preset,
      managedCountInGuild: countManagedRoles(guild),
      definitions: definitions.map(def => {
        const discordRole = guild.roles.cache.find(r => r.name === def.roleId);
        return {
          ...def,
          syncedToDiscord: Boolean(discordRole),
          discordRoleId: discordRole?.id ?? null,
        };
      }),
    });
  });

  app.post('/api/v1/guilds/:guildId/roles/import', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const guild = client.guilds.cache.get(guildId)!;
    await ensureRolesExist(guild);
    return sendOk(reply, { managedCountInGuild: countManagedRoles(guild) });
  });

  app.post('/api/v1/guilds/:guildId/roles/purge', { preHandler: adminGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const guild = client.guilds.cache.get(guildId)!;
    const result = await purgeAllRoles(guild);
    return sendOk(reply, result);
  });

  // ==================== CUSTOM ROLE RULES ====================
  app.get('/api/v1/guilds/:guildId/custom-roles', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    return sendOk(reply, { rules: getCustomRoleRules(guildId) });
  });

  app.post('/api/v1/guilds/:guildId/custom-roles', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = createCustomRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid custom role payload', parsed.error.flatten());
    }

    const guild = client.guilds.cache.get(guildId)!;
    const role = guild.roles.cache.get(parsed.data.roleId);
    if (!role || role.id === guild.id) {
      return sendError(reply, 404, 'ROLE_NOT_FOUND', 'Role not found in this guild');
    }

    const id = createCustomRoleRule(
      guildId,
      role.id,
      role.name,
      parsed.data.statType,
      parsed.data.operator,
      parsed.data.value,
      parsed.data.isTemporary,
      parsed.data.isTemporary ? (parsed.data.durationMinutes ?? 60) : null,
      req.obUserId!
    );
    return sendOk(reply, { rule: getCustomRoleRuleById(id) }, 201);
  });

  app.patch('/api/v1/guilds/:guildId/custom-roles/:id', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId, id: rawId } = req.params as { guildId: string; id: string };
    const id = parseIntIdOrReply(rawId, reply, 'rule ID');
    if (id === null) return reply;

    const existing = getCustomRoleRuleById(id);
    if (!assertGuildOwnership(existing, guildId, reply, 'Custom role rule')) return reply;

    const parsed = updateCustomRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid custom role update', parsed.error.flatten());
    }

    updateCustomRoleRule(id, parsed.data);
    return sendOk(reply, { rule: getCustomRoleRuleById(id) });
  });

  app.delete('/api/v1/guilds/:guildId/custom-roles/:id', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId, id: rawId } = req.params as { guildId: string; id: string };
    const id = parseIntIdOrReply(rawId, reply, 'rule ID');
    if (id === null) return reply;

    const existing = getCustomRoleRuleById(id);
    if (!assertGuildOwnership(existing, guildId, reply, 'Custom role rule')) return reply;

    deleteCustomRoleRule(id);
    return sendOk(reply, { deleted: true, id });
  });
}
