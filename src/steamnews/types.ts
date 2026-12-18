// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Steam News Types
// Licensed under MIT License

export interface SteamNewsItem {
  gid: string;
  title: string;
  url: string;
  is_external_url: boolean;
  author: string;
  contents: string;
  feedlabel: string;
  date: number;
  feedname: string;
  feed_type: number;
  appid: number;
  tags?: string[];
}

export interface SteamNewsResponse {
  appnews: {
    appid: number;
    newsitems: SteamNewsItem[];
    count: number;
  };
}

export interface ProcessedNews {
  gid: string;
  guildId: string;
  title: string;
  processedAt: number;
  postedChannelIds: string[];
}

export interface SteamNewsConfig {
  appId: number;
  checkIntervalMinutes: number;
  maxNewsToCheck: number;
  excludePatterns: string[];
  updateKeywords: string[];
}

export type SteamNewsCategory =
  | 'updates'
  | 'hotfixes'
  | 'announcements'
  | 'awards_promo'
  | 'press';

export const ALL_STEAM_NEWS_CATEGORIES: SteamNewsCategory[] = [
  'updates',
  'hotfixes',
  'announcements',
  'awards_promo',
  'press',
];

export const DEFAULT_STEAM_NEWS_CATEGORIES: SteamNewsCategory[] = [
  'updates',
  'hotfixes',
];

export function normalizeSteamNewsCategories(raw: unknown): SteamNewsCategory[] {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [...DEFAULT_STEAM_NEWS_CATEGORIES];
    try {
      list = JSON.parse(trimmed);
    } catch {
      return [...DEFAULT_STEAM_NEWS_CATEGORIES];
    }
  }
  if (!Array.isArray(list)) {
    return [...DEFAULT_STEAM_NEWS_CATEGORIES];
  }
  const valid = new Set<SteamNewsCategory>(ALL_STEAM_NEWS_CATEGORIES);
  const filtered = Array.from(
    new Set(list.filter((v): v is SteamNewsCategory => typeof v === 'string' && valid.has(v as SteamNewsCategory)))
  );
  return filtered.length > 0 ? filtered : [...DEFAULT_STEAM_NEWS_CATEGORIES];
}

export const ONCE_HUMAN_CONFIG: SteamNewsConfig = {
  appId: 2139460,
  checkIntervalMinutes: 60,
  maxNewsToCheck: 10,
  excludePatterns: [
    'RaidZone Mode',
    'RaidZone',
    'Fair Play Announcement',
  ],
  updateKeywords: [
    'Update',
    'Version',
    'Patch',
    'Maintenance',
    'Content',
    'Feature',
    'Bug Fix',
    'Hotfix',
  ],
};

export function getGameConfig(appId: number): SteamNewsConfig {
  if (appId === 2139460) return ONCE_HUMAN_CONFIG;
  return {
    appId,
    checkIntervalMinutes: 60,
    maxNewsToCheck: 10,
    excludePatterns: ['fair play announcement'],
    updateKeywords: [
      'Update',
      'Version',
      'Patch',
      'Maintenance',
      'Content',
      'Feature',
      'Bug Fix',
      'Hotfix',
      'Changelog',
      'Release',
      'Notes',
    ],
  };
}

