// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Tickets Support Service & Transcripts
// Licensed under MIT License

import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  Guild,
  GuildMember,
  OverwriteResolvable,
  PermissionFlagsBits,
  TextChannel,
  ThreadAutoArchiveDuration,
  ThreadChannel,
} from 'discord.js';
import {
  allocateTicketNumber,
  claimTicketRecord,
  closeTicketRecord,
  countOpenTicketsByUser,
  createTicketRecord,
  getTicketById,
  type TicketRecord,
} from '../database/repositories/ticketsRepo.js';
import { env } from '../config/env.js';
import { isGuildAdminOverridden } from '../database/repositories/adminOverrideRepo.js';
import { getGuildSettings, isManager, updateGuildSettings, type GuildSettings } from '../database/repositories/settingsRepo.js';
import { resolveModuleLocale, type Locale } from '../utils/i18n.js';

export function resolveTicketsLang(settings: GuildSettings, guildPreferredLocale?: string | null): Locale {
  return resolveModuleLocale({
    moduleLocale: settings.ticketsLanguage,
    serverLocale: settings.language,
    guildPreferredLocale,
    hintTexts: [
      settings.ticketsPanelTitle,
      settings.ticketsPanelDescription,
      settings.ticketsWelcomeMessage,
      settings.ticketsPanelButtonLabel,
    ],
  });
}

export function hasTicketStaffAccess(member: GuildMember, guildId: string): boolean {
  if (env.botAdminIds.includes(member.id)) return true;
  if (member.guild?.ownerId === member.id) return true;
  if (!isGuildAdminOverridden(guildId) && member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  const settings = getGuildSettings(guildId);
  const roleIds = member.roles.cache.map(r => r.id);
  if (isManager(guildId, roleIds)) return true;
  return settings.ticketsSupportRoleIds.some(id => roleIds.includes(id));
}

function parseHexColor(raw: string | null | undefined, fallback: number): number {
  if (!raw) return fallback;
  const cleaned = raw.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return fallback;
  return Number.parseInt(cleaned, 16);
}

function formatTicketChannelName(template: string | null | undefined, paddedNumber: string, username: string): string {
  const safeUser = username.toLowerCase().replace(/[^a-z0-9-_]/g, '').slice(0, 20) || 'user';
  const raw = (template?.trim() || 'ticket-{number}')
    .replace(/\{number\}/g, paddedNumber)
    .replace(/\{user\}/g, safeUser);
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9-_]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 90);
  return cleaned || `ticket-${paddedNumber}`;
}

export function buildTicketPanelPayload(guildId: string, guildPreferredLocale?: string | null) {
  const settings = getGuildSettings(guildId);
  const lang = resolveTicketsLang(settings, guildPreferredLocale);

  const defaultTitle = lang === 'ru' ? '🎫 Служба поддержки' : lang === 'de' ? '🎫 Support-Tickets' : '🎫 Support Tickets';
  const defaultDesc = lang === 'ru'
    ? 'Нужна помощь, хотите подать жалобу или оставить заявку? Нажмите кнопку ниже, чтобы создать приватный тикет.'
    : lang === 'de'
      ? 'Brauchst du Hilfe oder möchtest ein Anliegen melden? Klicke unten, um ein privates Ticket zu eröffnen.'
      : 'Need help, want to submit an application, or report an issue? Click below to open a private ticket.';

  const embed = new EmbedBuilder()
    .setColor(parseHexColor(settings.ticketsPanelColor, 0x3b82f6))
    .setTitle(settings.ticketsPanelTitle?.trim() || defaultTitle)
    .setDescription(settings.ticketsPanelDescription?.trim() || defaultDesc);

  const btn = new ButtonBuilder()
    .setCustomId('ticket_open')
    .setLabel(settings.ticketsPanelButtonLabel?.trim() || (lang === 'ru' ? 'Открыть тикет' : lang === 'de' ? 'Ticket öffnen' : 'Open Ticket'))
    .setStyle(ButtonStyle.Primary);

  const emoji = settings.ticketsPanelButtonEmoji?.trim();
  if (emoji) {
    try {
      btn.setEmoji(emoji);
    } catch {
      btn.setEmoji('🎫');
    }
  } else {
    btn.setEmoji('🎫');
  }

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(btn);

  return { embeds: [embed], components: [row] };
}

