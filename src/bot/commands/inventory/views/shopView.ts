// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Shop View Builder
// Licensed under MIT License

import {
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  ButtonBuilder,
  ButtonStyle,
} from 'discord.js';
import { t, Locale } from '../../../../utils/i18n.js';
import { getWallet } from '../../../../database/repositories/economyRepo.js';
import { getGuildSettings } from '../../../../database/repositories/settingsRepo.js';
import { getCurrencyEmoji, getPlainCurrencyLabel, localizeRpgItemName } from '../../../../rpg/rpgFormat.js';
import { getRpgItemEmojiString, getRpgItemSelectEmoji, stripLeadingEmoji } from '../../../../rpg/rpgItemEmojis.js';
import {
  getShopItemDefinitions,
  getItemDefinition,
  ItemDefinition,
} from '../../../../database/repositories/inventoryRepo.js';
import { ViewData, ViewState, RARITY_COLORS, RARITY_EMOJI, TYPE_EMOJI, getStatPreview } from '../types.js';

export function buildShopView(
  guildId: string,
  userId: string,
  locale: Locale,
  state: ViewState
): ViewData {
  const CURRENCY_EMOJI = getCurrencyEmoji(getGuildSettings(guildId));
  const items = getShopItemDefinitions(guildId);
  const itemDef = state.selectedItemId ? getItemDefinition(state.selectedItemId) : null;
  const wallet = getWallet(guildId, userId);

  const filteredItems = state.category === 'all'
    ? items
    : items.filter(i => i.type === state.category);

  const PAGE_SIZE = 10;
  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const safePage = Math.max(0, Math.min(totalPages - 1, state.page || 0));
  const pageItems = filteredItems.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const formatItem = (item: ItemDefinition) => {
    const emoji = RARITY_EMOJI[item.rarity];
    const icon = getRpgItemEmojiString(item.name, TYPE_EMOJI[item.type] ?? '📦');
    const cleanName = stripLeadingEmoji(localizeRpgItemName(item.name, locale));
    const lock = wallet.balance >= item.price ? '' : ' 🔒';
    return `${emoji} ${icon} **${cleanName}** — ${item.price.toLocaleString()} ${CURRENCY_EMOJI}${lock}\n   ${getStatPreview(item)}`;
  };

  let description = `💰 **${t(locale, 'inventory.yourBalance')}:** ${wallet.balance.toLocaleString()} ${CURRENCY_EMOJI}\n\n`;

  if (filteredItems.length === 0) {
    description += t(locale, 'inventory.noItems');
  } else {
    description += pageItems.map(formatItem).join('\n');
  }

  const embed = new EmbedBuilder()
    .setTitle(`🏪 ${t(locale, 'inventory.shop')}`)
    .setDescription(description)
    .setColor(0x9B59B6);

  if (totalPages > 1) {
    embed.setFooter({ text: `${safePage + 1} / ${totalPages} (${filteredItems.length})` });
  }

  const components: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[] = [];

  const quickCatRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('shop_cat:all').setLabel(t(locale, 'inventory.allCategories')).setEmoji('📦').setStyle(state.category === 'all' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('shop_cat:weapon').setLabel(t(locale, 'inventory.weapons')).setEmoji('⚔️').setStyle(state.category === 'weapon' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('shop_cat:armor').setLabel(t(locale, 'inventory.armor')).setEmoji('🦺').setStyle(state.category === 'armor' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('shop_cat:ring').setLabel(t(locale, 'inventory.rings')).setEmoji('💍').setStyle(state.category === 'ring' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('shop_cat:potion').setLabel(t(locale, 'inventory.potions')).setEmoji('🧪').setStyle(state.category === 'potion' ? ButtonStyle.Primary : ButtonStyle.Secondary),
  );
  components.push(quickCatRow);

  const categorySelect = new StringSelectMenuBuilder()
    .setCustomId('shop_category')
    .setPlaceholder(t(locale, 'inventory.selectCategory'))
    .addOptions(
      new StringSelectMenuOptionBuilder().setLabel(t(locale, 'inventory.allCategories')).setValue('category:all').setEmoji('📦').setDefault(state.category === 'all'),
      new StringSelectMenuOptionBuilder().setLabel(t(locale, 'inventory.weapons')).setValue('category:weapon').setEmoji('⚔️').setDefault(state.category === 'weapon'),
      new StringSelectMenuOptionBuilder().setLabel(t(locale, 'inventory.offhands')).setValue('category:offhand').setEmoji('🛡️').setDefault(state.category === 'offhand'),
      new StringSelectMenuOptionBuilder().setLabel(t(locale, 'inventory.heads')).setValue('category:head').setEmoji('👑').setDefault(state.category === 'head'),
      new StringSelectMenuOptionBuilder().setLabel(t(locale, 'inventory.armor')).setValue('category:armor').setEmoji('🦺').setDefault(state.category === 'armor'),
      new StringSelectMenuOptionBuilder().setLabel(t(locale, 'inventory.gloves')).setValue('category:gloves').setEmoji('🧤').setDefault(state.category === 'gloves'),
      new StringSelectMenuOptionBuilder().setLabel(t(locale, 'inventory.boots')).setValue('category:boots').setEmoji('👢').setDefault(state.category === 'boots'),
      new StringSelectMenuOptionBuilder().setLabel(t(locale, 'inventory.amulets')).setValue('category:amulet').setEmoji('📿').setDefault(state.category === 'amulet'),
      new StringSelectMenuOptionBuilder().setLabel(t(locale, 'inventory.rings')).setValue('category:ring').setEmoji('💍').setDefault(state.category === 'ring'),
      new StringSelectMenuOptionBuilder().setLabel(t(locale, 'inventory.potions')).setValue('category:potion').setEmoji('🧪').setDefault(state.category === 'potion'),
    );
  components.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(categorySelect));

  if (pageItems.length > 0) {
    const itemOptions = pageItems.map(item => {
      const lock = wallet.balance >= item.price ? '' : ' 🔒';
      const cleanName = stripLeadingEmoji(localizeRpgItemName(item.name, locale));
      return new StringSelectMenuOptionBuilder()
        .setLabel(`${cleanName.slice(0, 68)} — ${item.price.toLocaleString()}${lock}`)
        .setValue(`item:${item.id}`)
        .setDescription(`${item.rarity} ${getStatPreview(item)}`.trim().slice(0, 80))
        .setEmoji(getRpgItemSelectEmoji(item.name, TYPE_EMOJI[item.type] ?? '📦'));
    });

    const itemSelect = new StringSelectMenuBuilder()
      .setCustomId('shop_item')
      .setPlaceholder(t(locale, 'inventory.selectItem'))
      .addOptions(itemOptions);
    components.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(itemSelect));
  }

  if (totalPages > 1) {
    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`shop_page:${Math.max(0, safePage - 1)}`).setLabel('◀️').setStyle(ButtonStyle.Secondary).setDisabled(safePage <= 0),
        new ButtonBuilder().setCustomId('shop_page_info').setLabel(`${safePage + 1} / ${totalPages}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
        new ButtonBuilder().setCustomId(`shop_page:${Math.min(totalPages - 1, safePage + 1)}`).setLabel('▶️').setStyle(ButtonStyle.Secondary).setDisabled(safePage >= totalPages - 1),
      )
    );
  }

  const navRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('mode_inventory').setLabel(t(locale, 'inventory.viewInventoryBtn')).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('mode_shop').setLabel(t(locale, 'inventory.viewShopBtn')).setStyle(ButtonStyle.Primary).setDisabled(true),
    new ButtonBuilder().setCustomId('mode_stats').setLabel(t(locale, 'inventory.viewStatsBtn')).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('refresh').setLabel(t(locale, 'inventory.refreshBtn')).setStyle(ButtonStyle.Secondary),
  );
  components.push(navRow);

  return { embeds: [embed], components };
}

export function buildShopItemDetail(
  guildId: string,
  userId: string,
  locale: Locale,
  state: ViewState
): ViewData {
  const settings = getGuildSettings(guildId);
  const CURRENCY_EMOJI = getCurrencyEmoji(settings);
  const PLAIN_CURRENCY = getPlainCurrencyLabel(settings);
  const itemDef = state.selectedItemId ? getItemDefinition(state.selectedItemId) : null;
  const wallet = getWallet(guildId, userId);

  if (!itemDef) {
    return buildShopView(guildId, userId, locale, { ...state, selectedItemId: null });
  }

  const canAfford = wallet.balance >= itemDef.price;

  const cleanName = stripLeadingEmoji(localizeRpgItemName(itemDef.name, locale));
  const embed = new EmbedBuilder()
    .setTitle(`${RARITY_EMOJI[itemDef.rarity]} ${cleanName}`)
    .setDescription(`${getRpgItemEmojiString(itemDef.name, TYPE_EMOJI[itemDef.type] ?? '📦')} ${itemDef.description}`)
    .setColor(RARITY_COLORS[itemDef.rarity])
    .addFields(
      { name: 'Type', value: `${TYPE_EMOJI[itemDef.type]} ${itemDef.type}`, inline: true },
      { name: 'Rarity', value: itemDef.rarity, inline: true },
      { name: t(locale, 'inventory.price'), value: `${itemDef.price.toLocaleString()} ${CURRENCY_EMOJI}`, inline: true },
      { name: t(locale, 'inventory.yourBalance'), value: `${wallet.balance.toLocaleString()} ${CURRENCY_EMOJI}`, inline: true },
    );

  const statsFields = [];
  if (itemDef.attackBonus > 0) statsFields.push({ name: '⚔️ Attack', value: `+${itemDef.attackBonus}`, inline: true });
  if (itemDef.defenseBonus > 0) statsFields.push({ name: '🛡️ Defense', value: `+${itemDef.defenseBonus}`, inline: true });
  if (itemDef.healthBonus > 0) statsFields.push({ name: '❤️ Health', value: `+${itemDef.healthBonus}`, inline: true });
  if (itemDef.critChanceBonus > 0) statsFields.push({ name: '💥 Crit', value: `+${itemDef.critChanceBonus}%`, inline: true });
  if (itemDef.energyRestore > 0) statsFields.push({ name: '⚡ Energy', value: `+${itemDef.energyRestore}`, inline: true });
  if (itemDef.moodRestore > 0) statsFields.push({ name: '😊 Mood', value: `+${itemDef.moodRestore}`, inline: true });
  
  if (statsFields.length > 0) {
    embed.addFields(statsFields);
  }

  if (!canAfford) {
    embed.setFooter({ text: `❌ ${t(locale, 'inventory.need')} ${(itemDef.price - wallet.balance).toLocaleString()} ${PLAIN_CURRENCY} more` });
  }

  const components: ActionRowBuilder<ButtonBuilder>[] = [];
  const actionRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`buy:${itemDef.id}`)
      .setLabel(`${t(locale, 'inventory.buyBtn')} (${itemDef.price.toLocaleString()} ${PLAIN_CURRENCY})`)
      .setStyle(ButtonStyle.Success)
      .setEmoji('🛒')
      .setDisabled(!canAfford),
    new ButtonBuilder()
      .setCustomId('back')
      .setLabel(t(locale, 'inventory.backBtn'))
      .setStyle(ButtonStyle.Secondary)
  );
  components.push(actionRow);

  return { embeds: [embed], components };
}
