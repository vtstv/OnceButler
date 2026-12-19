// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - RPG Chest Drops & Scheduled Economy Tick Service
// Licensed under MIT License

import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  TextChannel,
  type ButtonInteraction,
  type Client,
} from 'discord.js';
import { getGlobalEconomyRpgConfig } from '../database/repositories/botSettingsRepo.js';
import {
  awardBankInterestForGuild,
  DEFAULT_TRANSACTION_RETENTION_DAYS,
  pruneOldTransactions,
} from '../database/repositories/economyRepo.js';
import { getItemDefinition } from '../database/repositories/inventoryRepo.js';
import { getGuildSettings, updateGuildSettings } from '../database/repositories/settingsRepo.js';
import { randomInt } from '../utils/random.js';
import { pickRandomLootItem } from './rpgCombat.js';
import {
  claimRpgDropAtomic,
  createRpgDrop,
  getExpiredUnclaimedDrops,
  markDropExpired,
} from './rpgDropsRepo.js';
import { getCurrencyEmoji, pickText, resolveEconomyLocale } from './rpgFormat.js';
import { getActiveBoss, spawnRaidBoss } from './rpgBossService.js';
import { expireOldMarketListings } from './rpgMarketRepo.js';

export async function spawnChestDrop(
  client: Client,
  guildId: string,
  overrideChannelId?: string | null
): Promise<{ ok: boolean; dropId?: number; messageId?: string; error?: string }> {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return { ok: false, error: 'Guild not found' };

  const settings = getGuildSettings(guildId);
  const globalCfg = getGlobalEconomyRpgConfig();
  if (!settings.enableEconomy) {
    return { ok: false, error: 'Economy module is disabled' };
  }

  const channelId = overrideChannelId || settings.economyDropChannelId || settings.economyHubChannelId;
  if (!channelId) return { ok: false, error: 'No drop channel configured' };

  const channel = guild.channels.cache.get(channelId);
  if (!channel || !(channel instanceof TextChannel)) {
    return { ok: false, error: 'Target drop channel must be a text channel' };
  }

  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const minCoins = Math.max(1, Math.min(globalCfg.maxDropCoins, settings.economyDropMinCoins ?? 25));
  const maxCoins = Math.max(minCoins, Math.min(globalCfg.maxDropCoins, settings.economyDropMaxCoins ?? 120));
  const rewardCoins = randomInt(minCoins, maxCoins);

  const itemChance = Math.min(100, Math.max(0, settings.economyDropItemChance ?? 15));
  const rewardItem =
    settings.economyEnableRpg && randomInt(1, 100) <= itemChance
      ? pickRandomLootItem(guildId, 'normal')
      : null;

  const placeholderEmbed = new EmbedBuilder()
    .setColor(0xF59E0B)
    .setTitle(pickText(locale, {
      en: '📦 Mystery Treasure Chest!',
      ru: '📦 Загадочный сундук!',
      de: '📦 Mysteriöse Schatztruhe!',
    }))
    .setDescription(pickText(locale, {
      en: `Be the first to claim **${rewardCoins.toLocaleString()}** ${emoji}${rewardItem ? ` + **${rewardItem.name}**` : ''}!`,
      ru: `Успей забрать первым: **${rewardCoins.toLocaleString()}** ${emoji}${rewardItem ? ` + **${rewardItem.name}**` : ''}!`,
      de: `Sei der Erste und hol dir **${rewardCoins.toLocaleString()}** ${emoji}${rewardItem ? ` + **${rewardItem.name}**` : ''}!`,
    }))
    .setFooter({
      text: pickText(locale, {
        en: 'Expires in 30 minutes',
        ru: 'Исчезнет через 30 минут',
        de: 'Läuft in 30 Minuten ab',
      }),
    });

  const msg = await channel.send({ embeds: [placeholderEmbed] });
  const dropId = createRpgDrop({
    guildId,
    channelId: channel.id,
    messageId: msg.id,
    rewardCoins,
    rewardItemId: rewardItem?.id ?? null,
    ttlMs: 30 * 60 * 1000,
  });

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`rpg_drop_claim:${dropId}`)
      .setLabel(pickText(locale, { en: 'Claim Chest!', ru: 'Забрать сундук!', de: 'Truhe öffnen!' }))
      .setEmoji('📦')
      .setStyle(ButtonStyle.Success)
  );

  await msg.edit({ embeds: [placeholderEmbed], components: [row] }).catch(() => {});
  updateGuildSettings(guildId, { economyLastDropAt: Date.now() });

  return { ok: true, dropId, messageId: msg.id };
}

