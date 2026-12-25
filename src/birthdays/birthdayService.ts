// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Birthdays Service, Calendar & Scheduler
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
  clearBirthdayRoleExpiry,
  computeZodiacSign,
  getBirthdaysForDate,
  getBirthday,
  getExpiredBirthdayRoles,
  listGuildBirthdays,
  markBirthdayCelebrated,
  markBirthdayReminded,
  type GuildBirthdayRecord,
} from '../database/repositories/birthdaysRepo.js';
import { addBalance } from '../database/repositories/economyRepo.js';
import { getGuildSettings, updateGuildSettings, type GuildSettings } from '../database/repositories/settingsRepo.js';
import { isModuleAllowedForGuild } from '../database/repositories/moduleAccessRepo.js';
import { getDb } from '../database/db.js';
import { isSafeExternalHttpUrl } from '../api/utils/validators.js';
import { resolveModuleLocale } from '../utils/i18n.js';

export interface ZodiacDef {
  id: string;
  emoji: string;
  range: string;
  names: Record<'en' | 'ru' | 'de', string>;
}

export const ZODIAC_SIGNS: ZodiacDef[] = [
  { id: 'aries', emoji: '♈', range: '21.03–19.04', names: { en: 'Aries', ru: 'Овен', de: 'Widder' } },
  { id: 'taurus', emoji: '♉', range: '20.04–20.05', names: { en: 'Taurus', ru: 'Телец', de: 'Stier' } },
  { id: 'gemini', emoji: '♊', range: '21.05–20.06', names: { en: 'Gemini', ru: 'Близнецы', de: 'Zwillinge' } },
  { id: 'cancer', emoji: '♋', range: '21.06–22.07', names: { en: 'Cancer', ru: 'Рак', de: 'Krebs' } },
  { id: 'leo', emoji: '♌', range: '23.07–22.08', names: { en: 'Leo', ru: 'Лев', de: 'Löwe' } },
  { id: 'virgo', emoji: '♍', range: '23.08–22.09', names: { en: 'Virgo', ru: 'Дева', de: 'Jungfrau' } },
  { id: 'libra', emoji: '♎', range: '23.09–22.10', names: { en: 'Libra', ru: 'Весы', de: 'Waage' } },
  { id: 'scorpio', emoji: '♏', range: '23.10–21.11', names: { en: 'Scorpio', ru: 'Скорпион', de: 'Skorpion' } },
  { id: 'sagittarius', emoji: '♐', range: '22.11–21.12', names: { en: 'Sagittarius', ru: 'Стрелец', de: 'Schütze' } },
  { id: 'capricorn', emoji: '♑', range: '22.12–19.01', names: { en: 'Capricorn', ru: 'Козерог', de: 'Steinbock' } },
  { id: 'aquarius', emoji: '♒', range: '20.01–18.02', names: { en: 'Aquarius', ru: 'Водолей', de: 'Wassermann' } },
  { id: 'pisces', emoji: '♓', range: '19.02–20.03', names: { en: 'Pisces', ru: 'Рыбы', de: 'Fische' } },
];

const MONTH_NAMES: Record<'en' | 'ru' | 'de', string[]> = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  ru: ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'],
  de: ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'],
};

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function getLang(lang: string): 'en' | 'ru' | 'de' {
  return lang === 'ru' || lang === 'de' ? lang : 'en';
}

export function resolveBirthdaysLang(
  settings: GuildSettings,
  guildPreferredLocale?: string | null
): 'en' | 'ru' | 'de' {
  return resolveModuleLocale({
    moduleLocale: settings.birthdaysLanguage,
    serverLocale: settings.language,
    guildPreferredLocale,
    hintTexts: [
      settings.birthdaysPanelTitle,
      settings.birthdaysPanelDescription,
      settings.birthdaysCalendarTitle,
      settings.birthdaysGreetingTitle,
      settings.birthdaysGreetingMessage,
      settings.birthdaysReminderTitle,
      settings.birthdaysReminderMessage,
    ],
  });
}

export function getZodiacDef(id: string): ZodiacDef {
  return ZODIAC_SIGNS.find(z => z.id === id) ?? ZODIAC_SIGNS[0];
}

