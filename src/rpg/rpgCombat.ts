// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - RPG PvE Hunt / Combat Engine
// Licensed under MIT License

import { getGlobalEconomyRpgConfig } from '../database/repositories/botSettingsRepo.js';
import {
  addBalance,
  addRpgXp,
  getWallet,
  logTransaction,
  recordPveResult,
} from '../database/repositories/economyRepo.js';
import {
  addToInventory,
  getCombatStats,
  getEquippedItems,
  getShopItemDefinitions,
  type ItemDefinition,
} from '../database/repositories/inventoryRepo.js';
import { getMemberStats, upsertMemberStats } from '../database/repositories/memberStatsRepo.js';
import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import type { Locale } from '../utils/i18n.js';
import { randomInt } from '../utils/random.js';
import { checkWalletAchievements } from './rpgAchievements.js';
import { getUserClanHuntBonusPct } from './rpgClansRepo.js';
import { getActiveModifiers } from './rpgClassesPets.js';
import { buildLocaleRecord, localizeRpgItemName, tRpg } from './rpgFormat.js';
import { incrementQuestProgress } from './rpgQuestsService.js';
import { generateBattleLog, resolveWeaponRarity, type BattleChoreography } from './rpgBattleChoreography.js';
import { markContractsEliteUnlocked } from './rpgContractsService.js';
import { POWER_WEIGHTS } from './rpgPowerService.js';

export type HuntDifficulty = 'easy' | 'normal' | 'hard' | 'boss';
export type HuntEncounterMode = 'attack' | 'stealth' | 'scout';

interface DifficultySpec {
  key: HuntDifficulty;
  enemyPower: number;
  rewardMult: number;
  xpReward: number;
  energyMult: number;
  lootBonus: number;
  emoji: string;
  label: { en: string; ru: string; de: string };
  enemies: { en: string[]; ru: string[]; de: string[] };
}

function buildEnemiesRecord(tierKey: HuntDifficulty): { en: string[]; ru: string[]; de: string[] } {
  return {
    en: [0, 1, 2].map((i) => tRpg('en', `rpg.hunt.tier.${tierKey}.enemy${i}`)),
    ru: [0, 1, 2].map((i) => tRpg('ru', `rpg.hunt.tier.${tierKey}.enemy${i}`)),
    de: [0, 1, 2].map((i) => tRpg('de', `rpg.hunt.tier.${tierKey}.enemy${i}`)),
  };
}

export const HUNT_TIERS: Record<HuntDifficulty, DifficultySpec> = {
  easy: {
    key: 'easy',
    enemyPower: 38,
    rewardMult: 1.0,
    xpReward: 25,
    energyMult: 0.7,
    lootBonus: 0,
    emoji: '🟢',
    get label() { return buildLocaleRecord('rpg.hunt.tier.easy.label'); },
    get enemies() { return buildEnemiesRecord('easy'); },
  },
  normal: {
    key: 'normal',
    enemyPower: 65,
    rewardMult: 1.6,
    xpReward: 45,
    energyMult: 1.0,
    lootBonus: 5,
    emoji: '🟡',
    get label() { return buildLocaleRecord('rpg.hunt.tier.normal.label'); },
    get enemies() { return buildEnemiesRecord('normal'); },
  },
  hard: {
    key: 'hard',
    enemyPower: 100,
    rewardMult: 2.5,
    xpReward: 80,
    energyMult: 1.35,
    lootBonus: 12,
    emoji: '🔴',
    get label() { return buildLocaleRecord('rpg.hunt.tier.hard.label'); },
    get enemies() { return buildEnemiesRecord('hard'); },
  },
  boss: {
    key: 'boss',
    enemyPower: 150,
    rewardMult: 4.0,
    xpReward: 140,
    energyMult: 1.75,
    lootBonus: 25,
    emoji: '👑',
    get label() { return buildLocaleRecord('rpg.hunt.tier.boss.label'); },
    get enemies() { return buildEnemiesRecord('boss'); },
  },
};

