// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Web RPG Player State & Target Search Routes
// Licensed under MIT License

import type { Client, Guild } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { env } from '../../config/env.js';
import { getGlobalEconomyRpgConfig } from '../../database/repositories/botSettingsRepo.js';
import {
  getRecentTransactions,
  getShopItems,
  getTopBalances,
  getWallet,
  xpForNextRpgLevel,
} from '../../database/repositories/economyRepo.js';
import {
  getCombatStats,
  getInventory,
  getItemDefinition,
  getShopItemDefinitions,
} from '../../database/repositories/inventoryRepo.js';
import { getMemberStats } from '../../database/repositories/memberStatsRepo.js';
import { getGuildSettings } from '../../database/repositories/settingsRepo.js';
import { RPG_ACHIEVEMENTS, getAchievementDef, getAchievementProgressMap, getUnlockedAchievements } from '../../rpg/rpgAchievements.js';
import { expireDueBosses, getActiveBoss, getBossLeaderboard, getPlayerBossDamage, syncBossDiscordMessage } from '../../rpg/rpgBossService.js';
import { getClanMembers, getGuildClans, getUserClan, getUserClanHuntBonusPct } from '../../rpg/rpgClansRepo.js';
import { getBankStatus } from '../../rpg/rpgBankService.js';
import { RPG_CLASSES, RPG_PETS, getActiveModifiers, getUserPetCollection } from '../../rpg/rpgClassesPets.js';
import { RPG_MOUNTS, getMountCooldownReductionPctFromState, getMountUnlockCost, getUserMountCollection, isValidMountKey } from '../../rpg/rpgMounts.js';
import { HUNT_TIERS, getHuntCooldownMs } from '../../rpg/rpgCombat.js';
import { getActiveUnclaimedDrops } from '../../rpg/rpgDropsRepo.js';
import { getPlayerDuels } from '../../rpg/rpgDuelService.js';
import { getRecentRpgEvents } from '../../rpg/rpgFeedRepo.js';
import { getActiveMarketListings } from '../../rpg/rpgMarketRepo.js';
import {
  expireDueMpGames,
  listPendingMpGamesForUser,
  sanitizeMpGameForViewer,
  syncMpChallengeDiscordMessage,
} from '../../rpg/rpgMpRepo.js';
import { getPlayerPowerScore, getTopPower } from '../../rpg/rpgPowerService.js';
import { normalizeTimezone } from '../../utils/timezone.js';
import { QUEST_TIMEZONE, ensureDailyQuests, getNextQuestResetAt } from '../../rpg/rpgQuestsService.js';
import { getRolePurchasesForUser } from '../../rpg/rpgRolePurchaseService.js';
import { getSeasonArchive } from '../../rpg/rpgSeasonsRepo.js';
import { requireGuildMember } from '../auth/rbac.js';
import { resolveRpgAvatarUrl } from '../../rpg/rpgFormat.js';
import { sendError, sendOk } from '../utils/httpHelpers.js';

function resolveMemberInfo(
  guild: Guild,
  userId: string,
  size: 64 | 128 | 256 | 512 = 128
): { displayName: string; avatarUrl: string | null } {
  const m = guild.members.cache.get(userId);
  const w = getWallet(guild.id, userId);
  const discordAvatar = m ? m.user.displayAvatarURL({ size }) : null;
  const avatarUrl = resolveRpgAvatarUrl(discordAvatar, w.rpgClass, w.rpgGender, w.rpgAvatarMode);
  if (m) {
    return {
      displayName: m.displayName || m.user.username,
      avatarUrl,
    };
  }
  return {
    displayName: `User ${userId.slice(-4)}`,
    avatarUrl: w.rpgAvatarMode === 'class' ? avatarUrl : null,
  };
}

function resolveIdsInText(guild: Guild, text: string | null | undefined): string {
  if (!text) return '';
  return text.replace(/\b(\d{17,20})\b/g, (id) => {
    const m = guild.members.cache.get(id);
    return m ? (m.displayName || m.user.username) : resolveMemberInfo(guild, id).displayName;
  });
}

