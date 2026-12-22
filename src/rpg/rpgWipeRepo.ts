// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Full RPG Server Wipe Service (Clean Slate)
// Licensed under MIT License

import crypto from 'node:crypto';
import type { Client } from 'discord.js';
import { env } from '../config/env.js';
import { getDb } from '../database/db.js';
import { invalidateGuildSettingsCache } from '../database/repositories/settingsRepo.js';

export const WIPE_CONFIRMATION_PHRASE = 'WIPE';
const WIPE_PREVIEW_TTL_MS = 10 * 60 * 1000;
const EPHEMERAL_WIPE_SECRET = crypto.randomBytes(32).toString('hex');

export interface ServerWipeOptions {
  includeShop: boolean;
  includeCustomItems: boolean;
  previewToken?: string;
  confirmText?: string;
  actorId?: string | null;
}

export interface ServerWipeCounts {
  wallets: number;
  transactions: number;
  rolePurchases: number;
  pendingRolePurchases: number;
  pendingRoleEscrowedCoins: number;
  inventory: number;
  pets: number;
  achievements: number;
  quests: number;
  drops: number;
  duels: number;
  mpGames: number;
  openMpWagered: number;
  openMpEscrowedCoins: number;
  raidBosses: number;
  raidDamage: number;
  activeBosses: number;
  marketListings: number;
  clans: number;
  clanMembers: number;
  contractProgress: number;
  contractTargets: number;
  contractAttempts: number;
  events: number;
  seasons: number;
  shopItems: number;
  customItems: number;
}

export interface ServerWipePreview {
  guildId: string;
  currentSeasonNumber: number;
  options: {
    includeShop: boolean;
    includeCustomItems: boolean;
  };
  affectedCounts: ServerWipeCounts;
  totalRowsToDelete: number;
  confirmationPhrase: typeof WIPE_CONFIRMATION_PHRASE;
  previewToken: string;
  previewExpiresAt: number;
}

export interface ServerWipeResult {
  ok: boolean;
  code?:
    | 'WIPE_PREVIEW_REQUIRED'
    | 'WIPE_PREVIEW_INVALID'
    | 'WIPE_PREVIEW_EXPIRED'
    | 'WIPE_CONFIRM_TEXT_MISMATCH';
  error?: string;
  seasonNumber?: number;
  wipedCounts?: ServerWipeCounts;
  totalDeleted?: number;
}

function getWipeTokenSecret(): string {
  return process.env.API_HMAC_SECRET || env.apiHmacSecret || EPHEMERAL_WIPE_SECRET;
}

function hashWipeOptions(options: { includeShop: boolean; includeCustomItems: boolean }): string {
  const canonical = JSON.stringify({
    includeShop: Boolean(options.includeShop),
    includeCustomItems: Boolean(options.includeCustomItems),
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

function signWipePreviewToken(
  guildId: string,
  options: { includeShop: boolean; includeCustomItems: boolean },
  issuedAt: number
): string {
  const payload = {
    v: 'wipe1',
    g: guildId,
    h: hashWipeOptions(options),
    t: issuedAt,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getWipeTokenSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyWipePreviewToken(
  token: string | undefined,
  guildId: string,
  options: { includeShop: boolean; includeCustomItems: boolean },
  nowMs: number
): { ok: true } | { ok: false; code: 'WIPE_PREVIEW_REQUIRED' | 'WIPE_PREVIEW_INVALID' | 'WIPE_PREVIEW_EXPIRED'; error: string } {
  if (!token) {
    return { ok: false, code: 'WIPE_PREVIEW_REQUIRED', error: 'A fresh server wipe preview token is required.' };
  }
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, code: 'WIPE_PREVIEW_INVALID', error: 'Invalid server wipe preview token.' };
  }
  const [body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getWipeTokenSecret()).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { ok: false, code: 'WIPE_PREVIEW_INVALID', error: 'Server wipe preview token signature mismatch.' };
  }
  let parsed: { v?: string; g?: string; h?: string; t?: number };
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, code: 'WIPE_PREVIEW_INVALID', error: 'Malformed server wipe preview token.' };
  }
  if (parsed.v !== 'wipe1' || parsed.g !== guildId) {
    return { ok: false, code: 'WIPE_PREVIEW_INVALID', error: 'Server wipe preview token does not match this server.' };
  }
  if (parsed.h !== hashWipeOptions(options)) {
    return { ok: false, code: 'WIPE_PREVIEW_INVALID', error: 'Selected wipe options do not match the previewed token.' };
  }
  if (!Number.isFinite(parsed.t) || nowMs < parsed.t! || nowMs - parsed.t! > WIPE_PREVIEW_TTL_MS) {
    return { ok: false, code: 'WIPE_PREVIEW_EXPIRED', error: 'Server wipe preview has expired. Please preview again.' };
  }
  return { ok: true };
}

