// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - SSRF-Safe RSS / Atom / YouTube / Twitch Fetcher
// Licensed under MIT License

import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { isSafeExternalHttpUrl } from '../api/utils/validators.js';

export interface ParsedFeedItem {
  id: string;
  title: string;
  link: string;
  author: string | null;
  summary: string | null;
  thumbnail: string | null;
  publishedAt: string | null;
}

export interface TwitchLiveStream {
  id: string;
  userLogin: string;
  userName: string;
  gameName: string;
  title: string;
  viewerCount: number;
  startedAt: string;
  thumbnailUrl: string;
}

export interface TwitchGameCategory {
  id: string;
  name: string;
  boxArtUrl: string | null;
}

const MAX_FEED_BYTES = 256 * 1024;
const MAX_YOUTUBE_HTML_BYTES = 2 * 1024 * 1024;
const YOUTUBE_CONSENT_COOKIE = 'CONSENT=YES+cb; SOCS=CAI';
const twitchTokenCache = new Map<string, { token: string; expiresAt: number }>();

function isYouTubeHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'youtube.com' || host.endsWith('.youtube.com');
}

function isPrivateIpAddress(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, '').toLowerCase();
  const ver = isIP(clean);
  if (ver === 4) {
    const p = clean.split('.').map(Number);
    if (p[0] === 0 || p[0] === 10 || p[0] === 127) return true;
    if (p[0] === 169 && p[1] === 254) return true;
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
    if (p[0] === 192 && p[1] === 168) return true;
    if (p[0] === 100 && p[1] >= 64 && p[1] <= 127) return true;
  }
  if (ver === 6) {
    if (
      clean === '::1' ||
      clean === '::' ||
      clean.startsWith('fe80:') ||
      clean.startsWith('fc') ||
      clean.startsWith('fd') ||
      clean.startsWith('::ffff:127.') ||
      clean.startsWith('::ffff:10.') ||
      clean.startsWith('::ffff:192.168.') ||
      clean.startsWith('::ffff:169.254.')
    ) {
      return true;
    }
  }
  return false;
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  if (!isSafeExternalHttpUrl(rawUrl)) {
    throw new Error('URL must be a valid public http(s) URL');
  }
  const url = new URL(rawUrl);
  if (isIP(url.hostname)) {
    if (isPrivateIpAddress(url.hostname)) {
      throw new Error('Target IP is private or reserved');
    }
    return url;
  }
  const records = await lookup(url.hostname, { all: true });
  if (!records.length || records.some(r => isPrivateIpAddress(r.address))) {
    throw new Error('Hostname resolved to a private or reserved IP address');
  }
  return url;
}

export async function safeFetchText(rawUrl: string, maxRedirects = 3): Promise<string> {
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    await assertSafePublicUrl(currentUrl);
    const resp = await fetch(currentUrl, {
      method: 'GET',
      headers: {
        'User-Agent': 'OnceButler/1.5 (+https://oncebutler.murr.li)',
        'Accept': 'application/atom+xml, application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.5',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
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
      throw new Error(`HTTP ${resp.status} ${resp.statusText}`);
    }

    const reader = resp.body?.getReader();
    if (!reader) return await resp.text();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > MAX_FEED_BYTES) {
          await reader.cancel().catch(() => {});
          break;
        }
        chunks.push(value);
      }
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  throw new Error('Exceeded max redirects');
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

async function fetchYouTubeChannelId(rawUrl: string, maxRedirects = 5): Promise<string | null> {
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const parsed = await assertSafePublicUrl(currentUrl);
    if (!isYouTubeHost(parsed.hostname)) {
      throw new Error('YouTube redirect left youtube.com domain');
    }

    const resp = await fetch(currentUrl, {
      method: 'GET',
      headers: {
        'User-Agent': 'OnceButler/1.5 (+https://oncebutler.murr.li)',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5',
        'Accept-Language': 'en-US,en;q=0.9',
        'Cookie': YOUTUBE_CONSENT_COOKIE,
      },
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
      throw new Error(`HTTP ${resp.status} ${resp.statusText}`);
    }

    const reader = resp.body?.getReader();
    if (!reader) {
      return extractYouTubeChannelIdFromHtml(await resp.text());
    }

    const decoder = new TextDecoder('utf-8');
    let total = 0;
    let tail = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        const window = tail + decoder.decode(value, { stream: true });
        const found = extractYouTubeChannelIdFromHtml(window);
        if (found) {
          await reader.cancel().catch(() => {});
          return found;
        }
        if (total >= MAX_YOUTUBE_HTML_BYTES) {
          await reader.cancel().catch(() => {});
          break;
        }
        tail = window.length > 512 ? window.slice(-512) : window;
      }
    }
    const finalText = tail + decoder.decode();
    return extractYouTubeChannelIdFromHtml(finalText);
  }
  throw new Error('Exceeded max redirects');
}

