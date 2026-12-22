// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - RPG Contracts Progression & Atomic Execution Service
// Licensed under MIT License

import { getDb } from '../database/db.js';
import { addBalance, addRpgXp, addShards, getWallet, logTransaction } from '../database/repositories/economyRepo.js';
import { getCombatStats, getEquippedItems } from '../database/repositories/inventoryRepo.js';
import { getMemberStats, upsertMemberStats } from '../database/repositories/memberStatsRepo.js';
import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import { randomInt } from '../utils/random.js';
import { getUnlockedAchievements, unlockAchievement } from './rpgAchievements.js';
import { generateBattleLog, resolveWeaponRarity, type BattleChoreography } from './rpgBattleChoreography.js';
import { getActiveModifiers } from './rpgClassesPets.js';
import { getNextQuestResetAt, getQuestDateKey } from './rpgQuestsService.js';
import {
  CONTRACT_APPROACHES,
  CONTRACT_CHALLENGE_ACHIEVEMENT_ID,
  CONTRACT_CRIT_MULTIPLIER,
  CONTRACT_DAILY_WIN_LIMIT,
  CONTRACT_EXCHANGE_OFFERS,
  CONTRACT_PLAYER_ROLL_MAX,
  CONTRACT_PLAYER_ROLL_MIN,
  CONTRACT_TARGETS,
  CONTRACT_TIER_REWARDS,
  evaluateContractApproach,
  getContractCooldownMs,
  getContractExchangeOffer,
  getContractTarget,
  getEffectiveContractRewards,
  type ContractApproach,
  type ContractApproachEval,
  type ContractCombatInput,
  type ContractExchangeOffer,
  type ContractModifierKey,
  type ContractRewardChoice,
  type ContractTargetConfig,
  type ContractTier,
  type ContractTierRewardConfig,
  type ContractTraitKey,
} from './rpgContractsConfig.js';

export type ContractRngFn = (min: number, max: number) => number;

export interface ContractTargetStateView {
  id: string;
  tier: ContractTier;
  isChallenge: boolean;
  traitKey: ContractTraitKey;
  modifierKey: ContractModifierKey | null;
  emoji: string;
  unlocked: boolean;
  cleared: boolean;
  isRepeat?: boolean;
  wins: number;
  losses: number;
  scoutTreasures: number;
  enemyPower: number;
  energyCost: number;
  rewardCoins: number;
  xpReward: number;
  repeatTokens: number;
  recommendedApproach: ContractApproach;
  approaches: ContractApproachEval[];
}

export interface ContractTierRewardState {
  tier: ContractTier;
  unlocked: boolean;
  cleared: boolean;
  rewardClaimed: ContractRewardChoice | null;
  pendingChoice: boolean;
  shards: number;
  tokens: number;
}

export interface ContractsStateView {
  enabled: boolean;
  eliteUnlocked: boolean;
  tokens: number;
  energy: number;
  challengeCleared: boolean;
  challengeAchievementId: string;
  challengeAchievementUnlocked: boolean;
  cooldownMs: number;
  nextAttemptAtMs: number | null;
  dailyWinsUsed: number;
  dailyWinLimit: number;
  dailyResetAtMs: number;
  nextTargetId: string | null;
  targets: ContractTargetStateView[];
  tierRewards: ContractTierRewardState[];
  exchangeOffers: ContractExchangeOffer[];
}

export interface ContractAttemptResult {
  ok: boolean;
  reused?: boolean;
  code?:
    | 'DISABLED'
    | 'TARGET_NOT_FOUND'
    | 'LOCKED'
    | 'STALE_OFFER'
    | 'NO_ENERGY'
    | 'COOLDOWN'
    | 'DAILY_LIMIT'
    | 'INVALID_APPROACH';
  error?: string;
  requiredEnergy?: number;
  nextAttemptAtMs?: number;
  dailyResetAtMs?: number;
  dailyWinsUsed?: number;
  dailyWinLimit?: number;
  actualOffer?: {
    targetId: string;
    approach: ContractApproach;
    energyCost: number;
    enemyPower: number;
    winChancePct: number;
  };
  attempt?: {
    idempotencyKey: string;
    targetId: string;
    tier: ContractTier;
    isChallenge: boolean;
    approach: ContractApproach;
    won: boolean;
    crit: boolean;
    playerPower: number;
    enemyPower: number;
    winChancePct: number;
    energySpent: number;
    coinsEarned: number;
    xpEarned: number;
    tokensEarned: number;
    scoutTreasureFound: boolean;
    scoutTreasureCoins: number;
    newLevel: number;
    leveledUp: boolean;
    unlockedNextTier: ContractTier | null;
    unlockedChallenge: boolean;
    tierRewardNowPending: ContractTier | null;
    challengeAchievementUnlocked: boolean;
    adviceKey: string | null;
    nextTargetId: string | null;
    battleLog?: BattleChoreography;
  };
}