function normalizeWipeOptions(input: Partial<ServerWipeOptions> = {}): ServerWipeOptions {
  // Omitted flags NEVER implicitly delete shop or custom item definitions.
  return {
    includeShop: input.includeShop === true,
    includeCustomItems: input.includeCustomItems === true,
    previewToken: input.previewToken,
    confirmText: input.confirmText,
    actorId: input.actorId ?? null,
  };
}

function countQuery(sql: string, guildId: string): number {
  const db = getDb();
  const row = db.prepare(sql).get(guildId) as { c?: number } | undefined;
  return row?.c ?? 0;
}

function readWipeCounts(guildId: string): ServerWipeCounts {
  const db = getDb();
  const mpRow = db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         COALESCE(SUM(CASE WHEN status IN ('pending', 'setup', 'active') AND bet_coins > 0 THEN 1 ELSE 0 END), 0) AS wagered,
         COALESCE(SUM(CASE WHEN status IN ('pending', 'setup', 'active') AND bet_coins > 0 THEN (CASE WHEN status = 'pending' THEN bet_coins ELSE bet_coins * 2 END) ELSE 0 END), 0) AS escrowed
       FROM rpg_mp_games WHERE guild_id = ?`
    )
    .get(guildId) as { total?: number; wagered?: number; escrowed?: number } | undefined;

  const roleRow = db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         COALESCE(SUM(CASE WHEN status = 'pending_role' THEN 1 ELSE 0 END), 0) AS pending,
         COALESCE(SUM(CASE WHEN status = 'pending_role' THEN from_cash + from_bank ELSE 0 END), 0) AS escrowed
       FROM economy_role_purchases WHERE guild_id = ?`
    )
    .get(guildId) as { total?: number; pending?: number; escrowed?: number } | undefined;

  return {
    wallets: countQuery(`SELECT COUNT(*) AS c FROM economy_wallets WHERE guild_id = ?`, guildId),
    transactions: countQuery(`SELECT COUNT(*) AS c FROM economy_transactions WHERE guild_id = ?`, guildId),
    rolePurchases: roleRow?.total ?? 0,
    pendingRolePurchases: roleRow?.pending ?? 0,
    pendingRoleEscrowedCoins: roleRow?.escrowed ?? 0,
    inventory: countQuery(`SELECT COUNT(*) AS c FROM user_inventory WHERE guild_id = ?`, guildId),
    pets: countQuery(`SELECT COUNT(*) AS c FROM rpg_user_pets WHERE guild_id = ?`, guildId),
    achievements: countQuery(`SELECT COUNT(*) AS c FROM rpg_user_achievements WHERE guild_id = ?`, guildId),
    quests: countQuery(`SELECT COUNT(*) AS c FROM rpg_daily_quests WHERE guild_id = ?`, guildId),
    drops: countQuery(`SELECT COUNT(*) AS c FROM rpg_drops WHERE guild_id = ?`, guildId),
    duels: countQuery(`SELECT COUNT(*) AS c FROM rpg_duels WHERE guild_id = ?`, guildId),
    mpGames: mpRow?.total ?? 0,
    openMpWagered: mpRow?.wagered ?? 0,
    openMpEscrowedCoins: mpRow?.escrowed ?? 0,
    raidBosses: countQuery(`SELECT COUNT(*) AS c FROM rpg_raid_bosses WHERE guild_id = ?`, guildId),
    raidDamage: countQuery(
      `SELECT COUNT(*) AS c FROM rpg_raid_damage WHERE boss_id IN (SELECT id FROM rpg_raid_bosses WHERE guild_id = ?)`,
      guildId
    ),
    activeBosses: countQuery(`SELECT COUNT(*) AS c FROM rpg_raid_bosses WHERE guild_id = ? AND status = 'active'`, guildId),
    marketListings: countQuery(`SELECT COUNT(*) AS c FROM rpg_market_listings WHERE guild_id = ?`, guildId),
    clans: countQuery(`SELECT COUNT(*) AS c FROM rpg_clans WHERE guild_id = ?`, guildId),
    clanMembers: countQuery(`SELECT COUNT(*) AS c FROM rpg_clan_members WHERE guild_id = ?`, guildId),
    contractProgress: countQuery(`SELECT COUNT(*) AS c FROM rpg_contract_progress WHERE guild_id = ?`, guildId),
    contractTargets: countQuery(`SELECT COUNT(*) AS c FROM rpg_contract_targets WHERE guild_id = ?`, guildId),
    contractAttempts: countQuery(`SELECT COUNT(*) AS c FROM rpg_contract_attempts WHERE guild_id = ?`, guildId),
    events: countQuery(`SELECT COUNT(*) AS c FROM rpg_events WHERE guild_id = ?`, guildId),
    seasons: countQuery(`SELECT COUNT(*) AS c FROM rpg_seasons WHERE guild_id = ?`, guildId),
    shopItems: countQuery(`SELECT COUNT(*) AS c FROM economy_shop WHERE guild_id = ?`, guildId),
    customItems: countQuery(`SELECT COUNT(*) AS c FROM item_definitions WHERE guild_id = ? AND is_default = 0`, guildId),
  };
}

