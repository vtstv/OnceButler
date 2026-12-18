// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Button Handlers
// Licensed under MIT License

import {
  MessageFlags,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  TextChannel,
} from 'discord.js';
import type { ButtonInteraction } from 'discord.js';
import { getGuildSettings, updateGuildSettings, completeSetup } from '../../../../database/repositories/settingsRepo.js';
import { 
  createCustomRoleRule, 
  getCustomRoleRuleById, 
  toggleCustomRoleRule, 
  deleteCustomRoleRule,
  type CustomRoleRule,
} from '../../../../database/repositories/customRolesRepo.js';
import { importRolesToGuild } from '../../../../roles/roleImporter.js';
import { getAllBotRoles, getAllPresetRoleNames } from '../../../../roles/roleRules.js';
import type { RoleCategory } from '../../../../roles/types.js';
import type { SetupCategory, RoleSubCategory } from '../types.js';
import { buildCategoryView } from './viewBuilder.js';
import { buildCustomRoleAddWizard, buildCustomRoleManage, buildCustomRuleEdit } from '../customRolesBuilder.js';
import { formatWelcomeMessage, DEFAULT_WELCOME_MESSAGES, DEFAULT_LEAVE_MESSAGES } from '../welcomeBuilder.js';
import { createRolesByCategory, deleteRolesByCategory, getGuildRoles } from '../roleBuilders.js';
import { postOrUpdateTempVoiceInterface } from '../../../../voice/tempVoiceInterface.js';
import { buildLevelingAddRole, buildLevelingManageRoles, buildReactionRolesManage } from '../newModulesBuilders.js';
import type { ButtonResult, LevelingRoleData } from './types.js';
import { handleEventNotificationsButton } from './eventNotificationsHandlers.js';

export async function handleButton(
  i: ButtonInteraction,
  guildId: string,
  settings: any,
  currentCategory: SetupCategory,
  currentRoleSubCategory: RoleSubCategory,
  wizardStep: number,
  wizardData: Partial<CustomRoleRule>,
  levelingRoleToAdd: LevelingRoleData
): Promise<ButtonResult> {
  const result = await handleToggleButtons(i, guildId, settings);
  if (result) return result;

  const modalResult = await handleModalButtons(i, settings);
  if (modalResult) return modalResult;

  const moduleResult = await handleModuleButtons(i, guildId, settings, currentRoleSubCategory);
  if (moduleResult) return moduleResult;

  const wizardResult = await handleWizardButtons(i, guildId, settings, currentRoleSubCategory, wizardData);
  if (wizardResult) return wizardResult;

  const roleResult = await handleRoleManagementButtons(i, guildId, settings, currentCategory, currentRoleSubCategory);
  if (roleResult) return roleResult;

  const dynamicResult = await handleDynamicButtons(i, guildId, settings, currentRoleSubCategory);
  if (dynamicResult) return dynamicResult;

  const eventNotificationsResult = await handleEventNotificationsButton(i, guildId, settings, currentRoleSubCategory, wizardData);
  if (eventNotificationsResult) return eventNotificationsResult;

  return { shouldReturn: false };
}

