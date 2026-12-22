// Copyright (c) 2025-2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Economy Repository (Atomic Transactions & RPG Wallet Stats)
// Licensed under MIT License

import { getDb } from '../db.js';

export interface UserWallet {
  guildId: string;
  userId: string;
  balance: number;
  bank: number;
  totalEarned: number;
  lastDaily: string | null;
  lastWork: string | null;
  dailyStreak: number;
  lastBankInterest: string | null;
  lastHunt: string | null;
  rpgXp: number;
  rpgLevel: number;
  pveWins: number;
  pveLosses: number;
  duelWins: number;
  duelLosses: number;
  shards: number;
  rpgClass: 'none' | 'warrior' | 'rogue' | 'mage' | 'guardian';
  rpgGender: 'male' | 'female';
  rpgAvatarMode: 'discord' | 'class';
  lastClassChange: number;
  petKey: 'fox' | 'wolf' | 'owl' | 'cat' | null;
  petLevel: number;
  petXp: number;
  lastRob: number;
  robWins: number;
  robLosses: number;
  lastRest: number;
  lastBankOpAt: number;
  bankOpsToday: number;
  bankOpsDay: string;
  activeTitle: string | null;
  mountKey: 'warhorse' | 'griffin' | 'panther' | 'stag' | null;
  mountLevel: number;
  mountXp: number;
}

export interface ShopItem {
  id: number;
  guildId: string;
  name: string;
  description: string;
  price: number;
  roleId: string | null;
  stock: number; // -1 = unlimited
  enabled: boolean;
  createdAt: string;
}

export type TransactionType =
  | 'daily'
  | 'work'
  | 'pay'
  | 'receive'
  | 'fee'
  | 'purchase'
  | 'admin'
  | 'gamble'
  | 'hunt'
  | 'drop'
  | 'interest'
  | 'duel'
  | 'birthday'
  | 'quest'
  | 'craft'
  | 'salvage'
  | 'market'
  | 'boss'
  | 'clan'
  | 'rob'
  | 'class'
  | 'pet'
  | 'mount'
  | 'achievement'
  | 'activity'
  | 'season';

export interface Transaction {
  id: number;
  guildId: string;
  userId: string;
  type: TransactionType;
  amount: number;
  description: string;
  createdAt: string;
}

export interface EconomySummary {
  walletsCount: number;
  totalCash: number;
  totalBank: number;
  totalCirculation: number;
  totalEarned: number;
  totalTransactions: number;
  activeDrops: number;
}

export const MAX_DAILY_BANK_INTEREST = 1000;

export function xpForNextRpgLevel(level: number): number {
  const lv = Math.max(1, Math.floor(level || 1));
  const delta = lv - 1;
  // Soft quadratic curve: Lv1=100, Lv5=560, Lv10=1585, Lv20=5135, Lv47=24710
  return Math.max(50, Math.round(100 + delta * 75 + delta * delta * 10));
}

// ==================== WALLET CRUD ====================

