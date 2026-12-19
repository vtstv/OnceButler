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
import { pickText } from './rpgFormat.js';
import { incrementQuestProgress } from './rpgQuestsService.js';
import { recordRpgEvent } from './rpgFeedRepo.js';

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

export const HUNT_TIERS: Record<HuntDifficulty, DifficultySpec> = {
  easy: {
    key: 'easy',
    enemyPower: 38,
    rewardMult: 1.0,
    xpReward: 25,
    energyMult: 0.7,
    lootBonus: 0,
    emoji: '🟢',
    label: { en: 'Patrol (Easy)', ru: 'Патруль (Легко)', de: 'Patrouille (Leicht)' },
    enemies: {
      en: ['Wild Boar', 'Scrap Drone', 'Slime Pack'],
      ru: ['Дикий кабан', 'Дрон-сборщик', 'Стая слизней'],
      de: ['Wildschwein', 'Schrottdrohne', 'Schleimrudel'],
    },
  },
  normal: {
    key: 'normal',
    enemyPower: 65,
    rewardMult: 1.6,
    xpReward: 45,
    energyMult: 1.0,
    lootBonus: 5,
    emoji: '🟡',
    label: { en: 'Skirmish (Normal)', ru: 'Стычка (Средне)', de: 'Scharmützel (Normal)' },
    enemies: {
      en: ['Bandit Raider', 'Mutant Wolf', 'Iron Sentinel'],
      ru: ['Налётчик', 'Волк-мутант', 'Железный страж'],
      de: ['Banditenräuber', 'Mutantenwolf', 'Eisenwächter'],
    },
  },
  hard: {
    key: 'hard',
    enemyPower: 100,
    rewardMult: 2.5,
    xpReward: 80,
    energyMult: 1.35,
    lootBonus: 12,
    emoji: '🔴',
    label: { en: 'Raid (Hard)', ru: 'Рейд (Сложно)', de: 'Raid (Schwer)' },
    enemies: {
      en: ['Shadow Stalker', 'Void Knight', 'Crystal Golem'],
      ru: ['Теневой сталкер', 'Рыцарь Бездны', 'Кристальный голем'],
      de: ['Schattenpirscher', 'Leerenritter', 'Kristallgolem'],
    },
  },
  boss: {
    key: 'boss',
    enemyPower: 150,
    rewardMult: 4.0,
    xpReward: 140,
    energyMult: 1.75,
    lootBonus: 25,
    emoji: '👑',
    label: { en: 'World Boss', ru: 'Мировой босс', de: 'Weltboss' },
    enemies: {
      en: ['Ancient Wyrm', 'Obsidian Titan', 'Abyssal Sovereign'],
      ru: ['Древний змей', 'Обсидиановый титан', 'Владыка Бездны'],
      de: ['Uralter Lindwurm', 'Obsidiantitan', 'Abgrundherrscher'],
    },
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
}

export function getHuntCooldownMs(settings: GuildSettings): number {
  const globalCfg = getGlobalEconomyRpgConfig();
  const mins = Math.max(globalCfg.minHuntCooldownMinutes, settings.economyHuntCooldownMinutes ?? 20);
  return mins * 60 * 1000;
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
  const cooldownMs = getHuntCooldownMs(settings);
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
  const mods = getActiveModifiers(guildId, userId);
  const clanBonusPct = settings.economyEnableClans ? getUserClanHuntBonusPct(guildId, userId) : 0;
  const levelBonus = (wallet.rpgLevel - 1) * 6;
  const atk = combat.attackBonus * 1.4 * mods.atkMult;
  const def = combat.defenseBonus * 0.9 * mods.defMult;
  const hp = combat.healthBonus * 0.5 * mods.hpMult;
  const basePower = 30 + levelBonus + atk + def + hp;
  const critBonus = (encounter === 'stealth' ? 15 : 0) + mods.critBonus;
  const crit = randomInt(1, 100) <= Math.min(85, 5 + combat.critChanceBonus + critBonus);
  const playerPower = Math.round((basePower + randomInt(0, 28)) * (crit ? 1.45 : 1));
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
  const enemyName = enemies[randomInt(0, enemies.length - 1)];

  let coinsEarned = 0;
  let xpEarned = Math.round(tier.xpReward * mods.xpMult * (won ? 1 : 0.25));
  let lootItem: ItemDefinition | null = null;

  if (won) {
    const minReward = Math.max(1, settings.economyHuntRewardMin ?? 20);
    const maxReward = Math.max(minReward, settings.economyHuntRewardMax ?? 80);
    const baseReward = randomInt(minReward, maxReward);
    const modeRewardMult = encounter === 'stealth' ? 0.9 : encounter === 'scout' ? 0.8 : 1;
    coinsEarned = Math.round(baseReward * tier.rewardMult * modeRewardMult * (1 + clanBonusPct / 100) * (crit ? 1.15 : 1));
    coinsEarned = Math.min(globalCfg.maxWorkReward * 4, Math.max(1, coinsEarned));

    addBalance(guildId, userId, coinsEarned);
    logTransaction(guildId, userId, 'hunt', coinsEarned, `Defeated ${enemyName} (${tier.key}/${encounter})`);

    const dropChance = Math.min(
      100,
      Math.max(0, (settings.economyHuntItemChance ?? 20) + tier.lootBonus + mods.lootBonus + (encounter === 'scout' ? 15 : 0))
    );
    if (randomInt(1, 100) <= dropChance) {
      lootItem = pickRandomLootItem(guildId, difficulty);
      if (lootItem) {
        addToInventory(guildId, userId, lootItem.id, 1);
        if (lootItem.rarity === 'epic' || lootItem.rarity === 'legendary') {
          recordRpgEvent({
            guildId,
            eventType: 'loot',
            actorId: userId,
            summary: lootItem.name,
            meta: { itemName: lootItem.name, rarity: lootItem.rarity, tier: tier.key },
          });
        }
      }
    }
  }

  const xpResult = addRpgXp(guildId, userId, xpEarned);
  if (settings.economyEnableQuests) {
    incrementQuestProgress(guildId, userId, 'hunt', 1, settings);
  }
  checkWalletAchievements(guildId, userId);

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
  };
}

