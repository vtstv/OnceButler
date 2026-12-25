// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Tick Scheduler
// Licensed under MIT License

import { Client, EmbedBuilder, TextChannel } from 'discord.js';
import { env } from '../config/env.js';
import { processGuildTick } from '../stats/statTick.js';
import { processAutoLeaderboards } from './leaderboardScheduler.js';
import { evaluateAllMembersInGuild } from '../roles/customRolesEngine.js';
import { getActiveGiveaways, selectWinners, endGiveaway } from '../database/repositories/giveawaysRepo.js';
import { processSteamNews } from '../steamnews/index.js';
import { processTwitchDropsTick } from '../twitchdrops/index.js';
import { processBirthdaysTick } from '../birthdays/birthdayService.js';
import { processLfgRemindersTick } from '../lfg/lfgService.js';
import { processStreamAlertsTick } from '../streams/streamAlertsService.js';
import { processAiDigestTick } from '../aidigest/aiDigestService.js';
import { processEconomyRpgTick } from '../rpg/rpgDropsService.js';
import { processExpiredMpChallengesTick } from '../rpg/rpgMpRepo.js';

let tickInterval: NodeJS.Timeout | null = null;
let customRolesCounter = 0; // Process custom roles every 5th tick
let giveawayCounter = 0; // Process giveaways every 3rd tick
let steamNewsCounter = 0; // Process steam news every 60th tick (1 hour at 1min interval)
let birthdaysCounter = 0; // Process birthdays every 15th tick
let clientRef: Client | null = null; // Store client reference for manual triggers

export function startTickScheduler(client: Client): void {
  if (tickInterval) return;
  clientRef = client;

  console.log(`Starting tick scheduler (interval: ${env.tickIntervalMs}ms)`);

  tickInterval = setInterval(async () => {
    try {
      await processGuildTick(client);
      await processAutoLeaderboards(client);
      
      // Process custom roles & RPG/economy ticks every 5th tick to reduce load
      customRolesCounter++;
      if (customRolesCounter >= 5) {
        customRolesCounter = 0;
        for (const guild of client.guilds.cache.values()) {
          await evaluateAllMembersInGuild(guild);
        }
        await processEconomyRpgTick(client).catch(err => {
          console.error('[ECONOMY/RPG] Tick error:', err);
        });
      }
      
      // Process expired giveaways every 3rd tick
      giveawayCounter++;
      if (giveawayCounter >= 3) {
        giveawayCounter = 0;
        await processExpiredGiveaways(client);
      }
      
      // Process Steam news every 60th tick (approximately every hour)
      steamNewsCounter++;
      if (steamNewsCounter >= 60) {
        steamNewsCounter = 0;
        try {
          await processSteamNews(client);
        } catch (err) {
          console.error('[STEAM NEWS] Error:', err);
        }
      }
      
      // Process Twitch drops (service tracks per-guild checkInterval internally)
      try {
        await processTwitchDropsTick(client);
      } catch (err) {
        console.error('[TWITCH DROPS] Error:', err);
      }

      // LFG reminders every tick (1 min)
      await processLfgRemindersTick(client).catch(err => {
        console.error('[LFG] Reminder tick error:', err);
      });

      // Stream & feed alerts (service tracks per-guild interval internally)
      await processStreamAlertsTick(client).catch(err => {
        console.error('[STREAM ALERTS] Tick error:', err);
      });

      // AI Digest summarizer (min 1h, default 24h per-guild interval)
      await processAiDigestTick(client).catch(err => {
        console.error('[AI DIGEST] Tick error:', err);
      });

      // Expire stale multiplayer casino challenges & clean up Discord invites
      await processExpiredMpChallengesTick(client).catch(err => {
        console.error('[RPG MP] Expiry tick error:', err);
      });

      // Birthdays check & 24h role cleanup every 15th tick (~15 min)
      birthdaysCounter++;
      if (birthdaysCounter >= 15) {
        birthdaysCounter = 0;
        await processBirthdaysTick(client).catch(err => {
          console.error('[BIRTHDAYS] Tick error:', err);
        });
      }
    } catch (err) {
      console.error('Tick scheduler error:', err);
    }
  }, env.tickIntervalMs);
}

async function processExpiredGiveaways(client: Client): Promise<void> {
  const now = Date.now();
  
  for (const guild of client.guilds.cache.values()) {
    const activeGiveaways = getActiveGiveaways(guild.id);
    
    for (const giveaway of activeGiveaways) {
      const endsAtMs = new Date(giveaway.endsAt).getTime();
      if (endsAtMs <= now) {
        try {
          // Select winners
          const winners = selectWinners(giveaway.id, giveaway.winnersCount);
          endGiveaway(giveaway.id, winners);
          
          // Get channel and message
          const channel = await client.channels.fetch(giveaway.channelId).catch(() => null) as TextChannel | null;
          if (!channel) continue;
          
          const message = await channel.messages.fetch(giveaway.messageId).catch(() => null);
          if (!message) continue;
          
          // Update embed
          const embed = EmbedBuilder.from(message.embeds[0])
            .setColor(0x808080)
            .setTitle('🎉 Giveaway Ended!')
            .setFooter({ text: 'Giveaway ended' });
          
          if (winners.length > 0) {
            const winnerMentions = winners.map(w => `<@${w}>`).join(', ');
            embed.setDescription(`**Prize:** ${giveaway.prize}\n\n🏆 **Winners:** ${winnerMentions}`);
            
            // Send winner announcement
            await channel.send({
              content: `🎉 Congratulations ${winnerMentions}! You won **${giveaway.prize}**!`,
            });
          } else {
            embed.setDescription(`**Prize:** ${giveaway.prize}\n\n😢 No participants - no winners!`);
          }
          
          await message.edit({ embeds: [embed], components: [] });
          
          console.log(`[GIVEAWAY] Auto-ended giveaway ${giveaway.id} in ${guild.name}`);
        } catch (err) {
          console.error(`[GIVEAWAY] Failed to end giveaway ${giveaway.id}:`, err);
        }
      }
    }
  }
}

export function stopTickScheduler(): void {
  if (tickInterval) {
    clearInterval(tickInterval);
    tickInterval = null;
    console.log('Tick scheduler stopped');
  }
}

// Manual trigger for Steam News (for testing or force refresh)
export async function triggerSteamNewsCheck(): Promise<void> {
  if (!clientRef) {
    console.error('[STEAM NEWS] Cannot trigger: client not initialized');
    return;
  }
  console.log('[STEAM NEWS] Manual trigger initiated');
  try {
    await processSteamNews(clientRef);
  } catch (err) {
    console.error('[STEAM NEWS] Manual trigger error:', err);
  }
}
