// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Contracts PNG Card Views (Overview, Target Preview, Result)
// Licensed under MIT License

import { AttachmentBuilder, type Guild } from 'discord.js';
import type { GuildSettings } from '../../database/repositories/settingsRepo.js';
import {
  CONTRACT_EXCHANGE_OFFERS,
  getContractTarget,
  type ContractApproach,
  type ContractTier,
} from '../rpgContractsConfig.js';
import { getContractsState, type ContractAttemptResult } from '../rpgContractsService.js';
import { resolveEconomyLocale, tRpg } from '../rpgFormat.js';
import { renderSvgToPng } from './cardRenderer.js';
import {
  CARD_THEME,
  clipText,
  escapeXml,
  stripMarkdownAndEmoji,
  svgDefs,
  svgIcon,
} from './cardTheme.js';

function riskPalette(risk: 'low' | 'medium' | 'high'): { grad: string; color: string } {
  if (risk === 'low') return { grad: 'url(#rateGood)', color: CARD_THEME.verdant };
  if (risk === 'medium') return { grad: 'url(#rateMid)', color: CARD_THEME.amber };
  return { grad: 'url(#rateLow)', color: CARD_THEME.blood };
}

export async function buildContractsOverviewCard(
  guild: Guild,
  userId: string,
  settings: GuildSettings,
  banner?: { tone: 'success' | 'warn' | 'error'; text: string }
): Promise<AttachmentBuilder> {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const state = getContractsState(guild.id, userId, settings);
  const title = stripMarkdownAndEmoji(tRpg(locale, 'rpg.card.contractsTitle'));
  const smallOffer = CONTRACT_EXCHANGE_OFFERS[0];

  const width = 580;
  const padX = 18;
  const innerW = width - padX * 2;
  const headerH = 64;
  const bannerH = banner ? 36 : 0;
  const lockedH = !state.eliteUnlocked ? 52 : 0;
  const tierCardH = 82;
  const tierGap = 8;
  const tiersH = 3 * tierCardH + 2 * tierGap;
  const challenge = state.targets.find((t) => t.isChallenge);
  const chH = challenge ? 56 : 0;
  const footerH = 28;
  const height = headerH + bannerH + lockedH + 10 + tiersH + (chH ? 10 + chH : 0) + 10 + footerH;

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    svgDefs(),
    `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="15" fill="url(#bgGrad)" stroke="${CARD_THEME.borderGold}" stroke-width="1.5" />`,
    `<rect x="2" y="2" width="${width - 4}" height="60" rx="14" fill="url(#headerGlow)" />`,
    `<rect x="${padX}" y="14" width="36" height="36" rx="10" fill="${CARD_THEME.amberBg}" stroke="${CARD_THEME.borderGold}" stroke-width="1.2" />`,
    svgIcon('trophy', padX + 8, 22, CARD_THEME.emberGlow, 20),
    `<text x="${padX + 46}" y="33" font-family="Inter" font-size="20" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(title)}</text>`,
    `<text x="${padX + 46}" y="49" font-family="Inter" font-size="11" font-weight="400" fill="${CARD_THEME.ash}">${escapeXml(`${tRpg(locale, 'rpg.card.dailyWins')}: ${state.dailyWinsUsed}/${state.dailyWinLimit}  •  ${smallOffer.tokenCost} → ${smallOffer.shardsReward} sh.`)}</text>`,
  ];

  // Header pills: Tokens & Energy
  const tokTxt = `${state.tokens}`;
  const enTxt = `${state.energy}`;
  const pEnW = Math.max(60, 32 + enTxt.length * 8.5);
  const pTokW = Math.max(60, 32 + tokTxt.length * 8.5);
  const pEnX = width - padX - pEnW;
  const pTokX = pEnX - 8 - pTokW;
  parts.push(
    `<rect x="${pTokX}" y="16" width="${pTokW}" height="32" rx="16" fill="${CARD_THEME.surface}" stroke="${CARD_THEME.borderGold}" stroke-width="1.2" />`,
    svgIcon('star', pTokX + 9, 24, CARD_THEME.ember, 15),
    `<text x="${pTokX + 29}" y="37" font-family="Inter" font-size="13.5" font-weight="700" fill="${CARD_THEME.emberGlow}">${escapeXml(tokTxt)}</text>`,
    `<rect x="${pEnX}" y="16" width="${pEnW}" height="32" rx="16" fill="${CARD_THEME.surface}" stroke="#275978" stroke-width="1.2" />`,
    svgIcon('bolt', pEnX + 9, 24, CARD_THEME.sky, 15),
    `<text x="${pEnX + 29}" y="37" font-family="Inter" font-size="13.5" font-weight="700" fill="${CARD_THEME.sky}">${escapeXml(enTxt)}</text>`,
    `<line x1="${padX}" y1="61" x2="${width - padX}" y2="61" stroke="${CARD_THEME.border}" stroke-width="1" />`
  );

  let curY = headerH + 6;
  if (banner) {
    const tone = banner.tone === 'success'
      ? { bg: CARD_THEME.verdantBg, border: '#1f6e52', fg: CARD_THEME.verdant, icon: 'check' }
      : banner.tone === 'warn'
        ? { bg: CARD_THEME.amberBg, border: '#8a6016', fg: CARD_THEME.amber, icon: 'bolt' }
        : { bg: CARD_THEME.bloodBg, border: '#7f2428', fg: CARD_THEME.blood, icon: 'lock' };
    parts.push(
      `<rect x="${padX}" y="${curY}" width="${innerW}" height="28" rx="8" fill="${tone.bg}" stroke="${tone.border}" stroke-width="1" />`,
      svgIcon(tone.icon, padX + 9, curY + 6, tone.fg, 16),
      `<text x="${padX + 31}" y="${curY + 19}" font-family="Inter" font-size="12" font-weight="700" fill="${tone.fg}">${escapeXml(clipText(stripMarkdownAndEmoji(banner.text), 62))}</text>`
    );
    curY += bannerH;
  }

  if (!state.eliteUnlocked) {
    const hint = clipText(stripMarkdownAndEmoji(tRpg(locale, 'rpg.contracts.lockedHint')), 74);
    parts.push(
      `<rect x="${padX}" y="${curY}" width="${innerW}" height="42" rx="10" fill="${CARD_THEME.amberBg}" stroke="${CARD_THEME.borderGold}" stroke-width="1" />`,
      svgIcon('lock', padX + 12, curY + 13, CARD_THEME.amber, 16),
      `<text x="${padX + 35}" y="${curY + 26}" font-family="Inter" font-size="12" font-weight="700" fill="${CARD_THEME.emberGlow}">${escapeXml(hint)}</text>`
    );
    curY += lockedH;
  } else {
    curY += 4;
  }

  const roman = ['I', 'II', 'III'];
  for (const tier of [1, 2, 3] as ContractTier[]) {
    const tierTargets = state.targets.filter((t) => !t.isChallenge && t.tier === tier);
    const reward = state.tierRewards.find((r) => r.tier === tier);
    const borderCol = reward?.pendingChoice ? CARD_THEME.ember : reward?.cleared ? '#1f6e52' : reward?.unlocked ? '#2d354d' : '#1e2230';
    const badgeColor = reward?.cleared ? CARD_THEME.verdant : reward?.unlocked ? CARD_THEME.emberGlow : CARD_THEME.muted;
    const badgeBg = reward?.cleared ? CARD_THEME.verdantBg : reward?.unlocked ? CARD_THEME.amberBg : '#171b27';

    parts.push(
      `<rect x="${padX}" y="${curY}" width="${innerW}" height="${tierCardH}" rx="12" fill="${CARD_THEME.surface}" stroke="${borderCol}" stroke-width="${reward?.pendingChoice ? 1.5 : 1}" />`,
      `<rect x="${padX + 10}" y="${curY + 10}" width="32" height="22" rx="6" fill="${badgeBg}" />`,
      `<text x="${padX + 26}" y="${curY + 25.5}" text-anchor="middle" font-family="Inter" font-size="12" font-weight="700" fill="${badgeColor}">${roman[tier - 1]}</text>`,
      `<text x="${padX + 50}" y="${curY + 26}" font-family="Inter" font-size="13" font-weight="700" fill="${reward?.unlocked ? CARD_THEME.parchment : CARD_THEME.muted}">${escapeXml(clipText(stripMarkdownAndEmoji(tRpg(locale, `rpg.contracts.tier.${tier}`)), 32))}</text>`
    );

    if (reward?.pendingChoice) {
      const pTxt = stripMarkdownAndEmoji(tRpg(locale, 'rpg.contracts.rewardPendingShort')).toUpperCase();
      const pw = Math.max(76, pTxt.length * 6.5 + 16);
      parts.push(
        `<rect x="${width - padX - 10 - pw}" y="${curY + 11}" width="${pw}" height="20" rx="10" fill="${CARD_THEME.amberBg}" stroke="${CARD_THEME.ember}" stroke-width="1" />`,
        `<text x="${width - padX - 10 - pw / 2}" y="${curY + 24.5}" text-anchor="middle" font-family="Inter" font-size="9.5" font-weight="700" fill="${CARD_THEME.emberGlow}">${escapeXml(pTxt)}</text>`
      );
    }

    const tGap = 8;
    const tW = Math.floor((innerW - 20 - tGap) / 2);
    tierTargets.slice(0, 2).forEach((t, idx) => {
      const tx = padX + 10 + idx * (tW + tGap);
      const ty = curY + 37;
      const tBorder = t.cleared ? '#1f6e52' : t.unlocked ? '#313b59' : '#202433';
      const iconName = t.cleared ? 'check' : t.unlocked ? 'weapon' : 'lock';
      const iconCol = t.cleared ? CARD_THEME.verdant : t.unlocked ? CARD_THEME.ember : CARD_THEME.muted;
      const tName = clipText(stripMarkdownAndEmoji(tRpg(locale, `rpg.contracts.target.${t.id}.name`)), 20);
      const trait = clipText(stripMarkdownAndEmoji(tRpg(locale, `rpg.contracts.trait.${t.traitKey}`)), 34);

      parts.push(
        `<rect x="${tx}" y="${ty}" width="${tW}" height="36" rx="8" fill="${t.unlocked ? '#101420' : '#0c0f17'}" stroke="${tBorder}" stroke-width="1" />`,
        svgIcon(iconName, tx + 8, ty + 10, iconCol, 15),
        `<text x="${tx + 28}" y="${ty + 15.5}" font-family="Inter" font-size="11.5" font-weight="700" fill="${t.unlocked ? CARD_THEME.parchment : CARD_THEME.muted}">${escapeXml(tName)}</text>`,
        `<text x="${tx + 28}" y="${ty + 29}" font-family="Inter" font-size="9.5" font-weight="400" fill="#7d859c">${escapeXml(trait)}</text>`
      );
      if (t.unlocked) {
        parts.push(
          `<text x="${tx + tW - 8}" y="${ty + 15.5}" text-anchor="end" font-family="Inter" font-size="10" font-weight="700" fill="${CARD_THEME.sky}">${t.energyCost}E • ${t.repeatTokens}T</text>`
        );
      }
    });

    curY += tierCardH + tierGap;
  }

  if (challenge) {
    const chBg = challenge.unlocked ? '#25141a' : '#10131d';
    const chBorder = challenge.cleared ? CARD_THEME.ember : challenge.unlocked ? '#7f2428' : '#23283a';
    const chName = clipText(stripMarkdownAndEmoji(tRpg(locale, `rpg.contracts.target.${challenge.id}.name`)), 26);
    const chTag = tRpg(locale, 'rpg.card.challengeShort');
    const modTxt = clipText(stripMarkdownAndEmoji(tRpg(locale, 'rpg.contracts.modifier.no_crit')), 38);

    parts.push(
      `<rect x="${padX}" y="${curY + 2}" width="${innerW}" height="${chH - 4}" rx="12" fill="${chBg}" stroke="${chBorder}" stroke-width="1.2" />`,
      `<rect x="${padX + 12}" y="${curY + 12}" width="32" height="32" rx="9" fill="${challenge.unlocked ? CARD_THEME.bloodBg : '#171b27'}" />`,
      svgIcon(challenge.cleared ? 'trophy' : challenge.unlocked ? 'bolt' : 'lock', padX + 19, curY + 19, challenge.cleared ? CARD_THEME.emberGlow : challenge.unlocked ? CARD_THEME.blood : CARD_THEME.muted, 18),
      `<text x="${padX + 54}" y="${curY + 25}" font-family="Inter" font-size="13.5" font-weight="700" fill="${challenge.unlocked ? CARD_THEME.parchment : CARD_THEME.muted}">${escapeXml(chName)}</text>`,
      `<text x="${padX + 54}" y="${curY + 41}" font-family="Inter" font-size="10.5" font-weight="400" fill="${challenge.unlocked ? '#f5a5a5' : CARD_THEME.muted}">${escapeXml(modTxt)}</text>`,
      `<rect x="${width - padX - 102}" y="${curY + 17}" width="90" height="22" rx="11" fill="${challenge.unlocked ? '#3a1a22' : '#181c28'}" stroke="${chBorder}" stroke-width="1" />`,
      `<text x="${width - padX - 57}" y="${curY + 31.5}" text-anchor="middle" font-family="Inter" font-size="9.5" font-weight="700" fill="${challenge.cleared ? CARD_THEME.emberGlow : challenge.unlocked ? CARD_THEME.blood : CARD_THEME.muted}">${escapeXml(chTag)}</text>`
    );
  }

  parts.push(
    `<text x="${padX}" y="${height - 10}" font-family="Inter" font-size="10" font-weight="400" fill="${CARD_THEME.muted}">E = Energy • T = Tokens</text>`,
    `<text x="${width - padX}" y="${height - 10}" text-anchor="end" font-family="Inter" font-size="10" font-weight="700" fill="${CARD_THEME.borderGold}">OnceButler RPG</text>`,
    `</svg>`
  );

  const rendered = await renderSvgToPng(parts.join('\n'), `contracts:${guild.id}`, 870);
  return new AttachmentBuilder(rendered.buffer, { name: 'contracts.png' });
}

