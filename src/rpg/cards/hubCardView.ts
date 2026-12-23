// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - RPG Hub Thematic PNG Banner Card (Native 580px, 1.5x Retina)
// Licensed under MIT License

import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AttachmentBuilder, type Guild } from 'discord.js';
import { getEconomySummary } from '../../database/repositories/economyRepo.js';
import type { GuildSettings } from '../../database/repositories/settingsRepo.js';
import { getGuildClans } from '../rpgClansRepo.js';
import { getCurrencyName, resolveEconomyLocale, tRpg } from '../rpgFormat.js';
import { getActiveMarketListings } from '../rpgMarketRepo.js';
import { renderSvgToPng } from './cardRenderer.js';
import {
  CARD_THEME,
  clipText,
  escapeXml,
  stripMarkdownAndEmoji,
  svgDefs,
  svgIcon,
} from './cardTheme.js';

let cachedBannerDataUri: string | null | undefined;

function getHubBannerDataUri(): string | null {
  if (cachedBannerDataUri !== undefined) return cachedBannerDataUri;
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(process.cwd(), 'assets/art/hub_banner.jpg'),
    resolve(here, '../../../assets/art/hub_banner.jpg'),
  ];
  for (const p of candidates) {
    if (existsSync(p)) {
      cachedBannerDataUri = `data:image/jpeg;base64,${readFileSync(p).toString('base64')}`;
      return cachedBannerDataUri;
    }
  }
  cachedBannerDataUri = null;
  return null;
}

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return n.toLocaleString();
}

function normalizeAccentHex(raw?: string | null): string {
  if (!raw) return CARD_THEME.ember;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return `#${trimmed}`;
  return CARD_THEME.ember;
}