async function handleToggleButtons(
  i: ButtonInteraction,
  guildId: string,
  settings: any
): Promise<ButtonResult | null> {
  // Special handling for Twitch Drops toggle - validate API connection before enabling
  if (i.customId === 'setup_toggle_twitchdrops') {
    if (!settings.enableTwitchDrops) {
      // Trying to enable - validate first
      const { getGlobalTwitchDropsConfig } = await import('../../../../database/repositories/botSettingsRepo.js');
      const { getGuildTwitchDropsGames } = await import('../../../../database/repositories/guildTwitchDropsGamesRepo.js');
      const globalCfg = getGlobalTwitchDropsConfig();
      const customGames = getGuildTwitchDropsGames(guildId);
      const hasAnyChannel = Boolean(settings.twitchDropsChannelId) || customGames.some(g => g.isActive && Boolean(g.channelId));
      if (!globalCfg.apiUrl || !globalCfg.apiKey || !hasAnyChannel) {
        await i.reply({ 
          content: '❌ Cannot enable Twitch Drops. Global notifier (Bot Admin Console) and a notification channel must be configured first.', 
          flags: MessageFlags.Ephemeral 
        });
        return { shouldReturn: true };
      }
      
      // Test API connection
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        const { fetchDropsForGameDetailed, fetchAllDrops } = await import('../../../../twitchdrops/twitchDropsApi.js');
        const targetGame = customGames.find(g => g.isActive)?.gameName ?? 'Once Human';
        const gameRes = await fetchDropsForGameDetailed(globalCfg, targetGame);
        const ok = gameRes.ok || Boolean((await fetchAllDrops(globalCfg))?.success);
        
        if (!ok) {
          await i.editReply({ content: '❌ Global Twitch Drops API connection test failed. Check Bot Admin Console settings.' });
          return { shouldReturn: true };
        }
        
        // Connection successful, enable the module
        updateGuildSettings(guildId, { enableTwitchDrops: true });
        await i.editReply({ content: '✅ Twitch Drops enabled successfully!' });
        return { shouldReturn: false };
      } catch (error) {
        console.error('[TWITCH DROPS TOGGLE]', error);
        await i.editReply({ content: `❌ API connection test failed: ${(error as Error).message}` });
        return { shouldReturn: true };
      }
    } else {
      // Disabling - no validation needed
      updateGuildSettings(guildId, { enableTwitchDrops: false });
      return { shouldReturn: false };
    }
  }

  if (i.customId === 'setup_toggle_steamnews_mode') {
    const nextMode = settings.steamNewsMode === 'original' ? 'localized' : 'original';
    updateGuildSettings(guildId, { steamNewsMode: nextMode });
    return { shouldReturn: false };
  }

  const toggleMappings: Record<string, string> = {
    'setup_toggle_dynamicroles': 'enableDynamicRoles',
    'setup_toggle_colors': 'enableRoleColors',
    'setup_toggle_chaos': 'enableChaosRoles',
    'setup_toggle_achievements': 'enableAchievements',
    'setup_toggle_autoleaderboard': 'enableAutoLeaderboard',
    'setup_toggle_welcome': 'enableWelcome',
    'setup_welcome_toggle_leave': 'enableLeaveMessages',
    'setup_toggle_economy': 'enableEconomy',
    'setup_toggle_giveaways': 'enableGiveaways',
    'setup_toggle_giveaway_dm': 'giveawayDmWinners',
    'setup_toggle_reactionroles': 'enableReactionRoles',
    'setup_toggle_leveling': 'enableLeveling',
    'setup_toggle_leveling_stack': 'levelingStackRoles',
    'setup_toggle_leveling_announce': 'levelingAnnounceLevelUp',
    'setup_toggle_imagegen': 'enableImageGen',
    'setup_toggle_tempvoice': 'enableTempVoice',
    'setup_toggle_steamnews': 'enableSteamNews',
    'setup_ai_toggle': 'enableAI',
    'setup_ai_allchannels': 'aiAllowAllChannels',
    'setup_ai_dms': 'aiAllowDMs',
    'setup_ai_replytrigger': 'aiAllowReplyTrigger',
  };

  const settingKey = toggleMappings[i.customId];
  if (settingKey) {
    updateGuildSettings(guildId, { [settingKey]: !settings[settingKey] });
    return { shouldReturn: false };
  }

  return null;
}

async function handleModalButtons(
  i: ButtonInteraction,
  settings: any
): Promise<ButtonResult | null> {
  switch (i.customId) {
    case 'setup_tempvoice_name_modal': {
      const modal = new ModalBuilder()
        .setCustomId('setup_tempvoice_name_modal')
        .setTitle('📝 Channel Name Template');
      
      const nameInput = new TextInputBuilder()
        .setCustomId('name_template')
        .setLabel('Name Template')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('🔊 {user}')
        .setValue(settings.tempVoiceNameTemplate)
        .setRequired(true)
        .setMaxLength(50);
      
      modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(nameInput));
      await i.showModal(modal);
      return { shouldReturn: true };
    }

    case 'setup_imagegen_api': {
      const modal = new ModalBuilder()
        .setCustomId('setup_imagegen_api_modal')
        .setTitle('🔑 Cloudflare API Key');
      
      const apiKeyInput = new TextInputBuilder()
        .setCustomId('api_key')
        .setLabel('API Key')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Enter your Cloudflare API Token')
        .setRequired(true)
        .setMaxLength(100);
      
      modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(apiKeyInput));
      await i.showModal(modal);
      return { shouldReturn: true };
    }

    case 'setup_imagegen_account': {
      const modal = new ModalBuilder()
        .setCustomId('setup_imagegen_account_modal')
        .setTitle('🆔 Cloudflare Account ID');
      
      const accountInput = new TextInputBuilder()
        .setCustomId('account_id')
        .setLabel('Account ID')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Enter your Cloudflare Account ID')
        .setRequired(true)
        .setMaxLength(50);
      
      modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(accountInput));
      await i.showModal(modal);
      return { shouldReturn: true };
    }

    case 'setup_steamnews_apikey_modal': {
      const modal = new ModalBuilder()
        .setCustomId('setup_steamnews_gemini_modal')
        .setTitle('🔑 Gemini API Key');
      
      const apiKeyInput = new TextInputBuilder()
        .setCustomId('gemini_key')
        .setLabel('Gemini API Key')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Enter your Google Gemini API key')
        .setRequired(true)
        .setMaxLength(100);
      
      modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(apiKeyInput));
      await i.showModal(modal);
      return { shouldReturn: true };
    }

    case 'setup_steamnews_add_game_modal': {
      const modal = new ModalBuilder()
        .setCustomId('setup_steamnews_add_game_submit')
        .setTitle('🎮 Add Steam Game for News');

      const appIdInput = new TextInputBuilder()
        .setCustomId('steam_app_id')
        .setLabel('Steam AppID (e.g. 2139460, 252490)')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('2139460')
        .setRequired(true)
        .setMaxLength(12);

      const nameInput = new TextInputBuilder()
        .setCustomId('steam_game_name')
        .setLabel('Game Name (Leave blank to auto-fetch)')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Once Human')
        .setRequired(false)
        .setMaxLength(100);

      const channelInput = new TextInputBuilder()
        .setCustomId('steam_channel_id')
        .setLabel('Channel ID (Optional: blank for default)')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Discord Channel ID')
        .setRequired(false)
        .setMaxLength(30);

      modal.addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(appIdInput),
        new ActionRowBuilder<TextInputBuilder>().addComponents(nameInput),
        new ActionRowBuilder<TextInputBuilder>().addComponents(channelInput)
      );
      await i.showModal(modal);
      return { shouldReturn: true };
    }

    case 'setup_ai_apikey': {
      const modal = new ModalBuilder()
        .setCustomId('setup_ai_apikey_modal')
        .setTitle('🔑 AI API Key');
      
      const apiKeyInput = new TextInputBuilder()
        .setCustomId('api_key')
        .setLabel('API Key')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Enter your API key')
        .setRequired(true)
        .setMaxLength(100);
      
      modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(apiKeyInput));
      await i.showModal(modal);
      return { shouldReturn: true };
    }

    case 'setup_ai_accountid': {
      const modal = new ModalBuilder()
        .setCustomId('setup_ai_accountid_modal')
        .setTitle('🆔 Cloudflare Account ID');
      
      const accountInput = new TextInputBuilder()
        .setCustomId('account_id')
        .setLabel('Account ID')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Enter your Cloudflare Account ID')
        .setRequired(true)
        .setMaxLength(50);
      
      modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(accountInput));
      await i.showModal(modal);
      return { shouldReturn: true };
    }
  }

  return null;
}

