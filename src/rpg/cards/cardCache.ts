// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Bounded LRU Cache for Rendered PNG Cards (<= 4 MB)
// Licensed under MIT License

import { createHash } from 'node:crypto';

interface CacheEntry {
  buffer: Buffer;
  bytes: number;
  expiresAt: number;
}

const MAX_ENTRIES = 24;
const MAX_TOTAL_BYTES = 4 * 1024 * 1024; // 4 MB hard cap (256 MB container budget)
const TTL_MS = 10 * 60 * 1000; // 10 minutes

const cache = new Map<string, CacheEntry>();
let totalBytes = 0;

export function makeCardCacheKey(svg: string, targetWidth?: number): string {
  const hash = createHash('sha256').update(String(targetWidth ?? 0)).update(':').update(svg).digest('hex');
  return hash.slice(0, 32);
}

export function getCachedCard(key: string): Buffer | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    totalBytes -= entry.bytes;
    return null;
  }
  // Refresh LRU position
  cache.delete(key);
  cache.set(key, entry);
  return entry.buffer;
}

export function setCachedCard(key: string, buffer: Buffer): void {
  const bytes = buffer.length;
  if (bytes <= 0 || bytes > MAX_TOTAL_BYTES / 2) return;

  const existing = cache.get(key);
  if (existing) {
    totalBytes -= existing.bytes;
    cache.delete(key);
  }

  const now = Date.now();
  for (const [k, v] of cache) {
    if (now > v.expiresAt) {
      cache.delete(k);
      totalBytes -= v.bytes;
    }
  }

  while (cache.size >= MAX_ENTRIES || totalBytes + bytes > MAX_TOTAL_BYTES) {
    const oldestKey = cache.keys().next().value;
    if (!oldestKey) break;
    const oldest = cache.get(oldestKey);
    if (oldest) totalBytes -= oldest.bytes;
    cache.delete(oldestKey);
  }

  cache.set(key, { buffer, bytes, expiresAt: now + TTL_MS });
  totalBytes += bytes;
}

export function getCardCacheStats(): { entries: number; totalKb: number } {
  return { entries: cache.size, totalKb: Math.round(totalBytes / 1024) };
}

export function clearCardCache(): void {
  cache.clear();
  totalBytes = 0;
}
