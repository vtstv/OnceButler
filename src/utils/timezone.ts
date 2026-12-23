// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Shared IANA Timezone Helpers
// Licensed under MIT License

export const DEFAULT_TIMEZONE = 'Europe/Berlin';

export interface ZonedDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

export function isValidTimezone(tz: string | null | undefined): boolean {
  const candidate = (tz ?? '').trim();
  if (!candidate) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimezone(tz: string | null | undefined, fallback: string = DEFAULT_TIMEZONE): string {
  const candidate = (tz ?? '').trim();
  if (!candidate) return fallback;
  return isValidTimezone(candidate) ? candidate : fallback;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getPartsFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = formatterCache.get(timeZone);
  if (!fmt) {
    if (formatterCache.size >= 32) {
      formatterCache.clear();
    }
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    formatterCache.set(timeZone, fmt);
  }
  return fmt;
}

export function getZonedParts(date: Date | number, timeZone: string): ZonedDateParts {
  const tz = normalizeTimezone(timeZone);
  const d = typeof date === 'number' ? new Date(date) : date;
  const map: Record<string, number> = {};
  for (const part of getPartsFormatter(tz).formatToParts(d)) {
    if (part.type !== 'literal') {
      map[part.type] = Number.parseInt(part.value, 10);
    }
  }
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour === 24 ? 0 : map.hour,
    minute: map.minute,
  };
}

export function formatDateKey(parts: Pick<ZonedDateParts, 'year' | 'month' | 'day'>): string {
  const y = String(parts.year).padStart(4, '0');
  const m = String(parts.month).padStart(2, '0');
  const d = String(parts.day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDateKeyInTimezone(nowMs: number, timeZone: string): string {
  return formatDateKey(getZonedParts(nowMs, timeZone));
}

export function getTzOffsetMs(utcMs: number, timeZone: string): number {
  const tz = normalizeTimezone(timeZone);
  const p = getZonedParts(utcMs, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, 0, 0);
  // Strip seconds/ms difference so offset stays aligned to exact minute offset
  const roundedUtc = Math.floor(utcMs / 60_000) * 60_000;
  return asUtc - roundedUtc;
}

export function zonedToUtcMs(parts: ZonedDateParts, timeZone: string): number | null {
  if (
    parts.month < 1 || parts.month > 12 ||
    parts.day < 1 || parts.day > 31 ||
    parts.hour < 0 || parts.hour > 23 ||
    parts.minute < 0 || parts.minute > 59
  ) {
    return null;
  }
  // Reject invalid calendar dates like 31.02
  const check = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, 0, 0));
  if (
    check.getUTCFullYear() !== parts.year ||
    check.getUTCMonth() !== parts.month - 1 ||
    check.getUTCDate() !== parts.day
  ) {
    return null;
  }
  const tz = normalizeTimezone(timeZone);
  const naiveUtc = check.getTime();
  // Two-pass offset lookup handles DST boundaries accurately
  const off1 = getTzOffsetMs(naiveUtc, tz);
  const candidate1 = naiveUtc - off1;
  const off2 = getTzOffsetMs(candidate1, tz);
  return naiveUtc - off2;
}

export function addCalendarDays(
  year: number,
  month: number,
  day: number,
  days: number
): { year: number; month: number; day: number } {
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

export function getNextDayStartMs(nowMs: number, timeZone: string): number {
  const tz = normalizeTimezone(timeZone);
  const curKey = getDateKeyInTimezone(nowMs, tz);
  let lo = nowMs;
  let hi = nowMs + 28 * 3_600_000;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (getDateKeyInTimezone(mid, tz) === curKey) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return hi;
}

export function getCurrentDayStartMs(nowMs: number, timeZone: string): number {
  const tz = normalizeTimezone(timeZone);
  const curKey = getDateKeyInTimezone(nowMs, tz);
  let lo = nowMs - 28 * 3_600_000;
  let hi = nowMs;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (getDateKeyInTimezone(mid, tz) === curKey) {
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return hi;
}