export async function publishTicketPanel(guild: Guild): Promise<{ ok: boolean; error?: string }> {
  const settings = getGuildSettings(guild.id);
  if (!settings.ticketsPanelChannelId) {
    return { ok: false, error: 'ticketsPanelChannelId is not configured' };
  }
  const channel = guild.channels.cache.get(settings.ticketsPanelChannelId) as TextChannel | undefined;
  if (!channel || !channel.isTextBased()) {
    return { ok: false, error: 'Configured ticket panel channel not found' };
  }

  const payload = buildTicketPanelPayload(guild.id, guild.preferredLocale);
  let messageId = settings.ticketsPanelMessageId;
  if (messageId) {
    try {
      const msg = await channel.messages.fetch(messageId);
      await msg.edit(payload);
      return { ok: true };
    } catch {
      messageId = null;
    }
  }

  const sent = await channel.send(payload);
  updateGuildSettings(guild.id, { ticketsPanelMessageId: sent.id });
  return { ok: true };
}

export async function openTicketForUser(
  guild: Guild,
  creator: GuildMember,
  topic: string
): Promise<{ ok: true; ticket: TicketRecord } | { ok: false; error: string }> {
  const settings = getGuildSettings(guild.id);
  const lang = resolveTicketsLang(settings, guild.preferredLocale);
  if (!settings.enableTickets) {
    return {
      ok: false,
      error: lang === 'ru'
        ? 'Модуль тикетов отключён.'
        : lang === 'de'
          ? 'Das Ticket-Modul ist deaktiviert.'
          : 'Tickets module is disabled.',
    };
  }

  const openCount = countOpenTicketsByUser(guild.id, creator.id);
  if (openCount >= settings.ticketsMaxOpenPerUser) {
    return {
      ok: false,
      error: lang === 'ru'
        ? `Достигнут лимит открытых тикетов (${settings.ticketsMaxOpenPerUser}).`
        : lang === 'de'
          ? `Limit für offene Tickets erreicht (${settings.ticketsMaxOpenPerUser}).`
          : `Open ticket limit reached (${settings.ticketsMaxOpenPerUser}).`,
    };
  }

  const number = allocateTicketNumber(guild.id);
  const padded = String(number).padStart(4, '0');
  const slugName = formatTicketChannelName(settings.ticketsChannelNameTemplate, padded, creator.user.username);
  const cleanTopic = topic.trim().slice(0, 200) || 'Support';

  let targetChannel: TextChannel | ThreadChannel;
  const mode = settings.ticketsMode;

  if (mode === 'channel') {
    const overwrites: OverwriteResolvable[] = [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      {
        id: creator.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles],
      },
      {
        id: guild.members.me!.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ReadMessageHistory],
      },
    ];

    for (const roleId of settings.ticketsSupportRoleIds) {
      if (guild.roles.cache.has(roleId)) {
        overwrites.push({
          id: roleId,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages],
        });
      }
    }

    targetChannel = await guild.channels.create({
      name: slugName,
      type: ChannelType.GuildText,
      parent: settings.ticketsCategoryId && guild.channels.cache.has(settings.ticketsCategoryId)
        ? settings.ticketsCategoryId
        : undefined,
      topic: `Ticket #${padded} | Creator: ${creator.user.tag} | ${cleanTopic}`,
      permissionOverwrites: overwrites,
    });
  } else {
    const baseChannelId = settings.ticketsPanelChannelId;
    const baseChannel = baseChannelId ? guild.channels.cache.get(baseChannelId) as TextChannel | undefined : undefined;
    if (!baseChannel || baseChannel.type !== ChannelType.GuildText) {
      return {
        ok: false,
        error: lang === 'ru'
          ? 'Не задан текстовый канал панели тикетов (ticketsPanelChannelId) для создания веток.'
          : 'Ticket panel channel must be a text channel for private thread mode.',
      };
    }

    targetChannel = await baseChannel.threads.create({
      name: slugName,
      type: ChannelType.PrivateThread,
      autoArchiveDuration: ThreadAutoArchiveDuration.ThreeDays,
      invitable: false,
      reason: `Ticket #${padded} opened by ${creator.user.tag}`,
    });

    await targetChannel.members.add(creator.id).catch(() => {});
  }

  const ticket = createTicketRecord({
    guildId: guild.id,
    ticketNumber: number,
    channelId: targetChannel.id,
    mode,
    creatorId: creator.id,
    topic: cleanTopic,
  });

  const welcomeTpl = settings.ticketsWelcomeMessage?.trim()
    || (lang === 'ru'
      ? 'Здравствуйте, {user}! Опишите вашу проблему максимально подробно — команда поддержки скоро ответит.'
      : lang === 'de'
        ? 'Hallo {user}! Bitte beschreibe dein Anliegen möglichst genau — unser Support-Team meldet sich gleich.'
        : 'Hello {user}! Please describe your issue in detail — our support team will assist you shortly.');

  const embed = new EmbedBuilder()
    .setColor(0x22c55e)
    .setTitle(`🎫 Ticket #${padded}`)
    .setDescription(welcomeTpl.replace(/\{user\}/g, `<@${creator.id}>`))
    .addFields(
      { name: lang === 'ru' ? 'Автор' : lang === 'de' ? 'Ersteller' : 'Creator', value: `<@${creator.id}>`, inline: true },
      { name: lang === 'ru' ? 'Тема' : lang === 'de' ? 'Thema' : 'Topic', value: cleanTopic, inline: true }
    )
    .setTimestamp();

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`ticket_claim_${ticket.id}`)
      .setEmoji('🙋')
      .setLabel(lang === 'ru' ? 'Взять в работу' : lang === 'de' ? 'Übernehmen' : 'Claim')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`ticket_close_${ticket.id}`)
      .setEmoji('🔒')
      .setLabel(lang === 'ru' ? 'Закрыть тикет' : lang === 'de' ? 'Ticket schließen' : 'Close Ticket')
      .setStyle(ButtonStyle.Danger)
  );

  const mentions = [`<@${creator.id}>`, ...settings.ticketsSupportRoleIds.map(r => `<@&${r}>`)].join(' ');
  await targetChannel.send({ content: mentions, embeds: [embed], components: [row] });

  return { ok: true, ticket };
}