export function isValidCalendarDate(day: number, month: number, year: number | null): boolean {
  if (!Number.isInteger(month) || month < 1 || month > 12) return false;
  if (!Number.isInteger(day) || day < 1 || day > DAYS_IN_MONTH[month - 1]) return false;
  if (year !== null) {
    const currentYear = new Date().getUTCFullYear();
    if (!Number.isInteger(year) || year < 1920 || year > currentYear) return false;
    if (month === 2 && day === 29) {
      const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
      if (!isLeap) return false;
    }
  }
  return true;
}

export function parseBirthdayDateString(raw: string): { day: number; month: number; year: number | null } | null {
  const cleaned = raw.trim();
  // Match YYYY-MM-DD
  const isoMatch = cleaned.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoMatch) {
    const year = Number.parseInt(isoMatch[1], 10);
    const month = Number.parseInt(isoMatch[2], 10);
    const day = Number.parseInt(isoMatch[3], 10);
    return isValidCalendarDate(day, month, year) ? { day, month, year } : null;
  }

  // Match DD.MM or DD.MM.YYYY or DD/MM(/YYYY) or DD-MM(-YYYY)
  const dmMatch = cleaned.match(/^(\d{1,2})[./-](\d{1,2})(?:[./-](\d{4}))?$/);
  if (dmMatch) {
    const day = Number.parseInt(dmMatch[1], 10);
    const month = Number.parseInt(dmMatch[2], 10);
    const year = dmMatch[3] ? Number.parseInt(dmMatch[3], 10) : null;
    return isValidCalendarDate(day, month, year) ? { day, month, year } : null;
  }

  return null;
}

function parseHexColor(raw: string | null | undefined, fallback: number): number {
  if (!raw) return fallback;
  const cleaned = raw.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return fallback;
  return Number.parseInt(cleaned, 16);
}

export function formatPrivacyModeLabel(mode: 'visible' | 'anonymous' | 'user_choice', lang: 'en' | 'ru' | 'de'): string {
  const labels = {
    en: {
      visible: 'Visible (dates + names)',
      anonymous: 'Anonymous (dates + counts only)',
      user_choice: 'User choice',
    },
    ru: {
      visible: 'Открытый список (даты и имена)',
      anonymous: 'Анонимный (только даты и счётчик)',
      user_choice: 'На выбор участника',
    },
    de: {
      visible: 'Sichtbar (Datum + Namen)',
      anonymous: 'Anonym (nur Datum + Anzahl)',
      user_choice: 'Nutzerwahl',
    },
  };
  return labels[lang][mode] ?? labels[lang].user_choice;
}

export function buildBirthdayVisibilityButtons(
  lang: 'en' | 'ru' | 'de',
  activeIsPublic?: boolean
): ButtonBuilder[] {
  const labels = {
    en: { pub: 'Show My Name', priv: 'Hide Name (Count Only)' },
    ru: { pub: 'Показывать имя', priv: 'Скрыть имя (только число)' },
    de: { pub: 'Namen zeigen', priv: 'Namen verbergen' },
  }[lang];

  return [
    new ButtonBuilder()
      .setCustomId('bday_vis_public')
      .setEmoji('👁️')
      .setLabel(labels.pub)
      .setStyle(activeIsPublic === true ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('bday_vis_private')
      .setEmoji('🙈')
      .setLabel(labels.priv)
      .setStyle(activeIsPublic === false ? ButtonStyle.Primary : ButtonStyle.Secondary),
  ];
}

export function buildZodiacPanelPayload(guildId: string, guildPreferredLocale?: string | null) {
  const settings = getGuildSettings(guildId);
  const lang = resolveBirthdaysLang(settings, guildPreferredLocale);
  const privacyText = formatPrivacyModeLabel(settings.birthdaysPrivacyMode, lang);

  const copy = {
    en: {
      title: '🎂 Server Birthdays & Zodiac Portal',
      desc: 'Click your zodiac sign below to enter your exact birthday (`DD.MM` or `DD.MM.YYYY`). Use the buttons below to show or hide your name in the list.',
      privacy: `Calendar Privacy Mode: **${privacyText}**`,
      remove: 'Remove My Birthday',
    },
    ru: {
      title: '🎂 Дни рождения сервера и Знаки зодиака',
      desc: 'Нажмите на свой знак зодиака ниже, чтобы указать точную дату рождения (`ДД.ММ` или `ДД.ММ.ГГГГ`). Видимость имени переключается кнопками ниже.',
      privacy: `Режим списка: **${privacyText}**`,
      remove: 'Удалить мою дату',
    },
    de: {
      title: '🎂 Server-Geburtstage & Sternzeichen',
      desc: 'Klicke unten auf dein Sternzeichen, um dein genaues Geburtsdatum (`TT.MM` oder `TT.MM.JJJJ`) einzutragen.',
      privacy: `Kalender-Modus: **${privacyText}**`,
      remove: 'Geburtstag entfernen',
    },
  }[lang];

  const embed = new EmbedBuilder()
    .setColor(parseHexColor(settings.birthdaysColor, 0xf472b6))
    .setTitle(settings.birthdaysPanelTitle?.trim() || copy.title)
    .setDescription(`${settings.birthdaysPanelDescription?.trim() || copy.desc}\n\n${copy.privacy}`);

  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let i = 0; i < 3; i++) {
    const row = new ActionRowBuilder<ButtonBuilder>();
    for (const z of ZODIAC_SIGNS.slice(i * 4, i * 4 + 4)) {
      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`bday_zodiac_${z.id}`)
          .setEmoji(z.emoji)
          .setLabel(z.names[lang])
          .setStyle(ButtonStyle.Secondary)
      );
    }
    rows.push(row);
  }

  const controlsRow = new ActionRowBuilder<ButtonBuilder>();
  if (settings.birthdaysPrivacyMode === 'user_choice') {
    controlsRow.addComponents(...buildBirthdayVisibilityButtons(lang));
  }
  controlsRow.addComponents(
    new ButtonBuilder()
      .setCustomId('bday_remove')
      .setEmoji('🗑️')
      .setLabel(copy.remove)
      .setStyle(ButtonStyle.Danger)
  );
  rows.push(controlsRow);

  return { embeds: [embed], components: rows };
}