export interface HuntOutcome {
  ok: boolean;
  error?: 'disabled' | 'cooldown' | 'no_energy';
  nextHuntAtMs?: number;
  requiredEnergy?: number;
  won?: boolean;
  crit?: boolean;
  enemyName?: string;
  tier?: DifficultySpec;
  playerPower?: number;
  enemyPower?: number;
  coinsEarned?: number;
  xpEarned?: number;
  newLevel?: number;
  leveledUp?: boolean;
  lootItem?: ItemDefinition | null;
  energySpent?: number;
  battleLog?: BattleChoreography;
}

export function getHuntCooldownMs(settings: GuildSettings, mountCooldownReductionPct: number = 0): number {
  const globalCfg = getGlobalEconomyRpgConfig();
  const mins = Math.max(globalCfg.minHuntCooldownMinutes, settings.economyHuntCooldownMinutes ?? 20);
  const clampedPct = Math.max(0, Math.min(15, mountCooldownReductionPct || 0));
  return Math.max(1000, Math.round(mins * 60 * 1000 * (1 - clampedPct / 100)));
}

export function executeHunt(
  guildId: string,
  userId: string,
  difficulty: HuntDifficulty,
  settings: GuildSettings,
  locale: Locale,
  encounter: HuntEncounterMode = 'attack'
): HuntOutcome {
  const globalCfg = getGlobalEconomyRpgConfig();
  if (!settings.enableEconomy || !settings.economyEnableRpg || !settings.economyEnablePve || !globalCfg.allowPveGlobal) {
    return { ok: false, error: 'disabled' };
  }

  const wallet = getWallet(guildId, userId);
  const mods = getActiveModifiers(guildId, userId);
  const cooldownMs = getHuntCooldownMs(settings, mods.huntCdReductionPct);
  if (wallet.lastHunt) {
    const lastMs = new Date(wallet.lastHunt).getTime();
    if (!Number.isNaN(lastMs) && Date.now() < lastMs + cooldownMs) {
      return { ok: false, error: 'cooldown', nextHuntAtMs: lastMs + cooldownMs };
    }
  }

  const tier = HUNT_TIERS[difficulty] ?? HUNT_TIERS.normal;
  const baseEnergyCost = Math.max(1, settings.economyHuntEnergyCost ?? 15);
  const modeEnergyMult = encounter === 'scout' ? 0.6 : encounter === 'stealth' ? 0.85 : 1;
  const energyCost = Math.max(1, Math.round(baseEnergyCost * tier.energyMult * modeEnergyMult));
  const memberStats = getMemberStats(guildId, userId);

  if (memberStats.energy < energyCost) {
    return { ok: false, error: 'no_energy', requiredEnergy: energyCost };
  }

  const combat = getCombatStats(guildId, userId);
  const clanBonusPct = settings.economyEnableClans ? getUserClanHuntBonusPct(guildId, userId) : 0;
  const levelBonus = (wallet.rpgLevel - 1) * POWER_WEIGHTS.levelBonus;
  const atk = (combat.attackBonus + mods.titleAtkFlat) * POWER_WEIGHTS.atkWeight * mods.atkMult;
  const def = (combat.defenseBonus + mods.titleDefFlat) * POWER_WEIGHTS.defWeight * mods.defMult;
  const hp = (combat.healthBonus + mods.titleHpFlat) * POWER_WEIGHTS.hpWeight * mods.hpMult;
  const basePower = POWER_WEIGHTS.baseHeroPower + levelBonus + atk + def + hp;
  const critBonus = (encounter === 'stealth' ? 15 : 0) + mods.critBonus;
  const crit = randomInt(1, 100) <= Math.min(POWER_WEIGHTS.maxCritPct, POWER_WEIGHTS.baseCritPct + combat.critChanceBonus + critBonus);
  const playerPower = Math.round((basePower + randomInt(0, 28)) * (crit ? 1 + POWER_WEIGHTS.critDamageBonusMult : 1));
  const enemyPowerMult = encounter === 'stealth' ? 0.88 : encounter === 'scout' ? 0.78 : 1;
  const enemyPower = Math.round((tier.enemyPower + randomInt(-10, 18)) * enemyPowerMult);

  // Scout mode can occasionally find treasure directly without heavy combat
  const scoutLucky = encounter === 'scout' && randomInt(1, 100) <= 35;
  const won = scoutLucky || playerPower >= enemyPower;
  memberStats.energy = Math.max(0, memberStats.energy - energyCost);
  if (won) {
    memberStats.mood = Math.min(100, memberStats.mood + randomInt(2, 6));
  } else {
    memberStats.mood = Math.max(0, memberStats.mood - randomInt(2, 5));
  }
  upsertMemberStats(memberStats);
  recordPveResult(guildId, userId, won);

  const enemies = tier.enemies[locale] ?? tier.enemies.en;
  const enemyIdx = randomInt(0, enemies.length - 1);
  const enemyName = enemies[enemyIdx];
  const canonicalEnemyName = tier.enemies.en[enemyIdx] ?? enemyName;

  let coinsEarned = 0;
  let xpEarned = Math.round(tier.xpReward * mods.xpMult * (won ? 1 : 0.25));
  let lootItem: ItemDefinition | null = null;

  if (won) {
    const minReward = Math.max(1, settings.economyHuntRewardMin ?? 20);
    const maxReward = Math.max(minReward, settings.economyHuntRewardMax ?? 80);
    const baseReward = randomInt(minReward, maxReward);
    const modeRewardMult = encounter === 'stealth' ? 0.9 : encounter === 'scout' ? 0.8 : 1;
    coinsEarned = Math.round(
      baseReward * tier.rewardMult * modeRewardMult * (1 + (clanBonusPct + mods.huntCoinsPct) / 100) * (crit ? 1.15 : 1)
    );
    coinsEarned = Math.min(globalCfg.maxWorkReward * 4, Math.max(1, coinsEarned));

    addBalance(guildId, userId, coinsEarned);
    logTransaction(guildId, userId, 'hunt', coinsEarned, `Defeated ${canonicalEnemyName} (${tier.key}/${encounter})`);
    if (tier.key === 'boss' && encounter !== 'scout') {
      markContractsEliteUnlocked(guildId, userId);
    }

    const dropChance = Math.min(
      100,
      Math.max(0, (settings.economyHuntItemChance ?? 20) + tier.lootBonus + mods.lootBonus + (encounter === 'scout' ? 15 : 0))
    );
    if (randomInt(1, 100) <= dropChance) {
      lootItem = pickRandomLootItem(guildId, difficulty);
      if (lootItem) {
        addToInventory(guildId, userId, lootItem.id, 1);
      }
    }
  }

  const xpResult = addRpgXp(guildId, userId, xpEarned);
  if (settings.economyEnableQuests) {
    incrementQuestProgress(guildId, userId, 'hunt', 1, settings);
  }
  checkWalletAchievements(guildId, userId);

  const equipped = getEquippedItems(guildId, userId);
  const battleLog = generateBattleLog({
    playerWon: won,
    winnerCrit: crit,
    playerClass: wallet.rpgClass,
    enemyClass: encounter === 'scout' ? 'rogue' : 'enemy',
    playerPet: wallet.petKey,
    playerWeaponRarity: resolveWeaponRarity(equipped),
    enemyWeaponRarity: difficulty === 'boss' ? 'legendary' : difficulty === 'hard' ? 'epic' : difficulty === 'normal' ? 'rare' : 'common',
    playerPower,
    enemyPower,
    playerDefense: combat.defenseBonus,
    enemyDefense: Math.round(tier.enemyPower * 0.15),
    playerCritChance: 5 + combat.critChanceBonus + critBonus,
    playerHealthBonus: combat.healthBonus,
    enemyHealthBonus: Math.round(tier.enemyPower * 0.35),
  });

  return {
    ok: true,
    won,
    crit,
    enemyName,
    tier,
    playerPower,
    enemyPower,
    coinsEarned,
    xpEarned,
    newLevel: xpResult.level,
    leveledUp: xpResult.leveledUp,
    lootItem,
    energySpent: energyCost,
    battleLog,
  };
}