interface ProgressRow {
  guild_id: string;
  user_id: string;
  elite_unlocked_at: number | null;
  tokens: number;
  tier1_reward_claimed: string | null;
  tier2_reward_claimed: string | null;
  tier3_reward_claimed: string | null;
  challenge_cleared_at: number | null;
  updated_at: number;
}

interface TargetRow {
  target_id: string;
  wins: number;
  losses: number;
  scout_treasures: number;
  first_cleared_at: number | null;
}

/**
 * Checks whether economy_transactions contains a CONFIRMED elite ('boss') hunt win
 * that is provably NOT a lucky scout treasure roll.
 * - Matches `%(boss/attack)` and `%(boss/stealth)` only.
 * - Explicitly ignores `%(boss/scout)` and incomplete/legacy descriptions.
 */
export function hasConfirmedEliteHuntWin(guildId: string, userId: string): boolean {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT 1 FROM economy_transactions
       WHERE guild_id = ? AND user_id = ? AND type = 'hunt'
         AND (description LIKE '%(boss/attack)' OR description LIKE '%(boss/stealth)')
       LIMIT 1`
    )
    .get(guildId, userId);
  return Boolean(row);
}

/**
 * Permanently records that the player unlocked Contracts Tier I via a confirmed
 * non-scout elite hunt win (protects unlock from future transaction pruning).
 */
export function markContractsEliteUnlocked(guildId: string, userId: string, nowMs: number = Date.now()): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO rpg_contract_progress (guild_id, user_id, elite_unlocked_at, tokens, updated_at)
     VALUES (?, ?, ?, 0, ?)
     ON CONFLICT(guild_id, user_id) DO UPDATE SET
       elite_unlocked_at = COALESCE(rpg_contract_progress.elite_unlocked_at, excluded.elite_unlocked_at),
       updated_at = excluded.updated_at`
  ).run(guildId, userId, nowMs, nowMs);
}

function ensureProgressRow(guildId: string, userId: string, nowMs: number = Date.now()): ProgressRow {
  const db = getDb();
  db.prepare(
    `INSERT OR IGNORE INTO rpg_contract_progress (guild_id, user_id, tokens, updated_at)
     VALUES (?, ?, 0, ?)`
  ).run(guildId, userId, nowMs);

  let row = db
    .prepare(`SELECT * FROM rpg_contract_progress WHERE guild_id = ? AND user_id = ?`)
    .get(guildId, userId) as ProgressRow;

  if (!row.elite_unlocked_at && hasConfirmedEliteHuntWin(guildId, userId)) {
    db.prepare(
      `UPDATE rpg_contract_progress SET elite_unlocked_at = ?, updated_at = ?
       WHERE guild_id = ? AND user_id = ? AND elite_unlocked_at IS NULL`
    ).run(nowMs, nowMs, guildId, userId);
    row = db
      .prepare(`SELECT * FROM rpg_contract_progress WHERE guild_id = ? AND user_id = ?`)
      .get(guildId, userId) as ProgressRow;
  }
  return row;
}

