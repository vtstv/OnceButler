// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Database Migrations
// Licensed under MIT License

import { getDb } from './db.js';
import { seedDefaultClassWeapons } from '../rpg/rpgClassWeapons.js';
import { migrateRpgNineSlots } from './migrateRpgNineSlots.js';
import { runRpgUpdatesV2Migrations } from './migrateRpgUpdatesV2.js';

export function runMigrations(): void {
  const db = getDb();

  db.exec(`
    CREATE TABLE IF NOT EXISTS member_stats (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      mood REAL DEFAULT 50,
      energy REAL DEFAULT 50,
      activity REAL DEFAULT 50,
      last_role_update INTEGER DEFAULT 0,
      last_chaos_event INTEGER DEFAULT 0,
      chaos_role TEXT DEFAULT NULL,
      chaos_expires INTEGER DEFAULT 0,
      PRIMARY KEY (guild_id, user_id)
    );

    CREATE INDEX IF NOT EXISTS idx_member_stats_guild
    ON member_stats(guild_id);

    CREATE TABLE IF NOT EXISTS member_progress (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      voice_minutes INTEGER DEFAULT 0,
      online_minutes INTEGER DEFAULT 0,
      peak_mood REAL DEFAULT 50,
      peak_energy REAL DEFAULT 50,
      peak_activity REAL DEFAULT 50,
      PRIMARY KEY (guild_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS achievements (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      achievement_id TEXT NOT NULL,
      unlocked_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, user_id, achievement_id)
    );

    CREATE TABLE IF NOT EXISTS custom_triggers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      name TEXT NOT NULL,
      stat_type TEXT NOT NULL,
      modifier REAL NOT NULL,
      active INTEGER DEFAULT 1,
      created_at INTEGER NOT NULL,
      expires_at INTEGER DEFAULT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_triggers_guild
    ON custom_triggers(guild_id, active);

    CREATE TABLE IF NOT EXISTS guild_settings (
      guildId TEXT PRIMARY KEY,
      language TEXT DEFAULT 'en',
      managerRoles TEXT DEFAULT '[]',
      rolePreset TEXT DEFAULT 'en',
      setupComplete INTEGER DEFAULT 0,
      enableRoleColors INTEGER DEFAULT 1,
      enableChaosRoles INTEGER DEFAULT 1,
      enableAchievements INTEGER DEFAULT 1,
      maxRolesPerUser INTEGER DEFAULT 2
    );
  `);

  // Create custom role rules table
  db.exec(`
    CREATE TABLE IF NOT EXISTS custom_role_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      role_id TEXT NOT NULL,
      role_name TEXT NOT NULL,
      stat_type TEXT NOT NULL,
      operator TEXT NOT NULL,
      value REAL NOT NULL,
      is_temporary INTEGER DEFAULT 0,
      duration_minutes INTEGER DEFAULT NULL,
      enabled INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      created_by TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_custom_role_rules_guild
    ON custom_role_rules(guild_id, enabled);

    CREATE TABLE IF NOT EXISTS custom_role_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      rule_id INTEGER NOT NULL,
      role_id TEXT NOT NULL,
      assigned_at TEXT DEFAULT CURRENT_TIMESTAMP,
      expires_at TEXT DEFAULT NULL,
      UNIQUE(guild_id, user_id, rule_id)
    );

    CREATE INDEX IF NOT EXISTS idx_custom_role_assignments_guild_user
    ON custom_role_assignments(guild_id, user_id);

    CREATE INDEX IF NOT EXISTS idx_custom_role_assignments_expires
    ON custom_role_assignments(expires_at);
  `);

  // Giveaways tables
  db.exec(`
    CREATE TABLE IF NOT EXISTS giveaways (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      message_id TEXT NOT NULL UNIQUE,
      host_id TEXT NOT NULL,
      prize TEXT NOT NULL,
      winners_count INTEGER DEFAULT 1,
      ends_at TEXT NOT NULL,
      ended INTEGER DEFAULT 0,
      winners TEXT DEFAULT '[]',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_giveaways_guild
    ON giveaways(guild_id, ended);

    CREATE INDEX IF NOT EXISTS idx_giveaways_ends
    ON giveaways(ends_at, ended);

    CREATE TABLE IF NOT EXISTS giveaway_participants (
      giveaway_id INTEGER NOT NULL,
      user_id TEXT NOT NULL,
      joined_at TEXT DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (giveaway_id, user_id),
      FOREIGN KEY (giveaway_id) REFERENCES giveaways(id) ON DELETE CASCADE
    );
  `);

  // Economy tables
  db.exec(`
    CREATE TABLE IF NOT EXISTS economy_wallets (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      balance INTEGER DEFAULT 0,
      bank INTEGER DEFAULT 0,
      total_earned INTEGER DEFAULT 0,
      last_daily TEXT DEFAULT NULL,
      last_work TEXT DEFAULT NULL,
      PRIMARY KEY (guild_id, user_id)
    );

    CREATE INDEX IF NOT EXISTS idx_economy_wallets_guild
    ON economy_wallets(guild_id);

    CREATE TABLE IF NOT EXISTS economy_shop (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      price INTEGER NOT NULL,
      role_id TEXT DEFAULT NULL,
      stock INTEGER DEFAULT -1,
      enabled INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_economy_shop_guild
    ON economy_shop(guild_id, enabled);

    CREATE TABLE IF NOT EXISTS economy_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      type TEXT NOT NULL,
      amount INTEGER NOT NULL,
      description TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_economy_transactions_user
    ON economy_transactions(guild_id, user_id);

    CREATE INDEX IF NOT EXISTS idx_economy_transactions_created_at
    ON economy_transactions(created_at);
  `);

  // Migration: add new columns if they don't exist
  const migrations = [
    `ALTER TABLE guild_settings ADD COLUMN rolePreset TEXT DEFAULT 'en'`,
    `ALTER TABLE guild_settings ADD COLUMN setupComplete INTEGER DEFAULT 0`,
    `ALTER TABLE guild_settings ADD COLUMN enableRoleColors INTEGER DEFAULT 1`,
    `ALTER TABLE guild_settings ADD COLUMN enableChaosRoles INTEGER DEFAULT 1`,
    `ALTER TABLE guild_settings ADD COLUMN enableAchievements INTEGER DEFAULT 1`,
    `ALTER TABLE guild_settings ADD COLUMN maxRolesPerUser INTEGER DEFAULT 2`,
    `ALTER TABLE guild_settings ADD COLUMN enableAutoLeaderboard INTEGER DEFAULT 0`,
    `ALTER TABLE guild_settings ADD COLUMN leaderboardChannelId TEXT DEFAULT NULL`,
    `ALTER TABLE guild_settings ADD COLUMN leaderboardIntervalMinutes INTEGER DEFAULT 60`,
    `ALTER TABLE guild_settings ADD COLUMN leaderboardMessageId TEXT DEFAULT NULL`,
    `ALTER TABLE guild_settings ADD COLUMN statGainMultiplier REAL DEFAULT 1.0`,
    `ALTER TABLE guild_settings ADD COLUMN statDrainMultiplier REAL DEFAULT 0.5`,
    // Welcome/Leave module
    `ALTER TABLE guild_settings ADD COLUMN enableWelcome INTEGER DEFAULT 0`,
    `ALTER TABLE guild_settings ADD COLUMN welcomeChannelId TEXT DEFAULT NULL`,
    `ALTER TABLE guild_settings ADD COLUMN welcomeMessage TEXT DEFAULT NULL`,
    `ALTER TABLE guild_settings ADD COLUMN leaveMessage TEXT DEFAULT NULL`,
    // Economy module
    `ALTER TABLE guild_settings ADD COLUMN enableEconomy INTEGER DEFAULT 0`,
    `ALTER TABLE guild_settings ADD COLUMN economyCurrencyName TEXT DEFAULT 'coins'`,
    `ALTER TABLE guild_settings ADD COLUMN economyCurrencyEmoji TEXT DEFAULT '🪙'`,
    `ALTER TABLE guild_settings ADD COLUMN economyDailyAmount INTEGER DEFAULT 100`,
    `ALTER TABLE guild_settings ADD COLUMN economyWorkMin INTEGER DEFAULT 10`,
    `ALTER TABLE guild_settings ADD COLUMN economyWorkMax INTEGER DEFAULT 50`,
    // Giveaways module
    `ALTER TABLE guild_settings ADD COLUMN enableGiveaways INTEGER DEFAULT 1`,
    // Additional economy settings
    `ALTER TABLE guild_settings ADD COLUMN economyDailyReward INTEGER DEFAULT 100`,
    `ALTER TABLE guild_settings ADD COLUMN economyWorkCooldown INTEGER DEFAULT 30`,
    `ALTER TABLE guild_settings ADD COLUMN economyBankInterest REAL DEFAULT 0.01`,
    `ALTER TABLE guild_settings ADD COLUMN economyTransferFee REAL DEFAULT 0`,
    // Additional giveaway settings
    `ALTER TABLE guild_settings ADD COLUMN giveawayMinDuration INTEGER DEFAULT 5`,
    `ALTER TABLE guild_settings ADD COLUMN giveawayMaxDuration INTEGER DEFAULT 10080`,
    `ALTER TABLE guild_settings ADD COLUMN giveawayMaxWinners INTEGER DEFAULT 10`,
    `ALTER TABLE guild_settings ADD COLUMN giveawayDmWinners INTEGER DEFAULT 1`,
    // Reaction Roles module
    `ALTER TABLE guild_settings ADD COLUMN enableReactionRoles INTEGER DEFAULT 0`,
    `ALTER TABLE guild_settings ADD COLUMN reactionRolesChannelId TEXT DEFAULT NULL`,
    // Leveling module
    `ALTER TABLE guild_settings ADD COLUMN enableLeveling INTEGER DEFAULT 0`,
    `ALTER TABLE guild_settings ADD COLUMN levelingXpPerMessage INTEGER DEFAULT 15`,
    `ALTER TABLE guild_settings ADD COLUMN levelingXpPerVoiceMinute INTEGER DEFAULT 5`,
    `ALTER TABLE guild_settings ADD COLUMN levelingXpCooldown INTEGER DEFAULT 60`,
    `ALTER TABLE guild_settings ADD COLUMN levelingAnnouncementChannelId TEXT DEFAULT NULL`,
    `ALTER TABLE guild_settings ADD COLUMN levelingAnnounceLevelUp INTEGER DEFAULT 1`,
    `ALTER TABLE guild_settings ADD COLUMN levelingStackRoles INTEGER DEFAULT 0`,
  ];

  for (const migration of migrations) {
    try {
      db.exec(migration);
    } catch {
      // Column already exists
    }
  }

  // Reaction Roles tables
  db.exec(`
    CREATE TABLE IF NOT EXISTS reaction_role_panels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      message_id TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT DEFAULT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_reaction_role_panels_guild
    ON reaction_role_panels(guild_id);

    CREATE TABLE IF NOT EXISTS reaction_roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      panel_id INTEGER NOT NULL,
      emoji TEXT NOT NULL,
      role_id TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (panel_id) REFERENCES reaction_role_panels(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_reaction_roles_panel
    ON reaction_roles(panel_id);
  `);

  // Leveling tables
  db.exec(`
    CREATE TABLE IF NOT EXISTS member_levels (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      xp INTEGER DEFAULT 0,
      level INTEGER DEFAULT 0,
      total_xp INTEGER DEFAULT 0,
      messages_count INTEGER DEFAULT 0,
      voice_minutes INTEGER DEFAULT 0,
      last_xp_gain TEXT DEFAULT NULL,
      PRIMARY KEY (guild_id, user_id)
    );

    CREATE INDEX IF NOT EXISTS idx_member_levels_guild
    ON member_levels(guild_id);

    CREATE INDEX IF NOT EXISTS idx_member_levels_xp
    ON member_levels(guild_id, total_xp DESC);

    CREATE TABLE IF NOT EXISTS level_roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      level INTEGER NOT NULL,
      role_id TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(guild_id, level)
    );

    CREATE INDEX IF NOT EXISTS idx_level_roles_guild
    ON level_roles(guild_id);
  `);

  // Inventory & Items tables
  db.exec(`
    CREATE TABLE IF NOT EXISTS item_definitions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      type TEXT NOT NULL,
      rarity TEXT DEFAULT 'common',
      price INTEGER NOT NULL,
      attack_bonus INTEGER DEFAULT 0,
      defense_bonus INTEGER DEFAULT 0,
      health_bonus INTEGER DEFAULT 0,
      crit_chance_bonus INTEGER DEFAULT 0,
      energy_restore INTEGER DEFAULT 0,
      mood_restore INTEGER DEFAULT 0,
      is_default INTEGER DEFAULT 0,
      enabled INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_item_definitions_guild
    ON item_definitions(guild_id, enabled);

    CREATE TABLE IF NOT EXISTS user_inventory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      item_id INTEGER NOT NULL,
      quantity INTEGER DEFAULT 1,
      equipped INTEGER DEFAULT 0,
      acquired_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (item_id) REFERENCES item_definitions(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_user_inventory_user
    ON user_inventory(guild_id, user_id);

    CREATE INDEX IF NOT EXISTS idx_user_inventory_equipped
    ON user_inventory(guild_id, user_id, equipped);

    -- Image Generation tables
    CREATE TABLE IF NOT EXISTS imagegen_usage (
      guildId TEXT NOT NULL,
      userId TEXT NOT NULL,
      generationsToday INTEGER DEFAULT 0,
      lastGenerationAt INTEGER DEFAULT 0,
      totalGenerations INTEGER DEFAULT 0,
      lastResetDate TEXT,
      PRIMARY KEY (guildId, userId)
    );

    CREATE TABLE IF NOT EXISTS imagegen_guild_stats (
      guildId TEXT PRIMARY KEY,
      generationsToday INTEGER DEFAULT 0,
      totalGenerations INTEGER DEFAULT 0,
      lastResetDate TEXT
    );
  `);

  // Add image generation settings columns
  const imageGenColumns = [
    { name: 'enableImageGen', sql: 'ALTER TABLE guild_settings ADD COLUMN enableImageGen INTEGER DEFAULT 0' },
    { name: 'imageGenProvider', sql: "ALTER TABLE guild_settings ADD COLUMN imageGenProvider TEXT DEFAULT 'gemini'" },
    { name: 'imageGenApiKey', sql: 'ALTER TABLE guild_settings ADD COLUMN imageGenApiKey TEXT DEFAULT NULL' },
    { name: 'imageGenAccountId', sql: 'ALTER TABLE guild_settings ADD COLUMN imageGenAccountId TEXT DEFAULT NULL' },
    { name: 'imageGenChannelId', sql: 'ALTER TABLE guild_settings ADD COLUMN imageGenChannelId TEXT DEFAULT NULL' },
    { name: 'imageGenUserDailyLimit', sql: 'ALTER TABLE guild_settings ADD COLUMN imageGenUserDailyLimit INTEGER DEFAULT 5' },
    { name: 'imageGenGuildDailyLimit', sql: 'ALTER TABLE guild_settings ADD COLUMN imageGenGuildDailyLimit INTEGER DEFAULT 50' },
    { name: 'imageGenGeminiMethod', sql: "ALTER TABLE guild_settings ADD COLUMN imageGenGeminiMethod TEXT DEFAULT 'api'" },
  ];

  for (const col of imageGenColumns) {
    try {
      db.exec(col.sql);
    } catch (e: any) {
      if (!e.message.includes('duplicate column')) throw e;
    }
  }

  // Add temp voice channels settings columns
  const tempVoiceColumns = [
    { name: 'enableTempVoice', sql: 'ALTER TABLE guild_settings ADD COLUMN enableTempVoice INTEGER DEFAULT 0' },
    { name: 'tempVoiceTriggerChannelId', sql: 'ALTER TABLE guild_settings ADD COLUMN tempVoiceTriggerChannelId TEXT DEFAULT NULL' },
    { name: 'tempVoiceCategoryId', sql: 'ALTER TABLE guild_settings ADD COLUMN tempVoiceCategoryId TEXT DEFAULT NULL' },
    { name: 'tempVoiceNameTemplate', sql: "ALTER TABLE guild_settings ADD COLUMN tempVoiceNameTemplate TEXT DEFAULT '🔊 {user}'" },
    { name: 'tempVoiceUserLimit', sql: 'ALTER TABLE guild_settings ADD COLUMN tempVoiceUserLimit INTEGER DEFAULT 0' },
    { name: 'tempVoiceControlChannelId', sql: 'ALTER TABLE guild_settings ADD COLUMN tempVoiceControlChannelId TEXT DEFAULT NULL' },
    { name: 'tempVoiceControlMessageId', sql: 'ALTER TABLE guild_settings ADD COLUMN tempVoiceControlMessageId TEXT DEFAULT NULL' },
  ];

  for (const col of tempVoiceColumns) {
    try {
      db.exec(col.sql);
    } catch (e: any) {
      if (!e.message.includes('duplicate column')) throw e;
    }
  }

  // Add Steam News module settings columns
  const steamNewsColumns = [
    { name: 'enableSteamNews', sql: 'ALTER TABLE guild_settings ADD COLUMN enableSteamNews INTEGER DEFAULT 0' },
    { name: 'steamNewsChannelId', sql: 'ALTER TABLE guild_settings ADD COLUMN steamNewsChannelId TEXT DEFAULT NULL' },
    { name: 'steamNewsGeminiKey', sql: 'ALTER TABLE guild_settings ADD COLUMN steamNewsGeminiKey TEXT DEFAULT NULL' },
    { name: 'steamNewsCheckInterval', sql: 'ALTER TABLE guild_settings ADD COLUMN steamNewsCheckInterval INTEGER DEFAULT 15' },
    { name: 'steamNewsMode', sql: "ALTER TABLE guild_settings ADD COLUMN steamNewsMode TEXT DEFAULT 'localized'" },
  ];

  for (const col of steamNewsColumns) {
    try {
      db.exec(col.sql);
    } catch (e: any) {
      if (!e.message.includes('duplicate column')) throw e;
    }
  }

  // Steam News processed table
  db.exec(`
    CREATE TABLE IF NOT EXISTS steam_news_processed (
      gid TEXT NOT NULL,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      title TEXT NOT NULL,
      processed_at INTEGER NOT NULL,
      PRIMARY KEY (gid, guild_id, channel_id)
    );

    CREATE INDEX IF NOT EXISTS idx_steam_news_gid
    ON steam_news_processed(gid);

    CREATE INDEX IF NOT EXISTS idx_steam_news_guild
    ON steam_news_processed(guild_id);
  `);

  // Add AI module settings columns
  const aiColumns = [
    { name: 'enableAI', sql: 'ALTER TABLE guild_settings ADD COLUMN enableAI INTEGER DEFAULT 0' },
    { name: 'aiProvider', sql: "ALTER TABLE guild_settings ADD COLUMN aiProvider TEXT DEFAULT 'cloudflare'" },
    { name: 'aiApiKey', sql: 'ALTER TABLE guild_settings ADD COLUMN aiApiKey TEXT DEFAULT NULL' },
    { name: 'aiAccountId', sql: 'ALTER TABLE guild_settings ADD COLUMN aiAccountId TEXT DEFAULT NULL' },
    { name: 'aiChannelId', sql: 'ALTER TABLE guild_settings ADD COLUMN aiChannelId TEXT DEFAULT NULL' },
    { name: 'aiAllowAllChannels', sql: 'ALTER TABLE guild_settings ADD COLUMN aiAllowAllChannels INTEGER DEFAULT 0' },
    { name: 'aiAllowDMs', sql: 'ALTER TABLE guild_settings ADD COLUMN aiAllowDMs INTEGER DEFAULT 0' },
    { name: 'aiDefaultTranslateLanguage', sql: "ALTER TABLE guild_settings ADD COLUMN aiDefaultTranslateLanguage TEXT DEFAULT 'ru'" },
  ];

  for (const col of aiColumns) {
    try {
      db.exec(col.sql);
    } catch (e: any) {
      if (!e.message.includes('duplicate column')) throw e;
    }
  }

  // Dynamic Roles module
  try {
    db.exec('ALTER TABLE guild_settings ADD COLUMN enableDynamicRoles INTEGER DEFAULT 0');
  } catch (e: any) {
    if (!e.message.includes('duplicate column')) throw e;
  }

  // Twitch Drops module settings columns
  const twitchDropsColumns = [
    { name: 'enableTwitchDrops', sql: 'ALTER TABLE guild_settings ADD COLUMN enableTwitchDrops INTEGER DEFAULT 0' },
    { name: 'twitchDropsChannelId', sql: 'ALTER TABLE guild_settings ADD COLUMN twitchDropsChannelId TEXT DEFAULT NULL' },
    { name: 'twitchDropsApiUrl', sql: "ALTER TABLE guild_settings ADD COLUMN twitchDropsApiUrl TEXT DEFAULT 'http://localhost:8080'" },
    { name: 'twitchDropsApiKey', sql: 'ALTER TABLE guild_settings ADD COLUMN twitchDropsApiKey TEXT DEFAULT NULL' },
    { name: 'twitchDropsCheckInterval', sql: 'ALTER TABLE guild_settings ADD COLUMN twitchDropsCheckInterval INTEGER DEFAULT 60' },
  ];

  for (const col of twitchDropsColumns) {
    try {
      db.exec(col.sql);
    } catch (e: any) {
      if (!e.message.includes('duplicate column')) throw e;
    }
  }

  // Twitch Drops posted campaigns tracking table
  db.exec(`
    CREATE TABLE IF NOT EXISTS twitch_drops_posted (
      campaign_id TEXT NOT NULL,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      campaign_name TEXT NOT NULL,
      game_name TEXT NOT NULL,
      posted_at INTEGER NOT NULL,
      PRIMARY KEY (campaign_id, guild_id, channel_id)
    );

    CREATE INDEX IF NOT EXISTS idx_twitch_drops_campaign
    ON twitch_drops_posted(campaign_id);

    CREATE INDEX IF NOT EXISTS idx_twitch_drops_guild
    ON twitch_drops_posted(guild_id);

    CREATE INDEX IF NOT EXISTS idx_twitch_drops_guild_channel
    ON twitch_drops_posted(guild_id, channel_id);
  `);

  // Blacklist table
  db.exec(`
    CREATE TABLE IF NOT EXISTS blacklist (
      guild_id TEXT PRIMARY KEY,
      reason TEXT DEFAULT '',
      added_at INTEGER NOT NULL
    );
  `);

  // Vertex AI Whitelist table
  db.exec(`
    CREATE TABLE IF NOT EXISTS vertex_whitelist (
      guild_id TEXT PRIMARY KEY,
      added_at INTEGER NOT NULL,
      added_by TEXT NOT NULL,
      note TEXT DEFAULT ''
    );
  `);

  // Event Notifications table
  db.exec(`
    CREATE TABLE IF NOT EXISTS event_notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guildId TEXT NOT NULL,
      eventType TEXT NOT NULL,
      eventName TEXT NOT NULL,
      channelId TEXT NOT NULL,
      roleId TEXT DEFAULT NULL,
      messageTemplate TEXT NOT NULL,
      schedule TEXT NOT NULL,
      enabled INTEGER DEFAULT 1,
      lastMessageId TEXT DEFAULT NULL,
      createdAt TEXT DEFAULT CURRENT_TIMESTAMP,
      updatedAt TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_event_notifications_guild
    ON event_notifications(guildId, enabled);

    CREATE INDEX IF NOT EXISTS idx_event_notifications_type
    ON event_notifications(eventType);
  `);

  // Add event notifications settings columns
  const eventNotificationsColumns = [
    { name: 'enableEventNotifications', sql: 'ALTER TABLE guild_settings ADD COLUMN enableEventNotifications INTEGER DEFAULT 0' },
    { name: 'eventNotificationsKeepOldMessages', sql: 'ALTER TABLE guild_settings ADD COLUMN eventNotificationsKeepOldMessages INTEGER DEFAULT 1' },
  ];

  for (const col of eventNotificationsColumns) {
    try {
      db.exec(col.sql);
    } catch (e: any) {
      if (!e.message.includes('duplicate column')) throw e;
    }
  }

  // Add lastTriggeredAt column to event_notifications
  try {
    db.exec('ALTER TABLE event_notifications ADD COLUMN lastTriggeredAt TEXT DEFAULT NULL');
  } catch (e: any) {
    if (!e.message.includes('duplicate column')) throw e;
  }

  // Add previousMessageIds column to store multiple old messages
  try {
    db.exec('ALTER TABLE event_notifications ADD COLUMN previousMessageIds TEXT DEFAULT "[]"');
  } catch (e: any) {
    if (!e.message.includes('duplicate column')) throw e;
  }

  // Add welcomeRoleId column to guild_settings
  try {
    db.exec('ALTER TABLE guild_settings ADD COLUMN welcomeRoleId TEXT DEFAULT NULL');
  } catch (e: any) {
    if (!e.message.includes('duplicate column')) throw e;
  }

  // Global bot settings table
  db.exec(`
    CREATE TABLE IF NOT EXISTS bot_global_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);

  // Monitored Steam Games per guild
  db.exec(`
    CREATE TABLE IF NOT EXISTS guild_steam_games (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      app_id INTEGER NOT NULL,
      game_name TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      is_active INTEGER DEFAULT 1,
      created_at INTEGER NOT NULL,
      UNIQUE(guild_id, app_id)
    );

    CREATE INDEX IF NOT EXISTS idx_guild_steam_games_guild
    ON guild_steam_games(guild_id);

    CREATE INDEX IF NOT EXISTS idx_guild_steam_games_app
    ON guild_steam_games(app_id);
  `);

  // Optional app_id column in steam_news_processed for multi-game tracking
  try {
    db.exec('ALTER TABLE steam_news_processed ADD COLUMN app_id INTEGER DEFAULT 2139460');
  } catch (e: any) {
    if (!e.message.includes('duplicate column')) throw e;
  }

  // steamNewsCustomized column to track whether guild customized their games list
  try {
    db.exec('ALTER TABLE guild_settings ADD COLUMN steamNewsCustomized INTEGER DEFAULT 0');
  } catch (e: any) {
    if (!e.message.includes('duplicate column')) throw e;
  }

  // steamNewsMode column to track localization vs original mode ('localized' | 'original')
  try {
    db.exec("ALTER TABLE guild_settings ADD COLUMN steamNewsMode TEXT DEFAULT 'localized'");
  } catch (e: any) {
    if (!e.message.includes('duplicate column')) throw e;
  }

  // One-time seamless migration for legacy production guilds (before per-guild customization existed):
  // Only runs ONCE and never re-adds Once Human for guilds that customized their games list.
  try {
    const steamLegacyMigrated = db
      .prepare(`SELECT value FROM bot_global_settings WHERE key = 'steam_news_once_human_migration_v1'`)
      .get() as { value: string } | undefined;
    if (!steamLegacyMigrated) {
      db.exec(`
        INSERT OR IGNORE INTO guild_steam_games (guild_id, app_id, game_name, channel_id, is_active, created_at)
        SELECT guildId, 2139460, 'Once Human', steamNewsChannelId, 1, strftime('%s', 'now') * 1000
        FROM guild_settings
        WHERE enableSteamNews = 1
          AND steamNewsChannelId IS NOT NULL
          AND COALESCE(steamNewsCustomized, 0) = 0;
      `);
      db.prepare(`
        INSERT INTO bot_global_settings (key, value, updated_at)
        VALUES ('steam_news_once_human_migration_v1', '1', ?)
        ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at
      `).run(Date.now());
    }
  } catch (e: any) {
    console.error('[MIGRATION] Error migrating existing Once Human channels to guild_steam_games:', e);
  }

  // Welcome leave toggle & image URLs + AI reply-to-message trigger
  const panelFeatureColumns = [
    { name: 'enableLeaveMessages', sql: 'ALTER TABLE guild_settings ADD COLUMN enableLeaveMessages INTEGER DEFAULT 1' },
    { name: 'welcomeImageUrl', sql: 'ALTER TABLE guild_settings ADD COLUMN welcomeImageUrl TEXT DEFAULT NULL' },
    { name: 'leaveImageUrl', sql: 'ALTER TABLE guild_settings ADD COLUMN leaveImageUrl TEXT DEFAULT NULL' },
    { name: 'aiAllowReplyTrigger', sql: 'ALTER TABLE guild_settings ADD COLUMN aiAllowReplyTrigger INTEGER DEFAULT 1' },
  ];

  for (const col of panelFeatureColumns) {
    try {
      db.exec(col.sql);
    } catch (e: any) {
      if (!e.message.includes('duplicate column')) throw e;
    }
  }

  // v1.5 Modules: Tickets, LFG, Stream & RSS Alerts, Birthdays & Profile Cards
  const v15ModuleColumns = [
    // Tickets / Support
    'ALTER TABLE guild_settings ADD COLUMN enableTickets INTEGER DEFAULT 0',
    "ALTER TABLE guild_settings ADD COLUMN ticketsMode TEXT DEFAULT 'thread'",
    'ALTER TABLE guild_settings ADD COLUMN ticketsPanelChannelId TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN ticketsPanelMessageId TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN ticketsCategoryId TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN ticketsLogChannelId TEXT DEFAULT NULL',
    "ALTER TABLE guild_settings ADD COLUMN ticketsSupportRoleIds TEXT DEFAULT '[]'",
    'ALTER TABLE guild_settings ADD COLUMN ticketsPanelTitle TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN ticketsPanelDescription TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN ticketsWelcomeMessage TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN ticketsMaxOpenPerUser INTEGER DEFAULT 1',
    'ALTER TABLE guild_settings ADD COLUMN ticketsCounter INTEGER DEFAULT 0',
    'ALTER TABLE guild_settings ADD COLUMN ticketsPanelButtonLabel TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN ticketsPanelButtonEmoji TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN ticketsPanelColor TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN ticketsChannelNameTemplate TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN ticketsAllowUserClose INTEGER DEFAULT 1',
    // LFG / Squad Signups
    'ALTER TABLE guild_settings ADD COLUMN enableLfg INTEGER DEFAULT 0',
    'ALTER TABLE guild_settings ADD COLUMN lfgChannelId TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN lfgPingRoleId TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN lfgDefaultMaxSlots INTEGER DEFAULT 4',
    'ALTER TABLE guild_settings ADD COLUMN lfgAllowMemberCreate INTEGER DEFAULT 1',
    'ALTER TABLE guild_settings ADD COLUMN lfgReminderMinutes INTEGER DEFAULT 15',
    "ALTER TABLE guild_settings ADD COLUMN lfgTimezone TEXT DEFAULT 'Europe/Berlin'",
    // Stream & Feed Alerts
    'ALTER TABLE guild_settings ADD COLUMN enableStreamAlerts INTEGER DEFAULT 0',
    'ALTER TABLE guild_settings ADD COLUMN streamAlertsChannelId TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN streamAlertsCheckInterval INTEGER DEFAULT 10',
    'ALTER TABLE guild_settings ADD COLUMN streamAlertsTwitchClientId TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN streamAlertsTwitchClientSecret TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN streamAlertsDefaultImageUrl TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN streamAlertsDeleteOnOffline INTEGER DEFAULT 0',
    "ALTER TABLE guild_settings ADD COLUMN welcomeLanguage TEXT DEFAULT 'auto'",
    "ALTER TABLE guild_settings ADD COLUMN leaderboardLanguage TEXT DEFAULT 'auto'",
    "ALTER TABLE guild_settings ADD COLUMN tempVoiceLanguage TEXT DEFAULT 'auto'",
    "ALTER TABLE guild_settings ADD COLUMN ticketsLanguage TEXT DEFAULT 'auto'",
    "ALTER TABLE guild_settings ADD COLUMN lfgLanguage TEXT DEFAULT 'auto'",
    "ALTER TABLE guild_settings ADD COLUMN streamAlertsLanguage TEXT DEFAULT 'auto'",
    "ALTER TABLE guild_settings ADD COLUMN birthdaysLanguage TEXT DEFAULT 'auto'",
    // Birthdays & Member Cards
    'ALTER TABLE guild_settings ADD COLUMN enableBirthdays INTEGER DEFAULT 0',
    'ALTER TABLE guild_settings ADD COLUMN birthdaysPanelChannelId TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN birthdaysPanelMessageId TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN birthdaysListMessageId TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN birthdaysAnnounceChannelId TEXT DEFAULT NULL',
    "ALTER TABLE guild_settings ADD COLUMN birthdaysPrivacyMode TEXT DEFAULT 'user_choice'",
    'ALTER TABLE guild_settings ADD COLUMN birthdaysGreetingMessage TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN birthdaysGreetingImageUrl TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN birthdaysRoleId TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN birthdaysRewardCoins INTEGER DEFAULT 0',
    "ALTER TABLE guild_settings ADD COLUMN birthdaysTimezone TEXT DEFAULT 'UTC'",
    'ALTER TABLE guild_settings ADD COLUMN birthdaysPanelTitle TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN birthdaysPanelDescription TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN birthdaysCalendarTitle TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN birthdaysGreetingTitle TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN birthdaysColor TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN birthdaysReminderDaysBefore INTEGER DEFAULT 0',
    'ALTER TABLE guild_settings ADD COLUMN birthdaysReminderTitle TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN birthdaysReminderMessage TEXT DEFAULT NULL',
  ];

  for (const sql of v15ModuleColumns) {
    try {
      db.exec(sql);
    } catch (e: any) {
      if (!e.message.includes('duplicate column')) throw e;
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      ticket_number INTEGER NOT NULL,
      channel_id TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'thread',
      creator_id TEXT NOT NULL,
      claimed_by TEXT DEFAULT NULL,
      topic TEXT NOT NULL DEFAULT 'Support',
      status TEXT NOT NULL DEFAULT 'open',
      close_reason TEXT DEFAULT NULL,
      transcript_url TEXT DEFAULT NULL,
      created_at INTEGER NOT NULL,
      closed_at INTEGER DEFAULT NULL,
      closed_by TEXT DEFAULT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_tickets_guild_status ON tickets(guild_id, status);
    CREATE INDEX IF NOT EXISTS idx_tickets_channel ON tickets(channel_id);

    CREATE TABLE IF NOT EXISTS lfg_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      message_id TEXT DEFAULT NULL,
      creator_id TEXT NOT NULL,
      title TEXT NOT NULL,
      game TEXT DEFAULT NULL,
      description TEXT DEFAULT NULL,
      activity_type TEXT NOT NULL DEFAULT 'raid',
      max_slots INTEGER NOT NULL DEFAULT 4,
      starts_at INTEGER DEFAULT NULL,
      roles_config TEXT DEFAULT NULL,
      image_url TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      reminder_sent INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lfg_events_guild_status ON lfg_events(guild_id, status);
    CREATE INDEX IF NOT EXISTS idx_lfg_events_message ON lfg_events(message_id);

    CREATE TABLE IF NOT EXISTS lfg_signups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL,
      user_id TEXT NOT NULL,
      role_key TEXT NOT NULL DEFAULT 'member',
      status TEXT NOT NULL DEFAULT 'joined',
      joined_at INTEGER NOT NULL,
      UNIQUE(event_id, user_id),
      FOREIGN KEY(event_id) REFERENCES lfg_events(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_lfg_signups_event ON lfg_signups(event_id);

    CREATE TABLE IF NOT EXISTS lfg_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      name TEXT NOT NULL,
      title TEXT NOT NULL,
      game TEXT DEFAULT NULL,
      description TEXT DEFAULT NULL,
      activity_type TEXT NOT NULL DEFAULT 'raid',
      channel_id TEXT DEFAULT NULL,
      max_slots INTEGER NOT NULL DEFAULT 4,
      roles_config TEXT DEFAULT NULL,
      default_time TEXT DEFAULT NULL,
      image_url TEXT DEFAULT NULL,
      created_by TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lfg_templates_guild ON lfg_templates(guild_id);
  `);

  for (const sql of [
    'ALTER TABLE lfg_events ADD COLUMN image_url TEXT DEFAULT NULL',
    'ALTER TABLE lfg_templates ADD COLUMN image_url TEXT DEFAULT NULL',
  ]) {
    try {
      db.exec(sql);
    } catch (e: any) {
      if (!e.message.includes('duplicate column')) throw e;
    }
  }

  db.exec(`

    CREATE TABLE IF NOT EXISTS stream_feeds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      source_id TEXT NOT NULL,
      display_name TEXT NOT NULL,
      channel_id TEXT DEFAULT NULL,
      mention_role_id TEXT DEFAULT NULL,
      custom_message TEXT DEFAULT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      last_item_id TEXT DEFAULT NULL,
      is_live INTEGER NOT NULL DEFAULT 0,
      last_checked_at INTEGER DEFAULT NULL,
      last_error TEXT DEFAULT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE(guild_id, platform, source_id)
    );
    CREATE INDEX IF NOT EXISTS idx_stream_feeds_guild ON stream_feeds(guild_id, enabled);

    CREATE TABLE IF NOT EXISTS stream_feed_seen (
      feed_id INTEGER NOT NULL,
      item_key TEXT NOT NULL,
      seen_at INTEGER NOT NULL,
      PRIMARY KEY(feed_id, item_key),
      FOREIGN KEY(feed_id) REFERENCES stream_feeds(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS guild_birthdays (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      month INTEGER NOT NULL,
      day INTEGER NOT NULL,
      year INTEGER DEFAULT NULL,
      zodiac TEXT NOT NULL,
      is_public INTEGER NOT NULL DEFAULT 1,
      last_celebrated_year INTEGER DEFAULT NULL,
      active_role_until INTEGER DEFAULT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY(guild_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_guild_birthdays_month_day ON guild_birthdays(month, day);

    CREATE TABLE IF NOT EXISTS member_profiles (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      in_game_name TEXT DEFAULT NULL,
      favorite_game TEXT DEFAULT NULL,
      timezone TEXT DEFAULT NULL,
      bio TEXT DEFAULT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY(guild_id, user_id)
    );
  `);

  const streamFeedColumns = [
    "ALTER TABLE stream_feeds ADD COLUMN image_mode TEXT NOT NULL DEFAULT 'auto'",
    'ALTER TABLE stream_feeds ADD COLUMN custom_image_url TEXT DEFAULT NULL',
    'ALTER TABLE stream_feeds ADD COLUMN last_message_id TEXT DEFAULT NULL',
    'ALTER TABLE stream_feeds ADD COLUMN last_message_channel_id TEXT DEFAULT NULL',
    "ALTER TABLE stream_feeds ADD COLUMN youtube_mode TEXT NOT NULL DEFAULT 'live'",
  ];
  for (const sql of streamFeedColumns) {
    try {
      db.exec(sql);
    } catch (e: any) {
      if (!e.message.includes('duplicate column')) throw e;
    }
  }

  const birthdayColumns = [
    'ALTER TABLE guild_birthdays ADD COLUMN last_reminded_year INTEGER DEFAULT NULL',
  ];
  for (const sql of birthdayColumns) {
    try {
      db.exec(sql);
    } catch (e: any) {
      if (!e.message.includes('duplicate column')) throw e;
    }
  }

  // Multi-game Twitch Drops monitoring per guild
  db.exec(`
    CREATE TABLE IF NOT EXISTS guild_twitch_drops_games (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      game_name TEXT NOT NULL COLLATE NOCASE,
      channel_id TEXT DEFAULT NULL,
      is_active INTEGER DEFAULT 1,
      created_at INTEGER NOT NULL,
      UNIQUE(guild_id, game_name)
    );

    CREATE INDEX IF NOT EXISTS idx_guild_twitch_drops_games_guild
    ON guild_twitch_drops_games(guild_id);
  `);

  try {
    db.exec('ALTER TABLE guild_settings ADD COLUMN twitchDropsCustomized INTEGER DEFAULT 0');
  } catch (e: any) {
    if (!e.message.includes('duplicate column')) throw e;
  }

  try {
    db.exec('ALTER TABLE guild_settings ADD COLUMN twitchDropsDeleteExpired INTEGER DEFAULT 0');
  } catch (e: any) {
    if (!e.message.includes('duplicate column')) throw e;
  }

  try {
    db.exec('ALTER TABLE guild_settings ADD COLUMN steamNewsUseAi INTEGER DEFAULT 1');
  } catch (e: any) {
    if (!e.message.includes('duplicate column')) throw e;
  }

  for (const colDef of [
    "steamNewsAiProvider TEXT DEFAULT 'gemini'",
    'steamNewsTokenHarborKey TEXT',
    "steamNewsTokenHarborModel TEXT DEFAULT 'deepseek-v4.1-flash:free'",
    'steamNewsCategories TEXT',
    'steamNewsDeletePrevious INTEGER DEFAULT 0',
    'aiModel TEXT',
    'aiMaxMediaSizeMb INTEGER DEFAULT 5',
  ]) {
    try {
      db.exec(`ALTER TABLE guild_settings ADD COLUMN ${colDef}`);
    } catch (e: any) {
      if (!e.message.includes('duplicate column')) throw e;
    }
  }

  // One-time migration for legacy guilds with Twitch Drops enabled (before multi-game customization)
  try {
    db.exec(`
      INSERT OR IGNORE INTO guild_twitch_drops_games (guild_id, game_name, channel_id, is_active, created_at)
      SELECT guildId, 'Once Human', NULL, 1, strftime('%s', 'now') * 1000
      FROM guild_settings
      WHERE enableTwitchDrops = 1
        AND twitchDropsChannelId IS NOT NULL
        AND COALESCE(twitchDropsCustomized, 0) = 0
        AND NOT EXISTS (
          SELECT 1 FROM guild_twitch_drops_games g WHERE g.guild_id = guild_settings.guildId
        );
    `);
  } catch (e: any) {
    console.error('[MIGRATION] Error migrating existing Once Human Twitch Drops guilds:', e);
  }

  // Migrate legacy per-guild Twitch Drops notifier credentials/interval to global bot_global_settings
  try {
    const existingGlobalKey = db.prepare(
      "SELECT value FROM bot_global_settings WHERE key = 'twitch_drops_api_key'"
    ).get() as { value: string } | undefined;

    if (!existingGlobalKey || !existingGlobalKey.value.trim()) {
      const donor = db.prepare(`
        SELECT twitchDropsApiUrl, twitchDropsApiKey, twitchDropsCheckInterval
        FROM guild_settings
        WHERE twitchDropsApiKey IS NOT NULL AND TRIM(twitchDropsApiKey) != ''
        ORDER BY enableTwitchDrops DESC, rowid DESC
        LIMIT 1
      `).get() as { twitchDropsApiUrl?: string; twitchDropsApiKey?: string; twitchDropsCheckInterval?: number } | undefined;

      if (donor && donor.twitchDropsApiKey) {
        const now = Date.now();
        const url = (donor.twitchDropsApiUrl ?? '').trim() || 'http://twitch-drops-notifier:7080';
        const interval = Math.min(1440, Math.max(5, Number(donor.twitchDropsCheckInterval) || 60));
        const stmt = db.prepare(`
          INSERT INTO bot_global_settings (key, value, updated_at)
          VALUES (?, ?, ?)
          ON CONFLICT(key) DO NOTHING
        `);
        stmt.run('twitch_drops_api_url', url, now);
        stmt.run('twitch_drops_api_key', donor.twitchDropsApiKey.trim(), now);
        stmt.run('twitch_drops_check_interval', String(interval), now);
      }
    }
  } catch (e: any) {
    console.error('[MIGRATION] Error migrating Twitch Drops notifier settings to global:', e);
  }

  // Support optional display_name and non-Discord members in guild_birthdays
  const birthdayManualColumns = [
    'ALTER TABLE guild_birthdays ADD COLUMN display_name TEXT DEFAULT NULL',
    'ALTER TABLE guild_birthdays ADD COLUMN is_discord_member INTEGER DEFAULT 1',
  ];
  for (const sql of birthdayManualColumns) {
    try {
      db.exec(sql);
    } catch (e: any) {
      if (!e.message.includes('duplicate column')) throw e;
    }
  }

  // Guild-level override that disables Discord Administrator permission and requires Bot Manager roles
  db.exec(`
    CREATE TABLE IF NOT EXISTS admin_override_guilds (
      guild_id TEXT PRIMARY KEY,
      added_at INTEGER NOT NULL,
      added_by TEXT NOT NULL,
      note TEXT DEFAULT ''
    );
  `);

  // ==================== ECONOMY & RPG EXTENSIONS ====================
  const economyWalletCols = [
    'ALTER TABLE economy_wallets ADD COLUMN daily_streak INTEGER DEFAULT 0',
    'ALTER TABLE economy_wallets ADD COLUMN last_bank_interest TEXT DEFAULT NULL',
    'ALTER TABLE economy_wallets ADD COLUMN last_hunt TEXT DEFAULT NULL',
    'ALTER TABLE economy_wallets ADD COLUMN rpg_xp INTEGER DEFAULT 0',
    'ALTER TABLE economy_wallets ADD COLUMN rpg_level INTEGER DEFAULT 1',
    'ALTER TABLE economy_wallets ADD COLUMN pve_wins INTEGER DEFAULT 0',
    'ALTER TABLE economy_wallets ADD COLUMN pve_losses INTEGER DEFAULT 0',
    'ALTER TABLE economy_wallets ADD COLUMN duel_wins INTEGER DEFAULT 0',
    'ALTER TABLE economy_wallets ADD COLUMN duel_losses INTEGER DEFAULT 0',
  ];
  for (const sql of economyWalletCols) {
    try {
      db.exec(sql);
    } catch (e: any) {
      if (!e.message.includes('duplicate column')) throw e;
    }
  }

  const economyGuildCols = [
    "ALTER TABLE guild_settings ADD COLUMN economyLanguage TEXT DEFAULT 'auto'",
    'ALTER TABLE guild_settings ADD COLUMN economyHubChannelId TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN economyHubMessageId TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN economyDropChannelId TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN economyLogChannelId TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN economyEnableBank INTEGER DEFAULT 1',
    'ALTER TABLE guild_settings ADD COLUMN economyEnableShop INTEGER DEFAULT 1',
    'ALTER TABLE guild_settings ADD COLUMN economyEnableRpg INTEGER DEFAULT 1',
    'ALTER TABLE guild_settings ADD COLUMN economyEnableCasino INTEGER DEFAULT 1',
    'ALTER TABLE guild_settings ADD COLUMN economyEnableDuels INTEGER DEFAULT 1',
    'ALTER TABLE guild_settings ADD COLUMN economyEnablePve INTEGER DEFAULT 1',
    'ALTER TABLE guild_settings ADD COLUMN economyEnableDrops INTEGER DEFAULT 0',
    'ALTER TABLE guild_settings ADD COLUMN economyDropIntervalMinutes INTEGER DEFAULT 180',
    'ALTER TABLE guild_settings ADD COLUMN economyDropMinCoins INTEGER DEFAULT 25',
    'ALTER TABLE guild_settings ADD COLUMN economyDropMaxCoins INTEGER DEFAULT 120',
    'ALTER TABLE guild_settings ADD COLUMN economyDropItemChance INTEGER DEFAULT 15',
    'ALTER TABLE guild_settings ADD COLUMN economyDailyStreakBonus INTEGER DEFAULT 10',
    'ALTER TABLE guild_settings ADD COLUMN economyDailyMaxStreakBonus INTEGER DEFAULT 100',
    'ALTER TABLE guild_settings ADD COLUMN economyHuntCooldownMinutes INTEGER DEFAULT 20',
    'ALTER TABLE guild_settings ADD COLUMN economyHuntEnergyCost INTEGER DEFAULT 15',
    'ALTER TABLE guild_settings ADD COLUMN economyHuntRewardMin INTEGER DEFAULT 20',
    'ALTER TABLE guild_settings ADD COLUMN economyHuntRewardMax INTEGER DEFAULT 80',
    'ALTER TABLE guild_settings ADD COLUMN economyHuntItemChance INTEGER DEFAULT 20',
    'ALTER TABLE guild_settings ADD COLUMN economyDuelMaxBet INTEGER DEFAULT 1000',
    'ALTER TABLE guild_settings ADD COLUMN economyBankInterestIntervalHours INTEGER DEFAULT 24',
    'ALTER TABLE guild_settings ADD COLUMN economyLastDropAt INTEGER DEFAULT 0',
    'ALTER TABLE guild_settings ADD COLUMN economyHubTitle TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN economyHubDescription TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN economyHubColor TEXT DEFAULT NULL',
  ];
  for (const sql of economyGuildCols) {
    try {
      db.exec(sql);
    } catch (e: any) {
      if (!e.message.includes('duplicate column')) throw e;
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS rpg_drops (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      reward_coins INTEGER NOT NULL,
      reward_item_id INTEGER DEFAULT NULL,
      claimed_by TEXT DEFAULT NULL,
      claimed_at INTEGER DEFAULT NULL,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_rpg_drops_guild ON rpg_drops(guild_id, claimed_by);
    CREATE INDEX IF NOT EXISTS idx_rpg_drops_message ON rpg_drops(message_id);
    CREATE INDEX IF NOT EXISTS idx_rpg_drops_expires ON rpg_drops(expires_at);
  `);

  // ==================== EXPANDED RPG SYSTEMS (v2) ====================
  const rpgWalletV2Cols = [
    'ALTER TABLE economy_wallets ADD COLUMN shards INTEGER DEFAULT 0',
    "ALTER TABLE economy_wallets ADD COLUMN rpg_class TEXT DEFAULT 'none'",
    'ALTER TABLE economy_wallets ADD COLUMN last_class_change INTEGER DEFAULT 0',
    'ALTER TABLE economy_wallets ADD COLUMN pet_key TEXT DEFAULT NULL',
    'ALTER TABLE economy_wallets ADD COLUMN pet_level INTEGER DEFAULT 1',
    'ALTER TABLE economy_wallets ADD COLUMN pet_xp INTEGER DEFAULT 0',
    'ALTER TABLE economy_wallets ADD COLUMN last_rob INTEGER DEFAULT 0',
    'ALTER TABLE economy_wallets ADD COLUMN rob_wins INTEGER DEFAULT 0',
    'ALTER TABLE economy_wallets ADD COLUMN rob_losses INTEGER DEFAULT 0',
    "ALTER TABLE economy_wallets ADD COLUMN rpg_gender TEXT DEFAULT 'male'",
    "ALTER TABLE economy_wallets ADD COLUMN rpg_avatar_mode TEXT DEFAULT 'discord'",
    'ALTER TABLE economy_wallets ADD COLUMN last_rest INTEGER DEFAULT 0',
  ];
  for (const sql of rpgWalletV2Cols) {
    try {
      db.exec(sql);
    } catch (e: any) {
      if (!e.message.includes('duplicate column')) throw e;
    }
  }

  try {
    db.exec('ALTER TABLE user_inventory ADD COLUMN upgrade_level INTEGER DEFAULT 0');
  } catch (e: any) {
    if (!e.message.includes('duplicate column')) throw e;
  }

  try {
    db.exec('ALTER TABLE user_inventory ADD COLUMN equip_slot TEXT DEFAULT NULL');
  } catch (e: any) {
    if (!e.message.includes('duplicate column')) throw e;
  }

  const rpgGuildV2Cols = [
    'ALTER TABLE guild_settings ADD COLUMN economyEnableQuests INTEGER DEFAULT 1',
    'ALTER TABLE guild_settings ADD COLUMN economyQuestRewardMult REAL DEFAULT 1.0',
    'ALTER TABLE guild_settings ADD COLUMN economyEnableCrafting INTEGER DEFAULT 1',
    'ALTER TABLE guild_settings ADD COLUMN economyUpgradeMaxLevel INTEGER DEFAULT 5',
    'ALTER TABLE guild_settings ADD COLUMN economyUpgradeSuccessRate INTEGER DEFAULT 75',
    'ALTER TABLE guild_settings ADD COLUMN economyUpgradeBaseCost INTEGER DEFAULT 75',
    'ALTER TABLE guild_settings ADD COLUMN economySalvageCoinPct INTEGER DEFAULT 35',
    'ALTER TABLE guild_settings ADD COLUMN economyEnableMarket INTEGER DEFAULT 1',
    'ALTER TABLE guild_settings ADD COLUMN economyMarketMaxListings INTEGER DEFAULT 5',
    'ALTER TABLE guild_settings ADD COLUMN economyMarketTtlHours INTEGER DEFAULT 72',
    'ALTER TABLE guild_settings ADD COLUMN economyEnableBoss INTEGER DEFAULT 1',
    'ALTER TABLE guild_settings ADD COLUMN economyBossChannelId TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN economyBossIntervalHours INTEGER DEFAULT 24',
    'ALTER TABLE guild_settings ADD COLUMN economyBossBaseHp INTEGER DEFAULT 1200',
    'ALTER TABLE guild_settings ADD COLUMN economyBossRewardPool INTEGER DEFAULT 1500',
    'ALTER TABLE guild_settings ADD COLUMN economyBossHitCooldownSec INTEGER DEFAULT 30',
    'ALTER TABLE guild_settings ADD COLUMN economyBossEnergyCost INTEGER DEFAULT 10',
    'ALTER TABLE guild_settings ADD COLUMN economyLastBossAt INTEGER DEFAULT 0',
    'ALTER TABLE guild_settings ADD COLUMN economyEnableClans INTEGER DEFAULT 1',
    'ALTER TABLE guild_settings ADD COLUMN economyClanCreateCost INTEGER DEFAULT 1000',
    'ALTER TABLE guild_settings ADD COLUMN economyClanMaxMembers INTEGER DEFAULT 20',
    'ALTER TABLE guild_settings ADD COLUMN economyClanMaxLevel INTEGER DEFAULT 5',
    'ALTER TABLE guild_settings ADD COLUMN economyEnableClasses INTEGER DEFAULT 1',
    'ALTER TABLE guild_settings ADD COLUMN economyClassSwitchCost INTEGER DEFAULT 200',
    'ALTER TABLE guild_settings ADD COLUMN economyEnablePets INTEGER DEFAULT 1',
    'ALTER TABLE guild_settings ADD COLUMN economyPetUnlockCost INTEGER DEFAULT 500',
    'ALTER TABLE guild_settings ADD COLUMN economyEnableRob INTEGER DEFAULT 1',
    'ALTER TABLE guild_settings ADD COLUMN economyRobSuccessChance INTEGER DEFAULT 40',
    'ALTER TABLE guild_settings ADD COLUMN economyRobMaxStealPct INTEGER DEFAULT 20',
    'ALTER TABLE guild_settings ADD COLUMN economyRobFinePct INTEGER DEFAULT 15',
    'ALTER TABLE guild_settings ADD COLUMN economyRobCooldownMinutes INTEGER DEFAULT 60',
    'ALTER TABLE guild_settings ADD COLUMN economyRobMinTargetCash INTEGER DEFAULT 100',
    'ALTER TABLE guild_settings ADD COLUMN economyCoinsPerMessage INTEGER DEFAULT 0',
    'ALTER TABLE guild_settings ADD COLUMN economyMessageCooldownSec INTEGER DEFAULT 60',
    'ALTER TABLE guild_settings ADD COLUMN economyCoinsPerVoiceMin INTEGER DEFAULT 0',
    'ALTER TABLE guild_settings ADD COLUMN economySeasonNumber INTEGER DEFAULT 1',
    'ALTER TABLE guild_settings ADD COLUMN economySeasonRole1Id TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN economySeasonRole2Id TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN economySeasonRole3Id TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN economyEnableEncounters INTEGER DEFAULT 1',
    'ALTER TABLE guild_settings ADD COLUMN economyPassiveEnergyRegenEnabled INTEGER DEFAULT 1',
    'ALTER TABLE guild_settings ADD COLUMN economyPassiveEnergyRegenHoursToFull INTEGER DEFAULT 72',
    'ALTER TABLE guild_settings ADD COLUMN economyLastEnergyRegenAt INTEGER DEFAULT 0',
    'ALTER TABLE guild_settings ADD COLUMN economyRestEnabled INTEGER DEFAULT 1',
    'ALTER TABLE guild_settings ADD COLUMN economyRestEnergy INTEGER DEFAULT 25',
    'ALTER TABLE guild_settings ADD COLUMN economyRestCooldownMinutes INTEGER DEFAULT 180',
    'ALTER TABLE guild_settings ADD COLUMN economyDailyEnergyBonus INTEGER DEFAULT 20',
    'ALTER TABLE guild_settings ADD COLUMN economyQuestEnergyBonus INTEGER DEFAULT 10',
    'ALTER TABLE guild_settings ADD COLUMN economyCraftPotionShardCost INTEGER DEFAULT 12',
    'ALTER TABLE guild_settings ADD COLUMN economyDuelDmNotifications INTEGER DEFAULT 0',
    'ALTER TABLE guild_settings ADD COLUMN economyMpDeleteExpired INTEGER DEFAULT 0',
    'ALTER TABLE guild_settings ADD COLUMN economyDropDeleteExpired INTEGER DEFAULT 1',
    "ALTER TABLE guild_settings ADD COLUMN economyTimezone TEXT DEFAULT 'Europe/Berlin'",
    "ALTER TABLE guild_settings ADD COLUMN economyBossSpawnMode TEXT DEFAULT 'interval'",
    'ALTER TABLE guild_settings ADD COLUMN economyBossWindowStartHour INTEGER DEFAULT 10',
    'ALTER TABLE guild_settings ADD COLUMN economyBossWindowEndHour INTEGER DEFAULT 22',
    "ALTER TABLE guild_settings ADD COLUMN economyBossFixedTimes TEXT DEFAULT '[]'",
    'ALTER TABLE guild_settings ADD COLUMN economyBossNextSpawnAt INTEGER DEFAULT 0',
    'ALTER TABLE guild_settings ADD COLUMN economyBossLastSlotKey TEXT DEFAULT NULL',
  ];
  for (const sql of rpgGuildV2Cols) {
    try {
      db.exec(sql);
    } catch (e: any) {
      if (!e.message.includes('duplicate column')) throw e;
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS rpg_daily_quests (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      quest_date TEXT NOT NULL,
      quest_key TEXT NOT NULL,
      target INTEGER NOT NULL,
      progress INTEGER DEFAULT 0,
      reward_coins INTEGER NOT NULL,
      reward_xp INTEGER NOT NULL,
      claimed INTEGER DEFAULT 0,
      PRIMARY KEY (guild_id, user_id, quest_date, quest_key)
    );

    CREATE TABLE IF NOT EXISTS rpg_market_listings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      item_id INTEGER NOT NULL,
      upgrade_level INTEGER DEFAULT 0,
      price INTEGER NOT NULL,
      status TEXT DEFAULT 'active',
      buyer_id TEXT DEFAULT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rpg_market_guild ON rpg_market_listings(guild_id, status);

    CREATE TABLE IF NOT EXISTS rpg_raid_bosses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      name TEXT NOT NULL,
      max_hp INTEGER NOT NULL,
      current_hp INTEGER NOT NULL,
      reward_pool INTEGER NOT NULL,
      status TEXT DEFAULT 'active',
      spawned_at INTEGER NOT NULL,
      ends_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rpg_boss_guild ON rpg_raid_bosses(guild_id, status);

    CREATE TABLE IF NOT EXISTS rpg_raid_damage (
      boss_id INTEGER NOT NULL,
      user_id TEXT NOT NULL,
      damage INTEGER DEFAULT 0,
      hits INTEGER DEFAULT 0,
      last_hit_at INTEGER DEFAULT 0,
      PRIMARY KEY (boss_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS rpg_clans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      name TEXT NOT NULL COLLATE NOCASE,
      owner_id TEXT NOT NULL,
      treasury INTEGER DEFAULT 0,
      level INTEGER DEFAULT 1,
      hunt_bonus_pct INTEGER DEFAULT 5,
      created_at INTEGER NOT NULL,
      UNIQUE(guild_id, name)
    );

    CREATE TABLE IF NOT EXISTS rpg_clan_members (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      clan_id INTEGER NOT NULL,
      role TEXT DEFAULT 'member',
      donated INTEGER DEFAULT 0,
      joined_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_rpg_clan_members_clan ON rpg_clan_members(clan_id);

    CREATE TABLE IF NOT EXISTS rpg_user_achievements (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      achievement_id TEXT NOT NULL,
      unlocked_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, user_id, achievement_id)
    );

    CREATE TABLE IF NOT EXISTS rpg_seasons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      season_number INTEGER NOT NULL,
      started_at INTEGER NOT NULL,
      ended_at INTEGER NOT NULL,
      winners_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rpg_seasons_guild ON rpg_seasons(guild_id);

    CREATE TABLE IF NOT EXISTS rpg_duels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      challenger_id TEXT NOT NULL,
      opponent_id TEXT NOT NULL,
      bet_coins INTEGER DEFAULT 0,
      bet_energy INTEGER NOT NULL,
      status TEXT DEFAULT 'pending',
      winner_id TEXT DEFAULT NULL,
      loser_id TEXT DEFAULT NULL,
      energy_won INTEGER DEFAULT 0,
      energy_lost INTEGER DEFAULT 0,
      crit INTEGER DEFAULT 0,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      resolved_at INTEGER DEFAULT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rpg_duels_guild ON rpg_duels(guild_id, status, expires_at);

    CREATE TABLE IF NOT EXISTS rpg_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      actor_id TEXT DEFAULT NULL,
      target_id TEXT DEFAULT NULL,
      summary TEXT NOT NULL,
      meta_json TEXT DEFAULT '{}',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rpg_events_guild_time ON rpg_events(guild_id, id DESC);
  `);

  migrateRpgNineSlots(db);
  migrateRpgV2Integrity(db);
}

/**
 * RPG v2 Integrity Migration:
 * - Quiet-mode quest toggle & factual season start timestamp on guild_settings
 * - Season metadata (started_at_known, reset_options_json, prize_status, prize_results_json, created_by)
 * - Raid boss ended_at & message_sync_failed tracking
 * - Partial unique index enforcing at most ONE active raid boss per guild
 * - Unique index on (guild_id, season_number) when no legacy duplicates exist
 */
function migrateRpgV2Integrity(db: ReturnType<typeof getDb>): void {
  const cols = [
    'ALTER TABLE guild_settings ADD COLUMN economyQuestQuietMode INTEGER DEFAULT 0',
    'ALTER TABLE guild_settings ADD COLUMN economySeasonStartedAt INTEGER DEFAULT NULL',
    'ALTER TABLE rpg_seasons ADD COLUMN started_at_known INTEGER DEFAULT 0',
    "ALTER TABLE rpg_seasons ADD COLUMN reset_options_json TEXT DEFAULT '{}'",
    "ALTER TABLE rpg_seasons ADD COLUMN prize_status TEXT DEFAULT 'none'",
    "ALTER TABLE rpg_seasons ADD COLUMN prize_results_json TEXT DEFAULT '[]'",
    'ALTER TABLE rpg_seasons ADD COLUMN created_by TEXT DEFAULT NULL',
    'ALTER TABLE rpg_raid_bosses ADD COLUMN ended_at INTEGER DEFAULT NULL',
    'ALTER TABLE rpg_raid_bosses ADD COLUMN message_sync_failed INTEGER DEFAULT 0',
    'ALTER TABLE rpg_raid_bosses ADD COLUMN discord_close_synced INTEGER DEFAULT 0',
    'ALTER TABLE rpg_duels ADD COLUMN battle_log_json TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN economyBankCooldownMinutes INTEGER DEFAULT 0',
    'ALTER TABLE guild_settings ADD COLUMN economyBankDailyLimit INTEGER DEFAULT 0',
    'ALTER TABLE guild_settings ADD COLUMN economyBankWithdrawFeePct INTEGER DEFAULT 0',
    'ALTER TABLE guild_settings ADD COLUMN economyVoiceEnergyRegenEnabled INTEGER DEFAULT 1',
    'ALTER TABLE guild_settings ADD COLUMN economyVoiceEnergyPerMinute REAL DEFAULT 1.5',
    'ALTER TABLE guild_settings ADD COLUMN economyChallengeChannelId TEXT DEFAULT NULL',
    'ALTER TABLE guild_settings ADD COLUMN economyEnableContracts INTEGER DEFAULT 1',
    'ALTER TABLE guild_settings ADD COLUMN economyDiscordCardUi INTEGER DEFAULT 1',
    "ALTER TABLE economy_wallets ADD COLUMN discord_ui_mode TEXT DEFAULT 'default'",
    'ALTER TABLE economy_wallets ADD COLUMN last_bank_op_at INTEGER DEFAULT 0',
    'ALTER TABLE economy_wallets ADD COLUMN bank_ops_today INTEGER DEFAULT 0',
    "ALTER TABLE economy_wallets ADD COLUMN bank_ops_day TEXT DEFAULT ''",
  ];
  for (const sql of cols) {
    try {
      db.exec(sql);
    } catch (e: any) {
      if (!e.message.includes('duplicate column')) throw e;
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS economy_role_purchases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      shop_item_id INTEGER NOT NULL,
      role_id TEXT DEFAULT NULL,
      item_name TEXT NOT NULL,
      price INTEGER NOT NULL,
      from_cash INTEGER NOT NULL DEFAULT 0,
      from_bank INTEGER NOT NULL DEFAULT 0,
      stock_decremented INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending_role',
      idempotency_key TEXT DEFAULT NULL,
      last_error TEXT DEFAULT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_role_purchases_idem
      ON economy_role_purchases(guild_id, user_id, idempotency_key)
      WHERE idempotency_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_role_purchases_pending
      ON economy_role_purchases(guild_id, user_id, shop_item_id, status);

    CREATE TABLE IF NOT EXISTS rpg_mp_games (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      game_type TEXT NOT NULL,
      challenger_id TEXT NOT NULL,
      opponent_id TEXT NOT NULL,
      bet_coins INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      turn_user_id TEXT DEFAULT NULL,
      winner_id TEXT DEFAULT NULL,
      state_json TEXT NOT NULL DEFAULT '{}',
      discord_channel_id TEXT DEFAULT NULL,
      discord_message_id TEXT DEFAULT NULL,
      discord_sync_attempts INTEGER NOT NULL DEFAULT 0,
      discord_sync_next_retry_at INTEGER DEFAULT NULL,
      discord_sync_last_error TEXT DEFAULT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rpg_mp_games_guild_status ON rpg_mp_games(guild_id, status);
    CREATE INDEX IF NOT EXISTS idx_rpg_mp_games_players ON rpg_mp_games(guild_id, challenger_id, opponent_id);
    CREATE TABLE IF NOT EXISTS rpg_user_pets (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      pet_key TEXT NOT NULL,
      level INTEGER NOT NULL DEFAULT 1,
      xp INTEGER NOT NULL DEFAULT 0,
      acquired_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, user_id, pet_key)
    );
    CREATE TABLE IF NOT EXISTS rpg_contract_progress (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      elite_unlocked_at INTEGER DEFAULT NULL,
      tokens INTEGER NOT NULL DEFAULT 0,
      tier1_reward_claimed TEXT DEFAULT NULL,
      tier2_reward_claimed TEXT DEFAULT NULL,
      tier3_reward_claimed TEXT DEFAULT NULL,
      challenge_cleared_at INTEGER DEFAULT NULL,
      updated_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (guild_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS rpg_contract_targets (
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      target_id TEXT NOT NULL,
      wins INTEGER NOT NULL DEFAULT 0,
      losses INTEGER NOT NULL DEFAULT 0,
      scout_treasures INTEGER NOT NULL DEFAULT 0,
      first_cleared_at INTEGER DEFAULT NULL,
      last_attempt_at INTEGER DEFAULT NULL,
      PRIMARY KEY (guild_id, user_id, target_id)
    );
    CREATE TABLE IF NOT EXISTS rpg_contract_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      target_id TEXT NOT NULL,
      approach TEXT NOT NULL,
      energy_spent INTEGER NOT NULL,
      won INTEGER NOT NULL,
      scout_treasure_found INTEGER NOT NULL DEFAULT 0,
      coins_earned INTEGER NOT NULL DEFAULT 0,
      tokens_earned INTEGER NOT NULL DEFAULT 0,
      xp_earned INTEGER NOT NULL DEFAULT 0,
      result_json TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_rpg_contract_attempts_idem
      ON rpg_contract_attempts(guild_id, user_id, idempotency_key);
  `);

  // Backfill each player's current active pet into the persistent collection (idempotent)
  db.prepare(`
    INSERT OR IGNORE INTO rpg_user_pets (guild_id, user_id, pet_key, level, xp, acquired_at)
    SELECT guild_id, user_id, pet_key, MAX(1, COALESCE(pet_level, 1)), COALESCE(pet_xp, 0), ?
    FROM economy_wallets
    WHERE pet_key IS NOT NULL AND pet_key != ''
  `).run(Date.now());

  const mpSyncCols = [
    'ALTER TABLE rpg_mp_games ADD COLUMN discord_sync_attempts INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE rpg_mp_games ADD COLUMN discord_sync_next_retry_at INTEGER DEFAULT NULL',
    'ALTER TABLE rpg_mp_games ADD COLUMN discord_sync_last_error TEXT DEFAULT NULL',
    'ALTER TABLE rpg_duels ADD COLUMN external_id TEXT DEFAULT NULL',
    'ALTER TABLE rpg_events ADD COLUMN external_id TEXT DEFAULT NULL',
    'ALTER TABLE rpg_events ADD COLUMN needs_discord_publish INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE rpg_events ADD COLUMN discord_published_at INTEGER DEFAULT NULL',
  ];
  for (const sql of mpSyncCols) {
    try {
      db.exec(sql);
    } catch (e: any) {
      if (!e.message.includes('duplicate column')) throw e;
    }
  }

  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_rpg_duels_external_id
      ON rpg_duels(guild_id, external_id)
      WHERE external_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_rpg_events_external_id
      ON rpg_events(guild_id, external_id)
      WHERE external_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_rpg_events_pending_publish
      ON rpg_events(needs_discord_publish, id)
      WHERE needs_discord_publish = 1 AND discord_published_at IS NULL;
  `);

  try {
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_role_purchases_one_pending_per_role
        ON economy_role_purchases(guild_id, user_id, role_id)
        WHERE status = 'pending_role' AND role_id IS NOT NULL;
    `);
  } catch {
    // Never delete legacy pending purchases during startup migration
  }

  // Deduplicate any legacy concurrent active bosses (keep newest active per guild, expire older ones)
  const now = Date.now();
  db.prepare(`
    UPDATE rpg_raid_bosses
    SET status = 'expired', ended_at = COALESCE(ended_at, ?)
    WHERE status = 'active'
      AND id NOT IN (
        SELECT MAX(id) FROM rpg_raid_bosses WHERE status = 'active' GROUP BY guild_id
      )
  `).run(now);

  // Also expire any already-past-due active bosses during migration
  db.prepare(`
    UPDATE rpg_raid_bosses
    SET status = 'expired', ended_at = COALESCE(ended_at, ?)
    WHERE status = 'active' AND ends_at <= ?
  `).run(now, now);

  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_rpg_boss_one_active
    ON rpg_raid_bosses(guild_id)
    WHERE status = 'active'
  `);

  // Add unique constraint on (guild_id, season_number) if no legacy duplicates exist
  const dupSeasons = db.prepare(`
    SELECT 1 FROM rpg_seasons GROUP BY guild_id, season_number HAVING COUNT(*) > 1 LIMIT 1
  `).get();
  if (!dupSeasons) {
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_rpg_seasons_unique
      ON rpg_seasons(guild_id, season_number)
    `);
  }

  // Desktop Discord device-code login for rpg.murr.li (stores only SHA-256 hashes of codes/secrets)
  db.exec(`
    CREATE TABLE IF NOT EXISTS rpg_device_auth_requests (
      id TEXT PRIMARY KEY,
      code_hash TEXT NOT NULL,
      request_secret_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      pending_user_id TEXT DEFAULT NULL,
      pending_username TEXT DEFAULT NULL,
      pending_global_name TEXT DEFAULT NULL,
      pending_avatar TEXT DEFAULT NULL,
      confirm_nonce TEXT DEFAULT NULL,
      approved_user_id TEXT DEFAULT NULL,
      approved_username TEXT DEFAULT NULL,
      approved_global_name TEXT DEFAULT NULL,
      approved_avatar TEXT DEFAULT NULL,
      deny_reason TEXT DEFAULT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      approved_at INTEGER DEFAULT NULL,
      consumed_at INTEGER DEFAULT NULL,
      cancelled_at INTEGER DEFAULT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rpg_device_auth_code_hash
      ON rpg_device_auth_requests(code_hash, status);
    CREATE INDEX IF NOT EXISTS idx_rpg_device_auth_expires
      ON rpg_device_auth_requests(expires_at);

    CREATE TABLE IF NOT EXISTS rpg_device_auth_rate_limits (
      bucket_key TEXT PRIMARY KEY,
      hits INTEGER NOT NULL,
      reset_at INTEGER NOT NULL
    );
  `);

  runRpgUpdatesV2Migrations(db);

  // Global per-guild timezone (replaces separate RPG / LFG / Birthdays timezones)
  try {
    db.exec("ALTER TABLE guild_settings ADD COLUMN timezone TEXT DEFAULT 'Europe/Berlin'");
  } catch (e: any) {
    if (!e?.message?.includes('duplicate column')) console.warn('Migration guild_settings.timezone:', e?.message);
  }
  const tzMigrated = db
    .prepare(`SELECT value FROM bot_global_settings WHERE key = 'guild_timezone_migration_v1'`)
    .get() as { value: string } | undefined;
  if (!tzMigrated) {
    const guilds = db
      .prepare(`SELECT guildId, economyTimezone, lfgTimezone, birthdaysTimezone FROM guild_settings`)
      .all() as Array<{
        guildId: string;
        economyTimezone?: string | null;
        lfgTimezone?: string | null;
        birthdaysTimezone?: string | null;
      }>;
    const updateTz = db.prepare(`UPDATE guild_settings SET timezone = ? WHERE guildId = ?`);
    const backfill = db.transaction(() => {
      for (const g of guilds) {
        const econ = (g.economyTimezone ?? '').trim();
        const bday = (g.birthdaysTimezone ?? '').trim();
        const lfg = (g.lfgTimezone ?? '').trim();
        let chosen = 'Europe/Berlin';
        if (econ && econ !== 'Europe/Berlin') {
          chosen = econ;
        } else if (bday && bday !== 'UTC' && bday !== 'Europe/Berlin') {
          chosen = bday;
        } else if (lfg && lfg !== 'Europe/Berlin') {
          chosen = lfg;
        }
        updateTz.run(chosen, g.guildId);
      }
      db.prepare(`
        INSERT INTO bot_global_settings (key, value, updated_at)
        VALUES ('guild_timezone_migration_v1', '1', ?)
        ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at
      `).run(Date.now());
    });
    backfill();
  }

  // Class weapons & configurable loot balance tables
  const classWeaponCols = [
    `ALTER TABLE item_definitions ADD COLUMN required_class TEXT DEFAULT NULL`,
    `ALTER TABLE item_definitions ADD COLUMN weapon_perk TEXT DEFAULT NULL`,
    `ALTER TABLE guild_settings ADD COLUMN economyBossClassWeaponEnabled INTEGER DEFAULT 1`,
    `ALTER TABLE guild_settings ADD COLUMN economyBossClassWeaponChance INTEGER DEFAULT 8`,
    `ALTER TABLE guild_settings ADD COLUMN economyBossClassWeaponMode TEXT DEFAULT 'top_n_random'`,
    `ALTER TABLE guild_settings ADD COLUMN economyBossClassWeaponTopN INTEGER DEFAULT 3`,
    `ALTER TABLE guild_settings ADD COLUMN economyBossClassWeaponMinDmgPct INTEGER DEFAULT 5`,
    `ALTER TABLE guild_settings ADD COLUMN economyBossLootTopN INTEGER DEFAULT 3`,
    `ALTER TABLE guild_settings ADD COLUMN economyBossLootChance INTEGER DEFAULT 100`,
    `ALTER TABLE guild_settings ADD COLUMN economyBossLootTier TEXT DEFAULT 'hard'`,
    `ALTER TABLE guild_settings ADD COLUMN economyLootWeightsJson TEXT DEFAULT NULL`,
  ];
  for (const sql of classWeaponCols) {
    try {
      db.exec(sql);
    } catch (e: any) {
      if (!e?.message?.includes('duplicate column')) console.warn('Migration class weapons:', e?.message);
    }
  }
  try {
    seedDefaultClassWeapons(db);
  } catch (e: any) {
    console.warn('Migration seed class weapons:', e?.message);
  }

  // Global module access control (public by default, optional allowlist per module)
  db.exec(`
    CREATE TABLE IF NOT EXISTS module_access_settings (
      module_key TEXT PRIMARY KEY,
      is_public INTEGER NOT NULL DEFAULT 1,
      updated_at INTEGER NOT NULL,
      updated_by TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS module_access_allowlist (
      module_key TEXT NOT NULL,
      guild_id TEXT NOT NULL,
      added_at INTEGER NOT NULL,
      added_by TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (module_key, guild_id)
    );
    CREATE INDEX IF NOT EXISTS idx_module_access_allowlist_guild
      ON module_access_allowlist(guild_id);

    CREATE TABLE IF NOT EXISTS ai_digest_sources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      source_id TEXT NOT NULL,
      display_name TEXT NOT NULL,
      channel_id TEXT DEFAULT NULL,
      mention_role_id TEXT DEFAULT NULL,
      language TEXT NOT NULL DEFAULT 'auto',
      topic_prompt TEXT DEFAULT NULL,
      include_keywords TEXT DEFAULT NULL,
      exclude_keywords TEXT DEFAULT NULL,
      max_input_chars INTEGER DEFAULT NULL,
      max_output_words INTEGER DEFAULT NULL,
      max_video_duration_minutes INTEGER DEFAULT NULL,
      min_age_minutes INTEGER DEFAULT NULL,
      post_mode TEXT DEFAULT NULL,
      delete_previous INTEGER DEFAULT NULL,
      emoji_mode TEXT DEFAULT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      last_item_id TEXT DEFAULT NULL,
      last_message_id TEXT DEFAULT NULL,
      last_message_channel_id TEXT DEFAULT NULL,
      last_checked_at INTEGER DEFAULT NULL,
      last_error TEXT DEFAULT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE(guild_id, platform, source_id)
    );
    CREATE INDEX IF NOT EXISTS idx_ai_digest_sources_guild
      ON ai_digest_sources(guild_id, enabled);

    CREATE TABLE IF NOT EXISTS ai_digest_seen_items (
      source_id INTEGER NOT NULL,
      item_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'posted',
      seen_at INTEGER NOT NULL,
      PRIMARY KEY (source_id, item_id),
      FOREIGN KEY (source_id) REFERENCES ai_digest_sources(id) ON DELETE CASCADE
    );
  `);

  // One-time migration: make ai_digest_sources override columns nullable so NULL inherits guild defaults
  try {
    const cols = db.prepare(`PRAGMA table_info(ai_digest_sources)`).all() as Array<{ name: string; notnull: number }>;
    const maxInputCol = cols.find(c => c.name === 'max_input_chars');
    if (maxInputCol && maxInputCol.notnull === 1) {
      const migrateNullable = db.transaction(() => {
        db.exec(`PRAGMA foreign_keys = OFF;`);
        db.exec(`
          CREATE TABLE ai_digest_sources_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            guild_id TEXT NOT NULL,
            platform TEXT NOT NULL,
            source_id TEXT NOT NULL,
            display_name TEXT NOT NULL,
            channel_id TEXT DEFAULT NULL,
            mention_role_id TEXT DEFAULT NULL,
            language TEXT NOT NULL DEFAULT 'auto',
            topic_prompt TEXT DEFAULT NULL,
            include_keywords TEXT DEFAULT NULL,
            exclude_keywords TEXT DEFAULT NULL,
            max_input_chars INTEGER DEFAULT NULL,
            max_output_words INTEGER DEFAULT NULL,
            max_video_duration_minutes INTEGER DEFAULT NULL,
            min_age_minutes INTEGER DEFAULT NULL,
            post_mode TEXT DEFAULT NULL,
            delete_previous INTEGER DEFAULT NULL,
            emoji_mode TEXT DEFAULT NULL,
            enabled INTEGER NOT NULL DEFAULT 1,
            last_item_id TEXT DEFAULT NULL,
            last_message_id TEXT DEFAULT NULL,
            last_message_channel_id TEXT DEFAULT NULL,
            last_checked_at INTEGER DEFAULT NULL,
            last_error TEXT DEFAULT NULL,
            created_at INTEGER NOT NULL,
            UNIQUE(guild_id, platform, source_id)
          );
          INSERT INTO ai_digest_sources_new SELECT * FROM ai_digest_sources;
          DROP TABLE ai_digest_sources;
          ALTER TABLE ai_digest_sources_new RENAME TO ai_digest_sources;
          CREATE INDEX IF NOT EXISTS idx_ai_digest_sources_guild ON ai_digest_sources(guild_id, enabled);
        `);
        db.exec(`PRAGMA foreign_keys = ON;`);
      });
      migrateNullable();
    }
  } catch (e: any) {
    console.warn('Migration ai_digest_sources nullable overrides:', e?.message);
  }

  const aiDigestCols = [
    `ALTER TABLE guild_settings ADD COLUMN enableAiDigest INTEGER DEFAULT 0`,
    `ALTER TABLE guild_settings ADD COLUMN aiDigestChannelId TEXT DEFAULT NULL`,
    `ALTER TABLE guild_settings ADD COLUMN aiDigestLanguage TEXT DEFAULT 'auto'`,
    `ALTER TABLE guild_settings ADD COLUMN aiDigestCheckInterval INTEGER DEFAULT 1440`,
    `ALTER TABLE guild_settings ADD COLUMN aiDigestProvider TEXT DEFAULT 'gemini'`,
    `ALTER TABLE guild_settings ADD COLUMN aiDigestApiKey TEXT DEFAULT NULL`,
    `ALTER TABLE guild_settings ADD COLUMN aiDigestAccountId TEXT DEFAULT NULL`,
    `ALTER TABLE guild_settings ADD COLUMN aiDigestModel TEXT DEFAULT NULL`,
    `ALTER TABLE guild_settings ADD COLUMN aiDigestUseGlobalKey INTEGER DEFAULT 1`,
    `ALTER TABLE guild_settings ADD COLUMN aiDigestDeletePrevious INTEGER DEFAULT 0`,
    `ALTER TABLE guild_settings ADD COLUMN aiDigestPostMode TEXT DEFAULT 'per_item'`,
    `ALTER TABLE guild_settings ADD COLUMN aiDigestMaxInputChars INTEGER DEFAULT 65000`,
    `ALTER TABLE guild_settings ADD COLUMN aiDigestMaxOutputWords INTEGER DEFAULT 250`,
    `ALTER TABLE guild_settings ADD COLUMN aiDigestMaxVideoMinutes INTEGER DEFAULT 100`,
    `ALTER TABLE guild_settings ADD COLUMN aiDigestMinAgeMinutes INTEGER DEFAULT 20`,
    `ALTER TABLE guild_settings ADD COLUMN aiDigestEmojiMode TEXT DEFAULT 'minimal'`,
    `ALTER TABLE guild_settings ADD COLUMN aiDigestYoutubeMode TEXT DEFAULT 'transcript'`,
    `ALTER TABLE guild_settings ADD COLUMN aiDigestVideoFps REAL DEFAULT 0.05`,
    `ALTER TABLE ai_digest_sources ADD COLUMN youtube_mode TEXT DEFAULT NULL`,
    `ALTER TABLE ai_digest_sources ADD COLUMN video_fps REAL DEFAULT NULL`,
  ];
  for (const sql of aiDigestCols) {
    try {
      db.exec(sql);
    } catch (e: any) {
      if (!e?.message?.includes('duplicate column')) console.warn('Migration aiDigest:', e?.message);
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_messages (
      messageId TEXT PRIMARY KEY,
      guildId TEXT NOT NULL,
      channelId TEXT NOT NULL,
      createdAt INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_messages_created ON ai_messages(createdAt);
  `);
}
