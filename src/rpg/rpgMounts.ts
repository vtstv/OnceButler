// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - RPG Mounts Collection & Upgrade Service
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { getWallet, logTransaction, removeBalancePreferCashThenBank, removeShards, updateWallet } from '../database/repositories/economyRepo.js';
import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import type { Locale } from '../utils/i18n.js';
import { buildLocaleRecord } from './rpgFormat.js';

export type RpgMountKey = 'warhorse' | 'griffin' | 'panther' | 'stag';

export const MOUNT_KEYS: readonly RpgMountKey[] = ['warhorse', 'griffin', 'panther', 'stag'];
export const MOUNT_MAX_LEVEL = 5;
export const MOUNT_COOLDOWN_REDUCTION_PER_LEVEL = 3; // 3% / 6% / 9% / 12% / 15%
export const DEFAULT_MOUNT_UNLOCK_COST = 600;

export interface RpgMountDef {
  key: RpgMountKey;
  emoji: string;
  label: Record<Locale, string>;
  desc: Record<Locale, string>;
  huntCdPctPerLevel: number;
  huntCoinsPctPerLevel: number;
  xpBonusPctPerLevel: number;
  critBonusPctPerLevel: number;
  lootBonusPctPerLevel: number;
}

export const RPG_MOUNTS: Record<RpgMountKey, RpgMountDef> = {
  warhorse: {
    key: 'warhorse',
    emoji: '🐎',
    get label() { return buildLocaleRecord('rpg.mount.warhorse.label'); },
    get desc() { return buildLocaleRecord('rpg.mount.warhorse.desc'); },
    huntCdPctPerLevel: MOUNT_COOLDOWN_REDUCTION_PER_LEVEL,
    huntCoinsPctPerLevel: 2,
    xpBonusPctPerLevel: 0,
    critBonusPctPerLevel: 0,
    lootBonusPctPerLevel: 0,
  },
  griffin: {
    key: 'griffin',
    emoji: '🦅',
    get label() { return buildLocaleRecord('rpg.mount.griffin.label'); },
    get desc() { return buildLocaleRecord('rpg.mount.griffin.desc'); },
    huntCdPctPerLevel: MOUNT_COOLDOWN_REDUCTION_PER_LEVEL,
    huntCoinsPctPerLevel: 0,
    xpBonusPctPerLevel: 2,
    critBonusPctPerLevel: 0,
    lootBonusPctPerLevel: 0,
  },
  panther: {
    key: 'panther',
    emoji: '🐆',
    get label() { return buildLocaleRecord('rpg.mount.panther.label'); },
    get desc() { return buildLocaleRecord('rpg.mount.panther.desc'); },
    huntCdPctPerLevel: MOUNT_COOLDOWN_REDUCTION_PER_LEVEL,
    huntCoinsPctPerLevel: 0,
    xpBonusPctPerLevel: 0,
    critBonusPctPerLevel: 1,
    lootBonusPctPerLevel: 0,
  },
  stag: {
    key: 'stag',
    emoji: '🦌',
    get label() { return buildLocaleRecord('rpg.mount.stag.label'); },
    get desc() { return buildLocaleRecord('rpg.mount.stag.desc'); },
    huntCdPctPerLevel: MOUNT_COOLDOWN_REDUCTION_PER_LEVEL,
    huntCoinsPctPerLevel: 0,
    xpBonusPctPerLevel: 0,
    critBonusPctPerLevel: 0,
    lootBonusPctPerLevel: 2,
  },
};

export interface OwnedMountRecord {
  mountKey: RpgMountKey;
  level: number;
  xp: number;
  acquiredAt: number;
}

export function isValidMountKey(key: string | null | undefined): key is RpgMountKey {
  return Boolean(key && key in RPG_MOUNTS);
}

export function getMountCooldownReductionPctFromState(mountKey: string | null | undefined, mountLevel: number): number {
  if (!isValidMountKey(mountKey)) return 0;
  const lv = Math.max(1, Math.min(MOUNT_MAX_LEVEL, Math.round(mountLevel || 1)));
  return Math.min(15, lv * RPG_MOUNTS[mountKey].huntCdPctPerLevel);
}

export function getMountCooldownReductionPct(guildId: string, userId: string): number {
  const w = getWallet(guildId, userId);
  return getMountCooldownReductionPctFromState(w.mountKey, w.mountLevel);
}

