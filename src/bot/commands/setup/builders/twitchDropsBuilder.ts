// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Twitch Drops Setup Builder
// Licensed under MIT License

import {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
} from 'discord.js';
import type { GuildSettings } from '../../../../database/repositories/settingsRepo.js';
import { getGlobalTwitchDropsConfig } from '../../../../database/repositories/botSettingsRepo.js';
import { getGuildTwitchDropsGames } from '../../../../database/repositories/guildTwitchDropsGamesRepo.js';
import type { SetupView } from '../types.js';

export function buildTwitchDropsSettings(settings: GuildSettings, guild: any): SetupView {
  const channelName = settings.twitchDropsChannelId
    ? guild?.channels.cache.get(settings.twitchDropsChannelId)?.name ?? 'Unknown'
    : 'Not set';

  const globalCfg = getGlobalTwitchDropsConfig();
  const games = guild?.id ? getGuildTwitchDropsGames(guild.id) : [];
  const hasAnyChannel = Boolean(settings.twitchDropsChannelId) || games.some(g => g.isActive && Boolean(g.channelId));
  const hasGlobalNotifier = Boolean(globalCfg.apiUrl && globalCfg.apiKey);
  const isConfigured = hasAnyChannel && hasGlobalNotifier;

  let gamesDisplay = '• **Once Human** *(Default)*';
  if (games.length > 0) {
    gamesDisplay = games
      .slice(0, 15)
      .map(g => {
        const effectiveCid = g.channelId || settings.twitchDropsChannelId;
        const cName = effectiveCid ? guild?.channels.cache.get(effectiveCid)?.name : null;
        const cText = cName ? `#${cName}` : (effectiveCid ? effectiveCid : '❌ Not set');
        const statusIcon = g.isActive ? '✅' : '⏸️';
        return `${statusIcon} **${g.gameName}** ➔ ${cText}`;
      })
      .join('\n');
    if (games.length > 15) {
      gamesDisplay += `\n*...and ${games.length - 15} more*`;
    }
  } else if (settings.twitchDropsCustomized) {
    gamesDisplay = '❌ No games configured. Add games in the Web Control Panel.';
  }

  const embed = new EmbedBuilder()
    .setTitle('🎮 Twitch Drops Notifier')
    .setDescription(
      'Automatically checks for new Twitch drops campaigns via the bot\'s global notifier and posts notifications to your server.'
    )
    .setColor(0x9146FF) // Twitch purple
    .addFields(
      { 
        name: '📊 Status', 
        value: settings.enableTwitchDrops ? '✅ Enabled' : '❌ Disabled', 
        inline: true 
      },
      { 
        name: '📢 Default Channel', 
        value: settings.twitchDropsChannelId ? `#${channelName}` : '❌ Not set', 
        inline: true 
      },
      { 
        name: '🌐 Global Notifier', 
        value: hasGlobalNotifier
          ? `✅ Ready (every ${globalCfg.checkIntervalMinutes} min)`
          : '❌ Not configured in Bot Admin Console', 
        inline: true 
      },
      {
        name: `🎮 Monitored Games (${games.length > 0 ? games.length : (settings.twitchDropsCustomized ? 0 : 1)})`,
        value: gamesDisplay,
        inline: false
      },
      {
        name: '🔧 Features',
        value: [
          '• Multi-game support (configure games in Web Control Panel)',
          '• Automatic duplicate prevention',
          '• Campaign details with drops & reward images',
          '• Global notifier interval managed by Bot Admin',
        ].join('\n'),
        inline: false
      },
      {
        name: '⚠️ Requirements',
        value: !isConfigured 
          ? (!hasGlobalNotifier
              ? '1. Bot Admin must configure the global Twitch Drops Notifier in Bot Admin Console\n2. Select a notification channel below'
              : 'Select a default notification channel below (or assign channels per game in the Web Panel).')
          : '✅ All configured!',
        inline: false
      },
    );

  const row1 = new ActionRowBuilder<ButtonBuilder>()
    .addComponents(
      new ButtonBuilder()
        .setCustomId('setup_toggle_twitchdrops')
        .setLabel(settings.enableTwitchDrops ? '⏸️ Disable' : '▶️ Enable')
        .setStyle(settings.enableTwitchDrops ? ButtonStyle.Danger : ButtonStyle.Success)
        .setDisabled(!isConfigured && !settings.enableTwitchDrops),
      new ButtonBuilder()
        .setCustomId('setup_twitchdrops_test')
        .setLabel('🧪 Test')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(!isConfigured),
      new ButtonBuilder()
        .setCustomId('setup_back')
        .setLabel('◀️ Back')
        .setStyle(ButtonStyle.Secondary),
    );

  const channelSelect = new ActionRowBuilder<ChannelSelectMenuBuilder>()
    .addComponents(
      new ChannelSelectMenuBuilder()
        .setCustomId('setup_twitchdrops_channel')
        .setPlaceholder('📢 Select channel for notifications')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    );

  return {
    embeds: [embed],
    components: [row1, channelSelect],
  };
}
