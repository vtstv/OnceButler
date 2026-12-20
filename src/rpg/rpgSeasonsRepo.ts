// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - RPG Seasons Archive & Reset Service
// Licensed under MIT License

import crypto from 'node:crypto';
import type { Client } from 'discord.js';
import { env } from '../config/env.js';
import { getDb } from '../database/db.js';
import { getTopPower } from './rpgPowerService.js';
import { addToInventory, getInventoryItem, setInventoryUpgradeLevel } from '../database/repositories/inventoryRepo.js';
import { getGuildSettings, invalidateGuildSettingsCache } from '../database/repositories/settingsRepo.js';
import { syncBossDiscordMessage } from './rpgBossService.js';

export interface SeasonWinner {
  rank: number;
  userId: string;
  total: number;
  power?: number;
  metric?: 'power' | 'wealth';
  rpgLevel: number;
}

export interface SeasonResetOptions {
  keepItems: boolean;
  resetWallets: boolean;
  resetTransactions: boolean;
  resetQuests: boolean;
  resetDrops: boolean;
  cancelPendingDuels: boolean;
  closeActiveBoss: boolean;
  settleMarketListings: boolean;
  expectedSeasonNumber?: number;
  previewToken?: string;
  actorId?: string | null;
}

export type SeasonPrizeEntryStatus =
  | 'granted'
  | 'skipped_no_role'
  | 'role_not_found'
  | 'member_not_found'
  | 'failed';

export interface SeasonPrizeResult {
  rank: number;
  userId: string;
  roleId: string | null;
  status: SeasonPrizeEntryStatus;
  error?: string;
  updatedAt: number;
}

export type SeasonPrizeStatus = 'none' | 'pending' | 'partial' | 'completed' | 'failed';

export interface SeasonArchiveRow {
  id: number;
  guildId: string;
  seasonNumber: number;
  startedAt: number | null;
  startedAtKnown: boolean;
  endedAt: number;
  winners: SeasonWinner[];
  resetOptions: Partial<SeasonResetOptions>;
  prizeStatus: SeasonPrizeStatus;
  prizeResults: SeasonPrizeResult[];
  createdBy: string | null;
}

export interface SeasonCategoryCounts {
  wallets: number;
  transactions: number;
  quests: number;
  drops: number;
  inventory: number;
  pendingDuels: number;
  activeBoss: number;
  activeMarketListings: number;
  openMpMatchesTotal: number;
  openMpMatchesFree: number;
  openMpMatchesWagered: number;
  openMpPendingWagered: number;
  openMpSetupWagered: number;
  openMpActiveWagered: number;
  openMpEscrowedCoins: number;
  pendingRolePurchases: number;
  pendingRoleEscrowedCoins: number;
}

export interface SeasonPreview {
  guildId: string;
  seasonNumber: number;
  nextSeasonNumber: number;
  startedAt: number | null;
  alreadyArchived: boolean;
  winners: SeasonWinner[];
  prizeRoleIds: Array<string | null>;
  options: SeasonResetOptions;
  affectedCounts: SeasonCategoryCounts;
  blockedByOpenWagers: boolean;
  blockedByPendingRolePurchases: boolean;
  previewToken: string;
  previewExpiresAt: number;
  willReset: {
    wallets: boolean;
    transactions: boolean;
    quests: boolean;
    drops: boolean;
    inventory: boolean;
    pendingDuels: boolean;
    activeBoss: boolean;
    marketListings: 'none' | 'return_to_sellers' | 'cancel_with_inventory_wipe';
  };
}

export interface StartSeasonResult {
  ok: boolean;
  code?:
    | 'SEASON_MISMATCH'
    | 'SEASON_ALREADY_ARCHIVED'
    | 'SEASON_PREVIEW_REQUIRED'
    | 'SEASON_PREVIEW_INVALID'
    | 'SEASON_PREVIEW_EXPIRED'
    | 'OPEN_MP_WAGERS'
    | 'PENDING_ROLE_PURCHASES';
  error?: string;
  archivedSeasonNumber?: number;
  seasonNumber?: number;
  winners?: SeasonWinner[];
  resetCounts?: SeasonCategoryCounts;
  prizeStatus?: SeasonPrizeStatus;
  prizeResults?: SeasonPrizeResult[];
}

