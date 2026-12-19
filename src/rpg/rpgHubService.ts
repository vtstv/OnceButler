// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Persistent RPG & Economy Hub Panel Builder
// Licensed under MIT License

import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextChannel,
  type Client,
  type Guild,
} from 'discord.js';
import { getGlobalEconomyRpgConfig } from '../database/repositories/botSettingsRepo.js';
import { getShopItems, getTopBalances, getWallet, xpForNextRpgLevel } from '../database/repositories/economyRepo.js';
import {
  getCombatStats,
  getEquippedItems,
  getInventory,
  getItemDefinition,
  getShopItemDefinitions,
} from '../database/repositories/inventoryRepo.js';
import { getMemberStats } from '../database/repositories/memberStatsRepo.js';
import { getGuildSettings, updateGuildSettings, type GuildSettings } from '../database/repositories/settingsRepo.js';
import { RARITY_EMOJI, TYPE_EMOJI, getStatPreview } from '../bot/commands/inventory/types.js';
import { getCurrencyEmoji, getCurrencyName, parseEmbedColor, pickText, resolveEconomyLocale } from './rpgFormat.js';
import { HUNT_TIERS } from './rpgCombat.js';

export function buildHubPanelMessage(guild: Guild, settings: GuildSettings): {
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<ButtonBuilder>[];
} {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const name = getCurrencyName(settings);
  const globalCfg = getGlobalEconomyRpgConfig();

  const title = settings.economyHubTitle?.trim() || pickText(locale, {
    en: `${emoji} Economy & RPG Hub`,
    ru: `${emoji} Центр экономики и RPG`,
    de: `${emoji} Wirtschafts- & RPG-Hub`,
  });
  const description = settings.economyHubDescription?.trim() || pickText(locale, {
    en: `Use the buttons below to manage your **${name}**, claim daily streaks, go on hunts, visit the shop, and climb the leaderboard.`,
    ru: `Используйте кнопки ниже, чтобы управлять **${name}**, собирать ежедневные награды, ходить на охоту, закупаться в магазине и подниматься в топ.`,
    de: `Nutze die Buttons unten für **${name}**, tägliche Belohnungen, Jagden, den Shop und die Rangliste.`,
  });

  const embed = new EmbedBuilder()
    .setColor(parseEmbedColor(settings.economyHubColor, 0xF59E0B))
    .setTitle(title)
    .setDescription(description)
    .addFields(
      {
        name: pickText(locale, { en: 'Currency', ru: 'Валюта', de: 'Währung' }),
        value: `${emoji} ${name}`,
        inline: true,
      },
      {
        name: pickText(locale, { en: 'Daily Reward', ru: 'Ежедневная', de: 'Täglich' }),
        value: `${settings.economyDailyAmount ?? 100} ${emoji} (+${settings.economyDailyStreakBonus ?? 10}%/day)`,
        inline: true,
      },
      {
        name: pickText(locale, { en: 'Bank Interest', ru: 'Банк', de: 'Bankzins' }),
        value: settings.economyEnableBank
          ? `${(settings.economyBankInterest * 100).toFixed(1)}% / ${settings.economyBankInterestIntervalHours ?? 24}h`
          : pickText(locale, { en: 'Off', ru: 'Выкл', de: 'Aus' }),
        inline: true,
      }
    );

  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('rpg_hub:wallet')
      .setLabel(pickText(locale, { en: 'Wallet & Bank', ru: 'Кошелёк и банк', de: 'Konto & Bank' }))
      .setEmoji('💰')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('rpg_hub:daily')
      .setLabel(pickText(locale, { en: 'Daily', ru: 'Ежедневная', de: 'Täglich' }))
      .setEmoji('🎁')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('rpg_hub:work')
      .setLabel(pickText(locale, { en: 'Work', ru: 'Работа', de: 'Arbeit' }))
      .setEmoji('💼')
      .setStyle(ButtonStyle.Secondary)
  );

  if (settings.economyEnableRpg && settings.economyEnablePve && globalCfg.allowPveGlobal) {
    row1.addComponents(
      new ButtonBuilder()
        .setCustomId('rpg_hub:hunt')
        .setLabel(pickText(locale, { en: 'Hunt / PvE', ru: 'Охота / PvE', de: 'Jagd / PvE' }))
        .setEmoji('⚔️')
        .setStyle(ButtonStyle.Danger)
    );
  }

  const row2 = new ActionRowBuilder<ButtonBuilder>();
  if (settings.economyEnableShop) {
    row2.addComponents(
      new ButtonBuilder()
        .setCustomId('rpg_hub:shop')
        .setLabel(pickText(locale, { en: 'Shop', ru: 'Магазин', de: 'Shop' }))
        .setEmoji('🏪')
        .setStyle(ButtonStyle.Primary)
    );
  }
  if (settings.economyEnableRpg) {
    row2.addComponents(
      new ButtonBuilder()
        .setCustomId('rpg_hub:inventory')
        .setLabel(pickText(locale, { en: 'Inventory', ru: 'Инвентарь', de: 'Inventar' }))
        .setEmoji('🎒')
        .setStyle(ButtonStyle.Secondary)
    );
  }
  if (settings.economyEnableCasino) {
    row2.addComponents(
      new ButtonBuilder()
        .setCustomId('rpg_hub:casino')
        .setLabel(pickText(locale, { en: 'Casino', ru: 'Казино', de: 'Casino' }))
        .setEmoji('🎲')
        .setStyle(ButtonStyle.Secondary)
    );
  }
  row2.addComponents(
    new ButtonBuilder()
      .setCustomId('rpg_hub:leaderboard')
      .setLabel(pickText(locale, { en: 'Top', ru: 'Топ', de: 'Top' }))
      .setEmoji('🏆')
      .setStyle(ButtonStyle.Secondary)
  );

  const components: ActionRowBuilder<ButtonBuilder>[] = [row1, row2];
  if (settings.economyEnableRpg) {
    const row3 = new ActionRowBuilder<ButtonBuilder>();
    if (settings.economyEnableQuests) {
      row3.addComponents(new ButtonBuilder().setCustomId('rpg_v2:quests').setLabel(pickText(locale, { en: 'Quests', ru: 'Квесты', de: 'Quests' })).setEmoji('📋').setStyle(ButtonStyle.Success));
    }
    if (settings.economyEnableCrafting) {
      row3.addComponents(new ButtonBuilder().setCustomId('rpg_v2:craft').setLabel(pickText(locale, { en: 'Forge', ru: 'Кузня', de: 'Schmiede' })).setEmoji('⚒️').setStyle(ButtonStyle.Secondary));
    }
    if (settings.economyEnableMarket) {
      row3.addComponents(new ButtonBuilder().setCustomId('rpg_v2:market').setLabel(pickText(locale, { en: 'Market', ru: 'Рынок', de: 'Markt' })).setEmoji('🛒').setStyle(ButtonStyle.Secondary));
    }
    if (settings.economyEnableClans) {
      row3.addComponents(new ButtonBuilder().setCustomId('rpg_v2:clans').setLabel(pickText(locale, { en: 'Clans', ru: 'Кланы', de: 'Clans' })).setEmoji('🏰').setStyle(ButtonStyle.Secondary));
    }
    row3.addComponents(new ButtonBuilder().setCustomId('rpg_v2:hero').setLabel(pickText(locale, { en: 'Hero', ru: 'Герой', de: 'Held' })).setEmoji('🎭').setStyle(ButtonStyle.Primary));
    components.push(row3);

    const row4 = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setLabel(pickText(locale, { en: 'Play in Browser', ru: 'Играть в браузере', de: 'Im Browser spielen' }))
        .setEmoji('🌐')
        .setStyle(ButtonStyle.Link)
        .setURL(`https://rpg.murr.li/play/${guild.id}`)
    );
    components.push(row4);
  }

  return { embeds: [embed], components };
}