export function registerGuildRpgGameRoutes(
  app: FastifyInstance,
  client: Client,
  botAdminIds: string[] = env.botAdminIds
): void {
  const guard = requireGuildMember(client, botAdminIds);

  app.get('/api/v1/guilds/:guildId/rpg-game/state', { preHandler: guard }, async (request, reply) => {
    const guildId = (request.params as { guildId: string }).guildId;
    const userId = request.obUserId!;
    const guild = client.guilds.cache.get(guildId)!;
    const settings = getGuildSettings(guildId);

    if (!settings.enableEconomy) {
      return sendError(reply, 403, 'MODULE_DISABLED', 'Economy & RPG module is disabled on this server');
    }

    const globalCfg = getGlobalEconomyRpgConfig();
    const wallet = getWallet(guildId, userId);
    const memberStats = getMemberStats(guildId, userId);
    const combatStats = getCombatStats(guildId, userId);
    const modifiers = getActiveModifiers(guildId, userId);
    const clanHuntBonusPct = getUserClanHuntBonusPct(guildId, userId);

    const rawInventory = getInventory(guildId, userId);
    const inventory = rawInventory
      .map((row) => {
        const def = getItemDefinition(row.itemId);
        if (!def) return null;
        return {
          id: row.id,
          itemId: row.itemId,
          quantity: row.quantity,
          equipped: row.equipped,
          equipSlot: row.equipSlot ?? null,
          upgradeLevel: row.upgradeLevel ?? 0,
          item: {
            id: def.id,
            name: def.name,
            description: def.description,
            type: def.type,
            rarity: def.rarity,
            price: def.price,
            attackBonus: def.attackBonus,
            defenseBonus: def.defenseBonus,
            healthBonus: def.healthBonus,
            critChanceBonus: def.critChanceBonus,
            energyRestore: def.energyRestore,
            moodRestore: def.moodRestore,
            requiredClass: def.requiredClass ?? null,
            weaponPerk: def.weaponPerk ?? null,
          },
        };
      })
      .filter(Boolean);

    const roleShop = getShopItems(guildId, true).map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      price: s.price,
      roleId: s.roleId,
      roleName: s.roleId ? (guild.roles.cache.get(s.roleId)?.name ?? null) : null,
      stock: s.stock,
    }));

    const gearShop = getShopItemDefinitions(guildId).map((d) => ({
      id: d.id,
      name: d.name,
      description: d.description,
      type: d.type,
      rarity: d.rarity,
      price: d.price,
      attackBonus: d.attackBonus,
      defenseBonus: d.defenseBonus,
      healthBonus: d.healthBonus,
      critChanceBonus: d.critChanceBonus,
      energyRestore: d.energyRestore,
      moodRestore: d.moodRestore,
    }));

    const quests = settings.economyEnableQuests && settings.economyEnableRpg
      ? ensureDailyQuests(guildId, userId, settings)
      : [];

    let activeBossRow = null;
    if (settings.economyEnableBoss && settings.economyEnableRpg) {
      const newlyExpired = expireDueBosses(guildId);
      for (const eb of newlyExpired) {
        void syncBossDiscordMessage(client, eb.id, settings).catch(() => {});
      }
      activeBossRow = getActiveBoss(guildId);
    }
    const activeBoss = activeBossRow
      ? {
          id: activeBossRow.id,
          name: activeBossRow.name,
          status: activeBossRow.status,
          maxHp: activeBossRow.max_hp,
          currentHp: activeBossRow.current_hp,
          rewardPool: activeBossRow.reward_pool,
          spawnedAt: activeBossRow.spawned_at,
          endsAt: activeBossRow.ends_at,
          playerDamage: getPlayerBossDamage(activeBossRow.id, userId),
          topDamagers: getBossLeaderboard(activeBossRow.id, 10).map((d) => ({
            userId: d.user_id,
            damage: d.damage,
            hits: d.hits,
            ...resolveMemberInfo(guild, d.user_id),
          })),
        }
      : null;

    const userClan = settings.economyEnableClans ? getUserClan(guildId, userId) : null;
    const clans = settings.economyEnableClans
      ? getGuildClans(guildId).map((c) => ({
          ...c,
          ownerName: resolveMemberInfo(guild, c.ownerId).displayName,
        }))
      : [];

    const market = settings.economyEnableMarket
      ? getActiveMarketListings(guildId, 30).map((l) => ({
          ...l,
          sellerName: resolveMemberInfo(guild, l.sellerId).displayName,
          isMine: l.sellerId === userId,
        }))
      : [];

    const unlockedAch = new Set(getUnlockedAchievements(guildId, userId));
    const achProgress = getAchievementProgressMap(guildId, userId);
    const achievements = RPG_ACHIEVEMENTS.map((a) => ({
      id: a.id,
      emoji: a.emoji,
      tier: a.tier,
      rewardCoins: a.rewardCoins,
      rewardXp: a.rewardXp,
      title: a.title,
      desc: a.desc,
      titleBonus: a.titleBonus,
      progress: achProgress[a.id] ?? { current: unlockedAch.has(a.id) ? 1 : 0, target: 1 },
      unlocked: unlockedAch.has(a.id),
      active: wallet.activeTitle === a.id && unlockedAch.has(a.id),
    }));

    const drops = getActiveUnclaimedDrops(guildId, 10).map((d) => {
      const rewardItem = d.rewardItemId ? getItemDefinition(d.rewardItemId) : null;
      return {
        id: d.id,
        rewardCoins: d.rewardCoins,
        rewardItemName: rewardItem?.name ?? null,
        rewardItemRarity: rewardItem?.rarity ?? null,
        expiresAt: d.expiresAt,
      };
    });

    const leaderboard = getTopPower(guildId, 15).map((w, idx) => ({
      rank: idx + 1,
      userId: w.userId,
      power: w.power,
      balance: w.balance,
      bank: w.bank,
      total: w.balance + w.bank,
      rpgLevel: w.rpgLevel,
      ...resolveMemberInfo(guild, w.userId),
    }));
    const wealthLeaderboard = getTopBalances(guildId, 15).map((w, idx) => ({
      rank: idx + 1,
      userId: w.userId,
      power: getPlayerPowerScore(guildId, w.userId),
      balance: w.balance,
      bank: w.bank,
      total: w.balance + w.bank,
      rpgLevel: w.rpgLevel,
      ...resolveMemberInfo(guild, w.userId),
    }));
    const playerPower = getPlayerPowerScore(guildId, userId);

    const seasons = getSeasonArchive(guildId).slice(0, 5);
    const recentTxAll = getRecentTransactions(guildId, 50, userId).map((tx) => ({
      ...tx,
      description: resolveIdsInText(guild, tx.description),
    }));
    const recentTx = recentTxAll.slice(0, 15);
    const casinoLog = recentTxAll.filter((tx) => tx.type === 'gamble').slice(0, 12);
    const duels = getPlayerDuels(guildId, userId, 15).map((d) => {
      const challenger = resolveMemberInfo(guild, d.challengerId, 256);
      const opponent = resolveMemberInfo(guild, d.opponentId, 256);
      return {
        ...d,
        challengerName: challenger.displayName,
        opponentName: opponent.displayName,
        challengerAvatar: challenger.avatarUrl,
        opponentAvatar: opponent.avatarUrl,
        isIncoming: d.opponentId === userId,
      };
    });

    const expiredMp = expireDueMpGames(guildId);
    for (const eg of expiredMp) {
      void syncMpChallengeDiscordMessage(client, eg, settings, 'expired').catch(() => {});
    }
    const mpInvites = listPendingMpGamesForUser(guildId, userId, 10).map((g) => {
      const ch = resolveMemberInfo(guild, g.challengerId, 128);
      const op = resolveMemberInfo(guild, g.opponentId, 128);
      return {
        ...sanitizeMpGameForViewer(g, userId),
        challengerName: ch.displayName,
        challengerAvatar: ch.avatarUrl,
        opponentName: op.displayName,
        opponentAvatar: op.avatarUrl,
      };
    });

    const events = getRecentRpgEvents(guildId, 30).map((ev) => ({
      id: ev.id,
      eventType: ev.eventType,
      actorId: ev.actorId,
      actorName: ev.actorId ? resolveMemberInfo(guild, ev.actorId).displayName : null,
      targetId: ev.targetId,
      targetName: ev.targetId ? resolveMemberInfo(guild, ev.targetId).displayName : null,
      summary: ev.summary,
      meta: ev.meta,
      createdAt: ev.createdAt,
    }));

    const lastWorkMs = wallet.lastWork ? new Date(wallet.lastWork).getTime() : 0;
    const workCdMs = Math.max(globalCfg.minWorkCooldownMinutes, settings.economyWorkCooldown ?? 30) * 60 * 1000;
    const lastHuntMs = wallet.lastHunt ? new Date(wallet.lastHunt).getTime() : 0;
    const huntCdMs = getHuntCooldownMs(settings, modifiers.huntCdReductionPct);
    const lastDailyMs = wallet.lastDaily ? new Date(wallet.lastDaily).getTime() : 0;
    const lastRobMs = wallet.lastRob;
    const bankStatus = getBankStatus(wallet, settings);
    void lastRobMs;
    const bossCdMs = Math.max(5, settings.economyBossHitCooldownSec ?? 30) * 1000;
    const bossLastHitMs = activeBoss?.playerDamage.lastHitAt ?? 0;

    return sendOk(reply, {
      guild: {
        guildId: guild.id,
        name: guild.name,
        iconUrl: guild.iconURL({ size: 128 }),
        memberCount: guild.memberCount,
        isManagerOrAdmin: request.obGuildTier === 'bot_admin' || request.obGuildTier === 'guild_admin' || request.obGuildTier === 'guild_manager',
      },
      config: {
        currencyName: settings.economyCurrencyName,
        currencyEmoji: settings.economyCurrencyEmoji,
        language: settings.economyLanguage,
        dailyAmount: Math.min(globalCfg.maxDailyReward, settings.economyDailyAmount),
        dailyStreakBonus: settings.economyDailyStreakBonus,
        dailyMaxStreakBonus: settings.economyDailyMaxStreakBonus,
        workMin: Math.min(globalCfg.maxWorkReward, settings.economyWorkMin),
        workMax: Math.min(globalCfg.maxWorkReward, settings.economyWorkMax),
        workCooldownMinutes: Math.max(globalCfg.minWorkCooldownMinutes, settings.economyWorkCooldown),
        bankInterest: Math.min(globalCfg.maxBankInterest, settings.economyBankInterest),
        bankInterestIntervalHours: settings.economyBankInterestIntervalHours,
        bankCooldownMinutes: bankStatus.cooldownMin,
        bankDailyLimit: bankStatus.dailyLimit,
        bankWithdrawFeePct: bankStatus.withdrawFeePct,
        bankOpsUsedToday: bankStatus.opsUsedToday,
        transferFee: settings.economyTransferFee,
        enableBank: settings.economyEnableBank,
        enableShop: settings.economyEnableShop,
        enableRpg: settings.economyEnableRpg,
        enableCasino: settings.economyEnableCasino,
        enableDuels: settings.economyEnableDuels && globalCfg.allowDuelsCoinsGlobal,
        maxDuelBet: Math.min(globalCfg.maxDuelBet, settings.economyDuelMaxBet ?? 1000),
        enablePve: settings.economyEnablePve && globalCfg.allowPveGlobal,
        enableEncounters: settings.economyEnableEncounters,
        enableDrops: settings.economyEnableDrops && globalCfg.allowDropsGlobal,
        enableQuests: settings.economyEnableQuests,
        questQuietMode: settings.economyQuestQuietMode,
        questTimezone: normalizeTimezone(settings.timezone, QUEST_TIMEZONE),
        questResetAt: getNextQuestResetAt(Date.now(), settings.timezone),
        timezone: normalizeTimezone(settings.timezone, QUEST_TIMEZONE),
        enableCrafting: settings.economyEnableCrafting,
        upgradeMaxLevel: settings.economyUpgradeMaxLevel,
        upgradeSuccessRate: settings.economyUpgradeSuccessRate,
        upgradeBaseCost: settings.economyUpgradeBaseCost,
        salvageCoinPct: settings.economySalvageCoinPct,
        enableMarket: settings.economyEnableMarket,
        marketMaxListings: settings.economyMarketMaxListings,
        enableBoss: settings.economyEnableBoss && globalCfg.allowPveGlobal,
        enableContracts: settings.economyEnableContracts,
        bossEnergyCost: settings.economyBossEnergyCost,
        bossHitCooldownSec: settings.economyBossHitCooldownSec,
        enableClans: settings.economyEnableClans,
        clanCreateCost: settings.economyClanCreateCost,
        clanMaxMembers: settings.economyClanMaxMembers,
        clanMaxLevel: settings.economyClanMaxLevel,
        enableClasses: settings.economyEnableClasses,
        classSwitchCost: settings.economyClassSwitchCost,
        enablePets: settings.economyEnablePets,
        petUnlockCost: settings.economyPetUnlockCost,
        mountUnlockCost: getMountUnlockCost(settings),
        enableRob: settings.economyEnableRob,
        robSuccessChance: settings.economyRobSuccessChance,
        robMaxStealPct: settings.economyRobMaxStealPct,
        robFinePct: settings.economyRobFinePct,
        robCooldownMinutes: settings.economyRobCooldownMinutes,
        robMinTargetCash: settings.economyRobMinTargetCash,
        huntEnergyCost: settings.economyHuntEnergyCost,
        huntCooldownMinutes: Math.max(globalCfg.minHuntCooldownMinutes, settings.economyHuntCooldownMinutes),
        seasonNumber: settings.economySeasonNumber ?? 1,
        passiveEnergyTickEnabled:
          settings.economyPassiveEnergyRegenEnabled ||
          settings.enableDynamicRoles ||
          settings.enableAutoLeaderboard ||
          settings.enableAchievements,
        passiveEnergyRegenEnabled: settings.economyPassiveEnergyRegenEnabled,
        passiveEnergyRegenHoursToFull: settings.economyPassiveEnergyRegenHoursToFull ?? 72,
        voiceEnergyRegenEnabled: settings.economyVoiceEnergyRegenEnabled,
        voiceEnergyPerMinute: settings.economyVoiceEnergyPerMinute ?? 1.5,
        restEnabled: settings.economyRestEnabled,
        restEnergy: settings.economyRestEnergy ?? 25,
        restCooldownMinutes: settings.economyRestCooldownMinutes ?? 180,
        dailyEnergyBonus: settings.economyDailyEnergyBonus ?? 20,
        questEnergyBonus: settings.economyQuestEnergyBonus ?? 10,
        craftPotionShardCost: settings.economyCraftPotionShardCost ?? 12,
      },
      wallet: {
        ...wallet,
        power: playerPower,
        xpForNext: xpForNextRpgLevel(wallet.rpgLevel),
      },
      cooldowns: {
        dailyReadyAt: lastDailyMs > 0 ? lastDailyMs + 24 * 60 * 60 * 1000 : 0,
        workReadyAt: lastWorkMs > 0 ? lastWorkMs + workCdMs : 0,
        huntReadyAt: lastHuntMs > 0 ? lastHuntMs + huntCdMs : 0,
        robReadyAt: wallet.lastRob > 0 ? wallet.lastRob + Math.max(5, settings.economyRobCooldownMinutes ?? 60) * 60 * 1000 : 0,
        bankReadyAt: bankStatus.readyAtMs,
        bossReadyAt: bossLastHitMs > 0 ? bossLastHitMs + bossCdMs : 0,
        restReadyAt:
          wallet.lastRest > 0
            ? wallet.lastRest + Math.max(5, Math.min(1440, settings.economyRestCooldownMinutes ?? 180)) * 60 * 1000
            : 0,
      },
      stats: {
        mood: Math.round(memberStats.mood),
        energy: Math.round(memberStats.energy),
        activity: Math.round(memberStats.activity),
      },
      combatStats,
      modifiers: { ...modifiers, clanHuntBonusPct },
      inventory,
      shop: { roles: roleShop, gear: gearShop, purchases: getRolePurchasesForUser(guildId, userId, 20) },
      ownedPets: getUserPetCollection(guildId, userId),
      ownedMounts: getUserMountCollection(guildId, userId),
      quests,
      activeBoss,
      userClan,
      clans,
      market,
      achievements,
      drops,
      leaderboard,
      wealthLeaderboard,
      seasons,
      recentTx,
      casinoLog,
      duels,
      mpInvites,
      events,
      catalog: {
        huntTiers: Object.values(HUNT_TIERS).map((t) => ({
          key: t.key,
          emoji: t.emoji,
          label: t.label,
          enemyPower: t.enemyPower,
          energyCost: Math.max(1, Math.round((settings.economyHuntEnergyCost ?? 15) * t.energyMult)),
          rewardMult: t.rewardMult,
          xpBase: t.xpReward,
        })),
        classes: Object.values(RPG_CLASSES),
        pets: Object.values(RPG_PETS),
        mounts: Object.values(RPG_MOUNTS),
      },
    });
  });

  app.get('/api/v1/guilds/:guildId/rpg-game/targets', { preHandler: guard }, async (request, reply) => {
    const guildId = (request.params as { guildId: string }).guildId;
    const userId = request.obUserId!;
    const guild = client.guilds.cache.get(guildId)!;
    const rawQ = String(((request.query as { q?: string }).q ?? '')).trim().toLowerCase();

    const results: Array<{ userId: string; displayName: string; avatarUrl: string | null; balance: number }> = [];
    for (const member of guild.members.cache.values()) {
      if (member.user.bot || member.id === userId) continue;
      const dn = member.displayName || member.user.username;
      if (rawQ && !dn.toLowerCase().includes(rawQ) && !member.user.username.toLowerCase().includes(rawQ) && !member.id.includes(rawQ)) {
        continue;
      }
      const w = getWallet(guildId, member.id);
      results.push({
        userId: member.id,
        displayName: dn,
        avatarUrl: resolveRpgAvatarUrl(
          member.user.displayAvatarURL({ size: 128 }),
          w.rpgClass,
          w.rpgGender,
          w.rpgAvatarMode
        ),
        balance: w.balance,
      });
      if (results.length >= 15) break;
    }

    return sendOk(reply, { targets: results });
  });

  app.get('/api/v1/guilds/:guildId/rpg-game/clans/:clanId/members', { preHandler: guard }, async (request, reply) => {
    const guildId = (request.params as { guildId: string }).guildId;
    const clanId = Number.parseInt((request.params as { clanId: string }).clanId, 10);
    if (!Number.isInteger(clanId) || clanId <= 0) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid clan ID');
    const guild = client.guilds.cache.get(guildId)!;
    const members = getClanMembers(guildId, clanId).map((m) => {
      const w = getWallet(guildId, m.userId);
      const info = resolveMemberInfo(guild, m.userId, 128);
      return {
        userId: m.userId,
        displayName: info.displayName,
        avatarUrl: info.avatarUrl,
        role: m.role,
        donated: m.donated,
        joinedAt: m.joinedAt,
        rpgLevel: w.rpgLevel,
        rpgClass: w.rpgClass,
        rpgGender: w.rpgGender,
        petKey: w.petKey,
        duelWins: w.duelWins,
        duelLosses: w.duelLosses,
      };
    });
    return sendOk(reply, { clanId, members });
  });

  app.get('/api/v1/guilds/:guildId/rpg-game/players/:targetUserId', { preHandler: guard }, async (request, reply) => {
    const guildId = (request.params as { guildId: string }).guildId;
    const targetUserId = (request.params as { targetUserId: string }).targetUserId;
    if (!/^\d{17,20}$/.test(targetUserId)) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid user ID');
    const guild = client.guilds.cache.get(guildId)!;
    const w = getWallet(guildId, targetUserId);
    const info = resolveMemberInfo(guild, targetUserId, 256);
    const combatStats = getCombatStats(guildId, targetUserId);
    const clan = getUserClan(guildId, targetUserId);
    const unlockedAch = getUnlockedAchievements(guildId, targetUserId);
    const equippedItems = getInventory(guildId, targetUserId)
      .filter((row) => row.equipped)
      .map((row) => {
        const def = getItemDefinition(row.itemId);
        if (!def) return null;
        return {
          id: row.id,
          itemId: row.itemId,
          equipSlot: row.equipSlot ?? null,
          upgradeLevel: row.upgradeLevel ?? 0,
          item: {
            id: def.id,
            name: def.name,
            type: def.type,
            rarity: def.rarity,
            attackBonus: def.attackBonus,
            defenseBonus: def.defenseBonus,
            healthBonus: def.healthBonus,
            critChanceBonus: def.critChanceBonus,
            requiredClass: def.requiredClass ?? null,
            weaponPerk: def.weaponPerk ?? null,
          },
        };
      })
      .filter(Boolean);

    return sendOk(reply, {
      player: {
        userId: targetUserId,
        displayName: info.displayName,
        avatarUrl: info.avatarUrl,
        rpgLevel: w.rpgLevel,
        rpgXp: w.rpgXp,
        xpForNext: xpForNextRpgLevel(w.rpgLevel),
        rpgClass: w.rpgClass,
        rpgGender: w.rpgGender,
        rpgAvatarMode: w.rpgAvatarMode,
        petKey: w.petKey,
        petLevel: w.petLevel,
        mountKey: w.mountKey,
        mountLevel: w.mountLevel,
        mountInfo: isValidMountKey(w.mountKey)
          ? {
              key: w.mountKey,
              emoji: RPG_MOUNTS[w.mountKey].emoji,
              label: RPG_MOUNTS[w.mountKey].label,
              level: w.mountLevel,
              cdReductionPct: getMountCooldownReductionPctFromState(w.mountKey, w.mountLevel),
            }
          : null,
        activeTitle: w.activeTitle,
        activeTitleInfo: (() => {
          if (!w.activeTitle || !unlockedAch.includes(w.activeTitle)) return null;
          const def = getAchievementDef(w.activeTitle);
          if (!def) return null;
          return {
            id: def.id,
            emoji: def.emoji,
            tier: def.tier,
            title: def.title,
            titleBonus: def.titleBonus,
          };
        })(),
        pveWins: w.pveWins,
        pveLosses: w.pveLosses,
        duelWins: w.duelWins,
        duelLosses: w.duelLosses,
        robWins: w.robWins,
        robLosses: w.robLosses,
        clan: clan ? { id: clan.id, name: clan.name, level: clan.level, huntBonusPct: clan.huntBonusPct } : null,
        power: getPlayerPowerScore(guildId, targetUserId),
        combatStats,
        equippedItems,
        achievementsCount: unlockedAch.length,
        achievementsTotal: RPG_ACHIEVEMENTS.length,
      },
    });
  });
}
