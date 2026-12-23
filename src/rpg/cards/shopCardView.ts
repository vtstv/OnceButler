// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Shop PNG Card View (Native 560px, 1.5x Retina, 5/page)
// Licensed under MIT License

import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  type Guild,
} from 'discord.js';
import { getShopItems, getWallet } from '../../database/repositories/economyRepo.js';
import { getShopItemDefinitions } from '../../database/repositories/inventoryRepo.js';
import type { GuildSettings } from '../../database/repositories/settingsRepo.js';
import { TYPE_EMOJI } from '../../bot/commands/inventory/types.js';
import { localizeRpgItemName, resolveEconomyLocale, tRpg } from '../rpgFormat.js';
import { getRpgItemSelectEmoji, stripLeadingEmoji } from '../rpgItemEmojis.js';
import { renderSvgToPng } from './cardRenderer.js';
import {
  CARD_THEME,
  clipText,
  escapeXml,
  getRarityStyle,
  stripMarkdownAndEmoji,
  svgDefs,
  svgIcon,
} from './cardTheme.js';
import type { CardNotice } from './forgeCardView.js';

export type ShopCardTab = 'weapons' | 'armor' | 'jewelry' | 'potions' | 'roles';

const SHOP_CARD_PAGE_SIZE = 5;

const SHOP_TAB_TYPES: Record<Exclude<ShopCardTab, 'roles'>, string[]> = {
  weapons: ['weapon', 'offhand'],
  armor: ['head', 'armor', 'gloves', 'boots'],
  jewelry: ['amulet', 'ring', 'accessory'],
  potions: ['potion'],
};

function formatShopStats(def: {
  attackBonus: number;
  defenseBonus: number;
  healthBonus: number;
  critChanceBonus: number;
  energyRestore: number;
  moodRestore: number;
}): string {
  const parts: string[] = [];
  if (def.attackBonus > 0) parts.push(`ATK+${def.attackBonus}`);
  if (def.defenseBonus > 0) parts.push(`DEF+${def.defenseBonus}`);
  if (def.healthBonus > 0) parts.push(`HP+${def.healthBonus}`);
  if (def.critChanceBonus > 0) parts.push(`CRIT+${def.critChanceBonus}%`);
  if (def.energyRestore > 0) parts.push(`Energy +${def.energyRestore}`);
  if (def.moodRestore > 0) parts.push(`Mood +${def.moodRestore}`);
  return parts.join('  ');
}

function tabLabelKey(tab: ShopCardTab): string {
  switch (tab) {
    case 'weapons': return 'rpg.shop.tabWeapons';
    case 'armor': return 'rpg.shop.tabArmor';
    case 'jewelry': return 'rpg.shop.tabJewelry';
    case 'potions': return 'rpg.shop.tabPotions';
    case 'roles': return 'rpg.shop.tabRoles';
  }
}