export async function publishRpgHub(
  client: Client,
  guildId: string,
  channelIdOverride?: string | null
): Promise<{ ok: boolean; channelId?: string; messageId?: string; error?: string }> {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return { ok: false, error: 'Guild not found' };

  const settings = getGuildSettings(guildId);
  const targetChannelId = channelIdOverride || settings.economyHubChannelId;
  if (!targetChannelId) return { ok: false, error: 'No hub channel selected' };

  const channel = guild.channels.cache.get(targetChannelId);
  if (!channel || !(channel instanceof TextChannel)) {
    return { ok: false, error: 'Target channel must be a text channel' };
  }

  const payload = buildHubPanelMessage(guild, settings);

  // Try updating existing hub message in the same channel
  if (settings.economyHubMessageId && settings.economyHubChannelId === targetChannelId) {
    const existing = await channel.messages.fetch(settings.economyHubMessageId).catch(() => null);
    if (existing) {
      await existing.edit(payload);
      return { ok: true, channelId: channel.id, messageId: existing.id };
    }
  }

  const msg = await channel.send(payload);
  updateGuildSettings(guildId, {
    economyHubChannelId: channel.id,
    economyHubMessageId: msg.id,
  });
  return { ok: true, channelId: channel.id, messageId: msg.id };
}

