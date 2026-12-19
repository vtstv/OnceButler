// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Interactive RPG v2 Event Handler
// Licensed under MIT License

import {
  ActionRowBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from 'discord.js';
import { getGuildSettings } from '../database/repositories/settingsRepo.js';
import { handleBossInteraction } from './rpgBossService.js';
import { createClan, donateToClan, joinClan, leaveClan, upgradeClan } from './rpgClansRepo.js';
import { adoptOrUpgradePet, selectRpgClass, type RpgClassKey, type RpgPetKey } from './rpgClassesPets.js';
import { salvageItem, upgradeItem } from './rpgCraftService.js';
import { getCurrencyEmoji, pickText, resolveEconomyLocale } from './rpgFormat.js';
import { buyMarketListing, cancelMarketListing, createMarketListing } from './rpgMarketRepo.js';
import { buildClansView, buildCraftView, buildHeroView, buildMarketView, buildQuestsView } from './rpgPanelsV2.js';
import { claimDailyQuest, type QuestKey } from './rpgQuestsService.js';

export async function handleRpgV2Interaction(
  interaction: ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction
): Promise<boolean> {
  if (!interaction.guild) return false;
  const guild = interaction.guild;
  const settings = getGuildSettings(guild.id);
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const id = interaction.customId;

  if (interaction.isButton()) {
    if (id.startsWith('rpg_boss:')) {
      await handleBossInteraction(interaction);
      return true;
    }
    if (id === 'rpg_v2:quests') {
      await interaction.reply({ ...buildQuestsView(guild, interaction.user.id, settings), flags: MessageFlags.Ephemeral });
      return true;
    }
    if (id === 'rpg_v2:craft') {
      await interaction.reply({ ...buildCraftView(guild, interaction.user.id, settings), flags: MessageFlags.Ephemeral });
      return true;
    }
    if (id === 'rpg_v2:market') {
      await interaction.reply({ ...buildMarketView(guild, interaction.user.id, settings), flags: MessageFlags.Ephemeral });
      return true;
    }
    if (id === 'rpg_v2:clans') {
      await interaction.reply({ ...buildClansView(guild, interaction.user.id, settings), flags: MessageFlags.Ephemeral });
      return true;
    }
    if (id === 'rpg_v2:hero') {
      await interaction.reply({ ...buildHeroView(guild, interaction.user.id, settings), flags: MessageFlags.Ephemeral });
      return true;
    }
    if (id.startsWith('rpg_quest:claim:')) {
      const questKey = id.split(':')[2] as QuestKey;
      const res = claimDailyQuest(guild.id, interaction.user.id, questKey);
      if (!res.ok) {
        await interaction.reply({ content: `❌ ${res.error}`, flags: MessageFlags.Ephemeral });
        return true;
      }
      await interaction.update(buildQuestsView(guild, interaction.user.id, settings)).catch(() => {});
      await interaction.followUp({ content: `🎁 +**${res.coins}** ${emoji} • +**${res.xp} XP** • +**${res.shards}** ✨`, flags: MessageFlags.Ephemeral }).catch(() => {});
      return true;
    }
    if (id === 'rpg_market:sell_modal') {
      const modal = new ModalBuilder()
        .setCustomId('rpg_market_sell_submit')
        .setTitle(pickText(locale, { en: 'List Item on Market', ru: 'Выставить лот', de: 'Angebot erstellen' }))
        .addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('item_id').setLabel('Item ID').setPlaceholder('1').setStyle(TextInputStyle.Short).setRequired(true)
          ),
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('price').setLabel(pickText(locale, { en: 'Price', ru: 'Цена', de: 'Preis' })).setPlaceholder('250').setStyle(TextInputStyle.Short).setRequired(true)
          )
        );
      await interaction.showModal(modal);
      return true;
    }
    if (id === 'rpg_clan:create_modal') {
      const modal = new ModalBuilder()
        .setCustomId('rpg_clan_create_submit')
        .setTitle(pickText(locale, { en: 'Create Clan', ru: 'Создать клан', de: 'Clan gründen' }))
        .addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('name').setLabel(pickText(locale, { en: 'Clan Name', ru: 'Название клана', de: 'Clanname' })).setMaxLength(32).setStyle(TextInputStyle.Short).setRequired(true)
          )
        );
      await interaction.showModal(modal);
      return true;
    }
    if (id === 'rpg_clan:donate_modal') {
      const modal = new ModalBuilder()
        .setCustomId('rpg_clan_donate_submit')
        .setTitle(pickText(locale, { en: 'Donate to Clan', ru: 'Взнос в казну', de: 'Spenden' }))
        .addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('amount').setLabel(pickText(locale, { en: 'Amount', ru: 'Сумма', de: 'Betrag' })).setPlaceholder('100').setStyle(TextInputStyle.Short).setRequired(true)
          )
        );
      await interaction.showModal(modal);
      return true;
    }
    if (id === 'rpg_clan:upgrade') {
      const res = upgradeClan(guild.id, interaction.user.id, settings);
      if (!res.ok) {
        await interaction.reply({ content: `❌ ${res.error}`, flags: MessageFlags.Ephemeral });
        return true;
      }
      await interaction.update(buildClansView(guild, interaction.user.id, settings)).catch(() => {});
      await interaction.followUp({ content: `⬆️ Clan Lv.${res.newLevel} (+${res.bonusPct}% hunt)!`, flags: MessageFlags.Ephemeral }).catch(() => {});
      return true;
    }
    if (id === 'rpg_clan:leave') {
      leaveClan(guild.id, interaction.user.id);
      await interaction.update(buildClansView(guild, interaction.user.id, settings)).catch(() => {});
      return true;
    }
  }

  if (interaction.isStringSelectMenu()) {
    if (id === 'rpg_craft:action') {
      const [act, rawItem] = (interaction.values[0] ?? '').split(':');
      const itemId = Number.parseInt(rawItem ?? '', 10);
      if (act === 'salvage') {
        const res = salvageItem(guild.id, interaction.user.id, itemId, settings);
        await interaction.update(buildCraftView(guild, interaction.user.id, settings)).catch(() => {});
        await interaction.followUp({
          content: res.ok ? `♻️ **${res.itemName}** → +**${res.coins}** ${emoji} • +**${res.shards}** ✨` : `❌ ${res.error}`,
          flags: MessageFlags.Ephemeral,
        }).catch(() => {});
      } else {
        const res = upgradeItem(guild.id, interaction.user.id, itemId, act === 'safe', settings);
        await interaction.update(buildCraftView(guild, interaction.user.id, settings)).catch(() => {});
        await interaction.followUp({
          content: res.ok
            ? res.succeeded
              ? `✅ **${res.itemName}** → **+${res.newLevel}**!`
              : `💔 Upgrade failed (**${res.itemName}** is now +${res.newLevel}).`
            : `❌ ${res.error}`,
          flags: MessageFlags.Ephemeral,
        }).catch(() => {});
      }
      return true;
    }
    if (id === 'rpg_market:buy') {
      const [act, rawId] = (interaction.values[0] ?? '').split(':');
      const listingId = Number.parseInt(rawId ?? '', 10);
      const res = act === 'cancel'
        ? cancelMarketListing(guild.id, listingId, interaction.user.id, false)
        : buyMarketListing(guild.id, interaction.user.id, listingId, settings);
      await interaction.update(buildMarketView(guild, interaction.user.id, settings)).catch(() => {});
      await interaction.followUp({
        content: res.ok ? (act === 'cancel' ? '✅ Listing cancelled.' : `✅ Bought for ${'price' in res ? res.price : ''} ${emoji}!`) : `❌ ${res.error}`,
        flags: MessageFlags.Ephemeral,
      }).catch(() => {});
      return true;
    }
    if (id === 'rpg_clan:join') {
      const clanId = Number.parseInt(interaction.values[0] ?? '', 10);
      const res = joinClan(guild.id, interaction.user.id, clanId, settings);
      await interaction.update(buildClansView(guild, interaction.user.id, settings)).catch(() => {});
      if (!res.ok) await interaction.followUp({ content: `❌ ${res.error}`, flags: MessageFlags.Ephemeral }).catch(() => {});
      return true;
    }
    if (id === 'rpg_class:select') {
      const res = selectRpgClass(guild.id, interaction.user.id, interaction.values[0] as RpgClassKey, settings);
      await interaction.update(buildHeroView(guild, interaction.user.id, settings)).catch(() => {});
      await interaction.followUp({
        content: res.ok ? `✅ Class updated!${res.cost ? ` (-${res.cost} ${emoji})` : ''}` : `❌ ${res.error}`,
        flags: MessageFlags.Ephemeral,
      }).catch(() => {});
      return true;
    }
    if (id === 'rpg_pet:select') {
      const res = adoptOrUpgradePet(guild.id, interaction.user.id, interaction.values[0] as RpgPetKey, settings);
      await interaction.update(buildHeroView(guild, interaction.user.id, settings)).catch(() => {});
      await interaction.followUp({
        content: res.ok ? `🐾 Pet ready (Lv.${res.level})!` : `❌ ${res.error}`,
        flags: MessageFlags.Ephemeral,
      }).catch(() => {});
      return true;
    }
  }

  if (interaction.isModalSubmit()) {
    if (id === 'rpg_market_sell_submit') {
      const itemId = Number.parseInt(interaction.fields.getTextInputValue('item_id').trim(), 10);
      const price = Number.parseInt(interaction.fields.getTextInputValue('price').trim(), 10);
      const res = createMarketListing(guild.id, interaction.user.id, itemId, price, settings);
      await interaction.reply({
        content: res.ok ? `✅ Listing #${res.listingId} created!` : `❌ ${res.error}`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (id === 'rpg_clan_create_submit') {
      const name = interaction.fields.getTextInputValue('name');
      const res = createClan(guild.id, interaction.user.id, name, settings);
      await interaction.reply({
        content: res.ok ? `🏰 Clan **${name.trim()}** founded!` : `❌ ${res.error}`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (id === 'rpg_clan_donate_submit') {
      const amount = Number.parseInt(interaction.fields.getTextInputValue('amount').trim(), 10);
      const res = donateToClan(guild.id, interaction.user.id, amount);
      await interaction.reply({
        content: res.ok ? `💰 Donated! Treasury: **${res.treasury?.toLocaleString()}** ${emoji}` : `❌ ${res.error}`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
  }
  return false;
}
