// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - HMAC-SHA256 & Replay Protection Middleware
// Licensed under MIT License

import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { SNOWFLAKE_REGEX } from '../utils/validators.js';

const TIMESTAMP_TOLERANCE_SEC = 60;
const NONCE_TTL_MS = 120_000;
const MAX_NONCE_ENTRIES = 10_000;
const SIGNATURE_REGEX = /^[a-f0-9]{64}$/;
const NONCE_REGEX = /^[a-zA-Z0-9_-]{16,128}$/;

export class NonceReplayCache {
  private readonly seen = new Map<string, number>();

  hasOrInsert(nonce: string, nowMs = Date.now()): boolean {
    this.pruneExpired(nowMs);
    const existing = this.seen.get(nonce);
    if (existing !== undefined && existing > nowMs) {
      return true;
    }
    if (this.seen.size >= MAX_NONCE_ENTRIES) {
      const oldestKey = this.seen.keys().next().value;
      if (oldestKey) this.seen.delete(oldestKey);
    }
    this.seen.set(nonce, nowMs + NONCE_TTL_MS);
    return false;
  }

  private pruneExpired(nowMs: number): void {
    for (const [key, expiresAt] of this.seen) {
      if (expiresAt <= nowMs) {
        this.seen.delete(key);
      } else {
        break;
      }
    }
  }
}

export function computeHmacSignature(
  secret: string,
  method: string,
  rawUrl: string,
  timestamp: string,
  nonce: string,
  userId: string,
  rawBody: Buffer | string
): string {
  const bodyHash = crypto.createHash('sha256').update(rawBody).digest('hex');
  const canonical = `${method.toUpperCase()}\n${rawUrl}\n${timestamp}\n${nonce}\n${userId}\n${bodyHash}`;
  return crypto.createHmac('sha256', secret).update(canonical).digest('hex');
}

function sendUnauthorized(reply: FastifyReply, code: string, message: string): FastifyReply {
  return reply.code(401).send({
    success: false,
    error: { code, message },
    meta: { timestamp: Date.now() },
  });
}

export function createHmacAuthHook(secret: string, nonceCache = new NonceReplayCache()) {
  if (!secret || secret.length < 32) {
    throw new Error('Control API HMAC secret must be configured and at least 32 characters long');
  }

  return async function verifyHmacRequest(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    if (request.method === 'GET' && request.url.split('?')[0] === '/api/v1/health') {
      return;
    }

    const tsHeader = request.headers['x-ob-timestamp'];
    const nonceHeader = request.headers['x-ob-nonce'];
    const userIdHeader = request.headers['x-ob-user-id'];
    const sigHeader = request.headers['x-ob-signature'];

    if (
      typeof tsHeader !== 'string' ||
      typeof nonceHeader !== 'string' ||
      typeof userIdHeader !== 'string' ||
      typeof sigHeader !== 'string'
    ) {
      sendUnauthorized(reply, 'MISSING_AUTH_HEADERS', 'Missing required authentication headers');
      return reply;
    }

    if (!/^\d+$/.test(tsHeader)) {
      sendUnauthorized(reply, 'INVALID_TIMESTAMP', 'Invalid timestamp header');
      return reply;
    }

    const tsSeconds = Number.parseInt(tsHeader, 10);
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSeconds - tsSeconds) > TIMESTAMP_TOLERANCE_SEC) {
      sendUnauthorized(reply, 'TIMESTAMP_EXPIRED', 'Request timestamp outside allowed window');
      return reply;
    }

    if (!NONCE_REGEX.test(nonceHeader)) {
      sendUnauthorized(reply, 'INVALID_NONCE', 'Invalid nonce format');
      return reply;
    }

    if (!SNOWFLAKE_REGEX.test(userIdHeader)) {
      sendUnauthorized(reply, 'INVALID_USER_ID', 'Invalid Discord user ID header');
      return reply;
    }

    // Reserve all-zero snowflake strictly for pre-auth device login endpoints
    const pathname = request.url.split('?')[0];
    if (userIdHeader === '000000000000000000' && !pathname.startsWith('/api/v1/auth/device/')) {
      sendUnauthorized(reply, 'INVALID_USER_ID', 'Invalid Discord user ID header');
      return reply;
    }

    if (!SIGNATURE_REGEX.test(sigHeader)) {
      sendUnauthorized(reply, 'INVALID_SIGNATURE', 'Malformed signature format');
      return reply;
    }

    const expectedSig = computeHmacSignature(
      secret,
      request.method,
      request.raw.url || request.url,
      tsHeader,
      nonceHeader,
      userIdHeader,
      request.rawBody ?? Buffer.alloc(0)
    );

    const expectedBuf = Buffer.from(expectedSig, 'hex');
    const providedBuf = Buffer.from(sigHeader, 'hex');
    if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
      sendUnauthorized(reply, 'INVALID_SIGNATURE', 'HMAC signature verification failed');
      return reply;
    }

    if (nonceCache.hasOrInsert(nonceHeader)) {
      sendUnauthorized(reply, 'REPLAY_DETECTED', 'Request nonce has already been used');
      return reply;
    }

    request.obUserId = userIdHeader;
  };
}
