// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - RPG Contracts Static Balance Configuration & Formulas
// Licensed under MIT License

import type { HuntEncounterMode } from './rpgCombat.js';

export type ContractApproach = HuntEncounterMode; // 'attack' | 'stealth' | 'scout'
export type ContractTier = 1 | 2 | 3;
export type ContractRewardChoice = 'shards' | 'tokens';
export type ContractTraitKey =
  | 'armored'
  | 'keen_senses'
  | 'shield_wall'
  | 'ambush_hunter'
  | 'runic_plate'
  | 'blood_scent';
export type ContractModifierKey = 'no_crit';

export interface ApproachSpec {
  atkWeight: number;
  defWeight: number;
  hpWeight: number;
  critBonus: number;
  enemyMult: number;
}

export interface ContractTargetConfig {
  id: string;
  tier: ContractTier;
  isChallenge: boolean;
  traitKey: ContractTraitKey;
  modifierKey: ContractModifierKey | null;
  enemyPower: number;
  enemySpread: number;
  energyCost: number;
  /** First-clear rewards */
  rewardCoins: number;
  xpReward: number;
  repeatTokens: number;
  /** Repeat-clear rewards (kept strictly below bought potion energy cost so contracts never print coins) */
  repeatRewardCoins: number;
  repeatXpReward: number;
  repeatClearTokens: number;
  scoutTreasureChancePct: number;
  scoutTreasureCoins: number;
  approaches: Record<ContractApproach, ApproachSpec>;
  recommendedApproach: ContractApproach;
  emoji: string;
}

export interface ContractTierRewardConfig {
  tier: ContractTier;
  shards: number;
  tokens: number;
}

export interface ContractExchangeOffer {
  id: 'shards_small' | 'shards_pack';
  tokenCost: number;
  shardsReward: number;
}

export const CONTRACT_CHALLENGE_ACHIEVEMENT_ID = 'contract_champion';
export const CONTRACT_PLAYER_ROLL_MIN = 0;
export const CONTRACT_PLAYER_ROLL_MAX = 40;
export const CONTRACT_CRIT_MULTIPLIER = 1.4;
export const CONTRACT_MAX_CRIT_PCT = 80;

/** Base shared cooldown between contract attempts (reduced by mount up to -15%). */
export const CONTRACT_COOLDOWN_MS = 10 * 60 * 1000;
/** Maximum winning contract clears per Europe/Berlin day. */
export const CONTRACT_DAILY_WIN_LIMIT = 6;

const ARMORED_APPROACHES: Record<ContractApproach, ApproachSpec> = {
  attack:  { atkWeight: 1.40, defWeight: 0.90, hpWeight: 0.50, critBonus: 0,  enemyMult: 1.24 },
  stealth: { atkWeight: 1.55, defWeight: 0.95, hpWeight: 0.50, critBonus: 18, enemyMult: 0.92 },
  scout:   { atkWeight: 1.25, defWeight: 1.00, hpWeight: 0.55, critBonus: 5,  enemyMult: 1.06 },
};

const KEEN_APPROACHES: Record<ContractApproach, ApproachSpec> = {
  attack:  { atkWeight: 1.20, defWeight: 1.45, hpWeight: 0.85, critBonus: 0, enemyMult: 0.93 },
  stealth: { atkWeight: 1.15, defWeight: 0.85, hpWeight: 0.50, critBonus: 0, enemyMult: 1.26 },
  scout:   { atkWeight: 1.10, defWeight: 1.25, hpWeight: 0.70, critBonus: 0, enemyMult: 1.04 },
};

const CHALLENGE_IRON_OATH_APPROACHES: Record<ContractApproach, ApproachSpec> = {
  attack:  { atkWeight: 1.40, defWeight: 0.90, hpWeight: 0.50, critBonus: 0, enemyMult: 1.22 },
  stealth: { atkWeight: 1.55, defWeight: 0.95, hpWeight: 0.50, critBonus: 0, enemyMult: 0.92 },
  scout:   { atkWeight: 1.25, defWeight: 1.00, hpWeight: 0.55, critBonus: 0, enemyMult: 1.06 },
};

