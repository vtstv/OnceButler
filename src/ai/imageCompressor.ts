// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - In-Memory AI Image Resizer & Compressor
// Licensed under MIT License

export const AI_OPTIMAL_MAX_DIMENSION = 1600;
export const AI_TARGET_COMPRESSED_BYTES = 1024 * 1024; // 1 MB soft target for fast vision & OCR clarity
export const AI_MAX_RAW_DOWNLOAD_BYTES = 25 * 1024 * 1024; // 25 MB hard OOM guard on 256 MB container

const COMPRESSION_STEPS: ReadonlyArray<{ maxSide: number; quality: number }> = [
  { maxSide: 1600, quality: 80 },
  { maxSide: 1280, quality: 70 },
  { maxSide: 1024, quality: 60 },
];

export interface CompressedImageResult {
  buffer: Buffer;
  mimeType: string;
  compressed: boolean;
}

type SharpFactory = (input: Buffer, options?: { failOn?: 'none' | 'truncated' | 'error' | 'warning' }) => {
  rotate: () => {
    resize: (opts: { width: number; height: number; fit: 'inside'; withoutEnlargement: boolean }) => {
      webp: (opts: { quality: number; effort: number }) => {
        toBuffer: () => Promise<Buffer>;
      };
    };
  };
};

type SharpModule = SharpFactory & {
  cache?: (enabled: boolean) => void;
  concurrency?: (threads: number) => void;
};

let sharpInitPromise: Promise<SharpModule | null> | null = null;

async function loadSharp(): Promise<SharpModule | null> {
  if (!sharpInitPromise) {
    sharpInitPromise = import('sharp')
      .then((mod) => {
        const fn = (mod.default ?? mod) as unknown as SharpModule;
        // Keep RAM footprint minimal inside the 256 MB Docker container.
        if (typeof fn.cache === 'function') fn.cache(false);
        if (typeof fn.concurrency === 'function') fn.concurrency(1);
        return fn;
      })
      .catch((err) => {
        console.warn('[AI MEDIA] sharp unavailable, using proxy/original only:', err instanceof Error ? err.message : err);
        return null;
      });
  }
  return sharpInitPromise;
}

export function computeScaledDimensions(
  width?: number | null,
  height?: number | null,
  maxSide = AI_OPTIMAL_MAX_DIMENSION
): { width: number; height: number } | null {
  if (!width || !height || width <= 0 || height <= 0) {
    return null;
  }
  const largest = Math.max(width, height);
  if (largest <= maxSide) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const scale = maxSide / largest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function buildResizedProxyUrl(
  rawProxyUrl?: string | null,
  width?: number | null,
  height?: number | null,
  maxSide = AI_OPTIMAL_MAX_DIMENSION
): string | null {
  if (!rawProxyUrl) return null;
  try {
    const parsed = new URL(rawProxyUrl);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname.toLowerCase() !== 'media.discordapp.net') return null;

    // Preserve Discord signed query params (ex, is, hm) and request WebP + bounded dimensions.
    parsed.searchParams.set('format', 'webp');
    const scaled = computeScaledDimensions(width, height, maxSide);
    if (scaled) {
      parsed.searchParams.set('width', String(scaled.width));
      parsed.searchParams.set('height', String(scaled.height));
    } else {
      parsed.searchParams.set('width', String(maxSide));
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export async function compressImageBuffer(
  input: Buffer,
  mimeType: string,
  targetMaxBytes = AI_TARGET_COMPRESSED_BYTES
): Promise<CompressedImageResult> {
  const sharp = await loadSharp();
  if (!sharp) {
    return { buffer: input, mimeType, compressed: false };
  }

  let bestBuffer = input;
  let bestMime = mimeType;
  let didCompress = false;

  try {
    for (const step of COMPRESSION_STEPS) {
      const candidate = await sharp(input, { failOn: 'none' })
        .rotate()
        .resize({
          width: step.maxSide,
          height: step.maxSide,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality: step.quality, effort: 3 })
        .toBuffer();

      if (candidate.byteLength > 0 && candidate.byteLength < bestBuffer.byteLength) {
        bestBuffer = candidate;
        bestMime = 'image/webp';
        didCompress = true;
      }

      if (bestBuffer.byteLength <= targetMaxBytes) {
        break;
      }
    }
  } catch (err) {
    console.warn('[AI MEDIA] Compression failed, falling back to downloaded bytes:', err instanceof Error ? err.message : err);
    return { buffer: input, mimeType, compressed: false };
  }

  return {
    buffer: bestBuffer,
    mimeType: bestMime,
    compressed: didCompress,
  };
}
