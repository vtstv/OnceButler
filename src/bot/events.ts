// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler - Discord event handlers
// Licensed under MIT License

import { Client, Events, GuildMember, MessageFlags } from 'discord.js';
import { handleVoiceStateUpdate } from '../voice/voiceTracker.js';
import { handleTempVoiceUpdate, initTempVoiceService } from '../voice/tempVoiceService.js';
import { handleTempVoiceInterfaceInteraction } from '../voice/tempVoiceInterface.js';
import { startTickScheduler } from '../scheduler/tickScheduler.js';
import { startEventScheduler } from '../events/eventScheduler.js';
import { ensureRolesExist } from '../roles/roleEngine.js';
import { handleInteraction, handleGiveawayButton, handleBlackjackButton, handleCasinoInteraction, handleCasinoModal, handleBlackjackCasinoButton } from './slashCommands.js';
import { getMemberStats, upsertMemberStats, boostActivityOnMessage } from '../database/repositories/memberStatsRepo.js';
import { chance, randomInt } from '../utils/random.js';
import { handleGuildMemberAdd, handleGuildMemberRemove } from './events/welcomeEvents.js';
import { handleReactionAdd, handleReactionRemove } from './events/reactionRolesEvents.js';
import { handleMessageXp } from './events/levelingEvents.js';
import { handleAIReplyMessage } from './commands/ai.js';
import { handleTicketInteraction } from './commands/tickets.js';
import { handleLfgButton } from './commands/lfg.js';
import { handleLfgWizardComponent, handleLfgWizardDM, startLfgWizardFromButton } from '../lfg/lfgDmWizard.js';
import { handleBirthdayInteraction } from './commands/birthdays.js';
import { handleRpgInteraction } from '../rpg/rpgInteractionHandler.js';
import { handleMpDeclineButton } from '../rpg/rpgMpRepo.js';
import { handleEconomyMessageActivity } from '../rpg/rpgActivityService.js';
import { setRpgFeedClient } from '../rpg/rpgFeedPublisher.js';
import { handleProfileModalSubmit } from './commands/profile.js';
import { handleRpgLoginButton, handleRpgLoginModalSubmit, RPG_LOGIN_MODAL_ID } from './commands/rpgLogin.js';
import { updateGuildSettings, getGuildSettings } from '../database/repositories/settingsRepo.js';
import { handleAdminDM } from './adminCommands.js';
import { isBlacklisted } from '../database/repositories/blacklistRepo.js';
import { invalidateGuildRbacCache } from '../api/auth/rbac.js';
import { env } from '../config/env.js';