export function pickRandomLootItem(guildId: string, tier: HuntDifficulty = 'normal'): ItemDefinition | null {
  const items = getShopItemDefinitions(guildId).filter(i => i.enabled);
  if (items.length === 0) return null;

  const allowedRarities =
    tier === 'boss'
      ? ['rare', 'epic', 'legendary']
      : tier === 'hard'
        ? ['uncommon', 'rare', 'epic']
        : tier === 'normal'
          ? ['common', 'uncommon', 'rare']
          : ['common', 'uncommon'];

  const pool = items.filter(i => allowedRarities.includes(i.rarity));
  const finalPool = pool.length > 0 ? pool : items;
  return finalPool[randomInt(0, finalPool.length - 1)] ?? null;
}

export function buildHuntDescription(outcome: HuntOutcome, locale: Locale, currencyEmoji: string): string {
  if (!outcome.tier) return '';
  const resultHeader = outcome.won
    ? pickText(locale, {
        en: `⚔️ Victory over **${outcome.enemyName}**!`,
        ru: `⚔️ Победа над **${outcome.enemyName}**!`,
        de: `⚔️ Sieg über **${outcome.enemyName}**!`,
      })
    : pickText(locale, {
        en: `💀 Defeated by **${outcome.enemyName}**...`,
        ru: `💀 Поражение от **${outcome.enemyName}**...`,
        de: `💀 Niederlage gegen **${outcome.enemyName}**...`,
      });

  const lines = [resultHeader];
  if (outcome.crit) {
    lines.push(pickText(locale, {
      en: '💥 **Critical Strike!**',
      ru: '💥 **Критический удар!**',
      de: '💥 **Kritischer Treffer!**',
    }));
  }
  lines.push(
    pickText(locale, {
      en: `📊 Power: **${outcome.playerPower}** vs **${outcome.enemyPower}** • ⚡ -${outcome.energySpent}`,
      ru: `📊 Сила: **${outcome.playerPower}** vs **${outcome.enemyPower}** • ⚡ -${outcome.energySpent}`,
      de: `📊 Stärke: **${outcome.playerPower}** vs **${outcome.enemyPower}** • ⚡ -${outcome.energySpent}`,
    })
  );
  if (outcome.won) {
    lines.push(`💰 **+${outcome.coinsEarned?.toLocaleString()}** ${currencyEmoji} • ⭐ **+${outcome.xpEarned} XP**`);
  } else {
    lines.push(`⭐ **+${outcome.xpEarned} XP**`);
  }
  if (outcome.leveledUp) {
    lines.push(pickText(locale, {
      en: `🎉 **RPG Level Up!** You are now **Lv. ${outcome.newLevel}**!`,
      ru: `🎉 **Новый уровень RPG!** Теперь вы **Ур. ${outcome.newLevel}**!`,
      de: `🎉 **RPG-Stufenaufstieg!** Du bist jetzt **Lv. ${outcome.newLevel}**!`,
    }));
  }
  if (outcome.lootItem) {
    lines.push(pickText(locale, {
      en: `🎁 Loot found: **${outcome.lootItem.name}** (${outcome.lootItem.rarity})`,
      ru: `🎁 Найден трофей: **${outcome.lootItem.name}** (${outcome.lootItem.rarity})`,
      de: `🎁 Beute gefunden: **${outcome.lootItem.name}** (${outcome.lootItem.rarity})`,
    }));
  }
  return lines.join('\n');
}
