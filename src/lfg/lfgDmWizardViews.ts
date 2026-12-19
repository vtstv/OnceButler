// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - LFG DM Wizard Views & Helpers
// Licensed under MIT License

import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  type Guild,
  type GuildMember,
} from 'discord.js';
import {
  listGuildLfgEvents,
  listGuildLfgTemplates,
  type LfgEventRecord,
  type LfgRolesConfig,
} from '../database/repositories/lfgRepo.js';
import { getGuildSettings } from '../database/repositories/settingsRepo.js';
import { hasAdminPermission } from '../bot/commands/utils.js';
import { isSafeExternalHttpUrl } from '../api/utils/validators.js';
import { t, type Locale } from '../utils/i18n.js';
import { normalizeLfgTimezone } from './lfgDateParser.js';

export type WizardMode = 'create' | 'edit';

export type WizardStep =
  | 'select_guild'
  | 'select_template'
  | 'select_event'
  | 'enter_date'
  | 'enter_title'
  | 'enter_game'
  | 'enter_image'
  | 'enter_description'
  | 'enter_slots'
  | 'confirm';

export interface WizardSession {
  userId: string;
  guildId: string | null;
  lang: Locale;
  mode: WizardMode;
  editingEventId: number | null;
  step: WizardStep;
  templateId: number | null;
  channelId: string | null;
  title: string;
  game: string | null;
  description: string | null;
  activityType: string;
  maxSlots: number;
  rolesConfig: LfgRolesConfig | null;
  imageUrl: string | null;
  defaultTime: string | null;
  startsAt: number | null;
  updatedAt: number;
}

export function canUserCreateLfg(guild: Guild, member: GuildMember): boolean {
  const settings = getGuildSettings(guild.id);
  if (!settings.enableLfg) return false;
  if (settings.lfgAllowMemberCreate) return true;
  return hasAdminPermission({ guild, member, user: { id: member.id } });
}

export function canUserEditLfgEvent(guild: Guild, member: GuildMember, event: LfgEventRecord): boolean {
  const settings = getGuildSettings(guild.id);
  if (!settings.enableLfg) return false;
  if (event.guildId !== guild.id) return false;
  if (event.status === 'closed' || event.status === 'cancelled') return false;
  if (event.creatorId === member.id) return true;
  return hasAdminPermission({ guild, member, user: { id: member.id } });
}

export function listEditableGuildLfgEvents(guild: Guild, member: GuildMember): LfgEventRecord[] {
  const settings = getGuildSettings(guild.id);
  if (!settings.enableLfg) return [];
  return listGuildLfgEvents(guild.id, false, 25).filter((ev) => canUserEditLfgEvent(guild, member, ev));
}

export function parseSlotsOrRolesInput(
  raw: string
): { maxSlots: number; rolesConfig: LfgRolesConfig | null } | null {
  const parts = raw.trim().split(/[\s,/]+/).filter(Boolean);
  if (parts.length === 1) {
    if (!/^\d+$/.test(parts[0])) return null;
    const n = Number.parseInt(parts[0], 10);
    if (!Number.isFinite(n) || n < 2 || n > 50) return null;
    return { maxSlots: n, rolesConfig: null };
  }
  if (parts.length === 3 || parts.length === 4) {
    if (!parts.every((p) => /^\d+$/.test(p))) return null;
    const [tank, healer, dps, flex = 0] = parts.map((p) => Number.parseInt(p, 10));
    const total = tank + healer + dps + flex;
    if (total < 2 || total > 50) return null;
    const rolesConfig: LfgRolesConfig = { tank, healer, dps };
    if (flex > 0) rolesConfig.flex = flex;
    return { maxSlots: total, rolesConfig };
  }
  return null;
}

export function resolveFallbackLocale(rawLocale?: string | null): Locale {
  if (rawLocale?.startsWith('ru')) return 'ru';
  if (rawLocale?.startsWith('de')) return 'de';
  return 'en';
}

export function cancelBtn(lang: Locale): ButtonBuilder {
  return new ButtonBuilder()
    .setCustomId('lfg_wiz_cancel')
    .setLabel(t(lang, 'lfg.wiz.cancel'))
    .setStyle(ButtonStyle.Secondary);
}

export function buildTemplateStepPayload(s: WizardSession, editableCount = 0) {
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

  const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('lfg_wiz_scratch')
      .setEmoji('✨')
      .setLabel(t(lang, 'lfg.wiz.btnScratch'))
      .setStyle(ButtonStyle.Primary)
  );
  if (editableCount > 0) {
    buttons.addComponents(
      new ButtonBuilder()
        .setCustomId('lfg_wiz_edit_existing')
        .setEmoji('✏️')
        .setLabel(t(lang, 'lfg.wiz.btnEditExisting'))
        .setStyle(ButtonStyle.Secondary)
    );
  }
  buttons.addComponents(cancelBtn(lang));
  rows.push(buttons);
  return { embeds: [embed], components: rows };
}

