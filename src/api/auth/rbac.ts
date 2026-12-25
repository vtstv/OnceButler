// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - 3-Tier Live RBAC Resolver & Guards
// Licensed under MIT License

import { Client, Guild, GuildMember, PermissionFlagsBits } from 'discord.js';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { BotModuleKey } from '../../config/moduleAccess.js';
import { env } from '../../config/env.js';
import { isGuildAdminOverridden } from '../../database/repositories/adminOverrideRepo.js';
import { isModuleAllowedForGuild } from '../../database/repositories/moduleAccessRepo.js';
import { getGuildSettings, isManager } from '../../database/repositories/settingsRepo.js';
import { SNOWFLAKE_REGEX } from '../utils/validators.js';
import type { GuildAccessRole, RbacTier } from '../types.js';

interface CacheEntry {
  tier: RbacTier | null;
  expiresAt: number;
}

const CACHE_TTL_MS = 30_000;
const MAX_CACHE_ENTRIES = 2_000;
const rbacCache = new Map<string, CacheEntry>();

function cacheKey(guildId: string, userId: string): string {
  return `${guildId}:${userId}`;
}

export function invalidateGuildRbacCache(guildId: string, userId?: string): void {
  if (userId) {
    rbacCache.delete(cacheKey(guildId, userId));
    return;
  }
  const prefix = `${guildId}:`;
  for (const key of rbacCache.keys()) {
    if (key.startsWith(prefix)) {
      rbacCache.delete(key);
    }
  }
}

export function clearRbacCache(): void {
  rbacCache.clear();
}

export function isBotAdmin(userId: string, adminIds: string[] = env.botAdminIds): boolean {
  return adminIds.includes(userId);
}

async function fetchGuildMemberSafe(guild: Guild, userId: string): Promise<GuildMember | null> {
  const cached = guild.members.cache.get(userId);
  if (cached) return cached;

  try {
    return await guild.members.fetch({ user: userId, force: false });
  } catch (err: unknown) {
    const code = (err as { code?: number })?.code;
    if (code === 10007 || code === 10013) {
      return null;
    }
    throw err;
  }
}

export async function resolveGuildAccess(
  client: Client,
  guildId: string,
  userId: string,
  adminIds: string[] = env.botAdminIds
): Promise<RbacTier | null> {
  if (isBotAdmin(userId, adminIds)) {
    return 'bot_admin';
  }

  const key = cacheKey(guildId, userId);
  const now = Date.now();
  const cached = rbacCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.tier;
  }

  const guild = client.guilds.cache.get(guildId);
  if (!guild) {
    return null;
  }

  let tier: RbacTier | null = null;
  const member = await fetchGuildMemberSafe(guild, userId);
  if (member) {
    const isOwner = guild.ownerId === userId;
    const overridden = isGuildAdminOverridden(guildId);
    if (isOwner || (!overridden && member.permissions.has(PermissionFlagsBits.Administrator))) {
      tier = 'guild_admin';
    } else {
      const roleIds = member.roles.cache.map(r => r.id);
      if (isManager(guildId, roleIds)) {
        tier = 'guild_manager';
      }
    }
  }

  if (rbacCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = rbacCache.keys().next().value;
    if (oldest) rbacCache.delete(oldest);
  }
  rbacCache.set(key, { tier, expiresAt: now + CACHE_TTL_MS });
  return tier;
}