export async function buildHubCardAttachment(
  guild: Guild,
  settings: GuildSettings
): Promise<AttachmentBuilder> {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const currencyName = stripMarkdownAndEmoji(getCurrencyName(settings)) || 'Coins';
  const accent = normalizeAccentHex(settings.economyHubColor);

  const summary = getEconomySummary(guild.id);
  const clansCount = settings.economyEnableClans ? getGuildClans(guild.id).length : 0;
  const marketCount = settings.economyEnableMarket ? getActiveMarketListings(guild.id, 100).length : 0;

  const rawTitle = settings.economyHubTitle?.trim() || tRpg(locale, 'rpg.hub.defaultTitle', { emoji: '' });
  const rawDesc = settings.economyHubDescription?.trim() || tRpg(locale, 'rpg.hub.defaultDesc', { name: currencyName });
  const title = clipText(stripMarkdownAndEmoji(rawTitle), 28);
  const desc = clipText(stripMarkdownAndEmoji(rawDesc), 86);

  const seasonNum = Math.max(1, settings.economySeasonNumber ?? 1);
  const seasonLabel = tRpg(locale, 'rpg.card.hubSeason', { num: seasonNum }).toUpperCase();
  const dailyAmount = settings.economyDailyAmount ?? 100;
  const streakBonus = settings.economyDailyStreakBonus ?? 10;
  const perDay = tRpg(locale, 'rpg.hub.perDay');
  const bankValue = settings.economyEnableBank
    ? `${(settings.economyBankInterest * 100).toFixed(1)}% / ${settings.economyBankInterestIntervalHours ?? 24}h`
    : tRpg(locale, 'rpg.hub.off');

  const bannerUri = getHubBannerDataUri();

  // Logical 580x348 (~1.67:1 landscape) renders at 1.5x (870x522) — fills Discord's full 550px width!
  const width = 580;
  const height = 348;
  const padX = 18;
  const innerW = width - padX * 2;
  const bannerH = 206;

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    svgDefs(),
    `<defs>`,
    `  <clipPath id="hubClip"><rect x="1" y="1" width="${width - 2}" height="${bannerH}" rx="14" /></clipPath>`,
    `  <linearGradient id="bannerFade" x1="0" y1="0" x2="0" y2="1">`,
    `    <stop offset="0%" stop-color="#0a0d16" stop-opacity="0.32" />`,
    `    <stop offset="48%" stop-color="#0a0d16" stop-opacity="0.22" />`,
    `    <stop offset="82%" stop-color="#0a0d16" stop-opacity="0.86" />`,
    `    <stop offset="100%" stop-color="#0b0e17" stop-opacity="1" />`,
    `  </linearGradient>`,
    `</defs>`,
    `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="15" fill="url(#bgGrad)" stroke="${CARD_THEME.borderGold}" stroke-width="1.5" />`,
  ];

  if (bannerUri) {
    parts.push(
      `<g clip-path="url(#hubClip)">`,
      `  <image href="${bannerUri}" x="0" y="0" width="${width}" height="${bannerH + 10}" preserveAspectRatio="xMidYMid slice" />`,
      `  <rect x="0" y="0" width="${width}" height="${bannerH + 2}" fill="url(#bannerFade)" />`,
      `</g>`
    );
  } else {
    parts.push(
      `<rect x="2" y="2" width="${width - 4}" height="${bannerH}" rx="14" fill="url(#headerGlow)" />`
    );
  }

  // Subtle accent bar at bottom edge of artwork
  parts.push(
    `<rect x="${padX}" y="${bannerH - 2}" width="64" height="3" rx="1.5" fill="${accent}" />`,
    // Season pill (top-left)
    `<rect x="${padX}" y="14" width="${Math.max(82, seasonLabel.length * 7.6 + 22)}" height="24" rx="12" fill="#0b0e17" fill-opacity="0.82" stroke="${CARD_THEME.borderGold}" stroke-width="1" />`,
    `<text x="${padX + Math.max(82, seasonLabel.length * 7.6 + 22) / 2}" y="30" text-anchor="middle" font-family="Inter" font-size="10.5" font-weight="700" fill="${CARD_THEME.emberGlow}">${escapeXml(seasonLabel)}</text>`,
    // Title + description over smooth obsidian fade
    `<text x="${padX}" y="${bannerH - 36}" font-family="Inter" font-size="25" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(title)}</text>`,
    `<text x="${padX}" y="${bannerH - 14}" font-family="Inter" font-size="11.5" font-weight="400" fill="${CARD_THEME.ash}">${escapeXml(desc)}</text>`
  );

  // Live players badge (top-right)
  const playersTxt = `${summary.walletsCount}`;
  const playersBadgeW = Math.max(54, 30 + playersTxt.length * 8.5);
  parts.push(
    `<rect x="${width - padX - playersBadgeW}" y="14" width="${playersBadgeW}" height="24" rx="12" fill="#0b0e17" fill-opacity="0.82" stroke="#1f6e52" stroke-width="1" />`,
    `<circle cx="${width - padX - playersBadgeW + 13}" cy="26" r="3.5" fill="${CARD_THEME.verdant}" />`,
    `<text x="${width - padX - playersBadgeW + 24}" y="30" font-family="Inter" font-size="11.5" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(playersTxt)}</text>`
  );

  // 3 Info Cards: Currency, Daily, Bank
  const infoY = bannerH + 12;
  const infoH = 58;
  const colGap = 10;
  const colW = Math.floor((innerW - colGap * 2) / 3);
  const c1x = padX;
  const c2x = padX + colW + colGap;
  const c3x = padX + (colW + colGap) * 2;

  parts.push(
    // Currency
    `<rect x="${c1x}" y="${infoY}" width="${colW}" height="${infoH}" rx="11" fill="${CARD_THEME.surface}" stroke="${CARD_THEME.border}" stroke-width="1" />`,
    svgIcon('coin', c1x + 12, infoY + 11, CARD_THEME.ember, 15),
    `<text x="${c1x + 32}" y="${infoY + 23}" font-family="Inter" font-size="10" font-weight="700" fill="${CARD_THEME.muted}">${escapeXml(tRpg(locale, 'rpg.hub.fieldCurrency').toUpperCase())}</text>`,
    `<text x="${c1x + 12}" y="${infoY + 45}" font-family="Inter" font-size="15" font-weight="700" fill="${CARD_THEME.emberGlow}">${escapeXml(clipText(currencyName, 16))}</text>`,
    // Daily
    `<rect x="${c2x}" y="${infoY}" width="${colW}" height="${infoH}" rx="11" fill="${CARD_THEME.surface}" stroke="${CARD_THEME.border}" stroke-width="1" />`,
    svgIcon('star', c2x + 12, infoY + 11, CARD_THEME.verdant, 15),
    `<text x="${c2x + 32}" y="${infoY + 23}" font-family="Inter" font-size="10" font-weight="700" fill="${CARD_THEME.muted}">${escapeXml(tRpg(locale, 'rpg.hub.fieldDaily').toUpperCase())}</text>`,
    `<text x="${c2x + 12}" y="${infoY + 45}" font-family="Inter" font-size="14" font-weight="700" fill="${CARD_THEME.verdant}">${escapeXml(`${dailyAmount} (+${streakBonus}%/${perDay})`)}</text>`,
    // Bank
    `<rect x="${c3x}" y="${infoY}" width="${colW}" height="${infoH}" rx="11" fill="${CARD_THEME.surface}" stroke="${CARD_THEME.border}" stroke-width="1" />`,
    svgIcon('shield', c3x + 12, infoY + 11, CARD_THEME.sky, 15),
    `<text x="${c3x + 32}" y="${infoY + 23}" font-family="Inter" font-size="10" font-weight="700" fill="${CARD_THEME.muted}">${escapeXml(tRpg(locale, 'rpg.hub.fieldBank').toUpperCase())}</text>`,
    `<text x="${c3x + 12}" y="${infoY + 45}" font-family="Inter" font-size="14" font-weight="700" fill="${CARD_THEME.sky}">${escapeXml(bankValue)}</text>`
  );

  // 4 Compact Server Snapshot Pills
  const statY = infoY + infoH + 10;
  const statH = 38;
  const sGap = 8;
  const sW = Math.floor((innerW - sGap * 3) / 4);
  const stats = [
    { label: tRpg(locale, 'rpg.card.hubPlayers'), value: String(summary.walletsCount), color: CARD_THEME.parchment },
    { label: tRpg(locale, 'rpg.card.hubCirculation'), value: formatCompact(summary.totalCirculation), color: CARD_THEME.emberGlow },
    { label: tRpg(locale, 'rpg.card.hubClans'), value: String(clansCount), color: CARD_THEME.arcane },
    { label: tRpg(locale, 'rpg.card.hubMarket'), value: String(marketCount), color: CARD_THEME.sky },
  ];
  stats.forEach((st, idx) => {
    const sx = padX + idx * (sW + sGap);
    parts.push(
      `<rect x="${sx}" y="${statY}" width="${sW}" height="${statH}" rx="9" fill="#10131e" stroke="#242b40" stroke-width="1" />`,
      `<text x="${sx + 10}" y="${statY + 15}" font-family="Inter" font-size="9.5" font-weight="400" fill="${CARD_THEME.muted}">${escapeXml(clipText(st.label, 14))}</text>`,
      `<text x="${sx + 10}" y="${statY + 31}" font-family="Inter" font-size="13.5" font-weight="700" fill="${st.color}">${escapeXml(st.value)}</text>`
    );
  });

  // Footer
  parts.push(
    `<text x="${padX}" y="${height - 10}" font-family="Inter" font-size="10" font-weight="400" fill="${CARD_THEME.muted}">rpg.murr.li</text>`,
    `<text x="${width - padX}" y="${height - 10}" text-anchor="end" font-family="Inter" font-size="10" font-weight="700" fill="${CARD_THEME.borderGold}">OnceButler RPG</text>`,
    `</svg>`
  );

  const rendered = await renderSvgToPng(parts.join('\n'), `hub:${guild.id}`, 870);
  return new AttachmentBuilder(rendered.buffer, { name: 'hub.png' });
}
