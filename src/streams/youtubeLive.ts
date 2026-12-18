// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - YouTube Channel Resolver & Live Stream Detector
// Licensed under MIT License

import { assertSafePublicUrl } from './feedParser.js';

export interface YouTubeLiveStream {
  id: string;
  channelId: string;
  channelName: string;
  title: string;
  viewerCount: number;
  thumbnailUrl: string;
  url: string;
}

export interface ResolvedYouTubeChannel {
  channelId: string;
  feedUrl: string;
  title?: string | null;
  handle?: string | null;
}

const MAX_YOUTUBE_HTML_BYTES = 2 * 1024 * 1024;
const MAX_YOUTUBE_LIVE_BYTES = 2560 * 1024; // 2.5 MB cap for /live page
const YOUTUBE_CONSENT_COOKIE = 'CONSENT=YES+cb; SOCS=CAI';
const YOUTUBE_HEADERS = {
  'User-Agent': 'OnceButler/1.5 (+https://oncebutler.murr.li)',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5',
  'Accept-Language': 'en-US,en;q=0.9',
  'Cookie': YOUTUBE_CONSENT_COOKIE,
};

function isYouTubeHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'youtube.com' || host.endsWith('.youtube.com');
}

function decodeJsonString(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    return JSON.parse(`"${raw}"`);
  } catch {
    return raw.replace(/\\"/g, '"').replace(/\\u0026/g, '&');
  }
}

export function extractYouTubeChannelIdFromHtml(html: string): string | null {
  const patterns = [
    /rel=["']canonical["']\s+href=["']https?:\/\/(?:www\.)?youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{20,30})["']/i,
    /feeds\/videos\.xml\?channel_id=(UC[a-zA-Z0-9_-]{20,30})/i,
    /itemprop=["']channelId["']\s+content=["'](UC[a-zA-Z0-9_-]{20,30})["']/i,
    /"externalId"\s*:\s*"(UC[a-zA-Z0-9_-]{20,30})"/,
  ];
  for (const re of patterns) {
    const match = html.match(re);
    if (match) return match[1];
  }
  return null;
}

export function extractYouTubeChannelFromSearchHtml(
  html: string
): { channelId: string; title: string | null; handle: string | null } | null {
  const m = html.match(/"channelRenderer":\{"channelId":"(UC[a-zA-Z0-9_-]{20,30})","title":\{"simpleText":"((?:\\.|[^"\\])+)"/);
  if (!m) return null;
  const slice = html.slice(m.index ?? 0, (m.index ?? 0) + 2000);
  const handleMatch = slice.match(/"canonicalBaseUrl":"(\/@[^"]+)"/);
  return {
    channelId: m[1],
    title: decodeJsonString(m[2]),
    handle: handleMatch ? handleMatch[1].slice(1) : null,
  };
}

