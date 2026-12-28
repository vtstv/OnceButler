// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Settings Repository
// Licensed under MIT License

import { getDb } from '../db.js';
import { normalizeModuleLocaleSetting, type ModuleLocaleSetting } from '../../utils/i18n.js';
import {
  DEFAULT_STEAM_NEWS_CATEGORIES,
  normalizeSteamNewsCategories,
  type SteamNewsCategory,
} from '../../steamnews/types.js';

export interface GuildSettings {
  guildId: string;
  language: string;
  timezone: string;
  managerRoles: string[];
  rolePreset: string;
  setupComplete: boolean;
  enableRoleColors: boolean;
  enableChaosRoles: boolean;
  enableAchievements: boolean;
  maxRolesPerUser: number;
  enableAutoLeaderboard: boolean;
  leaderboardChannelId: string | null;
  leaderboardIntervalMinutes: number;
  leaderboardMessageId: string | null;
  statGainMultiplier: number;
  statDrainMultiplier: number;
  // Welcome/Leave module
  enableWelcome: boolean;
  enableLeaveMessages: boolean;
  welcomeChannelId: string | null;
  welcomeRoleId: string | null;
  welcomeMessage: string | null;
  leaveMessage: string | null;
  welcomeImageUrl: string | null;
  leaveImageUrl: string | null;
  // Economy module
  enableEconomy: boolean;
  economyCurrencyName: string;
  economyCurrencyEmoji: string;
  economyDailyAmount: number;
  economyWorkMin: number;
  economyWorkMax: number;
  economyDailyReward: number;
  economyWorkCooldown: number;
  economyBankInterest: number;
  economyTransferFee: number;
  economyLanguage: ModuleLocaleSetting;
  economyHubChannelId: string | null;
  economyHubMessageId: string | null;
  economyDropChannelId: string | null;
  economyLogChannelId: string | null;
  economyChallengeChannelId: string | null;
  economyEnableBank: boolean;
  economyEnableShop: boolean;
  economyEnableRpg: boolean;
  economyEnableCasino: boolean;
  economyEnableDuels: boolean;
  economyEnablePve: boolean;
  economyEnableDrops: boolean;
  economyDropIntervalMinutes: number;
  economyDropMinCoins: number;
  economyDropMaxCoins: number;
  economyDropItemChance: number;
  economyDailyStreakBonus: number;
  economyDailyMaxStreakBonus: number;
  economyHuntCooldownMinutes: number;
  economyHuntEnergyCost: number;
  economyHuntRewardMin: number;
  economyHuntRewardMax: number;
  economyHuntItemChance: number;
  economyDuelMaxBet: number;
  economyBankInterestIntervalHours: number;
  economyLastDropAt: number;
  economyHubTitle: string | null;
  economyHubDescription: string | null;
  economyHubColor: string | null;
  economyEnableQuests: boolean;
  economyQuestRewardMult: number;
  economyQuestQuietMode: boolean;
  economyEnableCrafting: boolean;
  economyUpgradeMaxLevel: number;
  economyUpgradeSuccessRate: number;
  economyUpgradeBaseCost: number;
  economySalvageCoinPct: number;
  economyEnableMarket: boolean;
  economyMarketMaxListings: number;
  economyMarketTtlHours: number;
  economyEnableBoss: boolean;
  economyEnableContracts: boolean;
  economyBossChannelId: string | null;
  economyTimezone: string;
  economyBossSpawnMode: 'interval' | 'daily_random' | 'window' | 'fixed';
  economyBossIntervalHours: number;
  economyBossWindowStartHour: number;
  economyBossWindowEndHour: number;
  economyBossFixedTimes: string;
  economyBossNextSpawnAt: number;
  economyBossLastSlotKey: string | null;
  economyBossBaseHp: number;
  economyBossRewardPool: number;
  economyBossHitCooldownSec: number;
  economyBossEnergyCost: number;
  economyLastBossAt: number;
  economyBossClassWeaponEnabled: boolean;
  economyBossClassWeaponChance: number;
  economyBossClassWeaponMode: 'top_n_random' | 'top_n_class' | 'single_raid_roll';
  economyBossClassWeaponTopN: number;
  economyBossClassWeaponMinDmgPct: number;
  economyBossLootTopN: number;
  economyBossLootChance: number;
  economyBossLootTier: 'normal' | 'hard' | 'boss';
  economyLootWeightsJson: string | null;
  economyEnableClans: boolean;
  economyClanCreateCost: number;
  economyClanMaxMembers: number;
  economyClanMaxLevel: number;
  economyEnableClasses: boolean;
  economyClassSwitchCost: number;
  economyEnablePets: boolean;
  economyPetUnlockCost: number;
  economyEnableRob: boolean;
  economyRobSuccessChance: number;
  economyRobMaxStealPct: number;
  economyRobFinePct: number;
  economyRobCooldownMinutes: number;
  economyRobMinTargetCash: number;
  economyCoinsPerMessage: number;
  economyMessageCooldownSec: number;
  economyCoinsPerVoiceMin: number;
  economySeasonNumber: number;
  economySeasonStartedAt: number | null;
  economySeasonRole1Id: string | null;
  economySeasonRole2Id: string | null;
  economySeasonRole3Id: string | null;
  economyEnableEncounters: boolean;
  economyPassiveEnergyRegenEnabled: boolean;
  economyPassiveEnergyRegenHoursToFull: number;
  economyLastEnergyRegenAt: number;
  economyRestEnabled: boolean;
  economyRestEnergy: number;
  economyRestCooldownMinutes: number;
  economyDailyEnergyBonus: number;
  economyQuestEnergyBonus: number;
  economyCraftPotionShardCost: number;
  economyDuelDmNotifications: boolean;
  economyMpDeleteExpired: boolean;
  economyDropDeleteExpired: boolean;
  economyDiscordCardUi: boolean;
  economyBankCooldownMinutes: number;
  economyBankDailyLimit: number;
  economyBankWithdrawFeePct: number;
  economyVoiceEnergyRegenEnabled: boolean;
  economyVoiceEnergyPerMinute: number;
  // Giveaways module
  enableGiveaways: boolean;
  giveawayMinDuration: number;
  giveawayMaxDuration: number;
  giveawayMaxWinners: number;
  giveawayDmWinners: boolean;
  // Reaction Roles module
  enableReactionRoles: boolean;
  reactionRolesChannelId: string | null;
  // Leveling module
  enableLeveling: boolean;
  levelingXpPerMessage: number;
  levelingXpPerVoiceMinute: number;
  levelingXpCooldown: number;
  levelingAnnouncementChannelId: string | null;
  levelingAnnounceLevelUp: boolean;
  levelingStackRoles: boolean;
  // Image Generation module
  enableImageGen: boolean;
  imageGenProvider: 'cloudflare' | 'together' | 'gemini';
  imageGenApiKey: string | null;
  imageGenAccountId: string | null;
  imageGenChannelId: string | null;
  imageGenUserDailyLimit: number;
  imageGenGuildDailyLimit: number;
  imageGenGeminiMethod: 'api' | 'vertex';
  // Temp Voice Channels module
  enableTempVoice: boolean;
  tempVoiceTriggerChannelId: string | null;
  tempVoiceCategoryId: string | null;
  tempVoiceNameTemplate: string;
  tempVoiceUserLimit: number;
  tempVoiceControlChannelId: string | null;
  tempVoiceControlMessageId: string | null;
  // Steam News module
  enableSteamNews: boolean;
  steamNewsChannelId: string | null;
  steamNewsGeminiKey: string | null;
  steamNewsCheckInterval: number;
  steamNewsCustomized: boolean;
  steamNewsMode: 'localized' | 'original';
  steamNewsUseAi: boolean;
  steamNewsAiProvider: 'gemini' | 'tokenharbor';
  steamNewsTokenHarborKey: string | null;
  steamNewsTokenHarborModel: string | null;
  steamNewsCategories: SteamNewsCategory[];
  steamNewsDeletePrevious: boolean;
  // AI Module
  enableAI: boolean;
  aiProvider: 'cloudflare' | 'gemini' | 'tokenharbor';
  aiApiKey: string | null;
  aiAccountId: string | null;
  aiModel: string | null;
  aiChannelId: string | null;
  aiAllowAllChannels: boolean;
  aiAllowDMs: boolean;
  aiAllowReplyTrigger: boolean;
  aiDefaultTranslateLanguage: string;
  aiMaxMediaSizeMb: number;
  // Dynamic Roles module
  enableDynamicRoles: boolean;
  // Twitch Drops module
  enableTwitchDrops: boolean;
  twitchDropsChannelId: string | null;
  twitchDropsApiUrl: string;
  twitchDropsApiKey: string | null;
  twitchDropsCheckInterval: number;
  twitchDropsCustomized: boolean;
  twitchDropsDeleteExpired: boolean;
  // Event Notifications module
  enableEventNotifications: boolean;
  eventNotificationsKeepOldMessages: number;
  // Tickets / Support module
  enableTickets: boolean;
  ticketsMode: 'thread' | 'channel';
  ticketsPanelChannelId: string | null;
  ticketsPanelMessageId: string | null;
  ticketsCategoryId: string | null;
  ticketsLogChannelId: string | null;
  ticketsSupportRoleIds: string[];
  ticketsPanelTitle: string | null;
  ticketsPanelDescription: string | null;
  ticketsWelcomeMessage: string | null;
  ticketsMaxOpenPerUser: number;
  ticketsCounter: number;
  ticketsPanelButtonLabel: string | null;
  ticketsPanelButtonEmoji: string | null;
  ticketsPanelColor: string | null;
  ticketsChannelNameTemplate: string | null;
  ticketsAllowUserClose: boolean;
  // LFG / Squad Signups module
  enableLfg: boolean;
  lfgChannelId: string | null;
  lfgPingRoleId: string | null;
  lfgDefaultMaxSlots: number;
  lfgAllowMemberCreate: boolean;
  lfgReminderMinutes: number;
  lfgTimezone: string;
  // Stream & Feed Alerts module
  enableStreamAlerts: boolean;
  streamAlertsChannelId: string | null;
  streamAlertsCheckInterval: number;
  streamAlertsTwitchClientId: string | null;
  streamAlertsTwitchClientSecret: string | null;
  streamAlertsDefaultImageUrl: string | null;
  streamAlertsDeleteOnOffline: boolean;
  // Per-module localization overrides ('auto' | 'en' | 'ru' | 'de')
  welcomeLanguage: ModuleLocaleSetting;
  leaderboardLanguage: ModuleLocaleSetting;
  tempVoiceLanguage: ModuleLocaleSetting;
  ticketsLanguage: ModuleLocaleSetting;
  lfgLanguage: ModuleLocaleSetting;
  streamAlertsLanguage: ModuleLocaleSetting;
  birthdaysLanguage: ModuleLocaleSetting;
  // Birthdays & Member Cards module
  enableBirthdays: boolean;
  birthdaysPanelChannelId: string | null;
  birthdaysPanelMessageId: string | null;
  birthdaysListMessageId: string | null;
  birthdaysAnnounceChannelId: string | null;
  birthdaysPrivacyMode: 'visible' | 'anonymous' | 'user_choice';
  birthdaysGreetingMessage: string | null;
  birthdaysGreetingImageUrl: string | null;
  birthdaysRoleId: string | null;
  birthdaysRewardCoins: number;
  birthdaysTimezone: string;
  birthdaysPanelTitle: string | null;
  birthdaysPanelDescription: string | null;
  birthdaysCalendarTitle: string | null;
  birthdaysGreetingTitle: string | null;
  birthdaysColor: string | null;
  birthdaysReminderDaysBefore: number;
  birthdaysReminderTitle: string | null;
  birthdaysReminderMessage: string | null;
  // AI Digest / Summarizer module
  enableAiDigest: boolean;
  aiDigestChannelId: string | null;
  aiDigestLanguage: ModuleLocaleSetting;
  aiDigestCheckInterval: number;
  aiDigestProvider: 'gemini' | 'tokenharbor' | 'cloudflare';
  aiDigestApiKey: string | null;
  aiDigestAccountId: string | null;
  aiDigestModel: string | null;
  aiDigestUseGlobalKey: boolean;
  aiDigestDeletePrevious: boolean;
  aiDigestPostMode: 'per_item' | 'digest';
  aiDigestMaxInputChars: number;
  aiDigestMaxOutputWords: number;
  aiDigestMaxVideoMinutes: number;
  aiDigestMinAgeMinutes: number;
  aiDigestEmojiMode: 'none' | 'minimal' | 'normal';
  aiDigestYoutubeMode: 'transcript' | 'gemini_video' | 'auto';
  aiDigestVideoFps: number;
}