/**
 * Formats a birthday record identity for Discord calendar, lists, greetings, and reminders:
 * - Discord member with custom displayName -> "Name <@userId>"
 * - Discord member without custom displayName -> "<@userId>"
 * - Non-Discord member -> plain displayName
 */
export function formatBirthdaySubjectMention(rec: Pick<GuildBirthdayRecord, 'userId' | 'displayName' | 'isDiscordMember'>): string {
  const customName = rec.displayName?.trim();
  if (!rec.isDiscordMember) {
    return customName || rec.userId;
  }
  return customName ? `${customName} <@${rec.userId}>` : `<@${rec.userId}>`;
}

export function buildBirthdayCalendarEmbed(guild: Guild): EmbedBuilder {
  const settings = getGuildSettings(guild.id);
  const lang = resolveBirthdaysLang(settings, guild.preferredLocale);
  const entries = listGuildBirthdays(guild.id);
  const monthNames = MONTH_NAMES[lang];

  const defaultTitle = lang === 'ru'
    ? '📅 Календарь дней рождения'
    : lang === 'de'
      ? '📅 Geburtstagskalender'
      : '📅 Server Birthday Calendar';

  const emptyText = lang === 'ru'
    ? 'Пока никто не добавил дату рождения.'
    : lang === 'de'
      ? 'Noch keine Geburtstage eingetragen.'
      : 'No birthdays added yet.';

  const embed = new EmbedBuilder()
    .setColor(parseHexColor(settings.birthdaysColor, 0xa855f7))
    .setTitle(settings.birthdaysCalendarTitle?.trim() || defaultTitle)
    .setTimestamp();

  if (entries.length === 0) {
    embed.setDescription(emptyText);
    return embed;
  }

  const byMonth = new Map<number, GuildBirthdayRecord[]>();
  for (const entry of entries) {
    const list = byMonth.get(entry.month) ?? [];
    list.push(entry);
    byMonth.set(entry.month, list);
  }

  const modeLabel = formatPrivacyModeLabel(settings.birthdaysPrivacyMode, lang);
  const footerLabel = lang === 'ru'
    ? `Всего записей: ${entries.length} • ${modeLabel}`
    : lang === 'de'
      ? `Einträge: ${entries.length} • ${modeLabel}`
      : `Total entries: ${entries.length} • ${modeLabel}`;
  embed.setFooter({ text: footerLabel });

  for (let m = 1; m <= 12; m++) {
    const monthEntries = byMonth.get(m);
    if (!monthEntries || monthEntries.length === 0) continue;

    // Group within month by day
    const byDay = new Map<number, GuildBirthdayRecord[]>();
    for (const item of monthEntries) {
      const list = byDay.get(item.day) ?? [];
      list.push(item);
      byDay.set(item.day, list);
    }

    const lines: string[] = [];
    for (const [day, dayEntries] of Array.from(byDay.entries()).sort((a, b) => a[0] - b[0])) {
      const dd = String(day).padStart(2, '0');
      const mm = String(m).padStart(2, '0');
      const dateTag = `\`${dd}.${mm}\``;
      if (settings.birthdaysPrivacyMode === 'anonymous') {
        const label = lang === 'ru' ? 'чел.' : lang === 'de' ? 'Pers.' : '';
        lines.push(`${dateTag} — 🎂 **${dayEntries.length}** ${label}`.trim());
        continue;
      }

      const visibleMentions: string[] = [];
      let hiddenCount = 0;
      for (const item of dayEntries) {
        if (settings.birthdaysPrivacyMode === 'visible' || item.isPublic) {
          const zodiacEmoji = getZodiacDef(item.zodiac).emoji;
          visibleMentions.push(`${zodiacEmoji} ${formatBirthdaySubjectMention(item)}`);
        } else {
          hiddenCount++;
        }
      }

      const indent = '\u2003\u2003\u2003\u2003';
      visibleMentions.forEach((mention, idx) => {
        lines.push(idx === 0 ? `${dateTag} — ${mention}` : `${indent}${mention}`);
      });

      if (hiddenCount > 0) {
        const hiddenLabel = lang === 'ru'
          ? (visibleMentions.length > 0 ? `+ ещё ${hiddenCount} (скрыто)` : `🎂 **${hiddenCount}** (скрыто)`)
          : lang === 'de'
            ? (visibleMentions.length > 0 ? `+ ${hiddenCount} versteckt` : `🎂 **${hiddenCount}** (versteckt)`)
            : (visibleMentions.length > 0 ? `+ ${hiddenCount} hidden` : `🎂 **${hiddenCount}** (hidden)`);
        lines.push(visibleMentions.length > 0 ? `${indent}${hiddenLabel}` : `${dateTag} — ${hiddenLabel}`);
      }
    }

    // Split month lines across fields if > 1000 chars so mentions never break mid-tag
    const chunks: string[] = [];
    let current = '';
    for (const line of lines) {
      const candidate = current ? `${current}\n${line}` : line;
      if (candidate.length > 1000 && current) {
        chunks.push(current);
        current = line.slice(0, 1000);
      } else {
        current = candidate.slice(0, 1000);
      }
    }
    if (current) chunks.push(current);

    chunks.forEach((chunkVal, chunkIdx) => {
      embed.addFields({
        name: chunkIdx === 0 ? monthNames[m - 1] : `${monthNames[m - 1]} (${chunkIdx + 1})`,
        value: chunkVal,
        inline: false,
      });
    });
  }

  return embed;
}