export async function resolveUserGuildContexts(
  client: Client,
  userId: string,
  adminIds: string[] = env.botAdminIds
): Promise<Array<{
  guildId: string;
  name: string;
  iconUrl: string | null;
  memberCount: number;
  role: GuildAccessRole;
}>> {
  const botAdmin = isBotAdmin(userId, adminIds);
  const guilds = Array.from(client.guilds.cache.values());
  const results: Array<{
    guildId: string;
    name: string;
    iconUrl: string | null;
    memberCount: number;
    role: GuildAccessRole;
  }> = [];

  const concurrency = 5;
  for (let i = 0; i < guilds.length; i += concurrency) {
    const chunk = guilds.slice(i, i + concurrency);
    const chunkResolved = await Promise.all(
      chunk.map(async (guild) => {
        if (botAdmin) {
          return {
            guildId: guild.id,
            name: guild.name,
            iconUrl: guild.iconURL({ size: 128 }),
            memberCount: guild.memberCount,
            role: 'guild_admin' as GuildAccessRole,
          };
        }
        const tier = await resolveGuildAccess(client, guild.id, userId, adminIds);
        if (tier === 'guild_admin' || tier === 'guild_manager') {
          return {
            guildId: guild.id,
            name: guild.name,
            iconUrl: guild.iconURL({ size: 128 }),
            memberCount: guild.memberCount,
            role: tier,
          };
        }
        return null;
      })
    );
    for (const item of chunkResolved) {
      if (item) results.push(item);
    }
  }

  return results;
}

function tierRank(tier: RbacTier): number {
  switch (tier) {
    case 'bot_admin': return 3;
    case 'guild_admin': return 2;
    case 'guild_manager': return 1;
  }
}

export function requireBotAdmin(adminIds: string[] = env.botAdminIds) {
  return async function botAdminGuard(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const userId = request.obUserId;
    if (!userId || !isBotAdmin(userId, adminIds)) {
      reply.code(403).send({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Bot administrator access required' },
        meta: { timestamp: Date.now() },
      });
      return reply;
    }
    request.obGuildTier = 'bot_admin';
  };
}

export function requireGuildRole(
  client: Client,
  minTier: GuildAccessRole,
  adminIds: string[] = env.botAdminIds
) {
  const requiredRank = tierRank(minTier);

  return async function guildRoleGuard(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const userId = request.obUserId;
    const guildId = (request.params as Record<string, string | undefined>).guildId;

    if (!guildId || !SNOWFLAKE_REGEX.test(guildId)) {
      reply.code(400).send({
        success: false,
        error: { code: 'BAD_REQUEST', message: 'Invalid guild ID' },
        meta: { timestamp: Date.now() },
      });
      return reply;
    }

    if (!client.guilds.cache.has(guildId)) {
      reply.code(404).send({
        success: false,
        error: { code: 'GUILD_NOT_FOUND', message: 'Bot is not present in the target guild' },
        meta: { timestamp: Date.now() },
      });
      return reply;
    }

    if (!userId) {
      reply.code(401).send({
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'Missing authenticated user' },
        meta: { timestamp: Date.now() },
      });
      return reply;
    }

    const tier = await resolveGuildAccess(client, guildId, userId, adminIds);
    if (!tier || tierRank(tier) < requiredRank) {
      reply.code(403).send({
        success: false,
        error: {
          code: 'FORBIDDEN',
          message: minTier === 'guild_admin'
            ? 'Discord Server Administrator permission required'
            : 'Bot Manager or Server Administrator permission required',
        },
        meta: { timestamp: Date.now() },
      });
      return reply;
    }

    request.obGuildTier = tier;
  };
}

export interface PlayableRpgGuild {
  guildId: string;
  name: string;
  iconUrl: string | null;
  memberCount: number;
  currencyName: string;
  currencyEmoji: string;
  enableRpg: boolean;
  enableBoss: boolean;
  enableMarket: boolean;
  enableClans: boolean;
  enableQuests: boolean;
  enableCrafting: boolean;
  enableClasses: boolean;
  enablePets: boolean;
  enableRob: boolean;
  enableCasino: boolean;
  seasonNumber: number;
  isManagerOrAdmin: boolean;
}

