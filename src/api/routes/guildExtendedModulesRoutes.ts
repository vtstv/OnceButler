// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Extended Modules Routes (Tickets, LFG, Stream Alerts, Birthdays)
// Licensed under MIT License

import type { Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import {
  BIRTHDAY_USER_ID_KEY_REGEX,
  deleteBirthday,
  listGuildBirthdays,
  upsertManualBirthdayEntry,
} from '../../database/repositories/birthdaysRepo.js';
import {
  createLfgTemplate,
  deleteLfgEvent,
  deleteLfgTemplate,
  getLfgEventById,
  getLfgSignups,
  getLfgTemplateById,
  listGuildLfgEvents,
  listGuildLfgTemplates,
  updateLfgEventStatus,
  updateLfgTemplate,
} from '../../database/repositories/lfgRepo.js';
import { getGuildSettings } from '../../database/repositories/settingsRepo.js';
import {
  createStreamFeed,
  deleteStreamFeed,
  getStreamFeedById,
  listGuildStreamFeeds,
  updateStreamFeed,
  type StreamPlatform,
} from '../../database/repositories/streamFeedsRepo.js';
import { listGuildTickets } from '../../database/repositories/ticketsRepo.js';
import {
  getZodiacDef,
  isValidCalendarDate,
  publishBirthdayPanelAndList,
  refreshBirthdayCalendarMessage,
  triggerSyntheticBirthdayTest,
} from '../../birthdays/birthdayService.js';
import { parseBirthdayImportText } from '../../birthdays/birthdayImportParser.js';
import { parseLfgDateTime } from '../../lfg/lfgDateParser.js';
import { publishLfgCreatorPanel, publishLfgEvent, refreshLfgMessage } from '../../lfg/lfgService.js';
import { assertSafePublicUrl, resolveYouTubeChannelFeedUrl } from '../../streams/feedParser.js';
import { testSingleStreamFeed } from '../../streams/streamAlertsService.js';
import { closeTicketById, publishTicketPanel } from '../../tickets/ticketsService.js';
import { requireGuildRole, requireModuleAccess } from '../auth/rbac.js';
import { assertGuildOwnership, parseIntIdOrReply, sendError, sendOk } from '../utils/httpHelpers.js';
import { externalHttpUrlSchema, isSafeExternalHttpUrl, nullableSnowflakeSchema, SNOWFLAKE_REGEX, snowflakeSchema } from '../utils/validators.js';

const createLfgSchema = z.object({
  title: z.string().min(1).max(100),
  game: z.string().max(80).nullable().optional(),
  description: z.string().max(500).nullable().optional(),
  activityType: z.enum(['raid', 'dungeon', 'pvp', 'coop']).default('raid'),
  channelId: nullableSnowflakeSchema,
  maxSlots: z.number().int().min(2).max(50).default(4),
  startsAt: z.number().int().nullable().optional(),
  startsAtText: z.string().max(60).nullable().optional(),
  templateId: z.number().int().positive().nullable().optional(),
  roleBased: z.boolean().default(false),
  imageUrl: z.union([externalHttpUrlSchema, z.literal('')]).nullable().optional(),
  rolesConfig: z.object({
    tank: z.number().int().min(0).max(20).optional(),
    healer: z.number().int().min(0).max(20).optional(),
    dps: z.number().int().min(0).max(40).optional(),
    flex: z.number().int().min(0).max(20).optional(),
  }).strict().nullable().optional(),
}).strict();

const lfgTemplateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(100),
  game: z.string().max(80).nullable().optional(),
  description: z.string().max(500).nullable().optional(),
  activityType: z.enum(['raid', 'dungeon', 'pvp', 'coop']).default('raid'),
  channelId: nullableSnowflakeSchema,
  maxSlots: z.number().int().min(2).max(50).default(4),
  defaultTime: z.union([z.string().regex(/^\d{1,2}:\d{2}$/), z.literal('')]).nullable().optional(),
  imageUrl: z.union([externalHttpUrlSchema, z.literal('')]).nullable().optional(),
  roleBased: z.boolean().default(false),
  rolesConfig: z.object({
    tank: z.number().int().min(0).max(20).optional(),
    healer: z.number().int().min(0).max(20).optional(),
    dps: z.number().int().min(0).max(40).optional(),
    flex: z.number().int().min(0).max(20).optional(),
  }).strict().nullable().optional(),
}).strict();

