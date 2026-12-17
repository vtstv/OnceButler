// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Gaming & Community Profile Card Command
// Licensed under MIT License

import {
  ActionRowBuilder,
  ChatInputCommandInteraction,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  ModalSubmitInteraction,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { getBirthday, getMemberProfile, upsertMemberProfile } from '../../database/repositories/birthdaysRepo.js';
import { getWallet } from '../../database/repositories/economyRepo.js';
import { getLevelFromXp, getMemberLevel } from '../../database/repositories/levelingRepo.js';
import { getMemberStats } from '../../database/repositories/memberStatsRepo.js';
import { getGuildSettings } from '../../database/repositories/settingsRepo.js';
import { getDb } from '../../database/db.js';
import { getZodiacDef, resolveBirthdaysLang } from '../../birthdays/birthdayService.js';
import { createProgressBar } from './utils.js';

export async function handleProfileCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: 'Server only.', flags: MessageFlags.Ephemeral });
    return;
  }

  const sub = interaction.options.getSubcommand();
  const guildId = interaction.guild.id;
  const settings = getGuildSettings(guildId);
  const lang = resolveBirthdaysLang(settings, interaction.guild.preferredLocale);

  if (sub === 'edit') {
    const existing = getMemberProfile(guildId, interaction.user.id);
    const modal = new ModalBuilder()
      .setCustomId('profile_edit_modal')
      .setTitle(lang === 'ru' ? 'Игровая карточка профиля' : 'Edit Member Card');

    const ignInput = new TextInputBuilder()
      .setCustomId('prof_ign')
      .setLabel(lang === 'ru' ? 'Ник в игре (IGN)' : 'In-Game Name (IGN)')
      .setStyle(TextInputStyle.Short)
      .setRequired(false)
      .setMaxLength(64)
      .setValue(existing?.inGameName ?? '');

    const gameInput = new TextInputBuilder()
      .setCustomId('prof_game')
      .setLabel(lang === 'ru' ? 'Любимые игры / Сервер' : 'Favorite Games / Server')
      .setStyle(TextInputStyle.Short)
      .setRequired(false)
      .setMaxLength(80)
      .setValue(existing?.favoriteGame ?? '');

    const tzInput = new TextInputBuilder()
      .setCustomId('prof_tz')
      .setLabel(lang === 'ru' ? 'Часовой пояс / Прайм-тайм' : 'Timezone / Active Hours')
      .setStyle(TextInputStyle.Short)
      .setRequired(false)
      .setMaxLength(40)
      .setValue(existing?.timezone ?? '');

    const bioInput = new TextInputBuilder()
      .setCustomId('prof_bio')
      .setLabel(lang === 'ru' ? 'О себе / Роль в отряде' : 'Bio / Preferred Role')
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(false)
      .setMaxLength(300)
      .setValue(existing?.bio ?? '');

    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(ignInput),
      new ActionRowBuilder<TextInputBuilder>().addComponents(gameInput),
      new ActionRowBuilder<TextInputBuilder>().addComponents(tzInput),
      new ActionRowBuilder<TextInputBuilder>().addComponents(bioInput)
    );

    await interaction.showModal(modal);
    return;
  }

  // sub === 'view'
  const targetUser = interaction.options.getUser('user') ?? interaction.user;
  const member = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
  const profile = getMemberProfile(guildId, targetUser.id);
  const stats = getMemberStats(guildId, targetUser.id);
  const levelData = getMemberLevel(guildId, targetUser.id);
  const lvlProgress = getLevelFromXp(levelData.totalXp);
  const achRow = getDb()
    .prepare(`SELECT COUNT(*) as cnt FROM achievements WHERE guildId = ? AND userId = ?`)
    .get(guildId, targetUser.id) as { cnt: number };
  const birthday = getBirthday(guildId, targetUser.id);

  const labels = {
    en: {
      title: '🪪 Member Profile Card',
      bio: '📝 Bio',
      game: '🎮 Gaming Info',
      stats: '📊 Butler Stats',
      level: '📈 Level & XP',
      economy: '💰 Wallet',
      bday: '🎂 Birthday',
      ach: '🏆 Achievements',
      voice: '🎙️ Voice Time',
      noBio: 'Not configured yet. Use `/profile edit`!',
    },
    ru: {
      title: '🪪 Карточка участника',
      bio: '📝 О себе',
      game: '🎮 Игровые данные',
      stats: '📊 Состояние Butler',
      level: '📈 Уровень и опыт',
      economy: '💰 Кошелёк',
      bday: '🎂 День рождения',
      ach: '🏆 Достижения',
      voice: '🎙️ В голосе',
      noBio: 'Профиль не заполнен. Нажмите `/profile edit`!',
    },
    de: {
      title: '🪪 Mitgliedskarte',
      bio: '📝 Bio',
      game: '🎮 Gaming-Infos',
      stats: '📊 Butler-Stats',
      level: '📈 Level & XP',
      economy: '💰 Konto',
      bday: '🎂 Geburtstag',
      ach: '🏆 Erfolge',
      voice: '🎙️ Sprachzeit',
      noBio: 'Noch nicht ausgefüllt. Nutze `/profile edit`!',
    },
  }[lang];

  const embed = new EmbedBuilder()
    .setColor(member?.displayHexColor && member.displayHexColor !== '#000000' ? member.displayHexColor : '#6366f1')
    .setAuthor({
      name: `${member?.displayName ?? targetUser.username} (@${targetUser.username})`,
      iconURL: targetUser.displayAvatarURL({ size: 128 }),
    })
    .setTitle(labels.title)
    .setThumbnail(targetUser.displayAvatarURL({ size: 256 }))
    .setTimestamp();

  const gameLines: string[] = [];
  if (profile?.inGameName) gameLines.push(`IGN: **${profile.inGameName}**`);
  if (profile?.favoriteGame) gameLines.push(`Game: **${profile.favoriteGame}**`);
  if (profile?.timezone) gameLines.push(`TZ: **${profile.timezone}**`);

  embed.setDescription(profile?.bio ? profile.bio : (gameLines.length === 0 ? labels.noBio : null));

  if (gameLines.length > 0) {
    embed.addFields({ name: labels.game, value: gameLines.join(' • '), inline: false });
  }

  embed.addFields(
    {
      name: labels.stats,
      value: `😊 ${stats.mood.toFixed(0)}% • ⚡ ${stats.energy.toFixed(0)}% • 🔥 ${stats.activity.toFixed(0)}%`,
      inline: true,
    },
    {
      name: labels.voice,
      value: `${Math.floor(levelData.voiceMinutes / 60)}h ${levelData.voiceMinutes % 60}m`,
      inline: true,
    },
    {
      name: labels.ach,
      value: `${achRow.cnt}`,
      inline: true,
    }
  );

  if (settings.enableLeveling) {
    embed.addFields({
      name: labels.level,
      value: `Lv.${lvlProgress.level} \`${createProgressBar((lvlProgress.currentXp / Math.max(1, lvlProgress.neededXp)) * 100)}\` (${lvlProgress.currentXp}/${lvlProgress.neededXp} XP)`,
      inline: false,
    });
  }

  if (settings.enableEconomy) {
    const wallet = getWallet(guildId, targetUser.id);
    embed.addFields({
      name: labels.economy,
      value: `${settings.economyCurrencyEmoji} ${wallet.balance + wallet.bank} (${wallet.balance} + 🏦 ${wallet.bank})`,
      inline: true,
    });
  }

  const canShowBirthday = birthday && (
    targetUser.id === interaction.user.id ||
    (settings.birthdaysPrivacyMode !== 'anonymous' && (settings.birthdaysPrivacyMode === 'visible' || birthday.isPublic))
  );
  if (canShowBirthday && birthday) {
    const zDef = getZodiacDef(birthday.zodiac);
    const dd = String(birthday.day).padStart(2, '0');
    const mm = String(birthday.month).padStart(2, '0');
    embed.addFields({
      name: labels.bday,
      value: `${dd}.${mm} (${zDef.emoji} ${zDef.names[lang]})`,
      inline: true,
    });
  }

  await interaction.reply({ embeds: [embed] });
}

export async function handleProfileModalSubmit(interaction: ModalSubmitInteraction): Promise<void> {
  if (!interaction.guild || interaction.customId !== 'profile_edit_modal') return;
  const settings = getGuildSettings(interaction.guild.id);
  const lang = resolveBirthdaysLang(settings, interaction.guild.preferredLocale);

  const trimOrNull = (v: string) => (v.trim() ? v.trim() : null);
  upsertMemberProfile({
    guildId: interaction.guild.id,
    userId: interaction.user.id,
    inGameName: trimOrNull(interaction.fields.getTextInputValue('prof_ign')),
    favoriteGame: trimOrNull(interaction.fields.getTextInputValue('prof_game')),
    timezone: trimOrNull(interaction.fields.getTextInputValue('prof_tz')),
    bio: trimOrNull(interaction.fields.getTextInputValue('prof_bio')),
  });

  await interaction.reply({
    content: lang === 'ru' ? '✅ Карточка профиля обновлена!' : '✅ Profile card updated!',
    flags: MessageFlags.Ephemeral,
  });
}
