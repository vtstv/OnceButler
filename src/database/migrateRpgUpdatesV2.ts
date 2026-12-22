// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - RPG V2 Migrations (Gear Instances, Potions V2, Mounts, Titles)
// Licensed under MIT License

import type Database from 'better-sqlite3';

const INVENTORY_INSTANCES_FLAG = 'rpg_inventory_instances_v1';
const POTION_PRICES_V2_FLAG = 'rpg_potion_prices_v2';

export const BALANCED_POTION_PRICES: Record<string, number> = {
  '🧪 Minor Energy Potion': 50,      // +15 energy → 3.33 / energy
  '🧪 Energy Potion': 90,            // +30 energy → 3.00 / energy (-10%)
  '🧪 Greater Energy Potion': 135,   // +50 energy → 2.70 / energy (-19%)
  '💊 Mood Booster': 60,             // +20 mood   → 3.00 / mood
  '💊 Greater Mood Booster': 105,    // +40 mood   → 2.63 / mood (-12%)
  '✨ Elixir of Restoration': 235,   // +50/+50    → 2.35 / unit
};

export function runRpgUpdatesV2Migrations(db: Database.Database): void {
  // 1. Wallet columns for equipped title & active mount
  const walletCols = [
    'ALTER TABLE economy_wallets ADD COLUMN active_title TEXT DEFAULT NULL',
    'ALTER TABLE economy_wallets ADD COLUMN mount_key TEXT DEFAULT NULL',
    'ALTER TABLE economy_wallets ADD COLUMN mount_level INTEGER DEFAULT 1',
    'ALTER TABLE economy_wallets ADD COLUMN mount_xp INTEGER DEFAULT 0',
  ];
  for (const sql of walletCols) {
    try {
      db.exec(sql);
    } catch (e: any) {
      if (!String(e?.message || '').includes('duplicate column')) throw e;
    }
  }

  // 2. Persistent mounts collection table (mirrors rpg_user_pets)
  db.exec(`
    CREATE TABLE IF NOT EXISTS rpg_user_mounts (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      mount_key TEXT NOT NULL,
      level INTEGER NOT NULL DEFAULT 1,
      xp INTEGER NOT NULL DEFAULT 0,
      acquired_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, user_id, mount_key)
    );
  `);

  db.prepare(`
    INSERT OR IGNORE INTO rpg_user_mounts (guild_id, user_id, mount_key, level, xp, acquired_at)
    SELECT guild_id, user_id, mount_key, MAX(1, COALESCE(mount_level, 1)), COALESCE(mount_xp, 0), ?
    FROM economy_wallets
    WHERE mount_key IS NOT NULL AND mount_key != ''
  `).run(Date.now());

  // 3. Per-instance user_inventory migration (removes UNIQUE(guild_id, user_id, item_id) for gear)
  migrateUserInventoryInstances(db);

  // 4. Bulk-discount potion pricing rebalance
  migratePotionPricesV2(db);
}

