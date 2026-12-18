// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - RPG Formatting & Locale Helpers
// Licensed under MIT License

import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import { resolveModuleLocale, type Locale } from '../utils/i18n.js';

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

export function getCurrencyEmoji(settings: GuildSettings): string {
  const emoji = (settings.economyCurrencyEmoji ?? '').trim();
  return emoji || '🪙';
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