export async function publishBirthdayPanelAndList(guild: Guild): Promise<{ ok: boolean; error?: string }> {
  const settings = getGuildSettings(guild.id);
  const channelId = settings.birthdaysPanelChannelId;
  if (!channelId) {
    return { ok: false, error: 'birthdaysPanelChannelId is not configured' };
  }

  const channel = guild.channels.cache.get(channelId) as TextChannel | undefined;
  if (!channel || !channel.isTextBased()) {
    return { ok: false, error: 'Configured birthdays panel channel not found' };
  }

  // 1. Panel message with Zodiac buttons
  const panelPayload = buildZodiacPanelPayload(guild.id, guild.preferredLocale);
  let panelMessageId = settings.birthdaysPanelMessageId;
  if (panelMessageId) {
    try {
      const msg = await channel.messages.fetch(panelMessageId);
      await msg.edit(panelPayload);
    } catch {
      panelMessageId = null;
    }
  }
  if (!panelMessageId) {
    const sent = await channel.send(panelPayload);
    panelMessageId = sent.id;
  }

  // 2. Calendar list message right below
  const listEmbed = buildBirthdayCalendarEmbed(guild);
  let listMessageId = settings.birthdaysListMessageId;
  if (listMessageId) {
    try {
      const msg = await channel.messages.fetch(listMessageId);
      await msg.edit({ embeds: [listEmbed] });
    } catch {
      listMessageId = null;
    }
  }
  if (!listMessageId) {
    const sentList = await channel.send({ embeds: [listEmbed] });
    listMessageId = sentList.id;
  }

  updateGuildSettings(guild.id, {
    birthdaysPanelMessageId: panelMessageId,
    birthdaysListMessageId: listMessageId,
  });

  return { ok: true };
}

