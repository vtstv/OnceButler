// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - HTTP Response & Ownership Helpers
// Licensed under MIT License

import type { FastifyReply } from 'fastify';
import { getDb } from '../../database/db.js';
import { resolveSettingFieldModule, type BotModuleKey } from '../../config/moduleAccess.js';
import { getGlobalEconomyRpgConfig } from '../../database/repositories/botSettingsRepo.js';
import { isModuleAllowedForGuild } from '../../database/repositories/moduleAccessRepo.js';
import { getGuildSettings, updateGuildSettings } from '../../database/repositories/settingsRepo.js';
import type { GuildSettings } from '../../database/repositories/settingsRepo.js';
import { serializeBossFixedTimes } from '../../rpg/rpgBossSchedule.js';
import { serializeLootWeightsTable } from '../../rpg/rpgClassWeapons.js';
import { isValidTimezone } from '../../utils/timezone.js';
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
  patch: Partial<Omit<GuildSettings, 'economyBossFixedTimes' | 'economyLootWeightsJson'>> & {
    economyBossFixedTimes?: string | string[];
    economyLootWeightsJson?: string | Record<string, Record<string, number>> | null;
  }
): { ok: true; settings: ReturnType<typeof toMaskedGuildSettings> } | { ok: false; message: string } {
  const current = getGuildSettings(guildId);

  if (patch.timezone !== undefined && !isValidTimezone(patch.timezone)) {
    return { ok: false, message: 'Invalid timezone (expected IANA timezone, e.g. Europe/Berlin)' };
  }
  if (patch.economyTimezone !== undefined && !isValidTimezone(patch.economyTimezone)) {
    return { ok: false, message: 'Invalid economyTimezone (expected IANA timezone, e.g. Europe/Berlin)' };
  }

  const nextWinStart = patch.economyBossWindowStartHour ?? current.economyBossWindowStartHour;
  const nextWinEnd = patch.economyBossWindowEndHour ?? current.economyBossWindowEndHour;
  const nextBossMode = patch.economyBossSpawnMode ?? current.economyBossSpawnMode;
  if (nextBossMode === 'window' && nextWinStart === nextWinEnd) {
    return { ok: false, message: 'economyBossWindowStartHour and economyBossWindowEndHour must differ' };
  }

  const serializedFixedTimes =
    patch.economyBossFixedTimes !== undefined
      ? serializeBossFixedTimes(patch.economyBossFixedTimes)
      : undefined;

  const bossScheduleChanged =
    (patch.timezone !== undefined && patch.timezone.trim() !== current.timezone) ||
    (patch.economyTimezone !== undefined && patch.economyTimezone.trim() !== current.economyTimezone) ||
    (patch.economyBossSpawnMode !== undefined && patch.economyBossSpawnMode !== current.economyBossSpawnMode) ||
    (patch.economyBossWindowStartHour !== undefined && patch.economyBossWindowStartHour !== current.economyBossWindowStartHour) ||
    (patch.economyBossWindowEndHour !== undefined && patch.economyBossWindowEndHour !== current.economyBossWindowEndHour) ||
    (serializedFixedTimes !== undefined && serializedFixedTimes !== current.economyBossFixedTimes);

  for (const field of ['welcomeImageUrl', 'leaveImageUrl', 'birthdaysGreetingImageUrl', 'streamAlertsDefaultImageUrl'] as const) {
    const urlVal = patch[field];
    if (typeof urlVal === 'string' && urlVal !== '' && !isSafeExternalHttpUrl(urlVal)) {
      return { ok: false, message: `${field} must be a public http(s) URL` };
    }
  }

  const globalEcon = getGlobalEconomyRpgConfig();
  const nextDaily = patch.economyDailyReward ?? patch.economyDailyAmount;
  const clampedDaily = nextDaily !== undefined ? Math.min(globalEcon.maxDailyReward, Math.max(1, nextDaily)) : undefined;
  const nextWorkMin = patch.economyWorkMin ?? current.economyWorkMin;
  const nextWorkMax = patch.economyWorkMax ?? current.economyWorkMax;
  const safeWorkMin = Math.min(globalEcon.maxWorkReward, Math.max(1, nextWorkMin));
  const safeWorkMax = Math.min(globalEcon.maxWorkReward, Math.max(safeWorkMin, nextWorkMax));
  const nextDropMin = patch.economyDropMinCoins ?? current.economyDropMinCoins;
  const nextDropMax = patch.economyDropMaxCoins ?? current.economyDropMaxCoins;
  const safeDropMin = Math.min(globalEcon.maxDropCoins, Math.max(1, nextDropMin));
  const safeDropMax = Math.min(globalEcon.maxDropCoins, Math.max(safeDropMin, nextDropMax));
  const nextHuntMin = patch.economyHuntRewardMin ?? current.economyHuntRewardMin;
  const nextHuntMax = patch.economyHuntRewardMax ?? current.economyHuntRewardMax;
  const safeHuntMin = Math.max(1, nextHuntMin);
  const safeHuntMax = Math.max(safeHuntMin, nextHuntMax);

  const { economyBossFixedTimes: _rawFixedTimes, economyLootWeightsJson: _rawLootWeights, ...restPatch } = patch;
  const serializedLootWeights =
    patch.economyLootWeightsJson === undefined
      ? undefined
      : patch.economyLootWeightsJson === null
        ? null
        : serializeLootWeightsTable(patch.economyLootWeightsJson);
  const sanitized: Partial<GuildSettings> = {
    ...restPatch,
    ...(patch.timezone !== undefined ? { timezone: patch.timezone.trim() } : {}),
    ...(patch.economyTimezone !== undefined ? { economyTimezone: patch.economyTimezone.trim() } : {}),
    ...(serializedFixedTimes !== undefined ? { economyBossFixedTimes: serializedFixedTimes } : {}),
    ...(serializedLootWeights !== undefined ? { economyLootWeightsJson: serializedLootWeights } : {}),
    ...(bossScheduleChanged ? { economyBossNextSpawnAt: 0, economyBossLastSlotKey: null } : {}),
    ...(clampedDaily !== undefined
      ? { economyDailyAmount: clampedDaily, economyDailyReward: clampedDaily }
      : {}),
    ...(patch.economyWorkMin !== undefined || patch.economyWorkMax !== undefined
      ? { economyWorkMin: safeWorkMin, economyWorkMax: safeWorkMax }
      : {}),
    ...(patch.economyWorkCooldown !== undefined
      ? { economyWorkCooldown: Math.max(globalEcon.minWorkCooldownMinutes, patch.economyWorkCooldown) }
      : {}),
    ...(patch.economyBankInterest !== undefined
      ? { economyBankInterest: Math.min(globalEcon.maxBankInterest, Math.max(0, patch.economyBankInterest)) }
      : {}),
    ...(patch.economyTransferFee !== undefined
      ? { economyTransferFee: Math.min(globalEcon.maxTransferFee, Math.max(0, patch.economyTransferFee)) }
      : {}),
    ...(patch.economyDuelMaxBet !== undefined
      ? { economyDuelMaxBet: Math.min(globalEcon.maxDuelBet, Math.max(1, patch.economyDuelMaxBet)) }
      : {}),
    ...(patch.economyHuntCooldownMinutes !== undefined
      ? { economyHuntCooldownMinutes: Math.max(globalEcon.minHuntCooldownMinutes, patch.economyHuntCooldownMinutes) }
      : {}),
    ...(patch.economyDropIntervalMinutes !== undefined
      ? { economyDropIntervalMinutes: Math.max(globalEcon.minDropIntervalMinutes, patch.economyDropIntervalMinutes) }
      : {}),
    ...(patch.economyDropMinCoins !== undefined || patch.economyDropMaxCoins !== undefined
      ? { economyDropMinCoins: safeDropMin, economyDropMaxCoins: safeDropMax }
      : {}),
    ...(patch.economyHuntRewardMin !== undefined || patch.economyHuntRewardMax !== undefined
      ? { economyHuntRewardMin: safeHuntMin, economyHuntRewardMax: safeHuntMax }
      : {}),
    ...(patch.economyHubColor !== undefined
      ? { economyHubColor: patch.economyHubColor === '' ? null : patch.economyHubColor }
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
    steamNewsTokenHarborKey: resolveSecretUpdate(patch.steamNewsTokenHarborKey, current.steamNewsTokenHarborKey),
    aiApiKey: resolveSecretUpdate(patch.aiApiKey, current.aiApiKey),
    aiDigestApiKey: resolveSecretUpdate(patch.aiDigestApiKey, current.aiDigestApiKey),
    imageGenApiKey: resolveSecretUpdate(patch.imageGenApiKey, current.imageGenApiKey),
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

export function findRestrictedSettingModule(
  guildId: string,
  patch: Record<string, unknown>
): BotModuleKey | null {
  for (const key of Object.keys(patch)) {
    const mod = resolveSettingFieldModule(key);
    if (mod && !isModuleAllowedForGuild(guildId, mod)) {
      return mod;
    }
  }
  return null;
}
