// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Simplified Raid Creation Wizard via DM
// Licensed under MIT License

import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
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
  getLfgTemplateById,
  listGuildLfgTemplates,
  type LfgRolesConfig,
} from '../database/repositories/lfgRepo.js';
import { getGuildSettings } from '../database/repositories/settingsRepo.js';
import { t, type Locale } from '../utils/i18n.js';
import { normalizeLfgTimezone, parseLfgDateTime, resolveQuickDayTimestamp } from './lfgDateParser.js';
import { publishLfgEvent, resolveLfgLang } from './lfgService.js';

type WizardStep =
  | 'select_guild'
  | 'select_template'
  | 'enter_date'
  | 'enter_title'
  | 'enter_description'
  | 'enter_slots'
  | 'confirm';

interface WizardSession {
  userId: string;
  guildId: string | null;
  lang: Locale;
  step: WizardStep;
  templateId: number | null;
  channelId: string | null;
  title: string;
  game: string | null;
  description: string | null;
  activityType: string;
  maxSlots: number;
  rolesConfig: LfgRolesConfig | null;
  defaultTime: string | null;
  startsAt: number | null;
  updatedAt: number;
}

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

export function canUserCreateLfg(guild: Guild, member: GuildMember): boolean {
  const settings = getGuildSettings(guild.id);
  if (!settings.enableLfg) return false;
  if (settings.lfgAllowMemberCreate) return true;
  if (member.id === env.adminId || env.botAdminIds.includes(member.id)) return true;
  if (member.id === guild.ownerId) return true;
  if (member.permissions.has(PermissionFlagsBits.Administrator)) return true;
  const managerRoles = settings.managerRoles ?? [];
  return managerRoles.some((rid) => member.roles.cache.has(rid));
}

function resolveFallbackLocale(rawLocale?: string | null): Locale {
  if (rawLocale?.startsWith('ru')) return 'ru';
  if (rawLocale?.startsWith('de')) return 'de';
  return 'en';
}

function cancelBtn(lang: Locale) {
  return new ButtonBuilder()
    .setCustomId('lfg_wiz_cancel')
    .setLabel(t(lang, 'lfg.wiz.cancel'))
    .setStyle(ButtonStyle.Secondary);
}

function buildTemplateStepPayload(s: WizardSession) {
  const templates = listGuildLfgTemplates(s.guildId!);
  const lang = s.lang;

  const embed = new EmbedBuilder()
    .setColor(0x6366f1)
    .setTitle(t(lang, 'lfg.wiz.step1Title'))
    .setDescription(t(lang, templates.length > 0 ? 'lfg.wiz.step1Desc' : 'lfg.wiz.step1Empty'));

  const rows: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[] = [];
  if (templates.length > 0) {
    const select = new StringSelectMenuBuilder()
      .setCustomId('lfg_wiz_tpl')
      .setPlaceholder(t(lang, 'lfg.wiz.tplPlaceholder'))
      .addOptions(
        templates.slice(0, 25).map((tpl) => {
          const slotsMeta = t(lang, 'lfg.wiz.tplSlotsMeta', { slots: String(tpl.maxSlots) });
          const desc = [tpl.game, slotsMeta, tpl.defaultTime].filter(Boolean).join(' • ');
          return new StringSelectMenuOptionBuilder()
            .setLabel(tpl.name.slice(0, 80))
            .setValue(String(tpl.id))
            .setDescription((desc || tpl.title).slice(0, 90));
        })
      );
    rows.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select));
  }

  rows.push(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId('lfg_wiz_scratch')
        .setEmoji('✨')
        .setLabel(t(lang, 'lfg.wiz.btnScratch'))
        .setStyle(ButtonStyle.Primary),
      cancelBtn(lang)
    )
  );
  return { embeds: [embed], components: rows };
}

