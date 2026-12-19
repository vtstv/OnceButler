// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Interactive RPG Button, Select Menu & Modal Handler
// Licensed under MIT License

import {
  ActionRowBuilder,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from 'discord.js';
import {
  depositToBank,
  getWallet,
  purchaseItem,
  withdrawFromBank,
} from '../database/repositories/economyRepo.js';
import {
  equipItem,
  purchaseItemDefinition,
  unequipItem,
} from '../database/repositories/inventoryRepo.js';
import { doUse } from '../bot/commands/inventory/actions.js';
import { buildCasinoComponents, buildCasinoMenu } from '../bot/commands/casino/menuBuilder.js';
import { getGuildSettings } from '../database/repositories/settingsRepo.js';
import { executeDailyClaim, executeWorkClaim } from './rpgActions.js';
import { buildHuntDescription, executeHunt, type HuntDifficulty, type HuntEncounterMode } from './rpgCombat.js';
import { handleDropClaimButton } from './rpgDropsService.js';
import { handleRpgV2Interaction } from './rpgInteractionsV2.js';
import { formatRelativeTimestamp, getCurrencyEmoji, pickText, resolveEconomyLocale } from './rpgFormat.js';
import {
  buildHuntMenuView,
  buildInventoryMenuView,
  buildLeaderboardView,
  buildShopMenuView,
  buildWalletView,
} from './rpgHubService.js';

export async function handleRpgInteraction(
  interaction: ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction
): Promise<void> {
  if (!interaction.guild) {
    if (interaction.isRepliable()) {
      await interaction.reply({ content: 'Server only.', flags: MessageFlags.Ephemeral }).catch(() => {});
    }
    return;
  }

  const guild = interaction.guild;
  const settings = getGuildSettings(guild.id);
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);

  if (!settings.enableEconomy) {
    await interaction.reply({
      content: pickText(locale, {
        en: 'Economy module is currently disabled on this server.',
        ru: 'Модуль экономики сейчас отключён на этом сервере.',
        de: 'Das Wirtschaftsmodul ist auf diesem Server deaktiviert.',
      }),
      flags: MessageFlags.Ephemeral,
    }).catch(() => {});
    return;
  }

  if (await handleRpgV2Interaction(interaction)) {
    return;
  }

  if (interaction.isButton()) {
    if (interaction.customId.startsWith('rpg_drop_claim:')) {
      await handleDropClaimButton(interaction);
      return;
    }

    const id = interaction.customId;
    if (id === 'rpg_hub:wallet') {
      const view = buildWalletView(guild, interaction.user.id, interaction.user.username, interaction.user.displayAvatarURL(), settings);
      await interaction.reply({ ...view, flags: MessageFlags.Ephemeral });
      return;
    }

    if (id === 'rpg_hub:daily') {
      const res = executeDailyClaim(guild.id, interaction.user.id, settings);
      if (!res.ok) {
        const when = res.nextDailyAtMs ? formatRelativeTimestamp(res.nextDailyAtMs) : '';
        await interaction.reply({
          content: pickText(locale, {
            en: `⏳ Next daily reward available ${when}.`,
            ru: `⏳ Следующая ежедневная награда будет доступна ${when}.`,
            de: `⏳ Nächste tägliche Belohnung verfügbar ${when}.`,
          }),
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const embed = new EmbedBuilder()
        .setColor(0x10B981)
        .setTitle(pickText(locale, { en: '🎁 Daily Reward Claimed!', ru: '🎁 Ежедневная награда получена!', de: '🎁 Tägliche Belohnung!' }))
        .setDescription(
          `+**${res.totalAmount?.toLocaleString()}** ${emoji}` +
          (res.bonusAmount && res.bonusAmount > 0 ? ` (${res.baseAmount} + ${res.bonusAmount} streak)` : '') +
          `\n🔥 ${pickText(locale, { en: 'Streak', ru: 'Серия', de: 'Serie' })}: **${res.streak}**` +
          (res.xpEarned ? ` • ⭐ +${res.xpEarned} XP` : '') +
          (res.leveledUp ? `\n🎉 **Lv. ${res.newLevel}!**` : '')
        );
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (id === 'rpg_hub:work') {
      const res = executeWorkClaim(guild.id, interaction.user.id, settings);
      if (!res.ok) {
        const when = res.nextWorkAtMs ? formatRelativeTimestamp(res.nextWorkAtMs) : '';
        await interaction.reply({
          content: pickText(locale, {
            en: `⏳ You can work again ${when}.`,
            ru: `⏳ Снова работать можно ${when}.`,
            de: `⏳ Du kannst wieder arbeiten ${when}.`,
          }),
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const embed = new EmbedBuilder()
        .setColor(0x3B82F6)
        .setTitle(pickText(locale, { en: '💼 Work Complete!', ru: '💼 Работа выполнена!', de: '💼 Arbeit erledigt!' }))
        .setDescription(
          `+**${res.amount?.toLocaleString()}** ${emoji}` +
          (res.xpEarned ? ` • ⭐ +${res.xpEarned} XP` : '') +
          (res.leveledUp ? `\n🎉 **Lv. ${res.newLevel}!**` : '')
        );
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (id === 'rpg_hub:hunt') {
      const view = buildHuntMenuView(guild, interaction.user.id, settings);
      await interaction.reply({ ...view, flags: MessageFlags.Ephemeral });
      return;
    }

    if (id.startsWith('rpg_hub:hunt_go:')) {
      const parts = id.split(':');
      const diff = parts[2] as HuntDifficulty;
      const enc = (parts[3] as HuntEncounterMode | undefined) ?? 'attack';
      const outcome = executeHunt(guild.id, interaction.user.id, diff, settings, locale, enc);
      if (!outcome.ok) {
        const msg =
          outcome.error === 'cooldown'
            ? pickText(locale, {
                en: `⏳ Next hunt available ${formatRelativeTimestamp(outcome.nextHuntAtMs!)}.`,
                ru: `⏳ Следующая охота доступна ${formatRelativeTimestamp(outcome.nextHuntAtMs!)}.`,
                de: `⏳ Nächste Jagd verfügbar ${formatRelativeTimestamp(outcome.nextHuntAtMs!)}.`,
              })
            : outcome.error === 'no_energy'
              ? pickText(locale, {
                  en: `⚡ Not enough energy! Need **${outcome.requiredEnergy}**.`,
                  ru: `⚡ Недостаточно энергии! Нужно **${outcome.requiredEnergy}**.`,
                  de: `⚡ Nicht genug Energie! Benötigt: **${outcome.requiredEnergy}**.`,
                })
              : pickText(locale, { en: 'PvE hunting is disabled.', ru: 'Охота отключена.', de: 'PvE-Jagd ist deaktiviert.' });
        await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
        return;
      }
      const embed = new EmbedBuilder()
        .setColor(outcome.won ? 0x10B981 : 0xEF4444)
        .setTitle(`${outcome.tier?.emoji ?? '⚔️'} ${outcome.tier?.label[locale] ?? 'Hunt'}`)
        .setDescription(buildHuntDescription(outcome, locale, emoji));
      const next = buildHuntMenuView(guild, interaction.user.id, settings);
      await interaction.update({ embeds: [embed], components: next.components }).catch(async () => {
        await interaction.reply({ embeds: [embed], components: next.components, flags: MessageFlags.Ephemeral });
      });
      return;
    }

    if (id === 'rpg_hub:shop' || id === 'rpg_hub:shop_tab:roles') {
      const view = buildShopMenuView(guild, interaction.user.id, settings, 'roles');
      if (id === 'rpg_hub:shop') {
        await interaction.reply({ ...view, flags: MessageFlags.Ephemeral });
      } else {
        await interaction.update(view).catch(() => {});
      }
      return;
    }

    if (id === 'rpg_hub:shop_tab:gear') {
      const view = buildShopMenuView(guild, interaction.user.id, settings, 'gear');
      await interaction.update(view).catch(() => {});
      return;
    }

    if (id === 'rpg_hub:inventory') {
      const view = buildInventoryMenuView(guild, interaction.user.id, settings);
      await interaction.reply({ ...view, flags: MessageFlags.Ephemeral });
      return;
    }

    if (id === 'rpg_hub:casino') {
      if (!settings.economyEnableCasino) {
        await interaction.reply({
          content: pickText(locale, { en: 'Casino is disabled on this server.', ru: 'Казино отключено на этом сервере.', de: 'Casino ist deaktiviert.' }),
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const wallet = getWallet(guild.id, interaction.user.id);
      const embed = buildCasinoMenu(wallet.balance, locale, emoji);
      const components = buildCasinoComponents(locale);
      await interaction.reply({ embeds: [embed], components, flags: MessageFlags.Ephemeral });
      return;
    }

    if (id === 'rpg_hub:leaderboard') {
      const view = await buildLeaderboardView(guild, settings);
      await interaction.reply({ ...view, flags: MessageFlags.Ephemeral });
      return;
    }

    if (id === 'rpg_hub:bank_dep_all') {
      const wallet = getWallet(guild.id, interaction.user.id);
      if (wallet.balance > 0) depositToBank(guild.id, interaction.user.id, wallet.balance);
      const view = buildWalletView(guild, interaction.user.id, interaction.user.username, interaction.user.displayAvatarURL(), settings);
      await interaction.update(view).catch(() => {});
      return;
    }

    if (id === 'rpg_hub:bank_wd_all') {
      const wallet = getWallet(guild.id, interaction.user.id);
      if (wallet.bank > 0) withdrawFromBank(guild.id, interaction.user.id, wallet.bank);
      const view = buildWalletView(guild, interaction.user.id, interaction.user.username, interaction.user.displayAvatarURL(), settings);
      await interaction.update(view).catch(() => {});
      return;
    }

    if (id === 'rpg_hub:bank_modal_open') {
      const modal = new ModalBuilder()
        .setCustomId('rpg_bank_modal')
        .setTitle(pickText(locale, { en: 'Bank Transfer', ru: 'Операция с банком', de: 'Banktransfer' }))
        .addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder()
              .setCustomId('mode')
              .setLabel(pickText(locale, { en: 'Mode (deposit / withdraw)', ru: 'Режим (deposit / withdraw)', de: 'Modus (deposit / withdraw)' }))
              .setValue('deposit')
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
          ),
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder()
              .setCustomId('amount')
              .setLabel(pickText(locale, { en: 'Amount', ru: 'Сумма', de: 'Betrag' }))
              .setPlaceholder('100')
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
          )
        );
      await interaction.showModal(modal);
      return;
    }
  }

  if (interaction.isStringSelectMenu()) {
    if (interaction.customId === 'rpg_shop_buy:roles') {
      const itemId = Number.parseInt(interaction.values[0] ?? '', 10);
      const res = purchaseItem(guild.id, interaction.user.id, itemId);
      if (!res.success || !res.item) {
        await interaction.reply({ content: `❌ ${res.error}`, flags: MessageFlags.Ephemeral });
        return;
      }
      if (res.item.roleId) {
        const member = await guild.members.fetch(interaction.user.id).catch(() => null);
        const role = guild.roles.cache.get(res.item.roleId);
        if (member && role) await member.roles.add(role, `Shop: ${res.item.name}`).catch(() => {});
      }
      const next = buildShopMenuView(guild, interaction.user.id, settings, 'roles');
      await interaction.update(next).catch(() => {});
      await interaction.followUp({
        content: `✅ ${pickText(locale, {
          en: `Bought **${res.item.name}** for **${res.item.price.toLocaleString()}** ${emoji}!`,
          ru: `Куплено: **${res.item.name}** за **${res.item.price.toLocaleString()}** ${emoji}!`,
          de: `Gekauft: **${res.item.name}** für **${res.item.price.toLocaleString()}** ${emoji}!`,
        })}`,
        flags: MessageFlags.Ephemeral,
      }).catch(() => {});
      return;
    }

    if (interaction.customId === 'rpg_shop_buy:gear') {
      const itemId = Number.parseInt(interaction.values[0] ?? '', 10);
      const res = purchaseItemDefinition(guild.id, interaction.user.id, itemId);
      if (!res.success || !res.item) {
        await interaction.reply({ content: `❌ ${res.error}`, flags: MessageFlags.Ephemeral });
        return;
      }
      const next = buildShopMenuView(guild, interaction.user.id, settings, 'gear');
      await interaction.update(next).catch(() => {});
      await interaction.followUp({
        content: `✅ ${pickText(locale, {
          en: `Bought **${res.item.name}** for **${res.item.price.toLocaleString()}** ${emoji}!`,
          ru: `Куплено: **${res.item.name}** за **${res.item.price.toLocaleString()}** ${emoji}!`,
          de: `Gekauft: **${res.item.name}** für **${res.item.price.toLocaleString()}** ${emoji}!`,
        })}`,
        flags: MessageFlags.Ephemeral,
      }).catch(() => {});
      return;
    }

    if (interaction.customId === 'rpg_inv_action') {
      const [action, rawId] = (interaction.values[0] ?? '').split(':');
      const itemId = Number.parseInt(rawId ?? '', 10);
      let ok = false;
      if (action === 'equip') ok = equipItem(guild.id, interaction.user.id, itemId).success;
      else if (action === 'unequip') ok = unequipItem(guild.id, interaction.user.id, itemId);
      else if (action === 'use') ok = await doUse(guild.id, interaction.user.id, itemId);

      const next = buildInventoryMenuView(guild, interaction.user.id, settings);
      await interaction.update(next).catch(() => {});
      if (!ok) {
        await interaction.followUp({
          content: pickText(locale, { en: '❌ Action failed.', ru: '❌ Не удалось выполнить действие.', de: '❌ Aktion fehlgeschlagen.' }),
          flags: MessageFlags.Ephemeral,
        }).catch(() => {});
      }
      return;
    }
  }

  if (interaction.isModalSubmit() && interaction.customId === 'rpg_bank_modal') {
    const mode = interaction.fields.getTextInputValue('mode').trim().toLowerCase();
    const amount = Number.parseInt(interaction.fields.getTextInputValue('amount').trim(), 10);
    if (!Number.isInteger(amount) || amount <= 0) {
      await interaction.reply({ content: '❌ Invalid amount.', flags: MessageFlags.Ephemeral });
      return;
    }
    const ok = mode.startsWith('w')
      ? withdrawFromBank(guild.id, interaction.user.id, amount)
      : depositToBank(guild.id, interaction.user.id, amount);
    if (!ok) {
      await interaction.reply({ content: '❌ Insufficient funds.', flags: MessageFlags.Ephemeral });
      return;
    }
    const view = buildWalletView(guild, interaction.user.id, interaction.user.username, interaction.user.displayAvatarURL(), settings);
    await interaction.reply({ ...view, flags: MessageFlags.Ephemeral });
  }
}