export function buildWalletView(guild: Guild, userId: string, username: string, avatarUrl: string, settings: GuildSettings) {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const wallet = getWallet(guild.id, userId);
  const combat = getCombatStats(guild.id, userId);
  const memberStats = getMemberStats(guild.id, userId);
  const neededXp = xpForNextRpgLevel(wallet.rpgLevel);

  const embed = new EmbedBuilder()
    .setColor(0xF1C40F)
    .setTitle(`${emoji} ${username}`)
    .setThumbnail(avatarUrl)
    .addFields(
      { name: pickText(locale, { en: 'Cash', ru: 'Наличные', de: 'Bargeld' }), value: `${wallet.balance.toLocaleString()} ${emoji}`, inline: true },
      { name: pickText(locale, { en: 'Bank', ru: 'Банк', de: 'Bank' }), value: `${wallet.bank.toLocaleString()} ${emoji}`, inline: true },
      { name: pickText(locale, { en: 'Total', ru: 'Всего', de: 'Gesamt' }), value: `${(wallet.balance + wallet.bank).toLocaleString()} ${emoji}`, inline: true },
      { name: pickText(locale, { en: 'Streak', ru: 'Серия', de: 'Serie' }), value: `🔥 ${wallet.dailyStreak}`, inline: true },
      { name: pickText(locale, { en: 'RPG Level', ru: 'Уровень RPG', de: 'RPG-Stufe' }), value: `Lv. ${wallet.rpgLevel} (${wallet.rpgXp}/${neededXp} XP)`, inline: true },
      { name: pickText(locale, { en: 'Energy', ru: 'Энергия', de: 'Energie' }), value: `⚡ ${Math.round(memberStats.energy)}/100`, inline: true },
      {
        name: pickText(locale, { en: 'Combat Stats', ru: 'Боевые статы', de: 'Kampfwerte' }),
        value: `⚔️ +${combat.attackBonus}  🛡️ +${combat.defenseBonus}  ❤️ +${combat.healthBonus}  💥 +${combat.critChanceBonus}%`,
        inline: false,
      },
      {
        name: pickText(locale, { en: 'Record', ru: 'Статистика боёв', de: 'Bilanz' }),
        value: `PvE: ${wallet.pveWins}W / ${wallet.pveLosses}L • Duel: ${wallet.duelWins}W / ${wallet.duelLosses}L • ✨ ${wallet.shards} shards`,
        inline: false,
      },
      {
        name: pickText(locale, { en: 'Hero', ru: 'Герой', de: 'Held' }),
        value: `🎭 ${wallet.rpgClass} • 🐾 ${wallet.petKey ? `${wallet.petKey} Lv.${wallet.petLevel}` : '—'} • Rob: ${wallet.robWins}W/${wallet.robLosses}L`,
        inline: false,
      }
    );

  const row = new ActionRowBuilder<ButtonBuilder>();
  if (settings.economyEnableBank) {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId('rpg_hub:bank_dep_all')
        .setLabel(pickText(locale, { en: 'Deposit All', ru: 'Всё в банк', de: 'Alles einzahlen' }))
        .setStyle(ButtonStyle.Success)
        .setDisabled(wallet.balance <= 0),
      new ButtonBuilder()
        .setCustomId('rpg_hub:bank_wd_all')
        .setLabel(pickText(locale, { en: 'Withdraw All', ru: 'Снять всё', de: 'Alles abheben' }))
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(wallet.bank <= 0),
      new ButtonBuilder()
        .setCustomId('rpg_hub:bank_modal_open')
        .setLabel(pickText(locale, { en: 'Bank Transfer', ru: 'Сумма', de: 'Betrag' }))
        .setStyle(ButtonStyle.Primary)
    );
  }
  row.addComponents(
    new ButtonBuilder().setCustomId('rpg_hub:daily').setLabel(pickText(locale, { en: 'Daily', ru: 'Ежедневная', de: 'Täglich' })).setEmoji('🎁').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('rpg_hub:work').setLabel(pickText(locale, { en: 'Work', ru: 'Работа', de: 'Arbeit' })).setEmoji('💼').setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [row] };
}