export function buildEditPickPayload(s: WizardSession, events: LfgEventRecord[], canCreate = true) {
  const lang = s.lang;
  const embed = new EmbedBuilder()
    .setColor(0xf59e0b)
    .setTitle(t(lang, 'lfg.wiz.editPickTitle'))
    .setDescription(t(lang, events.length > 0 ? 'lfg.wiz.editPickDesc' : 'lfg.wiz.editPickEmpty'));

  const rows: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[] = [];
  if (events.length > 0) {
    const tz = normalizeLfgTimezone(getGuildSettings(s.guildId!).lfgTimezone);
    const fmt = new Intl.DateTimeFormat(lang, {
      timeZone: tz,
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    const select = new StringSelectMenuBuilder()
      .setCustomId('lfg_wiz_pick_event')
      .setPlaceholder(t(lang, 'lfg.wiz.editPickPlaceholder'))
      .addOptions(
        events.slice(0, 25).map((ev) => {
          const slotsMeta = t(lang, 'lfg.wiz.tplSlotsMeta', { slots: String(ev.maxSlots) });
          const dateMeta = ev.startsAt ? fmt.format(new Date(ev.startsAt)) : null;
          const desc = [ev.game, dateMeta, slotsMeta].filter(Boolean).join(' • ');
          return new StringSelectMenuOptionBuilder()
            .setLabel(`#${ev.id} ${ev.title}`.slice(0, 80))
            .setValue(String(ev.id))
            .setDescription((desc || ev.activityType).slice(0, 90));
        })
      );
    rows.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select));
  }

  const navRow = new ActionRowBuilder<ButtonBuilder>();
  if (canCreate) {
    navRow.addComponents(
      new ButtonBuilder()
        .setCustomId('lfg_wiz_back_start')
        .setLabel(t(lang, 'lfg.wiz.btnBack'))
        .setStyle(ButtonStyle.Secondary)
    );
  }
  navRow.addComponents(cancelBtn(lang));
  rows.push(navRow);
  return { embeds: [embed], components: rows };
}

export function buildDateStepPayload(s: WizardSession) {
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

export function buildConfirmPayload(s: WizardSession) {
  const settings = getGuildSettings(s.guildId!);
  const lang = s.lang;
  const isEdit = s.mode === 'edit' && s.editingEventId !== null;
  const targetCh = s.channelId || settings.lfgChannelId;
  const whenLine = s.startsAt
    ? `<t:${Math.floor(s.startsAt / 1000)}:F> (<t:${Math.floor(s.startsAt / 1000)}:R>)`
    : t(lang, 'lfg.wiz.noDate');
  const slotsLine = s.rolesConfig
    ? `🛡️ ${s.rolesConfig.tank ?? 0} / 💚 ${s.rolesConfig.healer ?? 0} / ⚔️ ${s.rolesConfig.dps ?? 0}${s.rolesConfig.flex ? ` / 🔄 ${s.rolesConfig.flex}` : ''} (${s.maxSlots})`
    : `${s.maxSlots}`;

  const embed = new EmbedBuilder()
    .setColor(isEdit ? 0xf59e0b : 0x10b981)
    .setTitle(
      isEdit
        ? t(lang, 'lfg.wiz.editConfirmTitle', { id: String(s.editingEventId) })
        : t(lang, 'lfg.wiz.confirmTitle')
    )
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
  if (s.imageUrl && isSafeExternalHttpUrl(s.imageUrl)) {
    embed.setImage(s.imageUrl);
  }

  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('lfg_wiz_publish')
      .setEmoji(isEdit ? '💾' : '🚀')
      .setLabel(t(lang, isEdit ? 'lfg.wiz.btnSaveChanges' : 'lfg.wiz.btnPublish'))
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

  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('lfg_wiz_edit_game')
      .setEmoji('🎮')
      .setLabel(t(lang, 'lfg.wiz.btnEditGame'))
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('lfg_wiz_edit_slots')
      .setEmoji('👥')
      .setLabel(t(lang, 'lfg.wiz.btnEditSlots'))
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('lfg_wiz_edit_image')
      .setEmoji('🖼️')
      .setLabel(t(lang, 'lfg.wiz.btnEditImage'))
      .setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [row1, row2] };
}