const DEFAULT_SETTINGS: Omit<GuildSettings, 'guildId'> = {
  language: 'en',
  timezone: 'Europe/Berlin',
  managerRoles: [],
  rolePreset: 'en',
  setupComplete: false,
  enableRoleColors: true,
  enableChaosRoles: true,
  enableAchievements: true,
  maxRolesPerUser: 2,
  enableAutoLeaderboard: false,
  leaderboardChannelId: null,
  leaderboardIntervalMinutes: 60,
  leaderboardMessageId: null,
  statGainMultiplier: 1.0,
  statDrainMultiplier: 0.5,
  // Welcome/Leave module
  enableWelcome: false,
  enableLeaveMessages: true,
  welcomeChannelId: null,
  welcomeRoleId: null,
  welcomeMessage: null,
  leaveMessage: null,
  welcomeImageUrl: null,
  leaveImageUrl: null,
  // Economy module
  enableEconomy: false,
  economyCurrencyName: 'coins',
  economyCurrencyEmoji: '🪙',
  economyDailyAmount: 100,
  economyWorkMin: 10,
  economyWorkMax: 50,
  economyDailyReward: 100,
  economyWorkCooldown: 30,
  economyBankInterest: 0.01,
  economyTransferFee: 0,
  economyLanguage: 'auto',
  economyHubChannelId: null,
  economyHubMessageId: null,
  economyDropChannelId: null,
  economyLogChannelId: null,
  economyChallengeChannelId: null,
  economyEnableBank: true,
  economyEnableShop: true,
  economyEnableRpg: true,
  economyEnableCasino: true,
  economyEnableDuels: true,
  economyEnablePve: true,
  economyEnableDrops: false,
  economyDropIntervalMinutes: 180,
  economyDropMinCoins: 25,
  economyDropMaxCoins: 120,
  economyDropItemChance: 15,
  economyDailyStreakBonus: 10,
  economyDailyMaxStreakBonus: 100,
  economyHuntCooldownMinutes: 20,
  economyHuntEnergyCost: 15,
  economyHuntRewardMin: 20,
  economyHuntRewardMax: 80,
  economyHuntItemChance: 20,
  economyDuelMaxBet: 1000,
  economyBankInterestIntervalHours: 24,
  economyLastDropAt: 0,
  economyHubTitle: null,
  economyHubDescription: null,
  economyHubColor: null,
  economyEnableQuests: true,
  economyQuestRewardMult: 1.0,
  economyQuestQuietMode: false,
  economyEnableCrafting: true,
  economyUpgradeMaxLevel: 5,
  economyUpgradeSuccessRate: 75,
  economyUpgradeBaseCost: 75,
  economySalvageCoinPct: 35,
  economyEnableMarket: true,
  economyMarketMaxListings: 5,
  economyMarketTtlHours: 72,
  economyEnableBoss: true,
  economyEnableContracts: true,
  economyBossChannelId: null,
  economyTimezone: 'Europe/Berlin',
  economyBossSpawnMode: 'interval',
  economyBossIntervalHours: 24,
  economyBossWindowStartHour: 10,
  economyBossWindowEndHour: 22,
  economyBossFixedTimes: '[]',
  economyBossNextSpawnAt: 0,
  economyBossLastSlotKey: null,
  economyBossBaseHp: 1200,
  economyBossRewardPool: 1500,
  economyBossHitCooldownSec: 30,
  economyBossEnergyCost: 10,
  economyLastBossAt: 0,
  economyBossClassWeaponEnabled: true,
  economyBossClassWeaponChance: 8,
  economyBossClassWeaponMode: 'top_n_random',
  economyBossClassWeaponTopN: 3,
  economyBossClassWeaponMinDmgPct: 5,
  economyBossLootTopN: 3,
  economyBossLootChance: 100,
  economyBossLootTier: 'hard',
  economyLootWeightsJson: null,
  economyEnableClans: true,
  economyClanCreateCost: 1000,
  economyClanMaxMembers: 20,
  economyClanMaxLevel: 5,
  economyEnableClasses: true,
  economyClassSwitchCost: 200,
  economyEnablePets: true,
  economyPetUnlockCost: 500,
  economyEnableRob: true,
  economyRobSuccessChance: 40,
  economyRobMaxStealPct: 20,
  economyRobFinePct: 15,
  economyRobCooldownMinutes: 60,
  economyRobMinTargetCash: 100,
  economyCoinsPerMessage: 0,
  economyMessageCooldownSec: 60,
  economyCoinsPerVoiceMin: 0,
  economySeasonNumber: 1,
  economySeasonStartedAt: null,
  economySeasonRole1Id: null,
  economySeasonRole2Id: null,
  economySeasonRole3Id: null,
  economyEnableEncounters: true,
  economyPassiveEnergyRegenEnabled: true,
  economyPassiveEnergyRegenHoursToFull: 72,
  economyLastEnergyRegenAt: 0,
  economyRestEnabled: true,
  economyRestEnergy: 25,
  economyRestCooldownMinutes: 180,
  economyDailyEnergyBonus: 20,
  economyQuestEnergyBonus: 10,
  economyCraftPotionShardCost: 12,
  economyDuelDmNotifications: false,
  economyMpDeleteExpired: false,
  economyDropDeleteExpired: true,
  economyDiscordCardUi: true,
  economyBankCooldownMinutes: 0,
  economyBankDailyLimit: 0,
  economyBankWithdrawFeePct: 0,
  economyVoiceEnergyRegenEnabled: true,
  economyVoiceEnergyPerMinute: 1.5,
  // Giveaways module
  enableGiveaways: true,
  giveawayMinDuration: 1,
  giveawayMaxDuration: 10080,
  giveawayMaxWinners: 20,
  giveawayDmWinners: true,
  // Reaction Roles module
  enableReactionRoles: false,
  reactionRolesChannelId: null,
  // Leveling module
  enableLeveling: false,
  levelingXpPerMessage: 15,
  levelingXpPerVoiceMinute: 5,
  levelingXpCooldown: 60,
  levelingAnnouncementChannelId: null,
  levelingAnnounceLevelUp: true,
  levelingStackRoles: false,
  // Image Generation module
  enableImageGen: false,
  imageGenProvider: 'together',
  imageGenApiKey: null,
  imageGenAccountId: null,
  imageGenChannelId: null,
  imageGenUserDailyLimit: 5,
  imageGenGuildDailyLimit: 50,
  imageGenGeminiMethod: 'api',
  // Temp Voice Channels module
  enableTempVoice: false,
  tempVoiceTriggerChannelId: null,
  tempVoiceCategoryId: null,
  tempVoiceNameTemplate: '🔊 {user}',
  tempVoiceUserLimit: 0,
  tempVoiceControlChannelId: null,
  tempVoiceControlMessageId: null,
  // Steam News module
  enableSteamNews: false,
  steamNewsChannelId: null,
  steamNewsGeminiKey: null,
  steamNewsCheckInterval: 60,
  steamNewsCustomized: false,
  steamNewsMode: 'localized',
  steamNewsUseAi: true,
  steamNewsAiProvider: 'gemini',
  steamNewsTokenHarborKey: null,
  steamNewsTokenHarborModel: 'deepseek-v4.1-flash:free',
  steamNewsCategories: [...DEFAULT_STEAM_NEWS_CATEGORIES],
  steamNewsDeletePrevious: false,
  // AI Module
  enableAI: false,
  aiProvider: 'cloudflare',
  aiApiKey: null,
  aiAccountId: null,
  aiModel: null,
  aiChannelId: null,
  aiAllowAllChannels: false,
  aiAllowDMs: false,
  aiAllowReplyTrigger: true,
  aiDefaultTranslateLanguage: 'ru',
  aiMaxMediaSizeMb: 5,
  // Dynamic Roles module
  enableDynamicRoles: false,
  // Twitch Drops module
  enableTwitchDrops: false,
  twitchDropsChannelId: null,
  twitchDropsApiUrl: 'http://twitch-drops-notifier:7080',
  twitchDropsApiKey: null,
  twitchDropsCheckInterval: 60,
  twitchDropsCustomized: false,
  twitchDropsDeleteExpired: false,
  // Event Notifications module
  enableEventNotifications: false,
  eventNotificationsKeepOldMessages: 1,
  // Tickets / Support module
  enableTickets: false,
  ticketsMode: 'thread',
  ticketsPanelChannelId: null,
  ticketsPanelMessageId: null,
  ticketsCategoryId: null,
  ticketsLogChannelId: null,
  ticketsSupportRoleIds: [],
  ticketsPanelTitle: null,
  ticketsPanelDescription: null,
  ticketsWelcomeMessage: null,
  ticketsMaxOpenPerUser: 1,
  ticketsCounter: 0,
  ticketsPanelButtonLabel: null,
  ticketsPanelButtonEmoji: null,
  ticketsPanelColor: null,
  ticketsChannelNameTemplate: null,
  ticketsAllowUserClose: true,
  // LFG / Squad Signups module
  enableLfg: false,
  lfgChannelId: null,
  lfgPingRoleId: null,
  lfgDefaultMaxSlots: 4,
  lfgAllowMemberCreate: true,
  lfgReminderMinutes: 15,
  lfgTimezone: 'Europe/Berlin',
  // Stream & Feed Alerts module
  enableStreamAlerts: false,
  streamAlertsChannelId: null,
  streamAlertsCheckInterval: 10,
  streamAlertsTwitchClientId: null,
  streamAlertsTwitchClientSecret: null,
  streamAlertsDefaultImageUrl: null,
  streamAlertsDeleteOnOffline: false,
  welcomeLanguage: 'auto',
  leaderboardLanguage: 'auto',
  tempVoiceLanguage: 'auto',
  ticketsLanguage: 'auto',
  lfgLanguage: 'auto',
  streamAlertsLanguage: 'auto',
  birthdaysLanguage: 'auto',
  // Birthdays & Member Cards module
  enableBirthdays: false,
  birthdaysPanelChannelId: null,
  birthdaysPanelMessageId: null,
  birthdaysListMessageId: null,
  birthdaysAnnounceChannelId: null,
  birthdaysPrivacyMode: 'user_choice',
  birthdaysGreetingMessage: null,
  birthdaysGreetingImageUrl: null,
  birthdaysRoleId: null,
  birthdaysRewardCoins: 0,
  birthdaysTimezone: 'UTC',
  birthdaysPanelTitle: null,
  birthdaysPanelDescription: null,
  birthdaysCalendarTitle: null,
  birthdaysGreetingTitle: null,
  birthdaysColor: null,
  birthdaysReminderDaysBefore: 0,
  birthdaysReminderTitle: null,
  birthdaysReminderMessage: null,
  // AI Digest / Summarizer module
  enableAiDigest: false,
  aiDigestChannelId: null,
  aiDigestLanguage: 'auto',
  aiDigestCheckInterval: 1440,
  aiDigestProvider: 'gemini',
  aiDigestApiKey: null,
  aiDigestAccountId: null,
  aiDigestModel: null,
  aiDigestUseGlobalKey: true,
  aiDigestDeletePrevious: false,
  aiDigestPostMode: 'per_item',
  aiDigestMaxInputChars: 65000,
  aiDigestMaxOutputWords: 250,
  aiDigestMaxVideoMinutes: 120,
  aiDigestMinAgeMinutes: 20,
  aiDigestEmojiMode: 'minimal',
  aiDigestYoutubeMode: 'transcript',
  aiDigestVideoFps: 0.05,
};

export const GUILD_SETTINGS_CACHE_TTL_MS = 45_000;
const GUILD_SETTINGS_CACHE_MAX_ENTRIES = 500;

interface GuildSettingsCacheEntry {
  value: GuildSettings;
  expiresAt: number;
}

const guildSettingsCache = new Map<string, GuildSettingsCacheEntry>();
let guildSettingsCacheDbRef: unknown = null;

function cloneGuildSettings(s: GuildSettings): GuildSettings {
  return {
    ...s,
    managerRoles: [...s.managerRoles],
    ticketsSupportRoleIds: [...s.ticketsSupportRoleIds],
    steamNewsCategories: [...s.steamNewsCategories],
  };
}

function syncGuildSettingsCacheDb(db: unknown): void {
  if (guildSettingsCacheDbRef !== db) {
    guildSettingsCache.clear();
    guildSettingsCacheDbRef = db;
  }
}

