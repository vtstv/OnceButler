// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Inventory View Builder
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
import {
  getInventory,
  getItemDefinition,
  getCombatStats,
  scaleCritStat,
  scaleItemStat,
  ItemDefinition,
} from '../../../../database/repositories/inventoryRepo.js';
import { ViewData, ViewState, RARITY_COLORS, RARITY_EMOJI, TYPE_EMOJI, getStatPreview } from '../types.js';
import { localizeRpgItemName } from '../../../../rpg/rpgFormat.js';
import { getRpgItemEmojiString, getRpgItemSelectEmoji, stripLeadingEmoji } from '../../../../rpg/rpgItemEmojis.js';

export function buildInventoryView(
  guildId: string, 
  userId: string, 
  locale: Locale,
  state: ViewState
): ViewData {
  const inventory = getInventory(guildId, userId);
  const stats = getCombatStats(guildId, userId);

  const itemDetails = inventory.map(inv => {
    const itemDef = getItemDefinition(inv.itemId);
    if (!itemDef) return null;
    return { ...inv, definition: itemDef };
  }).filter(Boolean) as Array<{ definition: ItemDefinition; quantity: number; equipped: boolean; itemId: number; upgradeLevel: number }>;

  const filteredItems = state.category === 'all' 
    ? itemDetails 
    : itemDetails.filter(i => i.definition.type === state.category);

  const equippedItems = filteredItems.filter(i => i.equipped);
  const unequippedItems = filteredItems.filter(i => !i.equipped);

  let description = '';

  if (equippedItems.length > 0) {
    description += `**${t(locale, 'inventory.equipped')}**\n`;
    description += equippedItems.map(item => {
      const emoji = RARITY_EMOJI[item.definition.rarity];
      const icon = getRpgItemEmojiString(item.definition.name, TYPE_EMOJI[item.definition.type] ?? '📦');
      const cleanName = stripLeadingEmoji(localizeRpgItemName(item.definition.name, locale));
      const up = item.upgradeLevel > 0 && item.definition.type !== 'potion' ? ` **+${item.upgradeLevel}**` : '';
      return `${emoji} ${icon} **${cleanName}**${up} ${getStatPreview(item.definition, item.upgradeLevel)}`;
    }).join('\n');
    description += '\n\n';
  }

  if (unequippedItems.length > 0) {
    description += `**${t(locale, 'inventory.backpack')}**\n`;
    description += unequippedItems.map(item => {
      const emoji = RARITY_EMOJI[item.definition.rarity];
      const icon = getRpgItemEmojiString(item.definition.name, TYPE_EMOJI[item.definition.type] ?? '📦');
      const cleanName = stripLeadingEmoji(localizeRpgItemName(item.definition.name, locale));
      const up = item.upgradeLevel > 0 && item.definition.type !== 'potion' ? ` **+${item.upgradeLevel}**` : '';
      const qty = item.quantity > 1 ? ` ×${item.quantity}` : '';
      const preview = item.upgradeLevel > 0 && item.definition.type !== 'potion' ? ` ${getStatPreview(item.definition, item.upgradeLevel)}` : '';
      return `${emoji} ${icon} ${cleanName}${up}${qty}${preview}`;
    }).join('\n');
  }

  if (description === '') {
    description = t(locale, 'inventory.empty');
  }

  const embed = new EmbedBuilder()
    .setTitle(`🎒 ${t(locale, 'inventory.title')}`)
    .setDescription(description)
    .setColor(0x5865F2)
    .addFields(
      { name: '⚔️ Attack', value: `+${stats.attackBonus}`, inline: true },
      { name: '🛡️ Defense', value: `+${stats.defenseBonus}`, inline: true },
      { name: '❤️ Health', value: `+${stats.healthBonus}`, inline: true },
      { name: '💥 Crit', value: `+${stats.critChanceBonus}%`, inline: true },
    );

  const components: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[] = [];

  const categorySelect = new StringSelectMenuBuilder()
    .setCustomId('inv_category')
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

  if (filteredItems.length > 0) {
    const itemOptions = filteredItems.slice(0, 25).map(item => {
      const equipped = item.equipped ? ' [E]' : '';
      const qty = item.quantity > 1 ? ` ×${item.quantity}` : '';
      const cleanName = stripLeadingEmoji(localizeRpgItemName(item.definition.name, locale));
      const up = item.upgradeLevel > 0 && item.definition.type !== 'potion' ? ` +${item.upgradeLevel}` : '';
      return new StringSelectMenuOptionBuilder()
        .setLabel(`${cleanName.slice(0, 62)}${up}${equipped}${qty}`.slice(0, 100))
        .setValue(`item:${item.itemId}`)
        .setDescription(`${item.definition.rarity} ${getStatPreview(item.definition, item.upgradeLevel)}`.trim().slice(0, 100))
        .setEmoji(getRpgItemSelectEmoji(item.definition.name, TYPE_EMOJI[item.definition.type] ?? '📦'));
    });

    const itemSelect = new StringSelectMenuBuilder()
      .setCustomId('inv_item')
      .setPlaceholder(t(locale, 'inventory.selectItem'))
      .addOptions(itemOptions);
    components.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(itemSelect));
  }

  const navRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('mode_inventory').setLabel(t(locale, 'inventory.viewInventoryBtn')).setStyle(ButtonStyle.Primary).setDisabled(true),
    new ButtonBuilder().setCustomId('mode_shop').setLabel(t(locale, 'inventory.viewShopBtn')).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('mode_stats').setLabel(t(locale, 'inventory.viewStatsBtn')).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('refresh').setLabel(t(locale, 'inventory.refreshBtn')).setStyle(ButtonStyle.Secondary),
  );
  components.push(navRow);

  return { embeds: [embed], components };
}

