// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Simplified Raid Creation & Editing Wizard via DM
// Licensed under MIT License

import {
  ActionRowBuilder,
  ButtonBuilder,
  EmbedBuilder,
  MessageFlags,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  type ButtonInteraction,
  type Client,
  type Guild,
  type GuildMember,
  type Message,
  type StringSelectMenuInteraction,
} from 'discord.js';
import { env } from '../config/env.js';
import {
  getLfgEventById,
  getLfgTemplateById,
  updateLfgEvent,
  type LfgEventRecord,
} from '../database/repositories/lfgRepo.js';
import { getGuildSettings } from '../database/repositories/settingsRepo.js';
import { isSafeExternalHttpUrl } from '../api/utils/validators.js';
import { t, type Locale } from '../utils/i18n.js';
import { parseLfgDateTime, resolveQuickDayTimestamp } from './lfgDateParser.js';
import { publishLfgEvent, refreshLfgMessage, resolveLfgLang } from './lfgService.js';
import {
  buildConfirmPayload,
  buildDateStepPayload,
  buildEditPickPayload,
  buildTemplateStepPayload,
  cancelBtn,
  canUserCreateLfg,
  canUserEditLfgEvent,
  listEditableGuildLfgEvents,
  parseSlotsOrRolesInput,
  resolveFallbackLocale,
  type WizardSession,
} from './lfgDmWizardViews.js';

export { canUserCreateLfg, canUserEditLfgEvent };

const SESSION_TTL_MS = 15 * 60 * 1000;
const MAX_SESSIONS = 200;
const sessions = new Map<string, WizardSession>();

const DM_TRIGGER_RE = /^(?:рейд|сбор|lfg|raid|!lfg|!raid|\/lfg)\s*$/iu;

function pruneSessions(now = Date.now()): void {
  for (const [k, s] of sessions) {
    if (now - s.updatedAt > SESSION_TTL_MS) sessions.delete(k);
  }
  if (sessions.size > MAX_SESSIONS) {
    const oldest = [...sessions.entries()].sort((a, b) => a[1].updatedAt - b[1].updatedAt);
    for (let i = 0; i < sessions.size - MAX_SESSIONS; i++) {
      sessions.delete(oldest[i][0]);
    }
  }
}

function createBaseSession(userId: string, guild: Guild): WizardSession {
  const settings = getGuildSettings(guild.id);
  const lang = resolveLfgLang(settings, guild.preferredLocale);
  return {
    userId,
    guildId: guild.id,
    lang,
    mode: 'create',
    editingEventId: null,
    step: 'select_template',
    templateId: null,
    channelId: settings.lfgChannelId,
    title: '',
    game: null,
    description: null,
    activityType: 'raid',
    maxSlots: settings.lfgDefaultMaxSlots ?? 4,
    rolesConfig: null,
    imageUrl: null,
    defaultTime: null,
    startsAt: null,
    updatedAt: Date.now(),
  };
}

function createEditSession(userId: string, guild: Guild, event: LfgEventRecord): WizardSession {
  const settings = getGuildSettings(guild.id);
  const lang = resolveLfgLang(settings, guild.preferredLocale, [event.title, event.description]);
  return {
    userId,
    guildId: guild.id,
    lang,
    mode: 'edit',
    editingEventId: event.id,
    step: 'confirm',
    templateId: null,
    channelId: event.channelId,
    title: event.title,
    game: event.game,
    description: event.description,
    activityType: event.activityType,
    maxSlots: event.maxSlots,
    rolesConfig: event.rolesConfig ? { ...event.rolesConfig } : null,
    imageUrl: event.imageUrl,
    defaultTime: null,
    startsAt: event.startsAt,
    updatedAt: Date.now(),
  };
}

async function resolveStep1Payload(guild: Guild, member: GuildMember, session: WizardSession) {
  const canCreate = canUserCreateLfg(guild, member);
  const editable = listEditableGuildLfgEvents(guild, member);
  if (!canCreate && editable.length > 0) {
    session.step = 'select_event';
    return buildEditPickPayload(session, editable, false);
  }
  session.step = 'select_template';
  return buildTemplateStepPayload(session, editable.length);
}

