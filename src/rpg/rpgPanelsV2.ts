// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Interactive RPG v2 Views (Quests, Forge, Market, Clans, Hero)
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
import { getWallet } from '../database/repositories/economyRepo.js';
import { getInventory, getItemDefinition, scaleCritStat, scaleItemStat } from '../database/repositories/inventoryRepo.js';
import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import { RARITY_EMOJI, TYPE_EMOJI } from '../bot/commands/inventory/types.js';
import { RPG_ACHIEVEMENTS, getAchievementDef, getAchievementProgressMap, getUnlockedAchievements, type TitleBonus } from './rpgAchievements.js';
import { getGuildClans, getUserClan } from './rpgClansRepo.js';
import { RPG_CLASSES, RPG_PETS, getPetUpgradeCost, getUserPetCollection } from './rpgClassesPets.js';
import { getUpgradeCoinCost } from './rpgCraftService.js';
import { getCurrencyEmoji, getPlainCurrencyLabel, localizeRpgItemName, resolveEconomyLocale, tRpg } from './rpgFormat.js';
import { formatMarketItemStats, getActiveMarketListings } from './rpgMarketRepo.js';
import { ensureDailyQuests, getQuestLabel } from './rpgQuestsService.js';

export function buildQuestsView(guild: Guild, userId: string, settings: GuildSettings) {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const quests = ensureDailyQuests(guild.id, userId, settings);

  const lines = quests.map(q => {
    const done = q.progress >= q.target;
    const icon = q.claimed ? '✅' : done ? '🎁' : '▫️';
    return `${icon} **${getQuestLabel(q.questKey, locale)}** — \`${q.progress}/${q.target}\`\n   +${q.rewardCoins} ${emoji} • +${q.rewardXp} XP • +1 ✨`;
  });

  const embed = new EmbedBuilder()
    .setColor(0x10B981)
    .setTitle(tRpg(locale, 'rpg.panel.questsTitle'))
    .setDescription(lines.join('\n\n'));

  const row = new ActionRowBuilder<ButtonBuilder>();
  for (const q of quests) {
    const canClaim = !q.claimed && q.progress >= q.target;
    row.addComponents(
      new ButtonBuilder()
        .setCustomId(`rpg_quest:claim:${q.questKey}`)
        .setLabel(q.claimed ? tRpg(locale, 'rpg.panel.claimed') : `${q.progress}/${q.target}`)
        .setEmoji(q.claimed ? '✅' : '🎁')
        .setStyle(canClaim ? ButtonStyle.Success : ButtonStyle.Secondary)
        .setDisabled(!canClaim)
    );
  }
  return { embeds: [embed], components: [row] };
}

function formatCurrentItemStats(
  def: { attackBonus: number; defenseBonus: number; healthBonus: number; critChanceBonus: number },
  level: number
): string {
  const parts: string[] = [];
  if (def.attackBonus) parts.push(`ATK+${scaleItemStat(def.attackBonus, level)}`);
  if (def.defenseBonus) parts.push(`DEF+${scaleItemStat(def.defenseBonus, level)}`);
  if (def.healthBonus) parts.push(`HP+${scaleItemStat(def.healthBonus, level)}`);
  if (def.critChanceBonus) parts.push(`CRIT+${scaleCritStat(def.critChanceBonus, level)}%`);
  return parts.join(' ');
}