function ensureWalletRow(guildId: string, userId: string): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO economy_wallets (guild_id, user_id)
     VALUES (?, ?)
     ON CONFLICT(guild_id, user_id) DO NOTHING`
  ).run(guildId, userId);
}

export function getWallet(guildId: string, userId: string): UserWallet {
  const db = getDb();
  const row = db.prepare(
    `SELECT guild_id, user_id, balance, bank, total_earned, last_daily, last_work,
            daily_streak, last_bank_interest, last_hunt,
            rpg_xp, rpg_level, pve_wins, pve_losses, duel_wins, duel_losses,
            shards, rpg_class, rpg_gender, rpg_avatar_mode, last_class_change, pet_key, pet_level, pet_xp,
            last_rob, rob_wins, rob_losses, last_rest,
            last_bank_op_at, bank_ops_today, bank_ops_day,
            active_title, mount_key, mount_level, mount_xp
     FROM economy_wallets WHERE guild_id = ? AND user_id = ?`
  ).get(guildId, userId) as any;

  if (!row) {
    return {
      guildId,
      userId,
      balance: 0,
      bank: 0,
      totalEarned: 0,
      lastDaily: null,
      lastWork: null,
      dailyStreak: 0,
      lastBankInterest: null,
      lastHunt: null,
      rpgXp: 0,
      rpgLevel: 1,
      pveWins: 0,
      pveLosses: 0,
      duelWins: 0,
      duelLosses: 0,
      shards: 0,
      rpgClass: 'none',
      rpgGender: 'male',
      rpgAvatarMode: 'discord',
      lastClassChange: 0,
      petKey: null,
      petLevel: 1,
      petXp: 0,
      lastRob: 0,
      robWins: 0,
      robLosses: 0,
      lastRest: 0,
      lastBankOpAt: 0,
      bankOpsToday: 0,
      bankOpsDay: '',
      activeTitle: null,
      mountKey: null,
      mountLevel: 1,
      mountXp: 0,
    };
  }

  return mapRowToWallet(row);
}

export function updateWallet(
  guildId: string,
  userId: string,
  updates: Partial<Omit<UserWallet, 'guildId' | 'userId'>>
): void {
  const db = getDb();
  const tx = db.transaction(() => {
    const current = getWallet(guildId, userId);
    const merged = { ...current, ...updates };
    db.prepare(
      `INSERT INTO economy_wallets (
         guild_id, user_id, balance, bank, total_earned, last_daily, last_work,
         daily_streak, last_bank_interest, last_hunt,
         rpg_xp, rpg_level, pve_wins, pve_losses, duel_wins, duel_losses,
         shards, rpg_class, rpg_gender, rpg_avatar_mode, last_class_change, pet_key, pet_level, pet_xp,
         last_rob, rob_wins, rob_losses, last_rest,
         last_bank_op_at, bank_ops_today, bank_ops_day,
         active_title, mount_key, mount_level, mount_xp
       ) VALUES (${Array(35).fill('?').join(', ')})
       ON CONFLICT(guild_id, user_id) DO UPDATE SET
         balance = excluded.balance,
         bank = excluded.bank,
         total_earned = excluded.total_earned,
         last_daily = excluded.last_daily,
         last_work = excluded.last_work,
         daily_streak = excluded.daily_streak,
         last_bank_interest = excluded.last_bank_interest,
         last_hunt = excluded.last_hunt,
         rpg_xp = excluded.rpg_xp,
         rpg_level = excluded.rpg_level,
         pve_wins = excluded.pve_wins,
         pve_losses = excluded.pve_losses,
         duel_wins = excluded.duel_wins,
         duel_losses = excluded.duel_losses,
         shards = excluded.shards,
         rpg_class = excluded.rpg_class,
         rpg_gender = excluded.rpg_gender,
         rpg_avatar_mode = excluded.rpg_avatar_mode,
         last_class_change = excluded.last_class_change,
         pet_key = excluded.pet_key,
         pet_level = excluded.pet_level,
         pet_xp = excluded.pet_xp,
         last_rob = excluded.last_rob,
         rob_wins = excluded.rob_wins,
         rob_losses = excluded.rob_losses,
         last_rest = excluded.last_rest,
         last_bank_op_at = excluded.last_bank_op_at,
         bank_ops_today = excluded.bank_ops_today,
         bank_ops_day = excluded.bank_ops_day,
         active_title = excluded.active_title,
         mount_key = excluded.mount_key,
         mount_level = excluded.mount_level,
         mount_xp = excluded.mount_xp`
    ).run(
      guildId,
      userId,
      Math.max(0, Math.round(merged.balance)),
      Math.max(0, Math.round(merged.bank)),
      Math.max(0, Math.round(merged.totalEarned)),
      merged.lastDaily,
      merged.lastWork,
      Math.max(0, Math.round(merged.dailyStreak)),
      merged.lastBankInterest,
      merged.lastHunt,
      Math.max(0, Math.round(merged.rpgXp)),
      Math.max(1, Math.round(merged.rpgLevel)),
      Math.max(0, Math.round(merged.pveWins)),
      Math.max(0, Math.round(merged.pveLosses)),
      Math.max(0, Math.round(merged.duelWins)),
      Math.max(0, Math.round(merged.duelLosses)),
      Math.max(0, Math.round(merged.shards)),
      merged.rpgClass ?? 'none',
      merged.rpgGender === 'female' ? 'female' : 'male',
      merged.rpgAvatarMode === 'class' ? 'class' : 'discord',
      Math.max(0, Math.round(merged.lastClassChange ?? 0)),
      merged.petKey ?? null,
      Math.max(1, Math.round(merged.petLevel ?? 1)),
      Math.max(0, Math.round(merged.petXp ?? 0)),
      Math.max(0, Math.round(merged.lastRob ?? 0)),
      Math.max(0, Math.round(merged.robWins ?? 0)),
      Math.max(0, Math.round(merged.robLosses ?? 0)),
      Math.max(0, Math.round(merged.lastRest ?? 0)),
      Math.max(0, Math.round(merged.lastBankOpAt ?? 0)),
      Math.max(0, Math.round(merged.bankOpsToday ?? 0)),
      merged.bankOpsDay ?? '',
      merged.activeTitle ?? null,
      merged.mountKey ?? null,
      Math.max(1, Math.min(5, Math.round(merged.mountLevel ?? 1))),
      Math.max(0, Math.round(merged.mountXp ?? 0))
    );
  });
  tx();
}

export function addBalance(guildId: string, userId: string, amount: number): number {
  const delta = Math.round(amount);
  const db = getDb();
  const tx = db.transaction(() => {
    ensureWalletRow(guildId, userId);
    if (delta >= 0) {
      db.prepare(
        `UPDATE economy_wallets
         SET balance = balance + ?, total_earned = total_earned + ?
         WHERE guild_id = ? AND user_id = ?`
      ).run(delta, delta, guildId, userId);
    } else {
      db.prepare(
        `UPDATE economy_wallets
         SET balance = MAX(0, balance + ?)
         WHERE guild_id = ? AND user_id = ?`
      ).run(delta, guildId, userId);
    }
    const row = db.prepare(
      `SELECT balance FROM economy_wallets WHERE guild_id = ? AND user_id = ?`
    ).get(guildId, userId) as { balance: number };
    return row.balance;
  });
  return tx();
}

export function removeBalance(guildId: string, userId: string, amount: number): boolean {
  const debit = Math.round(amount);
  if (debit <= 0) return false;
  const db = getDb();
  const result = db.prepare(
    `UPDATE economy_wallets
     SET balance = balance - ?
     WHERE guild_id = ? AND user_id = ? AND balance >= ?`
  ).run(debit, guildId, userId, debit);
  return result.changes > 0;
}

/**
 * Atomically spends from cash (`balance`) first and covers any shortfall from `bank`.
 * Used for town investments & purchases (clans, shop, forge, classes, pets, market).
 * Robbery and gambling intentionally keep using cash-only `removeBalance`.
 */
export function removeBalancePreferCashThenBank(
  guildId: string,
  userId: string,
  amount: number
): { ok: boolean; fromCash: number; fromBank: number } {
  const debit = Math.round(amount);
  if (debit <= 0) return { ok: false, fromCash: 0, fromBank: 0 };
  const db = getDb();
  const tx = db.transaction(() => {
    ensureWalletRow(guildId, userId);
    const row = db
      .prepare(`SELECT balance, bank FROM economy_wallets WHERE guild_id = ? AND user_id = ?`)
      .get(guildId, userId) as { balance: number; bank: number };
    if (row.balance + row.bank < debit) {
      return { ok: false, fromCash: 0, fromBank: 0 };
    }
    const fromCash = Math.min(row.balance, debit);
    const fromBank = debit - fromCash;
    db.prepare(
      `UPDATE economy_wallets
       SET balance = balance - ?, bank = bank - ?
       WHERE guild_id = ? AND user_id = ? AND balance >= ? AND bank >= ?`
    ).run(fromCash, fromBank, guildId, userId, fromCash, fromBank);
    return { ok: true, fromCash, fromBank };
  });
  return tx();
}

/**
 * Refunds exact amounts back to cash (`balance`) and `bank` without inflating `total_earned`.
 */
export function refundBalanceToSources(
  guildId: string,
  userId: string,
  fromCash: number,
  fromBank: number
): void {
  const cash = Math.max(0, Math.round(fromCash));
  const bank = Math.max(0, Math.round(fromBank));
  if (cash === 0 && bank === 0) return;
  const db = getDb();
  const tx = db.transaction(() => {
    ensureWalletRow(guildId, userId);
    db.prepare(
      `UPDATE economy_wallets
       SET balance = balance + ?, bank = bank + ?
       WHERE guild_id = ? AND user_id = ?`
    ).run(cash, bank, guildId, userId);
  });
  tx();
}

/**
 * Restores 1 unit of stock for a limited-stock shop item (stock >= 0).
 * Does not modify unlimited items (stock = -1).
 */
export function restoreShopItemStock(itemId: number): boolean {
  const db = getDb();
  const res = db
    .prepare(`UPDATE economy_shop SET stock = stock + 1 WHERE id = ? AND stock >= 0`)
    .run(itemId);
  return res.changes > 0;
}

export function addShards(guildId: string, userId: string, amount: number): number {
  const delta = Math.round(amount);
  const db = getDb();
  const tx = db.transaction(() => {
    ensureWalletRow(guildId, userId);
    db.prepare(
      `UPDATE economy_wallets SET shards = MAX(0, shards + ?) WHERE guild_id = ? AND user_id = ?`
    ).run(delta, guildId, userId);
    const row = db.prepare(`SELECT shards FROM economy_wallets WHERE guild_id = ? AND user_id = ?`).get(guildId, userId) as { shards: number };
    return row.shards;
  });
  return tx();
}

export function removeShards(guildId: string, userId: string, amount: number): boolean {
  const debit = Math.round(amount);
  if (debit <= 0) return false;
  const db = getDb();
  const res = db.prepare(
    `UPDATE economy_wallets SET shards = shards - ? WHERE guild_id = ? AND user_id = ? AND shards >= ?`
  ).run(debit, guildId, userId, debit);
  return res.changes > 0;
}

export function setWalletBalances(
  guildId: string,
  userId: string,
  balance: number,
  bank?: number
): UserWallet {
  const db = getDb();
  const tx = db.transaction(() => {
    ensureWalletRow(guildId, userId);
    const safeBalance = Math.max(0, Math.round(balance));
    if (bank !== undefined) {
      const safeBank = Math.max(0, Math.round(bank));
      db.prepare(
        `UPDATE economy_wallets SET balance = ?, bank = ? WHERE guild_id = ? AND user_id = ?`
      ).run(safeBalance, safeBank, guildId, userId);
    } else {
      db.prepare(
        `UPDATE economy_wallets SET balance = ? WHERE guild_id = ? AND user_id = ?`
      ).run(safeBalance, guildId, userId);
    }
    return getWallet(guildId, userId);
  });
  return tx();
}

export function transferBalance(
  guildId: string,
  fromId: string,
  toUserId: string,
  amount: number,
  feeRate: number = 0
): boolean {
  const result = transferBalanceDetailed(guildId, fromId, toUserId, amount, feeRate);
  return result.success;
}

export function transferBalanceDetailed(
  guildId: string,
  fromId: string,
  toUserId: string,
  amount: number,
  feeRate: number = 0
): { success: boolean; fee: number; netAmount: number } {
  const gross = Math.round(amount);
  if (gross <= 0 || fromId === toUserId) return { success: false, fee: 0, netAmount: 0 };
  const clampedRate = Math.min(0.5, Math.max(0, feeRate));
  const fee = Math.floor(gross * clampedRate);
  const netAmount = Math.max(0, gross - fee);

  const db = getDb();
  const tx = db.transaction(() => {
    const debit = db.prepare(
      `UPDATE economy_wallets
       SET balance = balance - ?
       WHERE guild_id = ? AND user_id = ? AND balance >= ?`
    ).run(gross, guildId, fromId, gross);

    if (debit.changes === 0) {
      return { success: false, fee: 0, netAmount: 0 };
    }

    ensureWalletRow(guildId, toUserId);
    db.prepare(
      `UPDATE economy_wallets
       SET balance = balance + ?, total_earned = total_earned + ?
       WHERE guild_id = ? AND user_id = ?`
    ).run(netAmount, netAmount, guildId, toUserId);

    return { success: true, fee, netAmount };
  });
  return tx();
}

export function depositToBank(guildId: string, userId: string, amount: number): boolean {
  const debit = Math.round(amount);
  if (debit <= 0) return false;
  const db = getDb();
  const result = db.prepare(
    `UPDATE economy_wallets
     SET balance = balance - ?, bank = bank + ?
     WHERE guild_id = ? AND user_id = ? AND balance >= ?`
  ).run(debit, debit, guildId, userId, debit);
  return result.changes > 0;
}

export function withdrawFromBank(guildId: string, userId: string, amount: number): boolean {
  const debit = Math.round(amount);
  if (debit <= 0) return false;
  const db = getDb();
  const result = db.prepare(
    `UPDATE economy_wallets
     SET bank = bank - ?, balance = balance + ?
     WHERE guild_id = ? AND user_id = ? AND bank >= ?`
  ).run(debit, debit, guildId, userId, debit);
  return result.changes > 0;
}

export function addRpgXp(
  guildId: string,
  userId: string,
  xpGain: number
): { level: number; xp: number; leveledUp: boolean; levelsGained: number } {
  const gain = Math.max(0, Math.round(xpGain));
  const db = getDb();
  const tx = db.transaction(() => {
    ensureWalletRow(guildId, userId);
    const wallet = getWallet(guildId, userId);
    let level = Math.max(1, wallet.rpgLevel);
    let xp = Math.max(0, wallet.rpgXp) + gain;
    let levelsGained = 0;

    while (xp >= xpForNextRpgLevel(level)) {
      xp -= xpForNextRpgLevel(level);
      level += 1;
      levelsGained += 1;
    }

    db.prepare(
      `UPDATE economy_wallets SET rpg_xp = ?, rpg_level = ? WHERE guild_id = ? AND user_id = ?`
    ).run(xp, level, guildId, userId);

    return { level, xp, leveledUp: levelsGained > 0, levelsGained };
  });
  return tx();
}

export function recordPveResult(guildId: string, userId: string, won: boolean): void {
  const db = getDb();
  ensureWalletRow(guildId, userId);
  const col = won ? 'pve_wins' : 'pve_losses';
  db.prepare(
    `UPDATE economy_wallets SET ${col} = ${col} + 1, last_hunt = ? WHERE guild_id = ? AND user_id = ?`
  ).run(new Date().toISOString(), guildId, userId);
}

export function recordDuelOutcome(
  guildId: string,
  winnerId: string,
  loserId: string,
  betAmount: number,
  taxRate: number = 0.05
): { winnerGain: number; loserLoss: number; tax: number } {
  const db = getDb();
  const tx = db.transaction(() => {
    ensureWalletRow(guildId, winnerId);
    ensureWalletRow(guildId, loserId);

    let winnerGain = 0;
    let loserLoss = 0;
    let tax = 0;

    if (betAmount > 0) {
      const loserWallet = getWallet(guildId, loserId);
      const winnerWallet = getWallet(guildId, winnerId);
      const safeBet = Math.min(Math.round(betAmount), loserWallet.balance, winnerWallet.balance);
      if (safeBet > 0) {
        loserLoss = safeBet;
        tax = Math.floor(safeBet * Math.min(0.5, Math.max(0, taxRate)));
        winnerGain = Math.max(0, safeBet - tax);

        db.prepare(
          `UPDATE economy_wallets SET balance = balance - ? WHERE guild_id = ? AND user_id = ? AND balance >= ?`
        ).run(loserLoss, guildId, loserId, loserLoss);
        db.prepare(
          `UPDATE economy_wallets SET balance = balance + ?, total_earned = total_earned + ? WHERE guild_id = ? AND user_id = ?`
        ).run(winnerGain, winnerGain, guildId, winnerId);

        logTransaction(guildId, winnerId, 'duel', winnerGain, `Won duel against ${loserId}`);
        logTransaction(guildId, loserId, 'duel', -loserLoss, `Lost duel against ${winnerId}`);
      }
    }

    db.prepare(
      `UPDATE economy_wallets SET duel_wins = duel_wins + 1 WHERE guild_id = ? AND user_id = ?`
    ).run(guildId, winnerId);
    db.prepare(
      `UPDATE economy_wallets SET duel_losses = duel_losses + 1 WHERE guild_id = ? AND user_id = ?`
    ).run(guildId, loserId);

    return { winnerGain, loserLoss, tax };
  });
  return tx();
}

export function awardBankInterestForGuild(
  guildId: string,
  interestRate: number,
  intervalHours: number
): { paidUsers: number; totalInterest: number } {
  const rate = Math.max(0, Math.min(1, interestRate));
  if (rate <= 0) return { paidUsers: 0, totalInterest: 0 };

  const intervalMs = Math.max(1, intervalHours) * 60 * 60 * 1000;
  const now = Date.now();
  const nowIso = new Date(now).toISOString();

  const db = getDb();
  const tx = db.transaction(() => {
    const rows = db.prepare(
      `SELECT user_id, bank, last_bank_interest
       FROM economy_wallets
       WHERE guild_id = ? AND bank > 0`
    ).all(guildId) as Array<{ user_id: string; bank: number; last_bank_interest: string | null }>;

    let paidUsers = 0;
    let totalInterest = 0;

    const updateStmt = db.prepare(
      `UPDATE economy_wallets
       SET bank = bank + ?, total_earned = total_earned + ?, last_bank_interest = ?
       WHERE guild_id = ? AND user_id = ?`
    );
    const logStmt = db.prepare(
      `INSERT INTO economy_transactions (guild_id, user_id, type, amount, description)
       VALUES (?, ?, 'interest', ?, ?)`
    );

    for (const row of rows) {
      if (row.last_bank_interest) {
        const lastMs = new Date(row.last_bank_interest).getTime();
        if (!Number.isNaN(lastMs) && now - lastMs < intervalMs) continue;
      } else {
        // Initialize timer on first eligible tick without retroactive burst
        db.prepare(
          `UPDATE economy_wallets SET last_bank_interest = ? WHERE guild_id = ? AND user_id = ?`
        ).run(nowIso, guildId, row.user_id);
        continue;
      }

      const interest = Math.min(MAX_DAILY_BANK_INTEREST, Math.floor(row.bank * rate));
      if (interest <= 0) continue;

      updateStmt.run(interest, interest, nowIso, guildId, row.user_id);
      logStmt.run(guildId, row.user_id, interest, `Bank interest (${(rate * 100).toFixed(1)}%)`);
      paidUsers += 1;
      totalInterest += interest;
    }

    return { paidUsers, totalInterest };
  });
  return tx();
}

export function getTopBalances(
  guildId: string,
  limit: number = 10
): Array<{ userId: string; balance: number; bank: number; rpgLevel: number }> {
  const db = getDb();
  const rows = db.prepare(
    `SELECT user_id, balance, bank, rpg_level FROM economy_wallets
     WHERE guild_id = ? ORDER BY (balance + bank) DESC LIMIT ?`
  ).all(guildId, limit) as any[];

  return rows.map(r => ({
    userId: r.user_id,
    balance: r.balance,
    bank: r.bank,
    rpgLevel: r.rpg_level ?? 1,
  }));
}

export function searchWallets(guildId: string, query: string = '', limit: number = 50): UserWallet[] {
  const db = getDb();
  const q = query.trim();
  const safeLimit = Math.min(100, Math.max(1, limit));
  const rows = q
    ? db.prepare(
        `SELECT guild_id, user_id, balance, bank, total_earned, last_daily, last_work,
                daily_streak, last_bank_interest, last_hunt,
                rpg_xp, rpg_level, pve_wins, pve_losses, duel_wins, duel_losses,
                shards, rpg_class, rpg_gender, rpg_avatar_mode, last_class_change, pet_key, pet_level, pet_xp,
                last_rob, rob_wins, rob_losses, last_rest,
                last_bank_op_at, bank_ops_today, bank_ops_day
         FROM economy_wallets
         WHERE guild_id = ? AND user_id LIKE ?
         ORDER BY (balance + bank) DESC LIMIT ?`
      ).all(guildId, `%${q}%`, safeLimit)
    : db.prepare(
        `SELECT guild_id, user_id, balance, bank, total_earned, last_daily, last_work,
                daily_streak, last_bank_interest, last_hunt,
                rpg_xp, rpg_level, pve_wins, pve_losses, duel_wins, duel_losses,
                shards, rpg_class, rpg_gender, rpg_avatar_mode, last_class_change, pet_key, pet_level, pet_xp,
                last_rob, rob_wins, rob_losses, last_rest,
                last_bank_op_at, bank_ops_today, bank_ops_day
         FROM economy_wallets
         WHERE guild_id = ?
         ORDER BY (balance + bank) DESC LIMIT ?`
      ).all(guildId, safeLimit);

  return (rows as any[]).map(mapRowToWallet);
}

export function getEconomySummary(guildId: string): EconomySummary {
  const db = getDb();
  const walletRow = db.prepare(
    `SELECT COUNT(*) AS wallets_count,
            COALESCE(SUM(balance), 0) AS total_cash,
            COALESCE(SUM(bank), 0) AS total_bank,
            COALESCE(SUM(total_earned), 0) AS total_earned
     FROM economy_wallets WHERE guild_id = ?`
  ).get(guildId) as any;

  const txRow = db.prepare(
    `SELECT COUNT(*) AS total_tx FROM economy_transactions WHERE guild_id = ?`
  ).get(guildId) as { total_tx: number };

  const dropRow = db.prepare(
    `SELECT COUNT(*) AS active_drops FROM rpg_drops
     WHERE guild_id = ? AND claimed_by IS NULL AND expires_at > ?`
  ).get(guildId, Date.now()) as { active_drops: number };

  const totalCash = walletRow?.total_cash ?? 0;
  const totalBank = walletRow?.total_bank ?? 0;
  return {
    walletsCount: walletRow?.wallets_count ?? 0,
    totalCash,
    totalBank,
    totalCirculation: totalCash + totalBank,
    totalEarned: walletRow?.total_earned ?? 0,
    totalTransactions: txRow?.total_tx ?? 0,
    activeDrops: dropRow?.active_drops ?? 0,
  };
}

export function resetGuildEconomy(guildId: string): { walletsDeleted: number; transactionsDeleted: number } {
  const db = getDb();
  const tx = db.transaction(() => {
    const w = db.prepare(`DELETE FROM economy_wallets WHERE guild_id = ?`).run(guildId);
    const t = db.prepare(`DELETE FROM economy_transactions WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM rpg_drops WHERE guild_id = ?`).run(guildId);
    return { walletsDeleted: w.changes, transactionsDeleted: t.changes };
  });
  return tx();
}

// ==================== SHOP CRUD ====================

export function createShopItem(
  guildId: string,
  name: string,
  description: string,
  price: number,
  roleId: string | null = null,
  stock: number = -1
): number {
  const db = getDb();
  const result = db.prepare(
    `INSERT INTO economy_shop (guild_id, name, description, price, role_id, stock, enabled)
     VALUES (?, ?, ?, ?, ?, ?, 1)`
  ).run(guildId, name, description, price, roleId, stock);
  return result.lastInsertRowid as number;
}

export function getShopItem(id: number): ShopItem | null {
  const db = getDb();
  const row = db.prepare(
    `SELECT id, guild_id, name, description, price, role_id, stock, enabled, created_at
     FROM economy_shop WHERE id = ?`
  ).get(id) as any;
  return row ? mapRowToShopItem(row) : null;
}

export function getShopItems(guildId: string, enabledOnly: boolean = true): ShopItem[] {
  const db = getDb();
  let query = `SELECT id, guild_id, name, description, price, role_id, stock, enabled, created_at
               FROM economy_shop WHERE guild_id = ?`;
  if (enabledOnly) query += ` AND enabled = 1`;
  query += ` ORDER BY price ASC`;

  const rows = db.prepare(query).all(guildId) as any[];
  return rows.map(mapRowToShopItem);
}

export function updateShopItem(
  id: number,
  updates: Partial<Pick<ShopItem, 'name' | 'description' | 'price' | 'roleId' | 'stock' | 'enabled'>>
): boolean {
  const db = getDb();
  const setParts: string[] = [];
  const values: any[] = [];

  if (updates.name !== undefined) { setParts.push('name = ?'); values.push(updates.name); }
  if (updates.description !== undefined) { setParts.push('description = ?'); values.push(updates.description); }
  if (updates.price !== undefined) { setParts.push('price = ?'); values.push(updates.price); }
  if (updates.roleId !== undefined) { setParts.push('role_id = ?'); values.push(updates.roleId); }
  if (updates.stock !== undefined) { setParts.push('stock = ?'); values.push(updates.stock); }
  if (updates.enabled !== undefined) { setParts.push('enabled = ?'); values.push(updates.enabled ? 1 : 0); }

  if (setParts.length === 0) return false;

  values.push(id);
  const result = db.prepare(`UPDATE economy_shop SET ${setParts.join(', ')} WHERE id = ?`).run(...values);
  return result.changes > 0;
}

export function deleteShopItem(id: number): boolean {
  const db = getDb();
  const result = db.prepare(`DELETE FROM economy_shop WHERE id = ?`).run(id);
  return result.changes > 0;
}

export function purchaseItem(
  guildId: string,
  userId: string,
  itemId: number
): { success: boolean; error?: string; item?: ShopItem } {
  const db = getDb();
  const tx = db.transaction(() => {
    const item = getShopItem(itemId);
    if (!item || item.guildId !== guildId) return { success: false, error: 'Item not found' };
    if (!item.enabled) return { success: false, error: 'Item is not available' };
    if (item.stock === 0) return { success: false, error: 'Item is out of stock' };

    const spend = removeBalancePreferCashThenBank(guildId, userId, item.price);
    if (!spend.ok) {
      return { success: false, error: 'Insufficient balance' };
    }

    if (item.stock > 0) {
      const stockUpdate = db.prepare(
        `UPDATE economy_shop SET stock = stock - 1 WHERE id = ? AND stock > 0`
      ).run(itemId);
      if (stockUpdate.changes === 0) {
        throw new Error('OUT_OF_STOCK');
      }
    }

    logTransaction(guildId, userId, 'purchase', -item.price, `Purchased ${item.name}`);
    return { success: true, item };
  });

  try {
    return tx();
  } catch (err: any) {
    if (err?.message === 'OUT_OF_STOCK') {
      return { success: false, error: 'Item is out of stock' };
    }
    throw err;
  }
}

// ==================== TRANSACTIONS ====================

export function logTransaction(
  guildId: string,
  userId: string,
  type: Transaction['type'],
  amount: number,
  description: string
): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO economy_transactions (guild_id, user_id, type, amount, description)
     VALUES (?, ?, ?, ?, ?)`
  ).run(guildId, userId, type, Math.round(amount), description);
}

