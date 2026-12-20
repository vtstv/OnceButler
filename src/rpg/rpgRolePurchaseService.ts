// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler - Idempotent Discord Role Shop Purchase Service
// Licensed under MIT License

import type { Client } from 'discord.js';
import { getDb } from '../database/db.js';
import {
  getShopItem,
  getWallet,
  logTransaction,
  refundBalanceToSources,
  removeBalancePreferCashThenBank,
  restoreShopItemStock,
} from '../database/repositories/economyRepo.js';

export type RolePurchaseStatus = 'pending_role' | 'granted' | 'refunded';

export interface RolePurchaseRow {
  id: number;
  guildId: string;
  userId: string;
  shopItemId: number;
  roleId: string | null;
  itemName: string;
  price: number;
  fromCash: number;
  fromBank: number;
  stockDecremented: boolean;
  status: RolePurchaseStatus;
  idempotencyKey: string | null;
  lastError: string | null;
  attempts: number;
  createdAt: number;
  updatedAt: number;
}

export type RolePurchaseErrorCode =
  | 'NOT_FOUND'
  | 'UNAVAILABLE'
  | 'OUT_OF_STOCK'
  | 'INSUFFICIENT_FUNDS'
  | 'ALREADY_OWNED'
  | 'DISCORD_UNAVAILABLE'
  | 'ROLE_NOT_FOUND'
  | 'MEMBER_NOT_FOUND';

export interface ReserveRolePurchaseResult {
  ok: boolean;
  kind?: 'created' | 'existing';
  code?: RolePurchaseErrorCode;
  error?: string;
  purchase?: RolePurchaseRow;
}

export interface FulfillRolePurchaseResult {
  status: RolePurchaseStatus;
  roleAssigned: boolean;
  refunded: boolean;
  stockRestored: boolean;
  purchase: RolePurchaseRow;
  error?: string;
}

const PERMANENT_DISCORD_ERROR_CODES = new Set<number>([
  10007, // Unknown Member
  10011, // Unknown Role
  50001, // Missing Access
  50013, // Missing Permissions
  50035, // Invalid Form Body
]);

function mapRow(r: any): RolePurchaseRow {
  return {
    id: r.id,
    guildId: r.guild_id,
    userId: r.user_id,
    shopItemId: r.shop_item_id,
    roleId: r.role_id ?? null,
    itemName: r.item_name,
    price: r.price,
    fromCash: r.from_cash ?? 0,
    fromBank: r.from_bank ?? 0,
    stockDecremented: r.stock_decremented === 1,
    status: r.status as RolePurchaseStatus,
    idempotencyKey: r.idempotency_key ?? null,
    lastError: r.last_error ?? null,
    attempts: r.attempts ?? 0,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function getRolePurchaseById(id: number): RolePurchaseRow | null {
  const row = getDb().prepare(`SELECT * FROM economy_role_purchases WHERE id = ?`).get(id);
  return row ? mapRow(row) : null;
}

export function getPendingRolePurchasesForUser(guildId: string, userId: string): RolePurchaseRow[] {
  const rows = getDb()
    .prepare(
      `SELECT * FROM economy_role_purchases
       WHERE guild_id = ? AND user_id = ? AND status = 'pending_role'
       ORDER BY id DESC LIMIT 20`
    )
    .all(guildId, userId) as any[];
  return rows.map(mapRow);
}

export function getRolePurchasesForUser(guildId: string, userId: string, limit = 20): RolePurchaseRow[] {
  const safeLimit = Math.min(50, Math.max(1, Math.floor(limit)));
  const rows = getDb()
    .prepare(
      `SELECT * FROM economy_role_purchases
       WHERE guild_id = ? AND user_id = ?
       ORDER BY CASE WHEN status = 'pending_role' THEN 0 ELSE 1 END, id DESC
       LIMIT ?`
    )
    .all(guildId, userId, safeLimit) as any[];
  return rows.map(mapRow);
}

function findExistingPurchaseForKeyOrPending(
  guildId: string,
  userId: string,
  itemId: number,
  roleId: string | null,
  safeKey: string | null
): RolePurchaseRow | null {
  const db = getDb();
  if (safeKey) {
    const byKey = db
      .prepare(
        `SELECT * FROM economy_role_purchases
         WHERE guild_id = ? AND user_id = ? AND idempotency_key = ? LIMIT 1`
      )
      .get(guildId, userId, safeKey);
    if (byKey) return mapRow(byKey);
  }
  const byItem = db
    .prepare(
      `SELECT * FROM economy_role_purchases
       WHERE guild_id = ? AND user_id = ? AND shop_item_id = ? AND status = 'pending_role'
       ORDER BY id DESC LIMIT 1`
    )
    .get(guildId, userId, itemId);
  if (byItem) return mapRow(byItem);
  if (roleId) {
    const byRole = db
      .prepare(
        `SELECT * FROM economy_role_purchases
         WHERE guild_id = ? AND user_id = ? AND role_id = ? AND status = 'pending_role'
         ORDER BY id DESC LIMIT 1`
      )
      .get(guildId, userId, roleId);
    if (byRole) return mapRow(byRole);
  }
  return null;
}

const inFlightPurchaseLocks = new Map<string, Promise<unknown>>();
const inFlightFulfillLocks = new Map<number, Promise<FulfillRolePurchaseResult>>();

async function withRolePurchaseLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = inFlightPurchaseLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chain = prev.then(() => gate, () => gate);
  inFlightPurchaseLocks.set(key, chain);
  await prev.catch(() => {});
  try {
    return await fn();
  } finally {
    release();
    if (inFlightPurchaseLocks.get(key) === chain) {
      inFlightPurchaseLocks.delete(key);
    }
  }
}

function normalizeIdempotencyKey(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 128) return null;
  return trimmed;
}