// Note: Greater Energy Potion = 135 coins / 50 energy = 2.70 coins per energy.
// Repeat coin rewards stay strictly below energyCost * 2.70:
//   Tier I  (22E -> 59.4g): repeat = 45g
//   Tier II (26E -> 70.2g): repeat = 60g
//   Tier III (30E -> 81.0g): repeat = 75g
//   Challenge (32E -> 86.4g): repeat = 0g / 0 XP / 0 tokens (cosmetic achievement challenge)
export const CONTRACT_TARGETS: readonly ContractTargetConfig[] = [
  // Tier I — Border Road
  {
    id: 't1_iron_watch',
    tier: 1,
    isChallenge: false,
    traitKey: 'armored',
    modifierKey: null,
    enemyPower: 255,
    enemySpread: 45,
    energyCost: 22,
    rewardCoins: 120,
    xpReward: 110,
    repeatTokens: 2,
    repeatRewardCoins: 45,
    repeatXpReward: 75,
    repeatClearTokens: 1,
    scoutTreasureChancePct: 30,
    scoutTreasureCoins: 45,
    approaches: ARMORED_APPROACHES,
    recommendedApproach: 'stealth',
    emoji: '🛡️',
  },
  {
    id: 't1_ash_hound',
    tier: 1,
    isChallenge: false,
    traitKey: 'keen_senses',
    modifierKey: null,
    enemyPower: 255,
    enemySpread: 45,
    energyCost: 22,
    rewardCoins: 120,
    xpReward: 110,
    repeatTokens: 2,
    repeatRewardCoins: 45,
    repeatXpReward: 75,
    repeatClearTokens: 1,
    scoutTreasureChancePct: 30,
    scoutTreasureCoins: 45,
    approaches: KEEN_APPROACHES,
    recommendedApproach: 'attack',
    emoji: '🐺',
  },
  // Tier II — Ash Quarries
  {
    id: 't2_cinder_bulwark',
    tier: 2,
    isChallenge: false,
    traitKey: 'shield_wall',
    modifierKey: null,
    enemyPower: 305,
    enemySpread: 50,
    energyCost: 26,
    rewardCoins: 165,
    xpReward: 160,
    repeatTokens: 3,
    repeatRewardCoins: 60,
    repeatXpReward: 110,
    repeatClearTokens: 2,
    scoutTreasureChancePct: 30,
    scoutTreasureCoins: 65,
    approaches: ARMORED_APPROACHES,
    recommendedApproach: 'stealth',
    emoji: '🧱',
  },
  {
    id: 't2_mire_stalker',
    tier: 2,
    isChallenge: false,
    traitKey: 'ambush_hunter',
    modifierKey: null,
    enemyPower: 305,
    enemySpread: 50,
    energyCost: 26,
    rewardCoins: 165,
    xpReward: 160,
    repeatTokens: 3,
    repeatRewardCoins: 60,
    repeatXpReward: 110,
    repeatClearTokens: 2,
    scoutTreasureChancePct: 30,
    scoutTreasureCoins: 65,
    approaches: KEEN_APPROACHES,
    recommendedApproach: 'attack',
    emoji: '🕷️',
  },
  // Tier III — Cinder Citadel
  {
    id: 't3_obsidian_warden',
    tier: 3,
    isChallenge: false,
    traitKey: 'runic_plate',
    modifierKey: null,
    enemyPower: 415,
    enemySpread: 55,
    energyCost: 30,
    rewardCoins: 220,
    xpReward: 230,
    repeatTokens: 4,
    repeatRewardCoins: 75,
    repeatXpReward: 150,
    repeatClearTokens: 2,
    scoutTreasureChancePct: 30,
    scoutTreasureCoins: 90,
    approaches: ARMORED_APPROACHES,
    recommendedApproach: 'stealth',
    emoji: '⚔️',
  },
  {
    id: 't3_ember_alpha',
    tier: 3,
    isChallenge: false,
    traitKey: 'blood_scent',
    modifierKey: null,
    enemyPower: 415,
    enemySpread: 55,
    energyCost: 30,
    rewardCoins: 220,
    xpReward: 230,
    repeatTokens: 4,
    repeatRewardCoins: 75,
    repeatXpReward: 150,
    repeatClearTokens: 2,
    scoutTreasureChancePct: 30,
    scoutTreasureCoins: 90,
    approaches: KEEN_APPROACHES,
    recommendedApproach: 'attack',
    emoji: '🔥',
  },
  // Optional Post-Tier-III Challenge (cosmetic achievement reward; no repeat rewards)
  {
    id: 'challenge_iron_oath',
    tier: 3,
    isChallenge: true,
    traitKey: 'armored',
    modifierKey: 'no_crit',
    enemyPower: 375,
    enemySpread: 55,
    energyCost: 32,
    rewardCoins: 250,
    xpReward: 260,
    repeatTokens: 5,
    repeatRewardCoins: 0,
    repeatXpReward: 0,
    repeatClearTokens: 0,
    scoutTreasureChancePct: 30,
    scoutTreasureCoins: 100,
    approaches: CHALLENGE_IRON_OATH_APPROACHES,
    recommendedApproach: 'stealth',
    emoji: '🏆',
  },
];

export const CONTRACT_TIER_REWARDS: Record<ContractTier, ContractTierRewardConfig> = {
  1: { tier: 1, shards: 8, tokens: 6 },
  2: { tier: 2, shards: 14, tokens: 10 },
  3: { tier: 3, shards: 22, tokens: 16 },
};

export const CONTRACT_EXCHANGE_OFFERS: readonly ContractExchangeOffer[] = [
  { id: 'shards_small', tokenCost: 4, shardsReward: 5 },
  { id: 'shards_pack', tokenCost: 10, shardsReward: 15 },
];

export const CONTRACT_APPROACHES: readonly ContractApproach[] = ['attack', 'stealth', 'scout'];

export function getContractTarget(targetId: string): ContractTargetConfig | undefined {
  return CONTRACT_TARGETS.find((t) => t.id === targetId);
}