const SEASON_PREVIEW_TTL_MS = 15 * 60 * 1000;
const EPHEMERAL_SEASON_SECRET = crypto.randomBytes(32).toString('hex');

function getSeasonTokenSecret(): string {
  return process.env.API_HMAC_SECRET || env.apiHmacSecret || EPHEMERAL_SEASON_SECRET;
}

function hashSeasonOptions(options: SeasonResetOptions): string {
  const canonical = JSON.stringify({
    keepItems: Boolean(options.keepItems),
    resetWallets: Boolean(options.resetWallets),
    resetTransactions: Boolean(options.resetTransactions),
    resetQuests: Boolean(options.resetQuests),
    resetDrops: Boolean(options.resetDrops),
    cancelPendingDuels: Boolean(options.cancelPendingDuels),
    closeActiveBoss: Boolean(options.closeActiveBoss),
    settleMarketListings: Boolean(options.settleMarketListings),
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

function signSeasonPreviewToken(guildId: string, seasonNumber: number, options: SeasonResetOptions, issuedAt: number): string {
  const payload = {
    g: guildId,
    s: seasonNumber,
    h: hashSeasonOptions(options),
    t: issuedAt,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSeasonTokenSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifySeasonPreviewToken(
  token: string | undefined,
  guildId: string,
  expectedSeasonNumber: number | undefined,
  options: SeasonResetOptions,
  nowMs: number
): { ok: true } | { ok: false; code: 'SEASON_PREVIEW_REQUIRED' | 'SEASON_PREVIEW_INVALID' | 'SEASON_PREVIEW_EXPIRED'; error: string } {
  if (!token) {
    return { ok: false, code: 'SEASON_PREVIEW_REQUIRED', error: 'A fresh season reset preview token is required.' };
  }
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, code: 'SEASON_PREVIEW_INVALID', error: 'Invalid season preview token.' };
  }
  const [body, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSeasonTokenSecret()).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { ok: false, code: 'SEASON_PREVIEW_INVALID', error: 'Season preview token signature mismatch.' };
  }
  let parsed: { g?: string; s?: number; h?: string; t?: number };
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, code: 'SEASON_PREVIEW_INVALID', error: 'Malformed season preview token.' };
  }
  if (parsed.g !== guildId) {
    return { ok: false, code: 'SEASON_PREVIEW_INVALID', error: 'Season preview token belongs to a different server.' };
  }
  if (expectedSeasonNumber === undefined || parsed.s !== expectedSeasonNumber) {
    return { ok: false, code: 'SEASON_PREVIEW_INVALID', error: 'Season preview token does not match the expected season number.' };
  }
  if (parsed.h !== hashSeasonOptions(options)) {
    return { ok: false, code: 'SEASON_PREVIEW_INVALID', error: 'Selected reset categories do not match the previewed token.' };
  }
  if (!Number.isFinite(parsed.t) || nowMs < parsed.t! || nowMs - parsed.t! > SEASON_PREVIEW_TTL_MS) {
    return { ok: false, code: 'SEASON_PREVIEW_EXPIRED', error: 'Season preview has expired. Please preview again.' };
  }
  return { ok: true };
}

function normalizeOptions(input: boolean | Partial<SeasonResetOptions> = true): SeasonResetOptions {
  if (typeof input === 'boolean') {
    return {
      keepItems: input,
      resetWallets: false,
      resetTransactions: false,
      resetQuests: false,
      resetDrops: false,
      cancelPendingDuels: false,
      closeActiveBoss: false,
      settleMarketListings: false,
    };
  }
  // Omitted flags NEVER implicitly trigger destructive resets.
  return {
    keepItems: input.keepItems ?? true,
    resetWallets: input.resetWallets ?? false,
    resetTransactions: input.resetTransactions ?? false,
    resetQuests: input.resetQuests ?? false,
    resetDrops: input.resetDrops ?? false,
    cancelPendingDuels: input.cancelPendingDuels ?? false,
    closeActiveBoss: input.closeActiveBoss ?? false,
    settleMarketListings: input.settleMarketListings ?? false,
    expectedSeasonNumber: input.expectedSeasonNumber,
    previewToken: input.previewToken,
    actorId: input.actorId ?? null,
  };
}