async function handleModuleButtons(
  i: ButtonInteraction,
  guildId: string,
  settings: any,
  currentRoleSubCategory: RoleSubCategory
): Promise<ButtonResult | null> {
  switch (i.customId) {
    case 'setup_leveling_add_role': {
      const addView = buildLevelingAddRole(settings);
      await i.update({ embeds: addView.embeds, components: addView.components });
      return { shouldReturn: true, levelingRoleToAdd: {} };
    }

    case 'setup_leveling_manage_roles': {
      const manageView = buildLevelingManageRoles(settings, i.guild!);
      await i.update({ embeds: manageView.embeds, components: manageView.components });
      return { shouldReturn: true };
    }

    case 'setup_reactionroles_manage': {
      const manageView = buildReactionRolesManage(guildId, i.guild!);
      await i.update({ embeds: manageView.embeds, components: manageView.components });
      return { shouldReturn: true };
    }

    case 'setup_complete':
      completeSetup(guildId);
      return { shouldReturn: false };

    case 'setup_back':
    case 'setup_main': {
      const view = buildCategoryView('main', settings, i.guild!, currentRoleSubCategory);
      await i.update({ embeds: view.embeds, components: view.components });
      return { shouldReturn: true, category: 'main' };
    }

    case 'setup_welcome_test':
      return handleWelcomeTest(i, settings);

    case 'setup_welcome_clear_role': {
      updateGuildSettings(guildId, { welcomeRoleId: null });
      const newSettings = getGuildSettings(guildId);
      const view = buildCategoryView('welcome', newSettings, i.guild!, currentRoleSubCategory);
      await i.update({ embeds: view.embeds, components: view.components });
      await i.followUp({ content: '✅ Auto-role cleared!', flags: MessageFlags.Ephemeral });
      return { shouldReturn: true };
    }

    case 'setup_steamnews_test':
      return handleSteamNewsTest(i, guildId, settings);

    case 'setup_steamnews_force':
      return handleSteamNewsForce(i, guildId, settings);

    case 'setup_twitchdrops_test':
      return handleTwitchDropsTest(i, guildId, settings);

    case 'setup_ai_test':
      return handleAITest(i, guildId, settings);

    case 'setup_ai_provider':
      return handleAIProviderSelect(i, settings);

    case 'setup_tempvoice_post_interface': {
      if (!settings.tempVoiceControlChannelId) {
        await i.reply({ content: '❌ Please select an Interface text channel first!', flags: MessageFlags.Ephemeral });
        return { shouldReturn: true };
      }
      const msg = await postOrUpdateTempVoiceInterface(i.guild!, settings.tempVoiceControlChannelId);
      if (msg) {
        await i.reply({ content: `✅ TempVoice Interface control panel has been posted/updated in <#${settings.tempVoiceControlChannelId}>!`, flags: MessageFlags.Ephemeral });
      } else {
        await i.reply({ content: '❌ Failed to post interface message. Check bot permissions in that channel.', flags: MessageFlags.Ephemeral });
      }
      return { shouldReturn: true };
    }
  }

  return null;
}

