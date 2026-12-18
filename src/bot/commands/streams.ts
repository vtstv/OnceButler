// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Stream & Feed Alerts Command
// Licensed under MIT License

import { ChatInputCommandInteraction, EmbedBuilder, MessageFlags } from 'discord.js';
import {
  createStreamFeed,
  deleteStreamFeed,
  getStreamFeedById,
  listGuildStreamFeeds,
  type StreamPlatform,
} from '../../database/repositories/streamFeedsRepo.js';
import { getGuildSettings } from '../../database/repositories/settingsRepo.js';
import { assertSafePublicUrl, resolveYouTubeChannelFeedUrl } from '../../streams/feedParser.js';
import { resolveStreamAlertsLang, testSingleStreamFeed } from '../../streams/streamAlertsService.js';
import { hasAdminPermission } from './utils.js';

export async function handleStreamsCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: 'Server only.', flags: MessageFlags.Ephemeral });
    return;
  }
  if (!hasAdminPermission(interaction)) {
    await interaction.reply({ content: '❌ Admin or manager permission required.', flags: MessageFlags.Ephemeral });
    return;
  }

  const guildId = interaction.guild.id;
  const settings = getGuildSettings(guildId);
  const lang = resolveStreamAlertsLang(interaction.client, guildId);
  const sub = interaction.options.getSubcommand();

  if (sub === 'list') {
    const feeds = listGuildStreamFeeds(guildId);
    const embed = new EmbedBuilder()
      .setColor(0x9146ff)
      .setTitle(lang === 'ru' ? '📡 Подписки на стримы и ленты' : '📡 Stream & Feed Alerts')
      .setDescription(
        feeds.length === 0
          ? (lang === 'ru' ? 'Список источников пуст.' : 'No feeds configured.')
          : feeds.map(f =>
              `**#${f.id}** [${f.platform.toUpperCase()}] **${f.displayName}** (\`${f.sourceId}\`) — ${f.enabled ? '🟢 ON' : '⚫ OFF'}${f.lastError ? ` ⚠️ ${f.lastError}` : ''}`
            ).join('\n')
      );
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    return;
  }

  if (sub === 'add') {
    const platform = interaction.options.getString('platform', true) as StreamPlatform;
    let source = interaction.options.getString('source', true).trim();
    let name = interaction.options.getString('name')?.trim() || source;
    const channel = interaction.options.getChannel('channel');
    const role = interaction.options.getRole('role');

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      if (platform === 'rss') {
        await assertSafePublicUrl(source);
      } else if (platform === 'youtube') {
        const resolved = await resolveYouTubeChannelFeedUrl(source);
        source = resolved.channelId;
        if (resolved.title && !interaction.options.getString('name')?.trim()) {
          name = resolved.title.slice(0, 80);
        }
      } else if (platform === 'twitch') {
        source = source.replace(/^https?:\/\/(www\.)?twitch\.tv\//i, '').replace(/\/.*$/, '').toLowerCase();
        if (!/^[a-z0-9_]{2,32}$/.test(source)) {
          throw new Error('Invalid Twitch username.');
        }
      }

      const feed = createStreamFeed({
        guildId,
        platform,
        sourceId: source,
        displayName: name,
        channelId: channel?.id ?? null,
        mentionRoleId: role?.id ?? null,
      });

      await interaction.editReply({
        content: `✅ Feed **#${feed.id}** [${feed.platform.toUpperCase()}] **${feed.displayName}** added (\`${feed.sourceId}\`).`,
      });
    } catch (err) {
      await interaction.editReply({
        content: `❌ ${err instanceof Error ? err.message : 'Failed to add feed'}`,
      });
    }
    return;
  }

  if (sub === 'remove') {
    const id = interaction.options.getInteger('id', true);
    const feed = getStreamFeedById(id);
    if (!feed || feed.guildId !== guildId) {
      await interaction.reply({ content: '❌ Feed not found.', flags: MessageFlags.Ephemeral });
      return;
    }
    deleteStreamFeed(id);
    await interaction.reply({ content: `🗑️ Feed #${id} removed.`, flags: MessageFlags.Ephemeral });
    return;
  }

  if (sub === 'test') {
    const id = interaction.options.getInteger('id', true);
    const feed = getStreamFeedById(id);
    if (!feed || feed.guildId !== guildId) {
      await interaction.reply({ content: '❌ Feed not found.', flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const res = await testSingleStreamFeed(interaction.client, feed);
    await interaction.editReply({ content: `${res.ok ? '✅' : '❌'} ${res.message}` });
  }
}
