// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Inventory PNG Card View (Native 560px, 1.5x Retina, 5/page)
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
import { getCombatStats, getInventory, getItemDefinition, scaleCritStat, scaleItemStat } from '../../database/repositories/inventoryRepo.js';
import { getMemberStats } from '../../database/repositories/memberStatsRepo.js';
import type { GuildSettings } from '../../database/repositories/settingsRepo.js';
import { TYPE_EMOJI } from '../../bot/commands/inventory/types.js';
import { localizeRpgItemName, resolveEconomyLocale, tRpg } from '../rpgFormat.js';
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
import type { CardNotice } from './forgeCardView.js';

const INV_CARD_PAGE_SIZE = 5;

function formatItemStats(
  def: { attackBonus: number; defenseBonus: number; healthBonus: number; critChanceBonus: number; energyRestore: number; moodRestore: number },
  level: number
): string {
  const parts: string[] = [];
  if (def.attackBonus > 0) parts.push(`ATK+${scaleItemStat(def.attackBonus, level)}`);
  if (def.defenseBonus > 0) parts.push(`DEF+${scaleItemStat(def.defenseBonus, level)}`);
  if (def.healthBonus > 0) parts.push(`HP+${scaleItemStat(def.healthBonus, level)}`);
  if (def.critChanceBonus > 0) parts.push(`CRIT+${scaleCritStat(def.critChanceBonus, level)}%`);
  if (def.energyRestore > 0) parts.push(`Energy +${def.energyRestore}`);
  if (def.moodRestore > 0) parts.push(`Mood +${def.moodRestore}`);
  return parts.join('  ');
}