async function handleWelcomeTest(
  i: ButtonInteraction,
  settings: any
): Promise<ButtonResult> {
  if (!settings.welcomeChannelId) {
    await i.reply({ content: '❌ Please select a welcome channel first!', flags: MessageFlags.Ephemeral });
    return { shouldReturn: true };
  }
  
  const welcomeChannel = i.guild!.channels.cache.get(settings.welcomeChannelId) as TextChannel;
  if (!welcomeChannel) {
    await i.reply({ content: '❌ Welcome channel not found!', flags: MessageFlags.Ephemeral });
    return { shouldReturn: true };
  }
  
  const memberCount = i.guild!.memberCount;
  const welcomeMsg = formatWelcomeMessage(settings.welcomeMessage || DEFAULT_WELCOME_MESSAGES.en, i.member as any, i.guild!.name, memberCount);
  const leaveMsg = formatWelcomeMessage(settings.leaveMessage || DEFAULT_LEAVE_MESSAGES.en, i.member as any, i.guild!.name, memberCount);
  
  const testEmbed = new EmbedBuilder()
    .setTitle('🧪 Test Messages Preview')
    .setColor(0x5865F2)
    .addFields(
      { name: '👋 Welcome Message', value: welcomeMsg, inline: false },
      { name: '🚪 Leave Message', value: leaveMsg, inline: false },
    )
    .setFooter({ text: 'This is a preview - no message was sent' });
  
  await i.reply({ embeds: [testEmbed], flags: MessageFlags.Ephemeral });
  return { shouldReturn: true };
}

async function handleWizardButtons(
  i: ButtonInteraction,
  guildId: string,
  settings: any,
  currentRoleSubCategory: RoleSubCategory,
  wizardData: Partial<CustomRoleRule>
): Promise<ButtonResult | null> {
  switch (i.customId) {
    case 'setup_customroles_wizard_confirm': {
      if (!wizardData.roleId || !wizardData.roleName || !wizardData.statType || !wizardData.operator || wizardData.value === undefined) {
        await i.reply({ content: '❌ Missing required fields. Please start over.', flags: MessageFlags.Ephemeral });
        return { shouldReturn: true };
      }
      
      try {
        const roleName = wizardData.roleName;
        createCustomRoleRule(
          guildId,
          wizardData.roleId,
          wizardData.roleName,
          wizardData.statType,
          wizardData.operator,
          wizardData.value,
          wizardData.isTemporary ?? false,
          wizardData.durationMinutes ?? null,
          i.user.id
        );
        const newSettings = getGuildSettings(guildId);
        const view = buildCategoryView('customRoles', newSettings, i.guild!, currentRoleSubCategory);
        await i.update({ embeds: view.embeds, components: view.components });
        await i.followUp({ content: `✅ Custom role rule created for **${roleName}**!`, flags: MessageFlags.Ephemeral });
      } catch (err) {
        console.error('[CustomRoles] Error creating rule:', err);
        if (!i.replied && !i.deferred) {
          await i.reply({ content: '❌ Failed to create rule.', flags: MessageFlags.Ephemeral });
        }
      }
      return { shouldReturn: true, wizardStep: 0, wizardData: {} };
    }

    case 'setup_customroles_add': {
      const wizardView = buildCustomRoleAddWizard(0, guildId, {});
      await i.update({ embeds: wizardView.embeds, components: wizardView.components });
      return { shouldReturn: true, category: 'customRoles' };
    }

    case 'setup_customroles_manage': {
      const manageView = buildCustomRoleManage(guildId);
      await i.update({ embeds: manageView.embeds, components: manageView.components });
      return { shouldReturn: true };
    }

    case 'setup_customroles_wizard_cancel': {
      const newSettings = getGuildSettings(guildId);
      const view = buildCategoryView('customRoles', newSettings, i.guild!, currentRoleSubCategory);
      await i.update({ embeds: view.embeds, components: view.components });
      return { shouldReturn: true };
    }
  }

  return null;
}

