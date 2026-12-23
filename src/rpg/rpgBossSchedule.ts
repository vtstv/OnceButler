// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Raid Boss Spawn Schedule Engine
// Licensed under MIT License

import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import {
  addCalendarDays,
  formatDateKey,
  getZonedParts,
  normalizeTimezone,
  zonedToUtcMs,
} from '../utils/timezone.js';

export type BossSpawnMode = 'interval' | 'daily_random' | 'window' | 'fixed';

export const DAILY_RANDOM_START_HOUR = 8;
export const DAILY_RANDOM_END_HOUR = 24;
export const FIXED_SLOT_GRACE_MS = 15 * 60_000;
export const MAX_FIXED_BOSS_TIMES = 6;
const HH_MM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function normalizeBossSpawnMode(raw: string | null | undefined): BossSpawnMode {
  if (raw === 'daily_random' || raw === 'window' || raw === 'fixed' || raw === 'interval') {
    return raw;
  }
  return 'interval';
}

export function parseBossFixedTimes(raw: string | string[] | null | undefined): string[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) list = parsed;
      } catch {
        return [];
      }
    } else {
      list = trimmed.split(/[\s,;]+/);
    }
  }

  const valid = new Set<string>();
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const t = item.trim();
    if (HH_MM_RE.test(t)) valid.add(t);
  }
  return [...valid].sort().slice(0, MAX_FIXED_BOSS_TIMES);
}

export function serializeBossFixedTimes(raw: string | string[] | null | undefined): string {
  return JSON.stringify(parseBossFixedTimes(raw));
}

export interface BossWindowBounds {
  windowKey: string;
  startMs: number;
  endMs: number;
}

export function getWindowBoundsForTimestamp(
  nowMs: number,
  timeZone: string,
  rawStartHour: number,
  rawEndHour: number
): BossWindowBounds | null {
  const tz = normalizeTimezone(timeZone);
  const startHour = Math.max(0, Math.min(23, Math.trunc(rawStartHour)));
  let endHour = Math.max(1, Math.min(24, Math.trunc(rawEndHour)));
  if (startHour === endHour) {
    return null;
  }

  const parts = getZonedParts(nowMs, tz);
  const today = { year: parts.year, month: parts.month, day: parts.day };

  if (startHour < endHour) {
    const startMs = zonedToUtcMs({ ...today, hour: startHour, minute: 0 }, tz);
    const endDate = endHour === 24 ? addCalendarDays(today.year, today.month, today.day, 1) : today;
    const endMs = zonedToUtcMs(
      { ...endDate, hour: endHour === 24 ? 0 : endHour, minute: 0 },
      tz
    );
    if (startMs === null || endMs === null || endMs <= startMs) return null;
    return { windowKey: formatDateKey(today), startMs, endMs };
  }

  // Overnight wrap-around window (e.g. 20:00 -> 02:00)
  if (parts.hour < endHour) {
    const yesterday = addCalendarDays(today.year, today.month, today.day, -1);
    const startMs = zonedToUtcMs({ ...yesterday, hour: startHour, minute: 0 }, tz);
    const endMs = zonedToUtcMs({ ...today, hour: endHour, minute: 0 }, tz);
    if (startMs === null || endMs === null || endMs <= startMs) return null;
    return { windowKey: formatDateKey(yesterday), startMs, endMs };
  }

  const tomorrow = addCalendarDays(today.year, today.month, today.day, 1);
  const startMs = zonedToUtcMs({ ...today, hour: startHour, minute: 0 }, tz);
  const endMs = zonedToUtcMs({ ...tomorrow, hour: endHour, minute: 0 }, tz);
  if (startMs === null || endMs === null || endMs <= startMs) return null;
  return { windowKey: formatDateKey(today), startMs, endMs };
}

export function rollTimestampInWindow(
  nowMs: number,
  window: BossWindowBounds,
  rng: () => number = Math.random
): number | null {
  const effectiveStart = Math.max(window.startMs, nowMs);
  const effectiveEnd = Math.max(effectiveStart, window.endMs - 1000);
  if (effectiveStart >= window.endMs) return null;
  const span = effectiveEnd - effectiveStart;
  if (span <= 0) return effectiveStart;
  const r = Math.max(0, Math.min(0.999999, rng()));
  return effectiveStart + Math.floor(r * span);
}