function sumDeletedRows(counts: ServerWipeCounts, includeShop: boolean, includeCustomItems: boolean): number {
  return (
    counts.wallets +
    counts.transactions +
    counts.rolePurchases +
    counts.inventory +
    counts.pets +
    counts.achievements +
    counts.quests +
    counts.drops +
    counts.duels +
    counts.mpGames +
    counts.raidBosses +
    counts.raidDamage +
    counts.marketListings +
    counts.clans +
    counts.clanMembers +
    counts.contractProgress +
    counts.contractTargets +
    counts.contractAttempts +
    counts.events +
    counts.seasons +
    (includeShop ? counts.shopItems : 0) +
    (includeCustomItems ? counts.customItems : 0)
  );
}

/**
 * Pure read-only preview of a full RPG server wipe.
 */
export function previewServerWipe(
  guildId: string,
  input: Partial<ServerWipeOptions> = {},
  nowMs: number = Date.now()
): ServerWipePreview {
  const options = normalizeWipeOptions(input);
  const db = getDb();
  const seasonRow = db
    .prepare(`SELECT economySeasonNumber FROM guild_settings WHERE guildId = ?`)
    .get(guildId) as { economySeasonNumber?: number | null } | undefined;
  const affectedCounts = readWipeCounts(guildId);
  const cleanOpts = {
    includeShop: options.includeShop,
    includeCustomItems: options.includeCustomItems,
  };
  return {
    guildId,
    currentSeasonNumber: seasonRow?.economySeasonNumber ?? 1,
    options: cleanOpts,
    affectedCounts,
    totalRowsToDelete: sumDeletedRows(affectedCounts, cleanOpts.includeShop, cleanOpts.includeCustomItems),
    confirmationPhrase: WIPE_CONFIRMATION_PHRASE,
    previewToken: signWipePreviewToken(guildId, cleanOpts, nowMs),
    previewExpiresAt: nowMs + WIPE_PREVIEW_TTL_MS,
  };
}

async function bestEffortDeleteDiscordMessage(client: Client, channelId: string | null, messageId: string | null): Promise<void> {
  if (!channelId || !messageId) return;
  try {
    const channel: any = await client.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.messages?.fetch) return;
    const msg = await channel.messages.fetch(messageId).catch(() => null);
    if (msg && typeof msg.delete === 'function') {
      await msg.delete().catch(() => {});
    }
  } catch {
    // Best-effort cleanup after DB wipe commit; never fail the wipe itself.
  }
}

/**
 * Atomically wipes all RPG & Economy player/game data for a single Discord guild,
 * resetting economySeasonNumber back to 1 while preserving guild configuration
 * (and optionally preserving shop items & custom item definitions).
 */