async function handleRoleManagementButtons(
  i: ButtonInteraction,
  guildId: string,
  settings: any,
  currentCategory: SetupCategory,
  currentRoleSubCategory: RoleSubCategory
): Promise<ButtonResult | null> {
  switch (i.customId) {
    case 'setup_roles_create_all': {
      const loadingEmbed = new EmbedBuilder()
        .setTitle('⏳ Creating Bot Roles...')
        .setDescription('Creating preset roles for the server. This may take a few moments due to Discord rate limits.\nPlease wait...')
        .setColor(0x5865F2);

      await i.update({ embeds: [loadingEmbed], components: [] });
      const created = await importRolesToGuild(i.guild!);
      const resultEmbed = new EmbedBuilder()
        .setTitle('📥 Role Import Complete')
        .setDescription(created.length > 0 
          ? `Created **${created.length}** roles:\n${created.slice(0, 15).map((r: string) => `• ${r}`).join('\n')}${created.length > 15 ? `\n*...and ${created.length - 15} more*` : ''}`
          : 'All roles already exist.')
        .setColor(0x00FF00);

      const newSettings = getGuildSettings(guildId);
      const view = buildCategoryView('roles', newSettings, i.guild!, currentRoleSubCategory);
      try {
        await i.editReply({ embeds: [resultEmbed, ...view.embeds], components: view.components });
      } catch (err) {
        console.warn('[SETUP] editReply failed, attempting message.edit:', err);
        try {
          await (i.message as any)?.edit?.({ embeds: [resultEmbed, ...view.embeds], components: view.components });
        } catch {}
      }
      return { shouldReturn: true };
    }

    case 'setup_roles_delete_unused': {
      const loadingEmbed = new EmbedBuilder()
        .setTitle('⏳ Deleting Bot Roles...')
        .setDescription('Deleting preset roles from the server. This may take a few moments due to Discord rate limits.\nPlease wait...')
        .setColor(0xFFAA00);

      await i.update({ embeds: [loadingEmbed], components: [] });

      try {
        await i.guild!.roles.fetch();
      } catch {}

      const botRoles = getAllPresetRoleNames();
      const allRoles = getGuildRoles(i.guild);
      const matchingRoles = allRoles.filter((r: any) => botRoles.includes(r.name) && !r.managed && r.editable !== false);

      const deleted: string[] = [];
      for (const role of matchingRoles) {
        try {
          await role.delete('OnceButler role cleanup');
          deleted.push(role.name);
        } catch (err) {
          console.error(`Failed to delete role ${role.name}:`, err);
        }
      }
      
      const resultEmbed = new EmbedBuilder()
        .setTitle('🗑️ Role Cleanup Complete')
        .setDescription(deleted.length > 0 
          ? `Deleted **${deleted.length}** roles:\n${deleted.slice(0, 15).map(r => `• ${r}`).join('\n')}${deleted.length > 15 ? `\n*...and ${deleted.length - 15} more*` : ''}`
          : 'No bot roles found to delete.')
        .setColor(deleted.length > 0 ? 0x00FF00 : 0xFF6600);

      const newSettings = getGuildSettings(guildId);
      const view = buildCategoryView(currentCategory, newSettings, i.guild!, currentRoleSubCategory);
      try {
        await i.editReply({ embeds: [resultEmbed, ...view.embeds], components: view.components });
      } catch (err) {
        console.warn('[SETUP] editReply failed, attempting message.edit:', err);
        try {
          await (i.message as any)?.edit?.({ embeds: [resultEmbed, ...view.embeds], components: view.components });
        } catch {}
      }
      return { shouldReturn: true };
    }
  }

  return null;
}

async function handleDynamicButtons(
  i: ButtonInteraction,
  guildId: string,
  settings: any,
  currentRoleSubCategory: RoleSubCategory
): Promise<ButtonResult | null> {
  if (i.customId.startsWith('setup_customroles_toggle_')) {
    const ruleId = parseInt(i.customId.replace('setup_customroles_toggle_', ''));
    toggleCustomRoleRule(ruleId);
    const rule = getCustomRoleRuleById(ruleId);
    if (rule) {
      const editView = buildCustomRuleEdit(rule);
      await i.update({ embeds: editView.embeds, components: editView.components });
    }
    return { shouldReturn: true };
  }

  if (i.customId.startsWith('setup_customroles_delete_')) {
    const ruleId = parseInt(i.customId.replace('setup_customroles_delete_', ''));
    deleteCustomRoleRule(ruleId);
    const newSettings = getGuildSettings(guildId);
    const view = buildCategoryView('customRoles', newSettings, i.guild!, currentRoleSubCategory);
    await i.update({ embeds: view.embeds, components: view.components });
    return { shouldReturn: true };
  }

  if (i.customId.startsWith('setup_roles_create_') && i.customId !== 'setup_roles_create_all') {
    const category = i.customId.replace('setup_roles_create_', '') as RoleCategory;
    const loadingEmbed = new EmbedBuilder()
      .setTitle(`⏳ Creating ${category.charAt(0).toUpperCase() + category.slice(1)} Roles...`)
      .setDescription(`Creating ${category} roles. Please wait...`)
      .setColor(0x5865F2);

    await i.update({ embeds: [loadingEmbed], components: [] });
    const created = await createRolesByCategory(i.guild!, settings, category);
    const resultEmbed = new EmbedBuilder()
      .setTitle(`📥 ${category.charAt(0).toUpperCase() + category.slice(1)} Roles Created`)
      .setDescription(created.length > 0 
        ? `Created **${created.length}** roles:\n${created.map(r => `• ${r}`).join('\n')}`
        : 'All roles in this category already exist.')
      .setColor(0x00FF00);
      
    const newSettings = getGuildSettings(guildId);
    const view = buildCategoryView('roles', newSettings, i.guild!, currentRoleSubCategory);
    try {
      await i.editReply({ embeds: [resultEmbed, ...view.embeds], components: view.components });
    } catch (err) {
      try {
        await (i.message as any)?.edit?.({ embeds: [resultEmbed, ...view.embeds], components: view.components });
      } catch {}
    }
    return { shouldReturn: true };
  }

  if (i.customId.startsWith('setup_roles_delete_') && i.customId !== 'setup_roles_delete_unused' && i.customId !== 'setup_roles_delete_single') {
    const category = i.customId.replace('setup_roles_delete_', '') as RoleCategory;
    const loadingEmbed = new EmbedBuilder()
      .setTitle(`⏳ Deleting ${category.charAt(0).toUpperCase() + category.slice(1)} Roles...`)
      .setDescription(`Deleting ${category} roles from the server. Please wait...`)
      .setColor(0xFFAA00);

    await i.update({ embeds: [loadingEmbed], components: [] });
    const deleted = await deleteRolesByCategory(i.guild!, settings, category);
    const resultEmbed = new EmbedBuilder()
      .setTitle(`🗑️ ${category.charAt(0).toUpperCase() + category.slice(1)} Roles Deleted`)
      .setDescription(deleted.length > 0 
        ? `Deleted **${deleted.length}** roles:\n${deleted.map(r => `• ${r}`).join('\n')}`
        : 'No roles found to delete in this category.')
      .setColor(deleted.length > 0 ? 0x00FF00 : 0xFF6600);

    const newSettings = getGuildSettings(guildId);
    const view = buildCategoryView('roles', newSettings, i.guild!, currentRoleSubCategory);
    try {
      await i.editReply({ embeds: [resultEmbed, ...view.embeds], components: view.components });
    } catch (err) {
      try {
        await (i.message as any)?.edit?.({ embeds: [resultEmbed, ...view.embeds], components: view.components });
      } catch {}
    }
    return { shouldReturn: true };
  }

  return null;
}

