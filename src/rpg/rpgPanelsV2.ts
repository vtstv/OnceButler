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
import { getInventory, getItemDefinition } from '../database/repositories/inventoryRepo.js';
import type { GuildSettings } from '../database/repositories/settingsRepo.js';
import { RARITY_EMOJI, TYPE_EMOJI } from '../bot/commands/inventory/types.js';
import { RPG_ACHIEVEMENTS, getUnlockedAchievements } from './rpgAchievements.js';
import { getGuildClans, getUserClan } from './rpgClansRepo.js';
import { RPG_CLASSES, RPG_PETS } from './rpgClassesPets.js';
import { getCurrencyEmoji, pickText, resolveEconomyLocale } from './rpgFormat.js';
import { getActiveMarketListings } from './rpgMarketRepo.js';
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
    .setTitle(pickText(locale, { en: '📋 Daily Quests', ru: '📋 Ежедневные задания', de: '📋 Tägliche Quests' }))
    .setDescription(lines.join('\n\n'));

  const row = new ActionRowBuilder<ButtonBuilder>();
  for (const q of quests) {
    const canClaim = !q.claimed && q.progress >= q.target;
    row.addComponents(
      new ButtonBuilder()
        .setCustomId(`rpg_quest:claim:${q.questKey}`)
        .setLabel(q.claimed ? 'Claimed' : `${q.progress}/${q.target}`)
        .setEmoji(q.claimed ? '✅' : '🎁')
        .setStyle(canClaim ? ButtonStyle.Success : ButtonStyle.Secondary)
        .setDisabled(!canClaim)
    );
  }
  return { embeds: [embed], components: [row] };
}

