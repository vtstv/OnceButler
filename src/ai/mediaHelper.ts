// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - AI Media Extraction & Limits Helper
// Licensed under MIT License

import type { Attachment, Embed, Message, MessageSnapshot } from 'discord.js';
import {
  AI_MAX_RAW_DOWNLOAD_BYTES,
  AI_TARGET_COMPRESSED_BYTES,
  buildResizedProxyUrl,
  compressImageBuffer,
} from './imageCompressor.js';
import { AI_CONFIG, type ChatImage } from './types.js';

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const EXTENSION_MIME_MAP: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

const SAFE_IMAGE_HOSTS = new Set([
  'cdn.discordapp.com',
  'media.discordapp.net',
  'images-ext-1.discordapp.net',
  'images-ext-2.discordapp.net',
]);

const DOWNLOAD_TIMEOUT_MS = 10000;

export interface ImageCandidate {
  url: string;
  proxyUrl?: string | null;
  width?: number | null;
  height?: number | null;
  mimeType: string | null;
  sizeBytes?: number;
  name?: string;
}

export interface MediaBudget {
  maxBytes: number;
  usedBytes: number;
  maxImages: number;
  acceptedCount: number;
  skippedOversized: number;
  skippedTooMany: number;
  skippedUnsupported: number;
  downloadFailed: number;
}

export interface CollectedMedia {
  images: ChatImage[];
  budget: MediaBudget;
}

export function createMediaBudget(
  maxMediaSizeMb = AI_CONFIG.defaultMaxMediaSizeMb,
  maxImages = AI_CONFIG.maxImagesPerRequest
): MediaBudget {
  const clampedMb = Number.isFinite(maxMediaSizeMb) ? Math.min(20, Math.max(1, maxMediaSizeMb)) : AI_CONFIG.defaultMaxMediaSizeMb;
  return {
    maxBytes: Math.round(clampedMb * 1024 * 1024),
    usedBytes: 0,
    maxImages,
    acceptedCount: 0,
    skippedOversized: 0,
    skippedTooMany: 0,
    skippedUnsupported: 0,
    downloadFailed: 0,
  };
}

export function normalizeImageMimeType(raw?: string | null, fileNameOrUrl?: string | null): string | null {
  if (raw) {
    const clean = raw.split(';')[0]?.trim().toLowerCase();
    if (clean === 'image/jpg') return 'image/jpeg';
    if (clean && ALLOWED_IMAGE_MIME_TYPES.has(clean)) return clean;
    if (clean && !clean.startsWith('image/')) return null;
  }
  if (fileNameOrUrl) {
    const pathOnly = fileNameOrUrl.split('?')[0]?.split('#')[0] ?? '';
    const dot = pathOnly.lastIndexOf('.');
    if (dot !== -1) {
      const ext = pathOnly.slice(dot + 1).toLowerCase();
      return EXTENSION_MIME_MAP[ext] ?? null;
    }
  }
  return null;
}

export function isSafeMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    return SAFE_IMAGE_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function collectFromAttachments(attachments: Iterable<Attachment>, out: ImageCandidate[]): void {
  for (const att of attachments) {
    const mimeType = normalizeImageMimeType(att.contentType, att.name || att.url);
    out.push({
      url: att.url,
      proxyUrl: att.proxyURL ?? null,
      width: typeof att.width === 'number' ? att.width : null,
      height: typeof att.height === 'number' ? att.height : null,
      mimeType,
      sizeBytes: typeof att.size === 'number' ? att.size : undefined,
      name: att.name ?? undefined,
    });
  }
}

function collectFromEmbeds(embeds: ReadonlyArray<Embed>, out: ImageCandidate[]): void {
  for (const embed of embeds) {
    const imageUrl = embed.image?.url ?? embed.thumbnail?.url;
    if (!imageUrl || !isSafeMediaUrl(imageUrl)) continue;
    const mimeType = normalizeImageMimeType(null, imageUrl);
    if (!mimeType) continue;
    out.push({
      url: imageUrl,
      mimeType,
      name: 'embed-image',
    });
  }
}