async function handleSteamNewsTest(
  i: ButtonInteraction,
  guildId: string,
  settings: any
): Promise<ButtonResult> {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  
  try {
    const { fetchSteamNews, cleanSteamContent, filterRaidZoneContent, isUpdateNews } = await import('../../../../steamnews/steamNewsApi.js');
    const { translateAndSummarize } = await import('../../../../steamnews/geminiService.js');
    const { ONCE_HUMAN_CONFIG } = await import('../../../../steamnews/types.js');
    
    const newsItems = await fetchSteamNews(ONCE_HUMAN_CONFIG);
    if (newsItems.length === 0) {
      await i.editReply({ content: '❌ Failed to fetch Steam news. Check your connection.' });
      return { shouldReturn: true };
    }
    
    const updateNews = newsItems.filter(item => isUpdateNews(item, ONCE_HUMAN_CONFIG));
    if (updateNews.length === 0) {
      await i.editReply({ content: '⚠️ No update news found. Try again later.' });
      return { shouldReturn: true };
    }
    
    const latest = updateNews[0];
    const cleaned = filterRaidZoneContent(cleanSteamContent(latest.contents));
    
    // Convert dates to Discord timestamps before sending to Gemini
    const { replaceDatesWithTimestamps } = await import('../../../../steamnews/dateParser.js');
    const { sanitizeNewsDates } = await import('../../../../steamnews/steamNewsService.js');
    const contentWithTimestamps = replaceDatesWithTimestamps(cleaned, latest.date);
    
    const mode = settings.steamNewsMode ?? 'localized';
    const useAi = settings.steamNewsUseAi !== false;
    const aiProvider = settings.steamNewsAiProvider === 'tokenharbor' ? 'tokenharbor' : 'gemini';
    let translated: string | null = null;
    if (useAi && aiProvider === 'tokenharbor' && settings.steamNewsTokenHarborKey) {
      const { translateAndSummarizeWithTokenHarbor } = await import('../../../../steamnews/tokenHarborNews.js');
      translated = await translateAndSummarizeWithTokenHarbor(
        contentWithTimestamps,
        settings.steamNewsTokenHarborKey,
        latest,
        'Once Human',
        settings.steamNewsTokenHarborModel,
        mode
      );
    } else if (useAi && aiProvider === 'gemini' && settings.steamNewsGeminiKey) {
      translated = await translateAndSummarize(
        contentWithTimestamps,
        settings.steamNewsGeminiKey,
        latest,
        'Once Human',
        undefined,
        mode
      );
    } else if (useAi && mode === 'localized') {
      const label = aiProvider === 'tokenharbor' ? 'Token Harbor' : 'Gemini';
      await i.editReply({ content: `❌ ${label} API key not set (required for localized mode).` });
      return { shouldReturn: true };
    }
    if (!translated && (!useAi || mode === 'original')) {
      const { formatOriginalNewsBody } = await import('../../../../steamnews/steamNewsService.js');
      translated = formatOriginalNewsBody(contentWithTimestamps);
    }
    if (!translated) {
      const label = aiProvider === 'tokenharbor' ? 'Token Harbor' : 'Gemini';
      await i.editReply({ content: `❌ Failed to process with ${label}. Check your API key.` });
      return { shouldReturn: true };
    }

    const sanitized = sanitizeNewsDates(translated, latest.date);
    
    // Format as regular message (same as actual posts)
    const header = `# 📰 ${latest.title}\n🔗 <${latest.url}>\n\n`;
    const footer = `\n\n─────────────────────────────\n*Test successful! | Once Human*`;
    
    // Split into chunks if needed (Discord message limit is 2000)
    const maxLength = 1900;
    const messages: string[] = [];
    let remaining = sanitized;
    let isFirst = true;
    
    while (remaining.length > 0) {
      let chunk: string;
      const availableLength = isFirst ? maxLength - header.length : maxLength;
      
      if (remaining.length <= availableLength) {
        chunk = remaining;
        remaining = '';
      } else {
        let breakPoint = remaining.lastIndexOf('\n', availableLength);
        if (breakPoint < availableLength * 0.5) {
          breakPoint = remaining.lastIndexOf(' ', availableLength);
        }
        if (breakPoint < availableLength * 0.3) {
          breakPoint = availableLength;
        }
        chunk = remaining.slice(0, breakPoint);
        remaining = remaining.slice(breakPoint).trim();
      }
      
      if (isFirst) {
        messages.push(header + chunk + (remaining.length === 0 ? footer : ''));
        isFirst = false;
      } else {
        messages.push(chunk + (remaining.length === 0 ? footer : ''));
      }
    }
    
    // Send first message as reply, rest as follow-ups
    await i.editReply({ content: messages[0] });
    
    // Send additional messages if content was split
    for (let idx = 1; idx < messages.length; idx++) {
      await i.followUp({ content: messages[idx], flags: MessageFlags.Ephemeral });
    }
  } catch (error) {
    console.error('[STEAM NEWS TEST]', error);
    await i.editReply({ content: `❌ Error: ${(error as Error).message}` });
  }
  
  return { shouldReturn: true };
}

