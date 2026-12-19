// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Timezone-aware LFG Date/Time Parser
// Licensed under MIT License

export type LfgDateParseResult =
  | { ok: true; timestampMs: number; timezone: string }
  | { ok: false; error: 'empty' | 'invalid_format' | 'invalid_date' };

export function normalizeLfgTimezone(tz: string | null | undefined): string {
  const candidate = (tz ?? '').trim() || 'Europe/Berlin';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return 'Europe/Berlin';
  }
}

interface DateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

function getZonedParts(date: Date, timeZone: string): DateParts {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const map: Record<string, number> = {};
  for (const part of fmt.formatToParts(date)) {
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

function getTzOffsetMs(utcMs: number, timeZone: string): number {
  const p = getZonedParts(new Date(utcMs), timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, 0, 0);
  return asUtc - utcMs;
}

function zonedToUtcMs(parts: DateParts, timeZone: string): number | null {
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
  const naiveUtc = check.getTime();
  // Two-pass offset lookup handles DST boundaries accurately
  const off1 = getTzOffsetMs(naiveUtc, timeZone);
  const candidate1 = naiveUtc - off1;
  const off2 = getTzOffsetMs(candidate1, timeZone);
  return naiveUtc - off2;
}

function addCalendarDays(year: number, month: number, day: number, days: number): { year: number; month: number; day: number } {
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

/**
 * Parses a human-entered date/time string in the guild's configured timezone.
 * Supported formats:
 *  - DD.MM.YYYY HH:MM  (also accepts `/` or `-` separator)
 *  - DD.MM HH:MM       (uses current year, or next year if already passed)
 *  - YYYY-MM-DD HH:MM  (or ISO-like YYYY-MM-DDTHH:MM)
 *  - сегодня / today / heute HH:MM
 *  - завтра / tomorrow / morgen HH:MM
 *  - послезавтра / übermorgen / uebermorgen HH:MM
 *  - HH:MM             (today if in future, else tomorrow)
 */
export function parseLfgDateTime(
  rawInput: string,
  timeZoneInput?: string | null,
  nowMs: number = Date.now()
): LfgDateParseResult {
  const tz = normalizeLfgTimezone(timeZoneInput);
  const text = rawInput.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!text) return { ok: false, error: 'empty' };

  const nowParts = getZonedParts(new Date(nowMs), tz);

  // 1. Keywords: today / tomorrow / day after tomorrow
  const kwMatch = text.match(/^(сегодня|today|heute|завтра|tomorrow|morgen|послезавтра|übermorgen|uebermorgen)\s+(\d{1,2})[:.](\d{2})$/u);
  if (kwMatch) {
    const kw = kwMatch[1];
    const hour = Number.parseInt(kwMatch[2], 10);
    const minute = Number.parseInt(kwMatch[3], 10);
    const offsetDays = (kw === 'сегодня' || kw === 'today' || kw === 'heute')
      ? 0
      : (kw === 'завтра' || kw === 'tomorrow' || kw === 'morgen')
        ? 1
        : 2;
    const d = addCalendarDays(nowParts.year, nowParts.month, nowParts.day, offsetDays);
    const utc = zonedToUtcMs({ ...d, hour, minute }, tz);
    return utc === null ? { ok: false, error: 'invalid_date' } : { ok: true, timestampMs: utc, timezone: tz };
  }

  // 2. ISO-like: YYYY-MM-DD HH:MM or YYYY-MM-DDTHH:MM
  const isoMatch = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[t\s](\d{1,2}):(\d{2})$/);
  if (isoMatch) {
    const utc = zonedToUtcMs({
      year: Number.parseInt(isoMatch[1], 10),
      month: Number.parseInt(isoMatch[2], 10),
      day: Number.parseInt(isoMatch[3], 10),
      hour: Number.parseInt(isoMatch[4], 10),
      minute: Number.parseInt(isoMatch[5], 10),
    }, tz);
    return utc === null ? { ok: false, error: 'invalid_date' } : { ok: true, timestampMs: utc, timezone: tz };
  }

  // 3. DD.MM.YYYY HH:MM (or DD/MM/YYYY HH:MM)
  const fullMatch = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})\s+(\d{1,2})[:.](\d{2})$/);
  if (fullMatch) {
    const utc = zonedToUtcMs({
      day: Number.parseInt(fullMatch[1], 10),
      month: Number.parseInt(fullMatch[2], 10),
      year: Number.parseInt(fullMatch[3], 10),
      hour: Number.parseInt(fullMatch[4], 10),
      minute: Number.parseInt(fullMatch[5], 10),
    }, tz);
    return utc === null ? { ok: false, error: 'invalid_date' } : { ok: true, timestampMs: utc, timezone: tz };
  }

  // 4. DD.MM HH:MM
  const shortMatch = text.match(/^(\d{1,2})[./](\d{1,2})\s+(\d{1,2})[:.](\d{2})$/);
  if (shortMatch) {
    const day = Number.parseInt(shortMatch[1], 10);
    const month = Number.parseInt(shortMatch[2], 10);
    const hour = Number.parseInt(shortMatch[3], 10);
    const minute = Number.parseInt(shortMatch[4], 10);
    let utc = zonedToUtcMs({ year: nowParts.year, month, day, hour, minute }, tz);
    if (utc === null) return { ok: false, error: 'invalid_date' };
    if (utc < nowMs - 60_000) {
      const nextYear = zonedToUtcMs({ year: nowParts.year + 1, month, day, hour, minute }, tz);
      if (nextYear !== null) utc = nextYear;
    }
    return { ok: true, timestampMs: utc, timezone: tz };
  }

  // 5. Bare HH:MM (today if still ahead, otherwise tomorrow)
  const timeMatch = text.match(/^(\d{1,2})[:.](\d{2})$/);
  if (timeMatch) {
    const hour = Number.parseInt(timeMatch[1], 10);
    const minute = Number.parseInt(timeMatch[2], 10);
    let utc = zonedToUtcMs({ year: nowParts.year, month: nowParts.month, day: nowParts.day, hour, minute }, tz);
    if (utc === null) return { ok: false, error: 'invalid_date' };
    if (utc <= nowMs) {
      const tomorrow = addCalendarDays(nowParts.year, nowParts.month, nowParts.day, 1);
      const next = zonedToUtcMs({ ...tomorrow, hour, minute }, tz);
      if (next !== null) utc = next;
    }
    return { ok: true, timestampMs: utc, timezone: tz };
  }

  return { ok: false, error: 'invalid_format' };
}

export function resolveQuickDayTimestamp(
  daysOffset: 0 | 1 | 2,
  hhmm: string,
  timeZoneInput?: string | null,
  nowMs: number = Date.now()
): number | null {
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const tz = normalizeLfgTimezone(timeZoneInput);
  const nowParts = getZonedParts(new Date(nowMs), tz);
  const d = addCalendarDays(nowParts.year, nowParts.month, nowParts.day, daysOffset);
  return zonedToUtcMs({
    ...d,
    hour: Number.parseInt(m[1], 10),
    minute: Number.parseInt(m[2], 10),
  }, tz);
}