export function extractYouTubeLiveStreamFromHtml(
  html: string,
  channelId: string,
  fallbackName: string
): YouTubeLiveStream | null {
  // Reject upcoming scheduled streams (waiting room)
  const videoDetailsMatch = html.match(/"videoDetails":\{[\s\S]{0,3000}?"isLiveContent":(?:true|false)\}/);
  const videoDetailsBlock = videoDetailsMatch?.[0] ?? '';

  const viewCountMatch = html.match(/"videoViewCountRenderer":\{[\s\S]{0,350}?\}\}/);
  const viewCountBlock = viewCountMatch?.[0] ?? '';

  const isLiveFromDetails = /"isLive"\s*:\s*true/.test(videoDetailsBlock) && !/"isUpcoming"\s*:\s*true/.test(videoDetailsBlock);
  const isLiveFromRenderer =
    /"isLive"\s*:\s*true/.test(viewCountBlock) ||
    /"videoViewCountRenderer":\{[\s\S]{0,250}"isLive"\s*:\s*true/.test(html);

  if (!isLiveFromDetails && !isLiveFromRenderer) {
    return null;
  }

  // Also guard against upcoming waiting-room flags right inside microformat/videoDetails
  if (!isLiveFromDetails && /"isUpcoming"\s*:\s*true/.test(videoDetailsBlock)) {
    return null;
  }

  // Extract videoId (supports both standard videoDetails and VPS LOGIN_REQUIRED ytInitialData)
  const videoId =
    html.match(/"currentVideoEndpoint":\{[\s\S]{0,250}"url":"\/watch\?v=([a-zA-Z0-9_-]{11})"/)?.[1] ||
    videoDetailsBlock.match(/"videoId"\s*:\s*"([a-zA-Z0-9_-]{11})"/)?.[1] ||
    html.match(/rel=["']canonical["']\s+href=["']https?:\/\/(?:www\.)?youtube\.com\/watch\?v=([a-zA-Z0-9_-]{11})["']/i)?.[1];

  if (!videoId) return null;

  const titleRaw =
    html.match(/"videoPrimaryInfoRenderer":\{"title":\{"runs":\[\{"text":"((?:\\.|[^"\\])+)"/)?.[1] ||
    videoDetailsBlock.match(/"title"\s*:\s*"((?:\\.|[^"\\])+)"/)?.[1] ||
    undefined;

  const authorRaw =
    videoDetailsBlock.match(/"author"\s*:\s*"((?:\\.|[^"\\])+)"/)?.[1] ||
    html.match(/"videoOwnerRenderer":\{[\s\S]{0,400}"title":\{"runs":\[\{"text":"((?:\\.|[^"\\])+)"/)?.[1] ||
    undefined;

  const viewerStr =
    html.match(/"videoViewCountRenderer":\{[\s\S]{0,350}"originalViewCount"\s*:\s*"(\d+)"/)?.[1] ||
    html.match(/"originalViewCount"\s*:\s*"(\d+)"/)?.[1] ||
    '0';

  return {
    id: videoId,
    channelId,
    channelName: decodeJsonString(authorRaw) || fallbackName,
    title: decodeJsonString(titleRaw) || 'Live Stream',
    viewerCount: Number.parseInt(viewerStr, 10) || 0,
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    url: `https://www.youtube.com/watch?v=${videoId}`,
  };
}

async function fetchYouTubeHtmlWithRedirects(
  rawUrl: string,
  opts: {
    maxRedirects?: number;
    maxBytes?: number;
    stopMatch?: (window: string) => boolean;
  } = {}
): Promise<{ status: number; body: string }> {
  const maxRedirects = opts.maxRedirects ?? 5;
  const maxBytes = opts.maxBytes ?? MAX_YOUTUBE_HTML_BYTES;
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const parsed = await assertSafePublicUrl(currentUrl);
    if (!isYouTubeHost(parsed.hostname)) {
      throw new Error('YouTube redirect left youtube.com domain');
    }

    const resp = await fetch(currentUrl, {
      method: 'GET',
      headers: YOUTUBE_HEADERS,
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
    });

    if (resp.status >= 300 && resp.status < 400) {
      await resp.body?.cancel().catch(() => {});
      const location = resp.headers.get('location');
      if (!location || hop === maxRedirects) {
        throw new Error(`Too many or empty redirects (${resp.status})`);
      }
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }

    if (!resp.ok) {
      await resp.body?.cancel().catch(() => {});
      return { status: resp.status, body: '' };
    }

    const reader = resp.body?.getReader();
    if (!reader) {
      return { status: resp.status, body: await resp.text() };
    }

    const decoder = new TextDecoder('utf-8');
    const chunks: string[] = [];
    let total = 0;
    let tail = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        const text = decoder.decode(value, { stream: true });
        if (opts.stopMatch) {
          const window = tail + text;
          if (opts.stopMatch(window)) {
            await reader.cancel().catch(() => {});
            return { status: resp.status, body: window };
          }
          tail = window.length > 512 ? window.slice(-512) : window;
        } else {
          chunks.push(text);
        }
        if (total >= maxBytes) {
          await reader.cancel().catch(() => {});
          break;
        }
      }
    }
    const finalChunk = decoder.decode();
    return {
      status: resp.status,
      body: opts.stopMatch ? (tail + finalChunk) : (chunks.join('') + finalChunk),
    };
  }
  throw new Error('Exceeded max redirects');
}

export async function searchYouTubeChannel(
  query: string
): Promise<{ channelId: string; title: string | null; handle: string | null } | null> {
  const clean = query.trim();
  if (!clean) return null;
  const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(clean)}&sp=EgIQAg%3D%3D`;
  let found: { channelId: string; title: string | null; handle: string | null } | null = null;
  const res = await fetchYouTubeHtmlWithRedirects(searchUrl, {
    maxRedirects: 5,
    maxBytes: MAX_YOUTUBE_HTML_BYTES,
    stopMatch: (window) => {
      found = extractYouTubeChannelFromSearchHtml(window);
      return Boolean(found);
    },
  });
  if (res.status >= 400) {
    throw new Error(`HTTP ${res.status} while searching YouTube channel`);
  }
  return found ?? extractYouTubeChannelFromSearchHtml(res.body);
}

export async function resolveYouTubeChannelFeedUrl(sourceInput: string): Promise<ResolvedYouTubeChannel> {
  const trimmed = sourceInput.trim();
  const ucDirect = trimmed.match(/(?:youtube\.com\/channel\/|channel_id=)(UC[a-zA-Z0-9_-]{20,30})|^(UC[a-zA-Z0-9_-]{20,30})$/);
  if (ucDirect) {
    const channelId = ucDirect[1] || ucDirect[2];
    return { channelId, feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}` };
  }

  const isUrl = /^https?:\/\//i.test(trimmed) || /^(?:www\.|m\.)?youtube\.com\//i.test(trimmed);

  // Plain display names with spaces (e.g. "IXBT Games") go straight to channel search
  if (!isUrl && /\s/.test(trimmed)) {
    const found = await searchYouTubeChannel(trimmed);
    if (!found) {
      throw new Error(`Could not find YouTube channel "${trimmed}". Try @handle, URL, or UC... channel ID.`);
    }
    return {
      channelId: found.channelId,
      feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${found.channelId}`,
      title: found.title,
      handle: found.handle,
    };
  }

  const targetUrl = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : isUrl
      ? `https://${trimmed}`
      : `https://www.youtube.com/${trimmed.startsWith('@') ? trimmed : `@${trimmed}`}`;

  const parsed = await assertSafePublicUrl(targetUrl);
  if (!isYouTubeHost(parsed.hostname)) {
    throw new Error('YouTube source must be a channel ID (UC...) or youtube.com URL');
  }

  let matchedId: string | null = null;
  const res = await fetchYouTubeHtmlWithRedirects(targetUrl, {
    maxRedirects: 5,
    maxBytes: MAX_YOUTUBE_HTML_BYTES,
    stopMatch: (window) => {
      matchedId = extractYouTubeChannelIdFromHtml(window);
      return Boolean(matchedId);
    },
  });

  if (res.status === 404 && !isUrl) {
    const found = await searchYouTubeChannel(trimmed.replace(/^@/, ''));
    if (found) {
      return {
        channelId: found.channelId,
        feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${found.channelId}`,
        title: found.title,
        handle: found.handle,
      };
    }
  }

  if (res.status >= 400) {
    throw new Error(`HTTP ${res.status} (YouTube channel not found). Try @handle, URL, or UC... channel ID.`);
  }

  const channelId = matchedId ?? extractYouTubeChannelIdFromHtml(res.body);
  if (!channelId) {
    throw new Error('Could not resolve YouTube channel ID; please provide the UC... channel ID directly.');
  }
  return { channelId, feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}` };
}

export async function fetchYouTubeLiveStream(
  channelId: string,
  fallbackName: string
): Promise<YouTubeLiveStream | null> {
  const liveUrl = `https://www.youtube.com/channel/${encodeURIComponent(channelId)}/live`;
  const res = await fetchYouTubeHtmlWithRedirects(liveUrl, {
    maxRedirects: 5,
    maxBytes: MAX_YOUTUBE_LIVE_BYTES,
  });
  if (res.status >= 400) {
    throw new Error(`YouTube live check HTTP ${res.status}`);
  }
  return extractYouTubeLiveStreamFromHtml(res.body, channelId, fallbackName);
}