export function pickRandomLootItem(guildId: string, tier: HuntDifficulty = 'normal'): ItemDefinition | null {
  const items = getShopItemDefinitions(guildId).filter(i => i.enabled);
  if (items.length === 0) return null;

  // Weighted rarity table so high-tier hunts do not flood players with legendaries
  const weights: Array<{ rarity: ItemDefinition['rarity']; weight: number }> =
    tier === 'boss'
      ? [
          { rarity: 'rare', weight: 65 },
          { rarity: 'epic', weight: 27 },
          { rarity: 'legendary', weight: 8 },
        ]
      : tier === 'hard'
        ? [
            { rarity: 'uncommon', weight: 60 },
            { rarity: 'rare', weight: 32 },
            { rarity: 'epic', weight: 8 },
          ]
        : tier === 'normal'
          ? [
              { rarity: 'common', weight: 60 },
              { rarity: 'uncommon', weight: 32 },
              { rarity: 'rare', weight: 8 },
            ]
          : [
              { rarity: 'common', weight: 80 },
              { rarity: 'uncommon', weight: 20 },
            ];

  const available = weights
    .map((w) => ({ weight: w.weight, pool: items.filter((i) => i.rarity === w.rarity) }))
    .filter((entry) => entry.pool.length > 0);

  if (available.length === 0) {
    return items[randomInt(0, items.length - 1)] ?? null;
  }

  const totalWeight = available.reduce((sum, entry) => sum + entry.weight, 0);
  let roll = randomInt(1, totalWeight);
  for (const entry of available) {
    roll -= entry.weight;
    if (roll <= 0) {
      return entry.pool[randomInt(0, entry.pool.length - 1)] ?? null;
    }
  }
  const fallbackPool = available[0].pool;
  return fallbackPool[randomInt(0, fallbackPool.length - 1)] ?? null;
}