export function extractImageCandidatesFromMessage(
  message: Pick<Message, 'attachments' | 'embeds' | 'messageSnapshots'>
): ImageCandidate[] {
  const candidates: ImageCandidate[] = [];

  if (message.attachments?.size) {
    collectFromAttachments(message.attachments.values(), candidates);
  }

  // Discord forwarded messages store attachments and content inside messageSnapshots.
  const snapshots = message.messageSnapshots as Iterable<[string, MessageSnapshot]> | undefined;
  if (snapshots && typeof (message.messageSnapshots as { values?: () => Iterable<MessageSnapshot> }).values === 'function') {
    for (const snapshot of (message.messageSnapshots as { values: () => Iterable<MessageSnapshot> }).values()) {
      if (snapshot.attachments?.size) {
        collectFromAttachments(snapshot.attachments.values(), candidates);
      }
      if (candidates.length === 0 && snapshot.embeds?.length) {
        collectFromEmbeds(snapshot.embeds, candidates);
      }
    }
  }

  if (candidates.length === 0 && message.embeds?.length) {
    collectFromEmbeds(message.embeds, candidates);
  }

  return candidates;
}

export function extractTextFromMessage(
  message: Pick<Message, 'content' | 'embeds' | 'messageSnapshots'>
): string {
  const parts: string[] = [];
  if (message.content?.trim()) {
    parts.push(message.content.trim());
  }

  const pushEmbeds = (embeds: ReadonlyArray<Embed> | undefined): void => {
    for (const embed of embeds ?? []) {
      const embedText = [embed.title, embed.description].filter(Boolean).join('\n').trim();
      if (embedText) {
        parts.push(embedText);
      }
    }
  };

  pushEmbeds(message.embeds);

  if (message.messageSnapshots && typeof (message.messageSnapshots as { values?: () => Iterable<MessageSnapshot> }).values === 'function') {
    for (const snapshot of (message.messageSnapshots as { values: () => Iterable<MessageSnapshot> }).values()) {
      if (snapshot.content?.trim()) {
        parts.push(snapshot.content.trim());
      }
      pushEmbeds(snapshot.embeds);
    }
  }

  return parts.join('\n\n').trim();
}

async function readResponseWithLimit(response: Response, remainingBytes: number): Promise<Buffer | null> {
  const body = response.body;
  if (!body) {
    const arr = await response.arrayBuffer();
    if (arr.byteLength > remainingBytes) return null;
    return Buffer.from(arr);
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > remainingBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, total);
}