export async function resolvePlayableRpgGuilds(
  client: Client,
  userId: string,
  adminIds: string[] = env.botAdminIds
): Promise<PlayableRpgGuild[]> {
  const botAdmin = isBotAdmin(userId, adminIds);
  const guilds = Array.from(client.guilds.cache.values());
  const results: PlayableRpgGuild[] = [];

  const concurrency = 5;
  for (let i = 0; i < guilds.length; i += concurrency) {
    const chunk = guilds.slice(i, i + concurrency);
    const resolved = await Promise.all(
      chunk.map(async (guild) => {
        const settings = getGuildSettings(guild.id);
        if (!settings.enableEconomy || (!botAdmin && !isModuleAllowedForGuild(guild.id, 'economy'))) return null;

        let isMember = botAdmin;
        let isManagerOrAdmin = botAdmin;
        if (!botAdmin) {
          const member = await fetchGuildMemberSafe(guild, userId);
          if (!member) return null;
          isMember = true;
          const isOwner = guild.ownerId === userId;
          const overridden = isGuildAdminOverridden(guild.id);
          const roleIds = member.roles.cache.map((r) => r.id);
          isManagerOrAdmin =
            isOwner ||
            (!overridden && member.permissions.has(PermissionFlagsBits.Administrator)) ||
            isManager(guild.id, roleIds);
        }
        if (!isMember) return null;

        return {
          guildId: guild.id,
          name: guild.name,
          iconUrl: guild.iconURL({ size: 128 }),
          memberCount: guild.memberCount,
          currencyName: settings.economyCurrencyName,
          currencyEmoji: settings.economyCurrencyEmoji,
          enableRpg: settings.economyEnableRpg,
          enableBoss: settings.economyEnableBoss,
          enableMarket: settings.economyEnableMarket,
          enableClans: settings.economyEnableClans,
          enableQuests: settings.economyEnableQuests,
          enableCrafting: settings.economyEnableCrafting,
          enableClasses: settings.economyEnableClasses,
          enablePets: settings.economyEnablePets,
          enableRob: settings.economyEnableRob,
          enableCasino: settings.economyEnableCasino,
          seasonNumber: settings.economySeasonNumber ?? 1,
          isManagerOrAdmin,
        };
      })
    );
    for (const item of resolved) {
      if (item) results.push(item);
    }
  }

  return results;
}

export function requireGuildMember(
  client: Client,
  adminIds: string[] = env.botAdminIds
) {
  return async function guildMemberGuard(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const userId = request.obUserId;
    const guildId = (request.params as Record<string, string | undefined>).guildId;

    if (!guildId || !SNOWFLAKE_REGEX.test(guildId)) {
      reply.code(400).send({
        success: false,
        error: { code: 'BAD_REQUEST', message: 'Invalid guild ID' },
        meta: { timestamp: Date.now() },
      });
      return reply;
    }

    const guild = client.guilds.cache.get(guildId);
    if (!guild) {
      reply.code(404).send({
        success: false,
        error: { code: 'GUILD_NOT_FOUND', message: 'Bot is not present in the target guild' },
        meta: { timestamp: Date.now() },
      });
      return reply;
    }

    if (!userId) {
      reply.code(401).send({
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'Missing authenticated user' },
        meta: { timestamp: Date.now() },
      });
      return reply;
    }

    if (isBotAdmin(userId, adminIds)) {
      request.obGuildTier = 'bot_admin';
      return;
    }

    const member = await fetchGuildMemberSafe(guild, userId);
    if (!member) {
      reply.code(403).send({
        success: false,
        error: { code: 'FORBIDDEN', message: 'You must be a member of this Discord server to play' },
        meta: { timestamp: Date.now() },
      });
      return reply;
    }

    const tier = await resolveGuildAccess(client, guildId, userId, adminIds);
    if (tier) {
      request.obGuildTier = tier;
    }
  };
}

export function requireModuleAccess(
  moduleKey: BotModuleKey,
  adminIds: string[] = env.botAdminIds
) {
  return async function moduleAccessGuard(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    const userId = request.obUserId;
    if (userId && isBotAdmin(userId, adminIds)) {
      return;
    }
    const guildId = (request.params as Record<string, string | undefined>).guildId;
    if (!guildId || !SNOWFLAKE_REGEX.test(guildId)) {
      return;
    }
    if (!isModuleAllowedForGuild(guildId, moduleKey)) {
      reply.code(403).send({
        success: false,
        error: {
          code: 'MODULE_RESTRICTED',
          message: `Module "${moduleKey}" is not enabled for this server`,
        },
        meta: { timestamp: Date.now() },
      });
      return reply;
    }
  };
}