export function invalidateGuildSettingsCache(guildId?: string): void {
  if (guildId) {
    guildSettingsCache.delete(guildId);
  } else {
    guildSettingsCache.clear();
  }
}

export function getGuildSettings(guildId: string): GuildSettings {
  const db = getDb();
  syncGuildSettingsCacheDb(db);

  const now = Date.now();
  const cached = guildSettingsCache.get(guildId);
  if (cached && now < cached.expiresAt) {
    return cloneGuildSettings(cached.value);
  }
  if (cached) {
    guildSettingsCache.delete(guildId);
  }

  const row = db.prepare(`
    SELECT language, timezone, managerRoles, rolePreset, setupComplete, 
           enableRoleColors, enableChaosRoles, enableAchievements, maxRolesPerUser,
           enableAutoLeaderboard, leaderboardChannelId, leaderboardIntervalMinutes, leaderboardMessageId,
           statGainMultiplier, statDrainMultiplier,
           enableWelcome, enableLeaveMessages, welcomeChannelId, welcomeRoleId, welcomeMessage, leaveMessage, welcomeImageUrl, leaveImageUrl,
           enableEconomy, economyCurrencyName, economyCurrencyEmoji, economyDailyAmount, economyWorkMin, economyWorkMax,
           economyDailyReward, economyWorkCooldown, economyBankInterest, economyTransferFee,
           economyLanguage, economyHubChannelId, economyHubMessageId, economyDropChannelId, economyLogChannelId, economyChallengeChannelId,
           economyEnableBank, economyEnableShop, economyEnableRpg, economyEnableCasino, economyEnableDuels, economyEnablePve, economyEnableDrops,
           economyDropIntervalMinutes, economyDropMinCoins, economyDropMaxCoins, economyDropItemChance,
           economyDailyStreakBonus, economyDailyMaxStreakBonus,
           economyHuntCooldownMinutes, economyHuntEnergyCost, economyHuntRewardMin, economyHuntRewardMax, economyHuntItemChance,
           economyDuelMaxBet, economyBankInterestIntervalHours, economyLastDropAt,
           economyHubTitle, economyHubDescription, economyHubColor,
           economyEnableQuests, economyQuestRewardMult, economyQuestQuietMode, economyEnableCrafting, economyUpgradeMaxLevel, economyUpgradeSuccessRate, economyUpgradeBaseCost, economySalvageCoinPct,
           economyEnableMarket, economyMarketMaxListings, economyMarketTtlHours,
           economyEnableBoss, economyEnableContracts, economyBossChannelId, economyTimezone, economyBossSpawnMode, economyBossIntervalHours, economyBossWindowStartHour, economyBossWindowEndHour, economyBossFixedTimes, economyBossNextSpawnAt, economyBossLastSlotKey, economyBossBaseHp, economyBossRewardPool, economyBossHitCooldownSec, economyBossEnergyCost, economyLastBossAt, economyBossClassWeaponEnabled, economyBossClassWeaponChance, economyBossClassWeaponMode, economyBossClassWeaponTopN, economyBossClassWeaponMinDmgPct, economyBossLootTopN, economyBossLootChance, economyBossLootTier, economyLootWeightsJson,
           economyEnableClans, economyClanCreateCost, economyClanMaxMembers, economyClanMaxLevel,
           economyEnableClasses, economyClassSwitchCost, economyEnablePets, economyPetUnlockCost,
           economyEnableRob, economyRobSuccessChance, economyRobMaxStealPct, economyRobFinePct, economyRobCooldownMinutes, economyRobMinTargetCash,
           economyCoinsPerMessage, economyMessageCooldownSec, economyCoinsPerVoiceMin,
           economySeasonNumber, economySeasonStartedAt, economySeasonRole1Id, economySeasonRole2Id, economySeasonRole3Id, economyEnableEncounters,
           economyPassiveEnergyRegenEnabled, economyPassiveEnergyRegenHoursToFull, economyLastEnergyRegenAt,
           economyRestEnabled, economyRestEnergy, economyRestCooldownMinutes,
           economyDailyEnergyBonus, economyQuestEnergyBonus, economyCraftPotionShardCost,
           economyDuelDmNotifications, economyMpDeleteExpired, economyDropDeleteExpired, economyDiscordCardUi,
           economyBankCooldownMinutes, economyBankDailyLimit, economyBankWithdrawFeePct,
           economyVoiceEnergyRegenEnabled, economyVoiceEnergyPerMinute,
           enableGiveaways, giveawayMinDuration, giveawayMaxDuration, giveawayMaxWinners, giveawayDmWinners,
           enableReactionRoles, reactionRolesChannelId,
           enableLeveling, levelingXpPerMessage, levelingXpPerVoiceMinute, levelingXpCooldown, 
           levelingAnnouncementChannelId, levelingAnnounceLevelUp, levelingStackRoles,
           enableImageGen, imageGenProvider, imageGenApiKey, imageGenAccountId, imageGenChannelId, 
           imageGenUserDailyLimit, imageGenGuildDailyLimit, imageGenGeminiMethod,
           enableTempVoice, tempVoiceTriggerChannelId, tempVoiceCategoryId, tempVoiceNameTemplate, tempVoiceUserLimit,
           tempVoiceControlChannelId, tempVoiceControlMessageId,
           enableSteamNews, steamNewsChannelId, steamNewsGeminiKey, steamNewsCheckInterval, steamNewsCustomized, steamNewsMode, steamNewsUseAi,
           steamNewsAiProvider, steamNewsTokenHarborKey, steamNewsTokenHarborModel, steamNewsCategories, steamNewsDeletePrevious,
           enableAI, aiProvider, aiApiKey, aiAccountId, aiModel, aiChannelId, aiAllowAllChannels, aiAllowDMs, aiAllowReplyTrigger, aiDefaultTranslateLanguage, aiMaxMediaSizeMb,
           enableDynamicRoles,
           enableTwitchDrops, twitchDropsChannelId, twitchDropsApiUrl, twitchDropsApiKey, twitchDropsCheckInterval, twitchDropsCustomized, twitchDropsDeleteExpired,
           enableEventNotifications, eventNotificationsKeepOldMessages,
           enableTickets, ticketsMode, ticketsPanelChannelId, ticketsPanelMessageId, ticketsCategoryId, ticketsLogChannelId,
           ticketsSupportRoleIds, ticketsPanelTitle, ticketsPanelDescription, ticketsWelcomeMessage, ticketsMaxOpenPerUser, ticketsCounter,
           ticketsPanelButtonLabel, ticketsPanelButtonEmoji, ticketsPanelColor, ticketsChannelNameTemplate, ticketsAllowUserClose,
           enableLfg, lfgChannelId, lfgPingRoleId, lfgDefaultMaxSlots, lfgAllowMemberCreate, lfgReminderMinutes, lfgTimezone,
           enableStreamAlerts, streamAlertsChannelId, streamAlertsCheckInterval, streamAlertsTwitchClientId, streamAlertsTwitchClientSecret, streamAlertsDefaultImageUrl, streamAlertsDeleteOnOffline,
           welcomeLanguage, leaderboardLanguage, tempVoiceLanguage, ticketsLanguage, lfgLanguage, streamAlertsLanguage, birthdaysLanguage,
           enableBirthdays, birthdaysPanelChannelId, birthdaysPanelMessageId, birthdaysListMessageId, birthdaysAnnounceChannelId,
           birthdaysPrivacyMode, birthdaysGreetingMessage, birthdaysGreetingImageUrl, birthdaysRoleId, birthdaysRewardCoins, birthdaysTimezone,
           birthdaysPanelTitle, birthdaysPanelDescription, birthdaysCalendarTitle, birthdaysGreetingTitle, birthdaysColor, birthdaysReminderDaysBefore,
           birthdaysReminderTitle, birthdaysReminderMessage,
           enableAiDigest, aiDigestChannelId, aiDigestLanguage, aiDigestCheckInterval, aiDigestProvider,
           aiDigestApiKey, aiDigestAccountId, aiDigestModel, aiDigestUseGlobalKey, aiDigestDeletePrevious,
           aiDigestPostMode, aiDigestMaxInputChars, aiDigestMaxOutputWords, aiDigestMaxVideoMinutes,
           aiDigestMinAgeMinutes, aiDigestEmojiMode, aiDigestYoutubeMode, aiDigestVideoFps
    FROM guild_settings WHERE guildId = ?
  `).get(guildId) as any;

  const settings: GuildSettings = row ? {
    guildId,
    language: row.language,
    timezone: (row.timezone && String(row.timezone).trim()) ? String(row.timezone).trim() : 'Europe/Berlin',
    managerRoles: row.managerRoles ? JSON.parse(row.managerRoles) : [],
    rolePreset: row.rolePreset ?? 'en',
    setupComplete: row.setupComplete === 1,
    enableRoleColors: row.enableRoleColors !== 0,
    enableChaosRoles: row.enableChaosRoles !== 0,
    enableAchievements: row.enableAchievements !== 0,
    maxRolesPerUser: row.maxRolesPerUser ?? 2,
    enableAutoLeaderboard: row.enableAutoLeaderboard === 1,
    leaderboardChannelId: row.leaderboardChannelId ?? null,
    leaderboardIntervalMinutes: row.leaderboardIntervalMinutes ?? 60,
    leaderboardMessageId: row.leaderboardMessageId ?? null,
    statGainMultiplier: row.statGainMultiplier ?? 1.0,
    statDrainMultiplier: row.statDrainMultiplier ?? 0.5,
    enableWelcome: row.enableWelcome === 1,
    enableLeaveMessages: row.enableLeaveMessages !== 0,
    welcomeChannelId: row.welcomeChannelId ?? null,
    welcomeRoleId: row.welcomeRoleId ?? null,
    welcomeMessage: row.welcomeMessage ?? null,
    leaveMessage: row.leaveMessage ?? null,
    welcomeImageUrl: row.welcomeImageUrl ?? null,
    leaveImageUrl: row.leaveImageUrl ?? null,
    enableEconomy: row.enableEconomy === 1,
    economyCurrencyName: row.economyCurrencyName ?? 'coins',
    economyCurrencyEmoji: row.economyCurrencyEmoji ?? '🪙',
    economyDailyAmount: row.economyDailyAmount ?? 100,
    economyWorkMin: row.economyWorkMin ?? 10,
    economyWorkMax: row.economyWorkMax ?? 50,
    economyDailyReward: row.economyDailyReward ?? 100,
    economyWorkCooldown: row.economyWorkCooldown ?? 30,
    economyBankInterest: row.economyBankInterest ?? 0.01,
    economyTransferFee: row.economyTransferFee ?? 0,
    economyLanguage: normalizeModuleLocaleSetting(row.economyLanguage),
    economyHubChannelId: row.economyHubChannelId ?? null,
    economyHubMessageId: row.economyHubMessageId ?? null,
    economyDropChannelId: row.economyDropChannelId ?? null,
    economyLogChannelId: row.economyLogChannelId ?? null,
    economyChallengeChannelId: row.economyChallengeChannelId ?? null,
    economyEnableBank: row.economyEnableBank !== 0,
    economyEnableShop: row.economyEnableShop !== 0,
    economyEnableRpg: row.economyEnableRpg !== 0,
    economyEnableCasino: row.economyEnableCasino !== 0,
    economyEnableDuels: row.economyEnableDuels !== 0,
    economyEnablePve: row.economyEnablePve !== 0,
    economyEnableDrops: row.economyEnableDrops === 1,
    economyDropIntervalMinutes: row.economyDropIntervalMinutes ?? 180,
    economyDropMinCoins: row.economyDropMinCoins ?? 25,
    economyDropMaxCoins: row.economyDropMaxCoins ?? 120,
    economyDropItemChance: row.economyDropItemChance ?? 15,
    economyDailyStreakBonus: row.economyDailyStreakBonus ?? 10,
    economyDailyMaxStreakBonus: row.economyDailyMaxStreakBonus ?? 100,
    economyHuntCooldownMinutes: row.economyHuntCooldownMinutes ?? 20,
    economyHuntEnergyCost: row.economyHuntEnergyCost ?? 15,
    economyHuntRewardMin: row.economyHuntRewardMin ?? 20,
    economyHuntRewardMax: row.economyHuntRewardMax ?? 80,
    economyHuntItemChance: row.economyHuntItemChance ?? 20,
    economyDuelMaxBet: row.economyDuelMaxBet ?? 1000,
    economyBankInterestIntervalHours: row.economyBankInterestIntervalHours ?? 24,
    economyLastDropAt: row.economyLastDropAt ?? 0,
    economyHubTitle: row.economyHubTitle ?? null,
    economyHubDescription: row.economyHubDescription ?? null,
    economyHubColor: row.economyHubColor ?? null,
    economyEnableQuests: row.economyEnableQuests !== 0,
    economyQuestRewardMult: row.economyQuestRewardMult ?? 1.0,
    economyQuestQuietMode: Boolean(row.economyQuestQuietMode),
    economyEnableCrafting: row.economyEnableCrafting !== 0,
    economyUpgradeMaxLevel: row.economyUpgradeMaxLevel ?? 5,
    economyUpgradeSuccessRate: row.economyUpgradeSuccessRate ?? 75,
    economyUpgradeBaseCost: row.economyUpgradeBaseCost ?? 75,
    economySalvageCoinPct: row.economySalvageCoinPct ?? 35,
    economyEnableMarket: row.economyEnableMarket !== 0,
    economyMarketMaxListings: row.economyMarketMaxListings ?? 5,
    economyMarketTtlHours: row.economyMarketTtlHours ?? 72,
    economyEnableBoss: row.economyEnableBoss !== 0,
    economyEnableContracts: row.economyEnableContracts !== 0,
    economyBossChannelId: row.economyBossChannelId ?? null,
    economyTimezone: row.economyTimezone ?? 'Europe/Berlin',
    economyBossSpawnMode: (['interval', 'daily_random', 'window', 'fixed'].includes(row.economyBossSpawnMode) ? row.economyBossSpawnMode : 'interval') as GuildSettings['economyBossSpawnMode'],
    economyBossIntervalHours: row.economyBossIntervalHours ?? 24,
    economyBossWindowStartHour: row.economyBossWindowStartHour ?? 10,
    economyBossWindowEndHour: row.economyBossWindowEndHour ?? 22,
    economyBossFixedTimes: row.economyBossFixedTimes ?? '[]',
    economyBossNextSpawnAt: row.economyBossNextSpawnAt ?? 0,
    economyBossLastSlotKey: row.economyBossLastSlotKey ?? null,
    economyBossBaseHp: row.economyBossBaseHp ?? 1200,
    economyBossRewardPool: row.economyBossRewardPool ?? 1500,
    economyBossHitCooldownSec: row.economyBossHitCooldownSec ?? 30,
    economyBossEnergyCost: row.economyBossEnergyCost ?? 10,
    economyLastBossAt: row.economyLastBossAt ?? 0,
    economyBossClassWeaponEnabled: row.economyBossClassWeaponEnabled !== 0,
    economyBossClassWeaponChance: row.economyBossClassWeaponChance ?? 8,
    economyBossClassWeaponMode: (['top_n_random', 'top_n_class', 'single_raid_roll'].includes(row.economyBossClassWeaponMode) ? row.economyBossClassWeaponMode : 'top_n_random') as GuildSettings['economyBossClassWeaponMode'],
    economyBossClassWeaponTopN: row.economyBossClassWeaponTopN ?? 3,
    economyBossClassWeaponMinDmgPct: row.economyBossClassWeaponMinDmgPct ?? 5,
    economyBossLootTopN: row.economyBossLootTopN ?? 3,
    economyBossLootChance: row.economyBossLootChance ?? 100,
    economyBossLootTier: (['normal', 'hard', 'boss'].includes(row.economyBossLootTier) ? row.economyBossLootTier : 'hard') as GuildSettings['economyBossLootTier'],
    economyLootWeightsJson: row.economyLootWeightsJson ?? null,
    economyEnableClans: row.economyEnableClans !== 0,
    economyClanCreateCost: row.economyClanCreateCost ?? 1000,
    economyClanMaxMembers: row.economyClanMaxMembers ?? 20,
    economyClanMaxLevel: row.economyClanMaxLevel ?? 5,
    economyEnableClasses: row.economyEnableClasses !== 0,
    economyClassSwitchCost: row.economyClassSwitchCost ?? 200,
    economyEnablePets: row.economyEnablePets !== 0,
    economyPetUnlockCost: row.economyPetUnlockCost ?? 500,
    economyEnableRob: row.economyEnableRob !== 0,
    economyRobSuccessChance: row.economyRobSuccessChance ?? 40,
    economyRobMaxStealPct: row.economyRobMaxStealPct ?? 20,
    economyRobFinePct: row.economyRobFinePct ?? 15,
    economyRobCooldownMinutes: row.economyRobCooldownMinutes ?? 60,
    economyRobMinTargetCash: row.economyRobMinTargetCash ?? 100,
    economyCoinsPerMessage: row.economyCoinsPerMessage ?? 0,
    economyMessageCooldownSec: row.economyMessageCooldownSec ?? 60,
    economyCoinsPerVoiceMin: row.economyCoinsPerVoiceMin ?? 0,
    economySeasonNumber: row.economySeasonNumber ?? 1,
    economySeasonStartedAt: row.economySeasonStartedAt ?? null,
    economySeasonRole1Id: row.economySeasonRole1Id ?? null,
    economySeasonRole2Id: row.economySeasonRole2Id ?? null,
    economySeasonRole3Id: row.economySeasonRole3Id ?? null,
    economyEnableEncounters: row.economyEnableEncounters !== 0,
    economyPassiveEnergyRegenEnabled: row.economyPassiveEnergyRegenEnabled !== 0,
    economyPassiveEnergyRegenHoursToFull: row.economyPassiveEnergyRegenHoursToFull ?? 72,
    economyLastEnergyRegenAt: row.economyLastEnergyRegenAt ?? 0,
    economyRestEnabled: row.economyRestEnabled !== 0,
    economyRestEnergy: row.economyRestEnergy ?? 25,
    economyRestCooldownMinutes: row.economyRestCooldownMinutes ?? 180,
    economyDailyEnergyBonus: row.economyDailyEnergyBonus ?? 20,
    economyQuestEnergyBonus: row.economyQuestEnergyBonus ?? 10,
    economyCraftPotionShardCost: row.economyCraftPotionShardCost ?? 12,
    economyDuelDmNotifications: row.economyDuelDmNotifications === 1,
    economyMpDeleteExpired: row.economyMpDeleteExpired === 1,
    economyDropDeleteExpired: row.economyDropDeleteExpired !== 0,
    economyDiscordCardUi: row.economyDiscordCardUi !== 0,
    economyBankCooldownMinutes: Math.max(0, Number(row.economyBankCooldownMinutes ?? 0)),
    economyBankDailyLimit: Math.max(0, Number(row.economyBankDailyLimit ?? 0)),
    economyBankWithdrawFeePct: Math.max(0, Math.min(50, Number(row.economyBankWithdrawFeePct ?? 0))),
    economyVoiceEnergyRegenEnabled: row.economyVoiceEnergyRegenEnabled !== 0,
    economyVoiceEnergyPerMinute: Math.max(0.1, Math.min(10, Number(row.economyVoiceEnergyPerMinute ?? 1.5))),
    enableGiveaways: row.enableGiveaways !== 0,
    giveawayMinDuration: row.giveawayMinDuration ?? 5,
    giveawayMaxDuration: row.giveawayMaxDuration ?? 10080,
    giveawayMaxWinners: row.giveawayMaxWinners ?? 10,
    giveawayDmWinners: row.giveawayDmWinners !== 0,
    enableReactionRoles: row.enableReactionRoles === 1,
    reactionRolesChannelId: row.reactionRolesChannelId ?? null,
    enableLeveling: row.enableLeveling === 1,
    levelingXpPerMessage: row.levelingXpPerMessage ?? 15,
    levelingXpPerVoiceMinute: row.levelingXpPerVoiceMinute ?? 5,
    levelingXpCooldown: row.levelingXpCooldown ?? 60,
    levelingAnnouncementChannelId: row.levelingAnnouncementChannelId ?? null,
    levelingAnnounceLevelUp: row.levelingAnnounceLevelUp !== 0,
    levelingStackRoles: row.levelingStackRoles === 1,
    enableImageGen: row.enableImageGen === 1,
    imageGenProvider: row.imageGenProvider ?? 'together',
    imageGenApiKey: row.imageGenApiKey ?? null,
    imageGenAccountId: row.imageGenAccountId ?? null,
    imageGenChannelId: row.imageGenChannelId ?? null,
    imageGenUserDailyLimit: row.imageGenUserDailyLimit ?? 5,
    imageGenGuildDailyLimit: row.imageGenGuildDailyLimit ?? 50,
    imageGenGeminiMethod: row.imageGenGeminiMethod ?? 'api',
    enableTempVoice: row.enableTempVoice === 1,
    tempVoiceTriggerChannelId: row.tempVoiceTriggerChannelId ?? null,
    tempVoiceCategoryId: row.tempVoiceCategoryId ?? null,
    tempVoiceNameTemplate: row.tempVoiceNameTemplate ?? '🔊 {user}',
    tempVoiceUserLimit: row.tempVoiceUserLimit ?? 0,
    tempVoiceControlChannelId: row.tempVoiceControlChannelId ?? null,
    tempVoiceControlMessageId: row.tempVoiceControlMessageId ?? null,
    enableSteamNews: row.enableSteamNews === 1,
    steamNewsChannelId: row.steamNewsChannelId ?? null,
    steamNewsGeminiKey: row.steamNewsGeminiKey ?? null,
    steamNewsCheckInterval: row.steamNewsCheckInterval ?? 60,
    steamNewsCustomized: row.steamNewsCustomized === 1,
    steamNewsMode: (row.steamNewsMode === 'original' ? 'original' : 'localized') as 'localized' | 'original',
    steamNewsUseAi: row.steamNewsUseAi !== 0,
    steamNewsAiProvider: (row.steamNewsAiProvider === 'tokenharbor' ? 'tokenharbor' : 'gemini') as 'gemini' | 'tokenharbor',
    steamNewsTokenHarborKey: row.steamNewsTokenHarborKey ?? null,
    steamNewsTokenHarborModel: row.steamNewsTokenHarborModel ?? 'deepseek-v4.1-flash:free',
    steamNewsCategories: normalizeSteamNewsCategories(row.steamNewsCategories),
    steamNewsDeletePrevious: row.steamNewsDeletePrevious === 1,
    enableAI: row.enableAI === 1,
    aiProvider: (row.aiProvider ?? 'cloudflare') as 'cloudflare' | 'gemini' | 'tokenharbor',
    aiApiKey: row.aiApiKey ?? null,
    aiAccountId: row.aiAccountId ?? null,
    aiModel: row.aiModel ?? null,
    aiChannelId: row.aiChannelId ?? null,
    aiAllowAllChannels: row.aiAllowAllChannels === 1,
    aiAllowDMs: row.aiAllowDMs === 1,
    aiAllowReplyTrigger: row.aiAllowReplyTrigger !== 0,
    aiDefaultTranslateLanguage: row.aiDefaultTranslateLanguage ?? 'ru',
    aiMaxMediaSizeMb: typeof row.aiMaxMediaSizeMb === 'number' && Number.isFinite(row.aiMaxMediaSizeMb) ? row.aiMaxMediaSizeMb : 5,
    enableDynamicRoles: row.enableDynamicRoles === 1,
    enableTwitchDrops: row.enableTwitchDrops === 1,
    twitchDropsChannelId: row.twitchDropsChannelId ?? null,
    twitchDropsApiUrl: row.twitchDropsApiUrl ?? 'http://localhost:8080',
    twitchDropsApiKey: row.twitchDropsApiKey ?? null,
    twitchDropsCheckInterval: row.twitchDropsCheckInterval ?? 60,
    twitchDropsCustomized: row.twitchDropsCustomized === 1,
    twitchDropsDeleteExpired: row.twitchDropsDeleteExpired === 1,
    enableEventNotifications: row.enableEventNotifications === 1,
    eventNotificationsKeepOldMessages: row.eventNotificationsKeepOldMessages ?? 1,
    enableTickets: row.enableTickets === 1,
    ticketsMode: (row.ticketsMode === 'channel' ? 'channel' : 'thread') as 'thread' | 'channel',
    ticketsPanelChannelId: row.ticketsPanelChannelId ?? null,
    ticketsPanelMessageId: row.ticketsPanelMessageId ?? null,
    ticketsCategoryId: row.ticketsCategoryId ?? null,
    ticketsLogChannelId: row.ticketsLogChannelId ?? null,
    ticketsSupportRoleIds: row.ticketsSupportRoleIds ? (() => { try { return JSON.parse(row.ticketsSupportRoleIds); } catch { return []; } })() : [],
    ticketsPanelTitle: row.ticketsPanelTitle ?? null,
    ticketsPanelDescription: row.ticketsPanelDescription ?? null,
    ticketsWelcomeMessage: row.ticketsWelcomeMessage ?? null,
    ticketsMaxOpenPerUser: row.ticketsMaxOpenPerUser ?? 1,
    ticketsCounter: row.ticketsCounter ?? 0,
    ticketsPanelButtonLabel: row.ticketsPanelButtonLabel ?? null,
    ticketsPanelButtonEmoji: row.ticketsPanelButtonEmoji ?? null,
    ticketsPanelColor: row.ticketsPanelColor ?? null,
    ticketsChannelNameTemplate: row.ticketsChannelNameTemplate ?? null,
    ticketsAllowUserClose: row.ticketsAllowUserClose !== 0,
    enableLfg: row.enableLfg === 1,
    lfgChannelId: row.lfgChannelId ?? null,
    lfgPingRoleId: row.lfgPingRoleId ?? null,
    lfgDefaultMaxSlots: row.lfgDefaultMaxSlots ?? 4,
    lfgAllowMemberCreate: row.lfgAllowMemberCreate !== 0,
    lfgReminderMinutes: row.lfgReminderMinutes ?? 15,
    lfgTimezone: row.lfgTimezone || 'Europe/Berlin',
    enableStreamAlerts: row.enableStreamAlerts === 1,
    streamAlertsChannelId: row.streamAlertsChannelId ?? null,
    streamAlertsCheckInterval: row.streamAlertsCheckInterval ?? 10,
    streamAlertsTwitchClientId: row.streamAlertsTwitchClientId ?? null,
    streamAlertsTwitchClientSecret: row.streamAlertsTwitchClientSecret ?? null,
    streamAlertsDefaultImageUrl: row.streamAlertsDefaultImageUrl ?? null,
    streamAlertsDeleteOnOffline: row.streamAlertsDeleteOnOffline === 1,
    welcomeLanguage: normalizeModuleLocaleSetting(row.welcomeLanguage),
    leaderboardLanguage: normalizeModuleLocaleSetting(row.leaderboardLanguage),
    tempVoiceLanguage: normalizeModuleLocaleSetting(row.tempVoiceLanguage),
    ticketsLanguage: normalizeModuleLocaleSetting(row.ticketsLanguage),
    lfgLanguage: normalizeModuleLocaleSetting(row.lfgLanguage),
    streamAlertsLanguage: normalizeModuleLocaleSetting(row.streamAlertsLanguage),
    birthdaysLanguage: normalizeModuleLocaleSetting(row.birthdaysLanguage),
    enableBirthdays: row.enableBirthdays === 1,
    birthdaysPanelChannelId: row.birthdaysPanelChannelId ?? null,
    birthdaysPanelMessageId: row.birthdaysPanelMessageId ?? null,
    birthdaysListMessageId: row.birthdaysListMessageId ?? null,
    birthdaysAnnounceChannelId: row.birthdaysAnnounceChannelId ?? null,
    birthdaysPrivacyMode: (row.birthdaysPrivacyMode === 'visible' || row.birthdaysPrivacyMode === 'anonymous'
      ? row.birthdaysPrivacyMode
      : 'user_choice') as 'visible' | 'anonymous' | 'user_choice',
    birthdaysGreetingMessage: row.birthdaysGreetingMessage ?? null,
    birthdaysGreetingImageUrl: row.birthdaysGreetingImageUrl ?? null,
    birthdaysRoleId: row.birthdaysRoleId ?? null,
    birthdaysRewardCoins: row.birthdaysRewardCoins ?? 0,
    birthdaysTimezone: row.birthdaysTimezone ?? 'UTC',
    birthdaysPanelTitle: row.birthdaysPanelTitle ?? null,
    birthdaysPanelDescription: row.birthdaysPanelDescription ?? null,
    birthdaysCalendarTitle: row.birthdaysCalendarTitle ?? null,
    birthdaysGreetingTitle: row.birthdaysGreetingTitle ?? null,
    birthdaysColor: row.birthdaysColor ?? null,
    birthdaysReminderDaysBefore: row.birthdaysReminderDaysBefore ?? 0,
    birthdaysReminderTitle: row.birthdaysReminderTitle ?? null,
    birthdaysReminderMessage: row.birthdaysReminderMessage ?? null,
    enableAiDigest: row.enableAiDigest === 1,
    aiDigestChannelId: row.aiDigestChannelId ?? null,
    aiDigestLanguage: normalizeModuleLocaleSetting(row.aiDigestLanguage),
    aiDigestCheckInterval: Math.max(60, Math.min(10080, Number(row.aiDigestCheckInterval ?? 1440))),
    aiDigestProvider: (row.aiDigestProvider === 'tokenharbor' || row.aiDigestProvider === 'cloudflare' ? row.aiDigestProvider : 'gemini') as 'gemini' | 'tokenharbor' | 'cloudflare',
    aiDigestApiKey: row.aiDigestApiKey ?? null,
    aiDigestAccountId: row.aiDigestAccountId ?? null,
    aiDigestModel: row.aiDigestModel ?? null,
    aiDigestUseGlobalKey: row.aiDigestUseGlobalKey !== 0,
    aiDigestDeletePrevious: row.aiDigestDeletePrevious === 1,
    aiDigestPostMode: (row.aiDigestPostMode === 'digest' ? 'digest' : 'per_item') as 'per_item' | 'digest',
    aiDigestMaxInputChars: Math.max(1000, Math.min(120000, Number(row.aiDigestMaxInputChars ?? 65000))),
    aiDigestMaxOutputWords: Math.max(15, Math.min(400, Number(row.aiDigestMaxOutputWords ?? 250))),
    aiDigestMaxVideoMinutes: Math.max(0, Math.min(360, Number(row.aiDigestMaxVideoMinutes ?? 120))),
    aiDigestMinAgeMinutes: Math.max(0, Math.min(1440, Number(row.aiDigestMinAgeMinutes ?? 20))),
    aiDigestEmojiMode: (row.aiDigestEmojiMode === 'none' || row.aiDigestEmojiMode === 'normal' ? row.aiDigestEmojiMode : 'minimal') as 'none' | 'minimal' | 'normal',
    aiDigestYoutubeMode: (row.aiDigestYoutubeMode === 'gemini_video' || row.aiDigestYoutubeMode === 'auto' ? row.aiDigestYoutubeMode : 'transcript') as 'transcript' | 'gemini_video' | 'auto',
    aiDigestVideoFps: Math.max(0.02, Math.min(1, Number(row.aiDigestVideoFps ?? 0.05))),
  } : { guildId, ...DEFAULT_SETTINGS };

  if (guildSettingsCache.size >= GUILD_SETTINGS_CACHE_MAX_ENTRIES) {
    const oldestKey = guildSettingsCache.keys().next().value;
    if (oldestKey !== undefined) guildSettingsCache.delete(oldestKey);
  }
  guildSettingsCache.set(guildId, {
    value: cloneGuildSettings(settings),
    expiresAt: now + GUILD_SETTINGS_CACHE_TTL_MS,
  });

  return cloneGuildSettings(settings);
}

