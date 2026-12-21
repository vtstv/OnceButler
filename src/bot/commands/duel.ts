// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Duel Command
// Licensed under MIT License

import { 
  ChatInputCommandInteraction, 
  EmbedBuilder, 
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  ButtonInteraction,
  TextChannel,
  type Message,
} from 'discord.js';
import { getMemberStats } from '../../database/repositories/memberStatsRepo.js';
import { getGlobalEconomyRpgConfig } from '../../database/repositories/botSettingsRepo.js';
import { getWallet } from '../../database/repositories/economyRepo.js';
import { getGuildSettings } from '../../database/repositories/settingsRepo.js';
import { getCurrencyEmoji, pickText, resolveChallengeChannelId, resolveEconomyLocale, tRpg } from '../../rpg/rpgFormat.js';
import { resolveDiscordDuelAtomic } from '../../rpg/rpgDuelService.js';
import { buildDuelResultFields } from '../../rpg/rpgDuelFormat.js';
import { flushRpgEventById } from '../../rpg/rpgFeedPublisher.js';
import { t } from '../../utils/i18n.js';
import { randomInt } from '../../utils/random.js';

const DUEL_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes
const DUEL_TIMEOUT_MS = 60 * 1000; // 1 minute to accept
const MIN_ENERGY_TO_DUEL = 10;
const duelCooldowns = new Map<string, number>();

