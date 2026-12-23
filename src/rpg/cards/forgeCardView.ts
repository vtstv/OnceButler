// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Forge PNG Card View (Experimental Feature Flag)
// Licensed under MIT License

import {
  ActionRowBuilder,
  AttachmentBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  type Guild,
} from 'discord.js';
import { getWallet } from '../../database/repositories/economyRepo.js';
import { getInventory, getItemDefinition, scaleCritStat, scaleItemStat } from '../../database/repositories/inventoryRepo.js';
import type { GuildSettings } from '../../database/repositories/settingsRepo.js';
import { getUpgradeCoinCost } from '../rpgCraftService.js';
import { getPlainCurrencyLabel, localizeRpgItemName, resolveEconomyLocale, tRpg } from '../rpgFormat.js';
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

export interface CardNotice {
  tone: 'success' | 'warn' | 'error';
  text: string;
}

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
  notice?: CardNotice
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
  const items = inv.slice(0, 15);

  const width = 920;
  const padX = 28;
  const innerW = width - padX * 2;
  const headerH = 92;
  const noticeH = notice ? 46 : 0;
  const rowH = 62;
  const rowGap = 8;
  const listH = items.length > 0 ? items.length * (rowH + rowGap) - rowGap : 96;
  const footerH = 40;
  const height = headerH + noticeH + 14 + listH + 18 + footerH;

  const title = stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.forgeTitle'));
  const rules = clipText(stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.forgeRules')), 96);
  const equippedLabel = tRpg(locale, 'rpg.card.equipped');
  const consumableLabel = tRpg(locale, 'rpg.card.consumable');
  const safeLabel = tRpg(locale, 'rpg.card.safeLabel');
  const shownLabel = tRpg(locale, 'rpg.card.itemsShown', { shown: items.length, total: inv.length });

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    svgDefs(),
    `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="18" fill="url(#bgGrad)" stroke="${CARD_THEME.borderGold}" stroke-width="1.5" />`,
    `<rect x="2" y="2" width="${width - 4}" height="86" rx="16" fill="url(#headerGlow)" />`,
    // Header icon tile
    `<rect x="${padX}" y="22" width="46" height="46" rx="12" fill="${CARD_THEME.amberBg}" stroke="${CARD_THEME.borderGold}" stroke-width="1.2" />`,
    svgIcon('anvil', padX + 11, 33, CARD_THEME.emberGlow, 24),
    `<text x="${padX + 60}" y="43" font-family="Inter" font-size="21" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(clipText(title, 34))}</text>`,
    `<text x="${padX + 60}" y="63" font-family="Inter" font-size="12" font-weight="400" fill="${CARD_THEME.ash}">${escapeXml(rules)}</text>`
  );

  // Header pills (right-aligned)
  const maxText = `+${maxLv}`;
  const shardsText = String(w.shards.toLocaleString());
  const coinsText = String(w.balance.toLocaleString());
  const pillMaxW = 74;
  const pillShardW = Math.max(82, 42 + shardsText.length * 8.5);
  const pillCoinW = Math.max(92, 42 + coinsText.length * 8.5);
  const pillMaxX = width - padX - pillMaxW;
  const pillShardX = pillMaxX - 10 - pillShardW;
  const pillCoinX = pillShardX - 10 - pillCoinW;

  // Coins pill
  parts.push(
    `<rect x="${pillCoinX}" y="26" width="${pillCoinW}" height="36" rx="18" fill="${CARD_THEME.surface}" stroke="${CARD_THEME.borderGold}" stroke-width="1.2" />`,
    svgIcon('coin', pillCoinX + 12, 35, CARD_THEME.ember, 18),
    `<text x="${pillCoinX + 36}" y="49" font-family="Inter" font-size="14" font-weight="700" fill="${CARD_THEME.emberGlow}">${escapeXml(coinsText)}</text>`,
    // Shards pill
    `<rect x="${pillShardX}" y="26" width="${pillShardW}" height="36" rx="18" fill="${CARD_THEME.surface}" stroke="#5b3fa0" stroke-width="1.2" />`,
    svgIcon('shard', pillShardX + 12, 35, CARD_THEME.arcane, 18),
    `<text x="${pillShardX + 36}" y="49" font-family="Inter" font-size="14" font-weight="700" fill="${CARD_THEME.arcane}">${escapeXml(shardsText)}</text>`,
    // Max level pill
    `<rect x="${pillMaxX}" y="26" width="${pillMaxW}" height="36" rx="18" fill="${CARD_THEME.surface}" stroke="#275978" stroke-width="1.2" />`,
    `<text x="${pillMaxX + pillMaxW / 2}" y="49" text-anchor="middle" font-family="Inter" font-size="13" font-weight="700" fill="${CARD_THEME.sky}">${escapeXml(`MAX ${maxText}`)}</text>`,
    `<line x1="${padX}" y1="86" x2="${width - padX}" y2="86" stroke="${CARD_THEME.border}" stroke-width="1" />`
  );

  let curY = headerH + 6;
  if (notice) {
    const tone = notice.tone === 'success'
      ? { bg: CARD_THEME.verdantBg, border: '#1f6e52', fg: CARD_THEME.verdant, icon: 'check' }
      : notice.tone === 'warn'
        ? { bg: CARD_THEME.amberBg, border: '#8a6016', fg: CARD_THEME.amber, icon: 'bolt' }
        : { bg: CARD_THEME.bloodBg, border: '#7f2428', fg: CARD_THEME.blood, icon: 'lock' };
    parts.push(
      `<rect x="${padX}" y="${curY}" width="${innerW}" height="36" rx="10" fill="${tone.bg}" stroke="${tone.border}" stroke-width="1" />`,
      svgIcon(tone.icon, padX + 12, curY + 9, tone.fg, 18),
      `<text x="${padX + 38}" y="${curY + 23}" font-family="Inter" font-size="13" font-weight="600" fill="${tone.fg}">${escapeXml(clipText(stripMarkdownAndEmoji(notice.text), 92))}</text>`
    );
    curY += noticeH;
  } else {
    curY += 8;
  }

  if (items.length === 0) {
    parts.push(
      `<rect x="${padX}" y="${curY}" width="${innerW}" height="86" rx="12" fill="${CARD_THEME.surface}" stroke="${CARD_THEME.border}" stroke-width="1" />`,
      `<text x="${width / 2}" y="${curY + 48}" text-anchor="middle" font-family="Inter" font-size="15" font-weight="600" fill="${CARD_THEME.muted}">${escapeXml(stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.invEmpty')))}</text>`
    );
    curY += 96;
  } else {
    for (const { entry, def } of items) {
      const r = getRarityStyle(def.rarity);
      const cleanName = clipText(stripLeadingEmoji(localizeRpgItemName(def.name, locale)), 30);
      const rarityLabel = tRpg(locale, `rpg.card.rarity.${def.rarity}`).toUpperCase();

      parts.push(
        `<rect x="${padX}" y="${curY}" width="${innerW}" height="${rowH}" rx="11" fill="${CARD_THEME.surface}" stroke="${CARD_THEME.border}" stroke-width="1" />`,
        `<rect x="${padX}" y="${curY + 8}" width="4" height="${rowH - 16}" rx="2" fill="${r.accent}" />`,
        `<rect x="${padX + 14}" y="${curY + 10}" width="42" height="42" rx="10" fill="${r.bg}" stroke="${r.border}" stroke-width="1" />`,
        svgIcon(def.type, padX + 24, curY + 20, r.text, 22)
      );

      // Line 1: name + upgrade badge + quantity + equipped pill
      const nameX = padX + 68;
      parts.push(
        `<text x="${nameX}" y="${curY + 26}" font-family="Inter" font-size="15" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(cleanName)}</text>`
      );

      let badgeX = nameX + Math.min(310, Math.round(cleanName.length * 9.5) + 18);
      if (entry.upgradeLevel > 0 && def.type !== 'potion') {
        const upTxt = `+${entry.upgradeLevel}`;
        const bw = upTxt.length * 8 + 14;
        parts.push(
          `<rect x="${badgeX}" y="${curY + 12}" width="${bw}" height="19" rx="6" fill="${CARD_THEME.amberBg}" stroke="${CARD_THEME.borderGold}" stroke-width="1" />`,
          `<text x="${badgeX + bw / 2}" y="${curY + 25.5}" text-anchor="middle" font-family="Inter" font-size="11" font-weight="700" fill="${CARD_THEME.emberGlow}">${upTxt}</text>`
        );
        badgeX += bw + 6;
      }
      if (entry.quantity > 1) {
        const qTxt = `×${entry.quantity}`;
        const qw = qTxt.length * 7 + 12;
        parts.push(
          `<rect x="${badgeX}" y="${curY + 12}" width="${qw}" height="19" rx="6" fill="${CARD_THEME.surfaceRaised}" stroke="${CARD_THEME.border}" stroke-width="1" />`,
          `<text x="${badgeX + qw / 2}" y="${curY + 25.5}" text-anchor="middle" font-family="Inter" font-size="11" font-weight="600" fill="${CARD_THEME.ash}">${qTxt}</text>`
        );
        badgeX += qw + 6;
      }
      if (entry.equipped) {
        const ew = Math.max(54, equippedLabel.length * 6.8 + 14);
        parts.push(
          `<rect x="${badgeX}" y="${curY + 12}" width="${ew}" height="19" rx="6" fill="${CARD_THEME.verdantBg}" stroke="#1f6e52" stroke-width="1" />`,
          `<text x="${badgeX + ew / 2}" y="${curY + 25.5}" text-anchor="middle" font-family="Inter" font-size="10" font-weight="700" fill="${CARD_THEME.verdant}">${escapeXml(equippedLabel.toUpperCase())}</text>`
        );
      }

      // Line 2: rarity label • stats • upgrade preview
      const curStats = def.type !== 'potion' ? formatCurrentStats(def, entry.upgradeLevel) : '';
      const canUpgrade = def.type !== 'potion' && entry.upgradeLevel < maxLv;
      const line2Y = curY + 46;
      let sx = nameX;
      parts.push(
        `<text x="${sx}" y="${line2Y}" font-family="Inter" font-size="10.5" font-weight="700" fill="${r.text}">${escapeXml(rarityLabel)}</text>`
      );
      sx += Math.round(rarityLabel.length * 6.9) + 12;

      if (def.type === 'potion') {
        parts.push(
          `<text x="${sx}" y="${line2Y}" font-family="Inter" font-size="11.5" font-weight="400" fill="${CARD_THEME.muted}">${escapeXml(`•  ${consumableLabel}`)}</text>`
        );
      } else if (canUpgrade) {
        const delta = clipText(formatDeltaStats(def, entry.upgradeLevel), 46);
        const statTxt = curStats ? `•  ${curStats}` : '';
        if (statTxt) {
          parts.push(
            `<text x="${sx}" y="${line2Y}" font-family="Inter" font-size="11" font-weight="400" fill="${CARD_THEME.ash}">${escapeXml(statTxt)}</text>`
          );
          sx += Math.round(statTxt.length * 6.2) + 8;
        }
        parts.push(
          `<text x="${sx}" y="${line2Y}" font-family="Inter" font-size="11" font-weight="700" fill="${CARD_THEME.verdant}">${escapeXml(`→ +${entry.upgradeLevel + 1}: ${delta}`)}</text>`
        );
      } else {
        const maxStr = curStats ? `•  ${curStats}  •  MAX` : '•  MAX';
        parts.push(
          `<text x="${sx}" y="${line2Y}" font-family="Inter" font-size="11.5" font-weight="600" fill="${CARD_THEME.ember}">${escapeXml(maxStr)}</text>`
        );
      }

      // Right side: rate progress bar + cost
      if (canUpgrade) {
        const nextLv = entry.upgradeLevel + 1;
        const coins = getUpgradeCoinCost(baseCost, entry.upgradeLevel, def.rarity);
        const shards = nextLv * 2;
        const safeShards = shards + 3;
        const rate = Math.max(20, baseRate - entry.upgradeLevel * 8);
        const rc = rateColor(rate);
        const barW = 112;
        const barX = width - padX - 16 - barW;
        const fillW = Math.max(6, Math.round((barW * rate) / 100));

        parts.push(
          `<text x="${barX - 8}" y="${curY + 25}" text-anchor="end" font-family="Inter" font-size="13" font-weight="700" fill="${rc.text}">${rate}%</text>`,
          `<rect x="${barX}" y="${curY + 17}" width="${barW}" height="8" rx="4" fill="${CARD_THEME.surfaceRaised}" />`,
          `<rect x="${barX}" y="${curY + 17}" width="${fillW}" height="8" rx="4" fill="${rc.grad}" />`,
          // Cost row below bar
          svgIcon('coin', barX - 42, curY + 34, CARD_THEME.ember, 14),
          `<text x="${barX - 24}" y="${curY + 46}" font-family="Inter" font-size="12" font-weight="700" fill="${CARD_THEME.emberGlow}">${coins}</text>`,
          svgIcon('shard', barX + 18, curY + 34, CARD_THEME.arcane, 14),
          `<text x="${barX + 35}" y="${curY + 46}" font-family="Inter" font-size="12" font-weight="600" fill="${CARD_THEME.arcane}">${shards}</text>`,
          `<text x="${width - padX - 16}" y="${curY + 46}" text-anchor="end" font-family="Inter" font-size="10.5" font-weight="600" fill="${CARD_THEME.muted}">${escapeXml(`${safeLabel}: ${safeShards}`)}</text>`
        );
      } else if (def.type !== 'potion') {
        parts.push(
          `<rect x="${width - padX - 84}" y="${curY + 20}" width="68" height="22" rx="11" fill="${CARD_THEME.amberBg}" stroke="${CARD_THEME.borderGold}" stroke-width="1" />`,
          `<text x="${width - padX - 50}" y="${curY + 35}" text-anchor="middle" font-family="Inter" font-size="11" font-weight="700" fill="${CARD_THEME.emberGlow}">MAX</text>`
        );
      }

      curY += rowH + rowGap;
    }
  }

  // Footer
  parts.push(
    `<text x="${padX}" y="${height - 15}" font-family="Inter" font-size="11" font-weight="400" fill="${CARD_THEME.muted}">${escapeXml(shownLabel)}</text>`,
    `<text x="${width - padX}" y="${height - 15}" text-anchor="end" font-family="Inter" font-size="11" font-weight="600" fill="${CARD_THEME.borderGold}">OnceButler RPG</text>`,
    `</svg>`
  );

  const rendered = await renderSvgToPng(parts.join('\n'), `forge:${guild.id}`);
  const file = new AttachmentBuilder(rendered.buffer, { name: 'forge.png' });

  // Clean select menu below (single custom ob_* icon, zero double emoji)
  const components: ActionRowBuilder<StringSelectMenuBuilder>[] = [];
  if (inv.length > 0) {
    const options: StringSelectMenuOptionBuilder[] = [];
    for (const { entry, def } of inv.slice(0, 12)) {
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
            .setValue(`upgrade:${def.id}`)
            .setEmoji(itemEmoji)
            .setDescription(stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.upgradeDesc', { coins, emoji: plainCurrency, shards, rate, delta })).slice(0, 100))
        );
        options.push(
          new StringSelectMenuOptionBuilder()
            .setLabel(stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.safeUpgradeOpt', { name: localName.slice(0, 43), level: nextLv })).slice(0, 100))
            .setValue(`safe:${def.id}`)
            .setEmoji('🛡️')
            .setDescription(stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.safeUpgradeDesc', { coins, emoji: plainCurrency, shards: safeShards, rate, delta })).slice(0, 100))
        );
      }
      if (!entry.equipped || entry.quantity > 1) {
        options.push(
          new StringSelectMenuOptionBuilder()
            .setLabel(stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.salvageOpt', { name: localName.slice(0, 52) })).slice(0, 100))
            .setValue(`salvage:${def.id}`)
            .setEmoji('♻️')
            .setDescription(stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.salvageDesc')).slice(0, 100))
        );
      }
      if (options.length >= 24) break;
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

  return {
    content: '',
    embeds: [],
    files: [file],
    attachments: [] as [],
    components,
  };
}
