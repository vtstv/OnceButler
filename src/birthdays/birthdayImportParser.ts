// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Bulk Birthday Text Parser
// Licensed under MIT License

import { isValidCalendarDate } from './birthdayService.js';

export interface ParsedBirthdayImportItem {
  month: number;
  day: number;
  year: number | null;
  userId: string | null;
  isDiscordMember: boolean;
  displayName: string | null;
  rawLine: string;
}

export interface ParsedBirthdayImportResult {
  items: ParsedBirthdayImportItem[];
  skippedLines: string[];
}

const MONTH_PATTERNS: Array<{ month: number; pattern: RegExp }> = [
  { month: 1, pattern: /(?<![\p{L}\p{N}])(?:январ[яь]?|january|januar|jan)(?![\p{L}\p{N}])/iu },
  { month: 2, pattern: /(?<![\p{L}\p{N}])(?:феврал[яь]?|february|februar|feb)(?![\p{L}\p{N}])/iu },
  { month: 3, pattern: /(?<![\p{L}\p{N}])(?:март[а]?|march|märz|maerz|mar)(?![\p{L}\p{N}])/iu },
  { month: 4, pattern: /(?<![\p{L}\p{N}])(?:апрел[яь]?|april|apr)(?![\p{L}\p{N}])/iu },
  { month: 5, pattern: /(?<![\p{L}\p{N}])(?:ма[йя]|may|mai)(?![\p{L}\p{N}])/iu },
  { month: 6, pattern: /(?<![\p{L}\p{N}])(?:июн[яь]?|june|juni|jun)(?![\p{L}\p{N}])/iu },
  { month: 7, pattern: /(?<![\p{L}\p{N}])(?:июл[яь]?|july|juli|jul)(?![\p{L}\p{N}])/iu },
  { month: 8, pattern: /(?<![\p{L}\p{N}])(?:август[а]?|august|aug)(?![\p{L}\p{N}])/iu },
  { month: 9, pattern: /(?<![\p{L}\p{N}])(?:сентябр[яь]?|september|sep|sept)(?![\p{L}\p{N}])/iu },
  { month: 10, pattern: /(?<![\p{L}\p{N}])(?:октябр[яь]?|october|oktober|oct|okt)(?![\p{L}\p{N}])/iu },
  { month: 11, pattern: /(?<![\p{L}\p{N}])(?:ноябр[яь]?|november|nov)(?![\p{L}\p{N}])/iu },
  { month: 12, pattern: /(?<![\p{L}\p{N}])(?:декабр[яь]?|december|dezember|dec|dez)(?![\p{L}\p{N}])/iu },
];

function detectMonthHeader(line: string): number | null {
  for (const entry of MONTH_PATTERNS) {
    if (entry.pattern.test(line)) {
      return entry.month;
    }
  }
  return null;
}

function cleanDisplayName(raw: string): string | null {
  const cleaned = raw
    .replace(/^[\s\-–—:•|]+/, '')
    .replace(/[\s\-–—:•|]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned ? cleaned.slice(0, 80) : null;
}

/**
 * Parses bulk birthday text lists supporting section headers (month names)
 * and explicit DD.MM(.YYYY) rows with optional Discord mentions (<@id> or raw 17-20 digit ID).
 * Deduplicates within the batch by Discord userId or normalized non-Discord displayName.
 */
export function parseBirthdayImportText(rawText: string): ParsedBirthdayImportResult {
  const lines = rawText.split(/\r?\n/);
  let currentMonth: number | null = null;
  const parsed: ParsedBirthdayImportItem[] = [];
  const skippedLines: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // 1. Check explicit DD.MM(.YYYY) date on line (e.g. "07.07 — Павел <@123>")
    const dmMatch = trimmed.match(/^\*{0,2}(\d{1,2})[./-](\d{1,2})(?:[./-](\d{4}))?\*{0,2}(?:\s+|$|[—–\-:])(.*)$/);
    let day: number | null = null;
    let month: number | null = null;
    let year: number | null = null;
    let remainder = '';

    if (dmMatch) {
      day = Number.parseInt(dmMatch[1], 10);
      month = Number.parseInt(dmMatch[2], 10);
      year = dmMatch[3] ? Number.parseInt(dmMatch[3], 10) : null;
      remainder = dmMatch[4] ?? '';
    } else {
      // 2. Check day-within-current-month line (e.g. "4 день - Дмитрий <@520996140347424796>")
      const dayMatch = trimmed.match(/^(\d{1,2})\s*(?:день|дн\.?|day|tag|[-–—:.])\s*(.*)$/i);
      if (dayMatch && currentMonth !== null) {
        day = Number.parseInt(dayMatch[1], 10);
        month = currentMonth;
        remainder = dayMatch[2] ?? '';
      } else {
        // 3. Check if line is a month section header (e.g. "♑ Январь ♒" or "♒Февраль♓")
        const headerMonth = detectMonthHeader(trimmed);
        if (headerMonth !== null) {
          currentMonth = headerMonth;
          continue;
        }
        skippedLines.push(trimmed);
        continue;
      }
    }

    if (day === null || month === null || !isValidCalendarDate(day, month, year)) {
      skippedLines.push(trimmed);
      continue;
    }

    let userId: string | null = null;
    const mentionMatch = remainder.match(/<@!?(\d{17,20})>/);
    if (mentionMatch) {
      userId = mentionMatch[1];
      remainder = remainder.replace(/<@!?\d{17,20}>/g, ' ');
    } else {
      const bareIdMatch = remainder.match(/\b(\d{17,20})\b/);
      if (bareIdMatch) {
        userId = bareIdMatch[1];
        remainder = remainder.replace(bareIdMatch[0], ' ');
      }
    }

    const displayName = cleanDisplayName(remainder);
    if (!userId && !displayName) {
      skippedLines.push(trimmed);
      continue;
    }

    parsed.push({
      month,
      day,
      year,
      userId,
      isDiscordMember: Boolean(userId),
      displayName,
      rawLine: trimmed,
    });
  }

  // Deduplicate inside batch by Discord userId or lowercased non-Discord name
  const dedupMap = new Map<string, ParsedBirthdayImportItem>();
  for (const item of parsed) {
    const key = item.userId
      ? `discord:${item.userId}`
      : `manual:${(item.displayName ?? '').toLowerCase()}`;
    const prev = dedupMap.get(key);
    dedupMap.set(key, {
      ...item,
      year: item.year ?? prev?.year ?? null,
      displayName: item.displayName ?? prev?.displayName ?? null,
    });
  }

  return {
    items: Array.from(dedupMap.values()),
    skippedLines,
  };
}