async function handleSteamNewsForce(
  i: ButtonInteraction,
  guildId: string,
  settings: any
): Promise<ButtonResult> {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  
  try {
    const mode = settings.steamNewsMode ?? 'localized';
    const useAi = settings.steamNewsUseAi !== false;
    const aiProvider = settings.steamNewsAiProvider === 'tokenharbor' ? 'tokenharbor' : 'gemini';
    const hasActiveKey = aiProvider === 'tokenharbor'
      ? Boolean(settings.steamNewsTokenHarborKey?.trim())
      : Boolean(settings.steamNewsGeminiKey?.trim());
    if (!settings.steamNewsChannelId || (useAi && mode === 'localized' && !hasActiveKey)) {
      const label = aiProvider === 'tokenharbor' ? 'Token Harbor' : 'Gemini';
      await i.editReply({ content: `❌ Steam News is not fully configured. Set channel (and ${label} API key for AI localized mode) first.` });
      return { shouldReturn: true };
    }
    
    const { forceSteamNewsPost } = await import('../../../../steamnews/index.js');
    
    const postedCount = await forceSteamNewsPost(
      i.client,
      guildId,
      settings.steamNewsChannelId,
      settings.steamNewsGeminiKey ?? null
    );
    
    if (postedCount > 0) {
      await i.editReply({ 
        content: `✅ Posted ${postedCount} news item(s) to <#${settings.steamNewsChannelId}>!` 
      });
    } else {
      await i.editReply({ 
        content: '⚠️ No update news found to post. Try again later when there are new updates on Steam.' 
      });
    }
  } catch (error) {
    console.error('[STEAM NEWS FORCE]', error);
    await i.editReply({ content: `❌ Error: ${(error as Error).message}` });
  }
  
  return { shouldReturn: true };
}