/**
 * Reserves coins and stock atomically in SQLite WITHOUT calling Discord.
 * Idempotent by (guildId, userId, idempotencyKey) and prevents duplicate charges
 * while a purchase for the same item is already in 'pending_role'.
 */
export function reserveRolePurchase(
  guildId: string,
  userId: string,
  itemId: number,
  idempotencyKey?: string | null,
  nowMs: number = Date.now()
): ReserveRolePurchaseResult {
  const db = getDb();
  const safeKey = normalizeIdempotencyKey(idempotencyKey);

  const tx = db.transaction((): ReserveRolePurchaseResult => {
    if (safeKey) {
      const existingByKey = db
        .prepare(
          `SELECT * FROM economy_role_purchases
           WHERE guild_id = ? AND user_id = ? AND idempotency_key = ? LIMIT 1`
        )
        .get(guildId, userId, safeKey);
      if (existingByKey) {
        return { ok: true, kind: 'existing', purchase: mapRow(existingByKey) };
      }
    }

    const existingPending = db
      .prepare(
        `SELECT * FROM economy_role_purchases
         WHERE guild_id = ? AND user_id = ? AND shop_item_id = ? AND status = 'pending_role'
         ORDER BY id DESC LIMIT 1`
      )
      .get(guildId, userId, itemId);
    if (existingPending) {
      return { ok: true, kind: 'existing', purchase: mapRow(existingPending) };
    }

    const item = getShopItem(itemId);
    if (!item || item.guildId !== guildId) {
      return { ok: false, code: 'NOT_FOUND', error: 'Item not found' };
    }
    if (item.roleId) {
      const existingPendingRole = db
        .prepare(
          `SELECT * FROM economy_role_purchases
           WHERE guild_id = ? AND user_id = ? AND role_id = ? AND status = 'pending_role'
           ORDER BY id DESC LIMIT 1`
        )
        .get(guildId, userId, item.roleId);
      if (existingPendingRole) {
        return { ok: true, kind: 'existing', purchase: mapRow(existingPendingRole) };
      }
    }
    if (!item.enabled) {
      return { ok: false, code: 'UNAVAILABLE', error: 'Item is not available' };
    }
    if (item.stock === 0) {
      return { ok: false, code: 'OUT_OF_STOCK', error: 'Item is out of stock' };
    }

    const spend = removeBalancePreferCashThenBank(guildId, userId, item.price);
    if (!spend.ok) {
      return { ok: false, code: 'INSUFFICIENT_FUNDS', error: 'Insufficient balance' };
    }

    let stockDecremented = 0;
    if (item.stock > 0) {
      const stockUpdate = db
        .prepare(`UPDATE economy_shop SET stock = stock - 1 WHERE id = ? AND stock > 0`)
        .run(itemId);
      if (stockUpdate.changes === 0) {
        throw new Error('OUT_OF_STOCK');
      }
      stockDecremented = 1;
    }

    const initialStatus: RolePurchaseStatus = item.roleId ? 'pending_role' : 'granted';
    const info = db
      .prepare(
        `INSERT INTO economy_role_purchases (
           guild_id, user_id, shop_item_id, role_id, item_name, price,
           from_cash, from_bank, stock_decremented, status, idempotency_key,
           last_error, attempts, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, ?)`
      )
      .run(
        guildId,
        userId,
        item.id,
        item.roleId,
        item.name,
        item.price,
        spend.fromCash,
        spend.fromBank,
        stockDecremented,
        initialStatus,
        safeKey,
        nowMs,
        nowMs
      );

    logTransaction(guildId, userId, 'purchase', -item.price, `Purchased ${item.name}`);
    const created = getRolePurchaseById(Number(info.lastInsertRowid))!;
    return { ok: true, kind: 'created', purchase: created };
  });

  try {
    return tx.immediate();
  } catch (err: any) {
    if (err?.message === 'OUT_OF_STOCK') {
      return { ok: false, code: 'OUT_OF_STOCK', error: 'Item is out of stock' };
    }
    if (err?.code === 'SQLITE_CONSTRAINT_UNIQUE' || String(err?.message ?? '').includes('UNIQUE constraint failed')) {
      const fallbackItem = getShopItem(itemId);
      const existing = findExistingPurchaseForKeyOrPending(guildId, userId, itemId, fallbackItem?.roleId ?? null, safeKey);
      if (existing) {
        return { ok: true, kind: 'existing', purchase: existing };
      }
    }
    throw err;
  }
}