export async function handleDuel(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: 'This command can only be used in a server.', flags: MessageFlags.Ephemeral });
    return;
  }

  const settings = getGuildSettings(interaction.guild.id);
  const locale = resolveEconomyLocale(settings, interaction.guild.preferredLocale);
  const currencyEmoji = getCurrencyEmoji(settings);
  const globalCfg = getGlobalEconomyRpgConfig();

  const opponent = interaction.options.getUser('opponent', true);
  const requestedBet = interaction.options.getInteger('bet') ?? 0;
  const challenger = interaction.user;
  const guildId = interaction.guild.id;

  if (requestedBet > 0) {
    if (!settings.enableEconomy || !settings.economyEnableDuels || !globalCfg.allowDuelsCoinsGlobal) {
      await interaction.reply({
        content: pickText(locale, {
          en: '❌ Coin wager duels are disabled on this server.',
          ru: '❌ Дуэли на монеты отключены на этом сервере.',
          de: '❌ Münz-Duelle sind auf diesem Server deaktiviert.',
        }),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const maxBet = Math.min(globalCfg.maxDuelBet, settings.economyDuelMaxBet ?? 1000);
    if (requestedBet > maxBet) {
      await interaction.reply({
        content: pickText(locale, {
          en: `❌ Maximum duel wager is **${maxBet.toLocaleString()}** ${currencyEmoji}.`,
          ru: `❌ Максимальная ставка в дуэли: **${maxBet.toLocaleString()}** ${currencyEmoji}.`,
          de: `❌ Maximaler Einsatz beträgt **${maxBet.toLocaleString()}** ${currencyEmoji}.`,
        }),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    if (getWallet(guildId, challenger.id).balance < requestedBet) {
      await interaction.reply({
        content: pickText(locale, {
          en: `❌ Insufficient balance for a **${requestedBet.toLocaleString()}** ${currencyEmoji} wager.`,
          ru: `❌ Недостаточно средств для ставки **${requestedBet.toLocaleString()}** ${currencyEmoji}.`,
          de: `❌ Nicht genug Guthaben für **${requestedBet.toLocaleString()}** ${currencyEmoji}.`,
        }),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    if (getWallet(guildId, opponent.id).balance < requestedBet) {
      await interaction.reply({
        content: pickText(locale, {
          en: `❌ **${opponent.username}** does not have **${requestedBet.toLocaleString()}** ${currencyEmoji}.`,
          ru: `❌ У **${opponent.username}** недостаточно средств для ставки **${requestedBet.toLocaleString()}** ${currencyEmoji}.`,
          de: `❌ **${opponent.username}** hat nicht genug Guthaben für **${requestedBet.toLocaleString()}** ${currencyEmoji}.`,
        }),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
  }

  // Validation checks
  if (opponent.id === challenger.id) {
    await interaction.reply({ content: t(locale, 'duel.cantDuelSelf'), flags: MessageFlags.Ephemeral });
    return;
  }

  if (opponent.bot) {
    await interaction.reply({ content: t(locale, 'duel.cantDuelBot'), flags: MessageFlags.Ephemeral });
    return;
  }

  // Check cooldown
  const cooldownKey = `${guildId}:${challenger.id}`;
  const lastDuel = duelCooldowns.get(cooldownKey) ?? 0;
  const now = Date.now();
  
  if (now - lastDuel < DUEL_COOLDOWN_MS) {
    const remaining = Math.ceil((DUEL_COOLDOWN_MS - (now - lastDuel)) / 60000);
    await interaction.reply({ 
      content: t(locale, 'duel.cooldown', { minutes: remaining.toString() }), 
      flags: MessageFlags.Ephemeral 
    });
    return;
  }

  // Check energy
  const challengerStats = getMemberStats(guildId, challenger.id);
  const opponentStats = getMemberStats(guildId, opponent.id);

  if (challengerStats.energy < MIN_ENERGY_TO_DUEL) {
    await interaction.reply({ 
      content: t(locale, 'duel.notEnoughEnergy', { required: MIN_ENERGY_TO_DUEL.toString() }), 
      flags: MessageFlags.Ephemeral 
    });
    return;
  }

  // Calculate bet amount (10-30% of challenger's energy)
  const betAmount = Math.max(MIN_ENERGY_TO_DUEL, Math.floor(challengerStats.energy * (randomInt(10, 30) / 100)));

  // Create challenge embed
  const challengeEmbed = new EmbedBuilder()
    .setColor(0xFF4500) // Orange-red for battle
    .setTitle(t(locale, 'duel.challengeTitle'))
    .setDescription(t(locale, 'duel.challengeDesc', {
      challenger: challenger.displayName,
      opponent: opponent.displayName,
      bet: betAmount.toString()
    }))
    .addFields(
      { name: challenger.displayName, value: `⚡ ${Math.round(challengerStats.energy)}`, inline: true },
      { name: opponent.displayName, value: `⚡ ${Math.round(opponentStats.energy)}`, inline: true },
      ...(requestedBet > 0
        ? [{ name: pickText(locale, { en: 'Coin Wager', ru: 'Ставка', de: 'Einsatz' }), value: `${requestedBet.toLocaleString()} ${currencyEmoji}`, inline: true }]
        : [])
    )
    .setFooter({ text: t(locale, 'duel.expiresIn', { seconds: '60' }) })
    .setTimestamp();

  const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('duel_accept')
      .setLabel(t(locale, 'duel.accept'))
      .setStyle(ButtonStyle.Success)
      .setEmoji('⚔️'),
    new ButtonBuilder()
      .setCustomId('duel_decline')
      .setLabel(t(locale, 'duel.decline'))
      .setStyle(ButtonStyle.Danger)
      .setEmoji('🏃')
  );

  const isInHub = Boolean(settings.economyHubChannelId && interaction.channelId === settings.economyHubChannelId);
  const challengeChannelId = resolveChallengeChannelId(settings);
  if (isInHub && !challengeChannelId) {
    await interaction.reply({
      content: tRpg(locale, 'rpg.duel.hubNoChallengeChannel'),
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  let targetChallengeChannel: TextChannel | null = null;
  if (challengeChannelId && interaction.channelId !== challengeChannelId) {
    const cached = interaction.guild.channels.cache.get(challengeChannelId);
    if (cached instanceof TextChannel) {
      targetChallengeChannel = cached;
    } else if (typeof interaction.guild.channels.fetch === 'function') {
      const fetched = await interaction.guild.channels.fetch(challengeChannelId).catch(() => null);
      if (fetched instanceof TextChannel) {
        targetChallengeChannel = fetched;
      }
    }
    if (!targetChallengeChannel && isInHub) {
      await interaction.reply({
        content: tRpg(locale, 'rpg.duel.challengeChannelUnavailable'),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
  }

  let response: Message;
  let postedSeparately = false;
  if (targetChallengeChannel) {
    response = await targetChallengeChannel.send({
      content: `<@${opponent.id}>`,
      embeds: [challengeEmbed],
      components: [buttons],
      allowedMentions: { users: [opponent.id] },
    });
    postedSeparately = true;
    await interaction.reply({
      content: tRpg(locale, 'rpg.duel.forwarded', {
        channelId: targetChallengeChannel.id,
        url: response.url,
      }),
      flags: MessageFlags.Ephemeral,
    });
  } else {
    response = await interaction.reply({ 
      content: `<@${opponent.id}>`,
      embeds: [challengeEmbed], 
      components: [buttons],
      fetchReply: true
    });
  }

  const updateChallengeMessage = async (payload: { embeds: EmbedBuilder[]; components: ActionRowBuilder<ButtonBuilder>[] }) => {
    if (postedSeparately) {
      await response.edit(payload).catch(() => {});
    } else {
      await interaction.editReply(payload).catch(() => {});
    }
  };

  try {
    const buttonInteraction = await response.awaitMessageComponent({
      componentType: ComponentType.Button,
      filter: (i: ButtonInteraction) => i.user.id === opponent.id,
      time: DUEL_TIMEOUT_MS,
    });

    if (buttonInteraction.customId === 'duel_decline') {
      const declineEmbed = new EmbedBuilder()
        .setColor(0x808080)
        .setTitle(t(locale, 'duel.declinedTitle'))
        .setDescription(t(locale, 'duel.declined', { opponent: opponent.displayName }));
      
      await buttonInteraction.update({ embeds: [declineEmbed], components: [] });
      return;
    }

    // Opponent accepted - FIGHT!
    await buttonInteraction.deferUpdate();
    
    // Re-read fresh settings & global config at resolution time
    const freshSettings = getGuildSettings(guildId);
    const freshGlobalCfg = getGlobalEconomyRpgConfig();
    if (requestedBet > 0) {
      const maxBetNow = Math.min(freshGlobalCfg.maxDuelBet, freshSettings.economyDuelMaxBet ?? 1000);
      if (!freshSettings.enableEconomy || !freshSettings.economyEnableDuels || !freshGlobalCfg.allowDuelsCoinsGlobal || requestedBet > maxBetNow) {
        const disabledEmbed = new EmbedBuilder()
          .setColor(0x808080)
          .setDescription(pickText(locale, {
            en: '❌ Coin wager duels are no longer permitted with this wager.',
            ru: '❌ Дуэли на монеты с такой ставкой больше недоступны.',
            de: '❌ Münz-Duelle mit diesem Einsatz sind nicht mehr erlaubt.',
          }));
        await updateChallengeMessage({ embeds: [disabledEmbed], components: [] });
        return;
      }
      if (getWallet(guildId, challenger.id).balance < requestedBet || getWallet(guildId, opponent.id).balance < requestedBet) {
        const noFundsEmbed = new EmbedBuilder()
          .setColor(0x808080)
          .setDescription(pickText(locale, {
            en: '❌ Insufficient balance for the agreed wager.',
            ru: '❌ Недостаточно средств для согласованной ставки.',
            de: '❌ Nicht genug Guthaben für den vereinbarten Einsatz.',
          }));
        await updateChallengeMessage({ embeds: [noFundsEmbed], components: [] });
        return;
      }
    }

    // Check both challenger's and opponent's energy at resolution time
    const freshChallengerStats = getMemberStats(guildId, challenger.id);
    if (freshChallengerStats.energy < MIN_ENERGY_TO_DUEL) {
      const noEnergyEmbed = new EmbedBuilder()
        .setColor(0x808080)
        .setDescription(t(locale, 'duel.opponentNoEnergy', { opponent: challenger.displayName }));
      await updateChallengeMessage({ embeds: [noEnergyEmbed], components: [] });
      return;
    }
    const freshOpponentStats = getMemberStats(guildId, opponent.id);
    if (freshOpponentStats.energy < MIN_ENERGY_TO_DUEL) {
      const noEnergyEmbed = new EmbedBuilder()
        .setColor(0x808080)
        .setDescription(t(locale, 'duel.opponentNoEnergy', { opponent: opponent.displayName }));
      
      await updateChallengeMessage({ embeds: [noEnergyEmbed], components: [] });
      return;
    }

    // Resolve duel, rewards, XP, quests, rpg_duels, and rpg_events atomically in ONE SQLite tx
    const resolved = resolveDiscordDuelAtomic({
      guildId,
      externalId: `discord_duel:${interaction.id}`,
      challengerId: challenger.id,
      opponentId: opponent.id,
      betCoins: requestedBet,
      betEnergy: betAmount,
      taxRate: 0.05,
      settings: freshSettings,
      locale,
      nowMs: now,
    });

    if (!resolved.ok || !resolved.duel) {
      const targetName = resolved.code === 'CHALLENGER_NO_ENERGY' ? challenger.displayName : opponent.displayName;
      const errEmbed = new EmbedBuilder()
        .setColor(0x808080)
        .setDescription(
          resolved.code === 'INSUFFICIENT_FUNDS'
            ? pickText(locale, {
                en: '❌ Insufficient balance for the agreed wager.',
                ru: '❌ Недостаточно средств для согласованной ставки.',
                de: '❌ Nicht genug Guthaben für den vereinbarten Einsatz.',
              })
            : t(locale, 'duel.opponentNoEnergy', { opponent: targetName })
        );
      await updateChallengeMessage({ embeds: [errEmbed], components: [] });
      return;
    }

    // Best-effort async Discord log channel publish OUTSIDE the transaction
    if (resolved.eventId !== undefined) {
      void flushRpgEventById(resolved.eventId).catch(() => {});
    }

    // Set cooldown for both
    duelCooldowns.set(cooldownKey, now);
    duelCooldowns.set(`${guildId}:${opponent.id}`, now);

    const duelRow = resolved.duel;
    const coinOutcome = resolved.coinOutcome ?? { winnerGain: 0, loserLoss: 0, tax: 0 };
    const winnerIsChallenger = duelRow.winnerId === challenger.id;
    const emptyCombat = { attackBonus: 0, defenseBonus: 0, healthBonus: 0, critChanceBonus: 0 };
    const resultEmbed = new EmbedBuilder()
      .setColor(winnerIsChallenger ? 0x00FF00 : 0xFF0000)
      .setTitle(t(locale, 'duel.resultTitle'))
      .setDescription(resolved.narrative ?? '')
      .addFields(
        buildDuelResultFields({
          locale,
          currencyEmoji,
          winnerName: winnerIsChallenger ? challenger.displayName : opponent.displayName,
          loserName: winnerIsChallenger ? opponent.displayName : challenger.displayName,
          energyWon: duelRow.energyWon,
          energyLost: duelRow.energyLost,
          coinsWon: coinOutcome.winnerGain,
          coinsLost: coinOutcome.loserLoss,
          winnerPower: resolved.winnerTotalPower ?? 0,
          loserPower: resolved.loserTotalPower ?? 0,
          winnerCombat: resolved.winnerCombat ?? emptyCombat,
          loserCombat: resolved.loserCombat ?? emptyCombat,
          winnerItems: resolved.winnerItems ?? [],
          loserItems: resolved.loserItems ?? [],
        })
      )
      .setTimestamp();

    await updateChallengeMessage({ embeds: [resultEmbed], components: [] });

  } catch (error) {
    // Timeout
    const timeoutEmbed = new EmbedBuilder()
      .setColor(0x808080)
      .setTitle(t(locale, 'duel.timeoutTitle'))
      .setDescription(t(locale, 'duel.timeout', { opponent: opponent.displayName }));
    
    await updateChallengeMessage({ embeds: [timeoutEmbed], components: [] });
  }
}
