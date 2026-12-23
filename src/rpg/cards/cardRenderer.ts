// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Lightweight SVG-to-PNG Renderer (@resvg/resvg-js)
// Licensed under MIT License

import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCachedCard, getCardCacheStats, makeCardCacheKey, setCachedCard } from './cardCache.js';

type ResvgCtor = typeof import('@resvg/resvg-js').Resvg;

let cachedResvg: ResvgCtor | null = null;
let cachedFontFiles: string[] | null = null;

function resolveFontFiles(): string[] {
  if (cachedFontFiles) return cachedFontFiles;
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(process.cwd(), 'assets/fonts'),
    resolve(here, '../../../assets/fonts'),
  ];
  const stageDir = resolve(tmpdir(), 'oncebutler-card-fonts');
  mkdirSync(stageDir, { recursive: true });

  const found: string[] = [];
  for (const dir of candidates) {
    for (const file of ['Inter-Regular.ttf', 'Inter-Bold.ttf']) {
      const src = resolve(dir, file);
      if (existsSync(src)) {
        const dst = resolve(stageDir, file);
        if (!existsSync(dst)) {
          copyFileSync(src, dst);
        }
        found.push(dst);
      }
    }
    if (found.length > 0) break;
  }
  if (found.length === 0) {
    throw new Error('Card UI font files not found in assets/fonts');
  }
  cachedFontFiles = found;
  return found;
}

async function getResvg(): Promise<ResvgCtor> {
  if (cachedResvg) return cachedResvg;
  const mod = await import('@resvg/resvg-js');
  cachedResvg = mod.Resvg;
  return cachedResvg;
}

export interface RenderedCard {
  buffer: Buffer;
  renderMs: number;
  bytes: number;
  cacheHit: boolean;
}

/** Preloads @resvg/resvg-js and stages static fonts in tmpfs so clicks stay fast. */
export async function warmUpCardRenderer(): Promise<void> {
  const start = performance.now();
  const Resvg = await getResvg();
  const fontFiles = resolveFontFiles();
  const dummy = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="#0d1019"/><text x="2" y="12" font-family="Inter" font-size="8" fill="#faf7f0">A</text></svg>`;
  new Resvg(dummy, {
    font: { fontFiles, loadSystemFonts: false, defaultFontFamily: 'Inter' },
  }).render().asPng();
  const ms = Math.round(performance.now() - start);
  console.log(`[card-ui] Renderer warmed up in ${ms}ms with ${fontFiles.length} staged font file(s)`);
}

export async function renderSvgToPng(svg: string, tag: string, targetWidth?: number): Promise<RenderedCard> {
  const start = performance.now();
  const cacheKey = makeCardCacheKey(svg, targetWidth);
  const cached = getCachedCard(cacheKey);
  if (cached) {
    const ms = Math.round(performance.now() - start);
    const stats = getCardCacheStats();
    console.log(`[card-ui] ${tag}: CACHE HIT ${ms}ms, ${(cached.length / 1024).toFixed(1)}KB, cache=${stats.entries}/${stats.totalKb}KB`);
    return { buffer: cached, renderMs: ms, bytes: cached.length, cacheHit: true };
  }

  const Resvg = await getResvg();
  const fontFiles = resolveFontFiles();
  const resvg = new Resvg(svg, {
    fitTo: targetWidth ? { mode: 'width', value: targetWidth } : { mode: 'original' },
    font: {
      fontFiles,
      loadSystemFonts: false,
      defaultFontFamily: 'Inter',
    },
  });
  const rendered = resvg.render();
  const png = rendered.asPng();
  const buffer = Buffer.from(png);
  setCachedCard(cacheKey, buffer);
  const renderMs = Math.round(performance.now() - start);
  const memRssMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
  const stats = getCardCacheStats();
  console.log(`[card-ui] ${tag}: ${renderMs}ms, ${(buffer.length / 1024).toFixed(1)}KB, rss=${memRssMb}MB, cache=${stats.entries}/${stats.totalKb}KB`);
  return { buffer, renderMs, bytes: buffer.length, cacheHit: false };
}
