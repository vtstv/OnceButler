// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Cross-Platform Duel Button Handler (Accept/Decline in Discord)
// Licensed under MIT License

import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  type ButtonInteraction,
} from 'discord.js';
import { getGuildSettings } from '../database/repositories/settingsRepo.js';
import { getCombatStats, getEquippedItems } from '../database/repositories/inventoryRepo.js';
import { acceptWebDuel, cancelOrDeclineWebDuel } from './rpgDuelService.js';
import { buildDuelResultFields } from './rpgDuelFormat.js';
import { getPlayerPowerScore } from './rpgPowerService.js';
import { getCurrencyEmoji, resolveEconomyLocale, tRpg } from './rpgFormat.js';

export function buildDuelChallengeButtons(
  locale: 'en' | 'ru' | 'de',
  guildId: string,
  duelId: number,
  disabled = false
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`rpg_duel_accept:${guildId}:${duelId}`)
      .setLabel(tRpg(locale, 'rpg.duel.btnDiscord'))
      .setEmoji('⚔️')
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setLabel(tRpg(locale, 'rpg.duel.btnWeb'))
      .setEmoji('🌐')
      .setStyle(ButtonStyle.Link)
      .setURL(`https://rpg.murr.li/play/${guildId}`),
    new ButtonBuilder()
      .setCustomId(`rpg_duel_decline:${guildId}:${duelId}`)
      .setLabel(tRpg(locale, 'rpg.duel.btnDecline'))
      .setEmoji('✖️')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(disabled)
  );
}

export async function handleDuelChallengeButton(interaction: ButtonInteraction): Promise<boolean> {
  const id = interaction.customId;
  const isAccept = id.startsWith('rpg_duel_accept:');
  const isDecline = id.startsWith('rpg_duel_decline:');
  if (!isAccept && !isDecline) return false;

  const parts = id.split(':');
  const guildId = parts[1];
  const duelId = Number.parseInt(parts[2] ?? '', 10);
  if (!guildId || !Number.isInteger(duelId) || duelId <= 0) {
    await interaction.reply({ content: 'Invalid duel button.', flags: MessageFlags.Ephemeral }).catch(() => {});
    return true;
  }

  const settings = getGuildSettings(guildId);
  const guild = interaction.client.guilds.cache.get(guildId);
  const locale = resolveEconomyLocale(settings, guild?.preferredLocale);
  const emoji = getCurrencyEmoji(settings);

  if (isAccept) {
    const res = acceptWebDuel(guildId, duelId, interaction.user.id, settings);
    if (!res.ok || !res.duel) {
      await interaction.reply({
        content: res.code === 'FORBIDDEN'
          ? tRpg(locale, 'rpg.duel.onlyOpponent')
          : res.error ?? tRpg(locale, 'rpg.duel.notPending'),
        flags: MessageFlags.Ephemeral,
      }).catch(() => {});
      return true;
    }

    const d = res.duel;
    const winnerId = d.winnerId ?? '';
    const loserId = d.loserId ?? '';
    const winnerMember = winnerId ? guild?.members.cache.get(winnerId) : undefined;
    const loserMember = loserId ? guild?.members.cache.get(loserId) : undefined;
    const winnerName = winnerMember?.displayName ?? (winnerId ? `User ${winnerId.slice(-4)}` : '—');
    const loserName = loserMember?.displayName ?? (loserId ? `User ${loserId.slice(-4)}` : '—');
    const critLine = d.crit ? ` • 💥 **CRIT!**` : '';
    const resultEmbed = new EmbedBuilder()
      .setColor(0x10B981)
      .setTitle(tRpg(locale, 'rpg.duel.resultTitle'))
      .setDescription(
        tRpg(locale, 'rpg.duel.resultDesc', {
          winnerId,
          loserId,
          energyWon: d.energyWon,
          energyLost: d.energyLost,
          betLine: d.betCoins > 0 ? `\n💰 **${d.betCoins.toLocaleString()} ${emoji}**` : '',
          critLine,
        })
      )
      .addFields(
        buildDuelResultFields({
          locale,
          currencyEmoji: emoji,
          winnerName,
          loserName,
          energyWon: d.energyWon,
          energyLost: d.energyLost,
          coinsWon: d.betCoins,
          coinsLost: d.betCoins,
          winnerPower: winnerId ? getPlayerPowerScore(guildId, winnerId) : 0,
          loserPower: loserId ? getPlayerPowerScore(guildId, loserId) : 0,
          winnerCombat: winnerId ? getCombatStats(guildId, winnerId) : { attackBonus: 0, defenseBonus: 0, healthBonus: 0, critChanceBonus: 0 },
          loserCombat: loserId ? getCombatStats(guildId, loserId) : { attackBonus: 0, defenseBonus: 0, healthBonus: 0, critChanceBonus: 0 },
          winnerItems: winnerId ? getEquippedItems(guildId, winnerId) : [],
          loserItems: loserId ? getEquippedItems(guildId, loserId) : [],
        })
      )
      .setTimestamp();

    await interaction.update({
      embeds: [resultEmbed],
      components: [buildDuelChallengeButtons(locale, guildId, duelId, true)],
    }).catch(async () => {
      await interaction.reply({ embeds: [resultEmbed] }).catch(() => {});
    });
    return true;
  }

  // Decline (opponent) or cancel (challenger)
  let res = cancelOrDeclineWebDuel(guildId, duelId, interaction.user.id, 'decline');
  if (!res.ok && res.code === 'FORBIDDEN') {
    res = cancelOrDeclineWebDuel(guildId, duelId, interaction.user.id, 'cancel');
  }
  if (!res.ok) {
    await interaction.reply({
      content: res.code === 'FORBIDDEN'
        ? tRpg(locale, 'rpg.duel.onlyParticipants')
        : res.error ?? tRpg(locale, 'rpg.duel.notPending'),
      flags: MessageFlags.Ephemeral,
    }).catch(() => {});
    return true;
  }

  const declinedEmbed = new EmbedBuilder()
    .setColor(0x6B7280)
    .setTitle(tRpg(locale, 'rpg.duel.declinedTitle'))
    .setDescription(tRpg(locale, 'rpg.duel.declinedDesc', { userId: interaction.user.id }));

  await interaction.update({
    embeds: [declinedEmbed],
    components: [buildDuelChallengeButtons(locale, guildId, duelId, true)],
  }).catch(async () => {
    await interaction.reply({ embeds: [declinedEmbed], flags: MessageFlags.Ephemeral }).catch(() => {});
  });
  return true;
}