function formatUpgradeStatDelta(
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

export function buildCraftView(guild: Guild, userId: string, settings: GuildSettings) {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const plainCurrency = getPlainCurrencyLabel(settings);
  const w = getWallet(guild.id, userId);
  const rawInv = getInventory(guild.id, userId);
  const inv = rawInv
    .map(entry => ({ entry, def: getItemDefinition(entry.itemId) }))
    .filter((x): x is { entry: typeof rawInv[number]; def: NonNullable<typeof x.def> } => Boolean(x.def));

  const maxLv = Math.min(10, Math.max(1, settings.economyUpgradeMaxLevel ?? 5));
  const baseCost = Math.max(10, settings.economyUpgradeBaseCost ?? 75);
  const baseRate = Math.min(100, Math.max(10, settings.economyUpgradeSuccessRate ?? 75));

  const lines = inv.slice(0, 15).map(({ entry, def }) => {
    const up = entry.upgradeLevel > 0 ? ` **+${entry.upgradeLevel}**` : '';
    const head = `${RARITY_EMOJI[def.rarity] ?? '⚪'} ${TYPE_EMOJI[def.type] ?? '📦'} **${localizeRpgItemName(def.name, locale)}**${up} ×${entry.quantity}${entry.equipped ? ' ✅' : ''}`;
    if (def.type === 'potion') return head;
    const curStats = formatCurrentItemStats(def, entry.upgradeLevel);
    if (entry.upgradeLevel < maxLv) {
      const rate = Math.max(20, baseRate - entry.upgradeLevel * 8);
      const delta = formatUpgradeStatDelta(def, entry.upgradeLevel);
      const preview = tRpg(locale, 'rpg.panel.forgeNextPreview', { level: entry.upgradeLevel + 1, rate, delta });
      return `${head}\n↳ ${curStats ? `${curStats} • ` : ''}${preview}`;
    }
    return curStats ? `${head}\n↳ ${curStats} (MAX)` : head;
  });

  const embed = new EmbedBuilder()
    .setColor(0xF97316)
    .setTitle(tRpg(locale, 'rpg.panel.forgeTitle'))
    .setDescription(
      `💰 **${w.balance.toLocaleString()}** ${emoji} • ✨ **${w.shards}** ${tRpg(locale, 'rpg.panel.shardsLabel')} • ${tRpg(locale, 'rpg.panel.maxLabel')}: **+${maxLv}**\n` +
      `${tRpg(locale, 'rpg.panel.forgeRules')}\n\n` +
      (lines.length > 0 ? lines.join('\n') : tRpg(locale, 'rpg.panel.invEmpty'))
    );

  const components: ActionRowBuilder<StringSelectMenuBuilder>[] = [];
  if (inv.length > 0) {
    const options: StringSelectMenuOptionBuilder[] = [];
    for (const { entry, def } of inv.slice(0, 12)) {
      const localName = localizeRpgItemName(def.name, locale);
      if (def.type !== 'potion' && entry.upgradeLevel < maxLv) {
        const nextLv = entry.upgradeLevel + 1;
        const coins = getUpgradeCoinCost(baseCost, entry.upgradeLevel, def.rarity);
        const shards = nextLv * 2;
        const safeShards = shards + 3;
        const rate = Math.max(20, baseRate - entry.upgradeLevel * 8);
        const delta = formatUpgradeStatDelta(def, entry.upgradeLevel);
        options.push(
          new StringSelectMenuOptionBuilder()
            .setLabel(tRpg(locale, 'rpg.panel.upgradeOpt', { name: localName.slice(0, 48), level: nextLv }).slice(0, 100))
            .setValue(`upgrade:${def.id}`)
            .setDescription(
              tRpg(locale, 'rpg.panel.upgradeDesc', {
                coins,
                emoji: plainCurrency,
                shards,
                rate,
                delta,
              }).slice(0, 100)
            )
        );
        options.push(
          new StringSelectMenuOptionBuilder()
            .setLabel(tRpg(locale, 'rpg.panel.safeUpgradeOpt', { name: localName.slice(0, 43), level: nextLv }).slice(0, 100))
            .setValue(`safe:${def.id}`)
            .setDescription(
              tRpg(locale, 'rpg.panel.safeUpgradeDesc', {
                coins,
                emoji: plainCurrency,
                shards: safeShards,
                rate,
                delta,
              }).slice(0, 100)
            )
        );
      }
      if (!entry.equipped || entry.quantity > 1) {
        options.push(
          new StringSelectMenuOptionBuilder()
            .setLabel(tRpg(locale, 'rpg.panel.salvageOpt', { name: localName.slice(0, 52) }).slice(0, 100))
            .setValue(`salvage:${def.id}`)
            .setDescription(tRpg(locale, 'rpg.panel.salvageDesc').slice(0, 100))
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
  return { embeds: [embed], components };
}

export function buildMarketView(guild: Guild, userId: string, settings: GuildSettings) {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const w = getWallet(guild.id, userId);
  const listings = getActiveMarketListings(guild.id, 15);

  const lines = listings.map((l) => {
    const stats = formatMarketItemStats(l);
    const meta = [stats, l.itemDescription].filter(Boolean).join(' — ');
    const head = `**#${l.id}** ${RARITY_EMOJI[l.itemRarity] ?? '⚪'} ${TYPE_EMOJI[l.itemType] ?? '📦'} **${localizeRpgItemName(l.itemName, locale)}**${l.upgradeLevel > 0 ? ` **+${l.upgradeLevel}**` : ''} — **${l.price.toLocaleString()}** ${emoji} (<@${l.sellerId}>)`;
    return meta ? `${head}\n↳ ${meta}` : head;
  });

  const embed = new EmbedBuilder()
    .setColor(0x0EA5E9)
    .setTitle(tRpg(locale, 'rpg.panel.marketTitle'))
    .setDescription(
      `💰 **${w.balance.toLocaleString()}** ${emoji}\n\n` +
      (lines.length > 0 ? lines.join('\n') : tRpg(locale, 'rpg.panel.marketEmpty'))
    );

  const components: Array<ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>> = [];
  if (listings.length > 0) {
    components.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('rpg_market:buy')
          .setPlaceholder(tRpg(locale, 'rpg.panel.marketPlaceholder'))
          .addOptions(
            listings.slice(0, 25).map(l =>
              new StringSelectMenuOptionBuilder()
                .setLabel(
                  `${tRpg(locale, l.sellerId === userId ? 'rpg.panel.marketCancel' : 'rpg.panel.marketBuy')} #${l.id}: ${localizeRpgItemName(l.itemName, locale).slice(0, 48)} — ${l.price}`
                )
                .setValue(`${l.sellerId === userId ? 'cancel' : 'buy'}:${l.id}`)
                .setDescription(
                  `${l.itemRarity}${l.upgradeLevel > 0 ? ` +${l.upgradeLevel}` : ''}${formatMarketItemStats(l) ? ` • ${formatMarketItemStats(l)}` : ''}`.slice(0, 100)
                )
            )
          )
      )
    );
  }
  components.push(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId('rpg_market:sell_modal')
        .setLabel(tRpg(locale, 'rpg.panel.marketSellBtn'))
        .setEmoji('🏷️')
        .setStyle(ButtonStyle.Success)
    )
  );
  return { embeds: [embed], components };
}

export function buildClansView(guild: Guild, userId: string, settings: GuildSettings) {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const myClan = getUserClan(guild.id, userId);
  const clans = getGuildClans(guild.id).slice(0, 10);

  const list = clans.map((c, i) =>
    tRpg(locale, 'rpg.panel.clanRow', {
      rank: i + 1,
      name: c.name,
      level: c.level,
      bonus: c.huntBonusPct,
      members: c.membersCount,
      max: settings.economyClanMaxMembers ?? 20,
      treasury: c.treasury.toLocaleString(),
      emoji,
    })
  );

  const embed = new EmbedBuilder()
    .setColor(0x8B5CF6)
    .setTitle(tRpg(locale, 'rpg.panel.clansTitle'))
    .setDescription(
      (myClan
        ? tRpg(locale, 'rpg.panel.myClan', {
            name: myClan.name,
            level: myClan.level,
            bonus: myClan.huntBonusPct,
            treasury: myClan.treasury.toLocaleString(),
            emoji,
          })
        : tRpg(locale, 'rpg.panel.clanCost', {
            cost: (settings.economyClanCreateCost ?? 1000).toLocaleString(),
            emoji,
          })) +
      (list.length > 0 ? list.join('\n') : tRpg(locale, 'rpg.panel.clansEmpty'))
    );

  const components: Array<ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>> = [];
  const row = new ActionRowBuilder<ButtonBuilder>();
  if (!myClan) {
    row.addComponents(
      new ButtonBuilder().setCustomId('rpg_clan:create_modal').setLabel(tRpg(locale, 'rpg.panel.clanCreateBtn')).setEmoji('🏰').setStyle(ButtonStyle.Success)
    );
  } else {
    row.addComponents(
      new ButtonBuilder().setCustomId('rpg_clan:donate_modal').setLabel(tRpg(locale, 'rpg.panel.clanDonateBtn')).setEmoji('💰').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('rpg_clan:upgrade').setLabel(tRpg(locale, 'rpg.panel.clanUpgradeBtn')).setEmoji('⬆️').setStyle(ButtonStyle.Success).setDisabled(myClan.ownerId !== userId),
      new ButtonBuilder().setCustomId('rpg_clan:leave').setLabel(tRpg(locale, 'rpg.panel.clanLeaveBtn')).setEmoji('🚪').setStyle(ButtonStyle.Danger)
    );
  }
  components.push(row);

  if (!myClan && clans.length > 0) {
    components.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('rpg_clan:join')
          .setPlaceholder(tRpg(locale, 'rpg.panel.clanJoinPlaceholder'))
          .addOptions(clans.map(c => new StringSelectMenuOptionBuilder().setLabel(`${c.name} (Lv.${c.level})`).setValue(String(c.id))))
      )
    );
  }
  return { embeds: [embed], components };
}

