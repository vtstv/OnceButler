// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Forge PNG Card View (Native Discord 560px Layout, 1.5x Retina)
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
import { getWallet } from '../../database/repositories/economyRepo.js';
import { getInventory, getItemDefinition, scaleCritStat, scaleItemStat } from '../../database/repositories/inventoryRepo.js';
import type { GuildSettings } from '../../database/repositories/settingsRepo.js';
import { getUpgradeCoinCost } from '../rpgCraftService.js';
import { getPlainCurrencyLabel, localizeRpgItemName, resolveEconomyLocale, tRpg } from '../rpgFormat.js';
import { getRpgItemSelectEmoji, getRpgItemSlug, stripLeadingEmoji } from '../rpgItemEmojis.js';
import { renderSvgToPng } from './cardRenderer.js';
import {
  CARD_THEME,
  clipText,
  escapeXml,
  getRarityStyle,
  stripMarkdownAndEmoji,
  svgDefs,
  svgIcon,
  svgItemRelicIcon,
} from './cardTheme.js';

export interface CardNotice {
  tone: 'success' | 'warn' | 'error';
  text: string;
}

const FORGE_PAGE_SIZE = 5;

function formatCurrentStats(
  def: { attackBonus: number; defenseBonus: number; healthBonus: number; critChanceBonus: number },
  level: number
): string {
  const parts: string[] = [];
  if (def.attackBonus) parts.push(`ATK+${scaleItemStat(def.attackBonus, level)}`);
  if (def.defenseBonus) parts.push(`DEF+${scaleItemStat(def.defenseBonus, level)}`);
  if (def.healthBonus) parts.push(`HP+${scaleItemStat(def.healthBonus, level)}`);
  if (def.critChanceBonus) parts.push(`CRIT+${scaleCritStat(def.critChanceBonus, level)}%`);
  return parts.join('  ');
}

function formatDeltaStats(
  def: { attackBonus: number; defenseBonus: number; healthBonus: number; critChanceBonus: number },
  curLv: number
): string {
  const nextLv = curLv + 1;
  const parts: string[] = [];
  if (def.attackBonus) parts.push(`ATK ${scaleItemStat(def.attackBonus, curLv)}→${scaleItemStat(def.attackBonus, nextLv)}`);
  if (def.defenseBonus) parts.push(`DEF ${scaleItemStat(def.defenseBonus, curLv)}→${scaleItemStat(def.defenseBonus, nextLv)}`);
  if (def.healthBonus) parts.push(`HP ${scaleItemStat(def.healthBonus, curLv)}→${scaleItemStat(def.healthBonus, nextLv)}`);
  if (def.critChanceBonus) parts.push(`CRIT ${scaleCritStat(def.critChanceBonus, curLv)}%→${scaleCritStat(def.critChanceBonus, nextLv)}%`);
  return parts.join(', ');
}

function rateColor(rate: number): { grad: string; text: string } {
  if (rate >= 65) return { grad: 'url(#rateGood)', text: CARD_THEME.verdant };
  if (rate >= 45) return { grad: 'url(#rateMid)', text: CARD_THEME.amber };
  return { grad: 'url(#rateLow)', text: CARD_THEME.blood };
}

