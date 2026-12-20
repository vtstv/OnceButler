// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler - Desktop Discord Device Login Repository (for rpg.murr.li)
// Stores only SHA-256 hashes of one-time codes and browser-bound secrets.
// Licensed under MIT License

import crypto from 'node:crypto';
import { getDb } from '../database/db.js';

export const DEVICE_AUTH_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const DEVICE_AUTH_POLL_INTERVAL_SEC = 3;
export const DEVICE_AUTH_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 chars (no O/0/I/1)
export const DEVICE_AUTH_CODE_LENGTH = 8; // 32^8 ≈ 1.1e12 (~40 bits)

const REQUEST_ID_RE = /^[a-f0-9]{32}$/;
const REQUEST_SECRET_RE = /^[a-f0-9]{64}$/;
const CONFIRM_NONCE_RE = /^[a-f0-9]{24}$/;

export interface DeviceDiscordUser {
  id: string;
  username: string;
  global_name: string | null;
  avatar: string | null;
}

export interface DeviceAuthCreated {
  requestId: string;
  code: string; // Display format: XXXX-XXXX
  requestSecret: string; // Bound to initiating browser via HttpOnly cookie ONLY
  expiresAt: number;
  expiresInSec: number;
  pollIntervalSec: number;
}

export type DeviceAuthStatusResult =
  | { status: 'pending'; expiresAt: number }
  | {
      status: 'approved';
      expiresAt: number;
      user: { id: string; username: string; globalName: string | null; avatarUrl: string | null };
    }
  | { status: 'cancelled' }
  | { status: 'expired' }
  | { status: 'consumed' }
  | { status: 'denied'; reason: string }
  | { status: 'not_found' };

export type DeviceAuthClaimResult =
  | { ok: true; requestId: string; confirmNonce: string; expiresAt: number }
  | { ok: false; code: 'INVALID_CODE' | 'RATE_LIMITED' };

export type DeviceAuthConfirmResult =
  | { ok: true; requestId: string; userId: string }
  | { ok: false; code: 'INVALID_OR_EXPIRED' | 'WRONG_USER' | 'ALREADY_HANDLED' };

export type DeviceAuthConsumeResult =
  | { ok: true; user: DeviceDiscordUser }
  | { ok: false; code: 'NOT_FOUND' | 'INVALID_SECRET' | 'NOT_APPROVED' | 'EXPIRED' | 'ALREADY_CONSUMED' | 'CANCELLED' | 'DENIED'; reason?: string };

