// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - LFG Slash Command & Button Handlers
// Licensed under MIT License

import { ButtonInteraction, ChatInputCommandInteraction, EmbedBuilder, MessageFlags } from 'discord.js';
import { getLfgEventById, listGuildLfgEvents, updateLfgEventStatus, type LfgRoleKey } from '../../database/repositories/lfgRepo.js';
import { getGuildSettings } from '../../database/repositories/settingsRepo.js';
import { applyLfgSignupAction, publishLfgEvent, refreshLfgMessage, resolveLfgLang } from '../../lfg/lfgService.js';
import { hasAdminPermission } from './utils.js';

export async function handleLfgCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: 'Server only.', flags: MessageFlags.Ephemeral });
    return;
  }

  const guildId = interaction.guild.id;
  const settings = getGuildSettings(guildId);
  const lang = resolveLfgLang(settings, interaction.guild.preferredLocale);
  const sub = interaction.options.getSubcommand();

  if (!settings.enableLfg) {
    await interaction.reply({
      content: lang === 'ru' ? 'Модуль LFG отключён на этом сервере.' : 'LFG module is disabled on this server.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'create') {
    if (!settings.lfgAllowMemberCreate && !hasAdminPermission(interaction)) {
      await interaction.reply({
        content: lang === 'ru' ? '❌ Создавать сборы могут только администраторы/менеджеры.' : '❌ Only admins/managers can create LFG events.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const title = interaction.options.getString('title', true);
    const game = interaction.options.getString('game');
    const activityType = interaction.options.getString('activity') ?? 'raid';
    const maxSlots = interaction.options.getInteger('slots') ?? settings.lfgDefaultMaxSlots;
    const inMinutes = interaction.options.getInteger('in_minutes');
    const roleMode = interaction.options.getString('mode') ?? 'squad';
    const description = interaction.options.getString('description');

    const startsAt = inMinutes ? Date.now() + inMinutes * 60_000 : null;
    const rolesConfig = roleMode === 'roles'
      ? {
          tank: 1,
          healer: 1,
          dps: Math.max(1, maxSlots - 2),
        }
      : null;

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const res = await publishLfgEvent(interaction.guild, {
      channelId: settings.lfgChannelId || interaction.channelId,
      creatorId: interaction.user.id,
      title,
      game,
      description,
      activityType,
      maxSlots,
      startsAt,
      rolesConfig,
    });

    await interaction.editReply({
      content: res.ok
        ? (lang === 'ru' ? `✅ Сбор **${res.event.title}** опубликован в <#${res.event.channelId}>!` : `✅ Squad **${res.event.title}** posted in <#${res.event.channelId}>!`)
        : `❌ ${res.error}`,
    });
    return;
  }

  if (sub === 'list') {
    const events = listGuildLfgEvents(guildId, false, 15);
    const embed = new EmbedBuilder()
      .setColor(0x10b981)
      .setTitle(lang === 'ru' ? '⚔️ Активные сборы (LFG)' : '⚔️ Active LFG Events')
      .setDescription(
        events.length === 0
          ? (lang === 'ru' ? 'Активных сборов сейчас нет.' : 'No active LFG events right now.')
          : events.map(e => `**#${e.id}** — **${e.title}** (${e.activityType}, max ${e.maxSlots})${e.startsAt ? ` • <t:${Math.floor(e.startsAt / 1000)}:R>` : ''}`).join('\n')
      );
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    return;
  }

  if (sub === 'close') {
    const id = interaction.options.getInteger('id', true);
    const event = getLfgEventById(id);
    if (!event || event.guildId !== guildId) {
      await interaction.reply({ content: '❌ Event not found.', flags: MessageFlags.Ephemeral });
      return;
    }
    if (event.creatorId !== interaction.user.id && !hasAdminPermission(interaction)) {
      await interaction.reply({ content: '❌ Only creator or admin can close this LFG.', flags: MessageFlags.Ephemeral });
      return;
    }
    updateLfgEventStatus(id, 'closed');
    await refreshLfgMessage(interaction.guild, id);
    await interaction.reply({ content: `🔒 LFG #${id} closed.`, flags: MessageFlags.Ephemeral });
  }
}

export async function handleLfgButton(interaction: ButtonInteraction): Promise<void> {
  if (!interaction.guild) return;
  const guildId = interaction.guild.id;
  const lang = resolveLfgLang(getGuildSettings(guildId), interaction.guild.preferredLocale);

  if (interaction.customId.startsWith('lfg_join_')) {
    const parts = interaction.customId.split('_');
    const eventId = Number.parseInt(parts[2], 10);
    const roleKey = (parts[3] || 'member') as LfgRoleKey;
    const res = applyLfgSignupAction(eventId, interaction.user.id, 'join', roleKey);
    if (!res || res.event.guildId !== guildId) {
      await interaction.reply({ content: '❌ LFG event is closed or not found.', flags: MessageFlags.Ephemeral });
      return;
    }
    await refreshLfgMessage(interaction.guild, eventId);
    await interaction.reply({
      content: res.finalStatus === 'standby'
        ? (lang === 'ru' ? '🕒 Слот занят — вы добавлены в **запас**.' : '🕒 Squad/role is full — added to **Standby**.')
        : (lang === 'ru' ? '✅ Вы записались в состав!' : '✅ Signed up for the squad!'),
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.customId.startsWith('lfg_standby_')) {
    const eventId = Number.parseInt(interaction.customId.replace('lfg_standby_', ''), 10);
    const res = applyLfgSignupAction(eventId, interaction.user.id, 'standby', 'flex');
    if (!res || res.event.guildId !== guildId) {
      await interaction.reply({ content: '❌ LFG event is closed or not found.', flags: MessageFlags.Ephemeral });
      return;
    }
    await refreshLfgMessage(interaction.guild, eventId);
    await interaction.reply({
      content: lang === 'ru' ? '🕒 Вы записаны в запас.' : '🕒 Added to standby list.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.customId.startsWith('lfg_leave_')) {
    const eventId = Number.parseInt(interaction.customId.replace('lfg_leave_', ''), 10);
    const res = applyLfgSignupAction(eventId, interaction.user.id, 'leave');
    if (!res || res.event.guildId !== guildId) {
      await interaction.reply({ content: '❌ LFG event is closed or not found.', flags: MessageFlags.Ephemeral });
      return;
    }
    await refreshLfgMessage(interaction.guild, eventId);
    await interaction.reply({
      content: lang === 'ru' ? '❌ Вы вышли из записи.' : '❌ You left the roster.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.customId.startsWith('lfg_close_')) {
    const eventId = Number.parseInt(interaction.customId.replace('lfg_close_', ''), 10);
    const event = getLfgEventById(eventId);
    if (!event || event.guildId !== guildId) return;
    if (event.creatorId !== interaction.user.id && !hasAdminPermission(interaction)) {
      await interaction.reply({ content: '❌ Only creator or admin can close this LFG.', flags: MessageFlags.Ephemeral });
      return;
    }
    updateLfgEventStatus(eventId, 'closed');
    await refreshLfgMessage(interaction.guild, eventId);
    await interaction.reply({
      content: lang === 'ru' ? '🔒 Сбор закрыт.' : '🔒 LFG event closed.',
      flags: MessageFlags.Ephemeral,
    });
  }
}