export function getTransactions(guildId: string, userId: string, limit: number = 10): Transaction[] {
  const db = getDb();
  const rows = db.prepare(
    `SELECT id, guild_id, user_id, type, amount, description, created_at
     FROM economy_transactions WHERE guild_id = ? AND user_id = ?
     ORDER BY id DESC LIMIT ?`
  ).all(guildId, userId, limit) as any[];

  return rows.map(mapRowToTransaction);
}

export function getRecentTransactions(
  guildId: string,
  limit: number = 50,
  userId?: string
): Transaction[] {
  const db = getDb();
  const safeLimit = Math.min(200, Math.max(1, limit));
  const rows = userId
    ? db.prepare(
        `SELECT id, guild_id, user_id, type, amount, description, created_at
         FROM economy_transactions
         WHERE guild_id = ? AND user_id = ?
         ORDER BY id DESC LIMIT ?`
      ).all(guildId, userId, safeLimit)
    : db.prepare(
        `SELECT id, guild_id, user_id, type, amount, description, created_at
         FROM economy_transactions
         WHERE guild_id = ?
         ORDER BY id DESC LIMIT ?`
      ).all(guildId, safeLimit);

  return (rows as any[]).map(mapRowToTransaction);
}

export const DEFAULT_TRANSACTION_RETENTION_DAYS = 90;

