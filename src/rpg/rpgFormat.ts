// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - RPG Formatting & Locale Helpers
// Licensed under MIT License

import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import { resolveModuleLocale, t, type Locale } from '../utils/i18n.js';

export function resolveEconomyLocale(
  settings: GuildSettings,
  guildPreferredLocale?: string | null
): Locale {
  return resolveModuleLocale({
    moduleLocale: settings.economyLanguage,
    serverLocale: settings.language,
    guildPreferredLocale,
    hintTexts: [settings.economyHubTitle, settings.economyHubDescription],
  });
}

/** Ensures a target Discord channel is never the persistent RPG hub channel. */
export function resolveNonHubChannelId(
  candidateChannelId: string | null | undefined,
  hubChannelId: string | null | undefined
): string | null {
  if (!candidateChannelId) return null;
  if (hubChannelId && candidateChannelId === hubChannelId) return null;
  return candidateChannelId;
}

/** Returns the dedicated challenge channel ID (duels & MP invites), or null if unset or equal to hub. */
export function resolveChallengeChannelId(
  settings: Pick<GuildSettings, 'economyChallengeChannelId' | 'economyHubChannelId'>
): string | null {
  return resolveNonHubChannelId(settings.economyChallengeChannelId, settings.economyHubChannelId);
}

const DISCORD_CUSTOM_EMOJI_RE = /^<a?:[a-zA-Z0-9_]+:\d{17,20}>$/;

export function getCurrencyEmoji(settings: GuildSettings): string {
  const emoji = (settings.economyCurrencyEmoji ?? '').trim();
  return emoji || '🪙';
}

/** Plain-text safe currency label for Discord button labels / embed footers (cannot render custom <:name:id> syntax). */
export function getPlainCurrencyLabel(settings: GuildSettings): string {
  const emoji = (settings.economyCurrencyEmoji ?? '').trim();
  if (!emoji) return '🪙';
  if (DISCORD_CUSTOM_EMOJI_RE.test(emoji) || /^\d{17,20}$/.test(emoji)) {
    return getCurrencyName(settings);
  }
  return emoji;
}

export function getCurrencyName(settings: GuildSettings): string {
  const name = (settings.economyCurrencyName ?? '').trim();
  return name || 'coins';
}

export function formatMoney(amount: number, settings: GuildSettings, includeName = false): string {
  const num = Math.round(amount).toLocaleString();
  const emoji = getCurrencyEmoji(settings);
  if (!includeName) return `${num} ${emoji}`;
  return `${num} ${emoji} ${getCurrencyName(settings)}`;
}

export function parseEmbedColor(hex: string | null | undefined, fallback = 0xF1C40F): number {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex.trim())) return fallback;
  return parseInt(hex.trim().slice(1), 16);
}

export function formatRelativeTimestamp(targetMs: number): string {
  return `<t:${Math.ceil(targetMs / 1000)}:R>`;
}

export interface EconomyTextPack {
  en: string;
  ru: string;
  de: string;
}

export function pickText(locale: Locale, pack: EconomyTextPack, vars?: Record<string, string | number>): string {
  let text = pack[locale] ?? pack.en;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return text;
}

export function buildLocaleRecord(key: string): Record<Locale, string> {
  return {
    en: t('en', key),
    ru: t('ru', key),
    de: t('de', key),
  };
}

export function tRpg(locale: Locale, key: string, vars?: Record<string, string | number>): string {
  const replacements: Record<string, string> | undefined = vars
    ? Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, String(v)]))
    : undefined;
  return t(locale, key, replacements);
}

const LEADING_EMOJI_RE = /^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*\s*)/u;

export function localizeRpgItemName(rawName: string, locale: Locale): string {
  const match = rawName.match(LEADING_EMOJI_RE);
  const emoji = match ? match[1] : '';
  const base = (match ? rawName.slice(match[1].length) : rawName).trim();
  const slug = base.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const key = `rpg.item.${slug}.name`;
  const translated = t(locale, key);
  if (translated === key) return rawName;
  return `${emoji}${translated}`;
}

export type RpgAvatarMode = 'discord' | 'class';

export function getRpgClassArtUrl(
  rpgClass: 'none' | 'warrior' | 'rogue' | 'mage' | 'guardian',
  rpgGender: 'male' | 'female' = 'male'
): string {
  const key = rpgClass === 'none' ? 'warrior' : rpgClass;
  const suffix = rpgGender === 'female' ? '_female' : '';
  const base = (process.env.RPG_ART_BASE_URL || 'https://rpg.murr.li/art').replace(/\/+$/, '');
  return `${base}/class_${key}${suffix}.webp`;
}

export function resolveRpgAvatarUrl(
  discordAvatarUrl: string | null,
  rpgClass: 'none' | 'warrior' | 'rogue' | 'mage' | 'guardian',
  rpgGender: 'male' | 'female',
  avatarMode: RpgAvatarMode = 'discord'
): string {
  if (avatarMode === 'class' || !discordAvatarUrl) {
    return getRpgClassArtUrl(rpgClass, rpgGender);
  }
  return discordAvatarUrl;
}