function decodeXml(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, tag: string): string | null {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = block.match(re);
  return m ? decodeXml(m[1]) : null;
}

function extractAttr(block: string, tag: string, attr: string): string | null {
  const re = new RegExp(`<${tag}\\s[^>]*${attr}=["']([^"']+)["']`, 'i');
  const m = block.match(re);
  return m ? m[1].trim() : null;
}

export function parseRssOrAtomItems(xml: string, limit = 10): ParsedFeedItem[] {
  const items: ParsedFeedItem[] = [];
  const isAtom = /<entry[\s>]/i.test(xml);
  const blockRegex = isAtom ? /<entry[\s>][\s\S]*?<\/entry>/gi : /<item[\s>][\s\S]*?<\/item>/gi;
  const blocks = xml.match(blockRegex) ?? [];

  for (const block of blocks.slice(0, limit)) {
    const title = extractTag(block, 'title') || 'Update';
    const link =
      extractAttr(block, 'link', 'href') ||
      extractTag(block, 'link') ||
      '';
    const id =
      extractTag(block, 'yt:videoId') ||
      extractTag(block, 'id') ||
      extractTag(block, 'guid') ||
      link ||
      title;
    const author =
      extractTag(block, 'name') ||
      extractTag(block, 'author') ||
      extractTag(block, 'dc:creator') ||
      null;
    const summaryRaw =
      extractTag(block, 'media:description') ||
      extractTag(block, 'summary') ||
      extractTag(block, 'description') ||
      extractTag(block, 'content') ||
      null;
    const summary = summaryRaw ? summaryRaw.slice(0, 280) : null;
    const thumbnail =
      extractAttr(block, 'media:thumbnail', 'url') ||
      extractAttr(block, 'media:content', 'url') ||
      extractAttr(block, 'enclosure', 'url') ||
      null;
    const publishedAt =
      extractTag(block, 'published') ||
      extractTag(block, 'updated') ||
      extractTag(block, 'pubDate') ||
      null;

    if (!id) continue;
    items.push({ id, title, link, author, summary, thumbnail, publishedAt });
  }

  return items;
}