export function getMountBonusModifiers(mountKey: string | null | undefined, mountLevel: number): {
  huntCdReductionPct: number;
  huntCoinsPct: number;
  xpBonusPct: number;
  critBonus: number;
  lootBonus: number;
} {
  if (!isValidMountKey(mountKey)) {
    return { huntCdReductionPct: 0, huntCoinsPct: 0, xpBonusPct: 0, critBonus: 0, lootBonus: 0 };
  }
  const def = RPG_MOUNTS[mountKey];
  const lv = Math.max(1, Math.min(MOUNT_MAX_LEVEL, Math.round(mountLevel || 1)));
  return {
    huntCdReductionPct: Math.min(15, lv * def.huntCdPctPerLevel),
    huntCoinsPct: lv * def.huntCoinsPctPerLevel,
    xpBonusPct: lv * def.xpBonusPctPerLevel,
    critBonus: lv * def.critBonusPctPerLevel,
    lootBonus: lv * def.lootBonusPctPerLevel,
  };
}

export function getMountUnlockCost(settings?: GuildSettings): number {
  return Math.max(0, (settings as any)?.economyMountUnlockCost ?? DEFAULT_MOUNT_UNLOCK_COST);
}

export function getMountUpgradeCost(
  level: number,
  settings?: GuildSettings
): { costCoins: number; costShards: number } {
  const curLv = Math.max(1, Math.min(MOUNT_MAX_LEVEL, Math.round(level || 1)));
  const baseCost = getMountUnlockCost(settings);
  return {
    costCoins: Math.round(baseCost * 0.6 * curLv),
    costShards: curLv * 3,
  };
}

