// Copyright (c) 2025-2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Economy Commands (Unified Currency, Streak, Fee & Interactive Views)
// Licensed under MIT License

import {
  ChatInputCommandInteraction,
  EmbedBuilder,
  MessageFlags,
} from 'discord.js';
import { t, type Locale } from '../../utils/i18n.js';
import {
  addBalance,
  removeBalance,
  getShopItem,
  purchaseItem,
  logTransaction,
  createShopItem,
  deleteShopItem,
} from '../../database/repositories/economyRepo.js';
import { executeBankDeposit, executeBankWithdraw } from '../../rpg/rpgBankService.js';
import { getGuildSettings } from '../../database/repositories/settingsRepo.js';
import { hasAdminPermission } from './utils.js';
import { executeDailyClaim, executePlayerTransfer, executeWorkClaim } from '../../rpg/rpgActions.js';
import {
  formatRelativeTimestamp,
  getCurrencyEmoji,
  getCurrencyName,
  pickText,
  resolveEconomyLocale,
} from '../../rpg/rpgFormat.js';
import { buildLeaderboardView, buildShopMenuView, buildWalletView } from '../../rpg/rpgHubService.js';

export async function handleEconomyAlias(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: 'This command can only be used in a server.', flags: MessageFlags.Ephemeral });
    return;
  }

  const settings = getGuildSettings(interaction.guild.id);
  const locale = resolveEconomyLocale(settings, interaction.guild.preferredLocale);
  if (!settings.enableEconomy) {
    await interaction.reply({ content: t(locale, 'economy.disabled'), flags: MessageFlags.Ephemeral });
    return;
  }

  switch (interaction.commandName) {
    case 'balance':
      await handleBalance(interaction, locale);
      break;
    case 'daily':
      await handleDaily(interaction, locale);
      break;
    case 'work':
      await handleWork(interaction, locale);
      break;
    case 'shop':
      await handleShop(interaction, locale);
      break;
  }
}

export async function handleEconomy(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: 'This command can only be used in a server.', flags: MessageFlags.Ephemeral });
    return;
  }

  const settings = getGuildSettings(interaction.guild.id);
  const locale = resolveEconomyLocale(settings, interaction.guild.preferredLocale);
  if (!settings.enableEconomy) {
    await interaction.reply({ content: t(locale, 'economy.disabled'), flags: MessageFlags.Ephemeral });
    return;
  }

  const subcommandGroup = interaction.options.getSubcommandGroup(false);
  const subcommand = interaction.options.getSubcommand();

  // Owner/Admin and Bot Manager have equal permissions in Economy & RPG
  if (subcommandGroup === 'admin') {
    if (!hasAdminPermission(interaction)) {
      await interaction.reply({ content: t(locale, 'errors.adminOnly'), flags: MessageFlags.Ephemeral });
      return;
    }

    switch (subcommand) {
      case 'give':
        await handleAdminGive(interaction, locale);
        break;
      case 'take':
        await handleAdminTake(interaction, locale);
        break;
      case 'additem':
        await handleAdminAddItem(interaction, locale);
        break;
      case 'removeitem':
        await handleAdminRemoveItem(interaction, locale);
        break;
    }
    return;
  }

  switch (subcommand) {
    case 'balance':
      await handleBalance(interaction, locale);
      break;
    case 'daily':
      await handleDaily(interaction, locale);
      break;
    case 'work':
      await handleWork(interaction, locale);
      break;
    case 'pay':
      await handlePay(interaction, locale);
      break;
    case 'deposit':
      await handleDeposit(interaction, locale);
      break;
    case 'withdraw':
      await handleWithdraw(interaction, locale);
      break;
    case 'leaderboard':
      await handleLeaderboard(interaction, locale);
      break;
    case 'shop':
      await handleShop(interaction, locale);
      break;
    case 'buy':
      await handleBuy(interaction, locale);
      break;
  }
}

async function handleBalance(interaction: ChatInputCommandInteraction, _locale: Locale): Promise<void> {
  const settings = getGuildSettings(interaction.guild!.id);
  const target = interaction.options.getUser('user') ?? interaction.user;
  const view = buildWalletView(
    interaction.guild!,
    target.id,
    target.username,
    target.displayAvatarURL(),
    settings
  );
  // Only show action buttons when checking own balance
  const payload = target.id === interaction.user.id ? view : { embeds: view.embeds };
  await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
}