export function pruneOldTransactions(
  retentionDays: number = DEFAULT_TRANSACTION_RETENTION_DAYS,
  batchSize: number = 5000
): number {
  const safeDays = Math.max(1, Math.round(retentionDays));
  const safeBatch = Math.max(1, Math.min(50_000, Math.round(batchSize)));
  const db = getDb();
  const result = db.prepare(
    `DELETE FROM economy_transactions
     WHERE id IN (
       SELECT id FROM economy_transactions
       WHERE created_at < datetime('now', ?)
       LIMIT ?
     )`
  ).run(`-${safeDays} days`, safeBatch);
  return result.changes;
}

// ==================== HELPERS ====================

function mapRowToWallet(row: any): UserWallet {
  return {
    guildId: row.guild_id,
    userId: row.user_id,
    balance: row.balance ?? 0,
    bank: row.bank ?? 0,
    totalEarned: row.total_earned ?? 0,
    lastDaily: row.last_daily ?? null,
    lastWork: row.last_work ?? null,
    dailyStreak: row.daily_streak ?? 0,
    lastBankInterest: row.last_bank_interest ?? null,
    lastHunt: row.last_hunt ?? null,
    rpgXp: row.rpg_xp ?? 0,
    rpgLevel: Math.max(1, row.rpg_level ?? 1),
    pveWins: row.pve_wins ?? 0,
    pveLosses: row.pve_losses ?? 0,
    duelWins: row.duel_wins ?? 0,
    duelLosses: row.duel_losses ?? 0,
    shards: row.shards ?? 0,
    rpgClass: (['warrior', 'rogue', 'mage', 'guardian'].includes(row.rpg_class) ? row.rpg_class : 'none'),
    rpgGender: row.rpg_gender === 'female' ? 'female' : 'male',
    rpgAvatarMode: row.rpg_avatar_mode === 'class' ? 'class' : 'discord',
    lastClassChange: row.last_class_change ?? 0,
    petKey: (['fox', 'wolf', 'owl', 'cat'].includes(row.pet_key) ? row.pet_key : null),
    petLevel: Math.max(1, row.pet_level ?? 1),
    petXp: row.pet_xp ?? 0,
    lastRob: row.last_rob ?? 0,
    robWins: row.rob_wins ?? 0,
    robLosses: row.rob_losses ?? 0,
    lastRest: row.last_rest ?? 0,
    lastBankOpAt: row.last_bank_op_at ?? 0,
    bankOpsToday: row.bank_ops_today ?? 0,
    bankOpsDay: row.bank_ops_day ?? '',
    activeTitle: row.active_title ?? null,
    mountKey: (['warhorse', 'griffin', 'panther', 'stag'].includes(row.mount_key) ? row.mount_key : null),
    mountLevel: Math.max(1, Math.min(5, row.mount_level ?? 1)),
    mountXp: row.mount_xp ?? 0,
  };
}

function mapRowToShopItem(row: any): ShopItem {
  return {
    id: row.id,
    guildId: row.guild_id,
    name: row.name,
    description: row.description,
    price: row.price,
    roleId: row.role_id,
    stock: row.stock,
    enabled: row.enabled === 1,
    createdAt: row.created_at,
  };
}

function mapRowToTransaction(row: any): Transaction {
  return {
    id: row.id,
    guildId: row.guild_id,
    userId: row.user_id,
    type: row.type as Transaction['type'],
    amount: row.amount,
    description: row.description,
    createdAt: row.created_at,
  };
}