export async function buildCraftCardView(
  guild: Guild,
  userId: string,
  settings: GuildSettings,
  notice?: CardNotice,
  page = 0
) {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const plainCurrency = getPlainCurrencyLabel(settings);
  const w = getWallet(guild.id, userId);
  const rawInv = getInventory(guild.id, userId);
  const inv = rawInv
    .map(entry => ({ entry, def: getItemDefinition(entry.itemId) }))
    .filter((x): x is { entry: typeof rawInv[number]; def: NonNullable<typeof x.def> } => Boolean(x.def));

  const maxLv = Math.min(10, Math.max(1, settings.economyUpgradeMaxLevel ?? 5));
  const baseCost = Math.max(10, settings.economyUpgradeBaseCost ?? 75);
  const baseRate = Math.min(100, Math.max(10, settings.economyUpgradeSuccessRate ?? 75));

  const totalPages = Math.max(1, Math.ceil(inv.length / FORGE_PAGE_SIZE));
  const safePage = Math.min(Math.max(0, page), totalPages - 1);
  const items = inv.slice(safePage * FORGE_PAGE_SIZE, (safePage + 1) * FORGE_PAGE_SIZE);

  // Logical 560px width matches Discord's ~550px desktop inline box 1:1.
  // Rendered at 1.5x (840px) so text stays razor-sharp AND large without height clamping.
  const width = 560;
  const padX = 18;
  const innerW = width - padX * 2;
  const headerH = 66;
  const noticeH = notice ? 40 : 0;
  const rowH = 68;
  const rowGap = 7;
  const listH = items.length > 0 ? items.length * (rowH + rowGap) - rowGap : 82;
  const footerH = 30;
  const height = headerH + noticeH + 10 + listH + 10 + footerH;

  const title = stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.forgeTitle')).split(':')[0].trim();
  const equippedLabel = tRpg(locale, 'rpg.card.equipped').toUpperCase();
  const consumableLabel = tRpg(locale, 'rpg.card.consumable');
  const safeLabel = tRpg(locale, 'rpg.card.safeLabel');
  const shownLabel = totalPages > 1
    ? `${safePage + 1}/${totalPages}  •  ${tRpg(locale, 'rpg.card.itemsShown', { shown: items.length, total: inv.length })}`
    : tRpg(locale, 'rpg.card.itemsShown', { shown: items.length, total: inv.length });

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    svgDefs(),
    `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="15" fill="url(#bgGrad)" stroke="${CARD_THEME.borderGold}" stroke-width="1.5" />`,
    `<rect x="2" y="2" width="${width - 4}" height="62" rx="14" fill="url(#headerGlow)" />`,
    `<rect x="${padX}" y="15" width="38" height="38" rx="10" fill="${CARD_THEME.amberBg}" stroke="${CARD_THEME.borderGold}" stroke-width="1.2" />`,
    svgIcon('anvil', padX + 8, 23, CARD_THEME.emberGlow, 22),
    `<text x="${padX + 48}" y="35" font-family="Inter" font-size="20" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(clipText(title, 18))}</text>`,
    `<text x="${padX + 48}" y="51" font-family="Inter" font-size="11" font-weight="400" fill="${CARD_THEME.ash}">${escapeXml(`+15% ATK/DEF/HP • +1% CRIT  •  MAX +${maxLv}`)}</text>`
  );

  // Header resource pills (right-aligned)
  const shardsText = String(w.shards.toLocaleString());
  const coinsText = String(w.balance.toLocaleString());
  const pillShardW = Math.max(66, 36 + shardsText.length * 8.5);
  const pillCoinW = Math.max(76, 36 + coinsText.length * 8.8);
  const pillShardX = width - padX - pillShardW;
  const pillCoinX = pillShardX - 8 - pillCoinW;

  parts.push(
    `<rect x="${pillCoinX}" y="18" width="${pillCoinW}" height="32" rx="16" fill="${CARD_THEME.surface}" stroke="${CARD_THEME.borderGold}" stroke-width="1.2" />`,
    svgIcon('coin', pillCoinX + 10, 26, CARD_THEME.ember, 16),
    `<text x="${pillCoinX + 30}" y="39" font-family="Inter" font-size="13.5" font-weight="700" fill="${CARD_THEME.emberGlow}">${escapeXml(coinsText)}</text>`,
    `<rect x="${pillShardX}" y="18" width="${pillShardW}" height="32" rx="16" fill="${CARD_THEME.surface}" stroke="#5b3fa0" stroke-width="1.2" />`,
    svgIcon('shard', pillShardX + 10, 26, CARD_THEME.arcane, 16),
    `<text x="${pillShardX + 30}" y="39" font-family="Inter" font-size="13.5" font-weight="700" fill="${CARD_THEME.arcane}">${escapeXml(shardsText)}</text>`,
    `<line x1="${padX}" y1="63" x2="${width - padX}" y2="63" stroke="${CARD_THEME.border}" stroke-width="1" />`
  );

  let curY = headerH + 6;
  if (notice) {
    const tone = notice.tone === 'success'
      ? { bg: CARD_THEME.verdantBg, border: '#1f6e52', fg: CARD_THEME.verdant, icon: 'check' }
      : notice.tone === 'warn'
        ? { bg: CARD_THEME.amberBg, border: '#8a6016', fg: CARD_THEME.amber, icon: 'bolt' }
        : { bg: CARD_THEME.bloodBg, border: '#7f2428', fg: CARD_THEME.blood, icon: 'lock' };
    parts.push(
      `<rect x="${padX}" y="${curY}" width="${innerW}" height="32" rx="9" fill="${tone.bg}" stroke="${tone.border}" stroke-width="1" />`,
      svgIcon(tone.icon, padX + 10, curY + 8, tone.fg, 16),
      `<text x="${padX + 32}" y="${curY + 21}" font-family="Inter" font-size="12.5" font-weight="700" fill="${tone.fg}">${escapeXml(clipText(stripMarkdownAndEmoji(notice.text), 58))}</text>`
    );
    curY += noticeH;
  } else {
    curY += 4;
  }

  if (items.length === 0) {
    parts.push(
      `<rect x="${padX}" y="${curY}" width="${innerW}" height="76" rx="11" fill="${CARD_THEME.surface}" stroke="${CARD_THEME.border}" stroke-width="1" />`,
      `<text x="${width / 2}" y="${curY + 44}" text-anchor="middle" font-family="Inter" font-size="15" font-weight="700" fill="${CARD_THEME.muted}">${escapeXml(stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.invEmpty')))}</text>`
    );
    curY += 82;
  } else {
    for (const { entry, def } of items) {
      const r = getRarityStyle(def.rarity);
      const cleanName = clipText(stripLeadingEmoji(localizeRpgItemName(def.name, locale)), 23);
      const rarityLabel = tRpg(locale, `rpg.card.rarity.${def.rarity}`).toUpperCase();

      parts.push(
        `<rect x="${padX}" y="${curY}" width="${innerW}" height="${rowH}" rx="11" fill="${CARD_THEME.surface}" stroke="${CARD_THEME.border}" stroke-width="1" />`,
        `<rect x="${padX}" y="${curY + 8}" width="4" height="${rowH - 16}" rx="2" fill="${r.accent}" />`,
        `<rect x="${padX + 12}" y="${curY + 13}" width="42" height="42" rx="10" fill="${r.bg}" stroke="${r.border}" stroke-width="1" />`,
        svgItemRelicIcon(getRpgItemSlug(def.name), padX + 17, curY + 18, 32) ?? svgIcon(def.type, padX + 22, curY + 23, r.text, 22)
      );

      const leftX = padX + 64;
      const rightX = width - padX - 12;

      // Line 1: Name + badges | Right: % bar (or MAX)
      parts.push(
        `<text x="${leftX}" y="${curY + 23}" font-family="Inter" font-size="15" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(cleanName)}</text>`
      );

      let badgeX = leftX + Math.min(220, Math.round(cleanName.length * 9.3) + 12);
      if (entry.upgradeLevel > 0 && def.type !== 'potion') {
        const upTxt = `+${entry.upgradeLevel}`;
        const bw = upTxt.length * 8 + 12;
        parts.push(
          `<rect x="${badgeX}" y="${curY + 9}" width="${bw}" height="18" rx="5" fill="${CARD_THEME.amberBg}" stroke="${CARD_THEME.borderGold}" stroke-width="1" />`,
          `<text x="${badgeX + bw / 2}" y="${curY + 22}" text-anchor="middle" font-family="Inter" font-size="11" font-weight="700" fill="${CARD_THEME.emberGlow}">${upTxt}</text>`
        );
        badgeX += bw + 5;
      }
      if (entry.quantity > 1) {
        const qTxt = `×${entry.quantity}`;
        const qw = qTxt.length * 7.5 + 10;
        parts.push(
          `<rect x="${badgeX}" y="${curY + 9}" width="${qw}" height="18" rx="5" fill="${CARD_THEME.surfaceRaised}" stroke="${CARD_THEME.border}" stroke-width="1" />`,
          `<text x="${badgeX + qw / 2}" y="${curY + 22}" text-anchor="middle" font-family="Inter" font-size="10.5" font-weight="700" fill="${CARD_THEME.ash}">${qTxt}</text>`
        );
        badgeX += qw + 5;
      }
      if (entry.equipped && badgeX < rightX - 150) {
        const ew = Math.max(50, equippedLabel.length * 6.5 + 12);
        parts.push(
          `<rect x="${badgeX}" y="${curY + 9}" width="${ew}" height="18" rx="5" fill="${CARD_THEME.verdantBg}" stroke="#1f6e52" stroke-width="1" />`,
          `<text x="${badgeX + ew / 2}" y="${curY + 22}" text-anchor="middle" font-family="Inter" font-size="9.5" font-weight="700" fill="${CARD_THEME.verdant}">${escapeXml(equippedLabel)}</text>`
        );
      }

      const curStats = def.type !== 'potion' ? formatCurrentStats(def, entry.upgradeLevel) : '';
      const canUpgrade = def.type !== 'potion' && entry.upgradeLevel < maxLv;

      // Line 2: Rarity + current stats
      if (def.type === 'potion') {
        parts.push(
          `<text x="${leftX}" y="${curY + 46}" font-family="Inter" font-size="11.5" font-weight="700" fill="${r.text}">${escapeXml(rarityLabel)}</text>`,
          `<text x="${leftX + Math.round(rarityLabel.length * 7.7) + 12}" y="${curY + 46}" font-family="Inter" font-size="12" font-weight="400" fill="${CARD_THEME.muted}">${escapeXml(`•  ${consumableLabel}`)}</text>`
        );
      } else {
        parts.push(
          `<text x="${leftX}" y="${curY + 41}" font-family="Inter" font-size="11" font-weight="700" fill="${r.text}">${escapeXml(rarityLabel)}</text>`,
          `<text x="${leftX + Math.round(rarityLabel.length * 7.6) + 12}" y="${curY + 41}" font-family="Inter" font-size="12" font-weight="700" fill="${CARD_THEME.ash}">${escapeXml(curStats ? `•  ${curStats}` : '')}</text>`
        );
        // Line 3: upgrade delta arrow or MAX
        if (canUpgrade) {
          const delta = clipText(formatDeltaStats(def, entry.upgradeLevel), 44);
          parts.push(
            `<text x="${leftX}" y="${curY + 58}" font-family="Inter" font-size="11.5" font-weight="700" fill="${CARD_THEME.verdant}">${escapeXml(`→ +${entry.upgradeLevel + 1}: ${delta}`)}</text>`
          );
        } else {
          parts.push(
            `<text x="${leftX}" y="${curY + 58}" font-family="Inter" font-size="11.5" font-weight="700" fill="${CARD_THEME.ember}">MAX</text>`
          );
        }
      }

      // Right column: rate bar + coins + shards + safe
      if (canUpgrade) {
        const nextLv = entry.upgradeLevel + 1;
        const coins = getUpgradeCoinCost(baseCost, entry.upgradeLevel, def.rarity);
        const shards = nextLv * 2;
        const safeShards = shards + 3;
        const rate = Math.max(20, baseRate - entry.upgradeLevel * 8);
        const rc = rateColor(rate);
        const barW = 72;
        const barX = rightX - barW;
        const fillW = Math.max(6, Math.round((barW * rate) / 100));

        parts.push(
          `<text x="${barX - 7}" y="${curY + 23}" text-anchor="end" font-family="Inter" font-size="13" font-weight="700" fill="${rc.text}">${rate}%</text>`,
          `<rect x="${barX}" y="${curY + 14}" width="${barW}" height="8" rx="4" fill="${CARD_THEME.surfaceRaised}" />`,
          `<rect x="${barX}" y="${curY + 14}" width="${fillW}" height="8" rx="4" fill="${rc.grad}" />`,
          svgIcon('coin', rightX - 96, curY + 30, CARD_THEME.ember, 14),
          `<text x="${rightX - 79}" y="${curY + 41.5}" font-family="Inter" font-size="12" font-weight="700" fill="${CARD_THEME.emberGlow}">${coins}</text>`,
          svgIcon('shard', rightX - 36, curY + 30, CARD_THEME.arcane, 14),
          `<text x="${rightX - 19}" y="${curY + 41.5}" font-family="Inter" font-size="12" font-weight="700" fill="${CARD_THEME.arcane}">${shards}</text>`,
          `<text x="${rightX}" y="${curY + 58}" text-anchor="end" font-family="Inter" font-size="10.5" font-weight="400" fill="${CARD_THEME.muted}">${escapeXml(`${safeLabel}: ${safeShards}`)}</text>`
        );
      } else if (def.type !== 'potion') {
        parts.push(
          `<rect x="${rightX - 58}" y="${curY + 23}" width="58" height="22" rx="11" fill="${CARD_THEME.amberBg}" stroke="${CARD_THEME.borderGold}" stroke-width="1" />`,
          `<text x="${rightX - 29}" y="${curY + 38}" text-anchor="middle" font-family="Inter" font-size="11.5" font-weight="700" fill="${CARD_THEME.emberGlow}">MAX</text>`
        );
      }

      curY += rowH + rowGap;
    }
  }

  parts.push(
    `<text x="${padX}" y="${height - 12}" font-family="Inter" font-size="11" font-weight="400" fill="${CARD_THEME.muted}">${escapeXml(shownLabel)}</text>`,
    `<text x="${width - padX}" y="${height - 12}" text-anchor="end" font-family="Inter" font-size="11" font-weight="700" fill="${CARD_THEME.borderGold}">OnceButler RPG</text>`,
    `</svg>`
  );

  // Render at 1.5x (840px wide) — crisp Retina while staying ~60-90KB and fast.
  const rendered = await renderSvgToPng(parts.join('\n'), `forge:${guild.id}`, 840);
  const file = new AttachmentBuilder(rendered.buffer, { name: 'forge.png' });

  const components: Array<ActionRowBuilder<StringSelectMenuBuilder | ButtonBuilder>> = [];
  if (items.length > 0) {
    const options: StringSelectMenuOptionBuilder[] = [];
    for (const { entry, def } of items) {
      const localName = stripLeadingEmoji(localizeRpgItemName(def.name, locale));
      const itemEmoji = getRpgItemSelectEmoji(def.name);
      if (def.type !== 'potion' && entry.upgradeLevel < maxLv) {
        const nextLv = entry.upgradeLevel + 1;
        const coins = getUpgradeCoinCost(baseCost, entry.upgradeLevel, def.rarity);
        const shards = nextLv * 2;
        const safeShards = shards + 3;
        const rate = Math.max(20, baseRate - entry.upgradeLevel * 8);
        const delta = formatDeltaStats(def, entry.upgradeLevel);
        options.push(
          new StringSelectMenuOptionBuilder()
            .setLabel(stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.upgradeOpt', { name: localName.slice(0, 48), level: nextLv })).slice(0, 100))
            .setValue(`upgrade:${def.id}:${safePage}:${entry.id}`)
            .setEmoji(itemEmoji)
            .setDescription(stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.upgradeDesc', { coins, emoji: plainCurrency, shards, rate, delta })).slice(0, 100))
        );
        options.push(
          new StringSelectMenuOptionBuilder()
            .setLabel(stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.safeUpgradeOpt', { name: localName.slice(0, 43), level: nextLv })).slice(0, 100))
            .setValue(`safe:${def.id}:${safePage}:${entry.id}`)
            .setEmoji('🛡️')
            .setDescription(stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.safeUpgradeDesc', { coins, emoji: plainCurrency, shards: safeShards, rate, delta })).slice(0, 100))
        );
      }
      if (!entry.equipped || entry.quantity > 1) {
        options.push(
          new StringSelectMenuOptionBuilder()
            .setLabel(stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.salvageOpt', { name: localName.slice(0, 52) })).slice(0, 100))
            .setValue(`salvage:${def.id}:${safePage}:${entry.id}`)
            .setEmoji('♻️')
            .setDescription(stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.salvageDesc')).slice(0, 100))
        );
      }
    }
    if (options.length > 0) {
      components.push(
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId('rpg_craft:action')
            .setPlaceholder(tRpg(locale, 'rpg.panel.forgePlaceholder'))
            .addOptions(options.slice(0, 25))
        )
      );
    }
  }

  if (totalPages > 1) {
    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`rpg_craft:page:${safePage - 1}`)
          .setLabel('◀')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(safePage <= 0),
        new ButtonBuilder()
          .setCustomId('rpg_craft:page_info')
          .setLabel(`${safePage + 1} / ${totalPages}`)
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(true),
        new ButtonBuilder()
          .setCustomId(`rpg_craft:page:${safePage + 1}`)
          .setLabel('▶')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(safePage >= totalPages - 1)
      )
    );
  }

  return {
    content: '',
    embeds: [],
    files: [file],
    attachments: [] as [],
    components,
  };
}