export async function buildTranscriptText(channel: TextChannel | ThreadChannel, ticket: TicketRecord): Promise<string> {
  const fetched = await channel.messages.fetch({ limit: 100 }).catch(() => null);
  const lines: string[] = [
    `=== OnceButler Ticket Transcript ===`,
    `Ticket: #${String(ticket.ticketNumber).padStart(4, '0')}`,
    `Guild: ${ticket.guildId}`,
    `Creator: ${ticket.creatorId}`,
    `Topic: ${ticket.topic}`,
    `Claimed by: ${ticket.claimedBy ?? 'Unclaimed'}`,
    `Created: ${new Date(ticket.createdAt).toISOString()}`,
    `Closed: ${new Date().toISOString()}`,
    `====================================`,
    '',
  ];

  if (fetched) {
    const ordered = Array.from(fetched.values()).sort((a, b) => a.createdTimestamp - b.createdTimestamp);
    for (const msg of ordered) {
      const ts = new Date(msg.createdTimestamp).toISOString();
      const content = msg.content || (msg.embeds.length > 0 ? `[Embed: ${msg.embeds[0].title ?? 'embed'}]` : '[Attachment/Component]');
      lines.push(`[${ts}] ${msg.author.tag} (${msg.author.id}): ${content}`);
      for (const att of msg.attachments.values()) {
        lines.push(`  -> Attachment: ${att.url}`);
      }
    }
  }
  return lines.join('\n');
}

