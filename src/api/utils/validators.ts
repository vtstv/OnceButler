// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Input Validators & SSRF Guard
// Licensed under MIT License

import { z } from 'zod';
import { isIP } from 'node:net';

export const SNOWFLAKE_REGEX = /^\d{17,20}$/;

export const snowflakeSchema = z.string().regex(SNOWFLAKE_REGEX, 'Invalid Discord snowflake ID');

export const nullableSnowflakeSchema = snowflakeSchema.nullable().optional();

function isPrivateOrReservedIp(host: string): boolean {
  const clean = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (clean === 'localhost' || clean.endsWith('.local') || clean.endsWith('.internal')) {
    return true;
  }
  const ipVersion = isIP(clean);
  if (ipVersion === 4) {
    const parts = clean.split('.').map(Number);
    if (parts[0] === 0 || parts[0] === 10 || parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  }
  if (ipVersion === 6) {
    if (clean === '::1' || clean === '::' || clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) {
      return true;
    }
  }
  return false;
}

export function isSafeExternalHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    if (!parsed.hostname || isPrivateOrReservedIp(parsed.hostname)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export const externalHttpUrlSchema = z
  .string()
  .url('Invalid URL format')
  .max(512)
  .refine(isSafeExternalHttpUrl, 'URL must use http(s) and must not target private/loopback networks');

export const optionalSecretSchema = z.string().max(512).nullable().optional();

export function parsePositiveIntId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const num = Number.parseInt(raw, 10);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}
