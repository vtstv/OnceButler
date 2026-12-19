// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - LFG Slash Command & Button Handlers
// Licensed under MIT License

import { ButtonInteraction, ChatInputCommandInteraction, EmbedBuilder, MessageFlags } from 'discord.js';
import {
  getLfgEventById,
  getLfgTemplateById,
  listGuildLfgEvents,
  updateLfgEventStatus,
  type LfgRoleKey,
} from '../../database/repositories/lfgRepo.js';
import { getGuildSettings } from '../../database/repositories/settingsRepo.js';
import { parseLfgDateTime } from '../../lfg/lfgDateParser.js';
import { canUserCreateLfg, startLfgEditWizardFromButton } from '../../lfg/lfgDmWizard.js';
import { applyLfgSignupAction, publishLfgEvent, refreshLfgMessage, resolveLfgLang } from '../../lfg/lfgService.js';
import { t } from '../../utils/i18n.js';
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
    await interaction.reply({ content: t(lang, 'lfg.cmd.disabled'), flags: MessageFlags.Ephemeral });
    return;
  }

  if (sub === 'create') {
    const member = interaction.member && 'roles' in interaction.member
      ? await interaction.guild.members.fetch(interaction.user.id).catch(() => null)
      : null;
    const allowed = member ? canUserCreateLfg(interaction.guild, member) : (settings.lfgAllowMemberCreate || hasAdminPermission(interaction));
    if (!allowed) {
      await interaction.reply({ content: t(lang, 'lfg.cmd.noPermission'), flags: MessageFlags.Ephemeral });
      return;
    }

    const templateId = interaction.options.getInteger('template_id');
    const tpl = templateId ? getLfgTemplateById(templateId) : null;
    if (templateId && (!tpl || tpl.guildId !== guildId)) {
      await interaction.reply({ content: t(lang, 'lfg.cmd.templateNotFound'), flags: MessageFlags.Ephemeral });
      return;
    }

    const title = interaction.options.getString('title') ?? tpl?.title ?? null;
    if (!title) {
      await interaction.reply({ content: t(lang, 'lfg.cmd.needTitleOrTemplate'), flags: MessageFlags.Ephemeral });
      return;
    }

    const game = interaction.options.getString('game') ?? tpl?.game ?? null;
    const activityType = interaction.options.getString('activity') ?? tpl?.activityType ?? 'raid';
    const maxSlots = interaction.options.getInteger('slots') ?? tpl?.maxSlots ?? settings.lfgDefaultMaxSlots;
    const dateInput = interaction.options.getString('date');
    const inMinutes = interaction.options.getInteger('in_minutes');
    const roleMode = interaction.options.getString('mode');
    const description = interaction.options.getString('description') ?? tpl?.description ?? null;

    let startsAt: number | null = null;
    if (dateInput) {
      const parsed = parseLfgDateTime(dateInput, settings.lfgTimezone);
      if (!parsed.ok) {
        await interaction.reply({
          content: t(lang, 'lfg.cmd.invalidDate', { tz: settings.lfgTimezone }),
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      startsAt = parsed.timestampMs;
    } else if (inMinutes) {
      startsAt = Date.now() + inMinutes * 60_000;
    } else if (tpl?.defaultTime) {
      const parsed = parseLfgDateTime(tpl.defaultTime, settings.lfgTimezone);
      if (parsed.ok) startsAt = parsed.timestampMs;
    }

    const rolesConfig = roleMode === 'roles'
      ? { tank: 1, healer: 1, dps: Math.max(1, maxSlots - 2) }
      : roleMode === 'squad'
        ? null
        : (tpl?.rolesConfig ?? null);

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const res = await publishLfgEvent(interaction.guild, {
      channelId: tpl?.channelId || settings.lfgChannelId || interaction.channelId,
      creatorId: interaction.user.id,
      title,
      game,
      description,
      activityType,
      maxSlots,
      startsAt,
      rolesConfig,
      imageUrl: tpl?.imageUrl ?? null,
    });

    await interaction.editReply({
      content: res.ok
        ? t(lang, 'lfg.cmd.created', { title: res.event.title, channelId: res.event.channelId })
        : `❌ ${res.error}`,
    });
    return;
  }

  if (sub === 'list') {
    const events = listGuildLfgEvents(guildId, false, 15);
    const embed = new EmbedBuilder()
      .setColor(0x10b981)
      .setTitle(t(lang, 'lfg.cmd.listTitle'))
      .setDescription(
        events.length === 0
          ? t(lang, 'lfg.cmd.listEmpty')
          : events.map(e => `**#${e.id}** — **${e.title}** (${e.activityType}, max ${e.maxSlots})${e.startsAt ? ` • <t:${Math.floor(e.startsAt / 1000)}:R>` : ''}`).join('\n')
      );
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    return;
  }

  if (sub === 'close') {
    const id = interaction.options.getInteger('id', true);
    const event = getLfgEventById(id);
    if (!event || event.guildId !== guildId) {
      await interaction.reply({ content: t(lang, 'lfg.cmd.notFound'), flags: MessageFlags.Ephemeral });
      return;
    }
    if (event.creatorId !== interaction.user.id && !hasAdminPermission(interaction)) {
      await interaction.reply({ content: t(lang, 'lfg.cmd.onlyCreatorOrAdmin'), flags: MessageFlags.Ephemeral });
      return;
    }
    updateLfgEventStatus(id, 'closed');
    await refreshLfgMessage(interaction.guild, id);
    await interaction.reply({ content: t(lang, 'lfg.cmd.closed', { id: String(id) }), flags: MessageFlags.Ephemeral });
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
      await interaction.reply({ content: t(lang, 'lfg.cmd.notFound'), flags: MessageFlags.Ephemeral });
      return;
    }
    await refreshLfgMessage(interaction.guild, eventId);
    await interaction.reply({
      content: t(lang, res.finalStatus === 'standby' ? 'lfg.cmd.joinedStandby' : 'lfg.cmd.joined'),
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (interaction.customId.startsWith('lfg_standby_')) {
    const eventId = Number.parseInt(interaction.customId.replace('lfg_standby_', ''), 10);
    const res = applyLfgSignupAction(eventId, interaction.user.id, 'standby', 'flex');
    if (!res || res.event.guildId !== guildId) {
      await interaction.reply({ content: t(lang, 'lfg.cmd.notFound'), flags: MessageFlags.Ephemeral });
      return;
    }
    await refreshLfgMessage(interaction.guild, eventId);
    await interaction.reply({ content: t(lang, 'lfg.cmd.standby'), flags: MessageFlags.Ephemeral });
    return;
  }

  if (interaction.customId.startsWith('lfg_leave_')) {
    const eventId = Number.parseInt(interaction.customId.replace('lfg_leave_', ''), 10);
    const res = applyLfgSignupAction(eventId, interaction.user.id, 'leave');
    if (!res || res.event.guildId !== guildId) {
      await interaction.reply({ content: t(lang, 'lfg.cmd.notFound'), flags: MessageFlags.Ephemeral });
      return;
    }
    await refreshLfgMessage(interaction.guild, eventId);
    await interaction.reply({ content: t(lang, 'lfg.cmd.left'), flags: MessageFlags.Ephemeral });
    return;
  }

  if (interaction.customId.startsWith('lfg_edit_')) {
    const eventId = Number.parseInt(interaction.customId.replace('lfg_edit_', ''), 10);
    if (!Number.isFinite(eventId)) return;
    await startLfgEditWizardFromButton(interaction, eventId);
    return;
  }

  if (interaction.customId.startsWith('lfg_close_')) {
    const eventId = Number.parseInt(interaction.customId.replace('lfg_close_', ''), 10);
    const event = getLfgEventById(eventId);
    if (!event || event.guildId !== guildId) return;
    if (event.creatorId !== interaction.user.id && !hasAdminPermission(interaction)) {
      await interaction.reply({ content: t(lang, 'lfg.cmd.onlyCreatorOrAdmin'), flags: MessageFlags.Ephemeral });
      return;
    }
    updateLfgEventStatus(eventId, 'closed');
    await refreshLfgMessage(interaction.guild, eventId);
    await interaction.reply({ content: t(lang, 'lfg.cmd.closed', { id: String(eventId) }), flags: MessageFlags.Ephemeral });
  }
}