export function isPermanentDiscordRoleError(err: any): boolean {
  const code = Number(err?.code ?? err?.rawError?.code);
  if (PERMANENT_DISCORD_ERROR_CODES.has(code)) return true;
  const status = Number(err?.status ?? err?.httpStatus);
  if (status === 403 || status === 404) return true;
  return false;
}

function isDefinitelyMissingMemberOrRoleError(err: any): boolean {
  const code = Number(err?.code ?? err?.rawError?.code);
  return code === 10007 || code === 10011;
}

function markGrantedOnce(purchaseId: number, nowMs: number): RolePurchaseRow | null {
  const db = getDb();
  db.prepare(
    `UPDATE economy_role_purchases
     SET status = 'granted', last_error = NULL, updated_at = ?
     WHERE id = ? AND status = 'pending_role'`
  ).run(nowMs, purchaseId);
  return getRolePurchaseById(purchaseId);
}

function recordPendingError(purchaseId: number, errorMsg: string, nowMs: number): RolePurchaseRow | null {
  const db = getDb();
  db.prepare(
    `UPDATE economy_role_purchases
     SET last_error = ?, updated_at = ?
     WHERE id = ? AND status = 'pending_role'`
  ).run(errorMsg.slice(0, 300), nowMs, purchaseId);
  return getRolePurchaseById(purchaseId);
}

/**
 * Atomically refunds exact original sources (cash/bank) and restores stock ONCE.
 */
export function refundRolePurchaseOnce(
  purchaseId: number,
  reason: string,
  nowMs: number = Date.now()
): { refunded: boolean; stockRestored: boolean; purchase: RolePurchaseRow | null } {
  const db = getDb();
  const tx = db.transaction(() => {
    const res = db
      .prepare(
        `UPDATE economy_role_purchases
         SET status = 'refunded', last_error = ?, updated_at = ?
         WHERE id = ? AND status = 'pending_role'`
      )
      .run(reason.slice(0, 300), nowMs, purchaseId);

    const updated = getRolePurchaseById(purchaseId);
    if (res.changes !== 1 || !updated) {
      return { refunded: false, stockRestored: false, purchase: updated };
    }

    refundBalanceToSources(updated.guildId, updated.userId, updated.fromCash, updated.fromBank);
    const stockRestored = updated.stockDecremented ? restoreShopItemStock(updated.shopItemId) : false;
    logTransaction(
      updated.guildId,
      updated.userId,
      'purchase',
      updated.price,
      `Refund: ${updated.itemName} (${reason.slice(0, 120)})`
    );
    return { refunded: true, stockRestored, purchase: updated };
  });
  return tx.immediate();
}