export async function startLfgWizardFromButton(interaction: ButtonInteraction): Promise<void> {
  const guildId = interaction.customId.slice('lfg_dm_start:'.length);
  const guild = interaction.client.guilds.cache.get(guildId);
  if (!guild) {
    await interaction.reply({
      content: t(resolveFallbackLocale(interaction.locale), 'lfg.wiz.serverNotFound'),
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  const settings = getGuildSettings(guild.id);
  const lang = resolveLfgLang(settings, guild.preferredLocale);
  const member = await guild.members.fetch(interaction.user.id).catch(() => null);
  if (!member) {
    await interaction.reply({ content: t(lang, 'lfg.cmd.noPermission'), flags: MessageFlags.Ephemeral });
    return;
  }
  const canCreate = canUserCreateLfg(guild, member);
  const editable = listEditableGuildLfgEvents(guild, member);
  if (!canCreate && editable.length === 0) {
    await interaction.reply({ content: t(lang, 'lfg.cmd.noPermission'), flags: MessageFlags.Ephemeral });
    return;
  }

  pruneSessions();
  const session = createBaseSession(interaction.user.id, guild);
  const payload = await resolveStep1Payload(guild, member, session);
  sessions.set(interaction.user.id, session);

  try {
    await interaction.user.send(payload);
    await interaction.reply({ content: t(lang, 'lfg.wiz.dmSent'), flags: MessageFlags.Ephemeral });
  } catch {
    sessions.delete(interaction.user.id);
    await interaction.reply({ content: t(lang, 'lfg.wiz.dmBlocked'), flags: MessageFlags.Ephemeral });
  }
}

export async function startLfgEditWizardFromButton(
  interaction: ButtonInteraction,
  eventId: number
): Promise<void> {
  if (!interaction.guild) return;
  const guild = interaction.guild;
  const settings = getGuildSettings(guild.id);
  const lang = resolveLfgLang(settings, guild.preferredLocale);

  const event = getLfgEventById(eventId);
  if (!event || event.guildId !== guild.id || event.status === 'closed' || event.status === 'cancelled') {
    await interaction.reply({ content: t(lang, 'lfg.wiz.editClosedOrMissing'), flags: MessageFlags.Ephemeral });
    return;
  }

  const member = await guild.members.fetch(interaction.user.id).catch(() => null);
  if (!member || !canUserEditLfgEvent(guild, member, event)) {
    await interaction.reply({ content: t(lang, 'lfg.cmd.onlyCreatorOrAdminEdit'), flags: MessageFlags.Ephemeral });
    return;
  }

  pruneSessions();
  const session = createEditSession(interaction.user.id, guild, event);
  sessions.set(interaction.user.id, session);

  try {
    await interaction.user.send(buildConfirmPayload(session));
    await interaction.reply({ content: t(session.lang, 'lfg.wiz.dmSent'), flags: MessageFlags.Ephemeral });
  } catch {
    sessions.delete(interaction.user.id);
    await interaction.reply({ content: t(session.lang, 'lfg.wiz.dmBlocked'), flags: MessageFlags.Ephemeral });
  }
}

export async function handleLfgWizardDM(client: Client, message: Message): Promise<boolean> {
  if (message.author.bot || message.guild) return false;
  pruneSessions();

  const text = message.content.trim();
  if (message.author.id === env.adminId && text.startsWith('!') && !DM_TRIGGER_RE.test(text)) {
    return false;
  }

  const existing = sessions.get(message.author.id);

  if (DM_TRIGGER_RE.test(text)) {
    const eligible: Array<{ guild: Guild; member: GuildMember }> = [];
    for (const guild of client.guilds.cache.values()) {
      const m = await guild.members.fetch(message.author.id).catch(() => null);
      if (!m) continue;
      if (canUserCreateLfg(guild, m) || listEditableGuildLfgEvents(guild, m).length > 0) {
        eligible.push({ guild, member: m });
      }
    }
    if (eligible.length === 0) {
      const fallbackLang: Locale = /[а-яё]/i.test(text) ? 'ru' : 'en';
      await message.reply(t(fallbackLang, 'lfg.wiz.noEligibleServers'));
      return true;
    }
    if (eligible.length === 1) {
      const { guild, member } = eligible[0];
      const session = createBaseSession(message.author.id, guild);
      const payload = await resolveStep1Payload(guild, member, session);
      sessions.set(message.author.id, session);
      await message.reply(payload);
      return true;
    }

    const firstLang = resolveLfgLang(getGuildSettings(eligible[0].guild.id), eligible[0].guild.preferredLocale);
    const session: WizardSession = {
      userId: message.author.id,
      guildId: null,
      lang: firstLang,
      mode: 'create',
      editingEventId: null,
      step: 'select_guild',
      templateId: null,
      channelId: null,
      title: '',
      game: null,
      description: null,
      activityType: 'raid',
      maxSlots: 4,
      rolesConfig: null,
      imageUrl: null,
      defaultTime: null,
      startsAt: null,
      updatedAt: Date.now(),
    };
    sessions.set(message.author.id, session);

    const select = new StringSelectMenuBuilder()
      .setCustomId('lfg_wiz_guild')
      .setPlaceholder(t(firstLang, 'lfg.wiz.guildPlaceholder'))
      .addOptions(eligible.slice(0, 25).map(({ guild: g }) => new StringSelectMenuOptionBuilder().setLabel(g.name.slice(0, 80)).setValue(g.id)));
    const embed = new EmbedBuilder()
      .setColor(0x6366f1)
      .setTitle(t(firstLang, 'lfg.wiz.guildTitle'))
      .setDescription(t(firstLang, 'lfg.wiz.guildDesc'));
    await message.reply({
      embeds: [embed],
      components: [
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select),
        new ActionRowBuilder<ButtonBuilder>().addComponents(cancelBtn(firstLang)),
      ],
    });
    return true;
  }

  if (!existing || !existing.guildId) return false;
  existing.updatedAt = Date.now();
  const settings = getGuildSettings(existing.guildId);
  const lang = existing.lang;

  if (existing.step === 'enter_date') {
    const parsed = parseLfgDateTime(text, settings.lfgTimezone);
    if (!parsed.ok) {
      await message.reply(t(lang, 'lfg.wiz.dateInvalid'));
      return true;
    }
    existing.startsAt = parsed.timestampMs;
    if (!existing.title) {
      existing.step = 'enter_title';
      await message.reply(t(lang, 'lfg.wiz.enterTitle'));
    } else {
      existing.step = 'confirm';
      await message.reply(buildConfirmPayload(existing));
    }
    return true;
  }

  if (existing.step === 'enter_title') {
    existing.title = text.slice(0, 100);
    if (existing.mode === 'edit' || existing.templateId) {
      existing.step = 'confirm';
      await message.reply(buildConfirmPayload(existing));
    } else {
      existing.step = 'enter_slots';
      await message.reply(t(lang, 'lfg.wiz.enterSlotsOrRoles'));
    }
    return true;
  }

  if (existing.step === 'enter_game') {
    existing.game = text === '-' ? null : text.slice(0, 80);
    existing.step = 'confirm';
    await message.reply(buildConfirmPayload(existing));
    return true;
  }

  if (existing.step === 'enter_image') {
    if (text === '-') {
      existing.imageUrl = null;
    } else if (!isSafeExternalHttpUrl(text) || text.length > 512) {
      await message.reply(t(lang, 'lfg.wiz.invalidImageUrl'));
      return true;
    } else {
      existing.imageUrl = text;
    }
    existing.step = 'confirm';
    await message.reply(buildConfirmPayload(existing));
    return true;
  }

  if (existing.step === 'enter_slots') {
    const parsed = parseSlotsOrRolesInput(text);
    if (!parsed) {
      await message.reply(t(lang, 'lfg.wiz.invalidSlotsOrRoles'));
      return true;
    }
    existing.maxSlots = parsed.maxSlots;
    existing.rolesConfig = parsed.rolesConfig;
    existing.step = 'confirm';
    await message.reply(buildConfirmPayload(existing));
    return true;
  }

  if (existing.step === 'enter_description') {
    existing.description = text === '-' ? null : text.slice(0, 400);
    existing.step = 'confirm';
    await message.reply(buildConfirmPayload(existing));
    return true;
  }

  return false;
}

export async function handleLfgWizardComponent(
  interaction: ButtonInteraction | StringSelectMenuInteraction
): Promise<boolean> {
  const id = interaction.customId;
  if (!id.startsWith('lfg_wiz_')) return false;

  const s = sessions.get(interaction.user.id);
  const fallbackLang = resolveFallbackLocale(interaction.locale);

  if (id === 'lfg_wiz_cancel') {
    const lang = s?.lang ?? fallbackLang;
    const key = s?.mode === 'edit' ? 'lfg.wiz.editCancelled' : 'lfg.wiz.cancelled';
    sessions.delete(interaction.user.id);
    await interaction.update({ content: t(lang, key), embeds: [], components: [] }).catch(() => {});
    return true;
  }

  if (!s) {
    await interaction.reply({ content: t(fallbackLang, 'lfg.wiz.expired'), flags: MessageFlags.Ephemeral }).catch(() => {});
    return true;
  }
  s.updatedAt = Date.now();

  if (interaction.isStringSelectMenu() && id === 'lfg_wiz_guild') {
    const guild = interaction.client.guilds.cache.get(interaction.values[0]);
    if (!guild) {
      await interaction.reply({ content: t(s.lang, 'lfg.wiz.serverNotFound') });
      return true;
    }
    const member = await guild.members.fetch(interaction.user.id).catch(() => null);
    if (!member) {
      await interaction.reply({ content: t(s.lang, 'lfg.cmd.noPermission') });
      return true;
    }
    const next = createBaseSession(interaction.user.id, guild);
    const payload = await resolveStep1Payload(guild, member, next);
    sessions.set(interaction.user.id, next);
    await interaction.update(payload);
    return true;
  }

  if (id === 'lfg_wiz_edit_existing' || id === 'lfg_wiz_back_start') {
    const guild = interaction.client.guilds.cache.get(s.guildId!);
    const member = guild ? await guild.members.fetch(interaction.user.id).catch(() => null) : null;
    if (!guild || !member) {
      await interaction.update({ content: t(s.lang, 'lfg.wiz.serverNotFound'), embeds: [], components: [] });
      sessions.delete(interaction.user.id);
      return true;
    }
    if (id === 'lfg_wiz_edit_existing') {
      const editable = listEditableGuildLfgEvents(guild, member);
      s.step = 'select_event';
      await interaction.update(buildEditPickPayload(s, editable, canUserCreateLfg(guild, member)));
      return true;
    }
    const payload = await resolveStep1Payload(guild, member, s);
    await interaction.update(payload);
    return true;
  }

  if (interaction.isStringSelectMenu() && id === 'lfg_wiz_pick_event') {
    const eventId = Number.parseInt(interaction.values[0], 10);
    const guild = interaction.client.guilds.cache.get(s.guildId!);
    const member = guild ? await guild.members.fetch(interaction.user.id).catch(() => null) : null;
    const event = getLfgEventById(eventId);
    if (!guild || !member || !event || !canUserEditLfgEvent(guild, member, event)) {
      await interaction.update({ content: t(s.lang, 'lfg.wiz.editClosedOrMissing'), embeds: [], components: [] });
      sessions.delete(interaction.user.id);
      return true;
    }
    const editSession = createEditSession(interaction.user.id, guild, event);
    sessions.set(interaction.user.id, editSession);
    await interaction.update(buildConfirmPayload(editSession));
    return true;
  }

  if (interaction.isStringSelectMenu() && id === 'lfg_wiz_tpl') {
    const tplId = Number.parseInt(interaction.values[0], 10);
    const tpl = getLfgTemplateById(tplId);
    if (!tpl || tpl.guildId !== s.guildId) {
      await interaction.reply({ content: t(s.lang, 'lfg.cmd.templateNotFound') });
      return true;
    }
    s.templateId = tpl.id;
    s.title = tpl.title;
    s.game = tpl.game;
    s.description = tpl.description;
    s.activityType = tpl.activityType;
    s.channelId = tpl.channelId || getGuildSettings(s.guildId!).lfgChannelId;
    s.maxSlots = tpl.maxSlots;
    s.rolesConfig = tpl.rolesConfig;
    s.imageUrl = tpl.imageUrl;
    s.defaultTime = tpl.defaultTime;
    s.step = 'enter_date';
    await interaction.update(buildDateStepPayload(s));
    return true;
  }

  if (id === 'lfg_wiz_scratch') {
    s.mode = 'create';
    s.editingEventId = null;
    s.templateId = null;
    s.title = '';
    s.imageUrl = null;
    s.defaultTime = null;
    s.step = 'enter_date';
    await interaction.update(buildDateStepPayload(s));
    return true;
  }

  if (id === 'lfg_wiz_quick_0' || id === 'lfg_wiz_quick_1') {
    const offset: 0 | 1 = id.endsWith('1') ? 1 : 0;
    const settings = getGuildSettings(s.guildId!);
    s.startsAt = s.defaultTime ? resolveQuickDayTimestamp(offset, s.defaultTime, settings.lfgTimezone) : null;
    s.step = s.title ? 'confirm' : 'enter_title';
    await interaction.update(
      s.step === 'confirm'
        ? buildConfirmPayload(s)
        : { content: t(s.lang, 'lfg.wiz.enterTitle'), embeds: [], components: [] }
    );
    return true;
  }

  if (id === 'lfg_wiz_skip_date') {
    s.startsAt = null;
    if (s.title) {
      s.step = 'confirm';
      await interaction.update(buildConfirmPayload(s));
    } else {
      s.step = 'enter_title';
      await interaction.update({ content: t(s.lang, 'lfg.wiz.enterTitle'), embeds: [], components: [] });
    }
    return true;
  }

  if (id === 'lfg_wiz_edit_date') {
    s.step = 'enter_date';
    await interaction.update(buildDateStepPayload(s));
    return true;
  }
  if (id === 'lfg_wiz_edit_title') {
    s.step = 'enter_title';
    await interaction.update({ content: t(s.lang, 'lfg.wiz.enterTitle'), embeds: [], components: [] });
    return true;
  }
  if (id === 'lfg_wiz_edit_game') {
    s.step = 'enter_game';
    await interaction.update({ content: t(s.lang, 'lfg.wiz.enterGame'), embeds: [], components: [] });
    return true;
  }
  if (id === 'lfg_wiz_edit_image') {
    s.step = 'enter_image';
    await interaction.update({ content: t(s.lang, 'lfg.wiz.enterImage'), embeds: [], components: [] });
    return true;
  }
  if (id === 'lfg_wiz_edit_slots') {
    s.step = 'enter_slots';
    await interaction.update({ content: t(s.lang, 'lfg.wiz.enterSlotsOrRoles'), embeds: [], components: [] });
    return true;
  }
  if (id === 'lfg_wiz_edit_desc') {
    s.step = 'enter_description';
    await interaction.update({ content: t(s.lang, 'lfg.wiz.enterDesc'), embeds: [], components: [] });
    return true;
  }

  if (id === 'lfg_wiz_publish') {
    const guild = interaction.client.guilds.cache.get(s.guildId!);
    if (!guild) {
      await interaction.update({ content: t(s.lang, 'lfg.wiz.serverNotFound'), embeds: [], components: [] });
      sessions.delete(interaction.user.id);
      return true;
    }

    if (s.mode === 'edit' && s.editingEventId !== null) {
      const event = getLfgEventById(s.editingEventId);
      const member = await guild.members.fetch(interaction.user.id).catch(() => null);
      if (!event || !member || !canUserEditLfgEvent(guild, member, event)) {
        sessions.delete(interaction.user.id);
        await interaction.update({ content: t(s.lang, 'lfg.wiz.editClosedOrMissing'), embeds: [], components: [] });
        return true;
      }
      const updated = updateLfgEvent(event.id, {
        title: s.title,
        game: s.game,
        description: s.description,
        activityType: s.activityType,
        maxSlots: s.maxSlots,
        startsAt: s.startsAt,
        rolesConfig: s.rolesConfig,
        imageUrl: s.imageUrl,
      });
      sessions.delete(interaction.user.id);
      if (!updated) {
        await interaction.update({ content: t(s.lang, 'lfg.wiz.editClosedOrMissing'), embeds: [], components: [] });
        return true;
      }
      await refreshLfgMessage(guild, updated.id);
      await interaction.update({
        content: t(s.lang, 'lfg.wiz.updated', {
          id: String(updated.id),
          title: updated.title,
          channelId: updated.channelId,
        }),
        embeds: [],
        components: [],
      });
      return true;
    }

    const res = await publishLfgEvent(guild, {
      channelId: s.channelId,
      creatorId: interaction.user.id,
      title: s.title || 'Raid',
      game: s.game,
      description: s.description,
      activityType: s.activityType,
      maxSlots: s.maxSlots,
      startsAt: s.startsAt,
      rolesConfig: s.rolesConfig,
      imageUrl: s.imageUrl,
    });
    sessions.delete(interaction.user.id);
    await interaction.update({
      content: res.ok
        ? t(s.lang, 'lfg.wiz.published', { title: res.event.title, channelId: res.event.channelId })
        : `❌ ${res.error}`,
      embeds: [],
      components: [],
    });
    return true;
  }

  return false;
}