export async function wipeGuildRpgServer(
  client: Client,
  guildId: string,
  input: Partial<ServerWipeOptions> = {},
  nowMs: number = Date.now()
): Promise<ServerWipeResult> {
  const options = normalizeWipeOptions(input);
  if (options.confirmText !== WIPE_CONFIRMATION_PHRASE) {
    return {
      ok: false,
      code: 'WIPE_CONFIRM_TEXT_MISMATCH',
      error: `Confirmation text must match "${WIPE_CONFIRMATION_PHRASE}".`,
    };
  }
  const cleanOpts = {
    includeShop: options.includeShop,
    includeCustomItems: options.includeCustomItems,
  };
  const tokenCheck = verifyWipePreviewToken(options.previewToken, guildId, cleanOpts, nowMs);
  if (!tokenCheck.ok) {
    return tokenCheck;
  }

  const db = getDb();
  const messagesToCleanup: Array<{ channelId: string | null; messageId: string | null }> = [];

  const tx = db.transaction((): ServerWipeResult => {
    const counts = readWipeCounts(guildId);

    const activeBossMsgs = db
      .prepare(`SELECT channel_id, message_id FROM rpg_raid_bosses WHERE guild_id = ? AND status = 'active'`)
      .all(guildId) as Array<{ channel_id: string | null; message_id: string | null }>;
    for (const b of activeBossMsgs) {
      messagesToCleanup.push({ channelId: b.channel_id, messageId: b.message_id });
    }

    const openMpMsgs = db
      .prepare(
        `SELECT discord_channel_id, discord_message_id FROM rpg_mp_games
         WHERE guild_id = ? AND status IN ('pending', 'setup', 'active') AND discord_message_id IS NOT NULL`
      )
      .all(guildId) as Array<{ discord_channel_id: string | null; discord_message_id: string | null }>;
    for (const m of openMpMsgs) {
      messagesToCleanup.push({ channelId: m.discord_channel_id, messageId: m.discord_message_id });
    }

    const activeDropMsgs = db
      .prepare(`SELECT channel_id, message_id FROM rpg_drops WHERE guild_id = ? AND claimed_by IS NULL`)
      .all(guildId) as Array<{ channel_id: string | null; message_id: string | null }>;
    for (const d of activeDropMsgs) {
      messagesToCleanup.push({ channelId: d.channel_id, messageId: d.message_id });
    }

    // Wipe child tables before parent tables (strictly scoped to this guildId)
    db.prepare(`DELETE FROM rpg_raid_damage WHERE boss_id IN (SELECT id FROM rpg_raid_bosses WHERE guild_id = ?)`).run(guildId);
    db.prepare(`DELETE FROM rpg_raid_bosses WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM rpg_clan_members WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM rpg_clans WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM rpg_market_listings WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM rpg_contract_attempts WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM rpg_contract_targets WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM rpg_contract_progress WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM rpg_user_mounts WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM rpg_user_pets WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM rpg_user_achievements WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM rpg_daily_quests WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM rpg_drops WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM rpg_duels WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM rpg_mp_games WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM rpg_events WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM rpg_seasons WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM economy_role_purchases WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM user_inventory WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM economy_transactions WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM economy_wallets WHERE guild_id = ?`).run(guildId);

    if (cleanOpts.includeShop) {
      db.prepare(`DELETE FROM economy_shop WHERE guild_id = ?`).run(guildId);
    }
    if (cleanOpts.includeCustomItems) {
      db.prepare(`DELETE FROM item_definitions WHERE guild_id = ? AND is_default = 0`).run(guildId);
    }

    // Reset season counter back to 1 without altering any other guild settings
    db.prepare(
      `UPDATE guild_settings
       SET economySeasonNumber = 1, economySeasonStartedAt = NULL
       WHERE guildId = ?`
    ).run(guildId);

    return {
      ok: true,
      seasonNumber: 1,
      wipedCounts: counts,
      totalDeleted: sumDeletedRows(counts, cleanOpts.includeShop, cleanOpts.includeCustomItems),
    };
  });

  const result = tx.immediate();
  invalidateGuildSettingsCache(guildId);

  // Best-effort cleanup of stale Discord interactive messages outside transaction
  for (const msg of messagesToCleanup) {
    await bestEffortDeleteDiscordMessage(client, msg.channelId, msg.messageId);
  }

  return result;
}