export async function closeTicketById(
  guild: Guild,
  ticketId: number,
  closedById: string,
  reason: string | null = null
): Promise<{ ok: true; ticket: TicketRecord } | { ok: false; error: string }> {
  const ticket = getTicketById(ticketId);
  if (!ticket || ticket.guildId !== guild.id) {
    return { ok: false, error: 'Ticket not found' };
  }
  if (ticket.status === 'closed') {
    return { ok: false, error: 'Ticket is already closed' };
  }

  const settings = getGuildSettings(guild.id);
  const lang = resolveTicketsLang(settings, guild.preferredLocale);
  const channel = (guild.channels.cache.get(ticket.channelId) ?? await guild.channels.fetch(ticket.channelId).catch(() => null)) as TextChannel | ThreadChannel | null;

  let transcriptUrl: string | null = null;
  if (channel && channel.isTextBased()) {
    if (settings.ticketsLogChannelId) {
      const logChannel = guild.channels.cache.get(settings.ticketsLogChannelId) as TextChannel | undefined;
      if (logChannel && logChannel.isTextBased()) {
        const text = await buildTranscriptText(channel, ticket);
        const padded = String(ticket.ticketNumber).padStart(4, '0');
        const file = new AttachmentBuilder(Buffer.from(text, 'utf8'), { name: `ticket-${padded}-transcript.txt` });
        const logEmbed = new EmbedBuilder()
          .setColor(0xef4444)
          .setTitle(`🔒 Ticket #${padded} Closed`)
          .addFields(
            { name: 'Creator', value: `<@${ticket.creatorId}>`, inline: true },
            { name: 'Closed By', value: `<@${closedById}>`, inline: true },
            { name: 'Topic', value: ticket.topic, inline: false },
            ...(reason ? [{ name: 'Reason', value: reason, inline: false }] : [])
          )
          .setTimestamp();
        const sent = await logChannel.send({ embeds: [logEmbed], files: [file] }).catch(() => null);
        transcriptUrl = sent?.url ?? null;
      }
    }

    const closeEmbed = new EmbedBuilder()
      .setColor(0xef4444)
      .setDescription(
        lang === 'ru'
          ? `🔒 Тикет закрыт пользователем <@${closedById}>${reason ? `\nПричина: ${reason}` : ''}`
          : `🔒 Ticket closed by <@${closedById}>${reason ? `\nReason: ${reason}` : ''}`
      );

    if (channel.isThread()) {
      await channel.send({ embeds: [closeEmbed] }).catch(() => {});
      await channel.setLocked(true).catch(() => {});
      await channel.setArchived(true).catch(() => {});
    } else {
      const delRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`ticket_delete_${ticket.id}`)
          .setEmoji('🗑️')
          .setLabel(lang === 'ru' ? 'Удалить канал' : 'Delete Channel')
          .setStyle(ButtonStyle.Danger)
      );
      await channel.permissionOverwrites.edit(ticket.creatorId, { SendMessages: false }).catch(() => {});
      await channel.send({ embeds: [closeEmbed], components: [delRow] }).catch(() => {});
    }
  }

  const updated = closeTicketRecord(ticket.id, closedById, reason, transcriptUrl)!;
  return { ok: true, ticket: updated };
}

export async function claimTicketById(
  guild: Guild,
  ticketId: number,
  staffUserId: string
): Promise<TicketRecord | null> {
  const ticket = getTicketById(ticketId);
  if (!ticket || ticket.guildId !== guild.id || ticket.status !== 'open') return null;
  const updated = claimTicketRecord(ticketId, staffUserId);
  const channel = guild.channels.cache.get(ticket.channelId) as TextChannel | ThreadChannel | undefined;
  if (channel && channel.isTextBased()) {
    const lang = resolveTicketsLang(getGuildSettings(guild.id), guild.preferredLocale);
    await channel.send({
      content: lang === 'ru'
        ? `🙋 Тикет взят в работу: <@${staffUserId}>`
        : lang === 'de'
          ? `🙋 Ticket übernommen von <@${staffUserId}>`
          : `🙋 Ticket claimed by <@${staffUserId}>`,
    }).catch(() => {});
  }
  return updated;
}