export async function refreshBirthdayCalendarMessage(guild: Guild): Promise<void> {
  const settings = getGuildSettings(guild.id);
  if (!settings.enableBirthdays || !settings.birthdaysPanelChannelId) return;

  const channel = guild.channels.cache.get(settings.birthdaysPanelChannelId) as TextChannel | undefined;
  if (!channel || !channel.isTextBased()) return;

  const listEmbed = buildBirthdayCalendarEmbed(guild);
  if (settings.birthdaysListMessageId) {
    try {
      const msg = await channel.messages.fetch(settings.birthdaysListMessageId);
      await msg.edit({ embeds: [listEmbed] });
      return;
    } catch {
      // Recreate if missing
    }
  }

  try {
    const sent = await channel.send({ embeds: [listEmbed] });
    updateGuildSettings(guild.id, { birthdaysListMessageId: sent.id });
  } catch (err) {
    console.error(`[BIRTHDAYS] Failed to update calendar in guild ${guild.id}:`, err);
  }
}

function getDatePartsInTimezone(timeZone: string): { year: number; month: number; day: number } {
  const tryTz = (tz: string) => {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = fmt.formatToParts(new Date());
    const year = Number.parseInt(parts.find(p => p.type === 'year')?.value ?? '2026', 10);
    const month = Number.parseInt(parts.find(p => p.type === 'month')?.value ?? '1', 10);
    const day = Number.parseInt(parts.find(p => p.type === 'day')?.value ?? '1', 10);
    return { year, month, day };
  };
  try {
    return tryTz(timeZone || 'UTC');
  } catch {
    return tryTz('UTC');
  }
}

function formatGreeting(
  template: string | null,
  lang: 'en' | 'ru' | 'de',
  vars: { userMention: string; username: string; age: number | null; zodiac: string }
): string {
  const fallback = lang === 'ru'
    ? '🎉 С днём рождения, {user}! Желаем отличного лута, крепкой команды и ярких побед!'
    : lang === 'de'
      ? '🎉 Alles Gute zum Geburtstag, {user}! Viel Erfolg und Spaß heute!'
      : '🎉 Happy Birthday, {user}! Wishing you an amazing day filled with great loot and victories!';

  return (template?.trim() || fallback)
    .replace(/\{user\}/g, vars.userMention)
    .replace(/\{username\}/g, vars.username)
    .replace(/\{age\}/g, vars.age !== null ? String(vars.age) : '')
    .replace(/\{zodiac\}/g, vars.zodiac);
}

export interface BirthdayCelebrationResult {
  ok: boolean;
  error?: string;
  channelId?: string;
  channelName?: string;
  userId?: string;
  displayName?: string;
  coinsAwarded: number;
  roleAssigned: boolean;
  roleError?: string | null;
}

