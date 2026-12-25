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
import { isModuleAllowedForGuild } from '../database/repositories/moduleAccessRepo.js';
import { randomInt } from '../utils/random.js';
import { pickRandomLootItem } from './rpgCombat.js';
import {
  claimRpgDropAtomic,
  createRpgDrop,
  getExpiredUnclaimedDrops,
  markDropExpired,
} from './rpgDropsRepo.js';
import { getCurrencyEmoji, localizeRpgItemName, resolveEconomyLocale, resolveNonHubChannelId, tRpg } from './rpgFormat.js';
import { flushPendingRpgEvents, flushRpgEventById } from './rpgFeedPublisher.js';
import { evaluateBossSpawnSchedule } from './rpgBossSchedule.js';
import { expireDueBosses, getActiveBoss, getPendingBossCloseSyncs, spawnRaidBoss, syncBossDiscordMessage } from './rpgBossService.js';
import { processPassiveEnergyRegenForGuild } from './rpgEnergyService.js';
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

  const rawChannelId = overrideChannelId || settings.economyDropChannelId;
  if (rawChannelId && settings.economyHubChannelId && rawChannelId === settings.economyHubChannelId) {
    return { ok: false, error: 'Drop channel cannot be the RPG hub channel' };
  }
  const channelId = resolveNonHubChannelId(rawChannelId, settings.economyHubChannelId);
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
      ? pickRandomLootItem(guildId, 'normal', settings.economyLootWeightsJson)
      : null;

  const itemPart = rewardItem ? ` + **${localizeRpgItemName(rewardItem.name, locale)}**` : '';
  const placeholderEmbed = new EmbedBuilder()
    .setColor(0xF59E0B)
    .setTitle(tRpg(locale, 'rpg.drop.title'))
    .setDescription(
      tRpg(locale, 'rpg.drop.desc', {
        coins: rewardCoins.toLocaleString(),
        emoji,
        itemPart,
      })
    )
    .setFooter({ text: tRpg(locale, 'rpg.drop.footer') });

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
      .setLabel(tRpg(locale, 'rpg.drop.claimBtn'))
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

  const result = claimRpgDropAtomic(dropId, interaction.guild.id, interaction.user.id, { source: 'discord' });
  if (!result.success || !result.drop) {
    const msg =
      result.reason === 'expired'
        ? tRpg(locale, 'rpg.drop.expired')
        : tRpg(locale, 'rpg.drop.alreadyClaimed');
    await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
    return;
  }

  // Best-effort async Discord log channel publish OUTSIDE the transaction
  if (result.eventId !== undefined) {
    void flushRpgEventById(result.eventId).catch(() => {});
  }

  const item = result.drop.rewardItemId ? getItemDefinition(result.drop.rewardItemId) : null;
  const itemPart = item ? ` + **${localizeRpgItemName(item.name, locale)}**` : '';
  const claimedEmbed = EmbedBuilder.from(interaction.message.embeds[0] ?? new EmbedBuilder())
    .setColor(0x10B981)
    .setDescription(
      tRpg(locale, 'rpg.drop.claimed', {
        userId: interaction.user.id,
        coins: result.drop.rewardCoins.toLocaleString(),
        emoji,
        itemPart,
      })
    )
    .setFooter({ text: tRpg(locale, 'rpg.drop.claimedFooter') });

  await interaction.update({ embeds: [claimedEmbed], components: [] }).catch(() => {});
}

const TRANSACTION_PRUNE_INTERVAL_MS = 6 * 60 * 60 * 1000;
let lastTransactionPruneAt = 0;

export async function cleanupExpiredDropMessage(
  client: Client,
  drop: { id: number; guildId: string; channelId: string; messageId: string },
  settings = getGuildSettings(drop.guildId)
): Promise<'deleted' | 'edited' | 'missing' | 'skipped'> {
  try {
    const guild = client.guilds.cache.get(drop.guildId);
    const ch = guild?.channels.cache.get(drop.channelId) as TextChannel | undefined;
    if (!ch || typeof ch.messages?.fetch !== 'function') return 'missing';
    const msg = await ch.messages.fetch(drop.messageId).catch(() => null);
    if (!msg) return 'missing';

    if (settings.economyDropDeleteExpired) {
      await msg.delete().catch(() => {});
      return 'deleted';
    }

    if (msg.embeds[0]) {
      const locale = resolveEconomyLocale(settings, guild?.preferredLocale);
      const expEmbed = EmbedBuilder.from(msg.embeds[0])
        .setColor(0x6B7280)
        .setFooter({ text: tRpg(locale, 'rpg.drop.expiredFooter') });
      await msg.edit({ embeds: [expEmbed], components: [] }).catch(() => {});
      return 'edited';
    }
    return 'skipped';
  } catch {
    return 'missing';
  }
}

export async function processEconomyRpgTick(client: Client): Promise<void> {
  const globalCfg = getGlobalEconomyRpgConfig();
  const now = Date.now();

  for (const guild of client.guilds.cache.values()) {
    if (!isModuleAllowedForGuild(guild.id, 'economy')) continue;
    const settings = getGuildSettings(guild.id);
    if (!settings.enableEconomy) continue;

    // 0. Exact wall-clock passive energy regeneration (works even without Dynamic Roles)
    processPassiveEnergyRegenForGuild(guild.id, settings, now);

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

    // 3. Scheduled server Raid Boss (expire due bosses + reconcile any unsynced closed Discord posts)
    const expiredBosses = expireDueBosses(guild.id, now);
    const toSyncIds = new Set<number>(expiredBosses.map((eb) => eb.id));
    for (const pb of getPendingBossCloseSyncs(guild.id, 5)) {
      toSyncIds.add(pb.id);
    }
    for (const bossId of toSyncIds) {
      await syncBossDiscordMessage(client, bossId, settings).catch(() => {});
    }
    const bossChannelId = resolveNonHubChannelId(settings.economyBossChannelId, settings.economyHubChannelId);
    if (
      globalCfg.allowPveGlobal &&
      settings.economyEnableBoss &&
      bossChannelId
    ) {
      const hasActive = Boolean(getActiveBoss(guild.id, now));
      const decision = evaluateBossSpawnSchedule(settings, now, hasActive);
      if (decision.patch) {
        updateGuildSettings(guild.id, decision.patch);
      }
      if (decision.shouldSpawn && !hasActive) {
        const res = await spawnRaidBoss(client, guild.id, bossChannelId, now).catch(err => {
          console.error(`[RPG BOSS] Failed in ${guild.name}:`, err);
          return { ok: false };
        });
        if (res.ok && decision.onSpawnSuccessPatch) {
          updateGuildSettings(guild.id, decision.onSpawnSuccessPatch);
        }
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
    await cleanupExpiredDropMessage(client, drop);
  }

  // 7. Flush any transactional RPG events waiting to be published to Discord log channels
  await flushPendingRpgEvents(20).catch(() => {});
}