function loadTargetRowsMap(guildId: string, userId: string): Map<string, TargetRow> {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT target_id, wins, losses, scout_treasures, first_cleared_at
       FROM rpg_contract_targets
       WHERE guild_id = ? AND user_id = ?`
    )
    .all(guildId, userId) as TargetRow[];
  return new Map(rows.map((r) => [r.target_id, r]));
}

function isTierCleared(tier: ContractTier, targetMap: Map<string, TargetRow>): boolean {
  return CONTRACT_TARGETS.some(
    (t) => !t.isChallenge && t.tier === tier && (targetMap.get(t.id)?.wins ?? 0) > 0
  );
}

function isTargetUnlocked(
  target: ContractTargetConfig,
  eliteUnlocked: boolean,
  targetMap: Map<string, TargetRow>
): boolean {
  if (!eliteUnlocked) return false;
  if (target.isChallenge) return isTierCleared(3, targetMap);
  if (target.tier === 1) return true;
  if (target.tier === 2) return isTierCleared(1, targetMap);
  return isTierCleared(2, targetMap);
}

function getTierRewardClaimed(row: ProgressRow, tier: ContractTier): ContractRewardChoice | null {
  const raw =
    tier === 1
      ? row.tier1_reward_claimed
      : tier === 2
        ? row.tier2_reward_claimed
        : row.tier3_reward_claimed;
  return raw === 'shards' || raw === 'tokens' ? raw : null;
}

function buildPlayerCombatInput(guildId: string, userId: string): ContractCombatInput {
  const w = getWallet(guildId, userId);
  const c = getCombatStats(guildId, userId);
  const m = getActiveModifiers(guildId, userId);
  return {
    level: w.rpgLevel,
    attackBonus: c.attackBonus,
    defenseBonus: c.defenseBonus,
    healthBonus: c.healthBonus,
    critChanceBonus: c.critChanceBonus,
    atkMult: m.atkMult,
    defMult: m.defMult,
    hpMult: m.hpMult,
    critBonus: m.critBonus,
  };
}

function resolveNextTargetId(
  targetViews: ContractTargetStateView[],
  currentTargetId?: string
): string | null {
  if (currentTargetId) {
    const cur = targetViews.find((t) => t.id === currentTargetId);
    if (cur && !cur.isChallenge && cur.tier < 3) {
      const nextTierTarget = targetViews.find((t) => !t.isChallenge && t.tier === cur.tier + 1 && t.unlocked && !t.cleared);
      if (nextTierTarget) return nextTierTarget.id;
    }
    if (cur && !cur.isChallenge && cur.tier === 3) {
      const chal = targetViews.find((t) => t.isChallenge && t.unlocked && !t.cleared);
      if (chal) return chal.id;
    }
  }
  const firstUnclearedUnlocked = targetViews.find((t) => t.unlocked && !t.cleared);
  return firstUnclearedUnlocked?.id ?? targetViews.find((t) => t.unlocked)?.id ?? null;
}

function getCurrentQuestDayStartMs(nowMs: number): number {
  const curKey = getQuestDateKey(nowMs);
  let lo = nowMs - 28 * 3_600_000;
  let hi = nowMs;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (getQuestDateKey(mid) === curKey) {
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return hi;
}

function getContractActivityLimits(
  guildId: string,
  userId: string,
  mountCooldownReductionPct: number,
  nowMs: number
): {
  cooldownMs: number;
  nextAttemptAtMs: number | null;
  dailyWinsUsed: number;
  dailyWinLimit: number;
  dailyResetAtMs: number;
} {
  const db = getDb();
  const cooldownMs = getContractCooldownMs(mountCooldownReductionPct);
  const lastRow = db
    .prepare(
      `SELECT MAX(created_at) AS last_at FROM rpg_contract_attempts
       WHERE guild_id = ? AND user_id = ?`
    )
    .get(guildId, userId) as { last_at: number | null } | undefined;
  const lastAt = lastRow?.last_at ?? null;
  const nextAttemptAtMs = lastAt && nowMs < lastAt + cooldownMs ? lastAt + cooldownMs : null;

  const dayStartMs = getCurrentQuestDayStartMs(nowMs);
  const dailyResetAtMs = getNextQuestResetAt(nowMs);
  const winRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM rpg_contract_attempts
       WHERE guild_id = ? AND user_id = ? AND won = 1 AND created_at >= ? AND created_at <= ?`
    )
    .get(guildId, userId, dayStartMs, nowMs) as { cnt: number } | undefined;

  return {
    cooldownMs,
    nextAttemptAtMs,
    dailyWinsUsed: winRow?.cnt ?? 0,
    dailyWinLimit: CONTRACT_DAILY_WIN_LIMIT,
    dailyResetAtMs,
  };
}