function buildDateStepPayload(s: WizardSession) {
  const tz = normalizeLfgTimezone(getGuildSettings(s.guildId!).lfgTimezone);
  const lang = s.lang;

  const embed = new EmbedBuilder()
    .setColor(0xf59e0b)
    .setTitle(t(lang, 'lfg.wiz.dateTitle'))
    .setDescription(t(lang, 'lfg.wiz.dateDesc', { tz }));

  const row = new ActionRowBuilder<ButtonBuilder>();
  if (s.defaultTime) {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId('lfg_wiz_quick_0')
        .setLabel(t(lang, 'lfg.wiz.quickToday', { time: s.defaultTime }))
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId('lfg_wiz_quick_1')
        .setLabel(t(lang, 'lfg.wiz.quickTomorrow', { time: s.defaultTime }))
        .setStyle(ButtonStyle.Primary)
    );
  }
  row.addComponents(
    new ButtonBuilder()
      .setCustomId('lfg_wiz_skip_date')
      .setLabel(t(lang, 'lfg.wiz.btnSkipDate'))
      .setStyle(ButtonStyle.Secondary),
    cancelBtn(lang)
  );
  return { embeds: [embed], components: [row] };
}

function buildConfirmPayload(s: WizardSession) {
  const settings = getGuildSettings(s.guildId!);
  const lang = s.lang;
  const targetCh = s.channelId || settings.lfgChannelId;
  const whenLine = s.startsAt
    ? `<t:${Math.floor(s.startsAt / 1000)}:F> (<t:${Math.floor(s.startsAt / 1000)}:R>)`
    : t(lang, 'lfg.wiz.noDate');
  const slotsLine = s.rolesConfig
    ? `🛡️ ${s.rolesConfig.tank ?? 0} / 💚 ${s.rolesConfig.healer ?? 0} / ⚔️ ${s.rolesConfig.dps ?? 0}${s.rolesConfig.flex ? ` / 🔄 ${s.rolesConfig.flex}` : ''} (${s.maxSlots})`
    : `${s.maxSlots}`;

  const embed = new EmbedBuilder()
    .setColor(0x10b981)
    .setTitle(t(lang, 'lfg.wiz.confirmTitle'))
    .addFields(
      { name: t(lang, 'lfg.wiz.fieldTitle'), value: s.title || '—', inline: true },
      { name: t(lang, 'lfg.wiz.fieldGame'), value: s.game || '—', inline: true },
      { name: t(lang, 'lfg.wiz.fieldChannel'), value: targetCh ? `<#${targetCh}>` : '—', inline: true },
      { name: t(lang, 'lfg.wiz.fieldStart'), value: whenLine, inline: false },
      { name: t(lang, 'lfg.wiz.fieldSlots'), value: slotsLine, inline: true }
    );
  if (s.description) {
    embed.addFields({ name: t(lang, 'lfg.wiz.fieldDesc'), value: s.description.slice(0, 500) });
  }

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('lfg_wiz_publish')
      .setEmoji('🚀')
      .setLabel(t(lang, 'lfg.wiz.btnPublish'))
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('lfg_wiz_edit_date')
      .setEmoji('🕒')
      .setLabel(t(lang, 'lfg.wiz.btnEditDate'))
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('lfg_wiz_edit_title')
      .setEmoji('✏️')
      .setLabel(t(lang, 'lfg.wiz.btnEditTitle'))
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('lfg_wiz_edit_desc')
      .setEmoji('📄')
      .setLabel(t(lang, 'lfg.wiz.btnEditDesc'))
      .setStyle(ButtonStyle.Secondary),
    cancelBtn(lang)
  );
  return { embeds: [embed], components: [row] };
}