export async function buildContractTargetCard(
  guild: Guild,
  userId: string,
  targetId: string,
  settings: GuildSettings,
  banner?: string
): Promise<AttachmentBuilder> {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const state = getContractsState(guild.id, userId, settings);
  const target = state.targets.find((t) => t.id === targetId);
  if (!target) return buildContractsOverviewCard(guild, userId, settings);

  const tName = clipText(stripMarkdownAndEmoji(tRpg(locale, `rpg.contracts.target.${target.id}.name`)), 26);
  const trait = clipText(stripMarkdownAndEmoji(tRpg(locale, `rpg.contracts.trait.${target.traitKey}`)), 64);
  const modText = target.modifierKey
    ? clipText(stripMarkdownAndEmoji(tRpg(locale, `rpg.contracts.modifier.${target.modifierKey}`)), 60)
    : '';
  const recLabel = tRpg(locale, 'rpg.card.recommended');

  const width = 580;
  const padX = 18;
  const innerW = width - padX * 2;
  const headerH = 82;
  const modH = modText ? 34 : 0;
  const bannerH = banner ? 34 : 0;
  const apH = 60;
  const apGap = 8;
  const apsH = target.approaches.length * (apH + apGap) - apGap;
  const footerH = 28;
  const height = headerH + modH + bannerH + 12 + apsH + 10 + footerH;

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    svgDefs(),
    `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="15" fill="url(#bgGrad)" stroke="${target.isChallenge ? '#7f2428' : CARD_THEME.borderGold}" stroke-width="1.5" />`,
    `<rect x="2" y="2" width="${width - 4}" height="78" rx="14" fill="url(#headerGlow)" />`,
    `<rect x="${padX}" y="16" width="42" height="42" rx="11" fill="${target.isChallenge ? CARD_THEME.bloodBg : CARD_THEME.amberBg}" stroke="${target.isChallenge ? CARD_THEME.blood : CARD_THEME.borderGold}" stroke-width="1.2" />`,
    svgIcon(target.isChallenge ? 'bolt' : 'weapon', padX + 10, 26, target.isChallenge ? CARD_THEME.blood : CARD_THEME.emberGlow, 22),
    `<text x="${padX + 52}" y="35" font-family="Inter" font-size="20" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(tName)}</text>`,
    `<text x="${padX + 52}" y="53" font-family="Inter" font-size="11.5" font-weight="400" fill="${CARD_THEME.ash}">${escapeXml(trait)}</text>`,
    // Pills: Power & Energy cost
    `<rect x="${width - padX - 150}" y="19" width="70" height="30" rx="15" fill="${CARD_THEME.surface}" stroke="${CARD_THEME.borderGold}" stroke-width="1.1" />`,
    svgIcon('shield', width - padX - 141, 26, CARD_THEME.ember, 15),
    `<text x="${width - padX - 121}" y="38.5" font-family="Inter" font-size="12.5" font-weight="700" fill="${CARD_THEME.emberGlow}">${target.enemyPower}</text>`,
    `<rect x="${width - padX - 72}" y="19" width="72" height="30" rx="15" fill="${CARD_THEME.surface}" stroke="#275978" stroke-width="1.1" />`,
    svgIcon('bolt', width - padX - 63, 26, CARD_THEME.sky, 15),
    `<text x="${width - padX - 44}" y="38.5" font-family="Inter" font-size="12.5" font-weight="700" fill="${CARD_THEME.sky}">${target.energyCost}</text>`,
    `<text x="${padX}" y="73" font-family="Inter" font-size="11" font-weight="700" fill="${CARD_THEME.emberGlow}">${escapeXml(`+${target.rewardCoins}  •  +${target.xpReward} XP  •  +${target.repeatTokens} Tokens  •  Energy: ${state.energy}`)}</text>`,
  ];

  let curY = headerH + 6;
  if (modText) {
    parts.push(
      `<rect x="${padX}" y="${curY}" width="${innerW}" height="26" rx="8" fill="${CARD_THEME.bloodBg}" stroke="#7f2428" stroke-width="1" />`,
      `<text x="${padX + 12}" y="${curY + 17}" font-family="Inter" font-size="11.5" font-weight="700" fill="${CARD_THEME.blood}">${escapeXml(modText)}</text>`
    );
    curY += modH;
  }
  if (banner) {
    parts.push(
      `<rect x="${padX}" y="${curY}" width="${innerW}" height="26" rx="8" fill="${CARD_THEME.amberBg}" stroke="#8a6016" stroke-width="1" />`,
      `<text x="${padX + 12}" y="${curY + 17}" font-family="Inter" font-size="11.5" font-weight="700" fill="${CARD_THEME.amber}">${escapeXml(clipText(stripMarkdownAndEmoji(banner), 64))}</text>`
    );
    curY += bannerH;
  }

  for (const ap of target.approaches) {
    const isRec = ap.approach === target.recommendedApproach;
    const pal = riskPalette(ap.risk);
    const apName = stripMarkdownAndEmoji(tRpg(locale, `rpg.contracts.approach.${ap.approach}`));
    const riskTxt = stripMarkdownAndEmoji(tRpg(locale, `rpg.contracts.risk.${ap.risk}`));
    const barW = 110;
    const barX = width - padX - 14 - barW;
    const fillW = Math.max(6, Math.round((barW * ap.winChancePct) / 100));

    parts.push(
      `<rect x="${padX}" y="${curY}" width="${innerW}" height="${apH}" rx="11" fill="${CARD_THEME.surface}" stroke="${isRec ? '#1f6e52' : CARD_THEME.border}" stroke-width="${isRec ? 1.5 : 1}" />`,
      `<text x="${padX + 14}" y="${curY + 25}" font-family="Inter" font-size="15" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(apName)}</text>`
    );

    if (isRec) {
      const rw = Math.max(88, recLabel.length * 6.4 + 14);
      const rx = padX + 14 + Math.round(apName.length * 9) + 12;
      if (rx + rw < barX - 50) {
        parts.push(
          `<rect x="${rx}" y="${curY + 11}" width="${rw}" height="18" rx="9" fill="${CARD_THEME.verdantBg}" stroke="#1f6e52" stroke-width="1" />`,
          `<text x="${rx + rw / 2}" y="${curY + 23.5}" text-anchor="middle" font-family="Inter" font-size="9" font-weight="700" fill="${CARD_THEME.verdant}">${escapeXml(recLabel)}</text>`
        );
      }
    }

    const expected = `~${ap.expectedCoins} coins  •  ~${ap.expectedTokens} tokens${ap.scoutTreasureChancePct > 0 ? `  •  ${ap.scoutTreasureChancePct}% scout` : ''}`;
    parts.push(
      `<text x="${padX + 14}" y="${curY + 45}" font-family="Inter" font-size="11.5" font-weight="400" fill="${CARD_THEME.ash}">${escapeXml(expected)}</text>`,
      `<text x="${barX - 8}" y="${curY + 25}" text-anchor="end" font-family="Inter" font-size="14" font-weight="700" fill="${pal.color}">${ap.winChancePct}%</text>`,
      `<rect x="${barX}" y="${curY + 16}" width="${barW}" height="8" rx="4" fill="${CARD_THEME.surfaceRaised}" />`,
      `<rect x="${barX}" y="${curY + 16}" width="${fillW}" height="8" rx="4" fill="${pal.grad}" />`,
      `<text x="${width - padX - 14}" y="${curY + 45}" text-anchor="end" font-family="Inter" font-size="11" font-weight="700" fill="${pal.color}">${escapeXml(riskTxt)}</text>`
    );

    curY += apH + apGap;
  }

  parts.push(
    `<text x="${padX}" y="${height - 10}" font-family="Inter" font-size="10" font-weight="400" fill="${CARD_THEME.muted}">OnceButler Contracts</text>`,
    `<text x="${width - padX}" y="${height - 10}" text-anchor="end" font-family="Inter" font-size="10" font-weight="700" fill="${CARD_THEME.borderGold}">OnceButler RPG</text>`,
    `</svg>`
  );

  const rendered = await renderSvgToPng(parts.join('\n'), `contract_target:${guild.id}:${targetId}`, 870);
  return new AttachmentBuilder(rendered.buffer, { name: 'contract-target.png' });
}