export function buildCraftView(guild: Guild, userId: string, settings: GuildSettings) {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const w = getWallet(guild.id, userId);
  const rawInv = getInventory(guild.id, userId);
  const inv = rawInv
    .map(entry => ({ entry, def: getItemDefinition(entry.itemId) }))
    .filter((x): x is { entry: typeof rawInv[number]; def: NonNullable<typeof x.def> } => Boolean(x.def));

  const maxLv = settings.economyUpgradeMaxLevel ?? 5;
  const lines = inv.slice(0, 15).map(({ entry, def }) => {
    const up = entry.upgradeLevel > 0 ? ` **+${entry.upgradeLevel}**` : '';
    return `${RARITY_EMOJI[def.rarity] ?? '⚪'} ${TYPE_EMOJI[def.type] ?? '📦'} **${def.name}**${up} ×${entry.quantity}${entry.equipped ? ' ✅' : ''}`;
  });

  const embed = new EmbedBuilder()
    .setColor(0xF97316)
    .setTitle(pickText(locale, { en: '⚒️ Forge: Upgrade & Salvage', ru: '⚒️ Кузня: заточка и разборка', de: '⚒️ Schmiede' }))
    .setDescription(
      `💰 **${w.balance.toLocaleString()}** ${emoji} • ✨ **${w.shards}** shards • Max: **+${maxLv}**\n\n` +
      (lines.length > 0 ? lines.join('\n') : pickText(locale, { en: 'No items in inventory.', ru: 'В инвентаре пусто.', de: 'Keine Items.' }))
    );

  const components: ActionRowBuilder<StringSelectMenuBuilder>[] = [];
  if (inv.length > 0) {
    const options: StringSelectMenuOptionBuilder[] = [];
    for (const { entry, def } of inv.slice(0, 12)) {
      if (def.type !== 'potion' && entry.upgradeLevel < maxLv) {
        options.push(
          new StringSelectMenuOptionBuilder()
            .setLabel(`⬆️ Upgrade: ${def.name.slice(0, 50)} (+${entry.upgradeLevel + 1})`)
            .setValue(`upgrade:${def.id}`)
            .setDescription(`Base cost: ${(settings.economyUpgradeBaseCost ?? 75) * (entry.upgradeLevel + 1)} ${emoji} + ${(entry.upgradeLevel + 1) * 2} shards`)
        );
        options.push(
          new StringSelectMenuOptionBuilder()
            .setLabel(`🛡️ Safe Upgrade: ${def.name.slice(0, 45)} (+${entry.upgradeLevel + 1})`)
            .setValue(`safe:${def.id}`)
            .setDescription(`+3 shards (no downgrade on fail)`)
        );
      }
      if (!entry.equipped || entry.quantity > 1) {
        options.push(
          new StringSelectMenuOptionBuilder()
            .setLabel(`♻️ Salvage: ${def.name.slice(0, 55)}`)
            .setValue(`salvage:${def.id}`)
            .setDescription(`Disenchant 1x into coins + shards`)
        );
      }
      if (options.length >= 24) break;
    }
    if (options.length > 0) {
      components.push(
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId('rpg_craft:action')
            .setPlaceholder(pickText(locale, { en: 'Choose upgrade or salvage...', ru: 'Выберите заточку или разборку...', de: 'Aktion wählen...' }))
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

  const lines = listings.map(l =>
    `**#${l.id}** ${RARITY_EMOJI[l.itemRarity] ?? '⚪'} **${l.itemName}**${l.upgradeLevel > 0 ? ` +${l.upgradeLevel}` : ''} — **${l.price.toLocaleString()}** ${emoji} (<@${l.sellerId}>)`
  );

  const embed = new EmbedBuilder()
    .setColor(0x0EA5E9)
    .setTitle(pickText(locale, { en: '🛒 Player Market', ru: '🛒 Рынок игроков', de: '🛒 Spielermarkt' }))
    .setDescription(
      `💰 **${w.balance.toLocaleString()}** ${emoji}\n\n` +
      (lines.length > 0 ? lines.join('\n') : pickText(locale, { en: 'No active listings yet.', ru: 'Пока нет лотов.', de: 'Keine Angebote.' }))
    );

  const components: Array<ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>> = [];
  if (listings.length > 0) {
    components.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('rpg_market:buy')
          .setPlaceholder(pickText(locale, { en: 'Buy or cancel listing...', ru: 'Купить или снять лот...', de: 'Kaufen / Stornieren...' }))
          .addOptions(
            listings.slice(0, 25).map(l =>
              new StringSelectMenuOptionBuilder()
                .setLabel(`${l.sellerId === userId ? 'Cancel' : 'Buy'} #${l.id}: ${l.itemName.slice(0, 50)} — ${l.price}`)
                .setValue(`${l.sellerId === userId ? 'cancel' : 'buy'}:${l.id}`)
                .setDescription(`${l.itemRarity}${l.upgradeLevel > 0 ? ` +${l.upgradeLevel}` : ''}`)
            )
          )
      )
    );
  }
  components.push(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId('rpg_market:sell_modal')
        .setLabel(pickText(locale, { en: 'List Item for Sale', ru: 'Выставить предмет', de: 'Item verkaufen' }))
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
    `**${i + 1}.** 🏰 **${c.name}** (Lv.${c.level}, +${c.huntBonusPct}% hunt) — 👥 ${c.membersCount}/${settings.economyClanMaxMembers ?? 20} • 🏦 ${c.treasury.toLocaleString()} ${emoji}`
  );

  const embed = new EmbedBuilder()
    .setColor(0x8B5CF6)
    .setTitle(pickText(locale, { en: '🏰 Clans & Squads', ru: '🏰 Кланы и отряды', de: '🏰 Clans' }))
    .setDescription(
      (myClan
        ? pickText(locale, {
            en: `Your clan: **${myClan.name}** (Lv.${myClan.level}, +${myClan.huntBonusPct}% hunt, Treasury: ${myClan.treasury.toLocaleString()} ${emoji})\n\n`,
            ru: `Ваш клан: **${myClan.name}** (Ур.${myClan.level}, +${myClan.huntBonusPct}% охота, Казна: ${myClan.treasury.toLocaleString()} ${emoji})\n\n`,
            de: `Dein Clan: **${myClan.name}** (Lv.${myClan.level}, +${myClan.huntBonusPct}%, Kasse: ${myClan.treasury.toLocaleString()} ${emoji})\n\n`,
          })
        : pickText(locale, {
            en: `Create cost: **${(settings.economyClanCreateCost ?? 1000).toLocaleString()}** ${emoji}\n\n`,
            ru: `Создание клана: **${(settings.economyClanCreateCost ?? 1000).toLocaleString()}** ${emoji}\n\n`,
            de: `Gründungskosten: **${(settings.economyClanCreateCost ?? 1000).toLocaleString()}** ${emoji}\n\n`,
          })) +
      (list.length > 0 ? list.join('\n') : pickText(locale, { en: 'No clans yet.', ru: 'Кланов пока нет.', de: 'Noch keine Clans.' }))
    );

  const components: Array<ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>> = [];
  const row = new ActionRowBuilder<ButtonBuilder>();
  if (!myClan) {
    row.addComponents(
      new ButtonBuilder().setCustomId('rpg_clan:create_modal').setLabel(pickText(locale, { en: 'Create Clan', ru: 'Создать клан', de: 'Clan gründen' })).setEmoji('🏰').setStyle(ButtonStyle.Success)
    );
  } else {
    row.addComponents(
      new ButtonBuilder().setCustomId('rpg_clan:donate_modal').setLabel(pickText(locale, { en: 'Donate', ru: 'В казну', de: 'Spenden' })).setEmoji('💰').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('rpg_clan:upgrade').setLabel(pickText(locale, { en: 'Upgrade', ru: 'Улучшить', de: 'Aufwerten' })).setEmoji('⬆️').setStyle(ButtonStyle.Success).setDisabled(myClan.ownerId !== userId),
      new ButtonBuilder().setCustomId('rpg_clan:leave').setLabel(pickText(locale, { en: 'Leave', ru: 'Выйти', de: 'Verlassen' })).setEmoji('🚪').setStyle(ButtonStyle.Danger)
    );
  }
  components.push(row);

  if (!myClan && clans.length > 0) {
    components.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('rpg_clan:join')
          .setPlaceholder(pickText(locale, { en: 'Join a clan...', ru: 'Вступить в клан...', de: 'Clan beitreten...' }))
          .addOptions(clans.map(c => new StringSelectMenuOptionBuilder().setLabel(`${c.name} (Lv.${c.level})`).setValue(String(c.id))))
      )
    );
  }
  return { embeds: [embed], components };
}