function migrateUserInventoryInstances(db: Database.Database): void {
  const flag = db
    .prepare('SELECT value FROM bot_global_settings WHERE key = ?')
    .get(INVENTORY_INSTANCES_FLAG) as { value: string } | undefined;
  if (flag?.value === '1') return;

  const tableMeta = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'user_inventory'`)
    .get() as { sql?: string } | undefined;

  if (!tableMeta?.sql) return;

  // Check if the UNIQUE(guild_id, user_id, item_id) constraint still exists
  const hasUniqueTriple = /UNIQUE\s*\(\s*guild_id\s*,\s*user_id\s*,\s*item_id\s*\)/i.test(tableMeta.sql);
  if (!hasUniqueTriple) {
    db.exec(`CREATE INDEX IF NOT EXISTS idx_user_inventory_item ON user_inventory(guild_id, user_id, item_id)`);
    db.prepare(
      `INSERT INTO bot_global_settings (key, value, updated_at)
       VALUES (?, '1', ?)
       ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at`
    ).run(INVENTORY_INSTANCES_FLAG, Date.now());
    return;
  }

  const prevFk = db.pragma('foreign_keys', { simple: true }) as number;
  db.pragma('foreign_keys = OFF');
  try {
    const tx = db.transaction(() => {
      db.exec(`
        CREATE TABLE user_inventory_v2 (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          guild_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          item_id INTEGER NOT NULL,
          quantity INTEGER DEFAULT 1,
          equipped INTEGER DEFAULT 0,
          equip_slot TEXT DEFAULT NULL,
          upgrade_level INTEGER DEFAULT 0,
          acquired_at TEXT DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (item_id) REFERENCES item_definitions(id) ON DELETE CASCADE
        );
      `);

      const existingRows = db
        .prepare(
          `SELECT ui.id, ui.guild_id, ui.user_id, ui.item_id, ui.quantity,
                  ui.equipped, ui.equip_slot, ui.upgrade_level, ui.acquired_at,
                  id.type AS item_type
           FROM user_inventory ui
           LEFT JOIN item_definitions id ON id.id = ui.item_id
           ORDER BY ui.id ASC`
        )
        .all() as Array<{
        id: number;
        guild_id: string;
        user_id: string;
        item_id: number;
        quantity: number;
        equipped: number;
        equip_slot: string | null;
        upgrade_level: number;
        acquired_at: string | null;
        item_type: string | null;
      }>;

      const insertWithId = db.prepare(`
        INSERT INTO user_inventory_v2 (id, guild_id, user_id, item_id, quantity, equipped, equip_slot, upgrade_level, acquired_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertExtra = db.prepare(`
        INSERT INTO user_inventory_v2 (guild_id, user_id, item_id, quantity, equipped, equip_slot, upgrade_level, acquired_at)
        VALUES (?, ?, ?, 1, 0, NULL, ?, ?)
      `);

      // Pass 1: preserve original IDs for every existing row first (prevents AUTOINCREMENT collisions)
      const extrasToInsert: Array<{
        guild_id: string;
        user_id: string;
        item_id: number;
        upgrade_level: number;
        acquired_at: string;
        count: number;
      }> = [];

      for (const r of existingRows) {
        const isPotion = r.item_type === 'potion';
        const qty = Math.max(1, r.quantity ?? 1);
        const lv = Math.max(0, r.upgrade_level ?? 0);
        const acq = r.acquired_at ?? new Date().toISOString();

        if (isPotion) {
          insertWithId.run(r.id, r.guild_id, r.user_id, r.item_id, qty, 0, null, 0, acq);
        } else {
          insertWithId.run(r.id, r.guild_id, r.user_id, r.item_id, 1, r.equipped ? 1 : 0, r.equip_slot ?? null, lv, acq);
          if (qty > 1) {
            extrasToInsert.push({
              guild_id: r.guild_id,
              user_id: r.user_id,
              item_id: r.item_id,
              upgrade_level: lv,
              acquired_at: acq,
              count: qty - 1,
            });
          }
        }
      }

      // Pass 2: split extra gear copies into fresh auto-incremented rows
      for (const ex of extrasToInsert) {
        for (let i = 0; i < ex.count; i++) {
          insertExtra.run(ex.guild_id, ex.user_id, ex.item_id, ex.upgrade_level, ex.acquired_at);
        }
      }

      db.exec(`DROP TABLE user_inventory`);
      db.exec(`ALTER TABLE user_inventory_v2 RENAME TO user_inventory`);
      db.exec(`CREATE INDEX IF NOT EXISTS idx_user_inventory_user ON user_inventory(guild_id, user_id)`);
      db.exec(`CREATE INDEX IF NOT EXISTS idx_user_inventory_equipped ON user_inventory(guild_id, user_id, equipped)`);
      db.exec(`CREATE INDEX IF NOT EXISTS idx_user_inventory_item ON user_inventory(guild_id, user_id, item_id)`);

      db.prepare(
        `INSERT INTO bot_global_settings (key, value, updated_at)
         VALUES (?, '1', ?)
         ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at`
      ).run(INVENTORY_INSTANCES_FLAG, Date.now());
    });
    tx();
    console.log('[MIGRATION] Converted user_inventory gear rows to per-instance rows (potions remain stacked).');
  } finally {
    if (prevFk) db.pragma('foreign_keys = ON');
  }
}

function migratePotionPricesV2(db: Database.Database): void {
  const flag = db
    .prepare('SELECT value FROM bot_global_settings WHERE key = ?')
    .get(POTION_PRICES_V2_FLAG) as { value: string } | undefined;
  if (flag?.value === '1') return;

  const defaultCount = db
    .prepare('SELECT COUNT(*) as c FROM item_definitions WHERE is_default = 1')
    .get() as { c: number };
  if (defaultCount.c === 0) return;

  const tx = db.transaction(() => {
    const upd = db.prepare(`UPDATE item_definitions SET price = ? WHERE is_default = 1 AND name = ?`);
    for (const [name, price] of Object.entries(BALANCED_POTION_PRICES)) {
      upd.run(price, name);
    }
    db.prepare(
      `INSERT INTO bot_global_settings (key, value, updated_at)
       VALUES (?, '1', ?)
       ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at`
    ).run(POTION_PRICES_V2_FLAG, Date.now());
  });
  tx();
  console.log('[MIGRATION] Rebalanced default RPG potion prices (bulk discount tiers).');
}
