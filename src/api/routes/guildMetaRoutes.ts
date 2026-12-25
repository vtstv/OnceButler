// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Guild Metadata, Settings & Managers Routes
// Licensed under MIT License

import { ChannelType, type Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { env } from '../../config/env.js';
import {
  addManagerRole,
  getGuildSettings,
  getManagerRoles,
  removeManagerRole,
} from '../../database/repositories/settingsRepo.js';
import { getEventNotifications } from '../../database/repositories/eventNotificationsRepo.js';
import { getActiveGuildSteamGames } from '../../database/repositories/guildSteamGamesRepo.js';
import { getEffectiveGuildTwitchDropsGames } from '../../database/repositories/guildTwitchDropsGamesRepo.js';
import { getCustomRoleRules } from '../../database/repositories/customRolesRepo.js';
import { listGuildTickets } from '../../database/repositories/ticketsRepo.js';
import { listGuildLfgEvents } from '../../database/repositories/lfgRepo.js';
import { listGuildStreamFeeds } from '../../database/repositories/streamFeedsRepo.js';
import { listGuildBirthdays } from '../../database/repositories/birthdaysRepo.js';
import { listGuildAiDigestSources } from '../../database/repositories/aiDigestRepo.js';
import { getAllowedModulesForGuild } from '../../database/repositories/moduleAccessRepo.js';
import { publishBirthdayPanelAndList, refreshBirthdayCalendarMessage } from '../../birthdays/birthdayService.js';
import { publishTicketPanel } from '../../tickets/ticketsService.js';
import { postOrUpdateTempVoiceInterface } from '../../voice/tempVoiceInterface.js';
import { requireGuildRole } from '../auth/rbac.js';
import {
  guildSettingsPatchSchema,
  managerRoleBodySchema,
} from '../schemas/guildSchemas.js';
import { applyValidatedSettingsPatch, findRestrictedSettingModule, sendError, sendOk, toPublicAccessRole } from '../utils/httpHelpers.js';
import { toMaskedGuildSettings } from '../utils/secretMask.js';
import { SNOWFLAKE_REGEX } from '../utils/validators.js';

export function registerGuildMetaRoutes(
  app: FastifyInstance,
  client: Client,
  botAdminIds: string[] = env.botAdminIds
): void {
  const managerGuard = requireGuildRole(client, 'guild_manager', botAdminIds);
  const adminGuard = requireGuildRole(client, 'guild_admin', botAdminIds);

  app.get('/api/v1/guilds/:guildId/overview', { preHandler: managerGuard }, async (request, reply) => {
    const { guildId } = request.params as { guildId: string };
    const guild = client.guilds.cache.get(guildId)!;
    const settings = getGuildSettings(guildId);

    return sendOk(reply, {
      guildId: guild.id,
      name: guild.name,
      iconUrl: guild.iconURL({ size: 128 }),
      memberCount: guild.memberCount,
      accessRole: toPublicAccessRole(request.obGuildTier),
      isBotAdmin: request.obGuildTier === 'bot_admin',
      setupComplete: settings.setupComplete,
      language: settings.language,
      timezone: settings.timezone,
      rolePreset: settings.rolePreset,
      modules: {
        dynamicRoles: settings.enableDynamicRoles,
        autoLeaderboard: settings.enableAutoLeaderboard,
        achievements: settings.enableAchievements,
        welcome: settings.enableWelcome,
        economy: settings.enableEconomy,
        giveaways: settings.enableGiveaways,
        reactionRoles: settings.enableReactionRoles,
        leveling: settings.enableLeveling,
        imageGen: settings.enableImageGen,
        tempVoice: settings.enableTempVoice,
        steamNews: settings.enableSteamNews,
        ai: settings.enableAI,
        aiDigest: settings.enableAiDigest,
        twitchDrops: settings.enableTwitchDrops,
        eventNotifications: settings.enableEventNotifications,
        tickets: settings.enableTickets,
        lfg: settings.enableLfg,
        streamAlerts: settings.enableStreamAlerts,
        birthdays: settings.enableBirthdays,
      },
      allowedModules: getAllowedModulesForGuild(guildId),
      counts: {
        events: getEventNotifications(guildId).length,
        steamGames: getActiveGuildSteamGames(guildId).length,
        twitchDropsGames: getEffectiveGuildTwitchDropsGames(guildId).length,
        customRoleRules: getCustomRoleRules(guildId).length,
        managerRoles: settings.managerRoles.length,
        tickets: listGuildTickets(guildId, 'open', 100).length,
        lfgEvents: listGuildLfgEvents(guildId, false, 100).length,
        streamFeeds: listGuildStreamFeeds(guildId).length,
        birthdays: listGuildBirthdays(guildId).length,
        aiDigestSources: listGuildAiDigestSources(guildId).length,
      },
    });
  });

  app.get('/api/v1/guilds/:guildId/discord-meta', { preHandler: managerGuard }, async (request, reply) => {
    const { guildId } = request.params as { guildId: string };
    const guild = client.guilds.cache.get(guildId)!;

    const channels = guild.channels.cache
      .filter(ch =>
        ch.type === ChannelType.GuildText ||
        ch.type === ChannelType.GuildAnnouncement ||
        ch.type === ChannelType.GuildVoice ||
        ch.type === ChannelType.GuildCategory
      )
      .sort((a, b) => a.rawPosition - b.rawPosition)
      .map(ch => ({
        id: ch.id,
        name: ch.name,
        type: ch.type === ChannelType.GuildVoice
          ? 'voice'
          : ch.type === ChannelType.GuildCategory
            ? 'category'
            : 'text',
        parentId: ch.parentId,
      }));

    const botHighestPos = guild.members.me?.roles.highest.position ?? 0;
    const roles = guild.roles.cache
      .filter(r => r.id !== guild.id && !r.managed)
      .sort((a, b) => b.position - a.position)
      .map(r => ({
        id: r.id,
        name: r.name,
        color: r.hexColor,
        position: r.position,
        assignableByBot: r.position < botHighestPos,
      }));

    return sendOk(reply, { channels, roles });
  });

  app.get('/api/v1/guilds/:guildId/settings', { preHandler: managerGuard }, async (request, reply) => {
    const { guildId } = request.params as { guildId: string };
    const settings = getGuildSettings(guildId);
    return sendOk(reply, toMaskedGuildSettings(settings));
  });

  app.patch('/api/v1/guilds/:guildId/settings', { preHandler: managerGuard }, async (request, reply) => {
    const { guildId } = request.params as { guildId: string };
    const parsed = guildSettingsPatchSchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid settings payload', parsed.error.flatten());
    }

    if (request.obGuildTier !== 'bot_admin') {
      const blockedMod = findRestrictedSettingModule(guildId, parsed.data as Record<string, unknown>);
      if (blockedMod) {
        return sendError(reply, 403, 'MODULE_RESTRICTED', `Module "${blockedMod}" is not enabled for this server`);
      }
    }

    const result = applyValidatedSettingsPatch(guildId, parsed.data);
    if (!result.ok) {
      return sendError(reply, 400, 'VALIDATION_ERROR', result.message);
    }

    if (
      parsed.data.language !== undefined ||
      parsed.data.birthdaysLanguage !== undefined ||
      parsed.data.birthdaysPrivacyMode !== undefined ||
      parsed.data.enableBirthdays !== undefined ||
      parsed.data.birthdaysPanelTitle !== undefined ||
      parsed.data.birthdaysPanelDescription !== undefined ||
      parsed.data.birthdaysCalendarTitle !== undefined ||
      parsed.data.birthdaysColor !== undefined
    ) {
      const guild = client.guilds.cache.get(guildId);
      if (guild && result.settings.birthdaysPanelChannelId && result.settings.enableBirthdays) {
        if (result.settings.birthdaysPanelMessageId) {
          await publishBirthdayPanelAndList(guild).catch(() => {});
        } else {
          await refreshBirthdayCalendarMessage(guild).catch(() => {});
        }
      }
    }

    if (
      parsed.data.language !== undefined ||
      parsed.data.ticketsLanguage !== undefined ||
      parsed.data.ticketsPanelTitle !== undefined ||
      parsed.data.ticketsPanelDescription !== undefined ||
      parsed.data.ticketsPanelButtonLabel !== undefined ||
      parsed.data.ticketsPanelButtonEmoji !== undefined ||
      parsed.data.ticketsPanelColor !== undefined
    ) {
      const guild = client.guilds.cache.get(guildId);
      if (guild && result.settings.ticketsPanelChannelId && result.settings.ticketsPanelMessageId && result.settings.enableTickets) {
        await publishTicketPanel(guild).catch(() => {});
      }
    }

    if (parsed.data.language !== undefined || parsed.data.tempVoiceLanguage !== undefined) {
      const guild = client.guilds.cache.get(guildId);
      if (guild && result.settings.enableTempVoice && result.settings.tempVoiceControlChannelId && result.settings.tempVoiceControlMessageId) {
        await postOrUpdateTempVoiceInterface(guild, result.settings.tempVoiceControlChannelId).catch(() => {});
      }
    }

    return sendOk(reply, result.settings);
  });

  app.get('/api/v1/guilds/:guildId/managers', { preHandler: managerGuard }, async (request, reply) => {
    const { guildId } = request.params as { guildId: string };
    const guild = client.guilds.cache.get(guildId)!;
    const roleIds = getManagerRoles(guildId);
    return sendOk(reply, {
      managerRoles: roleIds.map(id => {
        const role = guild.roles.cache.get(id);
        return { id, name: role?.name ?? null, color: role?.hexColor ?? null };
      }),
    });
  });

  app.post('/api/v1/guilds/:guildId/managers', { preHandler: adminGuard }, async (request, reply) => {
    const { guildId } = request.params as { guildId: string };
    const parsed = managerRoleBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid roleId', parsed.error.flatten());
    }

    const guild = client.guilds.cache.get(guildId)!;
    const role = guild.roles.cache.get(parsed.data.roleId);
    if (!role || role.id === guild.id) {
      return sendError(reply, 404, 'ROLE_NOT_FOUND', 'Role not found in this guild');
    }

    const added = addManagerRole(guildId, parsed.data.roleId);
    return sendOk(reply, { added, managerRoles: getManagerRoles(guildId) }, added ? 201 : 200);
  });

  app.delete('/api/v1/guilds/:guildId/managers/:roleId', { preHandler: adminGuard }, async (request, reply) => {
    const { guildId, roleId } = request.params as { guildId: string; roleId: string };
    if (!SNOWFLAKE_REGEX.test(roleId)) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid Discord role ID');
    }
    const removed = removeManagerRole(guildId, roleId);
    if (!removed) {
      return sendError(reply, 404, 'NOT_FOUND', 'Role is not in managerRoles');
    }
    return sendOk(reply, { removed: true, managerRoles: getManagerRoles(guildId) });
  });
}