async function fetchMemberFresh(guild: any, userId: string): Promise<{ member: any | null; error: any | null }> {
  if (!guild?.members) return { member: null, error: new Error('Guild members unavailable') };
  if (typeof guild.members.fetch === 'function') {
    try {
      const m = await guild.members.fetch({ user: userId, force: true });
      return { member: m ?? null, error: null };
    } catch (err: any) {
      // Fallback for simple mocks that only accept fetch(userId)
      if (err instanceof TypeError || /not a string|snowflake/i.test(String(err?.message ?? ''))) {
        try {
          const m = await guild.members.fetch(userId);
          return { member: m ?? null, error: null };
        } catch (err2) {
          return { member: null, error: err2 };
        }
      }
      return { member: null, error: err };
    }
  }
  const cached = guild.members.cache?.get?.(userId) ?? null;
  return { member: cached, error: null };
}

function memberHasRole(member: any, roleId: string): boolean {
  if (!member?.roles) return false;
  if (typeof member.roles.cache?.has === 'function') {
    return Boolean(member.roles.cache.has(roleId));
  }
  if (Array.isArray(member.roles)) {
    return member.roles.includes(roleId);
  }
  return false;
}

async function precheckRoleForNewPurchase(
  client: Client,
  guildId: string,
  userId: string,
  roleId: string
): Promise<{ ok: true } | { ok: false; code: 'ALREADY_OWNED' | 'DISCORD_UNAVAILABLE' | 'ROLE_NOT_FOUND' | 'MEMBER_NOT_FOUND'; error: string }> {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) {
    return { ok: false, code: 'DISCORD_UNAVAILABLE', error: 'Discord server temporarily unavailable; no coins were charged' };
  }

  let role = guild.roles?.cache?.get?.(roleId) ?? null;
  if (!role && typeof guild.roles?.fetch === 'function') {
    try {
      role = await guild.roles.fetch(roleId);
    } catch (err: any) {
      if (isPermanentDiscordRoleError(err)) {
        return { ok: false, code: 'ROLE_NOT_FOUND', error: err?.message ?? 'Role not found on server' };
      }
      return { ok: false, code: 'DISCORD_UNAVAILABLE', error: err?.message ?? 'Could not verify Discord role; no coins were charged' };
    }
    if (!role) {
      return { ok: false, code: 'ROLE_NOT_FOUND', error: 'Role no longer exists on server' };
    }
  }

  // Always fetch fresh member state before charging for a NEW purchase
  const fetched = await fetchMemberFresh(guild, userId);
  if (fetched.error) {
    if (isDefinitelyMissingMemberOrRoleError(fetched.error)) {
      return { ok: false, code: 'MEMBER_NOT_FOUND', error: fetched.error?.message ?? 'Member not found on server' };
    }
    return { ok: false, code: 'DISCORD_UNAVAILABLE', error: fetched.error?.message ?? 'Could not verify Discord roles; no coins were charged' };
  }
  if (!fetched.member) {
    return { ok: false, code: 'MEMBER_NOT_FOUND', error: 'Member not found on server' };
  }
  if (memberHasRole(fetched.member, roleId)) {
    return { ok: false, code: 'ALREADY_OWNED', error: 'You already have this Discord role; no coins were charged' };
  }
  return { ok: true };
}

/**
 * Attempts to grant/verify a reserved Discord role purchase OUTSIDE any SQLite transaction.
 * - Serialized per purchaseId so concurrent retries cannot race against Discord.
 * - Transient/uncertain errors check if role was actually granted before keeping 'pending_role'.
 * - Permanent Discord errors refund coins to original sources (cash/bank) & restore stock exactly once.
 */
export async function fulfillRolePurchase(
  client: Client,
  purchaseId: number,
  nowMs: number = Date.now()
): Promise<FulfillRolePurchaseResult> {
  const existingInFlight = inFlightFulfillLocks.get(purchaseId);
  if (existingInFlight) {
    return existingInFlight;
  }
  const promise = fulfillRolePurchaseInternal(client, purchaseId, nowMs).finally(() => {
    if (inFlightFulfillLocks.get(purchaseId) === promise) {
      inFlightFulfillLocks.delete(purchaseId);
    }
  });
  inFlightFulfillLocks.set(purchaseId, promise);
  return promise;
}