export async function buildContractResultCard(
  guild: Guild,
  settings: GuildSettings,
  attempt: NonNullable<ContractAttemptResult['attempt']>
): Promise<AttachmentBuilder> {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const tCfg = getContractTarget(attempt.targetId);
  const tName = clipText(stripMarkdownAndEmoji(tRpg(locale, `rpg.contracts.target.${attempt.targetId}.name`)), 28);
  const statusLabel = attempt.won ? tRpg(locale, 'rpg.card.victory') : tRpg(locale, 'rpg.card.defeat');
  const accent = attempt.won ? CARD_THEME.verdant : CARD_THEME.blood;
  const accentBg = attempt.won ? CARD_THEME.verdantBg : CARD_THEME.bloodBg;
  const accentBorder = attempt.won ? '#1f6e52' : '#7f2428';

  const extras: string[] = [];
  if (attempt.won) {
    if (attempt.unlockedNextTier) extras.push(stripMarkdownAndEmoji(tRpg(locale, 'rpg.contracts.unlockedTier', { tier: attempt.unlockedNextTier })));
    if (attempt.unlockedChallenge) extras.push(stripMarkdownAndEmoji(tRpg(locale, 'rpg.contracts.unlockedChallenge')));
    if (attempt.tierRewardNowPending) extras.push(stripMarkdownAndEmoji(tRpg(locale, 'rpg.contracts.rewardNowPending', { tier: attempt.tierRewardNowPending })));
    if (attempt.challengeAchievementUnlocked) extras.push(stripMarkdownAndEmoji(tRpg(locale, 'rpg.contracts.challengeAchUnlocked')));
  } else {
    if (attempt.scoutTreasureFound) extras.push(stripMarkdownAndEmoji(tRpg(locale, 'rpg.contracts.scoutTreasure', { coins: attempt.scoutTreasureCoins, emoji: '' })));
    if (attempt.adviceKey) extras.push(stripMarkdownAndEmoji(tRpg(locale, `rpg.contracts.advice.${attempt.adviceKey}`)));
  }

  const width = 580;
  const padX = 18;
  const innerW = width - padX * 2;
  const extraH = extras.length > 0 ? extras.length * 24 + 14 : 0;
  const height = 186 + extraH;

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    svgDefs(),
    `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="15" fill="url(#bgGrad)" stroke="${accentBorder}" stroke-width="1.6" />`,
    `<rect x="2" y="2" width="${width - 4}" height="74" rx="14" fill="${accentBg}" />`,
    `<rect x="${padX}" y="17" width="44" height="44" rx="12" fill="${CARD_THEME.surface}" stroke="${accentBorder}" stroke-width="1.4" />`,
    svgIcon(attempt.won ? 'trophy' : 'shield', padX + 11, 28, accent, 22),
    `<text x="${padX + 54}" y="35" font-family="Inter" font-size="11.5" font-weight="700" fill="${accent}">${escapeXml(statusLabel)}</text>`,
    `<text x="${padX + 54}" y="56" font-family="Inter" font-size="20" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(tName)}</text>`,
    `<text x="${width - padX}" y="44" text-anchor="end" font-family="Inter" font-size="14" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(`${attempt.playerPower} vs ${attempt.enemyPower}`)}</text>`,
    `<text x="${width - padX}" y="60" text-anchor="end" font-family="Inter" font-size="11" font-weight="400" fill="${CARD_THEME.ash}">${escapeXml(`${attempt.winChancePct}%  •  -${attempt.energySpent} Energy`)}</text>`,
  ];

  // Rewards strip
  const rY = 90;
  const rGap = 10;
  const rW = Math.floor((innerW - rGap * 2) / 3);
  const chips = [
    { label: 'COINS', value: attempt.won ? `+${attempt.coinsEarned}` : attempt.scoutTreasureFound ? `+${attempt.scoutTreasureCoins}` : '0', color: CARD_THEME.emberGlow, border: CARD_THEME.borderGold },
    { label: 'XP', value: attempt.won ? `+${attempt.xpEarned}` : '0', color: CARD_THEME.sky, border: '#275978' },
    { label: 'TOKENS', value: attempt.won ? `+${attempt.tokensEarned}` : '0', color: CARD_THEME.verdant, border: '#1f6e52' },
  ];
  chips.forEach((c, idx) => {
    const cx = padX + idx * (rW + rGap);
    parts.push(
      `<rect x="${cx}" y="${rY}" width="${rW}" height="52" rx="11" fill="${CARD_THEME.surface}" stroke="${c.border}" stroke-width="1" />`,
      `<text x="${cx + rW / 2}" y="${rY + 19}" text-anchor="middle" font-family="Inter" font-size="10" font-weight="700" fill="${CARD_THEME.muted}">${c.label}</text>`,
      `<text x="${cx + rW / 2}" y="${rY + 41}" text-anchor="middle" font-family="Inter" font-size="18" font-weight="700" fill="${c.color}">${c.value}</text>`
    );
  });

  if (extras.length > 0) {
    const ey = rY + 62;
    parts.push(
      `<rect x="${padX}" y="${ey}" width="${innerW}" height="${extras.length * 24 + 8}" rx="10" fill="${CARD_THEME.surfaceAlt}" stroke="${CARD_THEME.border}" stroke-width="1" />`
    );
    extras.forEach((line, idx) => {
      parts.push(
        `<text x="${padX + 12}" y="${ey + 20 + idx * 24}" font-family="Inter" font-size="11.5" font-weight="700" fill="${attempt.won ? CARD_THEME.verdant : CARD_THEME.amber}">${escapeXml(clipText(line, 66))}</text>`
      );
    });
  }

  parts.push(
    `<text x="${padX}" y="${height - 10}" font-family="Inter" font-size="10" font-weight="400" fill="${CARD_THEME.muted}">${escapeXml(tCfg?.id ?? '')}</text>`,
    `<text x="${width - padX}" y="${height - 10}" text-anchor="end" font-family="Inter" font-size="10" font-weight="700" fill="${CARD_THEME.borderGold}">OnceButler RPG</text>`,
    `</svg>`
  );

  const rendered = await renderSvgToPng(parts.join('\n'), `contract_res:${guild.id}:${attempt.targetId}`, 870);
  return new AttachmentBuilder(rendered.buffer, { name: 'contract-result.png' });
}