interface DeviceAuthRow {
  id: string;
  code_hash: string;
  request_secret_hash: string;
  status: string;
  pending_user_id: string | null;
  pending_username: string | null;
  pending_global_name: string | null;
  pending_avatar: string | null;
  confirm_nonce: string | null;
  approved_user_id: string | null;
  approved_username: string | null;
  approved_global_name: string | null;
  approved_avatar: string | null;
  deny_reason: string | null;
  created_at: number;
  expires_at: number;
  approved_at: number | null;
  consumed_at: number | null;
  cancelled_at: number | null;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function normalizeDeviceCode(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase();
}

export function isValidNormalizedDeviceCode(code: string): boolean {
  if (code.length !== DEVICE_AUTH_CODE_LENGTH) return false;
  for (const ch of code) {
    if (!DEVICE_AUTH_CODE_ALPHABET.includes(ch)) return false;
  }
  return true;
}

function generateDeviceCode(): { raw: string; display: string } {
  let raw = '';
  for (let i = 0; i < DEVICE_AUTH_CODE_LENGTH; i++) {
    raw += DEVICE_AUTH_CODE_ALPHABET[crypto.randomInt(0, DEVICE_AUTH_CODE_ALPHABET.length)];
  }
  return { raw, display: `${raw.slice(0, 4)}-${raw.slice(4)}` };
}

function buildAvatarUrl(userId: string, avatar: string | null): string | null {
  if (!avatar) return null;
  return `https://cdn.discordapp.com/avatars/${userId}/${avatar}.png?size=128`;
}

export function checkDeviceAuthRateLimit(
  bucketKey: string,
  maxHits: number,
  windowMs: number,
  nowMs: number = Date.now()
): boolean {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO rpg_device_auth_rate_limits (bucket_key, hits, reset_at)
    VALUES (@bucket, 1, @reset)
    ON CONFLICT(bucket_key) DO UPDATE SET
      hits = CASE WHEN reset_at <= @now THEN 1 ELSE hits + 1 END,
      reset_at = CASE WHEN reset_at <= @now THEN excluded.reset_at ELSE reset_at END
    WHERE reset_at <= @now OR hits < @maxHits
  `);
  const info = stmt.run({ bucket: bucketKey, reset: nowMs + windowMs, now: nowMs, maxHits });
  return info.changes === 1;
}

export function pruneDeviceAuthRecords(nowMs: number = Date.now()): void {
  const db = getDb();
  // Retain terminal rows briefly for UX status feedback, then drop expired records
  db.prepare(`DELETE FROM rpg_device_auth_requests WHERE expires_at < ?`).run(nowMs - 10 * 60 * 1000);
  db.prepare(`DELETE FROM rpg_device_auth_rate_limits WHERE reset_at < ?`).run(nowMs);
}

/**
 * Creates a new one-time login challenge. If the browser passes a previous requestId + requestSecret,
 * that previous pending/awaiting request is cancelled atomically so replaced codes stop working immediately.
 */
export function createDeviceAuthRequest(
  opts: { previousRequestId?: string; previousRequestSecret?: string; nowMs?: number } = {}
): DeviceAuthCreated {
  const db = getDb();
  const nowMs = opts.nowMs ?? Date.now();
  pruneDeviceAuthRecords(nowMs);

  const tx = db.transaction((): DeviceAuthCreated => {
    if (
      opts.previousRequestId &&
      opts.previousRequestSecret &&
      REQUEST_ID_RE.test(opts.previousRequestId) &&
      REQUEST_SECRET_RE.test(opts.previousRequestSecret)
    ) {
      const prevHash = sha256Hex(opts.previousRequestSecret);
      db.prepare(`
        UPDATE rpg_device_auth_requests
        SET status = 'cancelled', cancelled_at = ?, confirm_nonce = NULL
        WHERE id = ? AND request_secret_hash = ? AND status IN ('pending', 'awaiting_confirm', 'approved')
      `).run(nowMs, opts.previousRequestId, prevHash);
    }

    const requestId = crypto.randomBytes(16).toString('hex');
    const requestSecret = crypto.randomBytes(32).toString('hex');
    const requestSecretHash = sha256Hex(requestSecret);
    const expiresAt = nowMs + DEVICE_AUTH_TTL_MS;

    // Guard against theoretical code collision among active pending requests
    let code = generateDeviceCode();
    let codeHash = sha256Hex(code.raw);
    for (let attempt = 0; attempt < 5; attempt++) {
      const exists = db
        .prepare(`SELECT 1 FROM rpg_device_auth_requests WHERE code_hash = ? AND status IN ('pending', 'awaiting_confirm') AND expires_at > ? LIMIT 1`)
        .get(codeHash, nowMs);
      if (!exists) break;
      code = generateDeviceCode();
      codeHash = sha256Hex(code.raw);
    }

    db.prepare(`
      INSERT INTO rpg_device_auth_requests (id, code_hash, request_secret_hash, status, created_at, expires_at)
      VALUES (?, ?, ?, 'pending', ?, ?)
    `).run(requestId, codeHash, requestSecretHash, nowMs, expiresAt);

    return {
      requestId,
      code: code.display,
      requestSecret,
      expiresAt,
      expiresInSec: Math.floor(DEVICE_AUTH_TTL_MS / 1000),
      pollIntervalSec: DEVICE_AUTH_POLL_INTERVAL_SEC,
    };
  });

  return tx.immediate();
}

function loadAuthorizedRow(requestId: string, requestSecret: string): { ok: true; row: DeviceAuthRow } | { ok: false; status: 'not_found' | 'invalid_secret' } {
  if (!REQUEST_ID_RE.test(requestId) || !REQUEST_SECRET_RE.test(requestSecret)) {
    return { ok: false, status: 'not_found' };
  }
  const db = getDb();
  const row = db
    .prepare(`SELECT * FROM rpg_device_auth_requests WHERE id = ?`)
    .get(requestId) as DeviceAuthRow | undefined;
  if (!row) return { ok: false, status: 'not_found' };
  if (!timingSafeHexEqual(row.request_secret_hash, sha256Hex(requestSecret))) {
    return { ok: false, status: 'invalid_secret' };
  }
  return { ok: true, row };
}

/**
 * Browser-authenticated status check. Never exposes the Discord account until the user
 * explicitly clicked Confirm in Discord.
 */
export function getDeviceAuthStatus(
  requestId: string,
  requestSecret: string,
  nowMs: number = Date.now()
): DeviceAuthStatusResult {
  const loaded = loadAuthorizedRow(requestId, requestSecret);
  if (!loaded.ok) return { status: 'not_found' };
  const row = loaded.row;

  if (row.status === 'cancelled') return { status: 'cancelled' };
  if (row.status === 'consumed') return { status: 'consumed' };
  if (row.status === 'denied') return { status: 'denied', reason: row.deny_reason ?? 'NO_RPG_ACCESS' };
  if (row.expires_at <= nowMs) {
    getDb()
      .prepare(`UPDATE rpg_device_auth_requests SET status = 'expired', confirm_nonce = NULL WHERE id = ? AND status IN ('pending', 'awaiting_confirm', 'approved')`)
      .run(row.id);
    return { status: 'expired' };
  }

  if (row.status === 'approved' && row.approved_user_id && row.approved_username) {
    return {
      status: 'approved',
      expiresAt: row.expires_at,
      user: {
        id: row.approved_user_id,
        username: row.approved_username,
        globalName: row.approved_global_name,
        avatarUrl: buildAvatarUrl(row.approved_user_id, row.approved_avatar),
      },
    };
  }

  // Both 'pending' and 'awaiting_confirm' appear as 'pending' to the browser so
  // nobody can probe who typed a code before explicit Discord confirmation.
  return { status: 'pending', expiresAt: row.expires_at };
}

/**
 * Browser-authenticated cancellation (stops polling and invalidates the code immediately).
 */
export function cancelDeviceAuthByBrowser(
  requestId: string,
  requestSecret: string,
  nowMs: number = Date.now()
): boolean {
  const loaded = loadAuthorizedRow(requestId, requestSecret);
  if (!loaded.ok) return false;
  const info = getDb()
    .prepare(`
      UPDATE rpg_device_auth_requests
      SET status = 'cancelled', cancelled_at = ?, confirm_nonce = NULL
      WHERE id = ? AND status IN ('pending', 'awaiting_confirm', 'approved')
    `)
    .run(nowMs, loaded.row.id);
  return info.changes === 1;
}

/**
 * Discord modal submission: atomically claims a pending code for ephemeral confirmation by this Discord user.
 */
export function claimDeviceAuthCode(
  rawCode: string,
  user: DeviceDiscordUser,
  nowMs: number = Date.now()
): DeviceAuthClaimResult {
  const userBucket = `discord_claim_user:${user.id}`;
  const globalBucket = 'discord_claim_global';
  if (
    !checkDeviceAuthRateLimit(userBucket, 5, 5 * 60 * 1000, nowMs) ||
    !checkDeviceAuthRateLimit(globalBucket, 50, 5 * 60 * 1000, nowMs)
  ) {
    return { ok: false, code: 'RATE_LIMITED' };
  }

  const normalized = normalizeDeviceCode(rawCode);
  if (!isValidNormalizedDeviceCode(normalized)) {
    return { ok: false, code: 'INVALID_CODE' };
  }

  const codeHash = sha256Hex(normalized);
  const confirmNonce = crypto.randomBytes(12).toString('hex');
  const db = getDb();

  const tx = db.transaction((): DeviceAuthClaimResult => {
    const row = db
      .prepare(`
        SELECT id, expires_at FROM rpg_device_auth_requests
        WHERE code_hash = ? AND status = 'pending' AND expires_at > ?
        LIMIT 1
      `)
      .get(codeHash, nowMs) as { id: string; expires_at: number } | undefined;

    if (!row) return { ok: false, code: 'INVALID_CODE' };

    const upd = db
      .prepare(`
        UPDATE rpg_device_auth_requests
        SET status = 'awaiting_confirm',
            pending_user_id = ?,
            pending_username = ?,
            pending_global_name = ?,
            pending_avatar = ?,
            confirm_nonce = ?
        WHERE id = ? AND status = 'pending' AND expires_at > ?
      `)
      .run(user.id, user.username, user.global_name, user.avatar, confirmNonce, row.id, nowMs);

    if (upd.changes !== 1) return { ok: false, code: 'INVALID_CODE' };

    // Successful claim shouldn't punish future legitimate logins, so leave only failures counted.
    return { ok: true, requestId: row.id, confirmNonce, expiresAt: row.expires_at };
  });

  return tx.immediate();
}

export function verifyPendingDeviceAuthOwner(
  requestId: string,
  confirmNonce: string,
  userId: string,
  nowMs: number = Date.now()
): { ok: true } | { ok: false; code: 'INVALID_OR_EXPIRED' | 'WRONG_USER' | 'ALREADY_HANDLED' } {
  if (!REQUEST_ID_RE.test(requestId) || !CONFIRM_NONCE_RE.test(confirmNonce)) {
    return { ok: false, code: 'INVALID_OR_EXPIRED' };
  }
  const db = getDb();
  const row = db
    .prepare(`SELECT status, pending_user_id, confirm_nonce, expires_at FROM rpg_device_auth_requests WHERE id = ?`)
    .get(requestId) as
    | { status: string; pending_user_id: string | null; confirm_nonce: string | null; expires_at: number }
    | undefined;
  if (!row || row.expires_at <= nowMs) {
    return { ok: false, code: 'INVALID_OR_EXPIRED' };
  }
  if (row.pending_user_id !== userId) {
    return { ok: false, code: 'WRONG_USER' };
  }
  if (row.status !== 'awaiting_confirm' || !row.confirm_nonce || row.confirm_nonce !== confirmNonce) {
    return { ok: false, code: 'ALREADY_HANDLED' };
  }
  return { ok: true };
}

/**
 * Discord button confirmation: atomically transitions awaiting_confirm -> approved
 * only for the exact Discord user who claimed the code.
 */
export function confirmDeviceAuthFromDiscord(
  requestId: string,
  confirmNonce: string,
  user: DeviceDiscordUser,
  nowMs: number = Date.now()
): DeviceAuthConfirmResult {
  if (!REQUEST_ID_RE.test(requestId) || !CONFIRM_NONCE_RE.test(confirmNonce)) {
    return { ok: false, code: 'INVALID_OR_EXPIRED' };
  }
  const db = getDb();
  const tx = db.transaction((): DeviceAuthConfirmResult => {
    const row = db
      .prepare(`SELECT status, pending_user_id, confirm_nonce, expires_at FROM rpg_device_auth_requests WHERE id = ?`)
      .get(requestId) as
      | { status: string; pending_user_id: string | null; confirm_nonce: string | null; expires_at: number }
      | undefined;

    if (!row || row.expires_at <= nowMs) {
      if (row && row.status === 'awaiting_confirm') {
        db.prepare(`UPDATE rpg_device_auth_requests SET status = 'expired', confirm_nonce = NULL WHERE id = ?`).run(requestId);
      }
      return { ok: false, code: 'INVALID_OR_EXPIRED' };
    }
    if (row.pending_user_id !== user.id) {
      return { ok: false, code: 'WRONG_USER' };
    }
    if (row.status !== 'awaiting_confirm' || !row.confirm_nonce || row.confirm_nonce !== confirmNonce) {
      return { ok: false, code: 'ALREADY_HANDLED' };
    }

    const upd = db
      .prepare(`
        UPDATE rpg_device_auth_requests
        SET status = 'approved',
            approved_user_id = ?,
            approved_username = ?,
            approved_global_name = ?,
            approved_avatar = ?,
            approved_at = ?,
            confirm_nonce = NULL
        WHERE id = ? AND status = 'awaiting_confirm' AND pending_user_id = ? AND confirm_nonce = ? AND expires_at > ?
      `)
      .run(user.id, user.username, user.global_name, user.avatar, nowMs, requestId, user.id, confirmNonce, nowMs);

    if (upd.changes !== 1) return { ok: false, code: 'ALREADY_HANDLED' };
    return { ok: true, requestId, userId: user.id };
  });

  return tx.immediate();
}

export function denyDeviceAuthRequest(requestId: string, reason: string, nowMs: number = Date.now()): void {
  getDb()
    .prepare(`
      UPDATE rpg_device_auth_requests
      SET status = 'denied', deny_reason = ?, confirm_nonce = NULL, cancelled_at = ?
      WHERE id = ? AND status IN ('awaiting_confirm', 'approved')
    `)
    .run(reason, nowMs, requestId);
}

/**
 * Discord cancel button: invalidates the challenge so the code cannot be reused.
 */
export function cancelDeviceAuthFromDiscord(
  requestId: string,
  confirmNonce: string,
  userId: string,
  nowMs: number = Date.now()
): DeviceAuthConfirmResult {
  if (!REQUEST_ID_RE.test(requestId) || !CONFIRM_NONCE_RE.test(confirmNonce)) {
    return { ok: false, code: 'INVALID_OR_EXPIRED' };
  }
  const db = getDb();
  const row = db
    .prepare(`SELECT status, pending_user_id, confirm_nonce FROM rpg_device_auth_requests WHERE id = ?`)
    .get(requestId) as { status: string; pending_user_id: string | null; confirm_nonce: string | null } | undefined;
  if (!row) return { ok: false, code: 'INVALID_OR_EXPIRED' };
  if (row.pending_user_id !== userId) return { ok: false, code: 'WRONG_USER' };
  if (row.status !== 'awaiting_confirm' || row.confirm_nonce !== confirmNonce) {
    return { ok: false, code: 'ALREADY_HANDLED' };
  }
  const upd = db
    .prepare(`
      UPDATE rpg_device_auth_requests
      SET status = 'cancelled', cancelled_at = ?, confirm_nonce = NULL
      WHERE id = ? AND status = 'awaiting_confirm' AND pending_user_id = ? AND confirm_nonce = ?
    `)
    .run(nowMs, requestId, userId, confirmNonce);
  if (upd.changes !== 1) return { ok: false, code: 'ALREADY_HANDLED' };
  return { ok: true, requestId, userId };
}

/**
 * Atomically consumes an approved challenge exactly once to mint a game session.
 * Requires the matching browser-bound requestSecret.
 */
export function consumeDeviceAuthRequest(
  requestId: string,
  requestSecret: string,
  nowMs: number = Date.now()
): DeviceAuthConsumeResult {
  const loaded = loadAuthorizedRow(requestId, requestSecret);
  if (!loaded.ok) {
    return { ok: false, code: loaded.status === 'invalid_secret' ? 'INVALID_SECRET' : 'NOT_FOUND' };
  }
  const db = getDb();
  const tx = db.transaction((): DeviceAuthConsumeResult => {
    const row = db
      .prepare(`SELECT * FROM rpg_device_auth_requests WHERE id = ?`)
      .get(loaded.row.id) as DeviceAuthRow | undefined;
    if (!row) return { ok: false, code: 'NOT_FOUND' };
    if (row.status === 'consumed') return { ok: false, code: 'ALREADY_CONSUMED' };
    if (row.status === 'cancelled') return { ok: false, code: 'CANCELLED' };
    if (row.status === 'denied') return { ok: false, code: 'DENIED', reason: row.deny_reason ?? 'NO_RPG_ACCESS' };
    if (row.expires_at <= nowMs) {
      db.prepare(`UPDATE rpg_device_auth_requests SET status = 'expired', confirm_nonce = NULL WHERE id = ? AND status IN ('pending', 'awaiting_confirm', 'approved')`).run(row.id);
      return { ok: false, code: 'EXPIRED' };
    }
    if (row.status !== 'approved' || !row.approved_user_id || !row.approved_username) {
      return { ok: false, code: 'NOT_APPROVED' };
    }

    const upd = db
      .prepare(`
        UPDATE rpg_device_auth_requests
        SET status = 'consumed', consumed_at = ?
        WHERE id = ? AND status = 'approved' AND consumed_at IS NULL AND expires_at > ?
      `)
      .run(nowMs, row.id, nowMs);

    if (upd.changes !== 1) return { ok: false, code: 'ALREADY_CONSUMED' };

    return {
      ok: true,
      user: {
        id: row.approved_user_id,
        username: row.approved_username,
        global_name: row.approved_global_name,
        avatar: row.approved_avatar,
      },
    };
  });

  return tx.immediate();
}
