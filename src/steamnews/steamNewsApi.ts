// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Steam News API Client
// Licensed under MIT License

import {
  getGameConfig,
  type SteamNewsCategory,
  type SteamNewsResponse,
  type SteamNewsItem,
  type SteamNewsConfig,
} from './types.js';

export async function fetchSteamNews(configOrAppId: SteamNewsConfig | number): Promise<SteamNewsItem[]> {
  const config = typeof configOrAppId === 'number' ? getGameConfig(configOrAppId) : configOrAppId;
  const url = `https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${config.appId}&count=${config.maxNewsToCheck}`;
  
  try {
    const response = await fetch(url, {
      headers: { 'Accept': 'application/json' },
    });
    
    if (!response.ok) {
      throw new Error(`Steam API returned ${response.status}`);
    }
    
    const data = await response.json() as SteamNewsResponse;
    return data.appnews?.newsitems ?? [];
  } catch (error) {
    console.error('[STEAM NEWS] Failed to fetch news:', error);
    return [];
  }
}

export function classifySteamNews(item: SteamNewsItem): SteamNewsCategory {
  const isOfficial = item.feed_type === 1 || item.feedname === 'steam_community_announcements';
  if (!isOfficial) {
    return 'press';
  }

  const tags = (item.tags ?? []).map(t => t.toLowerCase());
  const title = item.title.toLowerCase();

  // Awards, merch, sales & vote requests
  if (
    tags.includes('steam_award_vote_request') ||
    /\b(?:vote for|steam awards?|free shipping|merch(?:andise)?|giveaway|sweepstakes|nominated)\b/.test(title) ||
    /\b(?:sale|discount)\b/.test(title)
  ) {
    return 'awards_promo';
  }

  // Hotfixes & bug fixes (check before generic patchnotes tag since hotfixes often carry both)
  if (
    /\b(?:hot[\s-]?fix(?:es)?|bug[\s-]?fix(?:es)?|bugfix)\b/.test(title) ||
    title.includes('хотфикс') ||
    title.includes('исправлени')
  ) {
    return 'hotfixes';
  }

  // Official updates, patch notes, changelogs & optimizations
  if (
    tags.includes('patchnotes') ||
    /\b(?:patch(?:\s+notes|\s+#?\d+)?|update|changelog|release\s+notes|maintenance|optimi[sz](?:ed|ation)|version\s+\d)\b/.test(title) ||
    /\bv?\d+\.\d+(?:\.\d+)?\b/.test(title)
  ) {
    return 'updates';
  }

  // All remaining official developer announcements (events, expansions, roadmaps, store notices)
  return 'announcements';
}

export function matchesNewsCategories(
  item: SteamNewsItem,
  categories: SteamNewsCategory[]
): boolean {
  if (categories.length === 0) return false;
  return categories.includes(classifySteamNews(item));
}

export function isUpdateNews(item: SteamNewsItem, config: SteamNewsConfig): boolean {
  const title = item.title.toLowerCase();
  const content = item.contents.toLowerCase();
  
  return config.updateKeywords.some(keyword => 
    title.includes(keyword.toLowerCase()) || 
    content.includes(keyword.toLowerCase())
  );
}

export function shouldExcludeNews(item: SteamNewsItem, config: SteamNewsConfig): boolean {
  const title = item.title.toLowerCase();
  
  if (title.includes('fair play announcement')) return true;
  if (title.includes('dev blog') && !title.includes('update')) return true;
  
  return false;
}

export function cleanSteamContent(content: string): string {
  return content
    .replace(/\[h1(?:\s[^\]]*)?\]/gi, '# ')
    .replace(/\[\/h1\]/gi, '\n')
    .replace(/\[h2(?:\s[^\]]*)?\]/gi, '## ')
    .replace(/\[\/h2\]/gi, '\n')
    .replace(/\[h3(?:\s[^\]]*)?\]/gi, '### ')
    .replace(/\[\/h3\]/gi, '\n')
    .replace(/\[p(?:\s[^\]]*)?\]/gi, '')
    .replace(/\[\/p\]/gi, '\n')
    .replace(/\[b\]/gi, '**')
    .replace(/\[\/b\]/gi, '**')
    .replace(/\[i\]/gi, '*')
    .replace(/\[\/i\]/gi, '*')
    .replace(/\[u\]/gi, '__')
    .replace(/\[\/u\]/gi, '__')
    .replace(/\[strike\]|\[\/strike\]/gi, '~~')
    .replace(/\[o?list(?:\s[^\]]*)?\]/gi, '')
    .replace(/\[\/o?list\]/gi, '\n')
    .replace(/\[\/\*\]/g, '')
    .replace(/\[\*\]/g, '• ')
    .replace(/\[quote(?:\s[^\]]*)?\]/gi, '> ')
    .replace(/\[\/quote\]/gi, '\n')
    .replace(/\[hr(?:\s[^\]]*)?\]\[\/hr\]/gi, '\n─────────────────────────────\n')
    .replace(/\[img(?:\s[^\]]*)?\]\[\/img\]/gi, '')
    .replace(/\[img\][^\[]*\[\/img\]/gi, '')
    .replace(/\[url=[^\]]*\]([^\[]*)\[\/url\]/gi, '$1')
    .replace(/\[dynamiclink(?:\s[^\]]*)?\]\[\/dynamiclink\]/gi, '')
    .replace(/\[table[^\]]*\][\s\S]*?\[\/table\]/gi, '[table omitted]')
    .replace(/\[\/?(?:tr|td|th)(?:\s[^\]]*)?\]/gi, '')
    .replace(/\{STEAM_CLAN_IMAGE\}[^\s]*/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function filterRaidZoneContent(content: string): string {
  const lines = content.split('\n');
  const filtered: string[] = [];
  let skipSection = false;
  
  for (const line of lines) {
    const lower = line.toLowerCase();
    
    // Skip RaidZone sections
    if (lower.includes('raidzone mode') || lower.includes('raidzone update') || 
        (lower.includes('raidzone') && (line.startsWith('## ') || line.startsWith('### ') || line.startsWith('**')))) {
      skipSection = true;
      continue;
    }
    
    // Skip Custom Server sections
    if (lower.includes('custom server') && (line.startsWith('## ') || line.startsWith('### ') || line.startsWith('**'))) {
      skipSection = true;
      continue;
    }
    
    // Exit skip mode when new major section starts (not raidzone/custom server)
    if (skipSection && (line.startsWith('## ') || line.startsWith('### '))) {
      if (!lower.includes('raidzone') && !lower.includes('custom server')) {
        skipSection = false;
      }
    }
    
    if (!skipSection) {
      filtered.push(line);
    }
  }
  
  return filtered.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