export function buildHeroView(guild: Guild, userId: string, settings: GuildSettings) {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const plainCurrency = getPlainCurrencyLabel(settings);
  const w = getWallet(guild.id, userId);
  const ownedPets = getUserPetCollection(guild.id, userId);
  const ownedPetMap = new Map(ownedPets.map((op) => [op.petKey, op]));
  const unlocked = getUnlockedAchievements(guild.id, userId);
  const petBaseCost = Math.max(0, settings.economyPetUnlockCost ?? 500);

  const clsLine = w.rpgClass !== 'none'
    ? `${RPG_CLASSES[w.rpgClass].emoji} **${RPG_CLASSES[w.rpgClass].label[locale]}** (${RPG_CLASSES[w.rpgClass].desc[locale]})`
    : tRpg(locale, 'rpg.panel.none');
  let petLine = tRpg(locale, 'rpg.panel.none');
  if (w.petKey) {
    const p = RPG_PETS[w.petKey];
    const curBonus = formatPetBonusValue(p, w.petLevel);
    petLine = `${p.emoji} **${p.label[locale]}** Lv.${w.petLevel} (${curBonus} • ${p.desc[locale]})`;
    if (w.petLevel < 5) {
      const { costCoins: upCoins, costShards: upShards } = getPetUpgradeCost(w.petLevel, settings);
      const nextBonus = formatPetBonusValue(p, w.petLevel + 1);
      petLine += `\n↳ ${tRpg(locale, 'rpg.panel.petNextLine', {
        next: w.petLevel + 1,
        coins: upCoins.toLocaleString(),
        emoji,
        shards: upShards,
        bonus: `${curBonus} → ${nextBonus}`,
      })}`;
    } else {
      petLine += ' **MAX**';
    }
  }

  const formatShortTitleBonus = (b: TitleBonus): string => {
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
  };
  const activeTitleDef = w.activeTitle && unlocked.includes(w.activeTitle) ? getAchievementDef(w.activeTitle) : null;
  const activeTitleLine = activeTitleDef
    ? (() => {
        const bStr = formatShortTitleBonus(activeTitleDef.titleBonus);
        return `${activeTitleDef.emoji} **${activeTitleDef.title[locale]}**${bStr ? ` — \`${bStr}\`` : ''}`;
      })()
    : tRpg(locale, 'rpg.panel.none');
  const progMap = getAchievementProgressMap(guild.id, userId);
  const achLines = RPG_ACHIEVEMENTS.map((a) => {
    const done = unlocked.includes(a.id);
    const prog = progMap[a.id];
    const bonusStr = formatShortTitleBonus(a.titleBonus);
    if (done) {
      const activeMark = w.activeTitle === a.id ? ' ⭐' : '';
      return `✅ ${a.emoji} **${a.title[locale]}**${activeMark}${bonusStr ? ` — \`${bonusStr}\`` : ''}`;
    }
    const progStr = prog && prog.target > 1 ? ` (${prog.current}/${prog.target})` : '';
    return `🔒 ${a.emoji} **${a.title[locale]}**${progStr} — ${a.desc[locale]}${bonusStr ? ` → \`${bonusStr}\`` : ''}`;
  }).join('\n');

  const embed = new EmbedBuilder()
    .setColor(0xEC4899)
    .setTitle(tRpg(locale, 'rpg.panel.heroTitle'))
    .addFields(
      { name: tRpg(locale, 'rpg.panel.classField'), value: clsLine, inline: false },
      { name: tRpg(locale, 'rpg.panel.petField'), value: petLine, inline: false },
      { name: tRpg(locale, 'rpg.panel.titleField'), value: activeTitleLine, inline: false },
      {
        name: `${tRpg(locale, 'rpg.panel.achField')} (${unlocked.length}/${RPG_ACHIEVEMENTS.length})`,
        value: achLines.slice(0, 1020) || '—',
        inline: false,
      }
    )
    .setFooter({
      text: tRpg(locale, 'rpg.panel.heroFooter', {
        classCost: settings.economyClassSwitchCost ?? 200,
        petCost: petBaseCost,
        emoji: plainCurrency,
      }),
    });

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
                .setLabel(`${c.emoji} ${c.label[locale]}`)
                .setValue(c.key)
                .setDescription(c.desc[locale].slice(0, 100))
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
                  .setLabel(`${p.emoji} ${p.label[locale]}${tRpg(locale, 'rpg.panel.petMaxSuffix')}`.slice(0, 100))
                  .setValue(`select:${p.key}`)
                  .setDescription(tRpg(locale, 'rpg.panel.petMaxDesc', { bonus: formatPetBonusValue(p, 5) }).slice(0, 100));
              }
              if (isActive) {
                const { costCoins: upCoins, costShards: upShards } = getPetUpgradeCost(w.petLevel, settings);
                const bonus = `${formatPetBonusValue(p, w.petLevel)}→${formatPetBonusValue(p, w.petLevel + 1)}`;
                return new StringSelectMenuOptionBuilder()
                  .setLabel(`${p.emoji} ${p.label[locale]}${tRpg(locale, 'rpg.panel.petUpgradeSuffix', { level: w.petLevel, next: w.petLevel + 1 })}`.slice(0, 100))
                  .setValue(`upgrade:${p.key}:${w.petLevel}:${upCoins}:${upShards}`)
                  .setDescription(tRpg(locale, 'rpg.panel.petUpgradeDesc', { coins: upCoins, emoji: plainCurrency, shards: upShards, bonus }).slice(0, 100));
              }
              if (ownedEntry) {
                return new StringSelectMenuOptionBuilder()
                  .setLabel(`${p.emoji} ${p.label[locale]} (Lv.${ownedEntry.level})`.slice(0, 100))
                  .setValue(`select:${p.key}`)
                  .setDescription(tRpg(locale, 'rpg.panel.petSwitchDesc', { level: ownedEntry.level, bonus: formatPetBonusValue(p, ownedEntry.level) }).slice(0, 100));
              }
              return new StringSelectMenuOptionBuilder()
                .setLabel(`${p.emoji} ${p.label[locale]}`.slice(0, 100))
                .setValue(`buy:${p.key}`)
                .setDescription(tRpg(locale, 'rpg.panel.petAdoptDesc', { coins: petBaseCost, emoji: plainCurrency, bonus: p.desc[locale] }).slice(0, 100));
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
          .setLabel(`${ach.emoji} ${ach.title[locale]}`.slice(0, 100))
          .setValue(ach.id)
          .setDescription((bonusStr || ach.desc[locale]).slice(0, 100))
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
  return { embeds: [embed], components };
}