export function buildHuntMenuView(guild: Guild, userId: string, settings: GuildSettings) {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const wallet = getWallet(guild.id, userId);
  const combat = getCombatStats(guild.id, userId);
  const stats = getMemberStats(guild.id, userId);

  const baseCost = settings.economyHuntEnergyCost ?? 15;
  const estPower = Math.round(30 + (wallet.rpgLevel - 1) * 6 + combat.attackBonus * 1.4 + combat.defenseBonus * 0.9 + combat.healthBonus * 0.5);

  const embed = new EmbedBuilder()
    .setColor(0xEF4444)
    .setTitle(pickText(locale, { en: '⚔️ Choose Your Hunt', ru: '⚔️ Выберите охоту', de: '⚔️ Wähle deine Jagd' }))
    .setDescription(
      pickText(locale, {
        en: `Your Power: **~${estPower}** • Energy: **⚡ ${Math.round(stats.energy)}/100** • Level: **Lv. ${wallet.rpgLevel}**\n\n` +
            Object.values(HUNT_TIERS)
              .map(t => `${t.emoji} **${t.label.en}** — Power ~${t.enemyPower} • ⚡ ${Math.max(1, Math.round(baseCost * t.energyMult))} • ${t.rewardMult}x ${emoji}`)
              .join('\n'),
        ru: `Ваша сила: **~${estPower}** • Энергия: **⚡ ${Math.round(stats.energy)}/100** • Уровень: **Ур. ${wallet.rpgLevel}**\n\n` +
            Object.values(HUNT_TIERS)
              .map(t => `${t.emoji} **${t.label.ru}** — Сила ~${t.enemyPower} • ⚡ ${Math.max(1, Math.round(baseCost * t.energyMult))} • ${t.rewardMult}x ${emoji}`)
              .join('\n'),
        de: `Deine Stärke: **~${estPower}** • Energie: **⚡ ${Math.round(stats.energy)}/100** • Stufe: **Lv. ${wallet.rpgLevel}**\n\n` +
            Object.values(HUNT_TIERS)
              .map(t => `${t.emoji} **${t.label.de}** — Stärke ~${t.enemyPower} • ⚡ ${Math.max(1, Math.round(baseCost * t.energyMult))} • ${t.rewardMult}x ${emoji}`)
              .join('\n'),
      })
    );

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('rpg_hub:hunt_go:easy').setLabel(HUNT_TIERS.easy.label[locale]).setEmoji('🟢').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('rpg_hub:hunt_go:normal').setLabel(HUNT_TIERS.normal.label[locale]).setEmoji('🟡').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('rpg_hub:hunt_go:hard').setLabel(HUNT_TIERS.hard.label[locale]).setEmoji('🔴').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('rpg_hub:hunt_go:boss').setLabel(HUNT_TIERS.boss.label[locale]).setEmoji('👑').setStyle(ButtonStyle.Danger)
  );
  const rows: ActionRowBuilder<ButtonBuilder>[] = [row];
  if (settings.economyEnableEncounters) {
    rows.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId('rpg_hub:hunt_go:normal:stealth').setLabel(pickText(locale, { en: 'Stealth (Normal)', ru: 'Скрытность (Средне)', de: 'Schleichen (Normal)' })).setEmoji('🥷').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('rpg_hub:hunt_go:normal:scout').setLabel(pickText(locale, { en: 'Scout Ruins', ru: 'Обыскать руины', de: 'Ruinen erkunden' })).setEmoji('🧭').setStyle(ButtonStyle.Success)
      )
    );
  }

  return { embeds: [embed], components: rows };
}

