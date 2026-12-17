// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - LFG / Squad Signups Service
// Licensed under MIT License

import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  EmbedBuilder,
  Guild,
  TextChannel,
} from 'discord.js';
import {
  createLfgEvent,
  getLfgEventById,
  getLfgSignups,
  getUpcomingUnremindedLfgEvents,
  markLfgReminderSent,
  removeLfgSignup,
  setLfgEventMessageId,
  updateLfgEventStatus,
  upsertLfgSignup,
  type LfgEventRecord,
  type LfgRoleKey,
  type LfgRolesConfig,
} from '../database/repositories/lfgRepo.js';
import { getGuildSettings, type GuildSettings } from '../database/repositories/settingsRepo.js';
import { resolveModuleLocale, type Locale } from '../utils/i18n.js';

export function resolveLfgLang(
  settings: GuildSettings,
  guildPreferredLocale?: string | null,
  hintTexts: Array<string | null | undefined> = []
): Locale {
  return resolveModuleLocale({
    moduleLocale: settings.lfgLanguage,
    serverLocale: settings.language,
    guildPreferredLocale,
    hintTexts,
  });
}

const ROLE_LABELS: Record<'en' | 'ru' | 'de', Record<LfgRoleKey, string>> = {
  en: { tank: '🛡️ Tank', healer: '💚 Healer', dps: '⚔️ DPS', flex: '🔄 Flex', member: '🎮 Squad' },
  ru: { tank: '🛡️ Танк', healer: '💚 Хил', dps: '⚔️ ДД', flex: '🔄 Флекс', member: '🎮 Состав' },
  de: { tank: '🛡️ Tank', healer: '💚 Heiler', dps: '⚔️ DPS', flex: '🔄 Flex', member: '🎮 Gruppe' },
};

export function buildLfgMessagePayload(guildId: string, event: LfgEventRecord, guildPreferredLocale?: string | null) {
  const settings = getGuildSettings(guildId);
  const lang = resolveLfgLang(settings, guildPreferredLocale, [event.title, event.description]);
  const signups = getLfgSignups(event.id);
  const joined = signups.filter(s => s.status === 'joined');
  const standby = signups.filter(s => s.status === 'standby');

  const color = event.status === 'closed' || event.status === 'cancelled'
    ? 0x6b7280
    : event.status === 'full'
      ? 0xf59e0b
      : 0x10b981;

  const statusText = {
    en: { open: '🟢 Recruiting', full: '🟡 Full (Standby Open)', closed: '🔒 Closed', cancelled: '❌ Cancelled' },
    ru: { open: '🟢 Набор открыт', full: '🟡 Состав полон (есть запас)', closed: '🔒 Закрыт', cancelled: '❌ Отменён' },
    de: { open: '🟢 Offen', full: '🟡 Voll (Reserve offen)', closed: '🔒 Geschlossen', cancelled: '❌ Abgesagt' },
  }[lang][event.status];

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(`⚔️ ${event.title}`)
    .setFooter({ text: `LFG #${event.id} • ${statusText}` })
    .setTimestamp(event.createdAt);

  const metaLines: string[] = [];
  if (event.game) metaLines.push(`🎮 **${event.game}**`);
  metaLines.push(`📌 **${event.activityType.toUpperCase()}**`);
  metaLines.push(`👑 <@${event.creatorId}>`);
  if (event.startsAt) {
    const unix = Math.floor(event.startsAt / 1000);
    metaLines.push(`🕒 <t:${unix}:F> (<t:${unix}:R>)`);
  }
  if (event.description) metaLines.push('', event.description);
  embed.setDescription(metaLines.join('\n'));

  if (event.rolesConfig) {
    const roleKeys: Array<keyof LfgRolesConfig> = ['tank', 'healer', 'dps', 'flex'];
    for (const rk of roleKeys) {
      const cap = event.rolesConfig[rk];
      const membersInRole = joined.filter(s => s.roleKey === rk);
      if (cap === undefined && membersInRole.length === 0) continue;
      const header = `${ROLE_LABELS[lang][rk]} (${membersInRole.length}${cap ? `/${cap}` : ''})`;
      embed.addFields({
        name: header,
        value: membersInRole.length > 0 ? membersInRole.map(s => `<@${s.userId}>`).join('\n') : '—',
        inline: true,
      });
    }
  } else {
    const title = lang === 'ru'
      ? `👥 Участники (${joined.length}/${event.maxSlots})`
      : lang === 'de'
        ? `👥 Teilnehmer (${joined.length}/${event.maxSlots})`
        : `👥 Roster (${joined.length}/${event.maxSlots})`;
    embed.addFields({
      name: title,
      value: joined.length > 0 ? joined.map((s, i) => `${i + 1}. <@${s.userId}>`).join('\n') : '—',
      inline: false,
    });
  }

  if (standby.length > 0) {
    embed.addFields({
      name: lang === 'ru'
        ? `🕒 Запас (${standby.length})`
        : lang === 'de'
          ? `🕒 Reserve (${standby.length})`
          : `🕒 Standby (${standby.length})`,
      value: standby.map((s, i) => `${i + 1}. <@${s.userId}>`).join('\n'),
      inline: false,
    });
  }

  const isClosed = event.status === 'closed' || event.status === 'cancelled';
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];

  if (!isClosed) {
    if (event.rolesConfig) {
      rows.push(
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId(`lfg_join_${event.id}_tank`).setLabel(ROLE_LABELS[lang].tank).setStyle(ButtonStyle.Primary),
          new ButtonBuilder().setCustomId(`lfg_join_${event.id}_healer`).setLabel(ROLE_LABELS[lang].healer).setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId(`lfg_join_${event.id}_dps`).setLabel(ROLE_LABELS[lang].dps).setStyle(ButtonStyle.Danger),
          new ButtonBuilder().setCustomId(`lfg_join_${event.id}_flex`).setLabel(ROLE_LABELS[lang].flex).setStyle(ButtonStyle.Secondary)
        )
      );
    } else {
      rows.push(
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(`lfg_join_${event.id}_member`)
            .setEmoji('✅')
            .setLabel(lang === 'ru' ? 'Записаться' : lang === 'de' ? 'Beitreten' : 'Join Squad')
            .setStyle(ButtonStyle.Success)
        )
      );
    }

    rows.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`lfg_standby_${event.id}`)
          .setEmoji('🕒')
          .setLabel(lang === 'ru' ? 'В запас' : lang === 'de' ? 'Reserve' : 'Standby')
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(`lfg_leave_${event.id}`)
          .setEmoji('❌')
          .setLabel(lang === 'ru' ? 'Выйти' : lang === 'de' ? 'Verlassen' : 'Leave')
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(`lfg_close_${event.id}`)
          .setEmoji('🔒')
          .setLabel(lang === 'ru' ? 'Закрыть сбор' : lang === 'de' ? 'Schließen' : 'Close')
          .setStyle(ButtonStyle.Danger)
      )
    );
  }

  return { embeds: [embed], components: rows };
}