export async function buildShopCardView(
  guild: Guild,
  userId: string,
  settings: GuildSettings,
  tab: ShopCardTab,
  page = 0,
  notice?: CardNotice
) {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const wallet = getWallet(guild.id, userId);

  const components: Array<ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>> = [];
  components.push(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId('rpg_hub:shop_tab:weapons').setLabel(tRpg(locale, 'rpg.shop.tabWeapons')).setEmoji('⚔️').setStyle(tab === 'weapons' ? ButtonStyle.Primary : ButtonStyle.Secondary).setDisabled(!settings.economyEnableRpg),
      new ButtonBuilder().setCustomId('rpg_hub:shop_tab:armor').setLabel(tRpg(locale, 'rpg.shop.tabArmor')).setEmoji('🛡️').setStyle(tab === 'armor' ? ButtonStyle.Primary : ButtonStyle.Secondary).setDisabled(!settings.economyEnableRpg),
      new ButtonBuilder().setCustomId('rpg_hub:shop_tab:jewelry').setLabel(tRpg(locale, 'rpg.shop.tabJewelry')).setEmoji('💍').setStyle(tab === 'jewelry' ? ButtonStyle.Primary : ButtonStyle.Secondary).setDisabled(!settings.economyEnableRpg),
      new ButtonBuilder().setCustomId('rpg_hub:shop_tab:potions').setLabel(tRpg(locale, 'rpg.shop.tabPotions')).setEmoji('🧪').setStyle(tab === 'potions' ? ButtonStyle.Primary : ButtonStyle.Secondary).setDisabled(!settings.economyEnableRpg),
      new ButtonBuilder().setCustomId('rpg_hub:shop_tab:roles').setLabel(tRpg(locale, 'rpg.shop.tabRoles')).setEmoji('👑').setStyle(tab === 'roles' ? ButtonStyle.Primary : ButtonStyle.Secondary)
    )
  );

  interface DisplayRow {
    name: string;
    icon: string;
    rarity: string;
    rarityLabel: string;
    price: number;
    meta: string;
    extraTag?: string;
  }

  let rows: DisplayRow[] = [];
  let totalCount = 0;
  let totalPages = 1;
  let safePage = 0;

  if (tab === 'roles') {
    const items = getShopItems(guild.id, true);
    totalCount = items.length;
    totalPages = Math.max(1, Math.ceil(items.length / SHOP_CARD_PAGE_SIZE));
    safePage = Math.max(0, Math.min(totalPages - 1, page));
    const slice = items.slice(safePage * SHOP_CARD_PAGE_SIZE, (safePage + 1) * SHOP_CARD_PAGE_SIZE);

    rows = slice.map(i => ({
      name: clipText(stripLeadingEmoji(i.name), 26),
      icon: 'crown',
      rarity: 'legendary',
      rarityLabel: tRpg(locale, 'rpg.card.roleReward').toUpperCase(),
      price: i.price,
      meta: clipText(stripMarkdownAndEmoji(i.description || tRpg(locale, 'rpg.shop.itemFallback')), 40),
      extraTag: i.stock === -1 ? tRpg(locale, 'rpg.card.stockInf') : tRpg(locale, 'rpg.card.stockLeft', { n: i.stock }),
    }));

    if (slice.length > 0) {
      components.push(
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId(`rpg_shop_buy:roles:${safePage}`)
            .setPlaceholder(tRpg(locale, 'rpg.shop.rolesPlaceholder'))
            .addOptions(
              slice.map(i =>
                new StringSelectMenuOptionBuilder()
                  .setLabel(`${stripLeadingEmoji(i.name).slice(0, 70)} — ${i.price}`)
                  .setValue(String(i.id))
                  .setDescription((i.description || (i.roleId ? tRpg(locale, 'rpg.shop.roleReward') : tRpg(locale, 'rpg.shop.itemFallback'))).slice(0, 80))
              )
            )
        )
      );
    }
  } else {
    const allowed = new Set(SHOP_TAB_TYPES[tab]);
    const allGear = getShopItemDefinitions(guild.id).filter(i => i.enabled && allowed.has(i.type));
    totalCount = allGear.length;
    totalPages = Math.max(1, Math.ceil(allGear.length / SHOP_CARD_PAGE_SIZE));
    safePage = Math.max(0, Math.min(totalPages - 1, page));
    const slice = allGear.slice(safePage * SHOP_CARD_PAGE_SIZE, (safePage + 1) * SHOP_CARD_PAGE_SIZE);

    rows = slice.map(i => ({
      name: clipText(stripLeadingEmoji(localizeRpgItemName(i.name, locale)), 25),
      icon: i.type,
      rarity: i.rarity,
      rarityLabel: tRpg(locale, `rpg.card.rarity.${i.rarity}`).toUpperCase(),
      price: i.price,
      meta: formatShopStats(i) || stripMarkdownAndEmoji(i.description || ''),
    }));

    if (slice.length > 0) {
      components.push(
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId(`rpg_shop_buy:${tab}:${safePage}`)
            .setPlaceholder(tRpg(locale, 'rpg.shop.gearPlaceholder'))
            .addOptions(
              slice.map(i => {
                const cleanName = stripLeadingEmoji(localizeRpgItemName(i.name, locale));
                const stats = formatShopStats(i);
                return new StringSelectMenuOptionBuilder()
                  .setLabel(`${cleanName.slice(0, 68)} — ${i.price.toLocaleString()}`)
                  .setValue(String(i.id))
                  .setEmoji(getRpgItemSelectEmoji(i.name, TYPE_EMOJI[i.type] ?? '📦'))
                  .setDescription(`${tRpg(locale, `rpg.card.rarity.${i.rarity}`)}${stats ? ` • ${stats}` : ''}`.slice(0, 90));
              })
            )
        )
      );
    }
  }

  if (totalPages > 1) {
    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`rpg_hub:shop_page:${tab}:${Math.max(0, safePage - 1)}`)
          .setLabel('◀')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(safePage <= 0),
        new ButtonBuilder()
          .setCustomId(`rpg_hub:shop_page_indicator:${tab}:${safePage}`)
          .setLabel(`${safePage + 1} / ${totalPages}`)
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(true),
        new ButtonBuilder()
          .setCustomId(`rpg_hub:shop_page:${tab}:${Math.min(totalPages - 1, safePage + 1)}`)
          .setLabel('▶')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(safePage >= totalPages - 1)
      )
    );
  }

  const width = 560;
  const padX = 18;
  const innerW = width - padX * 2;
  const headerH = 64;
  const noticeH = notice ? 38 : 0;
  const rowH = 58;
  const rowGap = 7;
  const listH = rows.length > 0 ? rows.length * (rowH + rowGap) - rowGap : 78;
  const footerH = 28;
  const height = headerH + noticeH + 10 + listH + 10 + footerH;

  const title = stripMarkdownAndEmoji(tRpg(locale, 'rpg.card.shopTitle'));
  const catLabel = stripMarkdownAndEmoji(tRpg(locale, tabLabelKey(tab)));
  const shownLabel = totalPages > 1
    ? `${safePage + 1}/${totalPages}  •  ${tRpg(locale, 'rpg.card.itemsShown', { shown: rows.length, total: totalCount })}`
    : tRpg(locale, 'rpg.card.itemsShown', { shown: rows.length, total: totalCount });

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    svgDefs(),
    `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="15" fill="url(#bgGrad)" stroke="${CARD_THEME.borderGold}" stroke-width="1.5" />`,
    `<rect x="2" y="2" width="${width - 4}" height="60" rx="14" fill="url(#headerGlow)" />`,
    `<rect x="${padX}" y="14" width="36" height="36" rx="10" fill="${CARD_THEME.arcaneBg}" stroke="#5b3fa0" stroke-width="1.2" />`,
    svgIcon('coin', padX + 8, 22, CARD_THEME.arcane, 20),
    `<text x="${padX + 46}" y="33" font-family="Inter" font-size="20" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(title)}</text>`,
    `<text x="${padX + 46}" y="49" font-family="Inter" font-size="11.5" font-weight="700" fill="${CARD_THEME.arcane}">${escapeXml(catLabel.toUpperCase())}</text>`,
  ];

  const coinsTxt = wallet.balance.toLocaleString();
  const pillW = Math.max(80, 36 + coinsTxt.length * 8.8);
  const pillX = width - padX - pillW;
  parts.push(
    `<rect x="${pillX}" y="16" width="${pillW}" height="32" rx="16" fill="${CARD_THEME.surface}" stroke="${CARD_THEME.borderGold}" stroke-width="1.2" />`,
    svgIcon('coin', pillX + 10, 24, CARD_THEME.ember, 16),
    `<text x="${pillX + 30}" y="37" font-family="Inter" font-size="13.5" font-weight="700" fill="${CARD_THEME.emberGlow}">${escapeXml(coinsTxt)}</text>`,
    `<line x1="${padX}" y1="61" x2="${width - padX}" y2="61" stroke="${CARD_THEME.border}" stroke-width="1" />`
  );

  let curY = headerH + 6;
  if (notice) {
    const tone = notice.tone === 'success'
      ? { bg: CARD_THEME.verdantBg, border: '#1f6e52', fg: CARD_THEME.verdant, icon: 'check' }
      : notice.tone === 'warn'
        ? { bg: CARD_THEME.amberBg, border: '#8a6016', fg: CARD_THEME.amber, icon: 'bolt' }
        : { bg: CARD_THEME.bloodBg, border: '#7f2428', fg: CARD_THEME.blood, icon: 'lock' };
    parts.push(
      `<rect x="${padX}" y="${curY}" width="${innerW}" height="30" rx="8" fill="${tone.bg}" stroke="${tone.border}" stroke-width="1" />`,
      svgIcon(tone.icon, padX + 9, curY + 7, tone.fg, 16),
      `<text x="${padX + 31}" y="${curY + 20}" font-family="Inter" font-size="12" font-weight="700" fill="${tone.fg}">${escapeXml(clipText(stripMarkdownAndEmoji(notice.text), 58))}</text>`
    );
    curY += noticeH;
  } else {
    curY += 4;
  }

  if (rows.length === 0) {
    const emptyMsg = stripMarkdownAndEmoji(tRpg(locale, tab === 'roles' ? 'rpg.shop.rolesEmpty' : 'rpg.shop.gearEmpty'));
    parts.push(
      `<rect x="${padX}" y="${curY}" width="${innerW}" height="72" rx="11" fill="${CARD_THEME.surface}" stroke="${CARD_THEME.border}" stroke-width="1" />`,
      `<text x="${width / 2}" y="${curY + 41}" text-anchor="middle" font-family="Inter" font-size="14" font-weight="700" fill="${CARD_THEME.muted}">${escapeXml(emptyMsg)}</text>`
    );
  } else {
    for (const row of rows) {
      const r = getRarityStyle(row.rarity);
      const canAfford = wallet.balance >= row.price;
      const rightX = width - padX - 12;
      const leftX = padX + 60;

      parts.push(
        `<rect x="${padX}" y="${curY}" width="${innerW}" height="${rowH}" rx="11" fill="${CARD_THEME.surface}" stroke="${CARD_THEME.border}" stroke-width="1" />`,
        `<rect x="${padX}" y="${curY + 8}" width="4" height="${rowH - 16}" rx="2" fill="${r.accent}" />`,
        `<rect x="${padX + 12}" y="${curY + 10}" width="38" height="38" rx="10" fill="${r.bg}" stroke="${r.border}" stroke-width="1" />`,
        svgIcon(row.icon, padX + 21, curY + 19, r.text, 20),
        `<text x="${leftX}" y="${curY + 25}" font-family="Inter" font-size="15" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(row.name)}</text>`,
        `<text x="${leftX}" y="${curY + 44}" font-family="Inter" font-size="10.5" font-weight="700" fill="${r.text}">${escapeXml(row.rarityLabel)}</text>`
      );

      if (row.meta) {
        const metaX = leftX + Math.round(row.rarityLabel.length * 7.2) + 10;
        parts.push(
          `<text x="${metaX}" y="${curY + 44}" font-family="Inter" font-size="12" font-weight="700" fill="${CARD_THEME.ash}">${escapeXml(`•  ${clipText(row.meta, 32)}`)}</text>`
        );
      }

      // Price pill on right
      const priceTxt = row.price.toLocaleString();
      const pW = Math.max(68, 34 + priceTxt.length * 8.4);
      const pX = rightX - pW;
      parts.push(
        `<rect x="${pX}" y="${curY + 13}" width="${pW}" height="28" rx="14" fill="${canAfford ? CARD_THEME.amberBg : '#1a1d28'}" stroke="${canAfford ? CARD_THEME.borderGold : '#34394c'}" stroke-width="1" />`,
        svgIcon(canAfford ? 'coin' : 'lock', pX + 9, curY + 20, canAfford ? CARD_THEME.ember : CARD_THEME.muted, 14),
        `<text x="${pX + 28}" y="${curY + 31.5}" font-family="Inter" font-size="12.5" font-weight="700" fill="${canAfford ? CARD_THEME.emberGlow : CARD_THEME.muted}">${escapeXml(priceTxt)}</text>`
      );
      if (row.extraTag) {
        parts.push(
          `<text x="${rightX}" y="${curY + 52}" text-anchor="end" font-family="Inter" font-size="9.5" font-weight="400" fill="${CARD_THEME.muted}">${escapeXml(row.extraTag)}</text>`
        );
      }

      curY += rowH + rowGap;
    }
  }

  parts.push(
    `<text x="${padX}" y="${height - 11}" font-family="Inter" font-size="10.5" font-weight="400" fill="${CARD_THEME.muted}">${escapeXml(shownLabel)}</text>`,
    `<text x="${width - padX}" y="${height - 11}" text-anchor="end" font-family="Inter" font-size="10.5" font-weight="700" fill="${CARD_THEME.borderGold}">OnceButler RPG</text>`,
    `</svg>`
  );

  const rendered = await renderSvgToPng(parts.join('\n'), `shop:${guild.id}:${tab}`, 840);
  const file = new AttachmentBuilder(rendered.buffer, { name: 'shop.png' });

  return {
    content: '',
    embeds: [],
    files: [file],
    attachments: [] as [],
    components,
  };
}