export async function handleDropClaimButton(interaction: ButtonInteraction): Promise<void> {
  if (!interaction.guild) return;
  const parts = interaction.customId.split(':');
  const dropId = Number.parseInt(parts[1] ?? '', 10);
  if (!Number.isInteger(dropId) || dropId <= 0) return;

  const settings = getGuildSettings(interaction.guild.id);
  const locale = resolveEconomyLocale(settings, interaction.guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);

  const result = claimRpgDropAtomic(dropId, interaction.guild.id, interaction.user.id);
  if (!result.success || !result.drop) {
    const msg =
      result.reason === 'expired'
        ? pickText(locale, { en: '⌛ This chest has expired.', ru: '⌛ Этот сундук уже исчез.', de: '⌛ Diese Truhe ist abgelaufen.' })
        : pickText(locale, { en: '😅 Someone already claimed this chest!', ru: '😅 Кто-то уже забрал этот сундук!', de: '😅 Jemand hat diese Truhe schon geöffnet!' });
    await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
    return;
  }

  const item = result.drop.rewardItemId ? getItemDefinition(result.drop.rewardItemId) : null;
  const claimedEmbed = EmbedBuilder.from(interaction.message.embeds[0] ?? new EmbedBuilder())
    .setColor(0x10B981)
    .setDescription(pickText(locale, {
      en: `🎉 <@${interaction.user.id}> claimed **${result.drop.rewardCoins.toLocaleString()}** ${emoji}${item ? ` + **${item.name}**` : ''}!`,
      ru: `🎉 <@${interaction.user.id}> забрал(а) **${result.drop.rewardCoins.toLocaleString()}** ${emoji}${item ? ` + **${item.name}**` : ''}!`,
      de: `🎉 <@${interaction.user.id}> hat **${result.drop.rewardCoins.toLocaleString()}** ${emoji}${item ? ` + **${item.name}**` : ''} erhalten!`,
    }))
    .setFooter({
      text: pickText(locale, { en: 'Claimed', ru: 'Забрано', de: 'Abgeholt' }),
    });

  await interaction.update({ embeds: [claimedEmbed], components: [] }).catch(() => {});
}

const TRANSACTION_PRUNE_INTERVAL_MS = 6 * 60 * 60 * 1000;
let lastTransactionPruneAt = 0;

export async function processEconomyRpgTick(client: Client): Promise<void> {
  const globalCfg = getGlobalEconomyRpgConfig();
  const now = Date.now();

  for (const guild of client.guilds.cache.values()) {
    const settings = getGuildSettings(guild.id);
    if (!settings.enableEconomy) continue;

    // 1. Bank interest payout
    if (settings.economyEnableBank && settings.economyBankInterest > 0) {
      const rate = Math.min(globalCfg.maxBankInterest, settings.economyBankInterest);
      const intervalHours = Math.max(1, settings.economyBankInterestIntervalHours ?? 24);
      const paid = awardBankInterestForGuild(guild.id, rate, intervalHours);
      if (paid.paidUsers > 0) {
        console.log(`[ECONOMY] Paid bank interest in ${guild.name}: ${paid.paidUsers} users, ${paid.totalInterest} coins`);
      }
    }

    // 2. Scheduled chest drops
    if (
      globalCfg.allowDropsGlobal &&
      settings.economyEnableDrops &&
      settings.economyDropChannelId
    ) {
      const minIntervalMs = Math.max(globalCfg.minDropIntervalMinutes, settings.economyDropIntervalMinutes ?? 180) * 60 * 1000;
      const lastDropAt = settings.economyLastDropAt ?? 0;
      if (now - lastDropAt >= minIntervalMs) {
        await spawnChestDrop(client, guild.id, settings.economyDropChannelId).catch(err => {
          console.error(`[RPG DROP] Failed in ${guild.name}:`, err);
        });
      }
    }

    // 3. Scheduled server Raid Boss
    if (
      globalCfg.allowPveGlobal &&
      settings.economyEnableBoss &&
      (settings.economyBossChannelId || settings.economyHubChannelId) &&
      !getActiveBoss(guild.id)
    ) {
      const bossIntervalMs = Math.max(1, settings.economyBossIntervalHours ?? 24) * 60 * 60 * 1000;
      const lastBossAt = settings.economyLastBossAt ?? 0;
      if (now - lastBossAt >= bossIntervalMs) {
        await spawnRaidBoss(client, guild.id, settings.economyBossChannelId).catch(err => {
          console.error(`[RPG BOSS] Failed in ${guild.name}:`, err);
        });
      }
    }
  }

  // 4. Expire old market listings safely back to sellers
  expireOldMarketListings();

  // 5. Periodically prune old economy transaction logs (bounded batch, every 6h)
  if (now - lastTransactionPruneAt >= TRANSACTION_PRUNE_INTERVAL_MS) {
    lastTransactionPruneAt = now;
    try {
      const pruned = pruneOldTransactions(DEFAULT_TRANSACTION_RETENTION_DAYS);
      if (pruned > 0) {
        console.log(`[ECONOMY] Pruned ${pruned} old transactions (>${DEFAULT_TRANSACTION_RETENTION_DAYS}d)`);
      }
    } catch (err) {
      console.error('[ECONOMY] Failed to prune old transactions:', err);
    }
  }

  // 6. Clean up expired unclaimed drop messages
  const expired = getExpiredUnclaimedDrops(10);
  for (const drop of expired) {
    markDropExpired(drop.id);
    try {
      const guild = client.guilds.cache.get(drop.guildId);
      const ch = guild?.channels.cache.get(drop.channelId);
      if (ch instanceof TextChannel) {
        const msg = await ch.messages.fetch(drop.messageId).catch(() => null);
        if (msg && msg.embeds[0]) {
          const settings = getGuildSettings(drop.guildId);
          const locale = resolveEconomyLocale(settings, guild?.preferredLocale);
          const expEmbed = EmbedBuilder.from(msg.embeds[0])
            .setColor(0x6B7280)
            .setFooter({
              text: pickText(locale, { en: 'Expired', ru: 'Истёк', de: 'Abgelaufen' }),
            });
          await msg.edit({ embeds: [expEmbed], components: [] }).catch(() => {});
        }
      }
    } catch {
      // Ignore deleted channel/message errors
    }
  }
}