export async function publishLfgEvent(
  guild: Guild,
  input: {
    channelId?: string | null;
    creatorId: string;
    title: string;
    game?: string | null;
    description?: string | null;
    activityType?: string;
    maxSlots?: number;
    startsAt?: number | null;
    rolesConfig?: LfgRolesConfig | null;
  }
): Promise<{ ok: true; event: LfgEventRecord } | { ok: false; error: string }> {
  const settings = getGuildSettings(guild.id);
  const channelId = input.channelId || settings.lfgChannelId;
  if (!channelId) {
    return { ok: false, error: 'lfgChannelId is not configured' };
  }
  const channel = guild.channels.cache.get(channelId) as TextChannel | undefined;
  if (!channel || !channel.isTextBased()) {
    return { ok: false, error: 'Configured LFG channel not found' };
  }

  const maxSlots = Math.max(2, Math.min(50, input.maxSlots ?? settings.lfgDefaultMaxSlots));
  const event = createLfgEvent({
    guildId: guild.id,
    channelId,
    creatorId: input.creatorId,
    title: input.title,
    game: input.game,
    description: input.description,
    activityType: input.activityType ?? 'raid',
    maxSlots,
    startsAt: input.startsAt ?? null,
    rolesConfig: input.rolesConfig ?? null,
  });

  // Creator automatically joins as first member/flex unless role-based where creator can pick later
  if (!input.rolesConfig) {
    upsertLfgSignup(event.id, input.creatorId, 'member', 'joined');
  }

  const payload = buildLfgMessagePayload(guild.id, event, guild.preferredLocale);
  const ping = settings.lfgPingRoleId ? `<@&${settings.lfgPingRoleId}>` : undefined;
  const sent = await channel.send({ content: ping, ...payload });
  setLfgEventMessageId(event.id, sent.id);

  return { ok: true, event: getLfgEventById(event.id)! };
}

export async function refreshLfgMessage(guild: Guild, eventId: number): Promise<void> {
  const event = getLfgEventById(eventId);
  if (!event || event.guildId !== guild.id || !event.messageId) return;

  const channel = guild.channels.cache.get(event.channelId) as TextChannel | undefined;
  if (!channel || !channel.isTextBased()) return;

  try {
    const msg = await channel.messages.fetch(event.messageId);
    await msg.edit(buildLfgMessagePayload(guild.id, event, guild.preferredLocale));
  } catch (err) {
    console.error(`[LFG] Failed to refresh message for event ${eventId}:`, err);
  }
}