export function buildHuntDescription(outcome: HuntOutcome, locale: Locale, currencyEmoji: string): string {
  if (!outcome.tier) return '';
  const resultHeader = tRpg(locale, outcome.won ? 'rpg.hunt.victory' : 'rpg.hunt.defeat', {
    enemy: outcome.enemyName ?? '',
  });

  const lines = [resultHeader];
  if (outcome.crit) {
    lines.push(tRpg(locale, 'rpg.hunt.crit'));
  }
  lines.push(
    tRpg(locale, 'rpg.hunt.power', {
      playerPower: outcome.playerPower ?? 0,
      enemyPower: outcome.enemyPower ?? 0,
      energySpent: outcome.energySpent ?? 0,
    })
  );
  if (outcome.won) {
    lines.push(`💰 **+${outcome.coinsEarned?.toLocaleString()}** ${currencyEmoji} • ⭐ **+${outcome.xpEarned} XP**`);
  } else {
    lines.push(`⭐ **+${outcome.xpEarned} XP**`);
  }
  if (outcome.leveledUp) {
    lines.push(tRpg(locale, 'rpg.hunt.levelUp', { level: outcome.newLevel ?? 1 }));
  }
  if (outcome.lootItem) {
    lines.push(
      tRpg(locale, 'rpg.hunt.lootFound', {
        item: localizeRpgItemName(outcome.lootItem.name, locale),
        rarity: outcome.lootItem.rarity,
      })
    );
  }
  return lines.join('\n');
}
