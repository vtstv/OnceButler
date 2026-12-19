// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Bank Limits Service (Cooldown, Daily Cap, Withdraw Fee)
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { getWallet, logTransaction, type UserWallet } from '../database/repositories/economyRepo.js';
import type { GuildSettings } from '../database/repositories/settingsRepo.js';

export type BankOpError = 'disabled' | 'invalid_amount' | 'insufficient_funds' | 'cooldown' | 'daily_limit';

export interface BankOpResult {
  ok: boolean;
  error?: BankOpError;
  amount?: number;
  fee?: number;
  netReceived?: number;
  nextReadyAtMs?: number;
  opsUsedToday?: number;
  dailyLimit?: number;
}

export function getUtcDayKey(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function getBankStatus(wallet: UserWallet, settings: GuildSettings, nowMs: number = Date.now()) {
  const cooldownMin = Math.max(0, Math.min(1440, settings.economyBankCooldownMinutes ?? 0));
  const dailyLimit = Math.max(0, Math.min(100, settings.economyBankDailyLimit ?? 0));
  const withdrawFeePct = Math.max(0, Math.min(50, settings.economyBankWithdrawFeePct ?? 0));
  const todayKey = getUtcDayKey(nowMs);
  const opsUsedToday = wallet.bankOpsDay === todayKey ? (wallet.bankOpsToday ?? 0) : 0;
  const readyAtMs = cooldownMin > 0 && wallet.lastBankOpAt > 0
    ? wallet.lastBankOpAt + cooldownMin * 60_000
    : 0;
  return {
    cooldownMin,
    dailyLimit,
    withdrawFeePct,
    opsUsedToday,
    readyAtMs,
    todayKey,
  };
}

function checkLimits(wallet: UserWallet, settings: GuildSettings, nowMs: number): BankOpResult | null {
  const st = getBankStatus(wallet, settings, nowMs);
  if (st.cooldownMin > 0 && st.readyAtMs > nowMs) {
    return {
      ok: false,
      error: 'cooldown',
      nextReadyAtMs: st.readyAtMs,
      opsUsedToday: st.opsUsedToday,
      dailyLimit: st.dailyLimit,
    };
  }
  if (st.dailyLimit > 0 && st.opsUsedToday >= st.dailyLimit) {
    return {
      ok: false,
      error: 'daily_limit',
      opsUsedToday: st.opsUsedToday,
      dailyLimit: st.dailyLimit,
    };
  }
  return null;
}

export function executeBankDeposit(
  guildId: string,
  userId: string,
  amount: number,
  settings: GuildSettings,
  source: 'web' | 'discord' = 'web',
  nowMs: number = Date.now()
): BankOpResult {
  if (!settings.enableEconomy || !settings.economyEnableBank) {
    return { ok: false, error: 'disabled' };
  }
  const safe = Math.floor(amount);
  if (!Number.isFinite(safe) || safe <= 0) return { ok: false, error: 'invalid_amount' };

  const db = getDb();
  const tx = db.transaction((): BankOpResult => {
    const wallet = getWallet(guildId, userId);
    const blocked = checkLimits(wallet, settings, nowMs);
    if (blocked) return blocked;

    if (wallet.balance < safe) return { ok: false, error: 'insufficient_funds' };
    const st = getBankStatus(wallet, settings, nowMs);
    const nextOps = st.opsUsedToday + 1;

    db.prepare(`
      UPDATE economy_wallets
      SET balance = balance - ?, bank = bank + ?, last_bank_op_at = ?, bank_ops_today = ?, bank_ops_day = ?
      WHERE guild_id = ? AND user_id = ? AND balance >= ?
    `).run(safe, safe, nowMs, nextOps, st.todayKey, guildId, userId, safe);

    logTransaction(guildId, userId, 'admin', safe, `Bank deposit (${source})`);
    return {
      ok: true,
      amount: safe,
      fee: 0,
      netReceived: safe,
      opsUsedToday: nextOps,
      dailyLimit: st.dailyLimit,
      nextReadyAtMs: st.cooldownMin > 0 ? nowMs + st.cooldownMin * 60_000 : 0,
    };
  });

  return tx();
}

export function executeBankWithdraw(
  guildId: string,
  userId: string,
  amount: number,
  settings: GuildSettings,
  source: 'web' | 'discord' = 'web',
  nowMs: number = Date.now()
): BankOpResult {
  if (!settings.enableEconomy || !settings.economyEnableBank) {
    return { ok: false, error: 'disabled' };
  }
  const safe = Math.floor(amount);
  if (!Number.isFinite(safe) || safe <= 0) return { ok: false, error: 'invalid_amount' };

  const db = getDb();
  const tx = db.transaction((): BankOpResult => {
    const wallet = getWallet(guildId, userId);
    const blocked = checkLimits(wallet, settings, nowMs);
    if (blocked) return blocked;

    if (wallet.bank < safe) return { ok: false, error: 'insufficient_funds' };
    const st = getBankStatus(wallet, settings, nowMs);
    const fee = st.withdrawFeePct > 0 ? Math.floor((safe * st.withdrawFeePct) / 100) : 0;
    const netReceived = Math.max(0, safe - fee);
    const nextOps = st.opsUsedToday + 1;

    db.prepare(`
      UPDATE economy_wallets
      SET bank = bank - ?, balance = balance + ?, last_bank_op_at = ?, bank_ops_today = ?, bank_ops_day = ?
      WHERE guild_id = ? AND user_id = ? AND bank >= ?
    `).run(safe, netReceived, nowMs, nextOps, st.todayKey, guildId, userId, safe);

    logTransaction(
      guildId,
      userId,
      'admin',
      netReceived,
      fee > 0 ? `Bank withdrawal (${source}, fee ${fee})` : `Bank withdrawal (${source})`
    );
    return {
      ok: true,
      amount: safe,
      fee,
      netReceived,
      opsUsedToday: nextOps,
      dailyLimit: st.dailyLimit,
      nextReadyAtMs: st.cooldownMin > 0 ? nowMs + st.cooldownMin * 60_000 : 0,
    };
  });

  return tx();
}
