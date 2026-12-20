// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Stat Tick Processing
// Licensed under MIT License

import { Client, GuildMember } from 'discord.js';
import { getMemberStats, upsertMemberStats, getAllGuildMembers } from '../database/repositories/memberStatsRepo.js';
import { incrementVoiceTime, incrementOnlineTime, updateMemberProgress } from '../database/repositories/progressRepo.js';
import { getGuildSettings, isSetupComplete, type GuildSettings } from '../database/repositories/settingsRepo.js';
import { clamp } from '../utils/random.js';
import { processTick, applyBaseDrain, type StatModifiers, type StatRates } from './statEngine.js';
import { syncMemberRoles, clearExpiredChaosRole, checkAndGrantAchievements } from '../roles/roleEngine.js';
import { applyChaosEvent } from './chaosEngine.js';
import { isInVoice } from '../voice/voiceTracker.js';
import { cleanupExpiredTriggers } from '../database/repositories/triggersRepo.js';
import { handleVoiceXp } from '../bot/events/levelingEvents.js';

let tickCount = 0;

export async function processGuildTick(client: Client): Promise<void> {
  tickCount++;

  if (tickCount % 10 === 0) {
    cleanupExpiredTriggers();
  }

  for (const guild of client.guilds.cache.values()) {
    const settings = getGuildSettings(guild.id);
    
    // Track member stats when Dynamic Roles, Auto Leaderboard, or Achievements are enabled
    if (!settings.enableDynamicRoles && !settings.enableAutoLeaderboard && !settings.enableAchievements) {
      // Even without Dynamic Roles / Leaderboard / Achievements, restore energy for members actively in voice
      if (settings.enableEconomy && settings.economyVoiceEnergyRegenEnabled) {
        processEconomyVoiceEnergyTick(guild, settings);
      }
      continue;
    }

    const rates: StatRates = {
      gainMultiplier: settings.statGainMultiplier,
      drainMultiplier: settings.statDrainMultiplier,
    };

    const skipEnergyDrain = Boolean(settings.enableEconomy && settings.economyPassiveEnergyRegenEnabled);

    // Process ONLINE members (full tick with gains)
    const onlineMembers = guild.members.cache.filter(m => !m.user.bot && isOnline(m));
    const onlineUserIds = new Set(onlineMembers.map(m => m.id));

    for (const member of onlineMembers.values()) {
      try {
        await processMemberTick(member);
      } catch (err) {
        console.error(`Tick failed for ${member.user.tag}:`, err);
      }
    }

    // Process OFFLINE members (drain only - stats decay when not active)
    const allDbMembers = getAllGuildMembers(guild.id);
    for (const stats of allDbMembers) {
      // Skip if already processed as online
      if (onlineUserIds.has(stats.userId)) continue;
      
      // Apply drain to offline members (skip energy drain when RPG passive regen is active)
      applyBaseDrain(stats, rates, { skipEnergyDrain });
      if (settings.enableDynamicRoles) {
        clearExpiredChaosRole(stats);
      }
      upsertMemberStats(stats);
    }
  }
}

async function processMemberTick(member: GuildMember): Promise<void> {
  const stats = getMemberStats(member.guild.id, member.id);
  const settings = getGuildSettings(member.guild.id);
  const inVoice = isInVoice(member);
  const presenceStatus = member.presence?.status;

  const modifiers: StatModifiers = {
    isIdle: presenceStatus === 'idle',
    isAfk: member.voice?.selfMute === true || member.voice?.selfDeaf === true,
    isInVoice: inVoice,
  };

  const rates: StatRates = {
    gainMultiplier: settings.statGainMultiplier,
    drainMultiplier: settings.statDrainMultiplier,
  };

  const skipEnergyDrain = Boolean(settings.enableEconomy && settings.economyPassiveEnergyRegenEnabled);
  processTick(stats, modifiers, rates, { skipEnergyDrain });

  // Only apply chaos events if Dynamic Roles & Chaos Roles are enabled
  if (settings.enableDynamicRoles) {
    clearExpiredChaosRole(stats);
    if (settings.enableChaosRoles) {
      applyChaosEvent(stats, settings.rolePreset);
    }
  }
  
  upsertMemberStats(stats);

  incrementOnlineTime(member.guild.id, member.id, 1);
  if (inVoice) {
    incrementVoiceTime(member.guild.id, member.id, 1);
    // Award XP for voice time (every minute)
    await handleVoiceXp(member.guild.id, member.id, 1);
  }

  updateMemberProgress(member.guild.id, member.id, {
    peakMood: stats.mood,
    peakEnergy: stats.energy,
    peakActivity: stats.activity,
  });

  // Only check achievements if enabled
  if (settings.enableAchievements) {
    await checkAndGrantAchievements(member);
  }

  if (settings.enableDynamicRoles) {
    await syncMemberRoles(member, stats);
  }
}

function processEconomyVoiceEnergyTick(guild: Client['guilds']['cache'] extends Map<string, infer G> ? G : never, settings: GuildSettings): void {
  const rate = Math.max(0.1, Math.min(10, settings.economyVoiceEnergyPerMinute ?? 1.5));
  const seen = new Set<string>();
  const vsCache = guild.voiceStates?.cache;
  if (vsCache) {
    for (const vs of vsCache.values()) {
      if (!vs.channelId || vs.selfDeaf) continue;
      const member = vs.member ?? guild.members.cache.get(vs.id);
      if (member?.user?.bot) continue;
      seen.add(vs.id);
      const stats = getMemberStats(guild.id, vs.id);
      if (stats.energy >= 100) continue;
      stats.energy = clamp(stats.energy + rate, 0, 100);
      upsertMemberStats(stats);
    }
  }
  for (const member of guild.members.cache.values()) {
    if (seen.has(member.id) || member.user.bot || !member.voice?.channelId || member.voice.selfDeaf) continue;
    const stats = getMemberStats(guild.id, member.id);
    if (stats.energy >= 100) continue;
    stats.energy = clamp(stats.energy + rate, 0, 100);
    upsertMemberStats(stats);
  }
}

function isOnline(member: GuildMember): boolean {
  // If member is in voice channel, they're active regardless of presence status
  // This handles invisible users who are in voice
  if (member.voice?.channelId) {
    return true;
  }
  
  const status = member.presence?.status;
  return status === 'online' || status === 'idle' || status === 'dnd';
}