export function getContractExchangeOffer(offerId: string): ContractExchangeOffer | undefined {
  return CONTRACT_EXCHANGE_OFFERS.find((o) => o.id === offerId);
}

export function getContractCooldownMs(mountCooldownReductionPct: number = 0): number {
  const clampedPct = Math.max(0, Math.min(15, mountCooldownReductionPct || 0));
  return Math.max(1000, Math.round(CONTRACT_COOLDOWN_MS * (1 - clampedPct / 100)));
}

export function getEffectiveContractRewards(
  target: ContractTargetConfig,
  isRepeat: boolean
): { coins: number; xp: number; tokens: number; scoutTreasureCoins: number } {
  if (!isRepeat) {
    return {
      coins: target.rewardCoins,
      xp: target.xpReward,
      tokens: target.repeatTokens,
      scoutTreasureCoins: target.scoutTreasureCoins,
    };
  }
  return {
    coins: target.repeatRewardCoins,
    xp: target.repeatXpReward,
    tokens: target.repeatClearTokens,
    scoutTreasureCoins: target.isChallenge ? 0 : target.scoutTreasureCoins,
  };
}

export interface ContractCombatInput {
  level: number;
  attackBonus: number;
  defenseBonus: number;
  healthBonus: number;
  critChanceBonus: number;
  atkMult: number;
  defMult: number;
  hpMult: number;
  critBonus: number;
}

export interface ContractApproachEval {
  approach: ContractApproach;
  basePower: number;
  critChancePct: number;
  effectiveEnemyPower: number;
  winChancePct: number;
  risk: 'low' | 'medium' | 'high';
  expectedCoins: number;
  expectedTokens: number;
  scoutTreasureChancePct: number;
  scoutTreasureCoins: number;
}

/**
 * Exact discrete probability computation across all player/enemy roll pairs.
 * Used identically for both preview odds and actual attempt resolution.
 */
export function computeContractWinChance(
  basePower: number,
  critChancePct: number,
  effectiveEnemyPower: number,
  enemySpread: number
): number {
  const spread = Math.max(0, Math.round(enemySpread));
  let nonCritWins = 0;
  let critWins = 0;
  const totalPairs = (CONTRACT_PLAYER_ROLL_MAX - CONTRACT_PLAYER_ROLL_MIN + 1) * (spread * 2 + 1);

  for (let p = CONTRACT_PLAYER_ROLL_MIN; p <= CONTRACT_PLAYER_ROLL_MAX; p++) {
    const pNoCrit = Math.round(basePower + p);
    const pCrit = Math.round((basePower + p) * CONTRACT_CRIT_MULTIPLIER);
    for (let e = -spread; e <= spread; e++) {
      const ep = Math.max(1, effectiveEnemyPower + e);
      if (pNoCrit >= ep) nonCritWins += 1;
      if (pCrit >= ep) critWins += 1;
    }
  }

  const c = Math.max(0, Math.min(100, critChancePct)) / 100;
  return ((1 - c) * nonCritWins + c * critWins) / totalPairs;
}

export function evaluateContractApproach(
  player: ContractCombatInput,
  target: ContractTargetConfig,
  approach: ContractApproach,
  isRepeat: boolean = false
): ContractApproachEval {
  const spec = target.approaches[approach];
  const levelBonus = (Math.max(1, player.level) - 1) * 4; // aligned with POWER_WEIGHTS.levelBonus
  const basePower =
    30 +
    levelBonus +
    player.attackBonus * spec.atkWeight * player.atkMult +
    player.defenseBonus * spec.defWeight * player.defMult +
    player.healthBonus * spec.hpWeight * player.hpMult;

  const critChancePct =
    target.modifierKey === 'no_crit'
      ? 0
      : Math.min(
          CONTRACT_MAX_CRIT_PCT,
          Math.max(0, 5 + player.critChanceBonus + spec.critBonus + player.critBonus)
        );

  const effectiveEnemyPower = Math.max(1, Math.round(target.enemyPower * spec.enemyMult));
  const winProb = computeContractWinChance(basePower, critChancePct, effectiveEnemyPower, target.enemySpread);
  const winChancePct = Math.round(winProb * 1000) / 10;
  const risk: 'low' | 'medium' | 'high' =
    winChancePct >= 65 ? 'low' : winChancePct >= 40 ? 'medium' : 'high';

  const eff = getEffectiveContractRewards(target, isRepeat);
  const scoutChance = approach === 'scout' && eff.scoutTreasureCoins > 0 ? target.scoutTreasureChancePct : 0;
  const scoutCoins = approach === 'scout' ? eff.scoutTreasureCoins : 0;

  return {
    approach,
    basePower: Math.round(basePower * 10) / 10,
    critChancePct,
    effectiveEnemyPower,
    winChancePct,
    risk,
    expectedCoins: Math.round(winProb * eff.coins),
    expectedTokens: Math.round(winProb * eff.tokens * 100) / 100,
    scoutTreasureChancePct: scoutChance,
    scoutTreasureCoins: scoutCoins,
  };
}
