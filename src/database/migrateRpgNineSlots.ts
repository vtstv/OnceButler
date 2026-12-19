// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - One-time 9-Slot Classic RPG Equipment Migration
// Licensed under MIT License

import type Database from 'better-sqlite3';
import { DEFAULT_RPG_ITEMS } from './repositories/inventoryRepo.js';

const MIGRATION_FLAG_KEY = 'rpg_9slot_migration_v1';

export function migrateRpgNineSlots(db: Database.Database): void {
  const alreadyDone = db
    .prepare('SELECT value FROM bot_global_settings WHERE key = ?')
    .get(MIGRATION_FLAG_KEY) as { value: string } | undefined;

  if (alreadyDone?.value === '1') {
    return;
  }

  // On a brand-new DB where seedDefaultItems() has not run yet, skip inserting
  // partial items here so seedDefaultItems() seeds the full catalog cleanly.
  const defaultCountRow = db
    .prepare('SELECT COUNT(*) as count FROM item_definitions WHERE is_default = 1')
    .get() as { count: number };

  if (defaultCountRow.count === 0) {
    return;
  }

  const tx = db.transaction(() => {
    const updateExisting = db.prepare(`
      UPDATE item_definitions
      SET type = ?,
          rarity = ?,
          price = ?,
          attack_bonus = ?,
          defense_bonus = ?,
          health_bonus = ?,
          crit_chance_bonus = ?,
          energy_restore = ?,
          mood_restore = ?
      WHERE is_default = 1 AND name = ?
    `);

    const existsByName = db.prepare(
      'SELECT id FROM item_definitions WHERE is_default = 1 AND name = ? LIMIT 1'
    );

    const insertMissing = db.prepare(`
      INSERT INTO item_definitions
      (guild_id, name, description, type, rarity, price, attack_bonus, defense_bonus,
       health_bonus, crit_chance_bonus, energy_restore, mood_restore, is_default, enabled)
      VALUES ('global', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1)
    `);

    for (const item of DEFAULT_RPG_ITEMS) {
      const atk = item.stats.attackBonus ?? 0;
      const def = item.stats.defenseBonus ?? 0;
      const hp = item.stats.healthBonus ?? 0;
      const crit = item.stats.critChanceBonus ?? 0;
      const energy = item.stats.energyRestore ?? 0;
      const mood = item.stats.moodRestore ?? 0;

      const existing = existsByName.get(item.name) as { id: number } | undefined;
      if (existing) {
        // Re-slot and rebalance existing default items in place to preserve player item_ids
        updateExisting.run(
          item.type,
          item.rarity,
          item.price,
          atk,
          def,
          hp,
          crit,
          energy,
          mood,
          item.name
        );
      } else {
        insertMissing.run(
          item.name,
          item.description,
          item.type,
          item.rarity,
          item.price,
          atk,
          def,
          hp,
          crit,
          energy,
          mood
        );
      }
    }

    // Backfill user_inventory.equip_slot for all currently equipped rows with NULL equip_slot
    const equippedRows = db
      .prepare(`
        SELECT ui.id, ui.guild_id, ui.user_id, id.type
        FROM user_inventory ui
        JOIN item_definitions id ON ui.item_id = id.id
        WHERE ui.equipped = 1 AND ui.equip_slot IS NULL
        ORDER BY ui.guild_id, ui.user_id, ui.id
      `)
      .all() as Array<{ id: number; guild_id: string; user_id: string; type: string }>;

    const setSlot = db.prepare('UPDATE user_inventory SET equip_slot = ? WHERE id = ?');
    const clearEquipped = db.prepare('UPDATE user_inventory SET equipped = 0, equip_slot = NULL WHERE id = ?');

    const occupiedByUser = new Map<string, Set<string>>();
    const existingSlotted = db
      .prepare(`
        SELECT guild_id, user_id, equip_slot
        FROM user_inventory
        WHERE equipped = 1 AND equip_slot IS NOT NULL
      `)
      .all() as Array<{ guild_id: string; user_id: string; equip_slot: string }>;

    for (const row of existingSlotted) {
      const key = `${row.guild_id}:${row.user_id}`;
      let set = occupiedByUser.get(key);
      if (!set) {
        set = new Set<string>();
        occupiedByUser.set(key, set);
      }
      set.add(row.equip_slot);
    }

    for (const row of equippedRows) {
      const key = `${row.guild_id}:${row.user_id}`;
      let set = occupiedByUser.get(key);
      if (!set) {
        set = new Set<string>();
        occupiedByUser.set(key, set);
      }

      let targetSlot: string | null = null;
      if (row.type === 'ring') {
        targetSlot = !set.has('ring1') ? 'ring1' : !set.has('ring2') ? 'ring2' : null;
      } else if (row.type === 'accessory') {
        targetSlot = !set.has('amulet') ? 'amulet' : null;
      } else if (
        row.type === 'weapon' ||
        row.type === 'offhand' ||
        row.type === 'head' ||
        row.type === 'armor' ||
        row.type === 'gloves' ||
        row.type === 'boots' ||
        row.type === 'amulet'
      ) {
        targetSlot = !set.has(row.type) ? row.type : null;
      }

      if (targetSlot) {
        set.add(targetSlot);
        setSlot.run(targetSlot, row.id);
      } else {
        clearEquipped.run(row.id);
      }
    }

    db.prepare(`
      INSERT INTO bot_global_settings (key, value, updated_at)
      VALUES (?, '1', ?)
      ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at
    `).run(MIGRATION_FLAG_KEY, Date.now());
  });

  tx();
  console.log('[MIGRATION] Applied 9-slot classic RPG equipment catalog and equip_slot backfill.');
}