async function fulfillRolePurchaseInternal(
  client: Client,
  purchaseId: number,
  nowMs: number = Date.now()
): Promise<FulfillRolePurchaseResult> {
  const current = getRolePurchaseById(purchaseId);
  if (!current) {
    throw new Error(`Role purchase #${purchaseId} not found`);
  }
  if (current.status === 'granted') {
    return { status: 'granted', roleAssigned: true, refunded: false, stockRestored: false, purchase: current };
  }
  if (current.status === 'refunded') {
    return {
      status: 'refunded',
      roleAssigned: false,
      refunded: true,
      stockRestored: false,
      purchase: current,
      error: current.lastError ?? 'Role assignment failed',
    };
  }
  if (!current.roleId) {
    const granted = markGrantedOnce(purchaseId, nowMs) ?? current;
    return { status: 'granted', roleAssigned: true, refunded: false, stockRestored: false, purchase: granted };
  }

  // Record attempt outside any long-lived lock
  getDb()
    .prepare(
      `UPDATE economy_role_purchases SET attempts = attempts + 1, updated_at = ?
       WHERE id = ? AND status = 'pending_role'`
    )
    .run(nowMs, purchaseId);

  const guild = client.guilds.cache.get(current.guildId);
  if (!guild) {
    const msg = 'Discord guild temporarily unavailable';
    const updated = recordPendingError(purchaseId, msg, nowMs) ?? current;
    return { status: 'pending_role', roleAssigned: false, refunded: false, stockRestored: false, purchase: updated, error: msg };
  }

  // Confirm role exists if roles cache/fetch is available
  let role = guild.roles?.cache?.get?.(current.roleId) ?? null;
  if (!role && typeof guild.roles?.fetch === 'function') {
    try {
      role = await guild.roles.fetch(current.roleId);
    } catch (err: any) {
      if (!isPermanentDiscordRoleError(err)) {
        const msg = err?.message ?? 'Failed to verify Discord role';
        const updated = recordPendingError(purchaseId, msg, nowMs) ?? current;
        return { status: 'pending_role', roleAssigned: false, refunded: false, stockRestored: false, purchase: updated, error: msg };
      }
      const ref = refundRolePurchaseOnce(purchaseId, err?.message ?? 'Role not found', nowMs);
      return {
        status: ref.purchase?.status ?? 'refunded',
        roleAssigned: false,
        refunded: ref.refunded || ref.purchase?.status === 'refunded',
        stockRestored: ref.stockRestored,
        purchase: ref.purchase ?? current,
        error: err?.message ?? 'Role not found',
      };
    }
    if (!role) {
      const ref = refundRolePurchaseOnce(purchaseId, 'Role no longer exists on server', nowMs);
      return {
        status: ref.purchase?.status ?? 'refunded',
        roleAssigned: false,
        refunded: ref.refunded || ref.purchase?.status === 'refunded',
        stockRestored: ref.stockRestored,
        purchase: ref.purchase ?? current,
        error: 'Role no longer exists on server',
      };
    }
  }

  // Fetch member
  let member: any = guild.members?.cache?.get?.(current.userId) ?? null;
  if (!member) {
    const fetched = await fetchMemberFresh(guild, current.userId);
    if (fetched.error) {
      if (isDefinitelyMissingMemberOrRoleError(fetched.error) || isPermanentDiscordRoleError(fetched.error)) {
        const reason = fetched.error?.message ?? 'Member unavailable';
        const ref = refundRolePurchaseOnce(purchaseId, reason, nowMs);
        return {
          status: ref.purchase?.status ?? 'refunded',
          roleAssigned: false,
          refunded: ref.refunded || ref.purchase?.status === 'refunded',
          stockRestored: ref.stockRestored,
          purchase: ref.purchase ?? current,
          error: reason,
        };
      }
      const msg = fetched.error?.message ?? 'Failed to fetch Discord member';
      const updated = recordPendingError(purchaseId, msg, nowMs) ?? current;
      return { status: 'pending_role', roleAssigned: false, refunded: false, stockRestored: false, purchase: updated, error: msg };
    }
    member = fetched.member;
  }

  if (!member) {
    const ref = refundRolePurchaseOnce(purchaseId, 'Member not found in server', nowMs);
    return {
      status: ref.purchase?.status ?? 'refunded',
      roleAssigned: false,
      refunded: ref.refunded || ref.purchase?.status === 'refunded',
      stockRestored: ref.stockRestored,
      purchase: ref.purchase ?? current,
      error: 'Member not found in server',
    };
  }

  // Already has the role (e.g., retry after timeout where Discord actually succeeded)
  if (memberHasRole(member, current.roleId)) {
    const granted = markGrantedOnce(purchaseId, nowMs) ?? current;
    return { status: 'granted', roleAssigned: true, refunded: false, stockRestored: false, purchase: granted };
  }

  // Attempt to add role
  try {
    await member.roles.add(current.roleId, `Shop purchase #${purchaseId}: ${current.itemName}`);
    const granted = markGrantedOnce(purchaseId, nowMs) ?? current;
    return { status: 'granted', roleAssigned: true, refunded: false, stockRestored: false, purchase: granted };
  } catch (err: any) {
    const errMsg = err?.message ?? 'Discord role assignment failed';

    // Always verify live member roles before refunding or leaving pending on uncertain outcome
    const verify = await fetchMemberFresh(guild, current.userId);
    if (!verify.error && verify.member && memberHasRole(verify.member, current.roleId)) {
      const granted = markGrantedOnce(purchaseId, nowMs) ?? current;
      return { status: 'granted', roleAssigned: true, refunded: false, stockRestored: false, purchase: granted };
    }

    if (isPermanentDiscordRoleError(err)) {
      const ref = refundRolePurchaseOnce(purchaseId, errMsg, nowMs);
      return {
        status: ref.purchase?.status ?? 'refunded',
        roleAssigned: false,
        refunded: ref.refunded || ref.purchase?.status === 'refunded',
        stockRestored: ref.stockRestored,
        purchase: ref.purchase ?? current,
        error: errMsg,
      };
    }

    // Transient / timeout with role not yet confirmed → keep pending for safe retry without new debit
    const updated = recordPendingError(purchaseId, errMsg, nowMs) ?? current;
    return {
      status: 'pending_role',
      roleAssigned: false,
      refunded: false,
      stockRestored: false,
      purchase: updated,
      error: errMsg,
    };
  }
}