function ensureActiveMountInCollection(guildId: string, userId: string): void {
  const w = getWallet(guildId, userId);
  if (!isValidMountKey(w.mountKey)) return;
  getDb()
    .prepare(
      `INSERT OR IGNORE INTO rpg_user_mounts (guild_id, user_id, mount_key, level, xp, acquired_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(guildId, userId, w.mountKey, Math.max(1, Math.min(MOUNT_MAX_LEVEL, w.mountLevel || 1)), Math.max(0, w.mountXp || 0), Date.now());
}

export function getUserMountCollection(guildId: string, userId: string): OwnedMountRecord[] {
  ensureActiveMountInCollection(guildId, userId);
  const rows = getDb()
    .prepare(
      `SELECT mount_key, level, xp, acquired_at
       FROM rpg_user_mounts
       WHERE guild_id = ? AND user_id = ?
       ORDER BY acquired_at ASC, mount_key ASC`
    )
    .all(guildId, userId) as Array<{ mount_key: string; level: number; xp: number; acquired_at: number }>;
  return rows
    .filter((r): r is { mount_key: RpgMountKey; level: number; xp: number; acquired_at: number } => isValidMountKey(r.mount_key))
    .map((r) => ({
      mountKey: r.mount_key,
      level: Math.max(1, Math.min(MOUNT_MAX_LEVEL, r.level ?? 1)),
      xp: Math.max(0, r.xp ?? 0),
      acquiredAt: r.acquired_at,
    }));
}

export type MountAction = 'buy' | 'select' | 'upgrade';

export interface MountActionInput {
  action: MountAction;
  expectedLevel?: number;
  expectedCostCoins?: number;
  expectedCostShards?: number;
}

export type MountActionErrorCode =
  | 'DISABLED'
  | 'ACTION_REQUIRED'
  | 'ALREADY_OWNED'
  | 'NOT_OWNED'
  | 'NOT_ACTIVE'
  | 'MAX_LEVEL'
  | 'STALE_STATE'
  | 'COST_CHANGED'
  | 'INSUFFICIENT_SHARDS'
  | 'INSUFFICIENT_FUNDS';

export interface MountActionResult {
  ok: boolean;
  code?: MountActionErrorCode;
  action?: 'adopted' | 'upgraded' | 'equipped' | 'noop';
  error?: string;
  level?: number;
  xp?: number;
  costCoins?: number;
  costShards?: number;
  currentLevel?: number;
  actualCostCoins?: number;
  actualCostShards?: number;
}

export function performMountAction(
  guildId: string,
  userId: string,
  mountKey: RpgMountKey,
  input: MountActionInput | undefined | null,
  settings: GuildSettings
): MountActionResult {
  if (!settings.economyEnableRpg) {
    return { ok: false, code: 'DISABLED', error: 'RPG is disabled on this server.' };
  }
  if (!input || (input.action !== 'buy' && input.action !== 'select' && input.action !== 'upgrade')) {
    return {
      ok: false,
      code: 'ACTION_REQUIRED',
      error: 'Explicit mount action (buy, select, or upgrade) is required.',
    };
  }

  const db = getDb();
  const tx = db.transaction((): MountActionResult => {
    const w = getWallet(guildId, userId);
    ensureActiveMountInCollection(guildId, userId);

    const existing = db
      .prepare(`SELECT level, xp FROM rpg_user_mounts WHERE guild_id = ? AND user_id = ? AND mount_key = ?`)
      .get(guildId, userId, mountKey) as { level: number; xp: number } | undefined;

    if (input.action === 'select') {
      if (!existing) {
        return { ok: false, code: 'NOT_OWNED', error: 'Mount is not owned yet.' };
      }
      const savedLv = Math.max(1, Math.min(MOUNT_MAX_LEVEL, existing.level ?? 1));
      const savedXp = Math.max(0, existing.xp ?? 0);
      if (w.mountKey === mountKey) {
        return { ok: true, action: 'noop', level: savedLv, xp: savedXp, costCoins: 0, costShards: 0 };
      }
      updateWallet(guildId, userId, { mountKey, mountLevel: savedLv, mountXp: savedXp });
      return { ok: true, action: 'equipped', level: savedLv, xp: savedXp, costCoins: 0, costShards: 0 };
    }

    if (input.action === 'buy') {
      if (existing) {
        return {
          ok: false,
          code: 'ALREADY_OWNED',
          error: 'Mount is already owned.',
          currentLevel: Math.max(1, Math.min(MOUNT_MAX_LEVEL, existing.level ?? 1)),
        };
      }
      const costCoins = getMountUnlockCost(settings);
      if (costCoins > 0 && !removeBalancePreferCashThenBank(guildId, userId, costCoins).ok) {
        return { ok: false, code: 'INSUFFICIENT_FUNDS', error: 'Insufficient balance.' };
      }
      db.prepare(
        `INSERT INTO rpg_user_mounts (guild_id, user_id, mount_key, level, xp, acquired_at)
         VALUES (?, ?, ?, 1, 0, ?)`
      ).run(guildId, userId, mountKey, Date.now());
      updateWallet(guildId, userId, { mountKey, mountLevel: 1, mountXp: 0 });
      if (costCoins > 0) {
        logTransaction(guildId, userId, 'mount', -costCoins, `Acquired mount ${mountKey}`);
      }
      return { ok: true, action: 'adopted', level: 1, xp: 0, costCoins, costShards: 0 };
    }

    // Explicit upgrade
    if (!existing) {
      return { ok: false, code: 'NOT_OWNED', error: 'Mount is not owned yet.' };
    }
    if (w.mountKey !== mountKey) {
      return { ok: false, code: 'NOT_ACTIVE', error: 'Mount must be selected before upgrading.' };
    }
    const curLv = Math.max(1, Math.min(MOUNT_MAX_LEVEL, existing.level ?? (w.mountLevel || 1)));
    const savedXp = Math.max(0, existing.xp ?? 0);

    if (input.expectedLevel === undefined || !Number.isInteger(input.expectedLevel) || input.expectedLevel !== curLv) {
      return {
        ok: false,
        code: 'STALE_STATE',
        error: 'Mount level has changed; please refresh and confirm again.',
        currentLevel: curLv,
      };
    }
    if (curLv >= MOUNT_MAX_LEVEL) {
      return { ok: false, code: 'MAX_LEVEL', error: 'Mount is already max level (5).', currentLevel: curLv };
    }

    const { costCoins, costShards } = getMountUpgradeCost(curLv, settings);
    if (
      input.expectedCostCoins === undefined ||
      input.expectedCostShards === undefined ||
      !Number.isFinite(input.expectedCostCoins) ||
      !Number.isFinite(input.expectedCostShards) ||
      Math.round(input.expectedCostCoins) !== costCoins ||
      Math.round(input.expectedCostShards) !== costShards
    ) {
      return {
        ok: false,
        code: 'COST_CHANGED',
        error: 'Mount upgrade cost has changed; please refresh and confirm again.',
        currentLevel: curLv,
        actualCostCoins: costCoins,
        actualCostShards: costShards,
      };
    }

    if (costShards > 0 && w.shards < costShards) {
      return { ok: false, code: 'INSUFFICIENT_SHARDS', error: `Need ${costShards} shards.` };
    }
    if (costCoins > 0 && !removeBalancePreferCashThenBank(guildId, userId, costCoins).ok) {
      return { ok: false, code: 'INSUFFICIENT_FUNDS', error: 'Insufficient balance.' };
    }
    if (costShards > 0 && !removeShards(guildId, userId, costShards)) {
      throw new Error('Failed to debit shards during mount upgrade');
    }

    const nextLv = curLv + 1;
    const upd = db
      .prepare(
        `UPDATE rpg_user_mounts
         SET level = ?
         WHERE guild_id = ? AND user_id = ? AND mount_key = ? AND level = ?`
      )
      .run(nextLv, guildId, userId, mountKey, curLv);
    if (upd.changes !== 1) {
      throw new Error('Concurrent mount level modification detected');
    }
    updateWallet(guildId, userId, { mountLevel: nextLv });
    if (costCoins > 0) {
      logTransaction(guildId, userId, 'mount', -costCoins, `Upgraded mount ${mountKey} to Lv.${nextLv}`);
    }
    return { ok: true, action: 'upgraded', level: nextLv, xp: savedXp, costCoins, costShards };
  });
  return tx.immediate();
}