function countTable(guildId: string, sql: string): number {
  const db = getDb();
  const row = db.prepare(sql).get(guildId) as { c: number } | undefined;
  return row?.c ?? 0;
}

function readOpenMpStats(guildId: string): {
  openMpMatchesTotal: number;
  openMpMatchesFree: number;
  openMpMatchesWagered: number;
  openMpPendingWagered: number;
  openMpSetupWagered: number;
  openMpActiveWagered: number;
  openMpEscrowedCoins: number;
} {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         COALESCE(SUM(CASE WHEN bet_coins <= 0 THEN 1 ELSE 0 END), 0) AS free_cnt,
         COALESCE(SUM(CASE WHEN bet_coins > 0 THEN 1 ELSE 0 END), 0) AS wager_cnt,
         COALESCE(SUM(CASE WHEN bet_coins > 0 AND status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_wager,
         COALESCE(SUM(CASE WHEN bet_coins > 0 AND status = 'setup' THEN 1 ELSE 0 END), 0) AS setup_wager,
         COALESCE(SUM(CASE WHEN bet_coins > 0 AND status = 'active' THEN 1 ELSE 0 END), 0) AS active_wager,
         COALESCE(SUM(CASE WHEN bet_coins > 0 THEN (CASE WHEN status = 'pending' THEN bet_coins ELSE bet_coins * 2 END) ELSE 0 END), 0) AS escrowed
       FROM rpg_mp_games
       WHERE guild_id = ? AND status IN ('pending', 'setup', 'active')`
    )
    .get(guildId) as any;
  return {
    openMpMatchesTotal: row?.total ?? 0,
    openMpMatchesFree: row?.free_cnt ?? 0,
    openMpMatchesWagered: row?.wager_cnt ?? 0,
    openMpPendingWagered: row?.pending_wager ?? 0,
    openMpSetupWagered: row?.setup_wager ?? 0,
    openMpActiveWagered: row?.active_wager ?? 0,
    openMpEscrowedCoins: row?.escrowed ?? 0,
  };
}

function readPendingRoleStats(guildId: string): {
  pendingRolePurchases: number;
  pendingRoleEscrowedCoins: number;
} {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT
         COUNT(*) AS cnt,
         COALESCE(SUM(from_cash + from_bank), 0) AS escrowed
       FROM economy_role_purchases
       WHERE guild_id = ? AND status = 'pending_role'`
    )
    .get(guildId) as { cnt?: number; escrowed?: number } | undefined;
  return {
    pendingRolePurchases: row?.cnt ?? 0,
    pendingRoleEscrowedCoins: row?.escrowed ?? 0,
  };
}

function readCategoryCounts(guildId: string): SeasonCategoryCounts {
  return {
    wallets: countTable(guildId, `SELECT COUNT(*) AS c FROM economy_wallets WHERE guild_id = ?`),
    transactions: countTable(guildId, `SELECT COUNT(*) AS c FROM economy_transactions WHERE guild_id = ?`),
    quests: countTable(guildId, `SELECT COUNT(*) AS c FROM rpg_daily_quests WHERE guild_id = ?`),
    drops: countTable(guildId, `SELECT COUNT(*) AS c FROM rpg_drops WHERE guild_id = ?`),
    inventory: countTable(guildId, `SELECT COUNT(*) AS c FROM user_inventory WHERE guild_id = ?`),
    pendingDuels: countTable(guildId, `SELECT COUNT(*) AS c FROM rpg_duels WHERE guild_id = ? AND status = 'pending'`),
    activeBoss: countTable(guildId, `SELECT COUNT(*) AS c FROM rpg_raid_bosses WHERE guild_id = ? AND status = 'active'`),
    activeMarketListings: countTable(
      guildId,
      `SELECT COUNT(*) AS c FROM rpg_market_listings WHERE guild_id = ? AND status = 'active'`
    ),
    ...readOpenMpStats(guildId),
    ...readPendingRoleStats(guildId),
  };
}

function readSeasonRowState(guildId: string): { seasonNumber: number; startedAt: number | null } {
  const db = getDb();
  const row = db
    .prepare(`SELECT economySeasonNumber, economySeasonStartedAt FROM guild_settings WHERE guildId = ?`)
    .get(guildId) as { economySeasonNumber?: number | null; economySeasonStartedAt?: number | null } | undefined;
  return {
    seasonNumber: row?.economySeasonNumber ?? 1,
    startedAt: row?.economySeasonStartedAt ?? null,
  };
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function getSeasonArchive(guildId: string): SeasonArchiveRow[] {
  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM rpg_seasons WHERE guild_id = ? ORDER BY season_number DESC LIMIT 20`)
    .all(guildId) as any[];
  return rows.map((r) => {
    const known = r.started_at_known === 1;
    return {
      id: r.id,
      guildId: r.guild_id,
      seasonNumber: r.season_number,
      // Never invent a start date for legacy rows archived without factual started_at
      startedAt: known ? r.started_at : null,
      startedAtKnown: known,
      endedAt: r.ended_at,
      winners: safeJsonParse<SeasonWinner[]>(r.winners_json, []),
      resetOptions: safeJsonParse<Partial<SeasonResetOptions>>(r.reset_options_json, {}),
      prizeStatus: (r.prize_status as SeasonPrizeStatus) ?? 'none',
      prizeResults: safeJsonParse<SeasonPrizeResult[]>(r.prize_results_json, []),
      createdBy: r.created_by ?? null,
    };
  });
}

/**
 * Pure read-only preview of what startNewSeason would archive, close, and reset.
 */
export function previewNewSeason(
  guildId: string,
  keepItemsOrOptions: boolean | Partial<SeasonResetOptions> = true,
  nowMs: number = Date.now()
): SeasonPreview {
  const options = normalizeOptions(keepItemsOrOptions);
  const settings = getGuildSettings(guildId);
  const state = readSeasonRowState(guildId);
  const db = getDb();
  const alreadyArchived = Boolean(
    db.prepare(`SELECT 1 FROM rpg_seasons WHERE guild_id = ? AND season_number = ? LIMIT 1`).get(guildId, state.seasonNumber)
  );
  const top = getTopPower(guildId, 3);
  const winners: SeasonWinner[] = top.map((e, i) => ({
    rank: i + 1,
    userId: e.userId,
    total: e.balance + e.bank,
    power: e.power,
    metric: 'power',
    rpgLevel: e.rpgLevel,
  }));
  const affectedCounts = readCategoryCounts(guildId);
  const previewToken = signSeasonPreviewToken(guildId, state.seasonNumber, options, nowMs);

  return {
    guildId,
    seasonNumber: state.seasonNumber,
    nextSeasonNumber: state.seasonNumber + 1,
    startedAt: state.startedAt,
    alreadyArchived,
    winners,
    prizeRoleIds: [
      settings.economySeasonRole1Id ?? null,
      settings.economySeasonRole2Id ?? null,
      settings.economySeasonRole3Id ?? null,
    ],
    options,
    affectedCounts,
    blockedByOpenWagers: Boolean(options.resetWallets && affectedCounts.openMpMatchesWagered > 0),
    blockedByPendingRolePurchases: Boolean(options.resetWallets && affectedCounts.pendingRolePurchases > 0),
    previewToken,
    previewExpiresAt: nowMs + SEASON_PREVIEW_TTL_MS,
    willReset: {
      wallets: options.resetWallets,
      transactions: options.resetTransactions,
      quests: options.resetQuests,
      drops: options.resetDrops,
      inventory: !options.keepItems,
      pendingDuels: options.cancelPendingDuels,
      activeBoss: options.closeActiveBoss,
      marketListings: !options.settleMarketListings
        ? 'none'
        : options.keepItems
          ? 'return_to_sellers'
          : 'cancel_with_inventory_wipe',
    },
  };
}

/**
 * Safely and idempotently awards (or retries) Discord prize roles for an archived season.
 * Must always be called AFTER the database archive transaction has committed.
 */
export async function awardSeasonPrizeRoles(
  client: Client,
  guildId: string,
  seasonNumber: number,
  nowMs: number = Date.now()
): Promise<{ ok: boolean; prizeStatus: SeasonPrizeStatus; prizeResults: SeasonPrizeResult[] }> {
  const db = getDb();
  const row = db
    .prepare(`SELECT id, winners_json, prize_results_json FROM rpg_seasons WHERE guild_id = ? AND season_number = ?`)
    .get(guildId, seasonNumber) as
    | { id: number; winners_json: string; prize_results_json: string }
    | undefined;

  if (!row) {
    return { ok: false, prizeStatus: 'failed', prizeResults: [] };
  }

  const winners = safeJsonParse<SeasonWinner[]>(row.winners_json, []);
  const previousResults = safeJsonParse<SeasonPrizeResult[]>(row.prize_results_json, []);
  const previousByRank = new Map(previousResults.map((r) => [r.rank, r]));
  const settings = getGuildSettings(guildId);
  const prizeRoles = [
    settings.economySeasonRole1Id ?? null,
    settings.economySeasonRole2Id ?? null,
    settings.economySeasonRole3Id ?? null,
  ];

  const results: SeasonPrizeResult[] = [];
  const guild = client.guilds.cache.get(guildId);
  let hasConfiguredRole = false;

  for (let i = 0; i < winners.length; i++) {
    const w = winners[i];
    const rank = w.rank || i + 1;
    const prev = previousByRank.get(rank);
    if (prev && prev.status === 'granted') {
      hasConfiguredRole = true;
      results.push(prev);
      continue;
    }

    const roleId = prizeRoles[rank - 1] ?? null;
    if (!roleId) {
      results.push({ rank, userId: w.userId, roleId: null, status: 'skipped_no_role', updatedAt: nowMs });
      continue;
    }

    hasConfiguredRole = true;
    if (!guild) {
      results.push({ rank, userId: w.userId, roleId, status: 'failed', error: 'Guild not available', updatedAt: nowMs });
      continue;
    }

    const role = guild.roles.cache.get(roleId);
    if (!role) {
      results.push({ rank, userId: w.userId, roleId, status: 'role_not_found', error: 'Prize role not found', updatedAt: nowMs });
      continue;
    }

    let member: any = guild.members.cache.get(w.userId) ?? null;
    if (!member && typeof guild.members.fetch === 'function') {
      member = await guild.members.fetch(w.userId).catch(() => null);
    }
    if (!member) {
      results.push({ rank, userId: w.userId, roleId, status: 'member_not_found', error: 'Member not found', updatedAt: nowMs });
      continue;
    }

    try {
      await member.roles.add(role, `OnceButler RPG Season #${seasonNumber} Rank #${rank}`);
      results.push({ rank, userId: w.userId, roleId, status: 'granted', updatedAt: nowMs });
    } catch (err: any) {
      results.push({
        rank,
        userId: w.userId,
        roleId,
        status: 'failed',
        error: err?.message ?? 'Failed to add role',
        updatedAt: nowMs,
      });
    }
  }

  let prizeStatus: SeasonPrizeStatus = 'none';
  if (hasConfiguredRole) {
    const targetEntries = results.filter((r) => r.status !== 'skipped_no_role');
    const grantedCount = targetEntries.filter((r) => r.status === 'granted').length;
    if (grantedCount === targetEntries.length) {
      prizeStatus = 'completed';
    } else if (grantedCount > 0) {
      prizeStatus = 'partial';
    } else {
      prizeStatus = 'failed';
    }
  }

  db.prepare(`UPDATE rpg_seasons SET prize_status = ?, prize_results_json = ? WHERE id = ?`).run(
    prizeStatus,
    JSON.stringify(results),
    row.id
  );

  return { ok: prizeStatus === 'completed' || prizeStatus === 'none', prizeStatus, prizeResults: results };
}

