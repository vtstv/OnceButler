// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler - Command handler
// Licensed under MIT License

import { Interaction, MessageFlags } from 'discord.js';
import { commands } from './definitions.js';
import { handleRolesCommand } from './roles.js';
import { handleStats, handleLeaderboard } from './stats.js';
import { handleTriggerCommand } from './triggers.js';
import { handleAchievements } from './achievements.js';
import { handleSettingsCommand } from './settings.js';
import { handleVersion } from './version.js';
import { handleSetup } from './setup.js';
import { handleHug } from './hug.js';
import { handleDuel } from './duel.js';
import { handleGiveaway, handleGiveawayButton } from './giveaway.js';
import { handleEconomy, handleEconomyAlias } from './economy.js';
import { handleGames, handleBlackjackButton } from './games/index.js';
import { handleCasino, handleCasinoInteraction, handleCasinoModal, handleBlackjackCasinoButton } from './casino/index.js';
import { handleLeveling } from './leveling.js';
import { handleReactionRoles } from './reactionRoles.js';
import { handleInventory } from './inventory/index.js';
import * as imagine from './imagine.js';
import { handleVoice } from './voice.js';
import { handleAICommand, handleTranslateCommand } from './ai.js';
import { handleTicketCommand } from './tickets.js';
import { handleLfgCommand } from './lfg.js';
import { handleStreamsCommand } from './streams.js';
import { handleBirthdayCommand } from './birthdays.js';
import { handleProfileCommand } from './profile.js';

export { commands };
export { handleGiveawayButton, handleBlackjackButton, handleCasinoInteraction, handleCasinoModal, handleBlackjackCasinoButton };

export async function handleInteraction(interaction: Interaction): Promise<void> {
  if (!interaction.isChatInputCommand()) return;

  console.log(`[CMD] ${interaction.user.tag} (${interaction.user.id}) used /${interaction.commandName} in ${interaction.guild?.name ?? 'DM'}`);

  try {
    switch (interaction.commandName) {
      case 'roles':
        await handleRolesCommand(interaction);
        break;
      case 'stats':
        await handleStats(interaction);
        break;
      case 'leaderboard':
        await handleLeaderboard(interaction);
        break;
      case 'trigger':
        await handleTriggerCommand(interaction);
        break;
      case 'achievements':
        await handleAchievements(interaction);
        break;
      case 'settings':
        await handleSettingsCommand(interaction);
        break;
      case 'version':
        await handleVersion(interaction);
        break;
      case 'setup':
        await handleSetup(interaction);
        break;
      case 'hug':
        await handleHug(interaction);
        break;
      case 'duel':
        await handleDuel(interaction);
        break;
      case 'rob': {
        const { executeRobbery } = await import('../../rpg/rpgRobService.js');
        const { getGuildSettings } = await import('../../database/repositories/settingsRepo.js');
        const { formatRelativeTimestamp, getCurrencyEmoji, pickText, resolveEconomyLocale } = await import('../../rpg/rpgFormat.js');
        if (!interaction.guild) {
          await interaction.reply({ content: 'Server only.', flags: MessageFlags.Ephemeral });
          break;
        }
        const settings = getGuildSettings(interaction.guild.id);
        const locale = resolveEconomyLocale(settings, interaction.guild.preferredLocale);
        const emoji = getCurrencyEmoji(settings);
        const target = interaction.options.getUser('target', true);
        if (target.bot) {
          await interaction.reply({ content: '❌ Cannot rob bots.', flags: MessageFlags.Ephemeral });
          break;
        }
        const res = executeRobbery(interaction.guild.id, interaction.user.id, target.id, settings);
        if (!res.ok) {
          const msg = res.error === 'cooldown'
            ? `⏳ ${pickText(locale, { en: 'Cooldown!', ru: 'Перезарядка!', de: 'Abklingzeit!' })} ${formatRelativeTimestamp(res.nextRobAtMs!)}`
            : res.error === 'disabled'
              ? pickText(locale, { en: '❌ Robbery is disabled.', ru: '❌ Ограбления отключены.', de: '❌ Raub deaktiviert.' })
              : res.error === 'target_poor'
                ? pickText(locale, { en: '❌ Target does not carry enough cash.', ru: '❌ У цели слишком мало наличных.', de: '❌ Ziel hat zu wenig Bargeld.' })
                : '❌ Invalid target.';
          await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
          break;
        }
        await interaction.reply({
          content: res.succeeded
            ? pickText(locale, { en: `🦹 You stole **${res.amount?.toLocaleString()}** ${emoji} from <@${target.id}>!`, ru: `🦹 Вы украли **${res.amount?.toLocaleString()}** ${emoji} у <@${target.id}>!`, de: `🦹 Du hast **${res.amount?.toLocaleString()}** ${emoji} von <@${target.id}> gestohlen!` })
            : pickText(locale, { en: `🚨 Caught! You paid a **${res.amount?.toLocaleString()}** ${emoji} fine to <@${target.id}>.`, ru: `🚨 Поймали! Штраф **${res.amount?.toLocaleString()}** ${emoji} передан <@${target.id}>.`, de: `🚨 Erwischt! Strafe **${res.amount?.toLocaleString()}** ${emoji} an <@${target.id}>.` }),
        });
        break;
      }
      case 'giveaway':
        await handleGiveaway(interaction);
        break;
      case 'economy':
        await handleEconomy(interaction);
        break;
      case 'balance':
      case 'daily':
      case 'work':
      case 'shop':
        await handleEconomyAlias(interaction);
        break;
      case 'games':
        await handleGames(interaction);
        break;
      case 'casino':
        await handleCasino(interaction);
        break;
      case 'level':
        await handleLeveling(interaction);
        break;
      case 'reactionroles':
        await handleReactionRoles(interaction);
        break;
      case 'inventory':
        await handleInventory(interaction);
        break;
      case 'imagine':
        await imagine.execute(interaction);
        break;
      case 'voice':
        await handleVoice(interaction);
        break;
      case 'ai':
        await handleAICommand(interaction);
        break;
      case 'translate':
        await handleTranslateCommand(interaction);
        break;
      case 'steamadmin': {
        const { handleSteamAdminCommand } = await import('./steamAdmin.js');
        await handleSteamAdminCommand(interaction);
        break;
      }
      case 'ticket':
        await handleTicketCommand(interaction);
        break;
      case 'lfg':
        await handleLfgCommand(interaction);
        break;
      case 'streams':
        await handleStreamsCommand(interaction);
        break;
      case 'birthday':
        await handleBirthdayCommand(interaction);
        break;
      case 'profile':
        await handleProfileCommand(interaction);
        break;
    }
    console.log(`[CMD] /${interaction.commandName} completed successfully`);
  } catch (error) {
    console.error(`[CMD] /${interaction.commandName} failed:`, error);
    try {
      if (!interaction.replied && !interaction.deferred) {
        await interaction.reply({ content: 'An error occurred while processing your command.', flags: MessageFlags.Ephemeral });
      }
    } catch (replyError) {
      console.error('[CMD] Failed to send error reply:', replyError);
    }
  }
}