export function buildShopMenuView(guild: Guild, userId: string, settings: GuildSettings, tab: 'roles' | 'gear' = 'roles') {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const wallet = getWallet(guild.id, userId);

  const components: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[] = [];
  const tabsRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('rpg_hub:shop_tab:roles')
      .setLabel(pickText(locale, { en: 'Server & Roles', ru: 'Сервер и роли', de: 'Server & Rollen' }))
      .setEmoji('👑')
      .setStyle(tab === 'roles' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('rpg_hub:shop_tab:gear')
      .setLabel(pickText(locale, { en: 'RPG Gear & Potions', ru: 'RPG вещи и зелья', de: 'RPG-Ausrüstung' }))
      .setEmoji('⚔️')
      .setStyle(tab === 'gear' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setDisabled(!settings.economyEnableRpg)
  );
  components.push(tabsRow);

  const embed = new EmbedBuilder()
    .setColor(0x9B59B6)
    .setTitle(`🏪 ${pickText(locale, { en: 'Shop', ru: 'Магазин', de: 'Shop' })}`);

  if (tab === 'roles') {
    const items = getShopItems(guild.id, true);
    if (items.length === 0) {
      embed.setDescription(pickText(locale, {
        en: `Balance: **${wallet.balance.toLocaleString()}** ${emoji}\n\nNo server items yet.`,
        ru: `Баланс: **${wallet.balance.toLocaleString()}** ${emoji}\n\nВ этом магазине пока нет товаров.`,
        de: `Guthaben: **${wallet.balance.toLocaleString()}** ${emoji}\n\nNoch keine Server-Artikel.`,
      }));
    } else {
      embed.setDescription(
        `💰 **${wallet.balance.toLocaleString()}** ${emoji}\n\n` +
        items.slice(0, 15).map(i => {
          const stock = i.stock === -1 ? '∞' : String(i.stock);
          const role = i.roleId ? ` → <@&${i.roleId}>` : '';
          return `**#${i.id}** ${i.name} — **${i.price.toLocaleString()}** ${emoji} (📦 ${stock})${role}${i.description ? `\n  ${i.description}` : ''}`;
        }).join('\n')
      );
      const select = new StringSelectMenuBuilder()
        .setCustomId('rpg_shop_buy:roles')
        .setPlaceholder(pickText(locale, { en: 'Select an item to buy...', ru: 'Выберите товар для покупки...', de: 'Artikel zum Kaufen wählen...' }))
        .addOptions(
          items.slice(0, 25).map(i =>
            new StringSelectMenuOptionBuilder()
              .setLabel(`${i.name.slice(0, 70)} — ${i.price}`)
              .setValue(String(i.id))
              .setDescription((i.description || (i.roleId ? 'Role reward' : 'Item')).slice(0, 80))
          )
        );
      components.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select));
    }
  } else {
    const gear = getShopItemDefinitions(guild.id).filter(i => i.enabled);
    if (gear.length === 0) {
      embed.setDescription(pickText(locale, {
        en: `Balance: **${wallet.balance.toLocaleString()}** ${emoji}\n\nNo RPG items available.`,
        ru: `Баланс: **${wallet.balance.toLocaleString()}** ${emoji}\n\nНет доступных RPG-предметов.`,
        de: `Guthaben: **${wallet.balance.toLocaleString()}** ${emoji}\n\nKeine RPG-Items verfügbar.`,
      }));
    } else {
      embed.setDescription(
        `💰 **${wallet.balance.toLocaleString()}** ${emoji}\n\n` +
        gear.slice(0, 15).map(i =>
          `${RARITY_EMOJI[i.rarity] ?? '⚪'} ${TYPE_EMOJI[i.type] ?? '📦'} **${i.name}** — **${i.price.toLocaleString()}** ${emoji} ${getStatPreview(i)}`
        ).join('\n')
      );
      const select = new StringSelectMenuBuilder()
        .setCustomId('rpg_shop_buy:gear')
        .setPlaceholder(pickText(locale, { en: 'Buy RPG item...', ru: 'Купить RPG-предмет...', de: 'RPG-Item kaufen...' }))
        .addOptions(
          gear.slice(0, 25).map(i =>
            new StringSelectMenuOptionBuilder()
              .setLabel(`${i.name.slice(0, 70)} — ${i.price}`)
              .setValue(String(i.id))
              .setDescription(`${i.rarity} ${i.type} ${getStatPreview(i)}`.slice(0, 90))
          )
        );
      components.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select));
    }
  }

  return { embeds: [embed], components };
}