export async function resolveYouTubeChannelFeedUrl(sourceInput: string): Promise<{ channelId: string; feedUrl: string }> {
  const trimmed = sourceInput.trim();
  const ucDirect = trimmed.match(/(?:youtube\.com\/channel\/|channel_id=)(UC[a-zA-Z0-9_-]{20,30})|^(UC[a-zA-Z0-9_-]{20,30})$/);
  if (ucDirect) {
    const channelId = ucDirect[1] || ucDirect[2];
    return { channelId, feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}` };
  }

  // Attempt handle resolution from public YouTube page (@handle or URL)
  let targetUrl: string;
  if (/^https?:\/\//i.test(trimmed)) {
    targetUrl = trimmed;
  } else if (/^(?:www\.|m\.)?youtube\.com\//i.test(trimmed)) {
    targetUrl = `https://${trimmed}`;
  } else {
    targetUrl = `https://www.youtube.com/${trimmed.startsWith('@') ? trimmed : `@${trimmed}`}`;
  }

  const parsed = await assertSafePublicUrl(targetUrl);
  if (!isYouTubeHost(parsed.hostname)) {
    throw new Error('YouTube source must be a channel ID (UC...) or youtube.com URL');
  }
  const channelId = await fetchYouTubeChannelId(targetUrl, 5);
  if (!channelId) {
    throw new Error('Could not resolve YouTube channel ID; please provide the UC... channel ID directly.');
  }
  return { channelId, feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}` };
}

async function getTwitchAppToken(clientId: string, clientSecret: string): Promise<string> {
  const cacheKey = `${clientId}:${clientSecret}`;
  let cached = twitchTokenCache.get(cacheKey);
  if (!cached || Date.now() >= cached.expiresAt - 60_000) {
    const tokenResp = await fetch('https://id.twitch.tv/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'client_credentials',
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!tokenResp.ok) {
      throw new Error(`Twitch OAuth error: HTTP ${tokenResp.status}`);
    }
    const tokenData = await tokenResp.json() as { access_token: string; expires_in: number };
    cached = {
      token: tokenData.access_token,
      expiresAt: Date.now() + (tokenData.expires_in || 3600) * 1000,
    };
    twitchTokenCache.set(cacheKey, cached);
  }
  return cached.token;
}

export async function searchTwitchCategories(
  clientId: string,
  clientSecret: string,
  query: string,
  limit = 12
): Promise<TwitchGameCategory[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];
  const cacheKey = `${clientId}:${clientSecret}`;
  const token = await getTwitchAppToken(clientId, clientSecret);
  const params = new URLSearchParams({
    query: cleanQuery,
    first: String(Math.min(20, Math.max(1, limit))),
  });
  const resp = await fetch(`https://api.twitch.tv/helix/search/categories?${params.toString()}`, {
    headers: {
      'Client-ID': clientId,
      'Authorization': `Bearer ${token}`,
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!resp.ok) {
    if (resp.status === 401) twitchTokenCache.delete(cacheKey);
    throw new Error(`Twitch Helix category search HTTP ${resp.status}`);
  }
  const body = await resp.json() as { data?: Array<{ id?: string; name?: string; box_art_url?: string }> };
  return (body.data ?? [])
    .filter(item => item.name && item.id)
    .map(item => ({
      id: String(item.id),
      name: String(item.name),
      boxArtUrl: item.box_art_url
        ? String(item.box_art_url).replace('{width}', '52').replace('{height}', '72')
        : null,
    }));
}

export async function fetchTwitchLiveStreams(
  clientId: string,
  clientSecret: string,
  logins: string[]
): Promise<Map<string, TwitchLiveStream>> {
  const result = new Map<string, TwitchLiveStream>();
  const cleanLogins = logins.map(l => l.trim().toLowerCase()).filter(Boolean);
  if (cleanLogins.length === 0) return result;

  const cacheKey = `${clientId}:${clientSecret}`;
  const token = await getTwitchAppToken(clientId, clientSecret);

  for (let i = 0; i < cleanLogins.length; i += 100) {
    const batch = cleanLogins.slice(i, i + 100);
    const params = new URLSearchParams();
    for (const login of batch) params.append('user_login', login);

    const resp = await fetch(`https://api.twitch.tv/helix/streams?${params.toString()}`, {
      headers: {
        'Client-ID': clientId,
        'Authorization': `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) {
      if (resp.status === 401) twitchTokenCache.delete(cacheKey);
      throw new Error(`Twitch Helix HTTP ${resp.status}`);
    }
    const body = await resp.json() as { data: any[] };
    for (const item of body.data ?? []) {
      const login = String(item.user_login || '').toLowerCase();
      if (!login) continue;
      result.set(login, {
        id: String(item.id),
        userLogin: login,
        userName: String(item.user_name || login),
        gameName: String(item.game_name || 'Just Chatting'),
        title: String(item.title || 'Live Stream'),
        viewerCount: Number(item.viewer_count || 0),
        startedAt: String(item.started_at || ''),
        thumbnailUrl: String(item.thumbnail_url || '')
          .replace('{width}', '640')
          .replace('{height}', '360'),
      });
    }
  }

  return result;
}