export type BossScheduleDecision = {
  shouldSpawn: boolean;
  reason: string;
  /** Settings patch to persist immediately even if not spawning (e.g. rolled next time or skipped fixed slot) */
  patch?: Partial<GuildSettings>;
  /** Settings patch to persist ONLY after spawnRaidBoss succeeds */
  onSpawnSuccessPatch?: Partial<GuildSettings>;
};

export type BossScheduleSettings = Pick<
  GuildSettings,
  | 'economyTimezone'
  | 'economyBossSpawnMode'
  | 'economyBossIntervalHours'
  | 'economyBossWindowStartHour'
  | 'economyBossWindowEndHour'
  | 'economyBossFixedTimes'
  | 'economyBossNextSpawnAt'
  | 'economyBossLastSlotKey'
  | 'economyLastBossAt'
>;

export function evaluateBossSpawnSchedule(
  settings: BossScheduleSettings,
  nowMs: number,
  hasActiveBoss: boolean,
  rng: () => number = Math.random
): BossScheduleDecision {
  const mode = normalizeBossSpawnMode(settings.economyBossSpawnMode);
  const tz = normalizeTimezone(settings.economyTimezone);
  const lastBossAt = settings.economyLastBossAt ?? 0;

  if (mode === 'interval') {
    if (hasActiveBoss) return { shouldSpawn: false, reason: 'active_boss' };
    const intervalMs = Math.max(1, settings.economyBossIntervalHours ?? 24) * 3_600_000;
    if (nowMs - lastBossAt >= intervalMs) {
      return { shouldSpawn: true, reason: 'interval_due' };
    }
    return { shouldSpawn: false, reason: 'interval_waiting' };
  }

  if (mode === 'daily_random' || mode === 'window') {
    const startHour =
      mode === 'daily_random'
        ? DAILY_RANDOM_START_HOUR
        : Math.max(0, Math.min(23, settings.economyBossWindowStartHour ?? 10));
    const endHour =
      mode === 'daily_random'
        ? DAILY_RANDOM_END_HOUR
        : Math.max(1, Math.min(24, settings.economyBossWindowEndHour ?? 22));

    const window = getWindowBoundsForTimestamp(nowMs, tz, startHour, endHour);
    if (!window) {
      return { shouldSpawn: false, reason: 'invalid_window' };
    }

    // Already spawned inside this window-day -> never spawn a second one in the same window
    if (lastBossAt >= window.startMs && lastBossAt < window.endMs) {
      return {
        shouldSpawn: false,
        reason: 'already_spawned_in_window',
        ...(settings.economyBossNextSpawnAt ? { patch: { economyBossNextSpawnAt: 0 } } : {}),
      };
    }

    // If current time is past today's window end, wait until the next day's window
    if (nowMs >= window.endMs) {
      return { shouldSpawn: false, reason: 'outside_window_after' };
    }

    // Ensure we have a persisted random target inside [window.startMs, window.endMs)
    const existingNext = settings.economyBossNextSpawnAt ?? 0;
    if (existingNext < window.startMs || existingNext >= window.endMs) {
      const rolled = rollTimestampInWindow(nowMs, window, rng);
      if (rolled === null) {
        return { shouldSpawn: false, reason: 'outside_window' };
      }
      return {
        shouldSpawn: false,
        reason: 'scheduled_window_spawn',
        patch: { economyBossNextSpawnAt: rolled },
      };
    }

    if (nowMs < window.startMs || nowMs < existingNext) {
      return { shouldSpawn: false, reason: 'waiting_for_window_spawn' };
    }

    if (hasActiveBoss) {
      return { shouldSpawn: false, reason: 'active_boss' };
    }

    return {
      shouldSpawn: true,
      reason: mode === 'daily_random' ? 'daily_random_due' : 'window_due',
      onSpawnSuccessPatch: { economyBossNextSpawnAt: 0 },
    };
  }

  // mode === 'fixed'
  const fixedTimes = parseBossFixedTimes(settings.economyBossFixedTimes);
  if (fixedTimes.length === 0) {
    return { shouldSpawn: false, reason: 'no_fixed_times' };
  }

  const todayParts = getZonedParts(nowMs, tz);
  const yesterdayParts = addCalendarDays(todayParts.year, todayParts.month, todayParts.day, -1);
  const candidateDates = [yesterdayParts, { year: todayParts.year, month: todayParts.month, day: todayParts.day }];

  let dueSlot: { slotKey: string; slotMs: number } | null = null;
  for (const date of candidateDates) {
    const dateKey = formatDateKey(date);
    for (const hhmm of fixedTimes) {
      const [hStr, mStr] = hhmm.split(':');
      const slotMs = zonedToUtcMs(
        {
          year: date.year,
          month: date.month,
          day: date.day,
          hour: Number.parseInt(hStr, 10),
          minute: Number.parseInt(mStr, 10),
        },
        tz
      );
      if (slotMs === null) continue;
      if (slotMs <= nowMs && nowMs - slotMs <= FIXED_SLOT_GRACE_MS) {
        if (!dueSlot || slotMs > dueSlot.slotMs) {
          dueSlot = { slotKey: `${dateKey}@${hhmm}`, slotMs };
        }
      }
    }
  }

  if (!dueSlot) {
    return { shouldSpawn: false, reason: 'no_due_slot' };
  }

  if (settings.economyBossLastSlotKey === dueSlot.slotKey) {
    return { shouldSpawn: false, reason: 'slot_already_handled' };
  }

  // Skip the slot cleanly if a previous boss is still alive so it won't fire late when killed
  if (hasActiveBoss) {
    return {
      shouldSpawn: false,
      reason: 'slot_skipped_active_boss',
      patch: { economyBossLastSlotKey: dueSlot.slotKey },
    };
  }

  return {
    shouldSpawn: true,
    reason: 'fixed_slot_due',
    onSpawnSuccessPatch: { economyBossLastSlotKey: dueSlot.slotKey },
  };
}