export async function executeBirthdayCelebration(
  guild: Guild,
  userId: string,
  options: {
    zodiac?: string;
    birthYear?: number | null;
    currentYear: number;
    markCelebrated: boolean;
    isSynthetic: boolean;
  }
): Promise<BirthdayCelebrationResult> {
  const settings = getGuildSettings(guild.id);
  const targetChannelId = settings.birthdaysAnnounceChannelId || settings.birthdaysPanelChannelId;
  if (!targetChannelId) {
    return {
      ok: false,
      error: 'No birthday greeting or panel channel configured',
      coinsAwarded: 0,
      roleAssigned: false,
    };
  }

  const channel = guild.channels.cache.get(targetChannelId) as TextChannel | undefined;
  if (!channel || !channel.isTextBased()) {
    return {
      ok: false,
      error: 'Configured birthday channel not found',
      coinsAwarded: 0,
      roleAssigned: false,
    };
  }

  const existingRecord = getBirthday(guild.id, userId);
  const isDiscordMember = existingRecord ? existingRecord.isDiscordMember : !userId.startsWith('manual_');
  const member = isDiscordMember ? await guild.members.fetch(userId).catch(() => null) : null;
  if (isDiscordMember && !member && !existingRecord) {
    return {
      ok: false,
      error: 'Selected Discord member not found in this server',
      coinsAwarded: 0,
      roleAssigned: false,
    };
  }

  const lang = resolveBirthdaysLang(settings, guild.preferredLocale);
  const zDef = getZodiacDef(options.zodiac ?? existingRecord?.zodiac ?? 'leo');
  const age = options.birthYear ? options.currentYear - options.birthYear : null;
  const plainName = existingRecord?.displayName?.trim() || member?.displayName || userId;
  const userMention = isDiscordMember
    ? (existingRecord?.displayName?.trim() ? `${existingRecord.displayName.trim()} <@${userId}>` : `<@${userId}>`)
    : plainName;

  const templateVars = {
    userMention,
    username: plainName,
    age,
    zodiac: `${zDef.emoji} ${zDef.names[lang]}`,
  };
  const greetingText = formatGreeting(settings.birthdaysGreetingMessage, lang, templateVars);

  const defaultGreetingTitle = lang === 'ru'
    ? '🎂 С днём рождения!'
    : lang === 'de'
      ? '🎂 Alles Gute zum Geburtstag!'
      : '🎂 Happy Birthday!';
  const customGreetingTitle = settings.birthdaysGreetingTitle?.trim();
  const greetingTitle = (customGreetingTitle
    ? customGreetingTitle
        .replace(/\{user\}/g, plainName)
        .replace(/\{username\}/g, plainName)
        .replace(/\{age\}/g, age !== null ? String(age) : '')
        .replace(/\{zodiac\}/g, templateVars.zodiac)
    : defaultGreetingTitle
  ).slice(0, 256);

  const embed = new EmbedBuilder()
    .setColor(parseHexColor(settings.birthdaysColor, 0xfbbf24))
    .setTitle(greetingTitle)
    .setDescription(greetingText)
    .setTimestamp();

  if (member) {
    embed.setThumbnail(member.displayAvatarURL({ size: 256 }));
  }

  if (options.isSynthetic) {
    embed.setFooter({
      text: lang === 'ru' ? '🧪 Синтетический тест дня рождения' : lang === 'de' ? '🧪 Synthetischer Geburtstagstest' : '🧪 Synthetic Birthday Test',
    });
  }

  if (settings.birthdaysGreetingImageUrl && isSafeExternalHttpUrl(settings.birthdaysGreetingImageUrl)) {
    embed.setImage(settings.birthdaysGreetingImageUrl);
  }

  let coinsAwarded = 0;
  if (isDiscordMember && member && settings.enableEconomy && settings.birthdaysRewardCoins > 0) {
    addBalance(guild.id, userId, settings.birthdaysRewardCoins);
    coinsAwarded = settings.birthdaysRewardCoins;
    const giftLabel = lang === 'ru' ? '🎁 Подарок от сервера' : lang === 'de' ? '🎁 Server-Geschenk' : '🎁 Server Gift';
    embed.addFields({
      name: giftLabel,
      value: `+${settings.birthdaysRewardCoins} ${settings.economyCurrencyEmoji} ${settings.economyCurrencyName}`,
      inline: true,
    });
  }

  let roleUntil: number | null = null;
  let roleAssigned = false;
  let roleError: string | null = null;
  if (isDiscordMember && member && settings.birthdaysRoleId) {
    try {
      await member.roles.add(
        settings.birthdaysRoleId,
        options.isSynthetic ? 'Birthday synthetic test trigger' : 'Birthday celebration'
      );
      roleUntil = Date.now() + 24 * 60 * 60 * 1000;
      roleAssigned = true;
    } catch (err) {
      roleError = err instanceof Error ? err.message : 'Failed to assign birthday role';
      console.error(`[BIRTHDAYS] Failed to assign birthday role in ${guild.id}:`, err);
    }
  }

  try {
    await channel.send(isDiscordMember ? { content: `<@${userId}>`, embeds: [embed] } : { embeds: [embed] });
    if (options.markCelebrated) {
      markBirthdayCelebrated(guild.id, userId, options.currentYear, roleUntil);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to send birthday message';
    console.error(`[BIRTHDAYS] Failed to send birthday message in ${guild.id}:`, err);
    return {
      ok: false,
      error: msg,
      channelId: channel.id,
      channelName: channel.name,
      userId,
      displayName: plainName,
      coinsAwarded,
      roleAssigned,
      roleError,
    };
  }

  return {
    ok: true,
    channelId: channel.id,
    channelName: channel.name,
    userId,
    displayName: plainName,
    coinsAwarded,
    roleAssigned,
    roleError,
  };
}

export async function triggerSyntheticBirthdayTest(
  guild: Guild,
  targetUserId: string
): Promise<BirthdayCelebrationResult> {
  const settings = getGuildSettings(guild.id);
  const { year, month, day } = getDatePartsInTimezone(settings.timezone);
  const existing = getBirthday(guild.id, targetUserId);
  const zodiac = existing?.zodiac ?? computeZodiacSign(month, day);

  return executeBirthdayCelebration(guild, targetUserId, {
    zodiac,
    birthYear: existing?.year ?? year - 25,
    currentYear: year,
    markCelebrated: false,
    isSynthetic: true,
  });
}

function addCalendarDays(year: number, month: number, day: number, daysAhead: number): { year: number; month: number; day: number } {
  const dt = new Date(Date.UTC(year, month - 1, day + daysAhead));
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
  };
}

