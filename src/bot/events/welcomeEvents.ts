// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Welcome/Leave Event Handler
// Licensed under MIT License

import { GuildMember, TextChannel, EmbedBuilder } from 'discord.js';
import { getGuildSettings } from '../../database/repositories/settingsRepo.js';
import { isSafeExternalHttpUrl } from '../../api/utils/validators.js';
import { resolveModuleLocale } from '../../utils/i18n.js';
import { formatWelcomeMessage, DEFAULT_WELCOME_MESSAGES, DEFAULT_LEAVE_MESSAGES } from '../commands/setup/welcomeBuilder.js';

function applyEmbedImage(embed: EmbedBuilder, url: string | null | undefined): void {
  if (url && isSafeExternalHttpUrl(url)) {
    embed.setImage(url);
  }
}

export async function handleGuildMemberAdd(member: GuildMember): Promise<void> {
  const settings = getGuildSettings(member.guild.id);
  
  if (!settings.enableWelcome) {
    return;
  }

  // 1. Assign auto-role if configured
  if (settings.welcomeRoleId) {
    try {
      const role = member.guild.roles.cache.get(settings.welcomeRoleId) || await member.guild.roles.fetch(settings.welcomeRoleId).catch(() => null);
      if (role) {
        await member.roles.add(role, 'OnceButler Welcome Auto-Role');
      } else {
        console.warn(`[Welcome] Configured auto-role ${settings.welcomeRoleId} not found in guild ${member.guild.name}`);
      }
    } catch (error) {
      console.error(`[Welcome] Failed to assign welcome auto-role to ${member.user.tag} in ${member.guild.name}:`, error);
    }
  }

  // 2. Send welcome message if channel is configured
  if (!settings.welcomeChannelId) {
    return;
  }

  const channel = member.guild.channels.cache.get(settings.welcomeChannelId);
  if (!channel || !(channel instanceof TextChannel)) {
    return;
  }

  // Get message template
  const lang = resolveModuleLocale({
    moduleLocale: settings.welcomeLanguage,
    serverLocale: settings.language,
    guildPreferredLocale: member.guild.preferredLocale,
    hintTexts: [settings.welcomeMessage, settings.leaveMessage],
  });
  const template = settings.welcomeMessage || DEFAULT_WELCOME_MESSAGES[lang] || DEFAULT_WELCOME_MESSAGES.en;
  
  // Format the message
  const formattedMessage = formatWelcomeMessage(
    template,
    member.user,
    member.guild.name,
    member.guild.memberCount
  );

  // Create embed
  const welcomeTitle = lang === 'ru' ? '👋 Добро пожаловать!' : lang === 'de' ? '👋 Willkommen!' : '👋 Welcome!';
  const memberFooter = lang === 'ru'
    ? `Участник #${member.guild.memberCount}`
    : lang === 'de'
      ? `Mitglied #${member.guild.memberCount}`
      : `Member #${member.guild.memberCount}`;

  const embed = new EmbedBuilder()
    .setColor(0x57F287) // Green
    .setTitle(welcomeTitle)
    .setDescription(formattedMessage)
    .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
    .setTimestamp()
    .setFooter({ text: memberFooter });
  applyEmbedImage(embed, settings.welcomeImageUrl);

  try {
    await channel.send({ embeds: [embed] });
  } catch (error) {
    console.error(`[Welcome] Failed to send welcome message in ${member.guild.name}:`, error);
  }
}

export async function handleGuildMemberRemove(member: GuildMember): Promise<void> {
  const settings = getGuildSettings(member.guild.id);
  
  if (!settings.enableWelcome || !settings.enableLeaveMessages || !settings.welcomeChannelId) {
    return;
  }

  const channel = member.guild.channels.cache.get(settings.welcomeChannelId);
  if (!channel || !(channel instanceof TextChannel)) {
    return;
  }

  // Get message template
  const lang = resolveModuleLocale({
    moduleLocale: settings.welcomeLanguage,
    serverLocale: settings.language,
    guildPreferredLocale: member.guild.preferredLocale,
    hintTexts: [settings.leaveMessage, settings.welcomeMessage],
  });
  const template = settings.leaveMessage || DEFAULT_LEAVE_MESSAGES[lang] || DEFAULT_LEAVE_MESSAGES.en;
  
  // Format the message
  const formattedMessage = formatWelcomeMessage(
    template,
    member.user,
    member.guild.name,
    member.guild.memberCount
  );

  // Create embed
  const leaveTitle = lang === 'ru' ? '👋 До скорой встречи!' : lang === 'de' ? '👋 Auf Wiedersehen!' : '👋 Goodbye!';
  const embed = new EmbedBuilder()
    .setColor(0xED4245) // Red
    .setTitle(leaveTitle)
    .setDescription(formattedMessage)
    .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
    .setTimestamp()
    .setFooter({ text: `Members: ${member.guild.memberCount}` });
  applyEmbedImage(embed, settings.leaveImageUrl);

  try {
    await channel.send({ embeds: [embed] });
  } catch (error) {
    console.error(`[Welcome] Failed to send leave message in ${member.guild.name}:`, error);
  }
}