export function isSetupComplete(guildId: string): boolean {
  return getGuildSettings(guildId).setupComplete;
}

export function completeSetup(guildId: string): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO guild_settings (guildId, language, managerRoles, rolePreset, setupComplete)
    VALUES (?, 'en', '[]', 'en', 1)
    ON CONFLICT(guildId) DO UPDATE SET setupComplete = 1
  `).run(guildId);
  invalidateGuildSettingsCache(guildId);
}

export function updateGuildSettings(guildId: string, updates: Partial<Omit<GuildSettings, 'guildId' | 'managerRoles'>>): void {
  const db = getDb();
  invalidateGuildSettingsCache(guildId);
  const current = getGuildSettings(guildId);
  
  const merged = { ...current, ...updates };
  
  db.prepare(`
    INSERT INTO guild_settings (guildId, language, timezone, managerRoles, rolePreset, setupComplete, 
                                enableRoleColors, enableChaosRoles, enableAchievements, maxRolesPerUser,
                                enableAutoLeaderboard, leaderboardChannelId, leaderboardIntervalMinutes, leaderboardMessageId,
                                statGainMultiplier, statDrainMultiplier,
                                enableWelcome, enableLeaveMessages, welcomeChannelId, welcomeRoleId, welcomeMessage, leaveMessage, welcomeImageUrl, leaveImageUrl,
                                enableEconomy, economyCurrencyName, economyCurrencyEmoji, economyDailyAmount, economyWorkMin, economyWorkMax,
                                economyDailyReward, economyWorkCooldown, economyBankInterest, economyTransferFee,
                                economyLanguage, economyHubChannelId, economyHubMessageId, economyDropChannelId, economyLogChannelId, economyChallengeChannelId,
                                economyEnableBank, economyEnableShop, economyEnableRpg, economyEnableCasino, economyEnableDuels, economyEnablePve, economyEnableDrops,
                                economyDropIntervalMinutes, economyDropMinCoins, economyDropMaxCoins, economyDropItemChance,
                                economyDailyStreakBonus, economyDailyMaxStreakBonus,
                                economyHuntCooldownMinutes, economyHuntEnergyCost, economyHuntRewardMin, economyHuntRewardMax, economyHuntItemChance,
                                economyDuelMaxBet, economyBankInterestIntervalHours, economyLastDropAt,
                                economyHubTitle, economyHubDescription, economyHubColor,
                                economyEnableQuests, economyQuestRewardMult, economyQuestQuietMode, economyEnableCrafting, economyUpgradeMaxLevel, economyUpgradeSuccessRate, economyUpgradeBaseCost, economySalvageCoinPct,
                                economyEnableMarket, economyMarketMaxListings, economyMarketTtlHours,
                                economyEnableBoss, economyEnableContracts, economyBossChannelId, economyTimezone, economyBossSpawnMode, economyBossIntervalHours, economyBossWindowStartHour, economyBossWindowEndHour, economyBossFixedTimes, economyBossNextSpawnAt, economyBossLastSlotKey, economyBossBaseHp, economyBossRewardPool, economyBossHitCooldownSec, economyBossEnergyCost, economyLastBossAt, economyBossClassWeaponEnabled, economyBossClassWeaponChance, economyBossClassWeaponMode, economyBossClassWeaponTopN, economyBossClassWeaponMinDmgPct, economyBossLootTopN, economyBossLootChance, economyBossLootTier, economyLootWeightsJson,
                                economyEnableClans, economyClanCreateCost, economyClanMaxMembers, economyClanMaxLevel,
                                economyEnableClasses, economyClassSwitchCost, economyEnablePets, economyPetUnlockCost,
                                economyEnableRob, economyRobSuccessChance, economyRobMaxStealPct, economyRobFinePct, economyRobCooldownMinutes, economyRobMinTargetCash,
                                economyCoinsPerMessage, economyMessageCooldownSec, economyCoinsPerVoiceMin,
                                economySeasonNumber, economySeasonStartedAt, economySeasonRole1Id, economySeasonRole2Id, economySeasonRole3Id, economyEnableEncounters,
                                economyPassiveEnergyRegenEnabled, economyPassiveEnergyRegenHoursToFull, economyLastEnergyRegenAt,
                                economyRestEnabled, economyRestEnergy, economyRestCooldownMinutes,
                                economyDailyEnergyBonus, economyQuestEnergyBonus, economyCraftPotionShardCost,
                                economyDuelDmNotifications, economyMpDeleteExpired, economyDropDeleteExpired, economyDiscordCardUi,
                                economyBankCooldownMinutes, economyBankDailyLimit, economyBankWithdrawFeePct,
                                economyVoiceEnergyRegenEnabled, economyVoiceEnergyPerMinute,
                                enableGiveaways, giveawayMinDuration, giveawayMaxDuration, giveawayMaxWinners, giveawayDmWinners,
                                enableReactionRoles, reactionRolesChannelId,
                                enableLeveling, levelingXpPerMessage, levelingXpPerVoiceMinute, levelingXpCooldown, 
                                levelingAnnouncementChannelId, levelingAnnounceLevelUp, levelingStackRoles,
                                enableImageGen, imageGenProvider, imageGenApiKey, imageGenAccountId, imageGenChannelId,
                                imageGenUserDailyLimit, imageGenGuildDailyLimit, imageGenGeminiMethod,
                                enableTempVoice, tempVoiceTriggerChannelId, tempVoiceCategoryId, tempVoiceNameTemplate, tempVoiceUserLimit,
                                tempVoiceControlChannelId, tempVoiceControlMessageId,
                                enableSteamNews, steamNewsChannelId, steamNewsGeminiKey, steamNewsCheckInterval, steamNewsCustomized, steamNewsMode, steamNewsUseAi,
                                steamNewsAiProvider, steamNewsTokenHarborKey, steamNewsTokenHarborModel, steamNewsCategories, steamNewsDeletePrevious,
                                enableAI, aiProvider, aiApiKey, aiAccountId, aiModel, aiChannelId, aiAllowAllChannels, aiAllowDMs, aiAllowReplyTrigger, aiDefaultTranslateLanguage, aiMaxMediaSizeMb,
                                enableDynamicRoles,
                                enableTwitchDrops, twitchDropsChannelId, twitchDropsApiUrl, twitchDropsApiKey, twitchDropsCheckInterval, twitchDropsCustomized, twitchDropsDeleteExpired,
                                enableEventNotifications, eventNotificationsKeepOldMessages,
                                enableTickets, ticketsMode, ticketsPanelChannelId, ticketsPanelMessageId, ticketsCategoryId, ticketsLogChannelId,
                                ticketsSupportRoleIds, ticketsPanelTitle, ticketsPanelDescription, ticketsWelcomeMessage, ticketsMaxOpenPerUser, ticketsCounter,
           ticketsPanelButtonLabel, ticketsPanelButtonEmoji, ticketsPanelColor, ticketsChannelNameTemplate, ticketsAllowUserClose,
                                enableLfg, lfgChannelId, lfgPingRoleId, lfgDefaultMaxSlots, lfgAllowMemberCreate, lfgReminderMinutes, lfgTimezone,
                                enableStreamAlerts, streamAlertsChannelId, streamAlertsCheckInterval, streamAlertsTwitchClientId, streamAlertsTwitchClientSecret, streamAlertsDefaultImageUrl, streamAlertsDeleteOnOffline,
                                welcomeLanguage, leaderboardLanguage, tempVoiceLanguage, ticketsLanguage, lfgLanguage, streamAlertsLanguage, birthdaysLanguage,
                                enableBirthdays, birthdaysPanelChannelId, birthdaysPanelMessageId, birthdaysListMessageId, birthdaysAnnounceChannelId,
                                birthdaysPrivacyMode, birthdaysGreetingMessage, birthdaysGreetingImageUrl, birthdaysRoleId, birthdaysRewardCoins, birthdaysTimezone,
           birthdaysPanelTitle, birthdaysPanelDescription, birthdaysCalendarTitle, birthdaysGreetingTitle, birthdaysColor, birthdaysReminderDaysBefore,
           birthdaysReminderTitle, birthdaysReminderMessage,
                                enableAiDigest, aiDigestChannelId, aiDigestLanguage, aiDigestCheckInterval, aiDigestProvider,
                                aiDigestApiKey, aiDigestAccountId, aiDigestModel, aiDigestUseGlobalKey, aiDigestDeletePrevious,
                                aiDigestPostMode, aiDigestMaxInputChars, aiDigestMaxOutputWords, aiDigestMaxVideoMinutes,
                                aiDigestMinAgeMinutes, aiDigestEmojiMode, aiDigestYoutubeMode, aiDigestVideoFps)
    VALUES (${Array(278).fill('?').join(', ')})
    ON CONFLICT(guildId) DO UPDATE SET 
      language = excluded.language,
      timezone = excluded.timezone,
      rolePreset = excluded.rolePreset,
      setupComplete = excluded.setupComplete,
      enableRoleColors = excluded.enableRoleColors,
      enableChaosRoles = excluded.enableChaosRoles,
      enableAchievements = excluded.enableAchievements,
      maxRolesPerUser = excluded.maxRolesPerUser,
      enableAutoLeaderboard = excluded.enableAutoLeaderboard,
      leaderboardChannelId = excluded.leaderboardChannelId,
      leaderboardIntervalMinutes = excluded.leaderboardIntervalMinutes,
      leaderboardMessageId = excluded.leaderboardMessageId,
      statGainMultiplier = excluded.statGainMultiplier,
      statDrainMultiplier = excluded.statDrainMultiplier,
      enableWelcome = excluded.enableWelcome,
      enableLeaveMessages = excluded.enableLeaveMessages,
      welcomeChannelId = excluded.welcomeChannelId,
      welcomeRoleId = excluded.welcomeRoleId,
      welcomeMessage = excluded.welcomeMessage,
      leaveMessage = excluded.leaveMessage,
      welcomeImageUrl = excluded.welcomeImageUrl,
      leaveImageUrl = excluded.leaveImageUrl,
      enableEconomy = excluded.enableEconomy,
      economyCurrencyName = excluded.economyCurrencyName,
      economyCurrencyEmoji = excluded.economyCurrencyEmoji,
      economyDailyAmount = excluded.economyDailyAmount,
      economyWorkMin = excluded.economyWorkMin,
      economyWorkMax = excluded.economyWorkMax,
      economyDailyReward = excluded.economyDailyReward,
      economyWorkCooldown = excluded.economyWorkCooldown,
      economyBankInterest = excluded.economyBankInterest,
      economyTransferFee = excluded.economyTransferFee,
      economyLanguage = excluded.economyLanguage,
      economyHubChannelId = excluded.economyHubChannelId,
      economyHubMessageId = excluded.economyHubMessageId,
      economyDropChannelId = excluded.economyDropChannelId,
      economyLogChannelId = excluded.economyLogChannelId,
      economyChallengeChannelId = excluded.economyChallengeChannelId,
      economyEnableBank = excluded.economyEnableBank,
      economyEnableShop = excluded.economyEnableShop,
      economyEnableRpg = excluded.economyEnableRpg,
      economyEnableCasino = excluded.economyEnableCasino,
      economyEnableDuels = excluded.economyEnableDuels,
      economyEnablePve = excluded.economyEnablePve,
      economyEnableDrops = excluded.economyEnableDrops,
      economyDropIntervalMinutes = excluded.economyDropIntervalMinutes,
      economyDropMinCoins = excluded.economyDropMinCoins,
      economyDropMaxCoins = excluded.economyDropMaxCoins,
      economyDropItemChance = excluded.economyDropItemChance,
      economyDailyStreakBonus = excluded.economyDailyStreakBonus,
      economyDailyMaxStreakBonus = excluded.economyDailyMaxStreakBonus,
      economyHuntCooldownMinutes = excluded.economyHuntCooldownMinutes,
      economyHuntEnergyCost = excluded.economyHuntEnergyCost,
      economyHuntRewardMin = excluded.economyHuntRewardMin,
      economyHuntRewardMax = excluded.economyHuntRewardMax,
      economyHuntItemChance = excluded.economyHuntItemChance,
      economyDuelMaxBet = excluded.economyDuelMaxBet,
      economyBankInterestIntervalHours = excluded.economyBankInterestIntervalHours,
      economyLastDropAt = excluded.economyLastDropAt,
      economyHubTitle = excluded.economyHubTitle,
      economyHubDescription = excluded.economyHubDescription,
      economyHubColor = excluded.economyHubColor,
      economyEnableQuests = excluded.economyEnableQuests,
      economyQuestRewardMult = excluded.economyQuestRewardMult,
      economyQuestQuietMode = excluded.economyQuestQuietMode,
      economyEnableCrafting = excluded.economyEnableCrafting,
      economyUpgradeMaxLevel = excluded.economyUpgradeMaxLevel,
      economyUpgradeSuccessRate = excluded.economyUpgradeSuccessRate,
      economyUpgradeBaseCost = excluded.economyUpgradeBaseCost,
      economySalvageCoinPct = excluded.economySalvageCoinPct,
      economyEnableMarket = excluded.economyEnableMarket,
      economyMarketMaxListings = excluded.economyMarketMaxListings,
      economyMarketTtlHours = excluded.economyMarketTtlHours,
      economyEnableBoss = excluded.economyEnableBoss,
      economyEnableContracts = excluded.economyEnableContracts,
      economyBossChannelId = excluded.economyBossChannelId,
      economyTimezone = excluded.economyTimezone,
      economyBossSpawnMode = excluded.economyBossSpawnMode,
      economyBossIntervalHours = excluded.economyBossIntervalHours,
      economyBossWindowStartHour = excluded.economyBossWindowStartHour,
      economyBossWindowEndHour = excluded.economyBossWindowEndHour,
      economyBossFixedTimes = excluded.economyBossFixedTimes,
      economyBossNextSpawnAt = excluded.economyBossNextSpawnAt,
      economyBossLastSlotKey = excluded.economyBossLastSlotKey,
      economyBossBaseHp = excluded.economyBossBaseHp,
      economyBossRewardPool = excluded.economyBossRewardPool,
      economyBossHitCooldownSec = excluded.economyBossHitCooldownSec,
      economyBossEnergyCost = excluded.economyBossEnergyCost,
      economyLastBossAt = excluded.economyLastBossAt,
      economyBossClassWeaponEnabled = excluded.economyBossClassWeaponEnabled,
      economyBossClassWeaponChance = excluded.economyBossClassWeaponChance,
      economyBossClassWeaponMode = excluded.economyBossClassWeaponMode,
      economyBossClassWeaponTopN = excluded.economyBossClassWeaponTopN,
      economyBossClassWeaponMinDmgPct = excluded.economyBossClassWeaponMinDmgPct,
      economyBossLootTopN = excluded.economyBossLootTopN,
      economyBossLootChance = excluded.economyBossLootChance,
      economyBossLootTier = excluded.economyBossLootTier,
      economyLootWeightsJson = excluded.economyLootWeightsJson,
      economyEnableClans = excluded.economyEnableClans,
      economyClanCreateCost = excluded.economyClanCreateCost,
      economyClanMaxMembers = excluded.economyClanMaxMembers,
      economyClanMaxLevel = excluded.economyClanMaxLevel,
      economyEnableClasses = excluded.economyEnableClasses,
      economyClassSwitchCost = excluded.economyClassSwitchCost,
      economyEnablePets = excluded.economyEnablePets,
      economyPetUnlockCost = excluded.economyPetUnlockCost,
      economyEnableRob = excluded.economyEnableRob,
      economyRobSuccessChance = excluded.economyRobSuccessChance,
      economyRobMaxStealPct = excluded.economyRobMaxStealPct,
      economyRobFinePct = excluded.economyRobFinePct,
      economyRobCooldownMinutes = excluded.economyRobCooldownMinutes,
      economyRobMinTargetCash = excluded.economyRobMinTargetCash,
      economyCoinsPerMessage = excluded.economyCoinsPerMessage,
      economyMessageCooldownSec = excluded.economyMessageCooldownSec,
      economyCoinsPerVoiceMin = excluded.economyCoinsPerVoiceMin,
      economySeasonNumber = excluded.economySeasonNumber,
      economySeasonStartedAt = excluded.economySeasonStartedAt,
      economySeasonRole1Id = excluded.economySeasonRole1Id,
      economySeasonRole2Id = excluded.economySeasonRole2Id,
      economySeasonRole3Id = excluded.economySeasonRole3Id,
      economyEnableEncounters = excluded.economyEnableEncounters,
      economyPassiveEnergyRegenEnabled = excluded.economyPassiveEnergyRegenEnabled,
      economyPassiveEnergyRegenHoursToFull = excluded.economyPassiveEnergyRegenHoursToFull,
      economyLastEnergyRegenAt = excluded.economyLastEnergyRegenAt,
      economyRestEnabled = excluded.economyRestEnabled,
      economyRestEnergy = excluded.economyRestEnergy,
      economyRestCooldownMinutes = excluded.economyRestCooldownMinutes,
      economyDailyEnergyBonus = excluded.economyDailyEnergyBonus,
      economyQuestEnergyBonus = excluded.economyQuestEnergyBonus,
      economyCraftPotionShardCost = excluded.economyCraftPotionShardCost,
      economyDuelDmNotifications = excluded.economyDuelDmNotifications,
      economyMpDeleteExpired = excluded.economyMpDeleteExpired,
      economyDropDeleteExpired = excluded.economyDropDeleteExpired,
      economyDiscordCardUi = excluded.economyDiscordCardUi,
      economyBankCooldownMinutes = excluded.economyBankCooldownMinutes,
      economyBankDailyLimit = excluded.economyBankDailyLimit,
      economyBankWithdrawFeePct = excluded.economyBankWithdrawFeePct,
      economyVoiceEnergyRegenEnabled = excluded.economyVoiceEnergyRegenEnabled,
      economyVoiceEnergyPerMinute = excluded.economyVoiceEnergyPerMinute,
      enableGiveaways = excluded.enableGiveaways,
      giveawayMinDuration = excluded.giveawayMinDuration,
      giveawayMaxDuration = excluded.giveawayMaxDuration,
      giveawayMaxWinners = excluded.giveawayMaxWinners,
      giveawayDmWinners = excluded.giveawayDmWinners,
      enableReactionRoles = excluded.enableReactionRoles,
      reactionRolesChannelId = excluded.reactionRolesChannelId,
      enableLeveling = excluded.enableLeveling,
      levelingXpPerMessage = excluded.levelingXpPerMessage,
      levelingXpPerVoiceMinute = excluded.levelingXpPerVoiceMinute,
      levelingXpCooldown = excluded.levelingXpCooldown,
      levelingAnnouncementChannelId = excluded.levelingAnnouncementChannelId,
      levelingAnnounceLevelUp = excluded.levelingAnnounceLevelUp,
      levelingStackRoles = excluded.levelingStackRoles,
      enableImageGen = excluded.enableImageGen,
      imageGenProvider = excluded.imageGenProvider,
      imageGenApiKey = excluded.imageGenApiKey,
      imageGenAccountId = excluded.imageGenAccountId,
      imageGenChannelId = excluded.imageGenChannelId,
      imageGenUserDailyLimit = excluded.imageGenUserDailyLimit,
      imageGenGuildDailyLimit = excluded.imageGenGuildDailyLimit,
      imageGenGeminiMethod = excluded.imageGenGeminiMethod,
      enableTempVoice = excluded.enableTempVoice,
      tempVoiceTriggerChannelId = excluded.tempVoiceTriggerChannelId,
      tempVoiceCategoryId = excluded.tempVoiceCategoryId,
      tempVoiceNameTemplate = excluded.tempVoiceNameTemplate,
      tempVoiceUserLimit = excluded.tempVoiceUserLimit,
      tempVoiceControlChannelId = excluded.tempVoiceControlChannelId,
      tempVoiceControlMessageId = excluded.tempVoiceControlMessageId,
      enableSteamNews = excluded.enableSteamNews,
      steamNewsChannelId = excluded.steamNewsChannelId,
      steamNewsGeminiKey = excluded.steamNewsGeminiKey,
      steamNewsCheckInterval = excluded.steamNewsCheckInterval,
      steamNewsCustomized = excluded.steamNewsCustomized,
      steamNewsMode = excluded.steamNewsMode,
      steamNewsUseAi = excluded.steamNewsUseAi,
      steamNewsAiProvider = excluded.steamNewsAiProvider,
      steamNewsTokenHarborKey = excluded.steamNewsTokenHarborKey,
      steamNewsTokenHarborModel = excluded.steamNewsTokenHarborModel,
      steamNewsCategories = excluded.steamNewsCategories,
      steamNewsDeletePrevious = excluded.steamNewsDeletePrevious,
      enableAI = excluded.enableAI,
      aiProvider = excluded.aiProvider,
      aiApiKey = excluded.aiApiKey,
      aiAccountId = excluded.aiAccountId,
      aiModel = excluded.aiModel,
      aiChannelId = excluded.aiChannelId,
      aiAllowAllChannels = excluded.aiAllowAllChannels,
      aiAllowDMs = excluded.aiAllowDMs,
      aiAllowReplyTrigger = excluded.aiAllowReplyTrigger,
      aiDefaultTranslateLanguage = excluded.aiDefaultTranslateLanguage,
      aiMaxMediaSizeMb = excluded.aiMaxMediaSizeMb,
      enableDynamicRoles = excluded.enableDynamicRoles,
      enableTwitchDrops = excluded.enableTwitchDrops,
      twitchDropsChannelId = excluded.twitchDropsChannelId,
      twitchDropsApiUrl = excluded.twitchDropsApiUrl,
      twitchDropsApiKey = excluded.twitchDropsApiKey,
      twitchDropsCheckInterval = excluded.twitchDropsCheckInterval,
      twitchDropsCustomized = excluded.twitchDropsCustomized,
      twitchDropsDeleteExpired = excluded.twitchDropsDeleteExpired,
      enableEventNotifications = excluded.enableEventNotifications,
      eventNotificationsKeepOldMessages = excluded.eventNotificationsKeepOldMessages,
      enableTickets = excluded.enableTickets,
      ticketsMode = excluded.ticketsMode,
      ticketsPanelChannelId = excluded.ticketsPanelChannelId,
      ticketsPanelMessageId = excluded.ticketsPanelMessageId,
      ticketsCategoryId = excluded.ticketsCategoryId,
      ticketsLogChannelId = excluded.ticketsLogChannelId,
      ticketsSupportRoleIds = excluded.ticketsSupportRoleIds,
      ticketsPanelTitle = excluded.ticketsPanelTitle,
      ticketsPanelDescription = excluded.ticketsPanelDescription,
      ticketsWelcomeMessage = excluded.ticketsWelcomeMessage,
      ticketsMaxOpenPerUser = excluded.ticketsMaxOpenPerUser,
      ticketsCounter = excluded.ticketsCounter,
      ticketsPanelButtonLabel = excluded.ticketsPanelButtonLabel,
      ticketsPanelButtonEmoji = excluded.ticketsPanelButtonEmoji,
      ticketsPanelColor = excluded.ticketsPanelColor,
      ticketsChannelNameTemplate = excluded.ticketsChannelNameTemplate,
      ticketsAllowUserClose = excluded.ticketsAllowUserClose,
      enableLfg = excluded.enableLfg,
      lfgChannelId = excluded.lfgChannelId,
      lfgPingRoleId = excluded.lfgPingRoleId,
      lfgDefaultMaxSlots = excluded.lfgDefaultMaxSlots,
      lfgAllowMemberCreate = excluded.lfgAllowMemberCreate,
      lfgReminderMinutes = excluded.lfgReminderMinutes,
      lfgTimezone = excluded.lfgTimezone,
      enableStreamAlerts = excluded.enableStreamAlerts,
      streamAlertsChannelId = excluded.streamAlertsChannelId,
      streamAlertsCheckInterval = excluded.streamAlertsCheckInterval,
      streamAlertsTwitchClientId = excluded.streamAlertsTwitchClientId,
      streamAlertsTwitchClientSecret = excluded.streamAlertsTwitchClientSecret,
      streamAlertsDefaultImageUrl = excluded.streamAlertsDefaultImageUrl,
      streamAlertsDeleteOnOffline = excluded.streamAlertsDeleteOnOffline,
      welcomeLanguage = excluded.welcomeLanguage,
      leaderboardLanguage = excluded.leaderboardLanguage,
      tempVoiceLanguage = excluded.tempVoiceLanguage,
      ticketsLanguage = excluded.ticketsLanguage,
      lfgLanguage = excluded.lfgLanguage,
      streamAlertsLanguage = excluded.streamAlertsLanguage,
      birthdaysLanguage = excluded.birthdaysLanguage,
      enableBirthdays = excluded.enableBirthdays,
      birthdaysPanelChannelId = excluded.birthdaysPanelChannelId,
      birthdaysPanelMessageId = excluded.birthdaysPanelMessageId,
      birthdaysListMessageId = excluded.birthdaysListMessageId,
      birthdaysAnnounceChannelId = excluded.birthdaysAnnounceChannelId,
      birthdaysPrivacyMode = excluded.birthdaysPrivacyMode,
      birthdaysGreetingMessage = excluded.birthdaysGreetingMessage,
      birthdaysGreetingImageUrl = excluded.birthdaysGreetingImageUrl,
      birthdaysRoleId = excluded.birthdaysRoleId,
      birthdaysRewardCoins = excluded.birthdaysRewardCoins,
      birthdaysTimezone = excluded.birthdaysTimezone,
      birthdaysPanelTitle = excluded.birthdaysPanelTitle,
      birthdaysPanelDescription = excluded.birthdaysPanelDescription,
      birthdaysCalendarTitle = excluded.birthdaysCalendarTitle,
      birthdaysGreetingTitle = excluded.birthdaysGreetingTitle,
      birthdaysColor = excluded.birthdaysColor,
      birthdaysReminderDaysBefore = excluded.birthdaysReminderDaysBefore,
      birthdaysReminderTitle = excluded.birthdaysReminderTitle,
      birthdaysReminderMessage = excluded.birthdaysReminderMessage,
      enableAiDigest = excluded.enableAiDigest,
      aiDigestChannelId = excluded.aiDigestChannelId,
      aiDigestLanguage = excluded.aiDigestLanguage,
      aiDigestCheckInterval = excluded.aiDigestCheckInterval,
      aiDigestProvider = excluded.aiDigestProvider,
      aiDigestApiKey = excluded.aiDigestApiKey,
      aiDigestAccountId = excluded.aiDigestAccountId,
      aiDigestModel = excluded.aiDigestModel,
      aiDigestUseGlobalKey = excluded.aiDigestUseGlobalKey,
      aiDigestDeletePrevious = excluded.aiDigestDeletePrevious,
      aiDigestPostMode = excluded.aiDigestPostMode,
      aiDigestMaxInputChars = excluded.aiDigestMaxInputChars,
      aiDigestMaxOutputWords = excluded.aiDigestMaxOutputWords,
      aiDigestMaxVideoMinutes = excluded.aiDigestMaxVideoMinutes,
      aiDigestMinAgeMinutes = excluded.aiDigestMinAgeMinutes,
      aiDigestEmojiMode = excluded.aiDigestEmojiMode,
      aiDigestYoutubeMode = excluded.aiDigestYoutubeMode,
      aiDigestVideoFps = excluded.aiDigestVideoFps
  `).run(
    guildId,
    merged.language,
    merged.timezone,
    JSON.stringify(merged.managerRoles),
    merged.rolePreset,
    merged.setupComplete ? 1 : 0,
    merged.enableRoleColors ? 1 : 0,
    merged.enableChaosRoles ? 1 : 0,
    merged.enableAchievements ? 1 : 0,
    merged.maxRolesPerUser,
    merged.enableAutoLeaderboard ? 1 : 0,
    merged.leaderboardChannelId,
    merged.leaderboardIntervalMinutes,
    merged.leaderboardMessageId,
    merged.statGainMultiplier,
    merged.statDrainMultiplier,
    merged.enableWelcome ? 1 : 0,
    merged.enableLeaveMessages ? 1 : 0,
    merged.welcomeChannelId,
    merged.welcomeRoleId,
    merged.welcomeMessage,
    merged.leaveMessage,
    merged.welcomeImageUrl,
    merged.leaveImageUrl,
    merged.enableEconomy ? 1 : 0,
    merged.economyCurrencyName,
    merged.economyCurrencyEmoji,
    merged.economyDailyAmount,
    merged.economyWorkMin,
    merged.economyWorkMax,
    merged.economyDailyReward,
    merged.economyWorkCooldown,
    merged.economyBankInterest,
    merged.economyTransferFee,
    merged.economyLanguage,
    merged.economyHubChannelId,
    merged.economyHubMessageId,
    merged.economyDropChannelId,
    merged.economyLogChannelId,
    merged.economyChallengeChannelId,
    merged.economyEnableBank ? 1 : 0,
    merged.economyEnableShop ? 1 : 0,
    merged.economyEnableRpg ? 1 : 0,
    merged.economyEnableCasino ? 1 : 0,
    merged.economyEnableDuels ? 1 : 0,
    merged.economyEnablePve ? 1 : 0,
    merged.economyEnableDrops ? 1 : 0,
    merged.economyDropIntervalMinutes,
    merged.economyDropMinCoins,
    merged.economyDropMaxCoins,
    merged.economyDropItemChance,
    merged.economyDailyStreakBonus,
    merged.economyDailyMaxStreakBonus,
    merged.economyHuntCooldownMinutes,
    merged.economyHuntEnergyCost,
    merged.economyHuntRewardMin,
    merged.economyHuntRewardMax,
    merged.economyHuntItemChance,
    merged.economyDuelMaxBet,
    merged.economyBankInterestIntervalHours,
    merged.economyLastDropAt,
    merged.economyHubTitle,
    merged.economyHubDescription,
    merged.economyHubColor,
    merged.economyEnableQuests ? 1 : 0,
    merged.economyQuestRewardMult,
    merged.economyQuestQuietMode ? 1 : 0,
    merged.economyEnableCrafting ? 1 : 0,
    merged.economyUpgradeMaxLevel,
    merged.economyUpgradeSuccessRate,
    merged.economyUpgradeBaseCost,
    merged.economySalvageCoinPct,
    merged.economyEnableMarket ? 1 : 0,
    merged.economyMarketMaxListings,
    merged.economyMarketTtlHours,
    merged.economyEnableBoss ? 1 : 0,
    merged.economyEnableContracts ? 1 : 0,
    merged.economyBossChannelId,
    merged.economyTimezone,
    merged.economyBossSpawnMode,
    merged.economyBossIntervalHours,
    merged.economyBossWindowStartHour,
    merged.economyBossWindowEndHour,
    merged.economyBossFixedTimes,
    merged.economyBossNextSpawnAt,
    merged.economyBossLastSlotKey,
    merged.economyBossBaseHp,
    merged.economyBossRewardPool,
    merged.economyBossHitCooldownSec,
    merged.economyBossEnergyCost,
    merged.economyLastBossAt,
    merged.economyBossClassWeaponEnabled ? 1 : 0,
    merged.economyBossClassWeaponChance,
    merged.economyBossClassWeaponMode,
    merged.economyBossClassWeaponTopN,
    merged.economyBossClassWeaponMinDmgPct,
    merged.economyBossLootTopN,
    merged.economyBossLootChance,
    merged.economyBossLootTier,
    merged.economyLootWeightsJson,
    merged.economyEnableClans ? 1 : 0,
    merged.economyClanCreateCost,
    merged.economyClanMaxMembers,
    merged.economyClanMaxLevel,
    merged.economyEnableClasses ? 1 : 0,
    merged.economyClassSwitchCost,
    merged.economyEnablePets ? 1 : 0,
    merged.economyPetUnlockCost,
    merged.economyEnableRob ? 1 : 0,
    merged.economyRobSuccessChance,
    merged.economyRobMaxStealPct,
    merged.economyRobFinePct,
    merged.economyRobCooldownMinutes,
    merged.economyRobMinTargetCash,
    merged.economyCoinsPerMessage,
    merged.economyMessageCooldownSec,
    merged.economyCoinsPerVoiceMin,
    merged.economySeasonNumber,
    merged.economySeasonStartedAt,
    merged.economySeasonRole1Id,
    merged.economySeasonRole2Id,
    merged.economySeasonRole3Id,
    merged.economyEnableEncounters ? 1 : 0,
    merged.economyPassiveEnergyRegenEnabled ? 1 : 0,
    merged.economyPassiveEnergyRegenHoursToFull,
    merged.economyLastEnergyRegenAt,
    merged.economyRestEnabled ? 1 : 0,
    merged.economyRestEnergy,
    merged.economyRestCooldownMinutes,
    merged.economyDailyEnergyBonus,
    merged.economyQuestEnergyBonus,
    merged.economyCraftPotionShardCost,
    merged.economyDuelDmNotifications ? 1 : 0,
    merged.economyMpDeleteExpired ? 1 : 0,
    merged.economyDropDeleteExpired ? 1 : 0,
    merged.economyDiscordCardUi ? 1 : 0,
    merged.economyBankCooldownMinutes,
    merged.economyBankDailyLimit,
    merged.economyBankWithdrawFeePct,
    merged.economyVoiceEnergyRegenEnabled ? 1 : 0,
    merged.economyVoiceEnergyPerMinute,
    merged.enableGiveaways ? 1 : 0,
    merged.giveawayMinDuration,
    merged.giveawayMaxDuration,
    merged.giveawayMaxWinners,
    merged.giveawayDmWinners ? 1 : 0,
    merged.enableReactionRoles ? 1 : 0,
    merged.reactionRolesChannelId,
    merged.enableLeveling ? 1 : 0,
    merged.levelingXpPerMessage,
    merged.levelingXpPerVoiceMinute,
    merged.levelingXpCooldown,
    merged.levelingAnnouncementChannelId,
    merged.levelingAnnounceLevelUp ? 1 : 0,
    merged.levelingStackRoles ? 1 : 0,
    merged.enableImageGen ? 1 : 0,
    merged.imageGenProvider,
    merged.imageGenApiKey,
    merged.imageGenAccountId,
    merged.imageGenChannelId,
    merged.imageGenUserDailyLimit,
    merged.imageGenGuildDailyLimit,
    merged.imageGenGeminiMethod,
    merged.enableTempVoice ? 1 : 0,
    merged.tempVoiceTriggerChannelId,
    merged.tempVoiceCategoryId,
    merged.tempVoiceNameTemplate,
    merged.tempVoiceUserLimit,
    merged.tempVoiceControlChannelId,
    merged.tempVoiceControlMessageId,
    merged.enableSteamNews ? 1 : 0,
    merged.steamNewsChannelId,
    merged.steamNewsGeminiKey,
    merged.steamNewsCheckInterval,
    merged.steamNewsCustomized ? 1 : 0,
    merged.steamNewsMode,
    merged.steamNewsUseAi ? 1 : 0,
    merged.steamNewsAiProvider,
    merged.steamNewsTokenHarborKey,
    merged.steamNewsTokenHarborModel,
    JSON.stringify(normalizeSteamNewsCategories(merged.steamNewsCategories)),
    merged.steamNewsDeletePrevious ? 1 : 0,
    merged.enableAI ? 1 : 0,
    merged.aiProvider,
    merged.aiApiKey,
    merged.aiAccountId,
    merged.aiModel,
    merged.aiChannelId,
    merged.aiAllowAllChannels ? 1 : 0,
    merged.aiAllowDMs ? 1 : 0,
    merged.aiAllowReplyTrigger ? 1 : 0,
    merged.aiDefaultTranslateLanguage,
    merged.aiMaxMediaSizeMb,
    merged.enableDynamicRoles ? 1 : 0,
    merged.enableTwitchDrops ? 1 : 0,
    merged.twitchDropsChannelId,
    merged.twitchDropsApiUrl,
    merged.twitchDropsApiKey,
    merged.twitchDropsCheckInterval,
    merged.twitchDropsCustomized ? 1 : 0,
    merged.twitchDropsDeleteExpired ? 1 : 0,
    merged.enableEventNotifications ? 1 : 0,
    merged.eventNotificationsKeepOldMessages,
    merged.enableTickets ? 1 : 0,
    merged.ticketsMode,
    merged.ticketsPanelChannelId,
    merged.ticketsPanelMessageId,
    merged.ticketsCategoryId,
    merged.ticketsLogChannelId,
    JSON.stringify(merged.ticketsSupportRoleIds ?? []),
    merged.ticketsPanelTitle,
    merged.ticketsPanelDescription,
    merged.ticketsWelcomeMessage,
    merged.ticketsMaxOpenPerUser,
    merged.ticketsCounter,
    merged.ticketsPanelButtonLabel,
    merged.ticketsPanelButtonEmoji,
    merged.ticketsPanelColor,
    merged.ticketsChannelNameTemplate,
    merged.ticketsAllowUserClose ? 1 : 0,
    merged.enableLfg ? 1 : 0,
    merged.lfgChannelId,
    merged.lfgPingRoleId,
    merged.lfgDefaultMaxSlots,
    merged.lfgAllowMemberCreate ? 1 : 0,
    merged.lfgReminderMinutes,
    merged.lfgTimezone,
    merged.enableStreamAlerts ? 1 : 0,
    merged.streamAlertsChannelId,
    merged.streamAlertsCheckInterval,
    merged.streamAlertsTwitchClientId,
    merged.streamAlertsTwitchClientSecret,
    merged.streamAlertsDefaultImageUrl,
    merged.streamAlertsDeleteOnOffline ? 1 : 0,
    merged.welcomeLanguage,
    merged.leaderboardLanguage,
    merged.tempVoiceLanguage,
    merged.ticketsLanguage,
    merged.lfgLanguage,
    merged.streamAlertsLanguage,
    merged.birthdaysLanguage,
    merged.enableBirthdays ? 1 : 0,
    merged.birthdaysPanelChannelId,
    merged.birthdaysPanelMessageId,
    merged.birthdaysListMessageId,
    merged.birthdaysAnnounceChannelId,
    merged.birthdaysPrivacyMode,
    merged.birthdaysGreetingMessage,
    merged.birthdaysGreetingImageUrl,
    merged.birthdaysRoleId,
    merged.birthdaysRewardCoins,
    merged.birthdaysTimezone,
    merged.birthdaysPanelTitle,
    merged.birthdaysPanelDescription,
    merged.birthdaysCalendarTitle,
    merged.birthdaysGreetingTitle,
    merged.birthdaysColor,
    merged.birthdaysReminderDaysBefore,
    merged.birthdaysReminderTitle,
    merged.birthdaysReminderMessage,
    merged.enableAiDigest ? 1 : 0,
    merged.aiDigestChannelId,
    merged.aiDigestLanguage,
    merged.aiDigestCheckInterval,
    merged.aiDigestProvider,
    merged.aiDigestApiKey,
    merged.aiDigestAccountId,
    merged.aiDigestModel,
    merged.aiDigestUseGlobalKey ? 1 : 0,
    merged.aiDigestDeletePrevious ? 1 : 0,
    merged.aiDigestPostMode,
    merged.aiDigestMaxInputChars,
    merged.aiDigestMaxOutputWords,
    merged.aiDigestMaxVideoMinutes,
    merged.aiDigestMinAgeMinutes,
    merged.aiDigestEmojiMode,
    merged.aiDigestYoutubeMode,
    merged.aiDigestVideoFps
  );
  invalidateGuildSettingsCache(guildId);
}

export function getGuildLanguage(guildId: string): string {
  const db = getDb();
  const row = db.prepare(`SELECT language FROM guild_settings WHERE guildId = ?`).get(guildId) as { language: string } | undefined;
  return row?.language ?? 'en';
}

export function setGuildLanguage(guildId: string, language: string): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO guild_settings (guildId, language, managerRoles, rolePreset)
    VALUES (?, ?, '[]', 'en')
    ON CONFLICT(guildId) DO UPDATE SET language = excluded.language
  `).run(guildId, language);
  invalidateGuildSettingsCache(guildId);
}

