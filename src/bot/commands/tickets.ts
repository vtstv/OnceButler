// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Tickets Slash Command & Component Handlers
// Licensed under MIT License

import {
  ActionRowBuilder,
  ButtonInteraction,
  ChatInputCommandInteraction,
  GuildMember,
  MessageFlags,
  ModalBuilder,
  ModalSubmitInteraction,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { getTicketByChannelId, getTicketById } from '../../database/repositories/ticketsRepo.js';
import { getGuildSettings } from '../../database/repositories/settingsRepo.js';
import {
  claimTicketById,
  closeTicketById,
  hasTicketStaffAccess,
  openTicketForUser,
  publishTicketPanel,
  resolveTicketsLang,
} from '../../tickets/ticketsService.js';
import { hasAdminPermission } from './utils.js';

export async function handleTicketCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild || !interaction.member) {
    await interaction.reply({ content: 'Server only.', flags: MessageFlags.Ephemeral });
    return;
  }

  const guildId = interaction.guild.id;
  const settings = getGuildSettings(guildId);
  const lang = resolveTicketsLang(settings, interaction.guild.preferredLocale);
  const sub = interaction.options.getSubcommand();
  const member = interaction.member as GuildMember;

  if (sub === 'panel') {
    if (!hasAdminPermission(interaction)) {
      await interaction.reply({ content: '❌ Admin or manager permission required.', flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const res = await publishTicketPanel(interaction.guild);
    await interaction.editReply({
      content: res.ok
        ? (lang === 'ru' ? '✅ Панель тикетов опубликована/обновлена!' : '✅ Ticket panel published/updated!')
        : `❌ ${res.error}`,
    });
    return;
  }

  if (sub === 'open') {
    const topic = interaction.options.getString('topic') || 'Support';
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const res = await openTicketForUser(interaction.guild, member, topic);
    if (!res.ok) {
      await interaction.editReply({ content: `❌ ${res.error}` });
      return;
    }
    await interaction.editReply({
      content: lang === 'ru'
        ? `✅ Тикет #${String(res.ticket.ticketNumber).padStart(4, '0')} создан: <#${res.ticket.channelId}>`
        : `✅ Ticket #${String(res.ticket.ticketNumber).padStart(4, '0')} created: <#${res.ticket.channelId}>`,
    });
    return;
  }

  const ticket = getTicketByChannelId(interaction.channelId);
  if (!ticket || ticket.guildId !== guildId) {
    await interaction.reply({
      content: lang === 'ru' ? '❌ Эта команда работает только внутри канала/ветки тикета.' : '❌ Use this command inside a ticket channel or thread.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'claim') {
    if (!hasTicketStaffAccess(member, guildId)) {
      await interaction.reply({ content: '❌ Support staff permission required.', flags: MessageFlags.Ephemeral });
      return;
    }
    const updated = await claimTicketById(interaction.guild, ticket.id, interaction.user.id);
    await interaction.reply({
      content: updated ? '✅ Ticket claimed.' : '❌ Could not claim ticket.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'close') {
    const canClose = (settings.ticketsAllowUserClose && ticket.creatorId === interaction.user.id)
      || hasTicketStaffAccess(member, guildId);
    if (!canClose) {
      await interaction.reply({ content: '❌ Only ticket creator or support staff can close this ticket.', flags: MessageFlags.Ephemeral });
      return;
    }
    const reason = interaction.options.getString('reason');
    await interaction.reply({ content: lang === 'ru' ? '🔒 Закрываем тикет…' : '🔒 Closing ticket…', flags: MessageFlags.Ephemeral });
    await closeTicketById(interaction.guild, ticket.id, interaction.user.id, reason);
    return;
  }

  if (sub === 'add') {
    if (!hasTicketStaffAccess(member, guildId)) {
      await interaction.reply({ content: '❌ Support staff permission required.', flags: MessageFlags.Ephemeral });
      return;
    }
    const user = interaction.options.getUser('user', true);
    const ch = interaction.channel;
    if (ch && ch.isThread()) {
      await ch.members.add(user.id).catch(() => {});
    } else if (ch && 'permissionOverwrites' in ch) {
      await ch.permissionOverwrites.edit(user.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true }).catch(() => {});
    }
    await interaction.reply({ content: `✅ <@${user.id}> added to ticket.` });
  }
}

export async function handleTicketInteraction(interaction: ButtonInteraction | ModalSubmitInteraction): Promise<void> {
  if (!interaction.guild || !interaction.member) return;
  const guildId = interaction.guild.id;
  const settings = getGuildSettings(guildId);
  const lang = resolveTicketsLang(settings, interaction.guild.preferredLocale);
  const member = interaction.member as GuildMember;

  if (interaction.isButton()) {
    if (interaction.customId === 'ticket_open') {
      const modal = new ModalBuilder()
        .setCustomId('ticket_open_modal')
        .setTitle(lang === 'ru' ? 'Создание тикета' : 'Open Support Ticket');
      const topicInput = new TextInputBuilder()
        .setCustomId('ticket_topic')
        .setLabel(lang === 'ru' ? 'Тема / Краткое описание проблемы' : 'Subject / Brief Description')
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true)
        .setMaxLength(200)
        .setPlaceholder(lang === 'ru' ? 'Например: Вопрос по правам / жалоба / заявка' : 'Describe what you need help with...');
      modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(topicInput));
      await interaction.showModal(modal);
      return;
    }

    if (interaction.customId.startsWith('ticket_claim_')) {
      const id = Number.parseInt(interaction.customId.replace('ticket_claim_', ''), 10);
      if (!hasTicketStaffAccess(member, guildId)) {
        await interaction.reply({ content: '❌ Support staff permission required.', flags: MessageFlags.Ephemeral });
        return;
      }
      const updated = await claimTicketById(interaction.guild, id, interaction.user.id);
      await interaction.reply({
        content: updated ? (lang === 'ru' ? '✅ Вы взяли тикет.' : '✅ Ticket claimed.') : '❌ Cannot claim ticket.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (interaction.customId.startsWith('ticket_close_')) {
      const id = Number.parseInt(interaction.customId.replace('ticket_close_', ''), 10);
      const ticket = getTicketById(id);
      if (!ticket || ticket.guildId !== guildId) {
        await interaction.reply({ content: '❌ Ticket not found.', flags: MessageFlags.Ephemeral });
        return;
      }
      if ((!(settings.ticketsAllowUserClose && ticket.creatorId === interaction.user.id)) && !hasTicketStaffAccess(member, guildId)) {
        await interaction.reply({ content: '❌ Only support staff or ticket creator (when enabled) can close this ticket.', flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const res = await closeTicketById(interaction.guild, id, interaction.user.id);
      await interaction.editReply({
        content: res.ok
          ? (lang === 'ru' ? '🔒 Тикет закрыт.' : '🔒 Ticket closed.')
          : `❌ ${res.error}`,
      });
      return;
    }

    if (interaction.customId.startsWith('ticket_delete_')) {
      if (!hasTicketStaffAccess(member, guildId)) {
        await interaction.reply({ content: '❌ Support staff permission required.', flags: MessageFlags.Ephemeral });
        return;
      }
      const id = Number.parseInt(interaction.customId.replace('ticket_delete_', ''), 10);
      const ticket = getTicketById(id);
      if (!ticket || ticket.guildId !== guildId) return;
      const ch = interaction.guild.channels.cache.get(ticket.channelId);
      if (ch) {
        await interaction.reply({ content: '🗑️ Deleting channel...' }).catch(() => {});
        await ch.delete('Ticket channel deleted by staff').catch(() => {});
      }
      return;
    }
  }

  if (interaction.isModalSubmit() && interaction.customId === 'ticket_open_modal') {
    const topic = interaction.fields.getTextInputValue('ticket_topic');
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const res = await openTicketForUser(interaction.guild, member, topic);
    if (!res.ok) {
      await interaction.editReply({ content: `❌ ${res.error}` });
      return;
    }
    await interaction.editReply({
      content: lang === 'ru'
        ? `✅ Тикет #${String(res.ticket.ticketNumber).padStart(4, '0')} создан: <#${res.ticket.channelId}>`
        : `✅ Ticket #${String(res.ticket.ticketNumber).padStart(4, '0')} created: <#${res.ticket.channelId}>`,
    });
  }
}
