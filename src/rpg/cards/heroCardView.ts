// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Hero PNG Card View (Experimental Feature Flag)
// Licensed under MIT License

import {
  ActionRowBuilder,
  AttachmentBuilder,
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
    const filled = i < level;
    out.push(
      `<rect x="${x + i * 22}" y="${y}" width="17" height="6" rx="3" fill="${filled ? activeColor : CARD_THEME.surfaceRaised}" />`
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
  const heroName = clipText(stripMarkdownAndEmoji(displayName || tRpg(locale, 'rpg.card.heroLabel')), 24);
  const heroInitial = heroName.slice(0, 1).toUpperCase() || 'H';

  const noneLabel = tRpg(locale, 'rpg.panel.none');
  const classFieldLabel = tRpg(locale, 'rpg.panel.classField').toUpperCase();
  const petFieldLabel = tRpg(locale, 'rpg.panel.petField').toUpperCase();
  const mountFieldLabel = tRpg(locale, 'rpg.panel.mountField').toUpperCase();
  const achFieldLabel = stripMarkdownAndEmoji(tRpg(locale, 'rpg.panel.achField'));
  const activeLabel = tRpg(locale, 'rpg.card.active').toUpperCase();
  const nextLabel = tRpg(locale, 'rpg.card.next');

  const width = 920;
  const padX = 28;
  const innerW = width - padX * 2;
  const headerH = 98;
  const noticeH = notice ? 46 : 0;
  const triadH = 148;
  const achHeaderH = 44;
  const achCols = 2;
  const achRows = Math.ceil(RPG_ACHIEVEMENTS.length / achCols);
  const achTileH = 60;
  const achGap = 10;
  const achGridH = achRows * (achTileH + achGap) - achGap;
  const footerH = 40;
  const height = headerH + noticeH + 14 + triadH + 18 + achHeaderH + achGridH + 22 + footerH;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    svgDefs(),
    `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="18" fill="url(#bgGrad)" stroke="${CARD_THEME.borderGold}" stroke-width="1.5" />`,
    `<rect x="2" y="2" width="${width - 4}" height="92" rx="16" fill="url(#headerGlow)" />`,
    // Emblem crest
    `<rect x="${padX}" y="20" width="56" height="56" rx="16" fill="${CARD_THEME.surfaceRaised}" stroke="${CARD_THEME.ember}" stroke-width="1.8" />`,
    `<text x="${padX + 28}" y="56" text-anchor="middle" font-family="Inter" font-size="25" font-weight="700" fill="${CARD_THEME.emberGlow}">${escapeXml(heroInitial)}</text>`,
    `<text x="${padX + 72}" y="44" font-family="Inter" font-size="22" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(heroName)}</text>`
  );

  // Active title subtitle
  if (activeTitleDef) {
    const tBonus = formatShortTitleBonus(activeTitleDef.titleBonus);
    const tLabel = `${activeTitleDef.title[locale]}${tBonus ? `  •  ${tBonus}` : ''}`;
    parts.push(
      svgIcon('star', padX + 72, 53, CARD_THEME.ember, 15),
      `<text x="${padX + 92}" y="65" font-family="Inter" font-size="12.5" font-weight="600" fill="${CARD_THEME.emberGlow}">${escapeXml(clipText(tLabel, 48))}</text>`
    );
  } else {
    parts.push(
      `<text x="${padX + 72}" y="65" font-family="Inter" font-size="12" font-weight="400" fill="${CARD_THEME.muted}">${escapeXml(`${tRpg(locale, 'rpg.panel.titleField')}: ${noneLabel}`)}</text>`
    );
  }

  // Right pills: Coins, Shards, Achievements
  const achText = `${unlocked.length}/${RPG_ACHIEVEMENTS.length}`;
  const shardsText = String(w.shards.toLocaleString());
  const coinsText = String(w.balance.toLocaleString());
  const pillAchW = 86;
  const pillShardW = Math.max(82, 42 + shardsText.length * 8.5);
  const pillCoinW = Math.max(92, 42 + coinsText.length * 8.5);
  const pillAchX = width - padX - pillAchW;
  const pillShardX = pillAchX - 10 - pillShardW;
  const pillCoinX = pillShardX - 10 - pillCoinW;

  parts.push(
    `<rect x="${pillCoinX}" y="30" width="${pillCoinW}" height="36" rx="18" fill="${CARD_THEME.surface}" stroke="${CARD_THEME.borderGold}" stroke-width="1.2" />`,
    svgIcon('coin', pillCoinX + 12, 39, CARD_THEME.ember, 18),
    `<text x="${pillCoinX + 36}" y="53" font-family="Inter" font-size="14" font-weight="700" fill="${CARD_THEME.emberGlow}">${escapeXml(coinsText)}</text>`,
    `<rect x="${pillShardX}" y="30" width="${pillShardW}" height="36" rx="18" fill="${CARD_THEME.surface}" stroke="#5b3fa0" stroke-width="1.2" />`,
    svgIcon('shard', pillShardX + 12, 39, CARD_THEME.arcane, 18),
    `<text x="${pillShardX + 36}" y="53" font-family="Inter" font-size="14" font-weight="700" fill="${CARD_THEME.arcane}">${escapeXml(shardsText)}</text>`,
    `<rect x="${pillAchX}" y="30" width="${pillAchW}" height="36" rx="18" fill="${CARD_THEME.surface}" stroke="#1f6e52" stroke-width="1.2" />`,
    svgIcon('trophy', pillAchX + 12, 39, CARD_THEME.verdant, 18),
    `<text x="${pillAchX + 36}" y="53" font-family="Inter" font-size="13.5" font-weight="700" fill="${CARD_THEME.verdant}">${escapeXml(achText)}</text>`,
    `<line x1="${padX}" y1="92" x2="${width - padX}" y2="92" stroke="${CARD_THEME.border}" stroke-width="1" />`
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

  // 3-Column Cards: Class, Pet, Mount
  const colGap = 12;
  const colW = Math.floor((innerW - colGap * 2) / 3);
  const c1x = padX;
  const c2x = padX + colW + colGap;
  const c3x = padX + (colW + colGap) * 2;

  // Class Card
  const clsDef = w.rpgClass !== 'none' ? RPG_CLASSES[w.rpgClass] : null;
  parts.push(
    `<rect x="${c1x}" y="${curY}" width="${colW}" height="${triadH}" rx="14" fill="${CARD_THEME.surface}" stroke="${clsDef ? '#275978' : CARD_THEME.border}" stroke-width="1.2" />`,
    `<rect x="${c1x + 14}" y="${curY + 14}" width="32" height="32" rx="9" fill="${CARD_THEME.skyBg}" />`,
    svgIcon('shield', c1x + 21, curY + 21, CARD_THEME.sky, 18),
    `<text x="${c1x + 56}" y="${curY + 34}" font-family="Inter" font-size="11" font-weight="700" fill="${CARD_THEME.sky}">${escapeXml(classFieldLabel)}</text>`,
    `<text x="${c1x + 14}" y="${curY + 72}" font-family="Inter" font-size="17" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(clipText(clsDef ? clsDef.label[locale] : noneLabel, 20))}</text>`,
    `<text x="${c1x + 14}" y="${curY + 96}" font-family="Inter" font-size="10.5" font-weight="400" fill="${CARD_THEME.ash}">${escapeXml(clipText(clsDef ? stripMarkdownAndEmoji(clsDef.desc[locale]) : '—', 42))}</text>`,
    svgIcon('coin', c1x + 14, curY + 118, CARD_THEME.muted, 14),
    `<text x="${c1x + 33}" y="${curY + 129}" font-family="Inter" font-size="11" font-weight="700" fill="${CARD_THEME.muted}">${classCost}</text>`
  );

  // Pet Card
  const petDef = w.petKey ? RPG_PETS[w.petKey] : null;
  const petLv = petDef ? Math.max(1, Math.min(5, w.petLevel || 1)) : 0;
  parts.push(
    `<rect x="${c2x}" y="${curY}" width="${colW}" height="${triadH}" rx="14" fill="${CARD_THEME.surface}" stroke="${petDef ? '#1f6e52' : CARD_THEME.border}" stroke-width="1.2" />`,
    `<rect x="${c2x + 14}" y="${curY + 14}" width="32" height="32" rx="9" fill="${CARD_THEME.verdantBg}" />`,
    svgIcon('pet', c2x + 21, curY + 21, CARD_THEME.verdant, 18),
    `<text x="${c2x + 56}" y="${curY + 34}" font-family="Inter" font-size="11" font-weight="700" fill="${CARD_THEME.verdant}">${escapeXml(petFieldLabel)}</text>`,
    `<text x="${c2x + colW - 14}" y="${curY + 34}" text-anchor="end" font-family="Inter" font-size="11.5" font-weight="700" fill="${petDef ? CARD_THEME.verdant : CARD_THEME.muted}">${petDef ? `Lv.${petLv}/5` : '—'}</text>`,
    `<text x="${c2x + 14}" y="${curY + 72}" font-family="Inter" font-size="17" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(clipText(petDef ? petDef.label[locale] : noneLabel, 20))}</text>`,
    levelPips(c2x + 14, curY + 84, petLv, 5, CARD_THEME.verdant)
  );
  if (petDef) {
    parts.push(
      `<text x="${c2x + 14}" y="${curY + 109}" font-family="Inter" font-size="11.5" font-weight="600" fill="${CARD_THEME.ash}">${escapeXml(clipText(`${formatPetBonusValue(petDef, petLv)} • ${stripMarkdownAndEmoji(petDef.desc[locale])}`, 32))}</text>`
    );
    if (petLv < 5) {
      const pc = getPetUpgradeCost(petLv, settings);
      parts.push(
        `<text x="${c2x + 14}" y="${curY + 130}" font-family="Inter" font-size="11" font-weight="600" fill="${CARD_THEME.emberGlow}">${escapeXml(`${nextLabel}: ${pc.costCoins} • ${pc.costShards} sh.`)}</text>`
      );
    } else {
      parts.push(`<text x="${c2x + 14}" y="${curY + 130}" font-family="Inter" font-size="11" font-weight="700" fill="${CARD_THEME.ember}">MAX</text>`);
    }
  } else {
    parts.push(
      svgIcon('coin', c2x + 14, curY + 118, CARD_THEME.muted, 14),
      `<text x="${c2x + 33}" y="${curY + 129}" font-family="Inter" font-size="11" font-weight="700" fill="${CARD_THEME.muted}">${petBaseCost}</text>`
    );
  }

  // Mount Card
  const mountDef = isValidMountKey(w.mountKey) ? RPG_MOUNTS[w.mountKey] : null;
  const mountLv = mountDef ? Math.max(1, Math.min(MOUNT_MAX_LEVEL, w.mountLevel || 1)) : 0;
  parts.push(
    `<rect x="${c3x}" y="${curY}" width="${colW}" height="${triadH}" rx="14" fill="${CARD_THEME.surface}" stroke="${mountDef ? CARD_THEME.borderGold : CARD_THEME.border}" stroke-width="1.2" />`,
    `<rect x="${c3x + 14}" y="${curY + 14}" width="32" height="32" rx="9" fill="${CARD_THEME.amberBg}" />`,
    svgIcon('mount', c3x + 21, curY + 21, CARD_THEME.ember, 18),
    `<text x="${c3x + 56}" y="${curY + 34}" font-family="Inter" font-size="11" font-weight="700" fill="${CARD_THEME.ember}">${escapeXml(mountFieldLabel)}</text>`,
    `<text x="${c3x + colW - 14}" y="${curY + 34}" text-anchor="end" font-family="Inter" font-size="11.5" font-weight="700" fill="${mountDef ? CARD_THEME.emberGlow : CARD_THEME.muted}">${mountDef ? `Lv.${mountLv}/${MOUNT_MAX_LEVEL}` : '—'}</text>`,
    `<text x="${c3x + 14}" y="${curY + 72}" font-family="Inter" font-size="17" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(clipText(mountDef ? mountDef.label[locale] : noneLabel, 20))}</text>`,
    levelPips(c3x + 14, curY + 84, mountLv, MOUNT_MAX_LEVEL, CARD_THEME.ember)
  );
  if (mountDef) {
    parts.push(
      `<text x="${c3x + 14}" y="${curY + 109}" font-family="Inter" font-size="11.5" font-weight="600" fill="${CARD_THEME.ash}">${escapeXml(clipText(formatMountBonusValue(mountDef, mountLv), 32))}</text>`
    );
    if (mountLv < MOUNT_MAX_LEVEL) {
      const mc = getMountUpgradeCost(mountLv, settings);
      parts.push(
        `<text x="${c3x + 14}" y="${curY + 130}" font-family="Inter" font-size="11" font-weight="600" fill="${CARD_THEME.emberGlow}">${escapeXml(`${nextLabel}: ${mc.costCoins} • ${mc.costShards} sh.`)}</text>`
      );
    } else {
      parts.push(`<text x="${c3x + 14}" y="${curY + 130}" font-family="Inter" font-size="11" font-weight="700" fill="${CARD_THEME.ember}">MAX</text>`);
    }
  } else {
    parts.push(
      svgIcon('coin', c3x + 14, curY + 118, CARD_THEME.muted, 14),
      `<text x="${c3x + 33}" y="${curY + 129}" font-family="Inter" font-size="11" font-weight="700" fill="${CARD_THEME.muted}">${mountBaseCost}</text>`
    );
  }

  curY += triadH + 18;

  // Achievements section header + progress bar
  const achRatio = RPG_ACHIEVEMENTS.length > 0 ? unlocked.length / RPG_ACHIEVEMENTS.length : 0;
  const achBarW = 160;
  const achFillW = Math.max(achRatio > 0 ? 8 : 0, Math.round(achBarW * achRatio));
  parts.push(
    svgIcon('trophy', padX, curY + 2, CARD_THEME.ember, 20),
    `<text x="${padX + 28}" y="${curY + 18}" font-family="Inter" font-size="15" font-weight="700" fill="${CARD_THEME.parchment}">${escapeXml(achFieldLabel)}</text>`,
    `<text x="${width - padX - achBarW - 12}" y="${curY + 17}" text-anchor="end" font-family="Inter" font-size="12" font-weight="700" fill="${CARD_THEME.emberGlow}">${escapeXml(achText)}</text>`,
    `<rect x="${width - padX - achBarW}" y="${curY + 8}" width="${achBarW}" height="8" rx="4" fill="${CARD_THEME.surfaceRaised}" />`,
    `<rect x="${width - padX - achBarW}" y="${curY + 8}" width="${achFillW}" height="8" rx="4" fill="url(#goldBar)" />`
  );
  curY += achHeaderH;

  // 2-column achievement grid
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

    parts.push(
      `<rect x="${tx}" y="${ty}" width="${tileW}" height="${achTileH}" rx="11" fill="${tileBg}" stroke="${tileBorder}" stroke-width="${isActive ? 1.5 : 1}" />`,
      `<rect x="${tx + 12}" y="${ty + 14}" width="32" height="32" rx="9" fill="${iconBg}" />`,
      svgIcon(iconName, tx + 19, ty + 21, iconColor, 18),
      `<text x="${tx + 54}" y="${ty + 26}" font-family="Inter" font-size="13" font-weight="700" fill="${done ? CARD_THEME.parchment : CARD_THEME.muted}">${escapeXml(clipText(a.title[locale], 26))}</text>`
    );

    if (isActive) {
      parts.push(
        `<rect x="${tx + tileW - 66}" y="${ty + 11}" width="54" height="17" rx="6" fill="${CARD_THEME.amberBg}" stroke="${CARD_THEME.borderGold}" stroke-width="1" />`,
        `<text x="${tx + tileW - 39}" y="${ty + 23}" text-anchor="middle" font-family="Inter" font-size="9.5" font-weight="700" fill="${CARD_THEME.emberGlow}">${escapeXml(activeLabel)}</text>`
      );
    } else if (bonusStr) {
      parts.push(
        `<text x="${tx + tileW - 12}" y="${ty + 25}" text-anchor="end" font-family="Inter" font-size="10.5" font-weight="600" fill="${done ? CARD_THEME.verdant : '#5e657a'}">${escapeXml(bonusStr)}</text>`
      );
    }

    if (done) {
      parts.push(
        `<text x="${tx + 54}" y="${ty + 44}" font-family="Inter" font-size="10.5" font-weight="400" fill="${CARD_THEME.ash}">${escapeXml(clipText(stripMarkdownAndEmoji(a.desc[locale]), 54))}</text>`
      );
    } else if (prog && prog.target > 1) {
      const pct = Math.min(1, Math.max(0, prog.current / prog.target));
      const pBarW = 78;
      const pFillW = Math.max(pct > 0 ? 4 : 0, Math.round(pBarW * pct));
      parts.push(
        `<text x="${tx + 54}" y="${ty + 44}" font-family="Inter" font-size="10" font-weight="400" fill="#687087">${escapeXml(clipText(stripMarkdownAndEmoji(a.desc[locale]), 34))}</text>`,
        `<text x="${tx + tileW - pBarW - 18}" y="${ty + 45}" text-anchor="end" font-family="Inter" font-size="10" font-weight="700" fill="${CARD_THEME.muted}">${prog.current}/${prog.target}</text>`,
        `<rect x="${tx + tileW - pBarW - 12}" y="${ty + 38}" width="${pBarW}" height="5" rx="2.5" fill="${CARD_THEME.surfaceRaised}" />`,
        `<rect x="${tx + tileW - pBarW - 12}" y="${ty + 38}" width="${pFillW}" height="5" rx="2.5" fill="#4f5d80" />`
      );
    } else {
      parts.push(
        `<text x="${tx + 54}" y="${ty + 44}" font-family="Inter" font-size="10" font-weight="400" fill="#687087">${escapeXml(clipText(stripMarkdownAndEmoji(a.desc[locale]), 58))}</text>`
      );
    }
  }

  // Footer
  const footerText = stripMarkdownAndEmoji(
    tRpg(locale, 'rpg.panel.heroFooter', { classCost, petCost: petBaseCost, mountCost: mountBaseCost, emoji: plainCurrency })
  );
  parts.push(
    `<text x="${padX}" y="${height - 15}" font-family="Inter" font-size="11" font-weight="400" fill="${CARD_THEME.muted}">${escapeXml(clipText(footerText, 92))}</text>`,
    `<text x="${width - padX}" y="${height - 15}" text-anchor="end" font-family="Inter" font-size="11" font-weight="600" fill="${CARD_THEME.borderGold}">OnceButler RPG</text>`,
    `</svg>`
  );

  const rendered = await renderSvgToPng(parts.join('\n'), `hero:${guild.id}`);
  const file = new AttachmentBuilder(rendered.buffer, { name: 'hero.png' });

  // Exact same component order: [0] class, [1] pet, [2] title, [3] mount
  const components: ActionRowBuilder<StringSelectMenuBuilder>[] = [];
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

  return {
    content: '',
    embeds: [],
    files: [file],
    attachments: [] as [],
    components,
  };
}