export function buildInventoryMenuView(guild: Guild, userId: string, settings: GuildSettings) {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const inv = getInventory(guild.id, userId);
  const combat = getCombatStats(guild.id, userId);
  const stats = getMemberStats(guild.id, userId);

  const enriched = inv
    .map(entry => ({ entry, def: getItemDefinition(entry.itemId) }))
    .filter((x): x is { entry: typeof inv[number]; def: NonNullable<typeof x.def> } => Boolean(x.def));

  const embed = new EmbedBuilder()
    .setColor(0x6366F1)
    .setTitle(pickText(locale, { en: '🎒 Inventory & Equipment', ru: '🎒 Инвентарь и экипировка', de: '🎒 Inventar & Ausrüstung' }))
    .setDescription(
      enriched.length === 0
        ? pickText(locale, { en: 'Your bag is empty. Visit the Shop or go on a Hunt!', ru: 'Инвентарь пуст. Загляните в магазин или сходите на охоту!', de: 'Dein Inventar ist leer.' })
        : enriched
            .slice(0, 20)
            .map(({ entry, def }) =>
              `${entry.equipped ? '✅' : '▫️'} ${RARITY_EMOJI[def.rarity] ?? '⚪'} ${TYPE_EMOJI[def.type] ?? '📦'} **${def.name}** ×${entry.quantity} ${getStatPreview(def)}`
            )
            .join('\n')
    )
    .addFields({
      name: pickText(locale, { en: 'Active Stats', ru: 'Активные бонусы', de: 'Aktive Boni' }),
      value: `⚔️ +${combat.attackBonus} • 🛡️ +${combat.defenseBonus} • ❤️ +${combat.healthBonus} • 💥 +${combat.critChanceBonus}% • ⚡ ${Math.round(stats.energy)}/100`,
    });

  const components: ActionRowBuilder<StringSelectMenuBuilder>[] = [];
  if (enriched.length > 0) {
    const select = new StringSelectMenuBuilder()
      .setCustomId('rpg_inv_action')
      .setPlaceholder(pickText(locale, { en: 'Equip / Unequip / Use item...', ru: 'Надеть / Снять / Использовать...', de: 'Ausrüsten / Benutzen...' }))
      .addOptions(
        enriched.slice(0, 25).map(({ entry, def }) =>
          new StringSelectMenuOptionBuilder()
            .setLabel(`${def.type === 'potion' ? 'Use' : entry.equipped ? 'Unequip' : 'Equip'}: ${def.name.slice(0, 60)}`)
            .setValue(`${def.type === 'potion' ? 'use' : entry.equipped ? 'unequip' : 'equip'}:${def.id}`)
            .setDescription(`×${entry.quantity} ${getStatPreview(def)}`.slice(0, 90))
        )
      );
    components.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select));
  }

  return { embeds: [embed], components };
}

export async function buildLeaderboardView(guild: Guild, settings: GuildSettings) {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const top = getTopBalances(guild.id, 10);

  if (top.length === 0) {
    return {
      embeds: [
        new EmbedBuilder()
          .setColor(0xF1C40F)
          .setTitle(`🏆 ${pickText(locale, { en: 'Leaderboard', ru: 'Таблица лидеров', de: 'Rangliste' })}`)
          .setDescription(pickText(locale, { en: 'No wallets yet.', ru: 'Пока нет данных.', de: 'Noch keine Konten.' })),
      ],
    };
  }

  const lines = await Promise.all(
    top.map(async (entry, idx) => {
      const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `**${idx + 1}.**`;
      const member = guild.members.cache.get(entry.userId)
        ?? (await guild.members.fetch(entry.userId).catch(() => null));
      const label = member?.displayName ?? `<@${entry.userId}>`;
      const total = entry.balance + entry.bank;
      return `${medal} ${label} — **${total.toLocaleString()}** ${emoji} • Lv.${entry.rpgLevel}`;
    })
  );

  return {
    embeds: [
      new EmbedBuilder()
        .setColor(0xF1C40F)
        .setTitle(`🏆 ${pickText(locale, { en: 'Economy & RPG Leaderboard', ru: 'Топ экономики и RPG', de: 'Wirtschafts- & RPG-Rangliste' })}`)
        .setDescription(lines.join('\n')),
    ],
  };
}