export function registerEvents(client: Client): void {
  client.once(Events.ClientReady, async (c) => {
    console.log(`Logged in as ${c.user.tag}`);
    setRpgFeedClient(client);

    initTempVoiceService();

    if (!env.disableSchedulers) {
      startTickScheduler(client);
      startEventScheduler(client);
    } else {
      console.log('[DEV] Schedulers disabled via DISABLE_SCHEDULERS=true');
    }
  });

  client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
    handleVoiceStateUpdate(oldState, newState);
    await handleTempVoiceUpdate(oldState, newState);
  });

  client.on(Events.GuildMemberAdd, async (member) => {
    handleMemberJoin(member);
    await handleGuildMemberAdd(member);
  });

  client.on(Events.GuildMemberRemove, async (member) => {
    invalidateGuildRbacCache(member.guild.id, member.id);
    if (member.partial) return;
    await handleGuildMemberRemove(member);
  });

  client.on(Events.GuildMemberUpdate, (_oldMember, newMember) => {
    invalidateGuildRbacCache(newMember.guild.id, newMember.id);
  });

  client.on(Events.GuildDelete, (guild) => {
    invalidateGuildRbacCache(guild.id);
  });

  client.on(Events.MessageCreate, async (message) => {
    if (message.author.bot) return;

    if (!message.guild) {
      const handledByWizard = await handleLfgWizardDM(client, message).catch((err) => {
        console.error('[LFG WIZARD DM]', err);
        return false;
      });
      if (!handledByWizard) {
        handleAdminDM(client, message);
      }
      return;
    }
    
    boostActivityOnMessage(message.guild.id, message.author.id, 2.0);
    
    await handleMessageXp(message);
    handleEconomyMessageActivity(message.guild.id, message.author.id);
    await handleAIReplyMessage(message);
  });

  client.on(Events.MessageReactionAdd, async (reaction, user) => {
    await handleReactionAdd(reaction, user);
  });

  client.on(Events.MessageReactionRemove, async (reaction, user) => {
    await handleReactionRemove(reaction, user);
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    try {
    if ('customId' in interaction && typeof interaction.customId === 'string' && interaction.customId.startsWith('tv_')) {
      await handleTempVoiceInterfaceInteraction(interaction);
      return;
    }

    if ('customId' in interaction && typeof interaction.customId === 'string' && interaction.customId.startsWith('steamadmin_')) {
      const { handleSteamAdminComponent } = await import('./commands/steamAdmin.js');
      await handleSteamAdminComponent(interaction as any);
      return;
    }

    if (interaction.isButton()) {
      if (interaction.customId.startsWith('giveaway_')) {
        await handleGiveawayButton(interaction);
        return;
      }
      if (interaction.customId.startsWith('blackjack_')) {
        await handleBlackjackButton(interaction);
        return;
      }
      if (interaction.customId.startsWith('casino_mp_decline:')) {
        await handleMpDeclineButton(interaction);
        return;
      }
      if (interaction.customId.startsWith('casino_blackjack_')) {
        await handleBlackjackCasinoButton(interaction);
        return;
      }
      if (interaction.customId.startsWith('casino_')) {
        await handleCasinoInteraction(interaction);
        return;
      }
      if (interaction.customId.startsWith('ticket_')) {
        await handleTicketInteraction(interaction);
        return;
      }
      if (interaction.customId.startsWith('lfg_dm_start:')) {
        await startLfgWizardFromButton(interaction);
        return;
      }
      if (interaction.customId.startsWith('lfg_wiz_')) {
        await handleLfgWizardComponent(interaction);
        return;
      }
      if (interaction.customId.startsWith('lfg_')) {
        await handleLfgButton(interaction);
        return;
      }
      if (interaction.customId.startsWith('bday_')) {
        await handleBirthdayInteraction(interaction);
        return;
      }
      if (interaction.customId.startsWith('rpg_login_')) {
        await handleRpgLoginButton(interaction);
        return;
      }
      if (interaction.customId.startsWith('rpg_')) {
        await handleRpgInteraction(interaction);
        return;
      }
    }

    if (interaction.isStringSelectMenu()) {
      if (interaction.customId.startsWith('casino_')) {
        await handleCasinoInteraction(interaction);
        return;
      }
      if (interaction.customId.startsWith('lfg_wiz_')) {
        await handleLfgWizardComponent(interaction);
        return;
      }
      if (interaction.customId.startsWith('rpg_')) {
        await handleRpgInteraction(interaction);
        return;
      }
    }

    if (interaction.isModalSubmit()) {
      if (interaction.customId === RPG_LOGIN_MODAL_ID) {
        await handleRpgLoginModalSubmit(interaction);
        return;
      }
      if (interaction.customId.startsWith('rpg_')) {
        await handleRpgInteraction(interaction);
        return;
      }
      if (interaction.customId === 'casino_custom_bet_modal') {
        await handleCasinoModal(interaction);
        return;
      }
      if (interaction.customId === 'ticket_open_modal') {
        await handleTicketInteraction(interaction);
        return;
      }
      if (interaction.customId.startsWith('bday_modal_')) {
        await handleBirthdayInteraction(interaction);
        return;
      }
      if (interaction.customId === 'profile_edit_modal') {
        await handleProfileModalSubmit(interaction);
        return;
      }
      if (interaction.customId === 'setup_giveaway_custom_winners_modal') {
        try {
          const guildId = interaction.guild?.id;
          if (!guildId) {
            await interaction.reply({ content: 'Error: Not in a server.', flags: MessageFlags.Ephemeral });
            return;
          }
          const winners = parseInt(interaction.fields.getTextInputValue('winners'));
          if (isNaN(winners) || winners < 1 || winners > 100) {
            await interaction.reply({ content: '❌ Please enter a number between 1 and 100.', flags: MessageFlags.Ephemeral });
            return;
          }
          updateGuildSettings(guildId, { giveawayMaxWinners: winners });
          
          if (interaction.isFromMessage()) {
            const { buildCategoryView } = await import('./commands/setup/handlers/viewBuilder.js');
            const settings = getGuildSettings(guildId);
            const view = buildCategoryView('giveaways', settings, interaction.guild);
            await interaction.update({ embeds: view.embeds, components: view.components });
          } else {
            await interaction.reply({ content: `✅ Max winners set to **${winners}**!`, flags: MessageFlags.Ephemeral });
          }
        } catch (error) {
          console.error('[MODAL] Error handling giveaway winners modal:', error);
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({ content: 'Something went wrong. Try again.', flags: MessageFlags.Ephemeral });
          }
        }
        return;
      }
      if (interaction.customId.startsWith('setup_welcome_modal_')) {
        try {
          const guildId = interaction.guild?.id;
          if (!guildId) {
            await interaction.reply({ content: 'Error: Not in a server.', flags: MessageFlags.Ephemeral });
            return;
          }
          const isWelcome = interaction.customId === 'setup_welcome_modal_welcome';
          const message = interaction.fields.getTextInputValue('message');
          
          if (isWelcome) {
            updateGuildSettings(guildId, { welcomeMessage: message });
          } else {
            updateGuildSettings(guildId, { leaveMessage: message });
          }

          if (interaction.isFromMessage()) {
            const { buildCategoryView } = await import('./commands/setup/handlers/viewBuilder.js');
            const settings = getGuildSettings(guildId);
            const view = buildCategoryView('welcome', settings, interaction.guild);
            await interaction.update({ embeds: view.embeds, components: view.components });
          } else {
            await interaction.reply({
              content: `✅ ${isWelcome ? 'Welcome' : 'Leave'} message updated!`,
              flags: MessageFlags.Ephemeral,
            });
          }
        } catch (error) {
          console.error('[MODAL] Error handling welcome modal:', error);
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({ content: 'Something went wrong. Try again.', flags: MessageFlags.Ephemeral });
          }
        }
        return;
      }
      if (interaction.customId === 'setup_imagegen_api_modal') {
        try {
          const guildId = interaction.guild?.id;
          if (!guildId) {
            await interaction.reply({ content: 'Error: Not in a server.', flags: MessageFlags.Ephemeral });
            return;
          }
          const apiKey = interaction.fields.getTextInputValue('api_key');
          updateGuildSettings(guildId, { imageGenApiKey: apiKey });
          
          if (interaction.isFromMessage()) {
            const { buildCategoryView } = await import('./commands/setup/handlers/viewBuilder.js');
            const settings = getGuildSettings(guildId);
            const view = buildCategoryView('imageGen', settings, interaction.guild);
            await interaction.update({ embeds: view.embeds, components: view.components });
          } else {
            await interaction.reply({ content: '✅ API Key saved!', flags: MessageFlags.Ephemeral });
          }
        } catch (error) {
          console.error('[MODAL] Error handling imagegen api modal:', error);
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({ content: 'Something went wrong. Try again.', flags: MessageFlags.Ephemeral });
          }
        }
        return;
      }
      if (interaction.customId === 'setup_imagegen_account_modal') {
        try {
          const guildId = interaction.guild?.id;
          if (!guildId) {
            await interaction.reply({ content: 'Error: Not in a server.', flags: MessageFlags.Ephemeral });
            return;
          }
          const accountId = interaction.fields.getTextInputValue('account_id');
          updateGuildSettings(guildId, { imageGenAccountId: accountId });
          
          if (interaction.isFromMessage()) {
            const { buildCategoryView } = await import('./commands/setup/handlers/viewBuilder.js');
            const settings = getGuildSettings(guildId);
            const view = buildCategoryView('imageGen', settings, interaction.guild);
            await interaction.update({ embeds: view.embeds, components: view.components });
          } else {
            await interaction.reply({ content: '✅ Account ID saved!', flags: MessageFlags.Ephemeral });
          }
        } catch (error) {
          console.error('[MODAL] Error handling imagegen account modal:', error);
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({ content: 'Something went wrong. Try again.', flags: MessageFlags.Ephemeral });
          }
        }
        return;
      }
      if (interaction.customId === 'setup_tempvoice_name_modal') {
        try {
          const guildId = interaction.guild?.id;
          if (!guildId) {
            await interaction.reply({ content: 'Error: Not in a server.', flags: MessageFlags.Ephemeral });
            return;
          }
          const nameTemplate = interaction.fields.getTextInputValue('name_template');
          updateGuildSettings(guildId, { tempVoiceNameTemplate: nameTemplate });
          
          if (interaction.isFromMessage()) {
            const { buildCategoryView } = await import('./commands/setup/handlers/viewBuilder.js');
            const settings = getGuildSettings(guildId);
            const view = buildCategoryView('tempVoice', settings, interaction.guild);
            await interaction.update({ embeds: view.embeds, components: view.components });
          } else {
            await interaction.reply({ content: '✅ Name template saved!', flags: MessageFlags.Ephemeral });
          }
        } catch (error) {
          console.error('[MODAL] Error handling tempvoice name modal:', error);
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({ content: 'Something went wrong. Try again.', flags: MessageFlags.Ephemeral });
          }
        }
        return;
      }
      if (interaction.customId === 'setup_steamnews_gemini_modal') {
        try {
          const guildId = interaction.guild?.id;
          if (!guildId) {
            await interaction.reply({ content: 'Error: Not in a server.', flags: MessageFlags.Ephemeral });
            return;
          }
          const geminiKey = interaction.fields.getTextInputValue('gemini_key');
          updateGuildSettings(guildId, { steamNewsGeminiKey: geminiKey });
          
          if (interaction.isFromMessage()) {
            const { buildCategoryView } = await import('./commands/setup/handlers/viewBuilder.js');
            const settings = getGuildSettings(guildId);
            const view = buildCategoryView('steamNews', settings, interaction.guild);
            await interaction.update({ embeds: view.embeds, components: view.components });
          } else {
            await interaction.reply({ content: '✅ Gemini API Key saved!', flags: MessageFlags.Ephemeral });
          }
        } catch (error) {
          console.error('[MODAL] Error handling steamnews gemini modal:', error);
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({ content: 'Something went wrong. Try again.', flags: MessageFlags.Ephemeral });
          }
        }
        return;
      }
      if (interaction.customId === 'setup_steamnews_add_game_submit') {
        try {
          const guildId = interaction.guild?.id;
          if (!guildId) {
            await interaction.reply({ content: 'Error: Not in a server.', flags: MessageFlags.Ephemeral });
            return;
          }

          const appIdStr = interaction.fields.getTextInputValue('steam_app_id')?.trim();
          const appId = parseInt(appIdStr);
          if (isNaN(appId) || appId <= 0) {
            await interaction.reply({ content: '❌ Please enter a valid numeric Steam AppID.', flags: MessageFlags.Ephemeral });
            return;
          }

          let gameName = interaction.fields.getTextInputValue('steam_game_name')?.trim();
          const channelInput = interaction.fields.getTextInputValue('steam_channel_id')?.trim();

          const settings = getGuildSettings(guildId);
          const channelId = channelInput || settings.steamNewsChannelId;

          if (!channelId) {
            await interaction.reply({
              content: '❌ Please select or enter a valid channel for news before adding a game.',
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          if (!gameName) {
            const { fetchSteamAppDetails } = await import('../steamnews/steamDetailsApi.js');
            const details = await fetchSteamAppDetails(appId);
            gameName = details?.name ?? `Steam App ${appId}`;
          }

          const { addGuildSteamGame } = await import('../database/repositories/guildSteamGamesRepo.js');
          addGuildSteamGame(guildId, appId, gameName, channelId);

          if (interaction.isFromMessage()) {
            const { buildCategoryView } = await import('./commands/setup/handlers/viewBuilder.js');
            const updatedSettings = getGuildSettings(guildId);
            const view = buildCategoryView('steamNews', updatedSettings, interaction.guild);
            await interaction.update({ embeds: view.embeds, components: view.components });
          } else {
            await interaction.reply({
              content: `✅ Game **${gameName}** (\`${appId}\`) added for news!`,
              flags: MessageFlags.Ephemeral,
            });
          }
        } catch (error) {
          console.error('[MODAL] Error handling steamnews add game modal:', error);
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({ content: 'Something went wrong. Try again.', flags: MessageFlags.Ephemeral });
          }
        }
        return;
      }
      if (interaction.customId === 'setup_ai_apikey_modal') {
        try {
          const guildId = interaction.guild?.id;
          if (!guildId) {
            await interaction.reply({ content: 'Error: Not in a server.', flags: MessageFlags.Ephemeral });
            return;
          }
          const apiKey = interaction.fields.getTextInputValue('api_key');
          updateGuildSettings(guildId, { aiApiKey: apiKey });
          
          if (interaction.isFromMessage()) {
            const { buildCategoryView } = await import('./commands/setup/handlers/viewBuilder.js');
            const settings = getGuildSettings(guildId);
            const view = buildCategoryView('ai', settings, interaction.guild);
            await interaction.update({ embeds: view.embeds, components: view.components });
          } else {
            await interaction.reply({ content: '✅ AI API Key saved!', flags: MessageFlags.Ephemeral });
          }
        } catch (error) {
          console.error('[MODAL] Error handling AI api modal:', error);
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({ content: 'Something went wrong. Try again.', flags: MessageFlags.Ephemeral });
          }
        }
        return;
      }
      if (interaction.customId === 'setup_ai_accountid_modal') {
        try {
          const guildId = interaction.guild?.id;
          if (!guildId) {
            await interaction.reply({ content: 'Error: Not in a server.', flags: MessageFlags.Ephemeral });
            return;
          }
          const accountId = interaction.fields.getTextInputValue('account_id');
          updateGuildSettings(guildId, { aiAccountId: accountId });
          
          if (interaction.isFromMessage()) {
            const { buildCategoryView } = await import('./commands/setup/handlers/viewBuilder.js');
            const settings = getGuildSettings(guildId);
            const view = buildCategoryView('ai', settings, interaction.guild);
            await interaction.update({ embeds: view.embeds, components: view.components });
          } else {
            await interaction.reply({ content: '✅ Cloudflare Account ID saved!', flags: MessageFlags.Ephemeral });
          }
        } catch (error) {
          console.error('[MODAL] Error handling AI account modal:', error);
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({ content: 'Something went wrong. Try again.', flags: MessageFlags.Ephemeral });
          }
        }
        return;
      }
      if (interaction.customId === 'setup_events_keep_old_modal') {
        try {
          const guildId = interaction.guild?.id;
          if (!guildId) {
            await interaction.reply({ content: 'Error: Not in a server.', flags: MessageFlags.Ephemeral });
            return;
          }
          
          const keepOldMessages = parseInt(interaction.fields.getTextInputValue('keep_old_messages'));
          
          if (isNaN(keepOldMessages) || keepOldMessages < 0 || keepOldMessages > 10) {
            await interaction.reply({ content: '❌ Please enter a number between 0 and 10.', flags: MessageFlags.Ephemeral });
            return;
          }
          
          updateGuildSettings(guildId, { eventNotificationsKeepOldMessages: keepOldMessages });
          
          if (interaction.isFromMessage()) {
            const { buildCategoryView } = await import('./commands/setup/handlers/viewBuilder.js');
            const settings = getGuildSettings(guildId);
            const view = buildCategoryView('eventNotifications', settings, interaction.guild);
            await interaction.update({ embeds: view.embeds, components: view.components });
          } else {
            let description: string;
            if (keepOldMessages === 0) {
              description = 'All old messages will be deleted immediately when a new event notification is posted.';
            } else if (keepOldMessages === 1) {
              description = 'The last message will be kept, older messages will be deleted.';
            } else {
              description = `The last ${keepOldMessages} messages will be kept, older messages will be deleted.`;
            }
            
            await interaction.reply({ 
              content: `✅ Keep old messages set to: **${keepOldMessages}**\n\n${description}`,
              flags: MessageFlags.Ephemeral 
            });
          }
        } catch (error) {
          console.error('[MODAL] Error handling keep old messages modal:', error);
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({ content: 'Something went wrong. Try again.', flags: MessageFlags.Ephemeral });
          }
        }
        return;
      }
      if (interaction.customId.startsWith('setup_events_edit_name_modal_')) {
        try {
          const guildId = interaction.guild?.id;
          if (!guildId) {
            await interaction.reply({ content: 'Error: Not in a server.', flags: MessageFlags.Ephemeral });
            return;
          }
          
          const eventId = parseInt(interaction.customId.replace('setup_events_edit_name_modal_', ''));
          const newName = interaction.fields.getTextInputValue('event_name');
          
          const { updateEventNotification, getEventNotificationById } = await import('../database/repositories/eventNotificationsRepo.js');
          const { buildEventNotificationEdit } = await import('./commands/setup/builders/eventNotificationsBuilder.js');
          
          updateEventNotification(eventId, { eventName: newName });
          const updatedEvent = getEventNotificationById(eventId);
          
          if (interaction.isFromMessage() && updatedEvent) {
            const editView = buildEventNotificationEdit(updatedEvent, interaction.guild);
            await interaction.update({ embeds: editView.embeds, components: editView.components });
          } else {
            await interaction.reply({ 
              content: `✅ Event name updated to: **${newName}**`,
              flags: MessageFlags.Ephemeral 
            });
          }
        } catch (error) {
          console.error('[MODAL] Error handling edit event name modal:', error);
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({ content: 'Something went wrong. Try again.', flags: MessageFlags.Ephemeral });
          }
        }
        return;
      }
      if (interaction.customId.startsWith('setup_events_edit_message_modal_')) {
        try {
          const guildId = interaction.guild?.id;
          if (!guildId) {
            await interaction.reply({ content: 'Error: Not in a server.', flags: MessageFlags.Ephemeral });
            return;
          }
          
          const eventId = parseInt(interaction.customId.replace('setup_events_edit_message_modal_', ''));
          const newMessage = interaction.fields.getTextInputValue('message');
          
          const { updateEventNotification, getEventNotificationById } = await import('../database/repositories/eventNotificationsRepo.js');
          const { buildEventNotificationEdit } = await import('./commands/setup/builders/eventNotificationsBuilder.js');
          
          updateEventNotification(eventId, { messageTemplate: newMessage });
          const updatedEvent = getEventNotificationById(eventId);
          
          if (interaction.isFromMessage() && updatedEvent) {
            const editView = buildEventNotificationEdit(updatedEvent, interaction.guild);
            await interaction.update({ embeds: editView.embeds, components: editView.components });
          } else {
            await interaction.reply({ 
              content: `✅ Event message updated!`,
              flags: MessageFlags.Ephemeral 
            });
          }
        } catch (error) {
          console.error('[MODAL] Error handling edit event message modal:', error);
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({ content: 'Something went wrong. Try again.', flags: MessageFlags.Ephemeral });
          }
        }
        return;
      }
      if (interaction.customId.startsWith('setup_events_edit_schedule_modal_')) {
        try {
          const guildId = interaction.guild?.id;
          if (!guildId) {
            await interaction.reply({ content: 'Error: Not in a server.', flags: MessageFlags.Ephemeral });
            return;
          }
          
          const eventId = parseInt(interaction.customId.replace('setup_events_edit_schedule_modal_', ''));
          const { updateEventNotification, getEventNotificationById } = await import('../database/repositories/eventNotificationsRepo.js');
          const { buildEventNotificationEdit } = await import('./commands/setup/builders/eventNotificationsBuilder.js');
          
          const event = getEventNotificationById(eventId);
          if (!event) {
            await interaction.reply({ content: '❌ Event not found.', flags: MessageFlags.Ephemeral });
            return;
          }
          
          let scheduleText = '';
          // Check if it's interval-based or hourly
          if (event.schedule.intervalMinutes) {
            const intervalMinutes = parseInt(interaction.fields.getTextInputValue('interval_minutes'));
            
            if (isNaN(intervalMinutes) || intervalMinutes < 1) {
              await interaction.reply({ content: '❌ Please enter a valid interval (minimum 1 minute).', flags: MessageFlags.Ephemeral });
              return;
            }
            
            updateEventNotification(eventId, { 
              schedule: { intervalMinutes, timezone: 'GMT' }
            });
            scheduleText = `Every ${intervalMinutes} minutes`;
          } else {
            const hoursStr = interaction.fields.getTextInputValue('hours');
            const minutesStr = interaction.fields.getTextInputValue('minutes');
            
            const hours = hoursStr.split(',').map(h => parseInt(h.trim())).filter(h => !isNaN(h) && h >= 0 && h <= 23);
            const minutes = parseInt(minutesStr);
            
            if (hours.length === 0) {
              await interaction.reply({ content: '❌ Please enter valid hours (0-23).', flags: MessageFlags.Ephemeral });
              return;
            }
            
            if (isNaN(minutes) || minutes < 0 || minutes > 59) {
              await interaction.reply({ content: '❌ Please enter valid minutes (0-59).', flags: MessageFlags.Ephemeral });
              return;
            }
            
            updateEventNotification(eventId, { 
              schedule: { hours, minutes, timezone: 'GMT' }
            });
            
            const minuteStr = minutes.toString().padStart(2, '0');
            const times = hours.map(h => `${h}:${minuteStr}`).join(', ');
            scheduleText = `${times} GMT`;
          }
          
          const updatedEvent = getEventNotificationById(eventId);
          if (interaction.isFromMessage() && updatedEvent) {
            const editView = buildEventNotificationEdit(updatedEvent, interaction.guild);
            await interaction.update({ embeds: editView.embeds, components: editView.components });
          } else {
            await interaction.reply({ 
              content: `✅ Schedule updated to: ${scheduleText}`,
              flags: MessageFlags.Ephemeral 
            });
          }
        } catch (error) {
          console.error('[MODAL] Error handling edit event schedule modal:', error);
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({ content: 'Something went wrong. Try again.', flags: MessageFlags.Ephemeral });
          }
        }
        return;
      }
      if (interaction.customId === 'setup_events_name_modal') {
        try {
          const guildId = interaction.guild?.id;
          if (!guildId) {
            await interaction.reply({ content: 'Error: Not in a server.', flags: MessageFlags.Ephemeral });
            return;
          }
          
          const { setWizardState, getWizardState } = await import('./commands/setup/handlers/wizardStateCache.js');
          const { buildEventNotificationsWizard } = await import('./commands/setup/builders/eventNotificationsBuilder.js');
          
          const eventName = interaction.fields.getTextInputValue('event_name');
          const currentState = getWizardState(interaction.user.id, guildId) || {};
          const newWizardData = { ...currentState, eventName, presetKey: 'custom', wizardStep: 1 };
          
          setWizardState(interaction.user.id, guildId, newWizardData);
          
          if (interaction.isFromMessage()) {
            const wizardView = buildEventNotificationsWizard(1, newWizardData);
            await interaction.update({ embeds: wizardView.embeds, components: wizardView.components });
          } else {
            await interaction.reply({ 
              content: `✅ Event name set to: **${eventName}**`,
              flags: MessageFlags.Ephemeral 
            });
          }
        } catch (error) {
          console.error('[MODAL] Error handling events name modal:', error);
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({ content: 'Something went wrong. Try again.', flags: MessageFlags.Ephemeral });
          }
        }
        return;
      }
      if (interaction.customId === 'setup_events_message_modal') {
        try {
          const guildId = interaction.guild?.id;
          if (!guildId) {
            await interaction.reply({ content: 'Error: Not in a server.', flags: MessageFlags.Ephemeral });
            return;
          }
          
          const { getWizardState, setWizardState } = await import('../bot/commands/setup/handlers/wizardStateCache.js');
          const { buildEventNotificationsWizard } = await import('../bot/commands/setup/builders/eventNotificationsBuilder.js');
          
          const wizardState = getWizardState(interaction.user.id, guildId) || {};
          const message = interaction.fields.getTextInputValue('message');
          const newWizardData = { ...wizardState, messageTemplate: message, wizardStep: 4 };
          
          // Update wizard state in cache
          setWizardState(interaction.user.id, guildId, newWizardData);
          
          const wizardView = buildEventNotificationsWizard(4, newWizardData);
          if (interaction.isFromMessage()) {
            await interaction.update({ embeds: wizardView.embeds, components: wizardView.components });
          } else {
            await interaction.reply({ embeds: wizardView.embeds, components: wizardView.components, flags: MessageFlags.Ephemeral });
          }
        } catch (error) {
          console.error('[MODAL] Error handling events message modal:', error);
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({ content: 'Something went wrong. Try again.', flags: MessageFlags.Ephemeral });
          }
        }
        return;
      }
      if (interaction.customId === 'setup_events_schedule_modal') {
        try {
          const guildId = interaction.guild?.id;
          if (!guildId) {
            await interaction.reply({ content: 'Error: Not in a server.', flags: MessageFlags.Ephemeral });
            return;
          }
          
          const { getWizardState, setWizardState } = await import('../bot/commands/setup/handlers/wizardStateCache.js');
          const { buildEventNotificationsWizard } = await import('../bot/commands/setup/builders/eventNotificationsBuilder.js');
          
          const hoursStr = interaction.fields.getTextInputValue('hours');
          const hours = hoursStr.split(',').map(h => parseInt(h.trim())).filter(h => !isNaN(h) && h >= 0 && h <= 23);
          
          if (hours.length === 0) {
            await interaction.reply({ content: '❌ Please enter valid hours (0-23).', flags: MessageFlags.Ephemeral });
            return;
          }
          
          const wizardState = getWizardState(interaction.user.id, guildId) || {};
          const newWizardData = {
            ...wizardState,
            schedule: { hours, timezone: 'GMT' },
            wizardStep: 5,
          };
          
          // Save complete wizard state to cache
          setWizardState(interaction.user.id, guildId, newWizardData);
          
          const wizardView = buildEventNotificationsWizard(5, newWizardData);
          if (interaction.isFromMessage()) {
            await interaction.update({ embeds: wizardView.embeds, components: wizardView.components });
          } else {
            await interaction.reply({ embeds: wizardView.embeds, components: wizardView.components, flags: MessageFlags.Ephemeral });
          }
        } catch (error) {
          console.error('[MODAL] Error handling events schedule modal:', error);
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({ content: 'Something went wrong. Try again.', flags: MessageFlags.Ephemeral });
          }
        }
        return;
      }
    }

    await handleInteraction(interaction);
    } catch (error: any) {
      const code = error?.code ?? error?.rawError?.code;
      if (code === 10062 || code === 40060) {
        console.warn(`[INTERACTION] Ignored expired/acknowledged interaction (${code})`);
        return;
      }
      console.error('[INTERACTION] Unhandled interaction error:', error);
      if (interaction.isRepliable()) {
        if (interaction.deferred || interaction.replied) {
          await interaction.followUp({ content: '❌ Something went wrong while processing this action.', flags: MessageFlags.Ephemeral }).catch(() => {});
        } else {
          await interaction.reply({ content: '❌ Something went wrong while processing this action.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
      }
    }
  });

  client.on(Events.GuildCreate, async (guild) => {
    if (isBlacklisted(guild.id)) {
      console.log(`[BLACKLIST] Attempted to join blacklisted guild: ${guild.name} (${guild.id})`);
      await guild.leave();
      return;
    }
    console.log(`[GUILD] Joined new guild: ${guild.name} (${guild.id})`);
  });
}

function handleMemberJoin(member: GuildMember): void {
  if (member.user.bot) return;

  const stats = getMemberStats(member.guild.id, member.id);

  if (chance(0.10)) stats.mood += 5;
  if (chance(0.05)) stats.energy -= 5;
  if (chance(0.01)) {
    const stat = ['mood', 'energy', 'activity'][randomInt(0, 2)] as 'mood' | 'energy' | 'activity';
    stats[stat] += randomInt(-10, 10);
  }

  stats.mood = Math.max(0, Math.min(100, stats.mood));
  stats.energy = Math.max(0, Math.min(100, stats.energy));
  stats.activity = Math.max(0, Math.min(100, stats.activity));

  upsertMemberStats(stats);
}
