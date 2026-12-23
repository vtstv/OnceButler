// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Hero PNG Card View (Native Discord 580px Layout, 1.5x Retina)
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
import type { GuildSettings } from '../../database/repositories/settingsRepo.js';
import {
  RPG_ACHIEVEMENTS,
  getAchievementDef,
  getAchievementProgressMap,
  getUnlockedAchievements,
  type TitleBonus,
} from '../rpgAchievements.js';
import { RPG_CLASSES, RPG_PETS, getPetUpgradeCost, getUserPetCollection } from '../rpgClassesPets.js';
import { getPlainCurrencyLabel, resolveEconomyLocale, tRpg } from '../rpgFormat.js';
import {
  MOUNT_MAX_LEVEL,
  RPG_MOUNTS,
  getMountUnlockCost,
  getMountUpgradeCost,
  getUserMountCollection,
  isValidMountKey,
  type RpgMountDef,
} from '../rpgMounts.js';
import { renderSvgToPng } from './cardRenderer.js';
import {
  CARD_THEME,
  clipText,
  escapeXml,
  stripMarkdownAndEmoji,
  svgDefs,
  svgIcon,
} from './cardTheme.js';
import type { CardNotice } from './forgeCardView.js';

function formatPetBonusValue(
  pet: { workBonusPct: number; huntAtkPct: number; xpBonusPct: number; lootBonusPct: number },
  level: number
): string {
  if (pet.workBonusPct) return `+${pet.workBonusPct * level}%`;
  if (pet.huntAtkPct) return `+${pet.huntAtkPct * level}%`;
  if (pet.xpBonusPct) return `+${pet.xpBonusPct * level}%`;
  if (pet.lootBonusPct) return `+${pet.lootBonusPct * level}%`;
  return '';
}

function formatMountBonusValue(mount: RpgMountDef, level: number): string {
  const parts = [`−${Math.min(15, mount.huntCdPctPerLevel * level)}% CD`];
  if (mount.huntCoinsPctPerLevel) parts.push(`+${mount.huntCoinsPctPerLevel * level}% Coins`);
  if (mount.xpBonusPctPerLevel) parts.push(`+${mount.xpBonusPctPerLevel * level}% XP`);
  if (mount.critBonusPctPerLevel) parts.push(`+${mount.critBonusPctPerLevel * level}% CRIT`);
  if (mount.lootBonusPctPerLevel) parts.push(`+${mount.lootBonusPctPerLevel * level}% Loot`);
  return parts.join(' • ');
}

function formatMountBonusTransition(mount: RpgMountDef, curLv: number): string {
  const nextLv = curLv + 1;
  const cd = `−${Math.min(15, mount.huntCdPctPerLevel * curLv)}%→−${Math.min(15, mount.huntCdPctPerLevel * nextLv)}% CD`;
  if (mount.huntCoinsPctPerLevel) return `${cd}, +${mount.huntCoinsPctPerLevel * curLv}%→+${mount.huntCoinsPctPerLevel * nextLv}% Coins`;
  if (mount.xpBonusPctPerLevel) return `${cd}, +${mount.xpBonusPctPerLevel * curLv}%→+${mount.xpBonusPctPerLevel * nextLv}% XP`;
  if (mount.critBonusPctPerLevel) return `${cd}, +${mount.critBonusPctPerLevel * curLv}%→+${mount.critBonusPctPerLevel * nextLv}% CRIT`;
  if (mount.lootBonusPctPerLevel) return `${cd}, +${mount.lootBonusPctPerLevel * curLv}%→+${mount.lootBonusPctPerLevel * nextLv}% Loot`;
  return cd;
}

function formatShortTitleBonus(b: TitleBonus): string {
  const parts: string[] = [];
  if (b.atkFlat) parts.push(`ATK+${b.atkFlat}`);
  if (b.defFlat) parts.push(`DEF+${b.defFlat}`);
  if (b.hpFlat) parts.push(`HP+${b.hpFlat}`);
  if (b.critFlat) parts.push(`CRIT+${b.critFlat}%`);
  if (b.lootBonusPct) parts.push(`Loot+${b.lootBonusPct}%`);
  if (b.xpPct) parts.push(`XP+${b.xpPct}%`);
  if (b.huntCoinsPct) parts.push(`Coins+${b.huntCoinsPct}%`);
  if (b.workPct) parts.push(`Work+${b.workPct}%`);
  if (b.bossDmgPct) parts.push(`Boss+${b.bossDmgPct}%`);
  return parts.join(' ');
}

