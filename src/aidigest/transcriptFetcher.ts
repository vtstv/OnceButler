// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler - Native Node YouTube Transcript & Safe Article Text Extractor
// Licensed under MIT License

import { safeFetchText } from '../streams/feedParser.js';

export interface YouTubeCaptionTrack {
  baseUrl: string;
  languageCode: string;
  kind?: string;
  name?: { simpleText?: string };
}

export interface YouTubeVideoMetaAndTranscript {
  videoId: string;
  title: string;
  durationSec: number;
  isLiveNow: boolean;
  wasLive: boolean;
  blockedByBotCheck: boolean;
  languageCode: string | null;
  transcriptText: string | null;
  description: string | null;
}

const PREFERRED_LANGS = ['en', 'ru', 'de', 'zh-Hans', 'zh-Hant', 'zh', 'es', 'fr', 'ja', 'ko'];

function extractJsonObject(text: string, marker: string): Record<string, any> | null {
  const idx = text.indexOf(marker);
  if (idx === -1) return null;
  const start = text.indexOf('{', idx + marker.length);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => {
      const code = Number.parseInt(h, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

function pickBestCaptionTrack(tracks: YouTubeCaptionTrack[], preferredLang?: string): YouTubeCaptionTrack | null {
  if (!tracks.length) return null;
  const order = preferredLang && preferredLang !== 'auto'
    ? [preferredLang, ...PREFERRED_LANGS.filter(l => l !== preferredLang)]
    : PREFERRED_LANGS;

  for (const lang of order) {
    const manual = tracks.find(t => t.languageCode === lang && t.kind !== 'asr');
    if (manual) return manual;
    const auto = tracks.find(t => t.languageCode === lang);
    if (auto) return auto;
    const prefix = tracks.find(t => t.languageCode.toLowerCase().startsWith(lang.toLowerCase().split('-')[0]));
    if (prefix) return prefix;
  }
  return tracks[0];
}

export function parseCaptionBodyToPlainText(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // JSON3 format
  if (trimmed.startsWith('{')) {
    try {
      const data = JSON.parse(trimmed) as { events?: Array<{ segs?: Array<{ utf8?: string }> }> };
      const parts: string[] = [];
      for (const ev of data.events ?? []) {
        if (!ev.segs) continue;
        const line = ev.segs.map(s => s.utf8 ?? '').join('').replace(/\n/g, ' ').trim();
        if (line && line !== ' ') parts.push(line);
      }
      return parts.join(' ').replace(/\s+/g, ' ').trim();
    } catch {
      // fall through to XML
    }
  }

  // XML timedtext format (<text>...</text> or <p>...</p>)
  const matches = trimmed.match(/<(?:text|p)\b[^>]*>([\s\S]*?)<\/(?:text|p)>/gi) ?? [];
  const parts: string[] = [];
  for (const block of matches) {
    const inner = block
      .replace(/^<(?:text|p)\b[^>]*>/i, '')
      .replace(/<\/(?:text|p)>$/i, '')
      .replace(/<[^>]+>/g, ' ');
    const decoded = decodeHtmlEntities(inner).replace(/\s+/g, ' ').trim();
    if (decoded) parts.push(decoded);
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export function extractYouTubeVideoId(urlOrId: string): string | null {
  const trimmed = urlOrId.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) return trimmed;
  const match = trimmed.match(/(?:v=|youtu\.be\/|\/live\/|\/shorts\/|\/embed\/)([A-Za-z0-9_-]{11})/);
  return match ? match[1] : null;
}

export async function fetchYouTubeVideoMetaAndTranscript(
  videoId: string,
  options: { preferredLang?: string; maxChars?: number } = {}
): Promise<YouTubeVideoMetaAndTranscript> {
  const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=en`;
  let html = '';
  try {
    html = await safeFetchText(watchUrl, 3);
  } catch {
    const resp = await fetch(watchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9,ru;q=0.8',
      },
      signal: AbortSignal.timeout(10000),
    });
    if (resp.ok) html = await resp.text();
  }

  let player = extractJsonObject(html, 'ytInitialPlayerResponse =')
    ?? extractJsonObject(html, 'var ytInitialPlayerResponse =');

  // If watch page did not expose captionTracks, fallback to Android InnerTube player endpoint
  let tracks: YouTubeCaptionTrack[] =
    player?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  let blockedByBotCheck =
    html.includes('Sign in to confirm') ||
    (html.includes('LOGIN_REQUIRED') && !tracks.length) ||
    player?.playabilityStatus?.status === 'LOGIN_REQUIRED';

  if (!tracks.length) {
    try {
      const apiResp = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip',
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'ANDROID',
              clientVersion: '20.10.38',
              androidSdkVersion: 34,
              hl: 'en',
              gl: 'US',
            },
          },
          videoId,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (apiResp.ok) {
        const inner = (await apiResp.json()) as Record<string, any>;
        if (!player) player = inner;
        if (inner?.playabilityStatus?.status === 'LOGIN_REQUIRED') {
          blockedByBotCheck = true;
        }
        tracks = inner?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
      }
    } catch {
      // Ignore fallback errors; caller can switch to Gemini Video URL or report error
    }
  }

  const videoDetails = player?.videoDetails ?? {};
  const micro = player?.microformat?.playerMicroformatRenderer ?? {};
  const liveBroadcast = micro?.liveBroadcastDetails ?? {};

  const title = String(videoDetails.title ?? '').trim();
  const durationSec = Math.max(0, Number.parseInt(String(videoDetails.lengthSeconds ?? '0'), 10) || 0);
  const isLiveNow = Boolean(videoDetails.isLive || (liveBroadcast.isLiveNow === true));
  const wasLive = Boolean(videoDetails.isLiveContent || liveBroadcast.startTimestamp);
  const description = typeof videoDetails.shortDescription === 'string'
    ? videoDetails.shortDescription.trim().slice(0, 4000)
    : null;

  let transcriptText: string | null = null;
  let languageCode: string | null = null;

  if (Array.isArray(tracks) && tracks.length > 0 && !isLiveNow) {
    const chosen = pickBestCaptionTrack(tracks, options.preferredLang);
    if (chosen?.baseUrl) {
      languageCode = chosen.languageCode;
      const trackUrl = chosen.baseUrl.includes('fmt=') ? chosen.baseUrl : `${chosen.baseUrl}&fmt=json3`;
      try {
        const trackResp = await fetch(trackUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
          signal: AbortSignal.timeout(10000),
        });
        if (trackResp.ok) {
          const raw = await trackResp.text();
          const plain = parseCaptionBodyToPlainText(raw);
          if (plain) {
            const cap = options.maxChars ?? 24000;
            transcriptText = plain.length > cap ? truncateAtWord(plain, cap) : plain;
          }
        }
      } catch {
        transcriptText = null;
      }
    }
  }

  return {
    videoId,
    title,
    durationSec,
    isLiveNow,
    wasLive,
    blockedByBotCheck,
    languageCode,
    transcriptText,
    description,
  };
}

export function truncateAtWord(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const slice = text.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(' ');
  return (lastSpace > maxChars * 0.7 ? slice.slice(0, lastSpace) : slice).trim();
}

export function stripHtmlToText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

export async function fetchArticleTextSafe(url: string, maxChars: number): Promise<string | null> {
  if (!url) return null;
  try {
    const html = await safeFetchText(url, 3);
    // Prefer <article> or <main> content if available to avoid navigation boilerplate
    const articleMatch = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)
      ?? html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
    const body = stripHtmlToText(articleMatch ? articleMatch[1] : html);
    if (!body) return null;
    return truncateAtWord(body, maxChars);
  } catch {
    return null;
  }
}