/**
 * Atomically archives the current season, closes in-flight events, applies permitted resets,
 * and increments the season number in a single SQLite transaction.
 * Prize roles are awarded ONLY after the transaction commits.
 */
export async function startNewSeason(
  client: Client,
  guildId: string,
  keepItemsOrOptions: boolean | Partial<SeasonResetOptions> = true,
  nowMs: number = Date.now()
): Promise<StartSeasonResult> {
  const options = normalizeOptions(keepItemsOrOptions);
  const tokenCheck = verifySeasonPreviewToken(
    options.previewToken,
    guildId,
    options.expectedSeasonNumber,
    options,
    nowMs
  );
  if (!tokenCheck.ok) {
    return tokenCheck;
  }

  const db = getDb();
  const settings = getGuildSettings(guildId);
  const hasAnyPrizeRole = Boolean(
    settings.economySeasonRole1Id || settings.economySeasonRole2Id || settings.economySeasonRole3Id
  );

  let closedBossIds: number[] = [];

  const tx = db.transaction((): StartSeasonResult => {
    const state = readSeasonRowState(guildId);
    const seasonNum = state.seasonNumber;

    if (options.expectedSeasonNumber !== undefined && options.expectedSeasonNumber !== seasonNum) {
      return {
        ok: false,
        code: 'SEASON_MISMATCH',
        error: `Current season is #${seasonNum}, expected #${options.expectedSeasonNumber}.`,
      };
    }

    const already = db
      .prepare(`SELECT 1 FROM rpg_seasons WHERE guild_id = ? AND season_number = ? LIMIT 1`)
      .get(guildId, seasonNum);
    if (already) {
      return {
        ok: false,
        code: 'SEASON_ALREADY_ARCHIVED',
        error: `Season #${seasonNum} has already been archived.`,
      };
    }

    const counts = readCategoryCounts(guildId);
    // Re-check inside transaction so concurrent wagered MP matches can never lose escrowed funds.
    if (options.resetWallets && counts.openMpMatchesWagered > 0) {
      return {
        ok: false,
        code: 'OPEN_MP_WAGERS',
        error: `Cannot reset wallets while ${counts.openMpMatchesWagered} unfinished multiplayer match(es) hold ${counts.openMpEscrowedCoins} escrowed coins.`,
        resetCounts: counts,
      };
    }
    // Re-check inside transaction so pending Discord role purchases cannot refund into a new season.
    if (options.resetWallets && counts.pendingRolePurchases > 0) {
      return {
        ok: false,
        code: 'PENDING_ROLE_PURCHASES',
        error: `Cannot reset wallets while ${counts.pendingRolePurchases} unfinished role purchase(s) hold ${counts.pendingRoleEscrowedCoins} escrowed coins.`,
        resetCounts: counts,
      };
    }
    const top = getTopPower(guildId, 3);
    const winners: SeasonWinner[] = top.map((e, i) => ({
      rank: i + 1,
      userId: e.userId,
      total: e.balance + e.bank,
      power: e.power,
      metric: 'power',
      rpgLevel: e.rpgLevel,
    }));

    const startedAtKnown = state.startedAt !== null && state.startedAt > 0;
    const initialPrizeStatus: SeasonPrizeStatus = hasAnyPrizeRole && winners.length > 0 ? 'pending' : 'none';

    db.prepare(
      `INSERT INTO rpg_seasons
       (guild_id, season_number, started_at, started_at_known, ended_at, winners_json, reset_options_json, prize_status, prize_results_json, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', ?)`
    ).run(
      guildId,
      seasonNum,
      startedAtKnown ? state.startedAt : 0,
      startedAtKnown ? 1 : 0,
      nowMs,
      JSON.stringify(winners),
      JSON.stringify(options),
      initialPrizeStatus,
      options.actorId ?? null
    );

    // 1. Resolve in-flight events so old season rewards cannot leak into the new season
    if (options.cancelPendingDuels) {
      db.prepare(`UPDATE rpg_duels SET status = 'cancelled', resolved_at = ? WHERE guild_id = ? AND status = 'pending'`).run(
        nowMs,
        guildId
      );
    }

    if (options.closeActiveBoss) {
      const activeBosses = db
        .prepare(`SELECT id FROM rpg_raid_bosses WHERE guild_id = ? AND status = 'active'`)
        .all(guildId) as Array<{ id: number }>;
      closedBossIds = activeBosses.map((b) => b.id);
      if (closedBossIds.length > 0) {
        db.prepare(`UPDATE rpg_raid_bosses SET status = 'expired', ended_at = ? WHERE guild_id = ? AND status = 'active'`).run(
          nowMs,
          guildId
        );
      }
    }

    if (options.settleMarketListings) {
      const listings = db
        .prepare(`SELECT id, seller_id, item_id, upgrade_level FROM rpg_market_listings WHERE guild_id = ? AND status = 'active'`)
        .all(guildId) as Array<{ id: number; seller_id: string; item_id: number; upgrade_level: number }>;
      for (const l of listings) {
        db.prepare(`UPDATE rpg_market_listings SET status = 'cancelled' WHERE id = ? AND status = 'active'`).run(l.id);
        if (options.keepItems) {
          addToInventory(guildId, l.seller_id, l.item_id, 1);
          if ((l.upgrade_level ?? 0) > 0) {
            const sellerInv = getInventoryItem(guildId, l.seller_id, l.item_id);
            if (sellerInv && l.upgrade_level > (sellerInv.upgradeLevel ?? 0)) {
              setInventoryUpgradeLevel(guildId, l.seller_id, l.item_id, l.upgrade_level);
            }
          }
        }
      }
    }

    // 2. Apply explicitly permitted resets
    if (options.resetWallets) {
      db.prepare(`DELETE FROM economy_wallets WHERE guild_id = ?`).run(guildId);
    }
    if (options.resetTransactions) {
      db.prepare(`DELETE FROM economy_transactions WHERE guild_id = ?`).run(guildId);
    }
    if (options.resetQuests) {
      db.prepare(`DELETE FROM rpg_daily_quests WHERE guild_id = ?`).run(guildId);
    }
    if (options.resetDrops) {
      db.prepare(`DELETE FROM rpg_drops WHERE guild_id = ?`).run(guildId);
    }
    if (!options.keepItems) {
      db.prepare(`DELETE FROM user_inventory WHERE guild_id = ?`).run(guildId);
    }

    // 3. Atomically advance season number & record factual start timestamp for the new season
    const nextSeasonNum = seasonNum + 1;
    db.prepare(
      `INSERT INTO guild_settings (guildId, language, managerRoles, rolePreset, economySeasonNumber, economySeasonStartedAt)
       VALUES (?, 'en', '[]', 'en', ?, ?)
       ON CONFLICT(guildId) DO UPDATE SET
         economySeasonNumber = excluded.economySeasonNumber,
         economySeasonStartedAt = excluded.economySeasonStartedAt`
    ).run(guildId, nextSeasonNum, nowMs);

    return {
      ok: true,
      archivedSeasonNumber: seasonNum,
      seasonNumber: nextSeasonNum,
      winners,
      resetCounts: counts,
      prizeStatus: initialPrizeStatus,
      prizeResults: [],
    };
  });

  const txResult = tx.immediate();
  if (!txResult.ok) {
    return txResult;
  }

  invalidateGuildSettingsCache(guildId);

  // Best-effort sync any closed boss Discord messages outside transaction
  for (const bossId of closedBossIds) {
    await syncBossDiscordMessage(client, bossId).catch(() => {});
  }

  // Award prize roles AFTER DB commit (safe & retryable)
  const prizeOutcome = await awardSeasonPrizeRoles(client, guildId, txResult.archivedSeasonNumber!, nowMs);
  return {
    ...txResult,
    prizeStatus: prizeOutcome.prizeStatus,
    prizeResults: prizeOutcome.prizeResults,
  };
}