function levelPips(x: number, y: number, level: number, maxLevel: number, activeColor: string): string {
  const out: string[] = [];
  for (let i = 0; i < maxLevel; i++) {
    out.push(
      `<rect x="${x + i * 16}" y="${y}" width="12" height="5" rx="2.5" fill="${i < level ? activeColor : CARD_THEME.surfaceRaised}" />`
    );
  }
  return out.join('');
}

export async function buildHeroCardView(
  guild: Guild,
  userId: string,
  settings: GuildSettings,
  displayName?: string,
  notice?: CardNotice
) {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const plainCurrency = getPlainCurrencyLabel(settings);
  const w = getWallet(guild.id, userId);
  const ownedPets = getUserPetCollection(guild.id, userId);
  const ownedPetMap = new Map(ownedPets.map((op) => [op.petKey, op]));
  const ownedMounts = getUserMountCollection(guild.id, userId);
  const ownedMountMap = new Map(ownedMounts.map((om) => [om.mountKey, om]));
  const unlocked = getUnlockedAchievements(guild.id, userId);
  const progMap = getAchievementProgressMap(guild.id, userId);
  const petBaseCost = Math.max(0, settings.economyPetUnlockCost ?? 500);
  const mountBaseCost = getMountUnlockCost(settings);
  const classCost = settings.economyClassSwitchCost ?? 200;

  const activeTitleDef = w.activeTitle && unlocked.includes(w.activeTitle) ? getAchievementDef(w.activeTitle) : null;
  const heroName = clipText(stripMarkdownAndEmoji(displayName || tRpg(locale, 'rpg.card.heroLabel')), 18);
  const heroInitial = heroName.slice(0, 1).toUpperCase() || 'H';

  const noneLabel = tRpg(locale, 'rpg.panel.none');
  const classFieldLabel = tRpg(locale, 'rpg.panel.classField').toUpperCase();
  const petFieldLabel = tRpg(locale, 'rpg.panel.petField').toUpperCase();
  const mountFieldLabel = tRpg(locale, 'rpg.card.mountShort').toUpperCase();
  const achFieldLabel = stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.achField'));
  const activeLabel = tRpg(locale, 'rpg.card.active').toUpperCase();
  const nextLabel = tRpg(locale, 'rpg.card.next');

  // Compact 580x506 logical landscape ratio (~1.15:1) so Discord displays FULL 550px width!
  const width = 580;
  const padX = 18;
  const innerW = width - padX * 2;
  const headerH = 66;
  const noticeH = notice ? 38 : 0;
  const triadH = 104;
  const achHeaderH = 26;
  const achCols = 2;
  const achRows = Math.ceil(RPG_ACHIEVEMENTS.length / achCols);
  const achTileH = 42;
  const achGap = 6;
  const achGridH = achRows * (achTileH + achGap) - achGap;
  const footerH = 26;
  const height = headerH + noticeH + 10 + triadH + 10 + achHeaderH + achGridH + 10 + footerH;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    svgDefs(),
    `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="15" fill="url(#bgGrad)" stroke="${CARD_THEME.borderGold}" stroke-width="1.5" />`,
    `<rect x="2" y="2" width="${width - 4}" height="62" rx="14" fill="url(#headerGlow)" />`,
    `<rect x="${padX}" y="13" width="42" height="42" rx="12" fill="${CARD_THEME.surfaceRaised}" stroke="${CARD_THEME.ember}" stroke-width="1.6" />`,
    `<text x="${padX + 21}" y="41" text-anchor="middle" font-family="Inter" font-size="20" font-weight="700" fill="${CARD_THEME.emberGlow}">${escapeXml(heroInitial)}</text>`,
    `<text x="${padX + 52}" y="33" font-family="Inter" font-size="19" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(heroName)}</text>`
  );

  if (activeTitleDef) {
    const tBonus = formatShortTitleBonus(activeTitleDef.titleBonus);
    const tLabel = `${activeTitleDef.title[locale]}${tBonus ? `  •  ${tBonus}` : ''}`;
    parts.push(
      svgIcon('star', padX + 52, 41, CARD_THEME.ember, 13),
      `<text x="${padX + 68}" y="52" font-family="Inter" font-size="11" font-weight="700" fill="${CARD_THEME.emberGlow}">${escapeXml(clipText(tLabel, 32))}</text>`
    );
  } else {
    parts.push(
      `<text x="${padX + 52}" y="52" font-family="Inter" font-size="11" font-weight="400" fill="${CARD_THEME.muted}">${escapeXml(`${tRpg(locale, 'rpg.panel.titleField')}: ${noneLabel}`)}</text>`
    );
  }

  const achText = `${unlocked.length}/${RPG_ACHIEVEMENTS.length}`;
  const shardsText = String(w.shards.toLocaleString());
  const coinsText = String(w.balance.toLocaleString());
  const pillAchW = 70;
  const pillShardW = Math.max(64, 34 + shardsText.length * 8.2);
  const pillCoinW = Math.max(72, 34 + coinsText.length * 8.5);
  const pillAchX = width - padX - pillAchW;
  const pillShardX = pillAchX - 6 - pillShardW;
  const pillCoinX = pillShardX - 6 - pillCoinW;

  parts.push(
    `<rect x="${pillCoinX}" y="18" width="${pillCoinW}" height="32" rx="16" fill="${CARD_THEME.surface}" stroke="${CARD_THEME.borderGold}" stroke-width="1.2" />`,
    svgIcon('coin', pillCoinX + 9, 26, CARD_THEME.ember, 16),
    `<text x="${pillCoinX + 28}" y="39" font-family="Inter" font-size="13" font-weight="700" fill="${CARD_THEME.emberGlow}">${escapeXml(coinsText)}</text>`,
    `<rect x="${pillShardX}" y="18" width="${pillShardW}" height="32" rx="16" fill="${CARD_THEME.surface}" stroke="#5b3fa0" stroke-width="1.2" />`,
    svgIcon('shard', pillShardX + 9, 26, CARD_THEME.arcane, 16),
    `<text x="${pillShardX + 28}" y="39" font-family="Inter" font-size="13" font-weight="700" fill="${CARD_THEME.arcane}">${escapeXml(shardsText)}</text>`,
    `<rect x="${pillAchX}" y="18" width="${pillAchW}" height="32" rx="16" fill="${CARD_THEME.surface}" stroke="#1f6e52" stroke-width="1.2" />`,
    svgIcon('trophy', pillAchX + 9, 26, CARD_THEME.verdant, 15),
    `<text x="${pillAchX + 28}" y="39" font-family="Inter" font-size="12.5" font-weight="700" fill="${CARD_THEME.verdant}">${escapeXml(achText)}</text>`,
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
      `<rect x="${padX}" y="${curY}" width="${innerW}" height="30" rx="8" fill="${tone.bg}" stroke="${tone.border}" stroke-width="1" />`,
      svgIcon(tone.icon, padX + 9, curY + 7, tone.fg, 16),
      `<text x="${padX + 30}" y="${curY + 20}" font-family="Inter" font-size="12" font-weight="700" fill="${tone.fg}">${escapeXml(clipText(stripMarkdownAndEmoji(notice.text), 62))}</text>`
    );
    curY += noticeH;
  } else {
    curY += 4;
  }

  // 3-Column Build Cards
  const colGap = 8;
  const colW = Math.floor((innerW - colGap * 2) / 3);
  const c1x = padX;
  const c2x = padX + colW + colGap;
  const c3x = padX + (colW + colGap) * 2;

  // Class Card
  const clsDef = w.rpgClass !== 'none' ? RPG_CLASSES[w.rpgClass] : null;
  parts.push(
    `<rect x="${c1x}" y="${curY}" width="${colW}" height="${triadH}" rx="12" fill="${CARD_THEME.surface}" stroke="${clsDef ? '#275978' : CARD_THEME.border}" stroke-width="1.2" />`,
    `<rect x="${c1x + 10}" y="${curY + 10}" width="24" height="24" rx="7" fill="${CARD_THEME.skyBg}" />`,
    svgIcon('shield', c1x + 15, curY + 15, CARD_THEME.sky, 14),
    `<text x="${c1x + 40}" y="${curY + 26}" font-family="Inter" font-size="10" font-weight="700" fill="${CARD_THEME.sky}">${escapeXml(classFieldLabel)}</text>`,
    `<text x="${c1x + 10}" y="${curY + 53}" font-family="Inter" font-size="15" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(clipText(clsDef ? clsDef.label[locale] : noneLabel, 14))}</text>`,
    `<text x="${c1x + 10}" y="${curY + 72}" font-family="Inter" font-size="10.5" font-weight="400" fill="${CARD_THEME.ash}">${escapeXml(clipText(clsDef ? stripMarkdownAndEmoji(clsDef.desc[locale]) : '—', 26))}</text>`,
    svgIcon('coin', c1x + 10, curY + 81, CARD_THEME.muted, 13),
    `<text x="${c1x + 27}" y="${curY + 92}" font-family="Inter" font-size="10.5" font-weight="700" fill="${CARD_THEME.muted}">${classCost}</text>`
  );

  // Pet Card
  const petDef = w.petKey ? RPG_PETS[w.petKey] : null;
  const petLv = petDef ? Math.max(1, Math.min(5, w.petLevel || 1)) : 0;
  parts.push(
    `<rect x="${c2x}" y="${curY}" width="${colW}" height="${triadH}" rx="12" fill="${CARD_THEME.surface}" stroke="${petDef ? '#1f6e52' : CARD_THEME.border}" stroke-width="1.2" />`,
    `<rect x="${c2x + 10}" y="${curY + 10}" width="24" height="24" rx="7" fill="${CARD_THEME.verdantBg}" />`,
    svgIcon('pet', c2x + 15, curY + 15, CARD_THEME.verdant, 14),
    `<text x="${c2x + 40}" y="${curY + 26}" font-family="Inter" font-size="10" font-weight="700" fill="${CARD_THEME.verdant}">${escapeXml(petFieldLabel)}</text>`,
    `<text x="${c2x + colW - 10}" y="${curY + 26}" text-anchor="end" font-family="Inter" font-size="10.5" font-weight="700" fill="${petDef ? CARD_THEME.verdant : CARD_THEME.muted}">${petDef ? `Lv.${petLv}` : '—'}</text>`,
    `<text x="${c2x + 10}" y="${curY + 53}" font-family="Inter" font-size="15" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(clipText(petDef ? petDef.label[locale] : noneLabel, 14))}</text>`,
    levelPips(c2x + 10, curY + 60, petLv, 5, CARD_THEME.verdant)
  );
  if (petDef) {
    const cleanPetDesc = stripMarkdownAndEmoji(petDef.desc[locale]).replace(/\s*\/\s*(ур\.|lv\.|st\.).*$/i, '').trim();
    parts.push(
      `<text x="${c2x + 10}" y="${curY + 78}" font-family="Inter" font-size="10.5" font-weight="700" fill="${CARD_THEME.ash}">${escapeXml(clipText(`${formatPetBonusValue(petDef, petLv)} ${cleanPetDesc.replace(/^\+\d+%\s*/, '')}`, 24))}</text>`
    );
    if (petLv < 5) {
      const pc = getPetUpgradeCost(petLv, settings);
      parts.push(
        `<text x="${c2x + 10}" y="${curY + 94}" font-family="Inter" font-size="10" font-weight="700" fill="${CARD_THEME.emberGlow}">${escapeXml(`${nextLabel}: ${pc.costCoins} • ${pc.costShards} sh.`)}</text>`
      );
    } else {
      parts.push(`<text x="${c2x + 10}" y="${curY + 94}" font-family="Inter" font-size="10.5" font-weight="700" fill="${CARD_THEME.ember}">MAX</text>`);
    }
  } else {
    parts.push(
      svgIcon('coin', c2x + 10, curY + 81, CARD_THEME.muted, 13),
      `<text x="${c2x + 27}" y="${curY + 92}" font-family="Inter" font-size="10.5" font-weight="700" fill="${CARD_THEME.muted}">${petBaseCost}</text>`
    );
  }

  // Mount Card
  const mountDef = isValidMountKey(w.mountKey) ? RPG_MOUNTS[w.mountKey] : null;
  const mountLv = mountDef ? Math.max(1, Math.min(MOUNT_MAX_LEVEL, w.mountLevel || 1)) : 0;
  parts.push(
    `<rect x="${c3x}" y="${curY}" width="${colW}" height="${triadH}" rx="12" fill="${CARD_THEME.surface}" stroke="${mountDef ? CARD_THEME.borderGold : CARD_THEME.border}" stroke-width="1.2" />`,
    `<rect x="${c3x + 10}" y="${curY + 10}" width="24" height="24" rx="7" fill="${CARD_THEME.amberBg}" />`,
    svgIcon('mount', c3x + 15, curY + 15, CARD_THEME.ember, 14),
    `<text x="${c3x + 40}" y="${curY + 26}" font-family="Inter" font-size="10" font-weight="700" fill="${CARD_THEME.ember}">${escapeXml(clipText(mountFieldLabel, 11))}</text>`,
    `<text x="${c3x + colW - 10}" y="${curY + 26}" text-anchor="end" font-family="Inter" font-size="10.5" font-weight="700" fill="${mountDef ? CARD_THEME.emberGlow : CARD_THEME.muted}">${mountDef ? `Lv.${mountLv}` : '—'}</text>`,
    `<text x="${c3x + 10}" y="${curY + 53}" font-family="Inter" font-size="15" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(clipText(mountDef ? mountDef.label[locale] : noneLabel, 14))}</text>`,
    levelPips(c3x + 10, curY + 60, mountLv, MOUNT_MAX_LEVEL, CARD_THEME.ember)
  );
  if (mountDef) {
    parts.push(
      `<text x="${c3x + 10}" y="${curY + 78}" font-family="Inter" font-size="10.5" font-weight="700" fill="${CARD_THEME.ash}">${escapeXml(clipText(formatMountBonusValue(mountDef, mountLv), 24))}</text>`
    );
    if (mountLv < MOUNT_MAX_LEVEL) {
      const mc = getMountUpgradeCost(mountLv, settings);
      parts.push(
        `<text x="${c3x + 10}" y="${curY + 94}" font-family="Inter" font-size="10" font-weight="700" fill="${CARD_THEME.emberGlow}">${escapeXml(`${nextLabel}: ${mc.costCoins} • ${mc.costShards} sh.`)}</text>`
      );
    } else {
      parts.push(`<text x="${c3x + 10}" y="${curY + 94}" font-family="Inter" font-size="10.5" font-weight="700" fill="${CARD_THEME.ember}">MAX</text>`);
    }
  } else {
    parts.push(
      svgIcon('coin', c3x + 10, curY + 81, CARD_THEME.muted, 13),
      `<text x="${c3x + 27}" y="${curY + 92}" font-family="Inter" font-size="10.5" font-weight="700" fill="${CARD_THEME.muted}">${mountBaseCost}</text>`
    );
  }

  curY += triadH + 10;

  // Achievements section header + progress bar
  const achRatio = RPG_ACHIEVEMENTS.length > 0 ? unlocked.length / RPG_ACHIEVEMENTS.length : 0;
  const achBarW = 120;
  const achFillW = Math.max(achRatio > 0 ? 6 : 0, Math.round(achBarW * achRatio));
  parts.push(
    svgIcon('trophy', padX, curY + 1, CARD_THEME.ember, 17),
    `<text x="${padX + 24}" y="${curY + 15}" font-family="Inter" font-size="14" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(achFieldLabel)}</text>`,
    `<text x="${width - padX - achBarW - 10}" y="${curY + 15}" text-anchor="end" font-family="Inter" font-size="11.5" font-weight="700" fill="${CARD_THEME.emberGlow}">${escapeXml(achText)}</text>`,
    `<rect x="${width - padX - achBarW}" y="${curY + 7}" width="${achBarW}" height="7" rx="3.5" fill="${CARD_THEME.surfaceRaised}" />`,
    `<rect x="${width - padX - achBarW}" y="${curY + 7}" width="${achFillW}" height="7" rx="3.5" fill="url(#goldBar)" />`
  );
  curY += achHeaderH;

  // Compact 2-column achievement grid
  const tileW = Math.floor((innerW - achGap) / 2);
  for (let i = 0; i < RPG_ACHIEVEMENTS.length; i++) {
    const a = RPG_ACHIEVEMENTS[i];
    const col = i % 2;
    const row = Math.floor(i / 2);
    const tx = padX + col * (tileW + achGap);
    const ty = curY + row * (achTileH + achGap);
    const done = unlocked.includes(a.id);
    const isActive = done && w.activeTitle === a.id;
    const prog = progMap[a.id];
    const bonusStr = formatShortTitleBonus(a.titleBonus);

    const tileBg = done ? CARD_THEME.surface : '#10131d';
    const tileBorder = isActive ? CARD_THEME.ember : done ? '#1f6e52' : '#23283a';
    const iconBg = isActive ? CARD_THEME.amberBg : done ? CARD_THEME.verdantBg : '#171b27';
    const iconColor = isActive ? CARD_THEME.emberGlow : done ? CARD_THEME.verdant : CARD_THEME.muted;
    const iconName = isActive ? 'star' : done ? 'check' : 'lock';

    const maxTitleChars = isActive ? 17 : bonusStr.length > 14 ? 15 : bonusStr.length > 8 ? 17 : 21;
    parts.push(
      `<rect x="${tx}" y="${ty}" width="${tileW}" height="${achTileH}" rx="9" fill="${tileBg}" stroke="${tileBorder}" stroke-width="${isActive ? 1.5 : 1}" />`,
      `<rect x="${tx + 8}" y="${ty + 8}" width="26" height="26" rx="7" fill="${iconBg}" />`,
      svgIcon(iconName, tx + 14, ty + 14, iconColor, 14),
      `<text x="${tx + 41}" y="${ty + 19}" font-family="Inter" font-size="11.5" font-weight="700" fill="${done ? CARD_THEME.parchment : CARD_THEME.muted}">${escapeXml(clipText(a.title[locale], maxTitleChars))}</text>`
    );

    if (isActive) {
      parts.push(
        `<rect x="${tx + tileW - 56}" y="${ty + 7}" width="48" height="15" rx="5" fill="${CARD_THEME.amberBg}" stroke="${CARD_THEME.borderGold}" stroke-width="1" />`,
        `<text x="${tx + tileW - 32}" y="${ty + 18}" text-anchor="middle" font-family="Inter" font-size="8.5" font-weight="700" fill="${CARD_THEME.emberGlow}">${escapeXml(activeLabel)}</text>`
      );
    } else if (bonusStr) {
      parts.push(
        `<text x="${tx + tileW - 8}" y="${ty + 18}" text-anchor="end" font-family="Inter" font-size="8.5" font-weight="700" fill="${done ? CARD_THEME.verdant : '#687087'}">${escapeXml(clipText(bonusStr, 17))}</text>`
      );
    }

    if (done) {
      parts.push(
        `<text x="${tx + 41}" y="${ty + 33}" font-family="Inter" font-size="10" font-weight="400" fill="${CARD_THEME.ash}">${escapeXml(clipText(stripMarkdownAndEmoji(a.desc[locale]), 32))}</text>`
      );
    } else if (prog && prog.target > 1) {
      const pct = Math.min(1, Math.max(0, prog.current / prog.target));
      const pBarW = 48;
      const pFillW = Math.max(pct > 0 ? 4 : 0, Math.round(pBarW * pct));
      parts.push(
        `<text x="${tx + 41}" y="${ty + 33}" font-family="Inter" font-size="9.5" font-weight="400" fill="#687087">${escapeXml(clipText(stripMarkdownAndEmoji(a.desc[locale]), 18))}</text>`,
        `<text x="${tx + tileW - pBarW - 14}" y="${ty + 34}" text-anchor="end" font-family="Inter" font-size="9.5" font-weight="700" fill="${CARD_THEME.muted}">${prog.current}/${prog.target}</text>`,
        `<rect x="${tx + tileW - pBarW - 8}" y="${ty + 28}" width="${pBarW}" height="4" rx="2" fill="${CARD_THEME.surfaceRaised}" />`,
        `<rect x="${tx + tileW - pBarW - 8}" y="${ty + 28}" width="${pFillW}" height="4" rx="2" fill="#4f5d80" />`
      );
    } else {
      parts.push(
        `<text x="${tx + 41}" y="${ty + 33}" font-family="Inter" font-size="9.5" font-weight="400" fill="#687087">${escapeXml(clipText(stripMarkdownAndEmoji(a.desc[locale]), 32))}</text>`
      );
    }
  }

  parts.push(
    `<text x="${padX}" y="${height - 10}" font-family="Inter" font-size="10" font-weight="400" fill="${CARD_THEME.muted}">${escapeXml(`${tRpg(locale, 'rpg.panel.classField')}: ${classCost} • ${tRpg(locale, 'rpg.panel.petField')}: ${petBaseCost} • ${tRpg(locale, 'rpg.panel.mountField')}: ${mountBaseCost}`)}</text>`,
    `<text x="${width - padX}" y="${height - 10}" text-anchor="end" font-family="Inter" font-size="10" font-weight="700" fill="${CARD_THEME.borderGold}">OnceButler RPG</text>`,
    `</svg>`
  );

  // Render at 1.5x (870px wide) — crisp Retina while matching Discord's ~550px width.
  const rendered = await renderSvgToPng(parts.join('\n'), `hero:${guild.id}`, 870);
  const file = new AttachmentBuilder(rendered.buffer, { name: 'hero.png' });

  // Exact same component order: [0] class, [1] pet, [2] title, [3] mount, [4] personal UI mode toggle
  const components: Array<ActionRowBuilder<StringSelectMenuBuilder | ButtonBuilder>> = [];
  if (settings.economyEnableClasses) {
    components.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('rpg_class:select')
          .setPlaceholder(tRpg(locale, 'rpg.panel.classPlaceholder'))
          .addOptions(
            Object.values(RPG_CLASSES).map(c =>
              new StringSelectMenuOptionBuilder()
                .setLabel(c.label[locale])
                .setValue(c.key)
                .setEmoji(c.emoji)
                .setDescription(stripMarkdownAndEmoji(c.desc[locale]).slice(0, 100))
                .setDefault(w.rpgClass === c.key)
            )
          )
      )
    );
  }
  if (settings.economyEnablePets) {
    components.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('rpg_pet:select')
          .setPlaceholder(tRpg(locale, 'rpg.panel.petPlaceholder'))
          .addOptions(
            Object.values(RPG_PETS).map(p => {
              const isActive = w.petKey === p.key;
              const ownedEntry = ownedPetMap.get(p.key);
              if (isActive && w.petLevel >= 5) {
                return new StringSelectMenuOptionBuilder()
                  .setLabel(`${p.label[locale]}${tRpg(locale, 'rpg.panel.petMaxSuffix')}`.slice(0, 100))
                  .setValue(`select:${p.key}`)
                  .setEmoji(p.emoji)
                  .setDescription(stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.petMaxDesc', { bonus: formatPetBonusValue(p, 5) })).slice(0, 100));
              }
              if (isActive) {
                const { costCoins: upCoins, costShards: upShards } = getPetUpgradeCost(w.petLevel, settings);
                const bonus = `${formatPetBonusValue(p, w.petLevel)}→${formatPetBonusValue(p, w.petLevel + 1)}`;
                return new StringSelectMenuOptionBuilder()
                  .setLabel(`${p.label[locale]}${tRpg(locale, 'rpg.panel.petUpgradeSuffix', { level: w.petLevel, next: w.petLevel + 1 })}`.slice(0, 100))
                  .setValue(`upgrade:${p.key}:${w.petLevel}:${upCoins}:${upShards}`)
                  .setEmoji(p.emoji)
                  .setDescription(stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.petUpgradeDesc', { coins: upCoins, emoji: plainCurrency, shards: upShards, bonus })).slice(0, 100));
              }
              if (ownedEntry) {
                return new StringSelectMenuOptionBuilder()
                  .setLabel(`${p.label[locale]} (Lv.${ownedEntry.level})`.slice(0, 100))
                  .setValue(`select:${p.key}`)
                  .setEmoji(p.emoji)
                  .setDescription(stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.petSwitchDesc', { level: ownedEntry.level, bonus: formatPetBonusValue(p, ownedEntry.level) })).slice(0, 100));
              }
              return new StringSelectMenuOptionBuilder()
                .setLabel(p.label[locale].slice(0, 100))
                .setValue(`buy:${p.key}`)
                .setEmoji(p.emoji)
                .setDescription(stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.petAdoptDesc', { coins: petBaseCost, emoji: plainCurrency, bonus: p.desc[locale] })).slice(0, 100));
            })
          )
      )
    );
  }
  if (unlocked.length > 0) {
    const titleOptions: StringSelectMenuOptionBuilder[] = [
      new StringSelectMenuOptionBuilder()
        .setLabel(tRpg(locale, 'rpg.panel.titleUnequip'))
        .setValue('none')
        .setEmoji('✖️')
        .setDescription(tRpg(locale, 'rpg.panel.titleUnequipDesc').slice(0, 100))
        .setDefault(!w.activeTitle || !unlocked.includes(w.activeTitle)),
    ];
    for (const ach of RPG_ACHIEVEMENTS) {
      if (!unlocked.includes(ach.id)) continue;
      if (titleOptions.length >= 25) break;
      const bonusStr = formatShortTitleBonus(ach.titleBonus);
      titleOptions.push(
        new StringSelectMenuOptionBuilder()
          .setLabel(ach.title[locale].slice(0, 100))
          .setValue(ach.id)
          .setEmoji(ach.emoji)
          .setDescription((bonusStr || stripMarkdownAndEmoji(ach.desc[locale])).slice(0, 100))
          .setDefault(w.activeTitle === ach.id)
      );
    }
    components.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('rpg_title:select')
          .setPlaceholder(tRpg(locale, 'rpg.panel.titlePlaceholder'))
          .addOptions(titleOptions)
      )
    );
  }
  if (settings.economyEnableRpg) {
    components.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('rpg_mount:select')
          .setPlaceholder(tRpg(locale, 'rpg.panel.mountPlaceholder'))
          .addOptions(
            Object.values(RPG_MOUNTS).map((m) => {
              const isActive = w.mountKey === m.key;
              const ownedEntry = ownedMountMap.get(m.key);
              const mLv = Math.max(1, Math.min(MOUNT_MAX_LEVEL, w.mountLevel || 1));
              if (isActive && mLv >= MOUNT_MAX_LEVEL) {
                return new StringSelectMenuOptionBuilder()
                  .setLabel(`${m.label[locale]}${tRpg(locale, 'rpg.panel.mountMaxSuffix')}`.slice(0, 100))
                  .setValue(`select:${m.key}`)
                  .setEmoji(m.emoji)
                  .setDescription(stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.mountMaxDesc', { bonus: formatMountBonusValue(m, MOUNT_MAX_LEVEL) })).slice(0, 100));
              }
              if (isActive) {
                const { costCoins: upCoins, costShards: upShards } = getMountUpgradeCost(mLv, settings);
                const bonus = formatMountBonusTransition(m, mLv);
                return new StringSelectMenuOptionBuilder()
                  .setLabel(`${m.label[locale]}${tRpg(locale, 'rpg.panel.mountUpgradeSuffix', { level: mLv, next: mLv + 1 })}`.slice(0, 100))
                  .setValue(`upgrade:${m.key}:${mLv}:${upCoins}:${upShards}`)
                  .setEmoji(m.emoji)
                  .setDescription(stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.mountUpgradeDesc', { coins: upCoins, emoji: plainCurrency, shards: upShards, bonus })).slice(0, 100));
              }
              if (ownedEntry) {
                return new StringSelectMenuOptionBuilder()
                  .setLabel(`${m.label[locale]} (Lv.${ownedEntry.level})`.slice(0, 100))
                  .setValue(`select:${m.key}`)
                  .setEmoji(m.emoji)
                  .setDescription(stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.mountSwitchDesc', { level: ownedEntry.level, bonus: formatMountBonusValue(m, ownedEntry.level) })).slice(0, 100));
              }
              return new StringSelectMenuOptionBuilder()
                .setLabel(m.label[locale].slice(0, 100))
                .setValue(`buy:${m.key}`)
                .setEmoji(m.emoji)
                .setDescription(stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.mountAdoptDesc', { coins: mountBaseCost, emoji: plainCurrency, bonus: m.desc[locale] })).slice(0, 100));
            })
          )
      )
    );
  }

  if (components.length < 5) {
    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId('rpg_hero:ui_mode:text')
          .setLabel(tRpg(locale, 'rpg.hero.switchToText'))
          .setEmoji('📝')
          .setStyle(ButtonStyle.Secondary)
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
