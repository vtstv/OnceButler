// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Guild Zod Schemas
// Licensed under MIT License

import { z } from 'zod';
import {
  externalHttpUrlSchema,
  nullableSnowflakeSchema,
  optionalSecretSchema,
  snowflakeSchema,
} from '../utils/validators.js';

const moduleLocaleSchema = z.enum(['auto', 'en', 'ru', 'de']).optional();

export const guildSettingsPatchSchema = z
  .object({
    language: z.enum(['en', 'ru', 'de']).optional(),
    rolePreset: z.enum(['en', 'ru']).optional(),
    setupComplete: z.boolean().optional(),
    enableRoleColors: z.boolean().optional(),
    enableChaosRoles: z.boolean().optional(),
    enableAchievements: z.boolean().optional(),
    maxRolesPerUser: z.number().int().min(1).max(20).optional(),
    enableAutoLeaderboard: z.boolean().optional(),
    leaderboardChannelId: nullableSnowflakeSchema,
    leaderboardIntervalMinutes: z.number().int().min(5).max(1440).optional(),
    leaderboardLanguage: moduleLocaleSchema,
    statGainMultiplier: z.number().min(0.1).max(10).optional(),
    statDrainMultiplier: z.number().min(0.1).max(10).optional(),
    enableDynamicRoles: z.boolean().optional(),
    // Welcome/Leave
    enableWelcome: z.boolean().optional(),
    enableLeaveMessages: z.boolean().optional(),
    welcomeChannelId: nullableSnowflakeSchema,
    welcomeRoleId: nullableSnowflakeSchema,
    welcomeMessage: z.string().max(1500).nullable().optional(),
    leaveMessage: z.string().max(1500).nullable().optional(),
    welcomeImageUrl: z.union([externalHttpUrlSchema, z.literal('')]).nullable().optional(),
    leaveImageUrl: z.union([externalHttpUrlSchema, z.literal('')]).nullable().optional(),
    welcomeLanguage: moduleLocaleSchema,
    // Economy & RPG
    enableEconomy: z.boolean().optional(),
    economyCurrencyName: z.string().min(1).max(32).optional(),
    economyCurrencyEmoji: z.string().min(1).max(32).optional(),
    economyDailyAmount: z.number().int().min(1).max(1_000_000).optional(),
    economyWorkMin: z.number().int().min(1).max(1_000_000).optional(),
    economyWorkMax: z.number().int().min(1).max(1_000_000).optional(),
    economyDailyReward: z.number().int().min(1).max(1_000_000).optional(),
    economyWorkCooldown: z.number().int().min(1).max(1440).optional(),
    economyBankInterest: z.number().min(0).max(1).optional(),
    economyTransferFee: z.number().min(0).max(0.5).optional(),
    economyLanguage: moduleLocaleSchema,
    economyHubChannelId: nullableSnowflakeSchema,
    economyDropChannelId: nullableSnowflakeSchema,
    economyLogChannelId: nullableSnowflakeSchema,
    economyEnableBank: z.boolean().optional(),
    economyEnableShop: z.boolean().optional(),
    economyEnableRpg: z.boolean().optional(),
    economyEnableCasino: z.boolean().optional(),
    economyEnableDuels: z.boolean().optional(),
    economyEnablePve: z.boolean().optional(),
    economyEnableDrops: z.boolean().optional(),
    economyDropIntervalMinutes: z.number().int().min(10).max(1440).optional(),
    economyDropMinCoins: z.number().int().min(1).max(1_000_000).optional(),
    economyDropMaxCoins: z.number().int().min(1).max(1_000_000).optional(),
    economyDropItemChance: z.number().int().min(0).max(100).optional(),
    economyDailyStreakBonus: z.number().int().min(0).max(200).optional(),
    economyDailyMaxStreakBonus: z.number().int().min(0).max(500).optional(),
    economyHuntCooldownMinutes: z.number().int().min(1).max(1440).optional(),
    economyHuntEnergyCost: z.number().int().min(1).max(100).optional(),
    economyHuntRewardMin: z.number().int().min(1).max(1_000_000).optional(),
    economyHuntRewardMax: z.number().int().min(1).max(1_000_000).optional(),
    economyHuntItemChance: z.number().int().min(0).max(100).optional(),
    economyDuelMaxBet: z.number().int().min(1).max(10_000_000).optional(),
    economyBankInterestIntervalHours: z.number().int().min(1).max(168).optional(),
    economyHubTitle: z.string().max(150).nullable().optional(),
    economyHubDescription: z.string().max(1000).nullable().optional(),
    economyHubColor: z.union([z.string().regex(/^#[0-9a-fA-F]{6}$/), z.literal('')]).nullable().optional(),
    // Giveaways
    enableGiveaways: z.boolean().optional(),
    giveawayMinDuration: z.number().int().min(1).max(43200).optional(),
    giveawayMaxDuration: z.number().int().min(1).max(43200).optional(),
    giveawayMaxWinners: z.number().int().min(1).max(50).optional(),
    giveawayDmWinners: z.boolean().optional(),
    // Reaction Roles
    enableReactionRoles: z.boolean().optional(),
    reactionRolesChannelId: nullableSnowflakeSchema,
    // Leveling
    enableLeveling: z.boolean().optional(),
    levelingXpPerMessage: z.number().int().min(1).max(1000).optional(),
    levelingXpPerVoiceMinute: z.number().int().min(0).max(1000).optional(),
    levelingXpCooldown: z.number().int().min(5).max(3600).optional(),
    levelingAnnouncementChannelId: nullableSnowflakeSchema,
    levelingAnnounceLevelUp: z.boolean().optional(),
    levelingStackRoles: z.boolean().optional(),
    // Image Gen
    enableImageGen: z.boolean().optional(),
    imageGenProvider: z.enum(['cloudflare', 'together', 'gemini']).optional(),
    imageGenApiKey: optionalSecretSchema,
    imageGenAccountId: z.string().max(128).nullable().optional(),
    imageGenChannelId: nullableSnowflakeSchema,
    imageGenUserDailyLimit: z.number().int().min(1).max(500).optional(),
    imageGenGuildDailyLimit: z.number().int().min(1).max(5000).optional(),
    imageGenGeminiMethod: z.enum(['api', 'vertex']).optional(),
    // Temp Voice
    enableTempVoice: z.boolean().optional(),
    tempVoiceTriggerChannelId: nullableSnowflakeSchema,
    tempVoiceCategoryId: nullableSnowflakeSchema,
    tempVoiceNameTemplate: z.string().min(1).max(100).optional(),
    tempVoiceUserLimit: z.number().int().min(0).max(99).optional(),
    tempVoiceControlChannelId: nullableSnowflakeSchema,
    tempVoiceLanguage: moduleLocaleSchema,
    // Steam News
    enableSteamNews: z.boolean().optional(),
    steamNewsChannelId: nullableSnowflakeSchema,
    steamNewsGeminiKey: optionalSecretSchema,
    steamNewsCheckInterval: z.number().int().min(5).max(1440).optional(),
    steamNewsMode: z.enum(['localized', 'original']).optional(),
    steamNewsUseAi: z.boolean().optional(),
    steamNewsAiProvider: z.enum(['gemini', 'tokenharbor']).optional(),
    steamNewsTokenHarborKey: optionalSecretSchema,
    steamNewsTokenHarborModel: z.string().trim().max(120).nullable().optional(),
    steamNewsCategories: z
      .array(z.enum(['updates', 'hotfixes', 'announcements', 'awards_promo', 'press']))
      .min(1)
      .max(5)
      .optional(),
    // AI
    enableAI: z.boolean().optional(),
    aiProvider: z.enum(['cloudflare', 'gemini', 'tokenharbor']).optional(),
    aiApiKey: optionalSecretSchema,
    aiAccountId: z.string().max(128).nullable().optional(),
    aiModel: z.string().trim().max(120).nullable().optional(),
    aiChannelId: nullableSnowflakeSchema,
    aiAllowAllChannels: z.boolean().optional(),
    aiAllowDMs: z.boolean().optional(),
    aiAllowReplyTrigger: z.boolean().optional(),
    aiDefaultTranslateLanguage: z.string().min(2).max(10).optional(),
    // Twitch Drops (per-guild channel & toggle; notifier URL/key/interval are managed globally by Bot Admin)
    enableTwitchDrops: z.boolean().optional(),
    twitchDropsChannelId: nullableSnowflakeSchema,
    twitchDropsDeleteExpired: z.boolean().optional(),
    // Event Notifications
    enableEventNotifications: z.boolean().optional(),
    eventNotificationsKeepOldMessages: z.number().int().min(0).max(10).optional(),
    // Tickets
    enableTickets: z.boolean().optional(),
    ticketsMode: z.enum(['thread', 'channel']).optional(),
    ticketsPanelChannelId: nullableSnowflakeSchema,
    ticketsCategoryId: nullableSnowflakeSchema,
    ticketsLogChannelId: nullableSnowflakeSchema,
    ticketsSupportRoleIds: z.array(snowflakeSchema).max(10).optional(),
    ticketsPanelTitle: z.string().max(150).nullable().optional(),
    ticketsPanelDescription: z.string().max(1000).nullable().optional(),
    ticketsWelcomeMessage: z.string().max(1000).nullable().optional(),
    ticketsMaxOpenPerUser: z.number().int().min(1).max(10).optional(),
    ticketsPanelButtonLabel: z.string().max(80).nullable().optional(),
    ticketsPanelButtonEmoji: z.string().max(64).nullable().optional(),
    ticketsPanelColor: z.union([z.string().regex(/^#[0-9a-fA-F]{6}$/), z.literal('')]).nullable().optional(),
    ticketsChannelNameTemplate: z.string().max(64).nullable().optional(),
    ticketsAllowUserClose: z.boolean().optional(),
    ticketsLanguage: moduleLocaleSchema,
    // LFG
    enableLfg: z.boolean().optional(),
    lfgChannelId: nullableSnowflakeSchema,
    lfgPingRoleId: nullableSnowflakeSchema,
    lfgDefaultMaxSlots: z.number().int().min(2).max(50).optional(),
    lfgAllowMemberCreate: z.boolean().optional(),
    lfgReminderMinutes: z.number().int().min(1).max(120).optional(),
    lfgLanguage: moduleLocaleSchema,
    // Stream Alerts
    enableStreamAlerts: z.boolean().optional(),
    streamAlertsChannelId: nullableSnowflakeSchema,
    streamAlertsCheckInterval: z.number().int().min(2).max(1440).optional(),
    streamAlertsTwitchClientId: z.string().max(128).nullable().optional(),
    streamAlertsTwitchClientSecret: optionalSecretSchema,
    streamAlertsDefaultImageUrl: z.union([externalHttpUrlSchema, z.literal('')]).nullable().optional(),
    streamAlertsDeleteOnOffline: z.boolean().optional(),
    streamAlertsLanguage: moduleLocaleSchema,
    // Birthdays
    enableBirthdays: z.boolean().optional(),
    birthdaysPanelChannelId: nullableSnowflakeSchema,
    birthdaysAnnounceChannelId: nullableSnowflakeSchema,
    birthdaysPrivacyMode: z.enum(['visible', 'anonymous', 'user_choice']).optional(),
    birthdaysLanguage: moduleLocaleSchema,
    birthdaysGreetingMessage: z.string().max(1000).nullable().optional(),
    birthdaysGreetingImageUrl: z.union([externalHttpUrlSchema, z.literal('')]).nullable().optional(),
    birthdaysRoleId: nullableSnowflakeSchema,
    birthdaysRewardCoins: z.number().int().min(0).max(1_000_000).optional(),
    birthdaysTimezone: z.string().min(1).max(64).optional(),
    birthdaysPanelTitle: z.string().max(150).nullable().optional(),
    birthdaysPanelDescription: z.string().max(1000).nullable().optional(),
    birthdaysCalendarTitle: z.string().max(150).nullable().optional(),
    birthdaysGreetingTitle: z.string().max(150).nullable().optional(),
    birthdaysColor: z.union([z.string().regex(/^#[0-9a-fA-F]{6}$/), z.literal('')]).nullable().optional(),
    birthdaysReminderDaysBefore: z.number().int().min(0).max(30).optional(),
    birthdaysReminderTitle: z.string().max(150).nullable().optional(),
    birthdaysReminderMessage: z.string().max(1000).nullable().optional(),
  })
  .strict();

export const managerRoleBodySchema = z.object({
  roleId: snowflakeSchema,
}).strict();

export const eventScheduleSchema = z.object({
  hours: z.array(z.number().int().min(0).max(23)).max(24).optional(),
  minutes: z.number().int().min(0).max(59).optional(),
  intervalMinutes: z.number().int().min(1).max(10080).optional(),
  timezone: z.string().min(1).max(32).default('GMT'),
}).strict();

export const createEventSchema = z.object({
  eventType: z.string().min(1).max(64),
  eventName: z.string().min(1).max(120),
  channelId: snowflakeSchema,
  roleId: nullableSnowflakeSchema,
  messageTemplate: z.string().min(1).max(2000),
  schedule: eventScheduleSchema,
}).strict();

export const updateEventSchema = z.object({
  eventName: z.string().min(1).max(120).optional(),
  channelId: snowflakeSchema.optional(),
  roleId: nullableSnowflakeSchema,
  messageTemplate: z.string().min(1).max(2000).optional(),
  schedule: eventScheduleSchema.optional(),
  enabled: z.boolean().optional(),
}).strict();