export function applyLfgSignupAction(
  eventId: number,
  userId: string,
  action: 'join' | 'standby' | 'leave',
  roleKey: LfgRoleKey = 'member'
): { event: LfgEventRecord; finalStatus: 'joined' | 'standby' | 'left' } | null {
  const event = getLfgEventById(eventId);
  if (!event || event.status === 'closed' || event.status === 'cancelled') return null;

  if (action === 'leave') {
    removeLfgSignup(eventId, userId);
    // Auto-promote oldest standby if there's an open slot
    const signups = getLfgSignups(eventId);
    const joined = signups.filter(s => s.status === 'joined');
    const standby = signups.filter(s => s.status === 'standby');
    if (joined.length < event.maxSlots && standby.length > 0 && !event.rolesConfig) {
      upsertLfgSignup(eventId, standby[0].userId, standby[0].roleKey, 'joined');
    }
    const updatedCount = getLfgSignups(eventId).filter(s => s.status === 'joined').length;
    const nextStatus = updatedCount >= event.maxSlots ? 'full' : 'open';
    const updatedEvent = updateLfgEventStatus(eventId, nextStatus)!;
    return { event: updatedEvent, finalStatus: 'left' };
  }

  if (action === 'standby') {
    upsertLfgSignup(eventId, userId, roleKey, 'standby');
    const updatedCount = getLfgSignups(eventId).filter(s => s.status === 'joined').length;
    const nextStatus = updatedCount >= event.maxSlots ? 'full' : 'open';
    return { event: updateLfgEventStatus(eventId, nextStatus)!, finalStatus: 'standby' };
  }

  // action === 'join'
  const signups = getLfgSignups(eventId);
  const existing = signups.find(s => s.userId === userId);
  const otherJoined = signups.filter(s => s.status === 'joined' && s.userId !== userId);

  let assignStatus: 'joined' | 'standby' = 'joined';
  if (otherJoined.length >= event.maxSlots) {
    assignStatus = 'standby';
  } else if (event.rolesConfig && event.rolesConfig[roleKey as keyof LfgRolesConfig]) {
    const cap = event.rolesConfig[roleKey as keyof LfgRolesConfig]!;
    const roleTaken = otherJoined.filter(s => s.roleKey === roleKey).length;
    if (roleTaken >= cap) {
      assignStatus = 'standby';
    }
  }

  if (existing && existing.status === assignStatus && existing.roleKey === roleKey) {
    return { event, finalStatus: assignStatus };
  }

  upsertLfgSignup(eventId, userId, roleKey, assignStatus);
  const finalJoinedCount = getLfgSignups(eventId).filter(s => s.status === 'joined').length;
  const updatedEvent = updateLfgEventStatus(eventId, finalJoinedCount >= event.maxSlots ? 'full' : 'open')!;
  return { event: updatedEvent, finalStatus: assignStatus };
}

export async function processLfgRemindersTick(client: Client): Promise<void> {
  // Check upcoming events up to 30m ahead, respecting each guild's lfgReminderMinutes
  const candidates = getUpcomingUnremindedLfgEvents(Date.now() + 60 * 60 * 1000);
  for (const event of candidates) {
    const guild = client.guilds.cache.get(event.guildId);
    if (!guild || !event.startsAt) continue;

    const settings = getGuildSettings(guild.id);
    if (!settings.enableLfg) continue;

    const leadMs = Math.max(1, settings.lfgReminderMinutes) * 60 * 1000;
    if (event.startsAt - Date.now() > leadMs) continue;

    const channel = guild.channels.cache.get(event.channelId) as TextChannel | undefined;
    const signups = getLfgSignups(event.id).filter(s => s.status === 'joined');
    if (channel && channel.isTextBased() && signups.length > 0) {
      const lang = resolveLfgLang(settings, guild.preferredLocale, [event.title, event.description]);
      const unix = Math.floor(event.startsAt / 1000);
      const mentions = signups.map(s => `<@${s.userId}>`).join(' ');
      const text = lang === 'ru'
        ? `⏰ Напоминание: сбор **${event.title}** начинается <t:${unix}:R>!`
        : lang === 'de'
          ? `⏰ Erinnerung: Gruppe **${event.title}** startet <t:${unix}:R>!`
          : `⏰ Reminder: squad **${event.title}** starts <t:${unix}:R>!`;
      await channel.send({ content: `${mentions}\n${text}` }).catch(() => {});
    }

    markLfgReminderSent(event.id);
  }
}