export async function purchaseShopRoleSafe(
  client: Client,
  guildId: string,
  userId: string,
  itemId: number,
  idempotencyKey?: string | null,
  nowMs: number = Date.now()
): Promise<
  | { ok: false; code: RolePurchaseErrorCode; error: string }
  | ({ ok: true; kind: 'created' | 'existing' } & FulfillRolePurchaseResult)
> {
  const safeKey = normalizeIdempotencyKey(idempotencyKey);
  const item = getShopItem(itemId);
  const lockKey = `${guildId}:${userId}:${item?.roleId ? `role:${item.roleId}` : `item:${itemId}`}`;

  return withRolePurchaseLock(lockKey, async () => {
    // 1. Check if this is a retry/duplicate of an existing paid purchase (idempotency key or pending row).
    // Existing paid purchases bypass the "already owned" rejection so a timeout where Discord
    // actually assigned the role resolves cleanly to 'granted' without a second charge.
    const existing = findExistingPurchaseForKeyOrPending(guildId, userId, itemId, item?.roleId ?? null, safeKey);
    if (existing) {
      const fulfilled = await fulfillRolePurchase(client, existing.id, nowMs);
      return { ok: true, kind: 'existing', ...fulfilled };
    }

    // 2. Validate catalog item & balance before calling Discord for a NEW purchase
    const freshItem = getShopItem(itemId);
    if (!freshItem || freshItem.guildId !== guildId) {
      return { ok: false, code: 'NOT_FOUND', error: 'Item not found' };
    }
    if (!freshItem.enabled) {
      return { ok: false, code: 'UNAVAILABLE', error: 'Item is not available' };
    }
    if (freshItem.stock === 0) {
      return { ok: false, code: 'OUT_OF_STOCK', error: 'Item is out of stock' };
    }
    const wallet = getWallet(guildId, userId);
    if (wallet.balance + wallet.bank < freshItem.price) {
      return { ok: false, code: 'INSUFFICIENT_FUNDS', error: 'Insufficient balance' };
    }

    // 3. Verify live Discord role ownership OUTSIDE any SQLite transaction before debiting coins/stock
    if (freshItem.roleId) {
      const precheck = await precheckRoleForNewPurchase(client, guildId, userId, freshItem.roleId);
      if (!precheck.ok) {
        return precheck;
      }
    }

    // 4. Atomically reserve coins and stock inside short SQLite transaction
    const reserved = reserveRolePurchase(guildId, userId, itemId, safeKey, nowMs);
    if (!reserved.ok || !reserved.purchase) {
      return {
        ok: false,
        code: reserved.code ?? 'UNAVAILABLE',
        error: reserved.error ?? 'Purchase failed',
      };
    }

    // 5. Assign/verify Discord role outside SQLite transaction
    const fulfilled = await fulfillRolePurchase(client, reserved.purchase.id, nowMs);
    return { ok: true, kind: reserved.kind ?? 'created', ...fulfilled };
  });
}
