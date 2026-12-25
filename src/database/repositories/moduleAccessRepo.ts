// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Global Module Access Control Repository
// Licensed under MIT License

import { BOT_MODULE_KEYS, type BotModuleKey } from '../../config/moduleAccess.js';
import { getDb } from '../db.js';

export interface ModuleAllowlistEntry {
  guildId: string;
  addedAt: number;
  addedBy: string;
  note: string;
}

export interface ModuleAccessPolicy {
  moduleKey: BotModuleKey;
  isPublic: boolean;
  updatedAt: number | null;
  updatedBy: string;
  allowlist: ModuleAllowlistEntry[];
}

interface CacheState {
  dbRef: unknown;
  expiresAt: number;
  policies: Map<string, { isPublic: boolean; allowSet: Set<string> }>;
}

const CACHE_TTL_MS = 15_000;
let cacheState: CacheState | null = null;

export function invalidateModuleAccessCache(): void {
  cacheState = null;
}

function ensurePoliciesLoaded(): Map<string, { isPublic: boolean; allowSet: Set<string> }> {
  const db = getDb();
  const now = Date.now();
  if (cacheState && cacheState.dbRef === db && now < cacheState.expiresAt) {
    return cacheState.policies;
  }

  const policies = new Map<string, { isPublic: boolean; allowSet: Set<string> }>();
  for (const key of BOT_MODULE_KEYS) {
    policies.set(key, { isPublic: true, allowSet: new Set() });
  }

  try {
    const settingRows = db.prepare(
      'SELECT module_key, is_public FROM module_access_settings'
    ).all() as Array<{ module_key: string; is_public: number }>;
    for (const row of settingRows) {
      const entry = policies.get(row.module_key) ?? { isPublic: true, allowSet: new Set() };
      entry.isPublic = row.is_public !== 0;
      policies.set(row.module_key, entry);
    }

    const allowRows = db.prepare(
      'SELECT module_key, guild_id FROM module_access_allowlist'
    ).all() as Array<{ module_key: string; guild_id: string }>;
    for (const row of allowRows) {
      const entry = policies.get(row.module_key) ?? { isPublic: true, allowSet: new Set() };
      entry.allowSet.add(row.guild_id);
      policies.set(row.module_key, entry);
    }
  } catch {
    // Table may not exist during very early bootstrap/unit tests before migration
  }

  cacheState = { dbRef: db, expiresAt: now + CACHE_TTL_MS, policies };
  return policies;
}

export function isModuleAllowedForGuild(guildId: string, moduleKey: BotModuleKey): boolean {
  const policy = ensurePoliciesLoaded().get(moduleKey);
  if (!policy || policy.isPublic) return true;
  return policy.allowSet.has(guildId);
}

export function isGuildExplicitlyAllowlisted(guildId: string, moduleKey: BotModuleKey): boolean {
  const policy = ensurePoliciesLoaded().get(moduleKey);
  return Boolean(policy && policy.allowSet.has(guildId));
}

export function getAllowedModulesForGuild(guildId: string): Record<BotModuleKey, boolean> {
  const policies = ensurePoliciesLoaded();
  const out = {} as Record<BotModuleKey, boolean>;
  for (const key of BOT_MODULE_KEYS) {
    const p = policies.get(key);
    out[key] = !p || p.isPublic || p.allowSet.has(guildId);
  }
  return out;
}

export function listModuleAccessPolicies(): ModuleAccessPolicy[] {
  const db = getDb();
  const settingsMap = new Map<string, { is_public: number; updated_at: number; updated_by: string }>();
  const allowMap = new Map<string, ModuleAllowlistEntry[]>();

  const settingRows = db.prepare(
    'SELECT module_key, is_public, updated_at, updated_by FROM module_access_settings'
  ).all() as Array<{ module_key: string; is_public: number; updated_at: number; updated_by: string }>;
  for (const row of settingRows) {
    settingsMap.set(row.module_key, row);
  }

  const allowRows = db.prepare(
    'SELECT module_key, guild_id, added_at, added_by, note FROM module_access_allowlist ORDER BY added_at DESC'
  ).all() as Array<{ module_key: string; guild_id: string; added_at: number; added_by: string; note: string }>;
  for (const row of allowRows) {
    const list = allowMap.get(row.module_key) ?? [];
    list.push({
      guildId: row.guild_id,
      addedAt: row.added_at,
      addedBy: row.added_by ?? '',
      note: row.note ?? '',
    });
    allowMap.set(row.module_key, list);
  }

  return BOT_MODULE_KEYS.map(moduleKey => {
    const setting = settingsMap.get(moduleKey);
    return {
      moduleKey,
      isPublic: setting ? setting.is_public !== 0 : true,
      updatedAt: setting ? setting.updated_at : null,
      updatedBy: setting?.updated_by ?? '',
      allowlist: allowMap.get(moduleKey) ?? [],
    };
  });
}

export function setModulePublicAccess(moduleKey: BotModuleKey, isPublic: boolean, updatedBy: string): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO module_access_settings (module_key, is_public, updated_at, updated_by)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(module_key) DO UPDATE SET
      is_public = excluded.is_public,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by
  `).run(moduleKey, isPublic ? 1 : 0, Date.now(), updatedBy);
  invalidateModuleAccessCache();
}

export function addGuildToModuleAllowlist(
  moduleKey: BotModuleKey,
  guildId: string,
  addedBy: string,
  note = ''
): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO module_access_allowlist (module_key, guild_id, added_at, added_by, note)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(module_key, guild_id) DO UPDATE SET
      added_at = excluded.added_at,
      added_by = excluded.added_by,
      note = excluded.note
  `).run(moduleKey, guildId, Date.now(), addedBy, note.trim());
  invalidateModuleAccessCache();
}

export function removeGuildFromModuleAllowlist(moduleKey: BotModuleKey, guildId: string): boolean {
  const db = getDb();
  const info = db.prepare(
    'DELETE FROM module_access_allowlist WHERE module_key = ? AND guild_id = ?'
  ).run(moduleKey, guildId);
  invalidateModuleAccessCache();
  return info.changes > 0;
}