function getDueBirthdayRecordsForCalendarDay(
  guildId: string,
  year: number,
  month: number,
  day: number
): GuildBirthdayRecord[] {
  const due = [...getBirthdaysForDate(guildId, month, day)];
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  if (!isLeap && month === 3 && day === 1) {
    due.push(...getBirthdaysForDate(guildId, 2, 29));
  }
  return due;
}

async function sendAdvanceBirthdayReminder(
  guild: Guild,
  rec: GuildBirthdayRecord,
  targetDate: { year: number; month: number; day: number },
  daysBefore: number
): Promise<boolean> {
  const settings = getGuildSettings(guild.id);
  const targetChannelId = settings.birthdaysAnnounceChannelId || settings.birthdaysPanelChannelId;
  if (!targetChannelId) return false;

  const channel = guild.channels.cache.get(targetChannelId) as TextChannel | undefined;
  if (!channel || !channel.isTextBased()) return false;

  const lang = resolveBirthdaysLang(settings, guild.preferredLocale);
  const zDef = getZodiacDef(rec.zodiac);
  const dd = String(rec.day).padStart(2, '0');
  const mm = String(rec.month).padStart(2, '0');
  const dateStr = `${dd}.${mm}`;
  const canShowIdentity = settings.birthdaysPrivacyMode === 'visible'
    || (settings.birthdaysPrivacyMode === 'user_choice' && rec.isPublic);

  const member = (canShowIdentity && rec.isDiscordMember)
    ? await guild.members.fetch(rec.userId).catch(() => null)
    : null;
  const anonLabel = lang === 'ru' ? 'один из участников сервера' : lang === 'de' ? 'ein Servermitglied' : 'a server member';
  const resolvedName = rec.displayName?.trim() || member?.displayName || (rec.isDiscordMember ? anonLabel : rec.userId);
  const userMention = canShowIdentity ? formatBirthdaySubjectMention(rec) : anonLabel;
  const userNameText = canShowIdentity ? resolvedName : anonLabel;
  const zodiacText = canShowIdentity ? `${zDef.emoji} ${zDef.names[lang]}` : '🎂';

  const copy = {
    en: {
      title: `⏰ Upcoming Birthday in ${daysBefore} day(s)!`,
      desc: canShowIdentity
        ? `Heads up! ${userMention} celebrates their birthday on **${dateStr}** (${zodiacText})!`
        : `Heads up! **${anonLabel}** has an upcoming birthday on **${dateStr}**!`,
      footer: 'Birthday Reminder',
    },
    ru: {
      title: `⏰ Скоро день рождения — через ${daysBefore} дн.!`,
      desc: canShowIdentity
        ? `Напоминаем: **${dateStr}** день рождения отмечает ${userMention} (${zodiacText})!`
        : `Напоминаем: **${dateStr}** день рождения отмечает ${anonLabel}!`,
      footer: 'Предварительное напоминание о дне рождения',
    },
    de: {
      title: `⏰ Bald Geburtstag — in ${daysBefore} Tag(en)!`,
      desc: canShowIdentity
        ? `Zur Erinnerung: Am **${dateStr}** hat ${userMention} Geburtstag (${zodiacText})!`
        : `Zur Erinnerung: Am **${dateStr}** feiert ${anonLabel} Geburtstag!`,
      footer: 'Geburtstags-Erinnerung',
    },
  }[lang];

  const applyVars = (tpl: string, useMention: boolean) => tpl
    .replace(/\{user\}/g, useMention ? userMention : userNameText)
    .replace(/\{username\}/g, userNameText)
    .replace(/\{days\}/g, String(daysBefore))
    .replace(/\{date\}/g, dateStr)
    .replace(/\{zodiac\}/g, zodiacText);

  const finalTitle = applyVars(settings.birthdaysReminderTitle?.trim() || copy.title, false).slice(0, 256);
  const finalDesc = canShowIdentity
    ? applyVars(settings.birthdaysReminderMessage?.trim() || copy.desc, true).slice(0, 4000)
    : (settings.birthdaysReminderMessage?.trim()
        ? applyVars(settings.birthdaysReminderMessage.trim(), false).slice(0, 4000)
        : copy.desc);

  const embed = new EmbedBuilder()
    .setColor(parseHexColor(settings.birthdaysColor, 0x38bdf8))
    .setTitle(finalTitle)
    .setDescription(finalDesc)
    .setFooter({ text: copy.footer })
    .setTimestamp();

  if (member) {
    embed.setThumbnail(member.displayAvatarURL({ size: 128 }));
  }

  try {
    await channel.send({ embeds: [embed] });
    markBirthdayReminded(guild.id, rec.userId, targetDate.year);
    return true;
  } catch (err) {
    console.error(`[BIRTHDAYS] Failed to send advance reminder in ${guild.id}:`, err);
    return false;
  }
}