export function getContractsState(
  guildId: string,
  userId: string,
  settings: GuildSettings,
  nowMs: number = Date.now()
): ContractsStateView {
  const enabled = Boolean(settings.enableEconomy && settings.economyEnableRpg && settings.economyEnableContracts);
  const progress = ensureProgressRow(guildId, userId, nowMs);
  const targetMap = loadTargetRowsMap(guildId, userId);
  const playerInput = buildPlayerCombatInput(guildId, userId);
  const mods = getActiveModifiers(guildId, userId);
  const limits = getContractActivityLimits(guildId, userId, mods.huntCdReductionPct, nowMs);
  const stats = getMemberStats(guildId, userId);
  const unlockedAchs = getUnlockedAchievements(guildId, userId);
  const eliteUnlocked = Boolean(progress.elite_unlocked_at);

  const targets: ContractTargetStateView[] = CONTRACT_TARGETS.map((t) => {
    const tr = targetMap.get(t.id);
    const unlocked = isTargetUnlocked(t, eliteUnlocked, targetMap);
    const cleared = (tr?.wins ?? 0) > 0;
    const eff = getEffectiveContractRewards(t, cleared);
    return {
      id: t.id,
      tier: t.tier,
      isChallenge: t.isChallenge,
      traitKey: t.traitKey,
      modifierKey: t.modifierKey,
      emoji: t.emoji,
      unlocked,
      cleared,
      isRepeat: cleared,
      wins: tr?.wins ?? 0,
      losses: tr?.losses ?? 0,
      scoutTreasures: tr?.scout_treasures ?? 0,
      enemyPower: t.enemyPower,
      energyCost: t.energyCost,
      rewardCoins: eff.coins,
      xpReward: eff.xp,
      repeatTokens: eff.tokens,
      recommendedApproach: t.recommendedApproach,
      approaches: CONTRACT_APPROACHES.map((ap) => evaluateContractApproach(playerInput, t, ap, cleared)),
    };
  });

  const tierRewards: ContractTierRewardState[] = ([1, 2, 3] as ContractTier[]).map((tier) => {
    const cfg: ContractTierRewardConfig = CONTRACT_TIER_REWARDS[tier];
    const unlocked = tier === 1 ? eliteUnlocked : eliteUnlocked && isTierCleared((tier - 1) as ContractTier, targetMap);
    const cleared = isTierCleared(tier, targetMap);
    const claimed = getTierRewardClaimed(progress, tier);
    return {
      tier,
      unlocked,
      cleared,
      rewardClaimed: claimed,
      pendingChoice: cleared && !claimed,
      shards: cfg.shards,
      tokens: cfg.tokens,
    };
  });

  return {
    enabled,
    eliteUnlocked,
    tokens: progress.tokens,
    energy: Math.round(stats.energy),
    challengeCleared: Boolean(progress.challenge_cleared_at),
    challengeAchievementId: CONTRACT_CHALLENGE_ACHIEVEMENT_ID,
    challengeAchievementUnlocked: unlockedAchs.includes(CONTRACT_CHALLENGE_ACHIEVEMENT_ID),
    cooldownMs: limits.cooldownMs,
    nextAttemptAtMs: limits.nextAttemptAtMs,
    dailyWinsUsed: limits.dailyWinsUsed,
    dailyWinLimit: limits.dailyWinLimit,
    dailyResetAtMs: limits.dailyResetAtMs,
    nextTargetId: resolveNextTargetId(targets),
    targets,
    tierRewards,
    exchangeOffers: [...CONTRACT_EXCHANGE_OFFERS],
  };
}

function combatStatsForLog(player: ContractCombatInput): number {
  return Math.max(0, Math.round(player.defenseBonus));
}

function getDefeatAdviceKey(target: ContractTargetConfig, approach: ContractApproach): string {
  if (target.modifierKey === 'no_crit' && approach !== 'stealth') {
    return 'challenge_no_crit_flank';
  }
  if (target.modifierKey === 'no_crit') {
    return 'challenge_no_crit_gear';
  }
  if (approach !== target.recommendedApproach) {
    return target.recommendedApproach === 'stealth' ? 'try_stealth' : 'try_defense_attack';
  }
  return target.recommendedApproach === 'stealth' ? 'upgrade_atk_crit' : 'upgrade_def_hp';
}

