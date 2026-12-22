// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Discord Market Sell Item Picker View
// Licensed under MIT License

import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  type Guild,
} from 'discord.js';
import { getInventory, getItemDefinition } from '../database/repositories/inventoryRepo.js';
import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import { RARITY_EMOJI, TYPE_EMOJI, getStatPreview } from '../bot/commands/inventory/types.js';
import { getCurrencyEmoji, getPlainCurrencyLabel, localizeRpgItemName, resolveEconomyLocale, tRpg } from './rpgFormat.js';
import { getRpgItemEmojiString, getRpgItemSelectEmoji, stripLeadingEmoji } from './rpgItemEmojis.js';
import { countUserActiveMarketListings } from './rpgMarketRepo.js';

const SELL_PAGE_SIZE = 25;

export function buildMarketSellView(
  guild: Guild,
  userId: string,
  settings: GuildSettings,
  page = 0
) {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const plainCurrency = getPlainCurrencyLabel(settings);
  const maxListings = Math.max(1, settings.economyMarketMaxListings ?? 5);
  const activeCount = countUserActiveMarketListings(guild.id, userId);
  const feePct = Math.round(Math.max(0, settings.economyTransferFee ?? 0) * 100);
  const ttlHours = Math.max(1, settings.economyMarketTtlHours ?? 72);

  const backRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('rpg_market:back')
      .setLabel(tRpg(locale, 'rpg.panel.marketSellBackBtn'))
      .setEmoji('◀️')
      .setStyle(ButtonStyle.Secondary)
  );

  if (activeCount >= maxListings) {
    const embed = new EmbedBuilder()
      .setColor(0xF59E0B)
      .setTitle(tRpg(locale, 'rpg.panel.marketSellTitle'))
      .setDescription(tRpg(locale, 'rpg.panel.marketSellLimitReached', { max: maxListings }));
    return { embeds: [embed], components: [backRow] };
  }

  const sellable = getInventory(guild.id, userId)
    .filter((entry) => entry.quantity > 0 && (!entry.equipped || entry.quantity > 1))
    .map((entry) => ({ entry, def: getItemDefinition(entry.itemId) }))
    .filter((x): x is { entry: typeof x.entry; def: NonNullable<typeof x.def> } => Boolean(x.def));

  if (sellable.length === 0) {
    const embed = new EmbedBuilder()
      .setColor(0x0EA5E9)
      .setTitle(tRpg(locale, 'rpg.panel.marketSellTitle'))
      .setDescription(tRpg(locale, 'rpg.panel.marketSellEmpty'));
    return { embeds: [embed], components: [backRow] };
  }

  const totalPages = Math.max(1, Math.ceil(sellable.length / SELL_PAGE_SIZE));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const slice = sellable.slice(safePage * SELL_PAGE_SIZE, (safePage + 1) * SELL_PAGE_SIZE);

  const previewLines = slice.slice(0, 15).map(({ entry, def }) => {
    const icon = getRpgItemEmojiString(def.name, TYPE_EMOJI[def.type] ?? '📦');
    const cleanName = stripLeadingEmoji(localizeRpgItemName(def.name, locale));
    const up = entry.upgradeLevel > 0 && def.type !== 'potion' ? ` **+${entry.upgradeLevel}**` : '';
    const qty = entry.quantity > 1 ? ` ×${entry.quantity}` : '';
    const stats = getStatPreview(def, entry.upgradeLevel);
    return `${RARITY_EMOJI[def.rarity] ?? '⚪'} ${icon} **${cleanName}**${up}${qty}${stats ? ` ${stats}` : ''}`;
  });

  const hint = tRpg(locale, 'rpg.panel.marketSellHint', {
    active: activeCount,
    max: maxListings,
    fee: feePct,
    ttl: ttlHours,
  });

  const embed = new EmbedBuilder()
    .setColor(0x10B981)
    .setTitle(tRpg(locale, 'rpg.panel.marketSellTitle'))
    .setDescription(`${hint}\n\n${previewLines.join('\n')}${slice.length > 15 ? '\n…' : ''}`);

  const select = new StringSelectMenuBuilder()
    .setCustomId('rpg_market:sell_pick')
    .setPlaceholder(tRpg(locale, 'rpg.panel.marketSellPlaceholder'))
    .addOptions(
      slice.map(({ entry, def }) => {
        const cleanName = stripLeadingEmoji(localizeRpgItemName(def.name, locale));
        const up = entry.upgradeLevel > 0 && def.type !== 'potion' ? ` +${entry.upgradeLevel}` : '';
        const qty = entry.quantity > 1 ? ` ×${entry.quantity}` : '';
        const stats = getStatPreview(def, entry.upgradeLevel);
        const shopHint = tRpg(locale, 'rpg.panel.marketSellShopPrice', {
          price: def.price.toLocaleString(),
          emoji: plainCurrency,
        });
        const desc = [def.rarity, stats, shopHint].filter(Boolean).join(' • ');
        return new StringSelectMenuOptionBuilder()
          .setLabel(`${cleanName.slice(0, 72)}${up}${qty}`.slice(0, 100))
          .setValue(`inv:${entry.id}:${def.id}`)
          .setEmoji(getRpgItemSelectEmoji(def.name, TYPE_EMOJI[def.type] ?? '📦'))
          .setDescription(desc.slice(0, 100));
      })
    );

  const components: Array<ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>> = [
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select),
  ];

  const navRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('rpg_market:back')
      .setLabel(tRpg(locale, 'rpg.panel.marketSellBackBtn'))
      .setEmoji('◀️')
      .setStyle(ButtonStyle.Secondary)
  );
  if (totalPages > 1) {
    navRow.addComponents(
      new ButtonBuilder()
        .setCustomId(`rpg_market:sell_page:${Math.max(0, safePage - 1)}`)
        .setLabel('◀️')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(safePage === 0),
      new ButtonBuilder()
        .setCustomId('rpg_market:sell_page_info')
        .setLabel(`${safePage + 1} / ${totalPages}`)
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(true),
      new ButtonBuilder()
        .setCustomId(`rpg_market:sell_page:${Math.min(totalPages - 1, safePage + 1)}`)
        .setLabel('▶️')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(safePage >= totalPages - 1)
    );
  }
  components.push(navRow);

  // Unused emoji check guard — keep embed footer concise with wallet currency symbol if helpful
  void emoji;
  return { embeds: [embed], components };
}