export function getGuildRolePreset(guildId: string): string {
  const db = getDb();
  const row = db.prepare(`SELECT rolePreset FROM guild_settings WHERE guildId = ?`).get(guildId) as { rolePreset: string } | undefined;
  return row?.rolePreset ?? 'en';
}

export function setGuildRolePreset(guildId: string, preset: string): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO guild_settings (guildId, language, managerRoles, rolePreset)
    VALUES (?, 'en', '[]', ?)
    ON CONFLICT(guildId) DO UPDATE SET rolePreset = excluded.rolePreset
  `).run(guildId, preset);
  invalidateGuildSettingsCache(guildId);
}

export function getManagerRoles(guildId: string): string[] {
  const db = getDb();
  const row = db.prepare(`SELECT managerRoles FROM guild_settings WHERE guildId = ?`).get(guildId) as { managerRoles: string } | undefined;
  return row?.managerRoles ? JSON.parse(row.managerRoles) : [];
}

export function addManagerRole(guildId: string, roleId: string): boolean {
  const db = getDb();
  const current = getManagerRoles(guildId);
  if (current.includes(roleId)) return false;
  
  current.push(roleId);
  db.prepare(`
    INSERT INTO guild_settings (guildId, language, managerRoles, rolePreset)
    VALUES (?, 'en', ?, 'en')
    ON CONFLICT(guildId) DO UPDATE SET managerRoles = excluded.managerRoles
  `).run(guildId, JSON.stringify(current));
  invalidateGuildSettingsCache(guildId);
  return true;
}

export function removeManagerRole(guildId: string, roleId: string): boolean {
  const db = getDb();
  const current = getManagerRoles(guildId);
  const index = current.indexOf(roleId);
  if (index === -1) return false;
  
  current.splice(index, 1);
  db.prepare(`UPDATE guild_settings SET managerRoles = ? WHERE guildId = ?`).run(JSON.stringify(current), guildId);
  invalidateGuildSettingsCache(guildId);
  return true;
}

export function isManager(guildId: string, memberRoleIds: string[]): boolean {
  const managerRoles = getManagerRoles(guildId);
  return memberRoleIds.some(roleId => managerRoles.includes(roleId));
}