export function buildInventoryItemDetail(
  guildId: string,
  userId: string,
  locale: Locale,
  state: ViewState
): ViewData {
  const inventory = getInventory(guildId, userId);
  const invItem = inventory.find(i => i.itemId === state.selectedItemId);
  const itemDef = state.selectedItemId ? getItemDefinition(state.selectedItemId) : null;

  if (!invItem || !itemDef) {
    return buildInventoryView(guildId, userId, locale, { ...state, selectedItemId: null });
  }

  const cleanName = stripLeadingEmoji(localizeRpgItemName(itemDef.name, locale));
  const lv = itemDef.type === 'potion' ? 0 : Math.max(0, invItem.upgradeLevel ?? 0);
  const upTitle = lv > 0 ? ` +${lv}` : '';
  const detailFields = [
    { name: 'Type', value: `${TYPE_EMOJI[itemDef.type]} ${itemDef.type}`, inline: true },
    { name: 'Rarity', value: itemDef.rarity, inline: true },
    { name: 'Quantity', value: invItem.quantity.toString(), inline: true },
  ];
  if (lv > 0) {
    detailFields.push({ name: `⚒️ ${t(locale, 'rpg.inv.upgradeLevel')}`, value: `+${lv}`, inline: true });
  }
  const embed = new EmbedBuilder()
    .setTitle(`${RARITY_EMOJI[itemDef.rarity]} ${cleanName}${upTitle}`)
    .setDescription(`${getRpgItemEmojiString(itemDef.name, TYPE_EMOJI[itemDef.type] ?? '📦')} ${itemDef.description}`)
    .setColor(RARITY_COLORS[itemDef.rarity])
    .addFields(detailFields);

  const statsFields = [];
  if (itemDef.attackBonus > 0) statsFields.push({ name: '⚔️ Attack', value: `+${scaleItemStat(itemDef.attackBonus, lv)}`, inline: true });
  if (itemDef.defenseBonus > 0) statsFields.push({ name: '🛡️ Defense', value: `+${scaleItemStat(itemDef.defenseBonus, lv)}`, inline: true });
  if (itemDef.healthBonus > 0) statsFields.push({ name: '❤️ Health', value: `+${scaleItemStat(itemDef.healthBonus, lv)}`, inline: true });
  if (itemDef.critChanceBonus > 0) statsFields.push({ name: '💥 Crit', value: `+${scaleCritStat(itemDef.critChanceBonus, lv)}%`, inline: true });
  if (itemDef.energyRestore > 0) statsFields.push({ name: '⚡ Energy', value: `+${itemDef.energyRestore}`, inline: true });
  if (itemDef.moodRestore > 0) statsFields.push({ name: '😊 Mood', value: `+${itemDef.moodRestore}`, inline: true });
  
  if (statsFields.length > 0) {
    embed.addFields(statsFields);
  }

  if (invItem.equipped) {
    embed.setFooter({ text: '✅ Currently equipped' });
  }

  const components: ActionRowBuilder<ButtonBuilder>[] = [];
  const actionRow = new ActionRowBuilder<ButtonBuilder>();

  if (itemDef.type === 'potion') {
    actionRow.addComponents(
      new ButtonBuilder()
        .setCustomId(`use:${itemDef.id}`)
        .setLabel(t(locale, 'inventory.useBtn'))
        .setStyle(ButtonStyle.Success)
        .setEmoji('🧪')
    );
  } else {
    if (invItem.equipped) {
      actionRow.addComponents(
        new ButtonBuilder()
          .setCustomId(`unequip:${itemDef.id}`)
          .setLabel(t(locale, 'inventory.unequipBtn'))
          .setStyle(ButtonStyle.Danger)
          .setEmoji('📤')
      );
    } else {
      actionRow.addComponents(
        new ButtonBuilder()
          .setCustomId(`equip:${itemDef.id}`)
          .setLabel(t(locale, 'inventory.equipBtn'))
          .setStyle(ButtonStyle.Success)
          .setEmoji('📥')
      );
    }
  }

  actionRow.addComponents(
    new ButtonBuilder()
      .setCustomId('back')
      .setLabel(t(locale, 'inventory.backBtn'))
      .setStyle(ButtonStyle.Secondary)
  );

  components.push(actionRow);

  return { embeds: [embed], components };
}