export async function buildInventoryCardView(
  guild: Guild,
  userId: string,
  settings: GuildSettings,
  page = 0,
  notice?: CardNotice
) {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const inv = getInventory(guild.id, userId);
  const combat = getCombatStats(guild.id, userId);
  const stats = getMemberStats(guild.id, userId);

  const enriched = inv
    .map(entry => ({ entry, def: getItemDefinition(entry.itemId) }))
    .filter((x): x is { entry: typeof inv[number]; def: NonNullable<typeof x.def> } => Boolean(x.def));

  const totalPages = Math.max(1, Math.ceil(enriched.length / INV_CARD_PAGE_SIZE));
  const safePage = Math.max(0, Math.min(totalPages - 1, page));
  const slice = enriched.slice(safePage * INV_CARD_PAGE_SIZE, (safePage + 1) * INV_CARD_PAGE_SIZE);

  const width = 560;
  const padX = 18;
  const innerW = width - padX * 2;
  const headerH = 62;
  const statsStripH = 40;
  const noticeH = notice ? 36 : 0;
  const rowH = 58;
  const rowGap = 7;
  const listH = slice.length > 0 ? slice.length * (rowH + rowGap) - rowGap : 76;
  const footerH = 28;
  const height = headerH + statsStripH + 8 + noticeH + 8 + listH + 10 + footerH;

  const title = stripMarkdownAndEmoji(tRpg(locale, 'rpg.card.invTitle'));
  const equippedLabel = tRpg(locale, 'rpg.card.equipped').toUpperCase();
  const shownLabel = totalPages > 1
    ? `${safePage + 1}/${totalPages}  •  ${tRpg(locale, 'rpg.card.itemsShown', { shown: slice.length, total: enriched.length })}`
    : tRpg(locale, 'rpg.card.itemsShown', { shown: slice.length, total: enriched.length });

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    svgDefs(),
    `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="15" fill="url(#bgGrad)" stroke="${CARD_THEME.borderGold}" stroke-width="1.5" />`,
    `<rect x="2" y="2" width="${width - 4}" height="58" rx="14" fill="url(#headerGlow)" />`,
    `<rect x="${padX}" y="13" width="36" height="36" rx="10" fill="${CARD_THEME.skyBg}" stroke="#275978" stroke-width="1.2" />`,
    svgIcon('armor', padX + 8, 21, CARD_THEME.sky, 20),
    `<text x="${padX + 46}" y="33" font-family="Inter" font-size="20" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(title)}</text>`,
    `<text x="${padX + 46}" y="48" font-family="Inter" font-size="11" font-weight="400" fill="${CARD_THEME.ash}">${escapeXml(stripMarkdownAndEmoji(tRpg(locale, 'rpg.inv.activeStats')))}</text>`,
    `<rect x="${width - padX - 88}" y="16" width="88" height="30" rx="15" fill="${CARD_THEME.surface}" stroke="#275978" stroke-width="1.2" />`,
    svgIcon('bolt', width - padX - 78, 23, CARD_THEME.sky, 16),
    `<text x="${width - padX - 58}" y="36" font-family="Inter" font-size="13" font-weight="700" fill="${CARD_THEME.sky}">${Math.round(stats.energy)}/100</text>`,
  ];

  // Compact active combat stats bar (4 chips)
  const stripY = headerH + 2;
  const sGap = 8;
  const sW = Math.floor((innerW - sGap * 3) / 4);
  const statChips = [
    { label: 'ATK', value: `+${combat.attackBonus}`, color: CARD_THEME.emberGlow, border: CARD_THEME.borderGold },
    { label: 'DEF', value: `+${combat.defenseBonus}`, color: CARD_THEME.sky, border: '#275978' },
    { label: 'HP', value: `+${combat.healthBonus}`, color: CARD_THEME.verdant, border: '#1f6e52' },
    { label: 'CRIT', value: `+${combat.critChanceBonus}%`, color: CARD_THEME.arcane, border: '#5b3fa0' },
  ];
  statChips.forEach((c, idx) => {
    const cx = padX + idx * (sW + sGap);
    parts.push(
      `<rect x="${cx}" y="${stripY}" width="${sW}" height="32" rx="9" fill="${CARD_THEME.surface}" stroke="${c.border}" stroke-width="1" />`,
      `<text x="${cx + 11}" y="${stripY + 20.5}" font-family="Inter" font-size="10.5" font-weight="700" fill="${CARD_THEME.muted}">${c.label}</text>`,
      `<text x="${cx + sW - 11}" y="${stripY + 21}" text-anchor="end" font-family="Inter" font-size="13.5" font-weight="700" fill="${c.color}">${c.value}</text>`
    );
  });

  let curY = stripY + statsStripH;
  if (notice) {
    const tone = notice.tone === 'success'
      ? { bg: CARD_THEME.verdantBg, border: '#1f6e52', fg: CARD_THEME.verdant, icon: 'check' }
      : notice.tone === 'warn'
        ? { bg: CARD_THEME.amberBg, border: '#8a6016', fg: CARD_THEME.amber, icon: 'bolt' }
        : { bg: CARD_THEME.bloodBg, border: '#7f2428', fg: CARD_THEME.blood, icon: 'lock' };
    parts.push(
      `<rect x="${padX}" y="${curY}" width="${innerW}" height="28" rx="8" fill="${tone.bg}" stroke="${tone.border}" stroke-width="1" />`,
      svgIcon(tone.icon, padX + 9, curY + 6, tone.fg, 16),
      `<text x="${padX + 31}" y="${curY + 19}" font-family="Inter" font-size="12" font-weight="700" fill="${tone.fg}">${escapeXml(clipText(stripMarkdownAndEmoji(notice.text), 58))}</text>`
    );
    curY += noticeH;
  } else {
    curY += 6;
  }

  if (slice.length === 0) {
    parts.push(
      `<rect x="${padX}" y="${curY}" width="${innerW}" height="70" rx="11" fill="${CARD_THEME.surface}" stroke="${CARD_THEME.border}" stroke-width="1" />`,
      `<text x="${width / 2}" y="${curY + 40}" text-anchor="middle" font-family="Inter" font-size="14" font-weight="700" fill="${CARD_THEME.muted}">${escapeXml(stripMarkdownAndEmoji(tRpg(locale, 'rpg.inv.empty')))}</text>`
    );
  } else {
    for (const { entry, def } of slice) {
      const r = getRarityStyle(def.rarity);
      const cleanName = clipText(stripLeadingEmoji(localizeRpgItemName(def.name, locale)), 25);
      const rarityLabel = tRpg(locale, `rpg.card.rarity.${def.rarity}`).toUpperCase();
      const lv = def.type === 'potion' ? 0 : entry.upgradeLevel;
      const statsText = formatItemStats(def, lv);
      const leftX = padX + 60;

      parts.push(
        `<rect x="${padX}" y="${curY}" width="${innerW}" height="${rowH}" rx="11" fill="${CARD_THEME.surface}" stroke="${CARD_THEME.border}" stroke-width="1" />`,
        `<rect x="${padX}" y="${curY + 8}" width="4" height="${rowH - 16}" rx="2" fill="${r.accent}" />`,
        `<rect x="${padX + 12}" y="${curY + 10}" width="38" height="38" rx="10" fill="${r.bg}" stroke="${r.border}" stroke-width="1" />`,
        svgItemRelicIcon(getRpgItemSlug(def.name), padX + 16, curY + 14, 30) ?? svgIcon(def.type, padX + 21, curY + 19, r.text, 20),
        `<text x="${leftX}" y="${curY + 25}" font-family="Inter" font-size="15" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(cleanName)}</text>`
      );

      let badgeX = leftX + Math.min(250, Math.round(cleanName.length * 9.3) + 12);
      if (lv > 0) {
        const upTxt = `+${lv}`;
        const bw = upTxt.length * 8 + 12;
        parts.push(
          `<rect x="${badgeX}" y="${curY + 11}" width="${bw}" height="18" rx="5" fill="${CARD_THEME.amberBg}" stroke="${CARD_THEME.borderGold}" stroke-width="1" />`,
          `<text x="${badgeX + bw / 2}" y="${curY + 24}" text-anchor="middle" font-family="Inter" font-size="11" font-weight="700" fill="${CARD_THEME.emberGlow}">${upTxt}</text>`
        );
        badgeX += bw + 6;
      }
      if (entry.quantity > 1) {
        const qTxt = `×${entry.quantity}`;
        const qw = qTxt.length * 7.5 + 10;
        parts.push(
          `<rect x="${badgeX}" y="${curY + 11}" width="${qw}" height="18" rx="5" fill="${CARD_THEME.surfaceRaised}" stroke="${CARD_THEME.border}" stroke-width="1" />`,
          `<text x="${badgeX + qw / 2}" y="${curY + 24}" text-anchor="middle" font-family="Inter" font-size="10.5" font-weight="700" fill="${CARD_THEME.ash}">${qTxt}</text>`
        );
      }

      if (entry.equipped) {
        const ew = Math.max(58, equippedLabel.length * 6.8 + 14);
        const ex = width - padX - 12 - ew;
        parts.push(
          `<rect x="${ex}" y="${curY + 19}" width="${ew}" height="20" rx="10" fill="${CARD_THEME.verdantBg}" stroke="#1f6e52" stroke-width="1" />`,
          `<text x="${ex + ew / 2}" y="${curY + 32.5}" text-anchor="middle" font-family="Inter" font-size="9.5" font-weight="700" fill="${CARD_THEME.verdant}">${escapeXml(equippedLabel)}</text>`
        );
      }

      parts.push(
        `<text x="${leftX}" y="${curY + 44}" font-family="Inter" font-size="10.5" font-weight="700" fill="${r.text}">${escapeXml(rarityLabel)}</text>`
      );
      if (statsText) {
        const sx = leftX + Math.round(rarityLabel.length * 7.4) + 10;
        parts.push(
          `<text x="${sx}" y="${curY + 44}" font-family="Inter" font-size="12" font-weight="700" fill="${CARD_THEME.ash}">${escapeXml(`•  ${statsText}`)}</text>`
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

  const rendered = await renderSvgToPng(parts.join('\n'), `inv:${guild.id}:p${safePage}`, 840);
  const file = new AttachmentBuilder(rendered.buffer, { name: 'inventory.png' });

  const components: Array<ActionRowBuilder<StringSelectMenuBuilder | ButtonBuilder>> = [];
  if (slice.length > 0) {
    components.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('rpg_inv_action')
          .setPlaceholder(tRpg(locale, 'rpg.inv.placeholder'))
          .addOptions(
            slice.map(({ entry, def }) => {
              const actLabel = def.type === 'potion'
                ? tRpg(locale, 'rpg.inv.actUse')
                : entry.equipped
                  ? tRpg(locale, 'rpg.inv.actUnequip')
                  : tRpg(locale, 'rpg.inv.actEquip');
              const cleanName = stripLeadingEmoji(localizeRpgItemName(def.name, locale));
              const upLabel = entry.upgradeLevel > 0 && def.type !== 'potion' ? ` +${entry.upgradeLevel}` : '';
              const statsText = formatItemStats(def, def.type === 'potion' ? 0 : entry.upgradeLevel);
              return new StringSelectMenuOptionBuilder()
                .setLabel(`${actLabel}: ${cleanName.slice(0, 52)}${upLabel}`.slice(0, 100))
                .setValue(`${def.type === 'potion' ? 'use' : entry.equipped ? 'unequip' : 'equip'}:${def.id}:${safePage}:${entry.id}`)
                .setEmoji(getRpgItemSelectEmoji(def.name, TYPE_EMOJI[def.type] ?? '📦'))
                .setDescription(`×${entry.quantity}${statsText ? ` • ${statsText}` : ''}`.slice(0, 90));
            })
          )
      )
    );
  }

  if (totalPages > 1) {
    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`rpg_hub:inv_page:${Math.max(0, safePage - 1)}`)
          .setLabel('◀')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(safePage <= 0),
        new ButtonBuilder()
          .setCustomId('rpg_hub:inv_page_info')
          .setLabel(`${safePage + 1} / ${totalPages}`)
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(true),
        new ButtonBuilder()
          .setCustomId(`rpg_hub:inv_page:${Math.min(totalPages - 1, safePage + 1)}`)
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