export function executeContractAttempt(params: {
  guildId: string;
  userId: string;
  targetId: string;
  approach: ContractApproach;
  expectedEnergyCost: number;
  expectedEnemyPower: number;
  idempotencyKey: string;
  settings: GuildSettings;
  rng?: ContractRngFn;
  nowMs?: number;
}): ContractAttemptResult {
  const { guildId, userId, targetId, approach, expectedEnergyCost, expectedEnemyPower, idempotencyKey, settings } = params;
  const rng = params.rng ?? randomInt;
  const nowMs = params.nowMs ?? Date.now();

  if (!settings.enableEconomy || !settings.economyEnableRpg || !settings.economyEnableContracts) {
    return { ok: false, code: 'DISABLED', error: 'Contracts are disabled on this server.' };
  }
  if (!CONTRACT_APPROACHES.includes(approach)) {
    return { ok: false, code: 'INVALID_APPROACH', error: 'Invalid approach.' };
  }
  const target = getContractTarget(targetId);
  if (!target) {
    return { ok: false, code: 'TARGET_NOT_FOUND', error: 'Contract target not found.' };
  }

  const db = getDb();
  const tx = db.transaction((): ContractAttemptResult => {
    // 1. Idempotency check FIRST — replay never spends energy or grants rewards twice
    const existing = db
      .prepare(
        `SELECT result_json FROM rpg_contract_attempts
         WHERE guild_id = ? AND user_id = ? AND idempotency_key = ?`
      )
      .get(guildId, userId, idempotencyKey) as { result_json: string } | undefined;
    if (existing) {
      return {
        ok: true,
        reused: true,
        attempt: JSON.parse(existing.result_json),
      };
    }

    const progress = ensureProgressRow(guildId, userId, nowMs);
    const targetMap = loadTargetRowsMap(guildId, userId);
    const eliteUnlocked = Boolean(progress.elite_unlocked_at);

    if (!isTargetUnlocked(target, eliteUnlocked, targetMap)) {
      return { ok: false, code: 'LOCKED', error: 'This contract target is locked.' };
    }

    // 1b. Enforce shared cooldown & daily victory limit (checked after idempotency so safe retries succeed!)
    const mods = getActiveModifiers(guildId, userId);
    const limits = getContractActivityLimits(guildId, userId, mods.huntCdReductionPct, nowMs);
    if (limits.nextAttemptAtMs !== null) {
      return {
        ok: false,
        code: 'COOLDOWN',
        error: 'Contracts are on cooldown.',
        nextAttemptAtMs: limits.nextAttemptAtMs,
      };
    }
    if (limits.dailyWinsUsed >= limits.dailyWinLimit) {
      return {
        ok: false,
        code: 'DAILY_LIMIT',
        error: 'Daily contract win limit reached.',
        dailyResetAtMs: limits.dailyResetAtMs,
        dailyWinsUsed: limits.dailyWinsUsed,
        dailyWinLimit: limits.dailyWinLimit,
      };
    }

    const existingTargetRow = targetMap.get(target.id);
    const isRepeat = (existingTargetRow?.wins ?? 0) > 0;
    const effRewards = getEffectiveContractRewards(target, isRepeat);

    // 2. Validate that the confirmed offer matches current server config & power preview
    const playerInput = buildPlayerCombatInput(guildId, userId);
    const evaluation = evaluateContractApproach(playerInput, target, approach, isRepeat);
    if (
      Math.round(expectedEnergyCost) !== target.energyCost ||
      Math.round(expectedEnemyPower) !== target.enemyPower
    ) {
      return {
        ok: false,
        code: 'STALE_OFFER',
        error: 'Contract offer changed; please confirm the updated terms.',
        actualOffer: {
          targetId: target.id,
          approach,
          energyCost: target.energyCost,
          enemyPower: target.enemyPower,
          winChancePct: evaluation.winChancePct,
        },
      };
    }

    // 3. Check & debit energy atomically
    const memberStats = getMemberStats(guildId, userId);
    if (memberStats.energy < target.energyCost) {
      return {
        ok: false,
        code: 'NO_ENERGY',
        error: 'Not enough energy.',
        requiredEnergy: target.energyCost,
      };
    }
    memberStats.energy = Math.max(0, memberStats.energy - target.energyCost);

    // 4. Resolve combat using EXACTLY the same formula as `evaluateContractApproach`
    const critRoll = rng(1, 100);
    const crit = evaluation.critChancePct > 0 && critRoll <= evaluation.critChancePct;
    const pRoll = rng(CONTRACT_PLAYER_ROLL_MIN, CONTRACT_PLAYER_ROLL_MAX);
    const eRoll = rng(-target.enemySpread, target.enemySpread);
    const playerPower = Math.round((evaluation.basePower + pRoll) * (crit ? CONTRACT_CRIT_MULTIPLIER : 1));
    const enemyPower = Math.max(1, evaluation.effectiveEnemyPower + eRoll);
    const won = playerPower >= enemyPower;

    // Scout treasure roll happens ONLY when combat was NOT won; NEVER counts as victory!
    let scoutTreasureFound = false;
    let scoutTreasureCoins = 0;
    if (!won && approach === 'scout' && effRewards.scoutTreasureCoins > 0) {
      const treasureRoll = rng(1, 100);
      if (treasureRoll <= target.scoutTreasureChancePct) {
        scoutTreasureFound = true;
        scoutTreasureCoins = effRewards.scoutTreasureCoins;
      }
    }

    if (won) {
      memberStats.mood = Math.min(100, memberStats.mood + 3);
    } else {
      memberStats.mood = Math.max(0, memberStats.mood - 2);
    }
    upsertMemberStats(memberStats);

    const prevTier1Cleared = isTierCleared(1, targetMap);
    const prevTier2Cleared = isTierCleared(2, targetMap);
    const prevTier3Cleared = isTierCleared(3, targetMap);
    const prevTierCleared = !target.isChallenge && isTierCleared(target.tier, targetMap);

    // 5. Record target stats (no rewards for repeat losses!)
    db.prepare(
      `INSERT INTO rpg_contract_targets (guild_id, user_id, target_id, wins, losses, scout_treasures, first_cleared_at, last_attempt_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(guild_id, user_id, target_id) DO UPDATE SET
         wins = wins + excluded.wins,
         losses = losses + excluded.losses,
         scout_treasures = scout_treasures + excluded.scout_treasures,
         first_cleared_at = COALESCE(rpg_contract_targets.first_cleared_at, excluded.first_cleared_at),
         last_attempt_at = excluded.last_attempt_at`
    ).run(
      guildId,
      userId,
      target.id,
      won ? 1 : 0,
      won ? 0 : 1,
      scoutTreasureFound ? 1 : 0,
      won ? nowMs : null,
      nowMs
    );

    let coinsEarned = 0;
    let xpEarned = 0;
    let tokensEarned = 0;
    let leveledUp = false;
    let newLevel = getWallet(guildId, userId).rpgLevel;
    let unlockedNextTier: ContractTier | null = null;
    let unlockedChallenge = false;
    let tierRewardNowPending: ContractTier | null = null;
    let challengeAchievementUnlocked = false;

    if (won) {
      coinsEarned = effRewards.coins;
      xpEarned = effRewards.xp;
      tokensEarned = effRewards.tokens;
      if (coinsEarned > 0) {
        addBalance(guildId, userId, coinsEarned);
        logTransaction(guildId, userId, 'hunt', coinsEarned, `Contract victory: ${target.id} (${approach}${isRepeat ? ', repeat' : ''})`);
      }
      if (xpEarned > 0) {
        const xpRes = addRpgXp(guildId, userId, xpEarned);
        newLevel = xpRes.level;
        leveledUp = xpRes.leveledUp;
      }

      db.prepare(
        `UPDATE rpg_contract_progress
         SET tokens = tokens + ?,
             challenge_cleared_at = CASE WHEN ? THEN COALESCE(challenge_cleared_at, ?) ELSE challenge_cleared_at END,
             updated_at = ?
         WHERE guild_id = ? AND user_id = ?`
      ).run(tokensEarned, target.isChallenge ? 1 : 0, nowMs, nowMs, guildId, userId);

      if (!target.isChallenge) {
        if (target.tier === 1 && !prevTier1Cleared) unlockedNextTier = 2;
        if (target.tier === 2 && !prevTier2Cleared) unlockedNextTier = 3;
        if (target.tier === 3 && !prevTier3Cleared) unlockedChallenge = true;
        if (!prevTierCleared && !getTierRewardClaimed(progress, target.tier)) {
          tierRewardNowPending = target.tier;
        }
      } else {
        const ach = unlockAchievement(guildId, userId, CONTRACT_CHALLENGE_ACHIEVEMENT_ID);
        challengeAchievementUnlocked = Boolean(ach);
      }
    } else if (scoutTreasureFound && scoutTreasureCoins > 0) {
      coinsEarned = scoutTreasureCoins;
      addBalance(guildId, userId, scoutTreasureCoins);
      logTransaction(guildId, userId, 'hunt', scoutTreasureCoins, `Contract scout treasure: ${target.id}`);
    }

    const updatedMap = loadTargetRowsMap(guildId, userId);
    const updatedViews: ContractTargetStateView[] = CONTRACT_TARGETS.map((t) => {
      const tr = updatedMap.get(t.id);
      const clearedNow = (tr?.wins ?? 0) > 0;
      const effNow = getEffectiveContractRewards(t, clearedNow);
      return {
        id: t.id,
        tier: t.tier,
        isChallenge: t.isChallenge,
        traitKey: t.traitKey,
        modifierKey: t.modifierKey,
        emoji: t.emoji,
        unlocked: isTargetUnlocked(t, eliteUnlocked, updatedMap),
        cleared: clearedNow,
        isRepeat: clearedNow,
        wins: tr?.wins ?? 0,
        losses: tr?.losses ?? 0,
        scoutTreasures: tr?.scout_treasures ?? 0,
        enemyPower: t.enemyPower,
        energyCost: t.energyCost,
        rewardCoins: effNow.coins,
        xpReward: effNow.xp,
        repeatTokens: effNow.tokens,
        recommendedApproach: t.recommendedApproach,
        approaches: [],
      };
    });

    const walletNow = getWallet(guildId, userId);
    const equipped = getEquippedItems(guildId, userId);
    const enemyClass = target.isChallenge
      ? 'boss'
      : target.traitKey === 'armored' || target.traitKey === 'shield_wall' || target.traitKey === 'runic_plate'
        ? 'guardian'
        : target.traitKey === 'ambush_hunter'
          ? 'rogue'
          : 'enemy';
    const battleLog = generateBattleLog({
      playerWon: won,
      winnerCrit: target.modifierKey === 'no_crit' ? false : crit,
      playerClass: walletNow.rpgClass,
      enemyClass,
      playerPet: walletNow.petKey,
      playerWeaponRarity: resolveWeaponRarity(equipped),
      enemyWeaponRarity: target.tier >= 3 ? 'legendary' : target.tier === 2 ? 'epic' : 'rare',
      playerPower,
      enemyPower,
      playerDefense: combatStatsForLog(playerInput),
      enemyDefense: Math.round(target.enemyPower * 0.18),
      playerCritChance: evaluation.critChancePct,
      playerHealthBonus: playerInput.healthBonus,
      enemyHealthBonus: Math.round(target.enemyPower * 0.42),
      disablePlayerCrit: target.modifierKey === 'no_crit',
    });

    const attemptPayload: NonNullable<ContractAttemptResult['attempt']> = {
      idempotencyKey,
      targetId: target.id,
      tier: target.tier,
      isChallenge: target.isChallenge,
      approach,
      won,
      crit,
      playerPower,
      enemyPower,
      winChancePct: evaluation.winChancePct,
      energySpent: target.energyCost,
      coinsEarned,
      xpEarned,
      tokensEarned,
      scoutTreasureFound,
      scoutTreasureCoins,
      newLevel,
      leveledUp,
      unlockedNextTier,
      unlockedChallenge,
      tierRewardNowPending,
      challengeAchievementUnlocked,
      adviceKey: won ? null : getDefeatAdviceKey(target, approach),
      nextTargetId: resolveNextTargetId(updatedViews, target.id),
      battleLog,
    };

    db.prepare(
      `INSERT INTO rpg_contract_attempts (
         guild_id, user_id, idempotency_key, target_id, approach, energy_spent,
         won, scout_treasure_found, coins_earned, tokens_earned, xp_earned, result_json, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      guildId,
      userId,
      idempotencyKey,
      target.id,
      approach,
      target.energyCost,
      won ? 1 : 0,
      scoutTreasureFound ? 1 : 0,
      coinsEarned,
      tokensEarned,
      xpEarned,
      JSON.stringify(attemptPayload),
      nowMs
    );

    return { ok: true, reused: false, attempt: attemptPayload };
  });

  return tx.immediate();
}

export function claimContractTierReward(params: {
  guildId: string;
  userId: string;
  tier: ContractTier;
  choice: ContractRewardChoice;
  settings: GuildSettings;
  nowMs?: number;
}): {
  ok: boolean;
  code?: 'DISABLED' | 'INVALID_CHOICE' | 'TIER_NOT_CLEARED' | 'ALREADY_CLAIMED';
  error?: string;
  tier?: ContractTier;
  choice?: ContractRewardChoice;
  shardsGranted?: number;
  tokensGranted?: number;
  totalTokens?: number;
} {
  const { guildId, userId, tier, choice, settings } = params;
  const nowMs = params.nowMs ?? Date.now();
  if (!settings.enableEconomy || !settings.economyEnableRpg || !settings.economyEnableContracts) {
    return { ok: false, code: 'DISABLED', error: 'Contracts are disabled on this server.' };
  }
  if (choice !== 'shards' && choice !== 'tokens') {
    return { ok: false, code: 'INVALID_CHOICE', error: 'Invalid reward choice.' };
  }
  if (tier !== 1 && tier !== 2 && tier !== 3) {
    return { ok: false, code: 'INVALID_CHOICE', error: 'Invalid tier.' };
  }

  const col =
    tier === 1
      ? 'tier1_reward_claimed'
      : tier === 2
        ? 'tier2_reward_claimed'
        : 'tier3_reward_claimed';
  const cfg = CONTRACT_TIER_REWARDS[tier];

  const db = getDb();
  const tx = db.transaction(() => {
    const progress = ensureProgressRow(guildId, userId, nowMs);
    const targetMap = loadTargetRowsMap(guildId, userId);
    if (!isTierCleared(tier, targetMap)) {
      return { ok: false as const, code: 'TIER_NOT_CLEARED' as const, error: 'Tier has not been cleared yet.' };
    }
    if (getTierRewardClaimed(progress, tier)) {
      return { ok: false as const, code: 'ALREADY_CLAIMED' as const, error: 'First-clear reward already claimed.' };
    }

    const upd = db
      .prepare(
        `UPDATE rpg_contract_progress
         SET ${col} = ?,
             tokens = tokens + ?,
             updated_at = ?
         WHERE guild_id = ? AND user_id = ? AND ${col} IS NULL`
      )
      .run(choice, choice === 'tokens' ? cfg.tokens : 0, nowMs, guildId, userId);
    if (upd.changes !== 1) {
      return { ok: false as const, code: 'ALREADY_CLAIMED' as const, error: 'First-clear reward already claimed.' };
    }

    let shardsGranted = 0;
    let tokensGranted = 0;
    if (choice === 'shards') {
      shardsGranted = cfg.shards;
      addShards(guildId, userId, shardsGranted);
    } else {
      tokensGranted = cfg.tokens;
    }

    const after = db
      .prepare(`SELECT tokens FROM rpg_contract_progress WHERE guild_id = ? AND user_id = ?`)
      .get(guildId, userId) as { tokens: number };

    return {
      ok: true as const,
      tier,
      choice,
      shardsGranted,
      tokensGranted,
      totalTokens: after.tokens,
    };
  });

  return tx.immediate();
}

export function exchangeContractTokens(params: {
  guildId: string;
  userId: string;
  offerId: string;
  settings: GuildSettings;
  nowMs?: number;
}): {
  ok: boolean;
  code?: 'DISABLED' | 'OFFER_NOT_FOUND' | 'INSUFFICIENT_TOKENS';
  error?: string;
  offerId?: string;
  tokensSpent?: number;
  shardsGranted?: number;
  remainingTokens?: number;
} {
  const { guildId, userId, offerId, settings } = params;
  const nowMs = params.nowMs ?? Date.now();
  if (!settings.enableEconomy || !settings.economyEnableRpg || !settings.economyEnableContracts) {
    return { ok: false, code: 'DISABLED', error: 'Contracts are disabled on this server.' };
  }
  const offer = getContractExchangeOffer(offerId);
  if (!offer) {
    return { ok: false, code: 'OFFER_NOT_FOUND', error: 'Exchange offer not found.' };
  }

  const db = getDb();
  const tx = db.transaction(() => {
    ensureProgressRow(guildId, userId, nowMs);
    const upd = db
      .prepare(
        `UPDATE rpg_contract_progress
         SET tokens = tokens - ?, updated_at = ?
         WHERE guild_id = ? AND user_id = ? AND tokens >= ?`
      )
      .run(offer.tokenCost, nowMs, guildId, userId, offer.tokenCost);
    if (upd.changes !== 1) {
      return { ok: false as const, code: 'INSUFFICIENT_TOKENS' as const, error: 'Not enough contract tokens.' };
    }
    addShards(guildId, userId, offer.shardsReward);
    const after = db
      .prepare(`SELECT tokens FROM rpg_contract_progress WHERE guild_id = ? AND user_id = ?`)
      .get(guildId, userId) as { tokens: number };
    return {
      ok: true as const,
      offerId: offer.id,
      tokensSpent: offer.tokenCost,
      shardsGranted: offer.shardsReward,
      remainingTokens: after.tokens,
    };
  });

  return tx.immediate();
}