function createBaseSession(userId: string, guild: Guild): WizardSession {
  const settings = getGuildSettings(guild.id);
  const lang = resolveLfgLang(settings, guild.preferredLocale);
  return {
    userId,
    guildId: guild.id,
    lang,
    step: 'select_template',
    templateId: null,
    channelId: settings.lfgChannelId,
    title: '',
    game: null,
    description: null,
    activityType: 'raid',
    maxSlots: settings.lfgDefaultMaxSlots ?? 4,
    rolesConfig: null,
    defaultTime: null,
    startsAt: null,
    updatedAt: Date.now(),
  };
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
  if (!member || !canUserCreateLfg(guild, member)) {
    await interaction.reply({ content: t(lang, 'lfg.cmd.noPermission'), flags: MessageFlags.Ephemeral });
    return;
  }

  pruneSessions();
  const session = createBaseSession(interaction.user.id, guild);
  sessions.set(interaction.user.id, session);

  try {
    await interaction.user.send(buildTemplateStepPayload(session));
    await interaction.reply({ content: t(lang, 'lfg.wiz.dmSent'), flags: MessageFlags.Ephemeral });
  } catch {
    sessions.delete(interaction.user.id);
    await interaction.reply({ content: t(lang, 'lfg.wiz.dmBlocked'), flags: MessageFlags.Ephemeral });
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
    const eligible: Guild[] = [];
    for (const guild of client.guilds.cache.values()) {
      const m = await guild.members.fetch(message.author.id).catch(() => null);
      if (m && canUserCreateLfg(guild, m)) eligible.push(guild);
    }
    if (eligible.length === 0) {
      const fallbackLang = /[а-яё]/i.test(text) ? 'ru' : 'en';
      await message.reply(t(fallbackLang, 'lfg.wiz.noEligibleServers'));
      return true;
    }
    if (eligible.length === 1) {
      const session = createBaseSession(message.author.id, eligible[0]);
      sessions.set(message.author.id, session);
      await message.reply(buildTemplateStepPayload(session));
      return true;
    }

    const firstLang = resolveLfgLang(getGuildSettings(eligible[0].id), eligible[0].preferredLocale);
    const session: WizardSession = {
      userId: message.author.id,
      guildId: null,
      lang: firstLang,
      step: 'select_guild',
      templateId: null,
      channelId: null,
      title: '',
      game: null,
      description: null,
      activityType: 'raid',
      maxSlots: 4,
      rolesConfig: null,
      defaultTime: null,
      startsAt: null,
      updatedAt: Date.now(),
    };
    sessions.set(message.author.id, session);

    const select = new StringSelectMenuBuilder()
      .setCustomId('lfg_wiz_guild')
      .setPlaceholder(t(firstLang, 'lfg.wiz.guildPlaceholder'))
      .addOptions(eligible.slice(0, 25).map((g) => new StringSelectMenuOptionBuilder().setLabel(g.name.slice(0, 80)).setValue(g.id)));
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
    if (existing.templateId) {
      existing.step = 'confirm';
      await message.reply(buildConfirmPayload(existing));
    } else {
      existing.step = 'enter_slots';
      await message.reply(t(lang, 'lfg.wiz.enterSlots'));
    }
    return true;
  }

  if (existing.step === 'enter_slots') {
    const n = Number.parseInt(text, 10);
    if (!Number.isFinite(n) || n < 2 || n > 50) {
      await message.reply(t(lang, 'lfg.wiz.invalidSlots'));
      return true;
    }
    existing.maxSlots = n;
    existing.rolesConfig = null;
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
    sessions.delete(interaction.user.id);
    await interaction.update({
      content: t(lang, 'lfg.wiz.cancelled'),
      embeds: [],
      components: [],
    }).catch(() => {});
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
    const next = createBaseSession(interaction.user.id, guild);
    sessions.set(interaction.user.id, next);
    await interaction.update(buildTemplateStepPayload(next));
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
    s.defaultTime = tpl.defaultTime;
    s.step = 'enter_date';
    await interaction.update(buildDateStepPayload(s));
    return true;
  }

  if (id === 'lfg_wiz_scratch') {
    s.templateId = null;
    s.title = '';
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