async function handleDaily(interaction: ChatInputCommandInteraction, locale: Locale): Promise<void> {
  const settings = getGuildSettings(interaction.guild!.id);
  const emoji = getCurrencyEmoji(settings);
  const res = executeDailyClaim(interaction.guild!.id, interaction.user.id, settings);

  if (!res.ok) {
    const when = res.nextDailyAtMs ? formatRelativeTimestamp(res.nextDailyAtMs) : '';
    await interaction.reply({
      content: pickText(locale, {
        en: `⏳ Next daily reward available ${when}.`,
        ru: `⏳ Следующая ежедневная награда будет доступна ${when}.`,
        de: `⏳ Nächste tägliche Belohnung verfügbar ${when}.`,
      }),
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const embed = new EmbedBuilder()
    .setTitle(t(locale, 'economy.daily.title'))
    .setDescription(
      t(locale, 'economy.daily.claimed', { amount: (res.totalAmount ?? 0).toLocaleString(), emoji }) +
      (res.bonusAmount && res.bonusAmount > 0 ? `\n(+${res.bonusAmount.toLocaleString()} ${emoji} streak bonus)` : '') +
      `\n🔥 **Streak:** ${res.streak}` +
      (res.xpEarned ? ` • ⭐ +${res.xpEarned} XP` : '') +
      (res.leveledUp ? `\n🎉 **Lv. ${res.newLevel}!**` : '')
    )
    .setColor(0x2ECC71)
    .setFooter({ text: t(locale, 'economy.daily.footer') });

  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

async function handleWork(interaction: ChatInputCommandInteraction, locale: Locale): Promise<void> {
  const settings = getGuildSettings(interaction.guild!.id);
  const emoji = getCurrencyEmoji(settings);
  const name = getCurrencyName(settings);
  const res = executeWorkClaim(interaction.guild!.id, interaction.user.id, settings);

  if (!res.ok) {
    const when = res.nextWorkAtMs ? formatRelativeTimestamp(res.nextWorkAtMs) : '';
    await interaction.reply({
      content: pickText(locale, {
        en: `⏳ You can work again ${when}.`,
        ru: `⏳ Снова работать можно ${when}.`,
        de: `⏳ Du kannst wieder arbeiten ${when}.`,
      }),
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const workKeys = ['economy.work.msg1', 'economy.work.msg2', 'economy.work.msg3', 'economy.work.msg4',
                    'economy.work.msg5', 'economy.work.msg6', 'economy.work.msg7', 'economy.work.msg8'];
  const message = t(locale, workKeys[Math.floor(Math.random() * workKeys.length)]);

  const embed = new EmbedBuilder()
    .setTitle(t(locale, 'economy.work.title'))
    .setDescription(
      `${message} **${(res.amount ?? 0).toLocaleString()}** ${emoji} ${name}!` +
      (res.xpEarned ? `\n⭐ +${res.xpEarned} XP` : '') +
      (res.leveledUp ? ` • 🎉 **Lv. ${res.newLevel}!**` : '')
    )
    .setColor(0x3498DB)
    .setFooter({ text: t(locale, 'economy.work.footer') });

  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

async function handlePay(interaction: ChatInputCommandInteraction, locale: Locale): Promise<void> {
  const settings = getGuildSettings(interaction.guild!.id);
  const emoji = getCurrencyEmoji(settings);
  const target = interaction.options.getUser('user', true);
  const amount = interaction.options.getInteger('amount', true);

  if (target.id === interaction.user.id) {
    await interaction.reply({ content: t(locale, 'economy.cantPaySelf'), flags: MessageFlags.Ephemeral });
    return;
  }
  if (target.bot) {
    await interaction.reply({ content: t(locale, 'economy.cantPayBot'), flags: MessageFlags.Ephemeral });
    return;
  }
  if (amount <= 0) {
    await interaction.reply({ content: t(locale, 'economy.amountPositive'), flags: MessageFlags.Ephemeral });
    return;
  }

  const res = executePlayerTransfer(
    interaction.guild!.id,
    interaction.user.id,
    target.id,
    amount,
    interaction.user.username,
    target.username,
    settings
  );

  if (!res.success) {
    await interaction.reply({ content: t(locale, 'economy.insufficientBalance'), flags: MessageFlags.Ephemeral });
    return;
  }

  const feeNote = res.fee > 0
    ? pickText(locale, {
        en: `\n💸 Fee: **${res.fee.toLocaleString()}** ${emoji} (received: **${res.netAmount.toLocaleString()}** ${emoji})`,
        ru: `\n💸 Комиссия: **${res.fee.toLocaleString()}** ${emoji} (получено: **${res.netAmount.toLocaleString()}** ${emoji})`,
        de: `\n💸 Gebühr: **${res.fee.toLocaleString()}** ${emoji} (erhalten: **${res.netAmount.toLocaleString()}** ${emoji})`,
      })
    : '';

  const embed = new EmbedBuilder()
    .setTitle(t(locale, 'economy.pay.title'))
    .setDescription(t(locale, 'economy.pay.desc', { amount: amount.toLocaleString(), emoji, target: target.toString() }) + feeNote)
    .setColor(0x2ECC71);

  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

async function handleDeposit(interaction: ChatInputCommandInteraction, locale: Locale): Promise<void> {
  const settings = getGuildSettings(interaction.guild!.id);
  const emoji = getCurrencyEmoji(settings);
  if (!settings.economyEnableBank) {
    await interaction.reply({ content: '🏦 Bank is disabled on this server.', flags: MessageFlags.Ephemeral });
    return;
  }
  const amount = interaction.options.getInteger('amount', true);
  if (amount <= 0) {
    await interaction.reply({ content: t(locale, 'economy.amountPositive'), flags: MessageFlags.Ephemeral });
    return;
  }
  const res = executeBankDeposit(interaction.guild!.id, interaction.user.id, amount, settings, 'discord');
  if (!res.ok) {
    const msg =
      res.error === 'cooldown' && res.nextReadyAtMs
        ? t(locale, 'economy.bank.cooldown', { unix: String(Math.ceil(res.nextReadyAtMs / 1000)) })
        : res.error === 'daily_limit'
          ? t(locale, 'economy.bank.dailyLimit', { limit: String(res.dailyLimit ?? 0) })
          : t(locale, 'economy.deposit.failed');
    await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
    return;
  }
  const embed = new EmbedBuilder()
    .setTitle(t(locale, 'economy.deposit.title'))
    .setDescription(t(locale, 'economy.deposit.desc', { amount: amount.toLocaleString(), emoji }))
    .setColor(0x3498DB);
  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

async function handleWithdraw(interaction: ChatInputCommandInteraction, locale: Locale): Promise<void> {
  const settings = getGuildSettings(interaction.guild!.id);
  const emoji = getCurrencyEmoji(settings);
  if (!settings.economyEnableBank) {
    await interaction.reply({ content: '🏦 Bank is disabled on this server.', flags: MessageFlags.Ephemeral });
    return;
  }
  const amount = interaction.options.getInteger('amount', true);
  if (amount <= 0) {
    await interaction.reply({ content: t(locale, 'economy.amountPositive'), flags: MessageFlags.Ephemeral });
    return;
  }
  const res = executeBankWithdraw(interaction.guild!.id, interaction.user.id, amount, settings, 'discord');
  if (!res.ok) {
    const msg =
      res.error === 'cooldown' && res.nextReadyAtMs
        ? t(locale, 'economy.bank.cooldown', { unix: String(Math.ceil(res.nextReadyAtMs / 1000)) })
        : res.error === 'daily_limit'
          ? t(locale, 'economy.bank.dailyLimit', { limit: String(res.dailyLimit ?? 0) })
          : t(locale, 'economy.withdraw.failed');
    await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
    return;
  }
  const feeNote = res.fee && res.fee > 0
    ? `\n${t(locale, 'economy.bank.feeNote', { fee: res.fee.toLocaleString(), net: (res.netReceived ?? amount).toLocaleString(), emoji })}`
    : '';
  const embed = new EmbedBuilder()
    .setTitle(t(locale, 'economy.withdraw.title'))
    .setDescription(t(locale, 'economy.withdraw.desc', { amount: amount.toLocaleString(), emoji }) + feeNote)
    .setColor(0x3498DB);
  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

async function handleLeaderboard(interaction: ChatInputCommandInteraction, _locale: Locale): Promise<void> {
  const settings = getGuildSettings(interaction.guild!.id);
  const view = await buildLeaderboardView(interaction.guild!, settings);
  const isInHub = Boolean(
    settings.economyHubChannelId && interaction.channelId === settings.economyHubChannelId
  );
  await interaction.reply(isInHub ? { ...view, flags: MessageFlags.Ephemeral } : view);
}

async function handleShop(interaction: ChatInputCommandInteraction, _locale: Locale): Promise<void> {
  const settings = getGuildSettings(interaction.guild!.id);
  if (!settings.economyEnableShop) {
    await interaction.reply({ content: '🏪 Shop is disabled on this server.', flags: MessageFlags.Ephemeral });
    return;
  }
  const view = buildShopMenuView(
    interaction.guild!,
    interaction.user.id,
    settings,
    settings.economyEnableRpg ? 'weapons' : 'roles',
    0
  );
  await interaction.reply({ ...view, flags: MessageFlags.Ephemeral });
}

async function handleBuy(interaction: ChatInputCommandInteraction, locale: Locale): Promise<void> {
  const settings = getGuildSettings(interaction.guild!.id);
  const emoji = getCurrencyEmoji(settings);
  if (!settings.economyEnableShop) {
    await interaction.reply({ content: '🏪 Shop is disabled on this server.', flags: MessageFlags.Ephemeral });
    return;
  }
  const itemId = interaction.options.getInteger('item_id', true);
  const result = purchaseItem(interaction.guild!.id, interaction.user.id, itemId);

  if (!result.success || !result.item) {
    await interaction.reply({ content: `❌ ${result.error}`, flags: MessageFlags.Ephemeral });
    return;
  }

  const item = result.item;
  if (item.roleId) {
    try {
      const member = await interaction.guild!.members.fetch(interaction.user.id);
      const role = interaction.guild!.roles.cache.get(item.roleId);
      if (role) {
        await member.roles.add(role, `Purchased from shop: ${item.name}`);
      }
    } catch (error) {
      console.error('[Economy] Failed to add role:', error);
    }
  }

  const embed = new EmbedBuilder()
    .setTitle(t(locale, 'economy.buy.title'))
    .setDescription(t(locale, 'economy.buy.desc', { item: item.name, price: item.price.toLocaleString(), emoji }))
    .setColor(0x2ECC71);

  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

async function handleAdminGive(interaction: ChatInputCommandInteraction, locale: Locale): Promise<void> {
  const settings = getGuildSettings(interaction.guild!.id);
  const emoji = getCurrencyEmoji(settings);
  const target = interaction.options.getUser('user', true);
  const amount = interaction.options.getInteger('amount', true);

  if (amount <= 0) {
    await interaction.reply({ content: t(locale, 'economy.amountPositive'), flags: MessageFlags.Ephemeral });
    return;
  }

  addBalance(interaction.guild!.id, target.id, amount);
  logTransaction(interaction.guild!.id, target.id, 'admin', amount, `Given by ${interaction.user.username}`);

  await interaction.reply({
    content: t(locale, 'economy.admin.gave', { amount: amount.toLocaleString(), emoji, target: target.toString() }),
    flags: MessageFlags.Ephemeral,
  });
}

async function handleAdminTake(interaction: ChatInputCommandInteraction, locale: Locale): Promise<void> {
  const settings = getGuildSettings(interaction.guild!.id);
  const emoji = getCurrencyEmoji(settings);
  const target = interaction.options.getUser('user', true);
  const amount = interaction.options.getInteger('amount', true);

  if (amount <= 0) {
    await interaction.reply({ content: t(locale, 'economy.amountPositive'), flags: MessageFlags.Ephemeral });
    return;
  }

  const success = removeBalance(interaction.guild!.id, target.id, amount);
  if (!success) {
    await interaction.reply({ content: t(locale, 'economy.userNoBalance'), flags: MessageFlags.Ephemeral });
    return;
  }

  logTransaction(interaction.guild!.id, target.id, 'admin', -amount, `Taken by ${interaction.user.username}`);

  await interaction.reply({
    content: t(locale, 'economy.admin.took', { amount: amount.toLocaleString(), emoji, target: target.toString() }),
    flags: MessageFlags.Ephemeral,
  });
}

async function handleAdminAddItem(interaction: ChatInputCommandInteraction, locale: Locale): Promise<void> {
  const settings = getGuildSettings(interaction.guild!.id);
  const emoji = getCurrencyEmoji(settings);
  const name = interaction.options.getString('name', true);
  const description = interaction.options.getString('description', true);
  const price = interaction.options.getInteger('price', true);
  const role = interaction.options.getRole('role');
  const stock = interaction.options.getInteger('stock') ?? -1;

  if (price <= 0) {
    await interaction.reply({ content: t(locale, 'economy.amountPositive'), flags: MessageFlags.Ephemeral });
    return;
  }

  const itemId = createShopItem(interaction.guild!.id, name, description, price, role?.id ?? null, stock);
  const embed = new EmbedBuilder()
    .setTitle(t(locale, 'economy.admin.itemAdded'))
    .setColor(0x2ECC71)
    .addFields(
      { name: 'ID', value: `#${itemId}`, inline: true },
      { name: 'Name', value: name, inline: true },
      { name: 'Price', value: `${price.toLocaleString()} ${emoji}`, inline: true },
      { name: 'Description', value: description },
      { name: 'Role Reward', value: role ? `${role}` : 'None', inline: true },
      { name: 'Stock', value: stock === -1 ? 'Unlimited' : stock.toString(), inline: true }
    );

  await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

async function handleAdminRemoveItem(interaction: ChatInputCommandInteraction, locale: Locale): Promise<void> {
  const itemId = interaction.options.getInteger('item_id', true);
  const item = getShopItem(itemId);
  if (!item || item.guildId !== interaction.guild!.id) {
    await interaction.reply({ content: t(locale, 'economy.itemNotFound'), flags: MessageFlags.Ephemeral });
    return;
  }
  deleteShopItem(itemId);
  await interaction.reply({
    content: t(locale, 'economy.admin.itemRemoved', { name: item.name, id: itemId.toString() }),
    flags: MessageFlags.Ephemeral,
  });
}