export function buildHeroView(guild: Guild, userId: string, settings: GuildSettings) {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const w = getWallet(guild.id, userId);
  const unlocked = getUnlockedAchievements(guild.id, userId);

  const clsLine = w.rpgClass !== 'none'
    ? `${RPG_CLASSES[w.rpgClass].emoji} **${RPG_CLASSES[w.rpgClass].label[locale]}** (${RPG_CLASSES[w.rpgClass].desc[locale]})`
    : pickText(locale, { en: 'None', ru: 'Не выбран', de: 'Keine' });
  const petLine = w.petKey
    ? `${RPG_PETS[w.petKey].emoji} **${RPG_PETS[w.petKey].label[locale]}** Lv.${w.petLevel} (${RPG_PETS[w.petKey].desc[locale]})`
    : pickText(locale, { en: 'None', ru: 'Нет', de: 'Keins' });

  const achList = RPG_ACHIEVEMENTS.filter(a => unlocked.includes(a.id))
    .map(a => `${a.emoji} ${a.title[locale]}`)
    .join(', ');

  const embed = new EmbedBuilder()
    .setColor(0xEC4899)
    .setTitle(pickText(locale, { en: '🎭 Hero: Class, Pet & Achievements', ru: '🎭 Герой: класс, питомец и достижения', de: '🎭 Held: Klasse, Begleiter & Erfolge' }))
    .addFields(
      { name: pickText(locale, { en: 'Class', ru: 'Класс', de: 'Klasse' }), value: clsLine, inline: false },
      { name: pickText(locale, { en: 'Pet', ru: 'Питомец', de: 'Begleiter' }), value: petLine, inline: false },
      {
        name: `${pickText(locale, { en: 'Achievements', ru: 'Достижения', de: 'Erfolge' })} (${unlocked.length}/${RPG_ACHIEVEMENTS.length})`,
        value: achList || '—',
        inline: false,
      }
    )
    .setFooter({
      text: `Class switch: ${settings.economyClassSwitchCost ?? 200} ${emoji} (first free) • Pet: ${settings.economyPetUnlockCost ?? 500} ${emoji}`,
    });

  const components: ActionRowBuilder<StringSelectMenuBuilder>[] = [];
  if (settings.economyEnableClasses) {
    components.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('rpg_class:select')
          .setPlaceholder(pickText(locale, { en: 'Choose class...', ru: 'Выберите класс...', de: 'Klasse wählen...' }))
          .addOptions(
            Object.values(RPG_CLASSES).map(c =>
              new StringSelectMenuOptionBuilder()
                .setLabel(`${c.emoji} ${c.label[locale]}`)
                .setValue(c.key)
                .setDescription(c.desc[locale])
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
          .setPlaceholder(pickText(locale, { en: 'Adopt or upgrade pet...', ru: 'Приручить / улучшить питомца...', de: 'Begleiter wählen...' }))
          .addOptions(
            Object.values(RPG_PETS).map(p =>
              new StringSelectMenuOptionBuilder()
                .setLabel(`${p.emoji} ${p.label[locale]}${w.petKey === p.key ? ` (Upgrade Lv.${w.petLevel + 1})` : ''}`)
                .setValue(p.key)
                .setDescription(p.desc[locale])
            )
          )
      )
    );
  }
  return { embeds: [embed], components };
}