/**
 * Returns the next upcoming UTC timestamp for a guild's raid boss schedule (used for diagnostics/UI preview).
 */
export function computeNextScheduledBossAt(
  settings: BossScheduleSettings,
  nowMs: number
): number | null {
  const mode = normalizeBossSpawnMode(settings.economyBossSpawnMode);
  const tz = normalizeTimezone(settings.economyTimezone);

  if (mode === 'interval') {
    const intervalMs = Math.max(1, settings.economyBossIntervalHours ?? 24) * 3_600_000;
    return Math.max(nowMs, (settings.economyLastBossAt ?? 0) + intervalMs);
  }

  if (mode === 'daily_random' || mode === 'window') {
    const startHour =
      mode === 'daily_random'
        ? DAILY_RANDOM_START_HOUR
        : Math.max(0, Math.min(23, settings.economyBossWindowStartHour ?? 10));
    const endHour =
      mode === 'daily_random'
        ? DAILY_RANDOM_END_HOUR
        : Math.max(1, Math.min(24, settings.economyBossWindowEndHour ?? 22));
    const window = getWindowBoundsForTimestamp(nowMs, tz, startHour, endHour);
    if (!window) return null;
    if (
      settings.economyBossNextSpawnAt &&
      settings.economyBossNextSpawnAt >= window.startMs &&
      settings.economyBossNextSpawnAt < window.endMs &&
      !(settings.economyLastBossAt >= window.startMs && settings.economyLastBossAt < window.endMs)
    ) {
      return settings.economyBossNextSpawnAt;
    }
    return null;
  }

  const fixedTimes = parseBossFixedTimes(settings.economyBossFixedTimes);
  if (fixedTimes.length === 0) return null;
  const today = getZonedParts(nowMs, tz);
  for (let offset = 0; offset <= 1; offset++) {
    const d = addCalendarDays(today.year, today.month, today.day, offset);
    const dateKey = formatDateKey(d);
    for (const hhmm of fixedTimes) {
      const [hStr, mStr] = hhmm.split(':');
      const slotMs = zonedToUtcMs(
        {
          year: d.year,
          month: d.month,
          day: d.day,
          hour: Number.parseInt(hStr, 10),
          minute: Number.parseInt(mStr, 10),
        },
        tz
      );
      if (slotMs === null) continue;
      const slotKey = `${dateKey}@${hhmm}`;
      if (slotMs > nowMs && settings.economyBossLastSlotKey !== slotKey) {
        return slotMs;
      }
    }
  }
  return null;
}
