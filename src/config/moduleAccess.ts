// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler - Bot Module Registry & Access Control Keys
// Licensed under MIT License

export const BOT_MODULE_KEYS = [
  'dynamicRoles',
  'autoLeaderboard',
  'achievements',
  'welcome',
  'economy',
  'giveaways',
  'reactionRoles',
  'leveling',
  'imageGen',
  'tempVoice',
  'steamNews',
  'ai',
  'aiDigest',
  'twitchDrops',
  'eventNotifications',
  'tickets',
  'lfg',
  'streamAlerts',
  'birthdays',
] as const;

export type BotModuleKey = (typeof BOT_MODULE_KEYS)[number];

const MODULE_KEY_SET = new Set<string>(BOT_MODULE_KEYS);

export function isBotModuleKey(value: string): value is BotModuleKey {
  return MODULE_KEY_SET.has(value);
}

const SETTINGS_FIELD_MODULE_RULES: Array<{ moduleKey: BotModuleKey; match: (key: string) => boolean }> = [
  { moduleKey: 'dynamicRoles', match: k => k === 'enableDynamicRoles' || k === 'enableRoleColors' || k === 'enableChaosRoles' || k === 'maxRolesPerUser' || k === 'statGainMultiplier' || k === 'statDrainMultiplier' || k === 'rolePreset' },
  { moduleKey: 'autoLeaderboard', match: k => k === 'enableAutoLeaderboard' || k.startsWith('leaderboard') },
  { moduleKey: 'achievements', match: k => k === 'enableAchievements' },
  { moduleKey: 'welcome', match: k => k === 'enableWelcome' || k === 'enableLeaveMessages' || k.startsWith('welcome') || k === 'leaveMessage' || k === 'leaveImageUrl' },
  { moduleKey: 'economy', match: k => k === 'enableEconomy' || k.startsWith('economy') },
  { moduleKey: 'giveaways', match: k => k === 'enableGiveaways' || k.startsWith('giveaway') },
  { moduleKey: 'reactionRoles', match: k => k === 'enableReactionRoles' || k.startsWith('reactionRoles') },
  { moduleKey: 'leveling', match: k => k === 'enableLeveling' || k.startsWith('leveling') },
  { moduleKey: 'imageGen', match: k => k === 'enableImageGen' || k.startsWith('imageGen') },
  { moduleKey: 'tempVoice', match: k => k === 'enableTempVoice' || k.startsWith('tempVoice') },
  { moduleKey: 'steamNews', match: k => k === 'enableSteamNews' || k.startsWith('steamNews') },
  { moduleKey: 'aiDigest', match: k => k === 'enableAiDigest' || k.startsWith('aiDigest') },
  { moduleKey: 'ai', match: k => k === 'enableAI' || (k.startsWith('ai') && !k.startsWith('aiDigest')) },
  { moduleKey: 'twitchDrops', match: k => k === 'enableTwitchDrops' || k.startsWith('twitchDrops') },
  { moduleKey: 'eventNotifications', match: k => k === 'enableEventNotifications' || k.startsWith('eventNotifications') },
  { moduleKey: 'tickets', match: k => k === 'enableTickets' || k.startsWith('tickets') },
  { moduleKey: 'lfg', match: k => k === 'enableLfg' || k.startsWith('lfg') },
  { moduleKey: 'streamAlerts', match: k => k === 'enableStreamAlerts' || k.startsWith('streamAlerts') },
  { moduleKey: 'birthdays', match: k => k === 'enableBirthdays' || k.startsWith('birthdays') },
];

export function resolveSettingFieldModule(fieldKey: string): BotModuleKey | null {
  for (const rule of SETTINGS_FIELD_MODULE_RULES) {
    if (rule.match(fieldKey)) return rule.moduleKey;
  }
  return null;
}

export const COMMAND_MODULE_MAP: Record<string, BotModuleKey> = {
  roles: 'dynamicRoles',
  stats: 'dynamicRoles',
  trigger: 'dynamicRoles',
  leaderboard: 'autoLeaderboard',
  achievements: 'achievements',
  economy: 'economy',
  balance: 'economy',
  daily: 'economy',
  work: 'economy',
  shop: 'economy',
  duel: 'economy',
  rob: 'economy',
  games: 'economy',
  casino: 'economy',
  inventory: 'economy',
  rpg: 'economy',
  giveaway: 'giveaways',
  reactionroles: 'reactionRoles',
  level: 'leveling',
  imagine: 'imageGen',
  voice: 'tempVoice',
  steamadmin: 'steamNews',
  ai: 'ai',
  translate: 'ai',
  ticket: 'tickets',
  lfg: 'lfg',
  streams: 'streamAlerts',
  birthday: 'birthdays',
};