async function handleTwitchDropsTest(
  i: ButtonInteraction,
  guildId: string,
  settings: any
): Promise<ButtonResult> {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  
  try {
    const { getGlobalTwitchDropsConfig } = await import('../../../../database/repositories/botSettingsRepo.js');
    const config = getGlobalTwitchDropsConfig();
    if (!config.apiUrl || !config.apiKey) {
      await i.editReply({ content: '❌ Global Twitch Drops Notifier is not configured in Bot Admin Console.' });
      return { shouldReturn: true };
    }
    
    const { fetchDropsForGameDetailed, fetchAllDrops } = await import('../../../../twitchdrops/twitchDropsApi.js');
    const { buildCampaignEmbed, filterCampaignsForGame } = await import('../../../../twitchdrops/twitchDropsService.js');
    const { getGuildTwitchDropsGames } = await import('../../../../database/repositories/guildTwitchDropsGamesRepo.js');

    const customGames = getGuildTwitchDropsGames(guildId).filter(g => g.isActive);
    const gamesToCheck = customGames.length > 0
      ? customGames.map(g => g.gameName)
      : (settings.twitchDropsCustomized ? [] : ['Once Human']);

    if (gamesToCheck.length === 0) {
      await i.editReply({ content: '⚠️ No active Twitch Drops games configured for this server.' });
      return { shouldReturn: true };
    }

    const foundByGame: Array<{ gameName: string; campaigns: any[]; error?: string }> = [];
    let anySuccess = false;
    let saw404 = false;

    for (const gameName of gamesToCheck) {
      const res = await fetchDropsForGameDetailed(config, gameName);
      if (res.ok) {
        anySuccess = true;
        const filtered = filterCampaignsForGame(res.data.campaigns, gameName);
        foundByGame.push({
          gameName: filtered[0]?.game?.displayName || res.data.gameName || gameName,
          campaigns: filtered,
        });
      } else if (res.status === 404) {
        saw404 = true;
      } else {
        foundByGame.push({ gameName, campaigns: [], error: res.message });
      }
    }

    if (!anySuccess && saw404) {
      const fallback = await fetchAllDrops(config);
      if (!fallback || !fallback.success) {
        await i.editReply({ content: '❌ Failed to connect to API. Check your API URL and key.' });
        return { shouldReturn: true };
      }
      anySuccess = true;
      const allCampaigns = fallback.games.flatMap(g => g.campaigns);
      for (const gameName of gamesToCheck) {
        const filtered = filterCampaignsForGame(allCampaigns, gameName);
        foundByGame.push({
          gameName: filtered[0]?.game?.displayName || gameName,
          campaigns: filtered,
        });
      }
    } else if (!anySuccess) {
      const firstErr = foundByGame.find(g => g.error)?.error || 'Check your API URL and key.';
      await i.editReply({ content: `❌ Failed to connect to API: ${firstErr}` });
      return { shouldReturn: true };
    }
    
    const totalCampaigns = foundByGame.reduce((sum, game) => sum + game.campaigns.length, 0);
    const gamesList = foundByGame
      .map(game => game.error ? `• ${game.gameName}: ❌ ${game.error}` : `• ${game.gameName}: ${game.campaigns.length} campaign(s)`)
      .join('\n');
    
    await i.editReply({ 
      content: `✅ **API Connection Successful!**\n\n**Monitored Games:** ${foundByGame.length}\n**Active Campaigns:** ${totalCampaigns}\n\n${gamesList || 'No campaigns found'}` 
    });
    
    // Send detailed campaign embeds (capped to avoid excessive Discord followUps)
    let sent = 0;
    for (const game of foundByGame) {
      for (const campaign of game.campaigns) {
        if (sent >= 5) break;
        const embed = buildCampaignEmbed(game.gameName, campaign);
        await i.followUp({ embeds: [embed], flags: MessageFlags.Ephemeral });
        sent++;
      }
      if (sent >= 5) break;
    }
  } catch (error) {
    console.error('[TWITCH DROPS TEST]', error);
    await i.editReply({ content: `❌ Error: ${(error as Error).message}` });
  }
  
  return { shouldReturn: true };
}

async function handleAITest(
  i: ButtonInteraction,
  guildId: string,
  settings: any
): Promise<ButtonResult> {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  
  try {
    if (!settings.aiApiKey) {
      await i.editReply({ content: '❌ AI API key not set.' });
      return { shouldReturn: true };
    }
    
    if (settings.aiProvider === 'cloudflare' && !settings.aiAccountId) {
      await i.editReply({ content: '❌ Cloudflare Account ID not set (required for Cloudflare provider).' });
      return { shouldReturn: true };
    }
    
    const { chat } = await import('../../../../ai/aiService.js');
    
    const response = await chat({
      provider: settings.aiProvider,
      apiKey: settings.aiApiKey,
      accountId: settings.aiAccountId ?? undefined,
      model: settings.aiModel ?? undefined,
    }, {
      prompt: 'Say "Hello! AI is working correctly!" in a friendly way with an emoji.',
      maxTokens: 100,
    });
    
    if (!response.success) {
      await i.editReply({ content: `❌ AI Error: ${response.error}` });
      return { shouldReturn: true };
    }
    
    await i.editReply({ 
      content: `✅ **AI Test Successful!**\n\n**Provider:** ${settings.aiProvider}\n**Response:** ${response.content}` 
    });
  } catch (error) {
    console.error('[AI TEST]', error);
    await i.editReply({ content: `❌ Error: ${(error as Error).message}` });
  }
  
  return { shouldReturn: true };
}

async function handleAIProviderSelect(
  i: ButtonInteraction,
  settings: any
): Promise<ButtonResult> {
  const { buildAIProviderSelect } = await import('../builders/aiBuilder.js');
  const selectRow = buildAIProviderSelect(settings.aiProvider);
  
  await i.reply({
    content: '🔄 **Select AI Provider:**',
    components: [selectRow],
    flags: MessageFlags.Ephemeral,
  });
  
  return { shouldReturn: true };
}
