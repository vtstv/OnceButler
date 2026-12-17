// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - HTTP Response & Ownership Helpers
// Licensed under MIT License

import type { FastifyReply } from 'fastify';
import { getDb } from '../../database/db.js';
import { getGuildSettings, updateGuildSettings } from '../../database/repositories/settingsRepo.js';
import type { GuildSettings } from '../../database/repositories/settingsRepo.js';
import { isSafeExternalHttpUrl, parsePositiveIntId } from './validators.js';
import { resolveSecretUpdate, toMaskedGuildSettings } from './secretMask.js';
import type { GuildAccessRole, RbacTier } from '../types.js';

export function sendOk<T>(reply: FastifyReply, data: T, statusCode = 200): FastifyReply {
  return reply.code(statusCode).send({
    success: true,
    data,
    meta: { timestamp: Date.now() },
  });
}

export function sendError(
  reply: FastifyReply,
  statusCode: number,
  code: string,
  message: string,
  details?: unknown
): FastifyReply {
  return reply.code(statusCode).send({
    success: false,
    error: details !== undefined ? { code, message, details } : { code, message },
    meta: { timestamp: Date.now() },
  });
}

export function parseIntIdOrReply(raw: string, reply: FastifyReply, label = 'ID'): number | null {
  const id = parsePositiveIntId(raw);
  if (id === null) {
    sendError(reply, 400, 'BAD_REQUEST', `Invalid numeric ${label}`);
    return null;
  }
  return id;
}

export function assertGuildOwnership<T extends { guildId: string }>(
  record: T | null,
  guildId: string,
  reply: FastifyReply,
  entityName = 'Resource'
): record is T {
  if (!record || record.guildId !== guildId) {
    sendError(reply, 404, 'NOT_FOUND', `${entityName} not found in this guild`);
    return false;
  }
  return true;
}

export function countSqliteTables(): boolean {
  try {
    getDb().prepare('SELECT 1').get();
    return true;
  } catch {
    return false;
  }
}

export function applyValidatedSettingsPatch(
  guildId: string,
  patch: Partial<GuildSettings>
): { ok: true; settings: ReturnType<typeof toMaskedGuildSettings> } | { ok: false; message: string } {
  const current = getGuildSettings(guildId);

  for (const field of ['twitchDropsApiUrl', 'welcomeImageUrl', 'leaveImageUrl', 'birthdaysGreetingImageUrl', 'streamAlertsDefaultImageUrl'] as const) {
    const urlVal = patch[field];
    if (typeof urlVal === 'string' && urlVal !== '' && !isSafeExternalHttpUrl(urlVal)) {
      return { ok: false, message: `${field} must be a public http(s) URL` };
    }
  }

  const sanitized: Partial<GuildSettings> = {
    ...patch,
    ...(patch.economyDailyReward !== undefined && patch.economyDailyAmount === undefined
      ? { economyDailyAmount: patch.economyDailyReward }
      : {}),
    ...(patch.welcomeImageUrl !== undefined
      ? { welcomeImageUrl: patch.welcomeImageUrl === '' ? null : patch.welcomeImageUrl }
      : {}),
    ...(patch.leaveImageUrl !== undefined
      ? { leaveImageUrl: patch.leaveImageUrl === '' ? null : patch.leaveImageUrl }
      : {}),
    ...(patch.birthdaysGreetingImageUrl !== undefined
      ? { birthdaysGreetingImageUrl: patch.birthdaysGreetingImageUrl === '' ? null : patch.birthdaysGreetingImageUrl }
      : {}),
    ...(patch.streamAlertsDefaultImageUrl !== undefined
      ? { streamAlertsDefaultImageUrl: patch.streamAlertsDefaultImageUrl === '' ? null : patch.streamAlertsDefaultImageUrl }
      : {}),
    ...(patch.ticketsPanelColor !== undefined
      ? { ticketsPanelColor: patch.ticketsPanelColor === '' ? null : patch.ticketsPanelColor }
      : {}),
    ...(patch.birthdaysColor !== undefined
      ? { birthdaysColor: patch.birthdaysColor === '' ? null : patch.birthdaysColor }
      : {}),
    steamNewsGeminiKey: resolveSecretUpdate(patch.steamNewsGeminiKey, current.steamNewsGeminiKey),
    aiApiKey: resolveSecretUpdate(patch.aiApiKey, current.aiApiKey),
    imageGenApiKey: resolveSecretUpdate(patch.imageGenApiKey, current.imageGenApiKey),
    twitchDropsApiKey: resolveSecretUpdate(patch.twitchDropsApiKey, current.twitchDropsApiKey),
    streamAlertsTwitchClientSecret: resolveSecretUpdate(
      patch.streamAlertsTwitchClientSecret,
      current.streamAlertsTwitchClientSecret
    ),
  };

  updateGuildSettings(guildId, sanitized);
  return { ok: true, settings: toMaskedGuildSettings(getGuildSettings(guildId)) };
}

export function toPublicAccessRole(tier?: RbacTier): GuildAccessRole {
  return tier === 'guild_manager' ? 'guild_manager' : 'guild_admin';
}