export async function processGuildBirthdaysForDate(
  guild: Guild,
  overrideNowParts?: { year: number; month: number; day: number }
): Promise<void> {
  const settings = getGuildSettings(guild.id);
  const { year, month, day } = overrideNowParts ?? getDatePartsInTimezone(settings.timezone);

  const dueRecords = getDueBirthdayRecordsForCalendarDay(guild.id, year, month, day);
  for (const rec of dueRecords) {
    if (rec.lastCelebratedYear === year) continue;
    await executeBirthdayCelebration(guild, rec.userId, {
      zodiac: rec.zodiac,
      birthYear: rec.year,
      currentYear: year,
      markCelebrated: true,
      isSynthetic: false,
    });
  }

  const daysBefore = Math.max(0, Math.min(30, settings.birthdaysReminderDaysBefore || 0));
  if (daysBefore > 0) {
    const targetDate = addCalendarDays(year, month, day, daysBefore);
    const upcomingRecords = getDueBirthdayRecordsForCalendarDay(
      guild.id,
      targetDate.year,
      targetDate.month,
      targetDate.day
    );
    for (const rec of upcomingRecords) {
      if (rec.lastRemindedYear === targetDate.year || rec.lastCelebratedYear === targetDate.year) {
        continue;
      }
      await sendAdvanceBirthdayReminder(guild, rec, targetDate, daysBefore);
    }
  }
}

export async function processBirthdaysTick(client: Client): Promise<void> {
  const now = Date.now();

  // 1. Revoke expired 24h birthday roles
  const expired = getExpiredBirthdayRoles(now);
  for (const rec of expired) {
    const guild = client.guilds.cache.get(rec.guildId);
    const settings = getGuildSettings(rec.guildId);
    if (guild && settings.birthdaysRoleId) {
      try {
        const member = await guild.members.fetch(rec.userId).catch(() => null);
        if (member && member.roles.cache.has(settings.birthdaysRoleId)) {
          await member.roles.remove(settings.birthdaysRoleId, 'Birthday 24h role expired');
        }
      } catch (err) {
        console.error(`[BIRTHDAYS] Failed to remove expired birthday role in ${rec.guildId}:`, err);
      }
    }
    clearBirthdayRoleExpiry(rec.guildId, rec.userId);
  }

  // 2. Check enabled guilds for today's birthdays and advance reminders
  const enabledRows = getDb().prepare(`SELECT guildId FROM guild_settings WHERE enableBirthdays = 1`).all() as Array<{ guildId: string }>;
  for (const { guildId } of enabledRows) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) continue;
    if (!isModuleAllowedForGuild(guildId, 'birthdays')) continue;
    await processGuildBirthdaysForDate(guild);
  }
}