const createStreamFeedSchema = z.object({
  platform: z.enum(['twitch', 'youtube', 'rss']),
  sourceId: z.string().min(1).max(300),
  displayName: z.string().min(1).max(80),
  channelId: nullableSnowflakeSchema,
  mentionRoleId: nullableSnowflakeSchema,
  customMessage: z.string().max(300).nullable().optional(),
  imageMode: z.enum(['auto', 'custom', 'none']).default('auto'),
  customImageUrl: z.union([externalHttpUrlSchema, z.literal('')]).nullable().optional(),
  youtubeMode: z.enum(['live', 'videos', 'both']).default('live'),
}).strict();

const patchStreamFeedSchema = z.object({
  displayName: z.string().min(1).max(80).optional(),
  channelId: nullableSnowflakeSchema,
  mentionRoleId: nullableSnowflakeSchema,
  customMessage: z.string().max(300).nullable().optional(),
  imageMode: z.enum(['auto', 'custom', 'none']).optional(),
  customImageUrl: z.union([externalHttpUrlSchema, z.literal('')]).nullable().optional(),
  youtubeMode: z.enum(['live', 'videos', 'both']).optional(),
  enabled: z.boolean().optional(),
}).strict();

const closeTicketSchema = z.object({
  reason: z.string().max(300).nullable().optional(),
}).strict();

const birthdayTestSchema = z.object({
  userId: snowflakeSchema.optional(),
}).strict();

