// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Internationalization
// Licensed under MIT License

import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

export type Locale = 'en' | 'ru' | 'de';

type Translations = Record<string, string>;

const __dirname = dirname(fileURLToPath(import.meta.url));
const localesDir = join(__dirname, '..', 'locales');

const cache: Record<Locale, Translations> = {} as Record<Locale, Translations>;

function loadLocale(locale: Locale): Translations {
  if (cache[locale]) return cache[locale];
  
  const filePath = join(localesDir, `${locale}.json`);
  if (!existsSync(filePath)) {
    console.warn(`Locale file not found: ${filePath}, falling back to en`);
    return loadLocale('en');
  }
  
  try {
    const content = readFileSync(filePath, 'utf-8');
    cache[locale] = JSON.parse(content);
    return cache[locale];
  } catch (err) {
    console.error(`Failed to load locale ${locale}:`, err);
    if (locale !== 'en') return loadLocale('en');
    return {};
  }
}

// Preload all locales
export function initLocales(): void {
  const locales: Locale[] = ['en', 'ru', 'de'];
  for (const locale of locales) {
    loadLocale(locale);
  }
  console.log('Localization files loaded.');
}

export function t(locale: Locale, key: string, replacements?: Record<string, string>): string {
  const translations = loadLocale(locale);
  let value = translations[key] ?? loadLocale('en')[key] ?? key;

  if (replacements) {
    for (const [k, v] of Object.entries(replacements)) {
      value = value.replace(new RegExp(`\\{${k}\\}`, 'g'), v);
    }
  }

  return value;
}

export function isValidLocale(locale: string): locale is Locale {
  return ['en', 'ru', 'de'].includes(locale);
}

export type ModuleLocaleSetting = 'auto' | Locale;

export function normalizeModuleLocaleSetting(value: unknown): ModuleLocaleSetting {
  return value === 'en' || value === 'ru' || value === 'de' ? value : 'auto';
}

export function detectTextLocale(texts: Array<string | null | undefined>): Locale | null {
  const combined = texts.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).join(' ');
  if (!combined) return null;
  if (/[а-яёА-ЯЁ]/.test(combined)) return 'ru';
  if (/[äöüßÄÖÜ]/.test(combined)) return 'de';
  return null;
}

export function resolveModuleLocale(options: {
  moduleLocale?: string | null;
  serverLocale?: string | null;
  guildPreferredLocale?: string | null;
  hintTexts?: Array<string | null | undefined>;
}): Locale {
  if (options.moduleLocale && isValidLocale(options.moduleLocale)) {
    return options.moduleLocale;
  }

  const serverLocale: Locale = options.serverLocale && isValidLocale(options.serverLocale)
    ? options.serverLocale
    : 'en';

  if (serverLocale !== 'en') {
    return serverLocale;
  }

  const textDetected = options.hintTexts ? detectTextLocale(options.hintTexts) : null;
  if (textDetected) return textDetected;

  const pref = (options.guildPreferredLocale ?? '').toLowerCase();
  if (pref.startsWith('ru')) return 'ru';
  if (pref.startsWith('de')) return 'de';

  return serverLocale;
}

export function getLocaleName(locale: Locale): string {
  const names: Record<Locale, string> = {
    en: 'English',
    ru: 'Русский',
    de: 'Deutsch',
  };
  return names[locale] ?? locale;
}
