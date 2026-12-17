// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Birthdays Command & Zodiac Interaction Handlers
// Licensed under MIT License

import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ChatInputCommandInteraction,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  ModalSubmitInteraction,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import {
  deleteBirthday,
  findManualBirthdayByName,
  getBirthday,
  listGuildBirthdays,
  setBirthdayVisibility,
  upsertBirthday,
  upsertManualBirthdayEntry,
} from '../../database/repositories/birthdaysRepo.js';
import { getGuildSettings } from '../../database/repositories/settingsRepo.js';
import {
  buildBirthdayVisibilityButtons,
  formatBirthdaySubjectMention,
  getZodiacDef,
  isValidCalendarDate,
  parseBirthdayDateString,
  publishBirthdayPanelAndList,
  refreshBirthdayCalendarMessage,
  resolveBirthdaysLang,
} from '../../birthdays/birthdayService.js';
import { hasAdminPermission } from './utils.js';

export async function handleBirthdayCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: 'Server only.', flags: MessageFlags.Ephemeral });
    return;
  }

  const guildId = interaction.guild.id;
  const settings = getGuildSettings(guildId);
  const lang = resolveBirthdaysLang(settings, interaction.guild.preferredLocale);
  const sub = interaction.options.getSubcommand();

  if (!settings.enableBirthdays && sub !== 'panel') {
    await interaction.reply({
      content: lang === 'ru'
        ? 'Модуль дней рождения отключён на этом сервере.'
        : lang === 'de'
          ? 'Das Geburtstagsmodul ist auf diesem Server deaktiviert.'
          : 'Birthdays module is disabled on this server.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'set') {
    const day = interaction.options.getInteger('day', true);
    const month = interaction.options.getInteger('month', true);
    const year = interaction.options.getInteger('year');
    const name = interaction.options.getString('name')?.trim() || undefined;
    const isPrivate = interaction.options.getBoolean('private') ?? false;

    if (!isValidCalendarDate(day, month, year)) {
      await interaction.reply({
        content: lang === 'ru'
          ? '❌ Некорректная дата (проверьте день, месяц или год).'
          : lang === 'de'
            ? '❌ Ungültiges Datum (Tag, Monat oder Jahr prüfen).'
            : '❌ Invalid calendar date.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const record = upsertBirthday({
      guildId,
      userId: interaction.user.id,
      displayName: name,
      isDiscordMember: true,
      day,
      month,
      year,
      isPublic: !isPrivate,
    });
    await refreshBirthdayCalendarMessage(interaction.guild);

    const zDef = getZodiacDef(record.zodiac);
    const dateStr = `${String(day).padStart(2, '0')}.${String(month).padStart(2, '0')}${year ? `.${year}` : ''}`;
    const nameNote = record.displayName ? ` (${record.displayName})` : '';
    await interaction.reply({
      content: lang === 'ru'
        ? `🎂 Сохранено: **${dateStr}**${nameNote} (${zDef.emoji} ${zDef.names.ru}). Видимость: **${record.isPublic ? 'открытая' : 'скрытая'}**.`
        : lang === 'de'
          ? `🎂 Gespeichert: **${dateStr}**${nameNote} (${zDef.emoji} ${zDef.names.de}). Sichtbarkeit: **${record.isPublic ? 'öffentlich' : 'versteckt'}**.`
          : `🎂 Saved birthday **${dateStr}**${nameNote} (${zDef.emoji} ${zDef.names[lang]}). Visibility: **${record.isPublic ? 'public' : 'hidden'}**.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'remove') {
    const removed = deleteBirthday(guildId, interaction.user.id);
    if (removed) await refreshBirthdayCalendarMessage(interaction.guild);
    await interaction.reply({
      content: removed
        ? (lang === 'ru'
            ? '🗑️ Ваш день рождения удалён из списка.'
            : lang === 'de'
              ? '🗑️ Dein Geburtstag wurde entfernt.'
              : '🗑️ Your birthday has been removed.')
        : (lang === 'ru'
            ? 'У вас не было сохранённой даты.'
            : lang === 'de'
              ? 'Kein Geburtstag gespeichert.'
              : 'No birthday entry found.'),
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'visibility') {
    const mode = interaction.options.getString('mode', true);
    const existing = getBirthday(guildId, interaction.user.id);
    if (!existing) {
      await interaction.reply({
        content: lang === 'ru'
          ? 'Сначала укажите дату рождения через `/birthday set`.'
          : lang === 'de'
            ? 'Bitte speichere zuerst deinen Geburtstag mit `/birthday set`.'
            : 'Set your birthday first with `/birthday set`.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const isPublic = mode === 'public';
    setBirthdayVisibility(guildId, interaction.user.id, isPublic);
    await refreshBirthdayCalendarMessage(interaction.guild);
    await interaction.reply({
      content: lang === 'ru'
        ? `✅ Видимость в календаре: **${isPublic ? 'показывать имя' : 'скрыть имя'}**.`
        : lang === 'de'
          ? `✅ Sichtbarkeit im Kalender: **${isPublic ? 'Namen zeigen' : 'Namen verbergen'}**.`
          : `✅ Calendar visibility updated to **${isPublic ? 'public' : 'hidden'}**.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'list') {
    const entries = listGuildBirthdays(guildId).slice(0, 25);
    const embed = new EmbedBuilder()
      .setColor(0xa855f7)
      .setTitle(
        lang === 'ru'
          ? '🎂 Дни рождения (ближайшие 25)'
          : lang === 'de'
            ? '🎂 Geburtstage (nächste 25)'
            : '🎂 Birthdays'
      )
      .setDescription(
        entries.length === 0
          ? (lang === 'ru' ? 'Список пока пуст.' : lang === 'de' ? 'Noch keine Geburtstage gespeichert.' : 'No birthdays set yet.')
          : entries.map(e => {
              const dd = String(e.day).padStart(2, '0');
              const mm = String(e.month).padStart(2, '0');
              if (settings.birthdaysPrivacyMode === 'anonymous' || (settings.birthdaysPrivacyMode === 'user_choice' && !e.isPublic)) {
                return `**${dd}.${mm}** — 🎂 ${lang === 'ru' ? 'скрыто' : lang === 'de' ? 'versteckt' : 'hidden'}`;
              }
              return `**${dd}.${mm}** — ${getZodiacDef(e.zodiac).emoji} ${formatBirthdaySubjectMention(e)}`;
            }).join('\n')
      );
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    return;
  }

  if (sub === 'panel') {
    if (!hasAdminPermission(interaction)) {
      await interaction.reply({
        content: lang === 'ru'
          ? '❌ Требуются права администратора или менеджера бота.'
          : lang === 'de'
            ? '❌ Administrator- oder Manager-Rechte erforderlich.'
            : '❌ Admin or manager permission required.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const res = await publishBirthdayPanelAndList(interaction.guild);
    await interaction.editReply({
      content: res.ok
        ? (lang === 'ru'
            ? '✅ Панель зодиаков и календарь опубликованы/обновлены!'
            : lang === 'de'
              ? '✅ Sternzeichen-Panel und Kalender wurden veröffentlicht/aktualisiert!'
              : '✅ Zodiac panel and calendar published/updated!')
        : `❌ ${res.error}`,
    });
    return;
  }

  if (sub === 'add') {
    if (!hasAdminPermission(interaction)) {
      await interaction.reply({
        content: lang === 'ru'
          ? '❌ Требуются права администратора или менеджера бота.'
          : lang === 'de'
            ? '❌ Administrator- oder Manager-Rechte erforderlich.'
            : '❌ Admin or manager permission required.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const day = interaction.options.getInteger('day', true);
    const month = interaction.options.getInteger('month', true);
    const targetUser = interaction.options.getUser('user');
    const name = interaction.options.getString('name')?.trim() || null;
    const year = interaction.options.getInteger('year');
    const isPrivate = interaction.options.getBoolean('private') ?? false;

    if (!targetUser && !name) {
      await interaction.reply({
        content: lang === 'ru'
          ? '❌ Укажите участника Discord (`user`) или текстовое имя (`name`) для участника вне Discord.'
          : lang === 'de'
            ? '❌ Gib einen Discord-Nutzer (`user`) oder einen Namen (`name`) für externe Personen an.'
            : '❌ Provide either a Discord `user` or a text `name` for a non-Discord person.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (!isValidCalendarDate(day, month, year)) {
      await interaction.reply({
        content: lang === 'ru'
          ? '❌ Некорректная дата (проверьте день, месяц или год).'
          : lang === 'de'
            ? '❌ Ungültiges Datum (Tag, Monat oder Jahr prüfen).'
            : '❌ Invalid calendar date.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const { record, action } = upsertManualBirthdayEntry({
      guildId,
      userId: targetUser?.id ?? null,
      displayName: name ?? undefined,
      isDiscordMember: Boolean(targetUser),
      day,
      month,
      year: year ?? undefined,
      isPublic: !isPrivate,
    });
    await refreshBirthdayCalendarMessage(interaction.guild);

    const dd = String(record.day).padStart(2, '0');
    const mm = String(record.month).padStart(2, '0');
    const dateStr = `${dd}.${mm}${record.year ? `.${record.year}` : ''}`;
    const subject = formatBirthdaySubjectMention(record);

    await interaction.reply({
      content: lang === 'ru'
        ? `✅ Запись ${action === 'updated' ? 'обновлена' : 'добавлена'}: **${dateStr}** — ${subject}.`
        : lang === 'de'
          ? `✅ Eintrag ${action === 'updated' ? 'aktualisiert' : 'hinzugefügt'}: **${dateStr}** — ${subject}.`
          : `✅ Birthday ${action}: **${dateStr}** — ${subject}.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === 'admin-remove') {
    if (!hasAdminPermission(interaction)) {
      await interaction.reply({
        content: lang === 'ru'
          ? '❌ Требуются права администратора или менеджера бота.'
          : lang === 'de'
            ? '❌ Administrator- oder Manager-Rechte erforderlich.'
            : '❌ Admin or manager permission required.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const targetUser = interaction.options.getUser('user');
    const rawTarget = interaction.options.getString('target')?.trim() || null;

    if (!targetUser && !rawTarget) {
      await interaction.reply({
        content: lang === 'ru'
          ? '❌ Укажите `user` или `target` (имя / ID записи).'
          : lang === 'de'
            ? '❌ Gib `user` oder `target` (Name / ID) an.'
            : '❌ Provide either `user` or `target` (name / record ID).',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    let removed = false;
    if (targetUser) {
      removed = deleteBirthday(guildId, targetUser.id);
    } else if (rawTarget) {
      if (getBirthday(guildId, rawTarget)) {
        removed = deleteBirthday(guildId, rawTarget);
      } else {
        const byName = findManualBirthdayByName(guildId, rawTarget);
        if (byName) removed = deleteBirthday(guildId, byName.userId);
      }
    }

    if (removed) await refreshBirthdayCalendarMessage(interaction.guild);
    await interaction.reply({
      content: removed
        ? (lang === 'ru' ? '🗑️ Запись дня рождения удалена.' : lang === 'de' ? '🗑️ Geburtstagseintrag entfernt.' : '🗑️ Birthday entry removed.')
        : (lang === 'ru' ? '❌ Запись не найдена.' : lang === 'de' ? '❌ Eintrag nicht gefunden.' : '❌ Birthday entry not found.'),
      flags: MessageFlags.Ephemeral,
    });
  }
}

export async function handleBirthdayInteraction(interaction: ButtonInteraction | ModalSubmitInteraction): Promise<void> {
  if (!interaction.guild) return;
  const guildId = interaction.guild.id;
  const settings = getGuildSettings(guildId);
  const lang = resolveBirthdaysLang(settings, interaction.guild.preferredLocale);

  if (interaction.isButton()) {
    if (
      interaction.customId === 'bday_toggle_vis' ||
      interaction.customId === 'bday_vis_public' ||
      interaction.customId === 'bday_vis_private'
    ) {
      const existing = getBirthday(guildId, interaction.user.id);
      if (!existing) {
        const msg = lang === 'ru'
          ? 'Сначала выберите знак зодиака выше и введите дату.'
          : lang === 'de'
            ? 'Wähle zuerst oben dein Sternzeichen aus und gib dein Datum ein.'
            : 'Select your zodiac sign above and enter your birthday first.';
        await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
        return;
      }

      const nextIsPublic =
        interaction.customId === 'bday_vis_public'
          ? true
          : interaction.customId === 'bday_vis_private'
            ? false
            : !existing.isPublic;

      const updated = setBirthdayVisibility(guildId, interaction.user.id, nextIsPublic);
      await refreshBirthdayCalendarMessage(interaction.guild);

      const statusText = lang === 'ru'
        ? (updated?.isPublic ? 'видимо в списке' : 'скрыто (показывается только число)')
        : lang === 'de'
          ? (updated?.isPublic ? 'sichtbar' : 'versteckt (nur Anzahl)')
          : (updated?.isPublic ? 'visible in the list' : 'hidden (count only)');

      const replyContent = lang === 'ru'
        ? `✅ Видимость обновлена: ваше имя теперь **${statusText}**.`
        : lang === 'de'
          ? `✅ Sichtbarkeit aktualisiert: Dein Name ist jetzt **${statusText}**.`
          : `✅ Visibility updated: your name is now **${statusText}**.`;

      const row = settings.birthdaysPrivacyMode === 'user_choice'
        ? [new ActionRowBuilder<ButtonBuilder>().addComponents(...buildBirthdayVisibilityButtons(lang, updated?.isPublic ?? true))]
        : [];

      const isSharedPanel = interaction.message.id === settings.birthdaysPanelMessageId;
      if (!isSharedPanel && interaction.customId !== 'bday_toggle_vis') {
        await interaction.update({ content: replyContent, components: row });
      } else {
        await interaction.reply({ content: replyContent, components: row, flags: MessageFlags.Ephemeral });
      }
      return;
    }

    if (interaction.customId === 'bday_remove') {
      const removed = deleteBirthday(guildId, interaction.user.id);
      if (removed) await refreshBirthdayCalendarMessage(interaction.guild);
      await interaction.reply({
        content: removed
          ? (lang === 'ru' ? '🗑️ Дата рождения удалена.' : lang === 'de' ? '🗑️ Geburtstag entfernt.' : '🗑️ Birthday removed.')
          : (lang === 'ru' ? 'У вас нет сохранённой даты.' : lang === 'de' ? 'Kein Geburtstag gespeichert.' : 'You do not have a saved birthday.'),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (interaction.customId.startsWith('bday_zodiac_')) {
      const signId = interaction.customId.replace('bday_zodiac_', '');
      const zDef = getZodiacDef(signId);
      const existing = getBirthday(guildId, interaction.user.id);

      const modal = new ModalBuilder()
        .setCustomId(`bday_modal_${signId}`)
        .setTitle(`${zDef.emoji} ${zDef.names[lang]} (${zDef.range})`.slice(0, 45));

      const dateLabel = lang === 'ru'
        ? 'Дата рождения (ДД.ММ или ДД.ММ.ГГГГ)'
        : lang === 'de'
          ? 'Geburtsdatum (TT.MM oder TT.MM.JJJJ)'
          : 'Birthday (DD.MM or DD.MM.YYYY)';

      const datePlaceholder = lang === 'ru'
        ? '15.05 или 15.05.1998'
        : lang === 'de'
          ? '15.05 oder 15.05.1998'
          : '15.05 or 15.05.1998';

      const dateInput = new TextInputBuilder()
        .setCustomId('bday_date')
        .setLabel(dateLabel)
        .setStyle(TextInputStyle.Short)
        .setPlaceholder(datePlaceholder)
        .setRequired(true)
        .setMaxLength(16);

      const nameLabel = lang === 'ru'
        ? 'Имя (необязательно)'
        : lang === 'de'
          ? 'Name (optional)'
          : 'Your Name (optional)';

      const nameInput = new TextInputBuilder()
        .setCustomId('bday_name')
        .setLabel(nameLabel)
        .setStyle(TextInputStyle.Short)
        .setPlaceholder(lang === 'ru' ? 'Напр. Дмитрий' : lang === 'de' ? 'z. B. Max' : 'e.g. Alex')
        .setRequired(false)
        .setMaxLength(80);

      if (existing) {
        const dd = String(existing.day).padStart(2, '0');
        const mm = String(existing.month).padStart(2, '0');
        dateInput.setValue(existing.year ? `${dd}.${mm}.${existing.year}` : `${dd}.${mm}`);
        if (existing.displayName) {
          nameInput.setValue(existing.displayName);
        }
      }

      modal.addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(dateInput),
        new ActionRowBuilder<TextInputBuilder>().addComponents(nameInput)
      );

      await interaction.showModal(modal);
      return;
    }
  }

  if (interaction.isModalSubmit() && interaction.customId.startsWith('bday_modal_')) {
    const rawDate = interaction.fields.getTextInputValue('bday_date');
    let rawName = '';
    try {
      rawName = interaction.fields.getTextInputValue('bday_name');
    } catch {
      rawName = '';
    }
    const parsed = parseBirthdayDateString(rawDate);

    if (!parsed) {
      await interaction.reply({
        content: lang === 'ru'
          ? '❌ Неверный формат даты. Введите `ДД.ММ` или `ДД.ММ.ГГГГ` (например, `15.05` или `15.05.1997`).'
          : lang === 'de'
            ? '❌ Ungültiges Datum. Nutze `TT.MM` oder `TT.MM.JJJJ` (z. B. `15.05`).'
            : '❌ Invalid date format. Use `DD.MM` or `DD.MM.YYYY` (e.g. `15.05`).',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const existing = getBirthday(guildId, interaction.user.id);
    const saved = upsertBirthday({
      guildId,
      userId: interaction.user.id,
      displayName: rawName.trim() || null,
      isDiscordMember: true,
      day: parsed.day,
      month: parsed.month,
      year: parsed.year,
      isPublic: existing?.isPublic ?? true,
    });
    await refreshBirthdayCalendarMessage(interaction.guild);

    const zDef = getZodiacDef(saved.zodiac);
    const dd = String(saved.day).padStart(2, '0');
    const mm = String(saved.month).padStart(2, '0');
    const dateStr = `${dd}.${mm}${saved.year ? `.${saved.year}` : ''}`;

    const visLabel = lang === 'ru'
      ? (saved.isPublic ? 'показывать имя' : 'скрыть имя (только число)')
      : lang === 'de'
        ? (saved.isPublic ? 'sichtbar' : 'versteckt')
        : (saved.isPublic ? 'public (show name)' : 'hidden (count only)');

    const content = lang === 'ru'
      ? `🎂 Готово! Сохранено **${dateStr}** (${zDef.emoji} ${zDef.names.ru}).\nВидимость в списке: **${visLabel}** — переключите кнопками ниже при желании:`
      : lang === 'de'
        ? `🎂 Gespeichert: **${dateStr}** (${zDef.emoji} ${zDef.names.de}).\nSichtbarkeit: **${visLabel}**:`
        : `🎂 Saved **${dateStr}** (${zDef.emoji} ${zDef.names[lang]}).\nCalendar visibility: **${visLabel}** — toggle below anytime:`;

    const components = settings.birthdaysPrivacyMode === 'user_choice'
      ? [new ActionRowBuilder<ButtonBuilder>().addComponents(...buildBirthdayVisibilityButtons(lang, saved.isPublic))]
      : [];

    await interaction.reply({
      content,
      components,
      flags: MessageFlags.Ephemeral,
    });
  }
}