export async function downloadCandidatesWithinBudget(
  candidates: ImageCandidate[],
  budget: MediaBudget,
  fetchImpl: typeof fetch = fetch
): Promise<ChatImage[]> {
  const downloaded: ChatImage[] = [];

  for (const candidate of candidates) {
    if (!candidate.mimeType) {
      budget.skippedUnsupported += 1;
      continue;
    }
    if (budget.acceptedCount >= budget.maxImages) {
      budget.skippedTooMany += 1;
      continue;
    }
    if (!isSafeMediaUrl(candidate.url)) {
      budget.skippedUnsupported += 1;
      continue;
    }

    const remainingBytes = budget.maxBytes - budget.usedBytes;
    if (remainingBytes <= 0) {
      budget.skippedOversized += 1;
      continue;
    }
    // Reject only truly huge raw files (> 25 MB) upfront; normal 8 MB photos are resized/compressed in RAM.
    if (typeof candidate.sizeBytes === 'number' && candidate.sizeBytes > AI_MAX_RAW_DOWNLOAD_BYTES) {
      budget.skippedOversized += 1;
      continue;
    }

    try {
      const fetchOrder: string[] = [];
      const proxyResized = buildResizedProxyUrl(candidate.proxyUrl, candidate.width, candidate.height);
      if (proxyResized && isSafeMediaUrl(proxyResized)) {
        fetchOrder.push(proxyResized);
      }
      fetchOrder.push(candidate.url);

      let rawBuffer: Buffer | null = null;
      let resolvedMime: string | null = candidate.mimeType;
      let abortedOversized = false;

      for (const targetUrl of fetchOrder) {
        try {
          const response = await fetchImpl(targetUrl, {
            signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
          });
          if (!response.ok) continue;

          const contentTypeHeader = response.headers.get('content-type');
          const mimeFromResp = normalizeImageMimeType(contentTypeHeader, candidate.name || targetUrl) ?? candidate.mimeType;
          if (!mimeFromResp || !ALLOWED_IMAGE_MIME_TYPES.has(mimeFromResp)) {
            continue;
          }

          const contentLength = Number(response.headers.get('content-length') ?? '0');
          if (Number.isFinite(contentLength) && contentLength > AI_MAX_RAW_DOWNLOAD_BYTES) {
            budget.skippedOversized += 1;
            abortedOversized = true;
            rawBuffer = null;
            break;
          }

          const buf = await readResponseWithLimit(response, AI_MAX_RAW_DOWNLOAD_BYTES);
          if (!buf) {
            budget.skippedOversized += 1;
            abortedOversized = true;
            break;
          }
          if (buf.byteLength > 0) {
            rawBuffer = buf;
            resolvedMime = mimeFromResp;
            break;
          }
        } catch {
          // Try next URL in fetchOrder (e.g. fall back from media proxy to direct CDN).
        }
      }

      if (abortedOversized) {
        continue;
      }

      if (!rawBuffer) {
        budget.downloadFailed += 1;
        continue;
      }

      if (!resolvedMime || !ALLOWED_IMAGE_MIME_TYPES.has(resolvedMime)) {
        budget.skippedUnsupported += 1;
        continue;
      }

      const originalBytes = rawBuffer.byteLength;
      const targetMaxBytes = Math.min(AI_TARGET_COMPRESSED_BYTES, remainingBytes);
      let finalBuffer = rawBuffer;
      let finalMime = resolvedMime;

      // Compress in memory when the downloaded image is larger than ~1 MB or exceeds remaining budget.
      if (finalBuffer.byteLength > targetMaxBytes) {
        const compressed = await compressImageBuffer(finalBuffer, finalMime, targetMaxBytes);
        finalBuffer = compressed.buffer;
        finalMime = compressed.mimeType;
        if (compressed.compressed) {
          console.log(
            `[AI MEDIA] Compressed ${candidate.name ?? 'image'}: ${(originalBytes / 1024).toFixed(0)}KB -> ${(finalBuffer.byteLength / 1024).toFixed(0)}KB (${finalMime})`
          );
        }
      }

      // Release reference to the raw buffer immediately for GC (nothing is written to disk).
      rawBuffer = null;

      if (finalBuffer.byteLength > remainingBytes) {
        budget.skippedOversized += 1;
        continue;
      }

      budget.usedBytes += finalBuffer.byteLength;
      budget.acceptedCount += 1;
      downloaded.push({
        mimeType: finalMime,
        base64: finalBuffer.toString('base64'),
        sizeBytes: finalBuffer.byteLength,
        name: candidate.name,
      });
    } catch {
      budget.downloadFailed += 1;
    }
  }

  return downloaded;
}

export function formatMediaWarning(budget: MediaBudget, lang: string): string | null {
  const notices: string[] = [];
  const limitMb = Math.round(budget.maxBytes / (1024 * 1024));
  const code = lang.toLowerCase().slice(0, 2);

  if (budget.skippedOversized > 0) {
    if (code === 'ru') notices.push(`Пропущено слишком больших картинок: ${budget.skippedOversized} (лимит ${limitMb} МБ).`);
    else if (code === 'de') notices.push(`Zu große Bilder übersprungen: ${budget.skippedOversized} (Limit ${limitMb} MB).`);
    else notices.push(`Skipped oversized image(s): ${budget.skippedOversized} (limit ${limitMb} MB).`);
  }
  if (budget.skippedTooMany > 0) {
    if (code === 'ru') notices.push(`Пропущено лишних картинок: ${budget.skippedTooMany} (макс. ${budget.maxImages}).`);
    else if (code === 'de') notices.push(`Überzählige Bilder übersprungen: ${budget.skippedTooMany} (max. ${budget.maxImages}).`);
    else notices.push(`Skipped extra image(s): ${budget.skippedTooMany} (max ${budget.maxImages}).`);
  }
  if (budget.skippedUnsupported > 0) {
    if (code === 'ru') notices.push(`Пропущено неподдерживаемых файлов: ${budget.skippedUnsupported}.`);
    else if (code === 'de') notices.push(`Nicht unterstützte Dateien übersprungen: ${budget.skippedUnsupported}.`);
    else notices.push(`Skipped unsupported attachment(s): ${budget.skippedUnsupported}.`);
  }

  return notices.length > 0 ? notices.join(' ') : null;
}