export function registerGuildExtendedModulesRoutes(
  app: FastifyInstance,
  client: Client,
  botAdminIds: string[] = env.botAdminIds
): void {
  const managerGuard = requireGuildRole(client, 'guild_manager', botAdminIds);
  const ticketsGuards = [managerGuard, requireModuleAccess('tickets', botAdminIds)];
  const lfgGuards = [managerGuard, requireModuleAccess('lfg', botAdminIds)];
  const streamGuards = [managerGuard, requireModuleAccess('streamAlerts', botAdminIds)];
  const birthdayGuards = [managerGuard, requireModuleAccess('birthdays', botAdminIds)];

  // ==================== TICKETS ====================
  app.get('/api/v1/guilds/:guildId/tickets', { preHandler: ticketsGuards }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const tickets = listGuildTickets(guildId, undefined, 100);
    return sendOk(reply, { tickets });
  });

  app.post('/api/v1/guilds/:guildId/tickets/panel', { preHandler: ticketsGuards }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const guild = client.guilds.cache.get(guildId)!;
    const res = await publishTicketPanel(guild);
    if (!res.ok) return sendError(reply, 400, 'BAD_REQUEST', res.error || 'Failed to publish ticket panel');
    return sendOk(reply, { published: true });
  });

  app.post('/api/v1/guilds/:guildId/tickets/:ticketId/close', { preHandler: ticketsGuards }, async (req, reply) => {
    const { guildId, ticketId } = req.params as { guildId: string; ticketId: string };
    const id = parseIntIdOrReply(ticketId, reply, 'ticket ID');
    if (id === null) return;
    const parsed = closeTicketSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid close payload', parsed.error.flatten());
    }
    const guild = client.guilds.cache.get(guildId)!;
    const actorId = req.obUserId || client.user?.id || '0';
    const res = await closeTicketById(guild, id, actorId, parsed.data.reason ?? null);
    if (!res.ok) return sendError(reply, 400, 'BAD_REQUEST', res.error);
    return sendOk(reply, { ticket: res.ticket });
  });

  // ==================== LFG / SQUAD SIGNUPS ====================
  app.get('/api/v1/guilds/:guildId/lfg', { preHandler: lfgGuards }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const events = listGuildLfgEvents(guildId, true, 50).map(ev => ({
      ...ev,
      signups: getLfgSignups(ev.id),
    }));
    return sendOk(reply, { events });
  });

  app.post('/api/v1/guilds/:guildId/lfg', { preHandler: lfgGuards }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = createLfgSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid LFG payload', parsed.error.flatten());
    }
    const guild = client.guilds.cache.get(guildId)!;
    const d = parsed.data;
    const settings = getGuildSettings(guildId);
    const tpl = d.templateId ? getLfgTemplateById(d.templateId) : null;
    if (d.templateId && (!tpl || tpl.guildId !== guildId)) {
      return sendError(reply, 404, 'NOT_FOUND', 'LFG template not found');
    }

    let startsAt: number | null = d.startsAt ?? null;
    if (startsAt === null && d.startsAtText && d.startsAtText.trim()) {
      const p = parseLfgDateTime(d.startsAtText, settings.timezone);
      if (!p.ok) {
        return sendError(reply, 400, 'VALIDATION_ERROR', `Invalid date/time format (timezone: ${settings.timezone})`);
      }
      startsAt = p.timestampMs;
    }

    const rolesConfig = d.rolesConfig
      ? d.rolesConfig
      : d.roleBased
        ? { tank: 1, healer: 1, dps: Math.max(1, d.maxSlots - 2) }
        : (tpl?.rolesConfig ?? null);

    const res = await publishLfgEvent(guild, {
      channelId: d.channelId ?? tpl?.channelId ?? null,
      creatorId: req.obUserId || client.user?.id || guild.ownerId,
      title: d.title || tpl?.title || 'Raid',
      game: d.game ?? tpl?.game ?? null,
      description: d.description ?? tpl?.description ?? null,
      activityType: d.activityType || tpl?.activityType || 'raid',
      maxSlots: d.maxSlots || tpl?.maxSlots || settings.lfgDefaultMaxSlots,
      startsAt,
      rolesConfig,
      imageUrl: (d.imageUrl !== undefined ? (d.imageUrl?.trim() || null) : (tpl?.imageUrl ?? null)),
    });

    if (!res.ok) return sendError(reply, 400, 'BAD_REQUEST', res.error);
    return sendOk(reply, { event: { ...res.event, signups: getLfgSignups(res.event.id) } }, 201);
  });

  app.post('/api/v1/guilds/:guildId/lfg/panel', { preHandler: lfgGuards }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const guild = client.guilds.cache.get(guildId)!;
    const res = await publishLfgCreatorPanel(guild);
    if (!res.ok) return sendError(reply, 400, 'BAD_REQUEST', res.error);
    return sendOk(reply, res, 201);
  });

  app.get('/api/v1/guilds/:guildId/lfg/templates', { preHandler: lfgGuards }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    return sendOk(reply, { templates: listGuildLfgTemplates(guildId) });
  });

  app.post('/api/v1/guilds/:guildId/lfg/templates', { preHandler: lfgGuards }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = lfgTemplateSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid LFG template payload', parsed.error.flatten());
    }
    const d = parsed.data;
    const rolesConfig = d.rolesConfig
      ? d.rolesConfig
      : d.roleBased
        ? { tank: 1, healer: 1, dps: Math.max(1, d.maxSlots - 2) }
        : null;
    const tpl = createLfgTemplate({
      guildId,
      name: d.name,
      title: d.title,
      game: d.game ?? null,
      description: d.description ?? null,
      activityType: d.activityType,
      channelId: d.channelId ?? null,
      maxSlots: d.maxSlots,
      rolesConfig,
      defaultTime: d.defaultTime && d.defaultTime.trim() ? d.defaultTime.trim() : null,
      imageUrl: d.imageUrl && d.imageUrl.trim() ? d.imageUrl.trim() : null,
      createdBy: req.obUserId || client.user?.id || '0',
    });
    return sendOk(reply, { template: tpl }, 201);
  });

  app.patch('/api/v1/guilds/:guildId/lfg/templates/:templateId', { preHandler: lfgGuards }, async (req, reply) => {
    const { guildId, templateId } = req.params as { guildId: string; templateId: string };
    const id = parseIntIdOrReply(templateId, reply, 'LFG template ID');
    if (id === null) return;
    const existing = getLfgTemplateById(id);
    if (!assertGuildOwnership(existing, guildId, reply, 'LFG template')) return;
    const parsed = lfgTemplateSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid LFG template payload', parsed.error.flatten());
    }
    const d = parsed.data;
    const rolesConfig = d.rolesConfig !== undefined
      ? d.rolesConfig
      : d.roleBased !== undefined
        ? (d.roleBased ? { tank: 1, healer: 1, dps: Math.max(1, (d.maxSlots ?? existing.maxSlots) - 2) } : null)
        : undefined;
    const updated = updateLfgTemplate(id, {
      name: d.name,
      title: d.title,
      game: d.game,
      description: d.description,
      activityType: d.activityType,
      channelId: d.channelId,
      maxSlots: d.maxSlots,
      rolesConfig,
      defaultTime: d.defaultTime !== undefined ? (d.defaultTime?.trim() || null) : undefined,
      imageUrl: d.imageUrl !== undefined ? (d.imageUrl?.trim() || null) : undefined,
    });
    return sendOk(reply, { template: updated });
  });

  app.delete('/api/v1/guilds/:guildId/lfg/templates/:templateId', { preHandler: lfgGuards }, async (req, reply) => {
    const { guildId, templateId } = req.params as { guildId: string; templateId: string };
    const id = parseIntIdOrReply(templateId, reply, 'LFG template ID');
    if (id === null) return;
    const existing = getLfgTemplateById(id);
    if (!assertGuildOwnership(existing, guildId, reply, 'LFG template')) return;
    deleteLfgTemplate(id);
    return sendOk(reply, { deleted: true });
  });

  app.post('/api/v1/guilds/:guildId/lfg/:eventId/close', { preHandler: lfgGuards }, async (req, reply) => {
    const { guildId, eventId } = req.params as { guildId: string; eventId: string };
    const id = parseIntIdOrReply(eventId, reply, 'LFG event ID');
    if (id === null) return;
    const existing = getLfgEventById(id);
    if (!assertGuildOwnership(existing, guildId, reply, 'LFG event')) return;
    const updated = updateLfgEventStatus(id, 'closed')!;
    const guild = client.guilds.cache.get(guildId)!;
    await refreshLfgMessage(guild, id);
    return sendOk(reply, { event: updated });
  });

  app.delete('/api/v1/guilds/:guildId/lfg/:eventId', { preHandler: lfgGuards }, async (req, reply) => {
    const { guildId, eventId } = req.params as { guildId: string; eventId: string };
    const id = parseIntIdOrReply(eventId, reply, 'LFG event ID');
    if (id === null) return;
    const existing = getLfgEventById(id);
    if (!assertGuildOwnership(existing, guildId, reply, 'LFG event')) return;
    deleteLfgEvent(id);
    return sendOk(reply, { deleted: true });
  });

  // ==================== STREAM & RSS ALERTS ====================
  app.get('/api/v1/guilds/:guildId/stream-feeds', { preHandler: streamGuards }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    return sendOk(reply, { feeds: listGuildStreamFeeds(guildId) });
  });

  app.post('/api/v1/guilds/:guildId/stream-feeds', { preHandler: streamGuards }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = createStreamFeedSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid stream feed payload', parsed.error.flatten());
    }
    const { platform, channelId, mentionRoleId, customMessage, imageMode, customImageUrl, youtubeMode } = parsed.data;
    let displayName = parsed.data.displayName;
    const normalizedImageUrl = customImageUrl && customImageUrl.trim() !== '' ? customImageUrl.trim() : null;
    if (normalizedImageUrl && !isSafeExternalHttpUrl(normalizedImageUrl)) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Custom image URL must be a public http(s) URL');
    }
    const rawSourceId = parsed.data.sourceId.trim();
    let sourceId = rawSourceId;

    try {
      if (platform === 'rss') {
        await assertSafePublicUrl(sourceId);
      } else if (platform === 'youtube') {
        const resolved = await resolveYouTubeChannelFeedUrl(sourceId);
        sourceId = resolved.channelId;
        if (resolved.title && (!displayName.trim() || displayName.trim() === rawSourceId)) {
          displayName = resolved.title.slice(0, 80);
        }
      } else if (platform === 'twitch') {
        sourceId = sourceId.replace(/^https?:\/\/(www\.)?twitch\.tv\//i, '').replace(/\/.*$/, '').toLowerCase();
        if (!/^[a-z0-9_]{2,32}$/.test(sourceId)) {
          return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid Twitch username');
        }
      }
      const feed = createStreamFeed({
        guildId,
        platform: platform as StreamPlatform,
        sourceId,
        displayName,
        channelId: channelId ?? null,
        mentionRoleId: mentionRoleId ?? null,
        customMessage: customMessage ?? null,
        imageMode,
        customImageUrl: normalizedImageUrl,
        youtubeMode,
      });
      return sendOk(reply, { feed }, 201);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create feed';
      if (msg.includes('UNIQUE constraint')) {
        return sendError(reply, 409, 'CONFLICT', 'This source is already added on this server.');
      }
      return sendError(reply, 400, 'BAD_REQUEST', msg);
    }
  });

  app.patch('/api/v1/guilds/:guildId/stream-feeds/:feedId', { preHandler: streamGuards }, async (req, reply) => {
    const { guildId, feedId } = req.params as { guildId: string; feedId: string };
    const id = parseIntIdOrReply(feedId, reply, 'feed ID');
    if (id === null) return;
    const existing = getStreamFeedById(id);
    if (!assertGuildOwnership(existing, guildId, reply, 'Stream feed')) return;
    const parsed = patchStreamFeedSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid feed update payload', parsed.error.flatten());
    }
    const patchPayload = { ...parsed.data };
    if (patchPayload.customImageUrl !== undefined) {
      const trimmedImg = patchPayload.customImageUrl ? patchPayload.customImageUrl.trim() : '';
      if (trimmedImg && !isSafeExternalHttpUrl(trimmedImg)) {
        return sendError(reply, 400, 'VALIDATION_ERROR', 'Custom image URL must be a public http(s) URL');
      }
      patchPayload.customImageUrl = trimmedImg || null;
    }
    const updated = updateStreamFeed(id, patchPayload);
    return sendOk(reply, { feed: updated });
  });

  app.post('/api/v1/guilds/:guildId/stream-feeds/:feedId/test', { preHandler: streamGuards }, async (req, reply) => {
    const { guildId, feedId } = req.params as { guildId: string; feedId: string };
    const id = parseIntIdOrReply(feedId, reply, 'feed ID');
    if (id === null) return;
    const existing = getStreamFeedById(id);
    if (!assertGuildOwnership(existing, guildId, reply, 'Stream feed')) return;
    const body = (req.body ?? {}) as { sendPreview?: boolean };
    const result = await testSingleStreamFeed(client, existing, Boolean(body.sendPreview));
    return sendOk(reply, result);
  });

  app.delete('/api/v1/guilds/:guildId/stream-feeds/:feedId', { preHandler: streamGuards }, async (req, reply) => {
    const { guildId, feedId } = req.params as { guildId: string; feedId: string };
    const id = parseIntIdOrReply(feedId, reply, 'feed ID');
    if (id === null) return;
    const existing = getStreamFeedById(id);
    if (!assertGuildOwnership(existing, guildId, reply, 'Stream feed')) return;
    deleteStreamFeed(id);
    return sendOk(reply, { deleted: true });
  });

  // ==================== BIRTHDAYS ====================
  app.get('/api/v1/guilds/:guildId/birthdays', { preHandler: birthdayGuards }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const guild = client.guilds.cache.get(guildId)!;
    const settings = getGuildSettings(guildId);
    const records = listGuildBirthdays(guildId);

    const entries = records.map(r => {
      const z = getZodiacDef(r.zodiac);
      const hidden =
        settings.birthdaysPrivacyMode === 'anonymous' ||
        (settings.birthdaysPrivacyMode === 'user_choice' && !r.isPublic);
      const member = !hidden && r.isDiscordMember ? guild.members.cache.get(r.userId) : undefined;
      const customName = !hidden ? r.displayName : null;
      const resolvedDisplayName = hidden
        ? null
        : r.isDiscordMember
          ? (customName || member?.displayName || r.userId)
          : (customName || r.userId);
      return {
        month: r.month,
        day: r.day,
        year: hidden ? null : r.year,
        zodiac: r.zodiac,
        zodiacEmoji: z.emoji,
        isPublic: !hidden,
        isDiscordMember: r.isDiscordMember,
        userId: hidden ? null : r.userId,
        customName,
        displayName: resolvedDisplayName,
      };
    });

    const botId = client.user?.id;
    const reqUserId = req.obUserId;
    const quickPickIds = [botId, reqUserId].filter((id): id is string => Boolean(id));
    const uniqueQuickIds = Array.from(new Set(quickPickIds));
    const members: Array<{ id: string; displayName: string; username: string; isBot: boolean }> = [];

    for (const id of uniqueQuickIds) {
      const m = guild.members.cache.get(id) ?? (typeof guild.members.fetch === 'function' ? await guild.members.fetch(id).catch(() => null) : null);
      if (m) {
        members.push({
          id: m.id,
          displayName: m.displayName || m.user?.username || m.id,
          username: m.user?.username || m.id,
          isBot: Boolean(m.user?.bot),
        });
      }
    }

    return sendOk(reply, {
      privacyMode: settings.birthdaysPrivacyMode,
      totalCount: records.length,
      entries,
      members,
    });
  });

  app.get('/api/v1/guilds/:guildId/members/search', { preHandler: managerGuard }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const guild = client.guilds.cache.get(guildId)!;
    const query = String((req.query as { q?: string })?.q ?? '').trim();
    if (!query) {
      return sendOk(reply, { members: [] });
    }

    const foundMap = new Map<string, { id: string; displayName: string; username: string; isBot: boolean }>();
    const addMember = (m: any) => {
      if (!m?.id || foundMap.has(m.id)) return;
      foundMap.set(m.id, {
        id: m.id,
        displayName: m.displayName || m.user?.username || m.id,
        username: m.user?.username || m.id,
        isBot: Boolean(m.user?.bot),
      });
    };

    if (SNOWFLAKE_REGEX.test(query)) {
      const exact = guild.members.cache.get(query)
        ?? (typeof guild.members.fetch === 'function' ? await guild.members.fetch(query).catch(() => null) : null);
      if (exact) addMember(exact);
      return sendOk(reply, { members: Array.from(foundMap.values()) });
    }

    if (typeof guild.members.search === 'function') {
      const searched = await guild.members.search({ query, limit: 15 }).catch(() => null);
      if (searched) {
        for (const m of searched.values()) addMember(m);
      }
    }

    if (foundMap.size < 15) {
      const lower = query.toLowerCase();
      for (const m of guild.members.cache.values()) {
        const dn = (m.displayName || '').toLowerCase();
        const un = (m.user?.username || '').toLowerCase();
        if (dn.includes(lower) || un.includes(lower)) {
          addMember(m);
          if (foundMap.size >= 15) break;
        }
      }
    }

    return sendOk(reply, { members: Array.from(foundMap.values()).slice(0, 15) });
  });

  app.post('/api/v1/guilds/:guildId/birthdays/test', { preHandler: birthdayGuards }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const parsed = birthdayTestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid test payload', parsed.error.flatten());
    }
    const guild = client.guilds.cache.get(guildId)!;
    const targetUserId = parsed.data.userId || client.user?.id || guild.ownerId;
    const result = await triggerSyntheticBirthdayTest(guild, targetUserId);
    if (!result.ok) {
      return sendError(reply, 400, 'BAD_REQUEST', result.error || 'Synthetic birthday test failed', result);
    }
    return sendOk(reply, result);
  });

  app.post('/api/v1/guilds/:guildId/birthdays/panel', { preHandler: birthdayGuards }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const guild = client.guilds.cache.get(guildId)!;
    const res = await publishBirthdayPanelAndList(guild);
    if (!res.ok) return sendError(reply, 400, 'BAD_REQUEST', res.error || 'Failed to publish birthday panel');
    return sendOk(reply, { published: true });
  });

  app.post('/api/v1/guilds/:guildId/birthdays/refresh-list', { preHandler: birthdayGuards }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const guild = client.guilds.cache.get(guildId)!;
    await refreshBirthdayCalendarMessage(guild);
    return sendOk(reply, { refreshed: true });
  });

  app.post('/api/v1/guilds/:guildId/birthdays', { preHandler: birthdayGuards }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const upsertSchema = z.object({
      userId: z.string().regex(BIRTHDAY_USER_ID_KEY_REGEX).nullable().optional(),
      displayName: z.string().trim().max(80).nullable().optional(),
      isDiscordMember: z.boolean().default(true),
      day: z.number().int().min(1).max(31),
      month: z.number().int().min(1).max(12),
      year: z.number().int().min(1920).max(2026).nullable().optional(),
      isPublic: z.boolean().default(true),
    }).strict();

    const parsed = upsertSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid birthday payload', parsed.error.flatten());
    }

    const d = parsed.data;
    if (!isValidCalendarDate(d.day, d.month, d.year ?? null)) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid calendar date');
    }

    if (d.isDiscordMember && (!d.userId || !SNOWFLAKE_REGEX.test(d.userId))) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Valid Discord userId is required for Discord members');
    }
    if (!d.isDiscordMember && (!d.displayName || !d.displayName.trim())) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'displayName is required for non-Discord members');
    }

    const res = upsertManualBirthdayEntry({
      guildId,
      userId: d.userId ?? null,
      displayName: d.displayName ?? null,
      isDiscordMember: d.isDiscordMember,
      day: d.day,
      month: d.month,
      year: d.year,
      isPublic: d.isPublic,
    });

    const guild = client.guilds.cache.get(guildId)!;
    await refreshBirthdayCalendarMessage(guild).catch(() => {});
    return sendOk(reply, { entry: res.record, action: res.action }, res.action === 'created' ? 201 : 200);
  });

  app.post('/api/v1/guilds/:guildId/birthdays/import', { preHandler: birthdayGuards }, async (req, reply) => {
    const { guildId } = req.params as { guildId: string };
    const importSchema = z.object({
      text: z.string().min(1).max(20000),
      defaultPublic: z.boolean().default(true),
    }).strict();

    const parsed = importSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid birthday import payload', parsed.error.flatten());
    }

    const { items, skippedLines } = parseBirthdayImportText(parsed.data.text);
    let created = 0;
    let updated = 0;

    for (const item of items) {
      const res = upsertManualBirthdayEntry({
        guildId,
        userId: item.userId,
        displayName: item.displayName,
        isDiscordMember: item.isDiscordMember,
        month: item.month,
        day: item.day,
        year: item.year === null ? undefined : item.year,
        isPublic: parsed.data.defaultPublic,
      });
      if (res.action === 'created') created++;
      else updated++;
    }

    if (items.length > 0) {
      const guild = client.guilds.cache.get(guildId)!;
      await refreshBirthdayCalendarMessage(guild).catch(() => {});
    }

    return sendOk(reply, {
      importedCount: items.length,
      created,
      updated,
      skippedCount: skippedLines.length,
      skippedLines,
    });
  });

  app.delete('/api/v1/guilds/:guildId/birthdays/:userId', { preHandler: birthdayGuards }, async (req, reply) => {
    const { guildId, userId } = req.params as { guildId: string; userId: string };
    if (!BIRTHDAY_USER_ID_KEY_REGEX.test(userId)) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid user ID');
    }
    const deleted = deleteBirthday(guildId, userId);
    if (!deleted) {
      return sendError(reply, 404, 'NOT_FOUND', 'Birthday entry not found');
    }
    const guild = client.guilds.cache.get(guildId)!;
    await refreshBirthdayCalendarMessage(guild).catch(() => {});
    return sendOk(reply, { deleted: true });
  });
}
