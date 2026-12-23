// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Ephemeral Interactive Contracts UI (Buttons Only, No Chat Spam, No Collector Timer)
// Licensed under MIT License

import crypto from 'node:crypto';
import { getPowerEmojiString } from './rpgItemEmojis.js';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  type ButtonInteraction,
  type Guild,
} from 'discord.js';
import { getGuildSettings, type GuildSettings } from '../database/repositories/settingsRepo.js';
import {
  CONTRACT_EXCHANGE_OFFERS,
  CONTRACT_TIER_REWARDS,
  getContractTarget,
  type ContractApproach,
  type ContractRewardChoice,
  type ContractTier,
} from './rpgContractsConfig.js';
import {
  claimContractTierReward,
  exchangeContractTokens,
  executeContractAttempt,
  getContractsState,
} from './rpgContractsService.js';
import { getCurrencyEmoji, resolveEconomyLocale, tRpg } from './rpgFormat.js';
import type { Locale } from '../utils/i18n.js';
import { isCardUiEnabledForUser } from './cards/cardConfig.js';
import {
  buildContractResultCard,
  buildContractTargetCard,
  buildContractsOverviewCard,
} from './cards/contractsCardView.js';

function getApproachLabel(locale: Locale, approach: ContractApproach): string {
  return tRpg(locale, `rpg.contracts.approach.${approach}`);
}

function getRiskLabel(locale: Locale, risk: 'low' | 'medium' | 'high'): string {
  return tRpg(locale, `rpg.contracts.risk.${risk}`);
}

function getTargetName(locale: Locale, targetId: string): string {
  return tRpg(locale, `rpg.contracts.target.${targetId}.name`);
}

function getTraitDesc(locale: Locale, traitKey: string): string {
  return tRpg(locale, `rpg.contracts.trait.${traitKey}`);
}

export function buildContractsOverviewView(guild: Guild, userId: string, settings: GuildSettings) {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const state = getContractsState(guild.id, userId, settings);

  if (!state.enabled) {
    const embed = new EmbedBuilder()
      .setColor(0x6B7280)
      .setTitle(tRpg(locale, 'rpg.contracts.title'))
      .setDescription(tRpg(locale, 'rpg.contracts.disabled'));
    return { embeds: [embed], components: [] };
  }

  const lines: string[] = [];
  if (!state.eliteUnlocked) {
    lines.push(tRpg(locale, 'rpg.contracts.lockedHint'));
  } else {
    const smallOffer = CONTRACT_EXCHANGE_OFFERS[0];
    lines.push(
      tRpg(locale, 'rpg.contracts.headerStats', {
        tokens: state.tokens,
        energy: state.energy,
        cost: smallOffer.tokenCost,
        shards: smallOffer.shardsReward,
      })
    );
    const cdText =
      state.nextAttemptAtMs && state.nextAttemptAtMs > Date.now()
        ? ` • ⏳ ${Math.ceil((state.nextAttemptAtMs - Date.now()) / 60000)}m`
        : '';
    lines.push(
      tRpg(locale, 'rpg.contracts.limitsLine', {
        used: state.dailyWinsUsed,
        limit: state.dailyWinLimit,
      }) + cdText
    );
  }

  for (const tier of [1, 2, 3] as ContractTier[]) {
    const tierTargets = state.targets.filter((t) => !t.isChallenge && t.tier === tier);
    const reward = state.tierRewards.find((r) => r.tier === tier);
    const statusIcon = reward?.cleared ? '✅' : reward?.unlocked ? '🔓' : '🔒';
    const pendingTag = reward?.pendingChoice ? ` • **${tRpg(locale, 'rpg.contracts.rewardPendingShort')}**` : '';
    lines.push(`\n**${statusIcon} ${tRpg(locale, `rpg.contracts.tier.${tier}`)}**${pendingTag}`);
    for (const t of tierTargets) {
      const tIcon = t.cleared ? '✅' : t.unlocked ? t.emoji : '🔒';
      const rec = t.unlocked ? ` • ⚡${t.energyCost} • ${t.repeatTokens} 🎖️` : '';
      lines.push(`> ${tIcon} **${getTargetName(locale, t.id)}** — ${getTraitDesc(locale, t.traitKey)}${rec}`);
    }
  }

  const challenge = state.targets.find((t) => t.isChallenge);
  if (challenge) {
    const cIcon = challenge.cleared ? '🏆' : challenge.unlocked ? '🔥' : '🔒';
    lines.push(`\n**${cIcon} ${tRpg(locale, 'rpg.contracts.challengeHeading')}**`);
    lines.push(
      `> ${getTargetName(locale, challenge.id)} — ${tRpg(locale, 'rpg.contracts.modifier.no_crit')} • ${tRpg(locale, 'rpg.contracts.challengeRewardLine')}`
    );
  }

  const embed = new EmbedBuilder()
    .setColor(state.eliteUnlocked ? 0xD9A441 : 0x6B7280)
    .setTitle(tRpg(locale, 'rpg.contracts.title'))
    .setDescription(lines.join('\n'))
    .setFooter({ text: tRpg(locale, 'rpg.contracts.footer', { emoji: '' }).trim() });

  const components: ActionRowBuilder<ButtonBuilder>[] = [];

  if (state.eliteUnlocked) {
    // Pending first-clear reward choice row (takes priority so player never misses it!)
    const pendingReward = state.tierRewards.find((r) => r.pendingChoice);
    if (pendingReward) {
      const cfg = CONTRACT_TIER_REWARDS[pendingReward.tier];
      components.push(
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(`rpg_contracts:reward:${pendingReward.tier}:shards`)
            .setLabel(tRpg(locale, 'rpg.contracts.claimShards', { tier: pendingReward.tier, amount: cfg.shards }))
            .setEmoji('💎')
            .setStyle(ButtonStyle.Success),
          new ButtonBuilder()
            .setCustomId(`rpg_contracts:reward:${pendingReward.tier}:tokens`)
            .setLabel(tRpg(locale, 'rpg.contracts.claimTokens', { tier: pendingReward.tier, amount: cfg.tokens }))
            .setEmoji('🎖️')
            .setStyle(ButtonStyle.Primary)
        )
      );
    }

    // Tier target selector row(s) — unlocked targets only, max 5 buttons per row
    const openTargets = state.targets.filter((t) => t.unlocked);
    const row1 = new ActionRowBuilder<ButtonBuilder>();
    for (const t of openTargets.slice(0, 5)) {
      row1.addComponents(
        new ButtonBuilder()
          .setCustomId(`rpg_contracts:target:${t.id}`)
          .setLabel(`${t.cleared ? '✓ ' : ''}${getTargetName(locale, t.id)}`.slice(0, 80))
          .setEmoji(t.emoji)
          .setStyle(t.isChallenge ? ButtonStyle.Danger : t.cleared ? ButtonStyle.Secondary : ButtonStyle.Primary)
      );
    }
    if (row1.components.length > 0) components.push(row1);

    if (openTargets.length > 5) {
      const row2 = new ActionRowBuilder<ButtonBuilder>();
      for (const t of openTargets.slice(5, 10)) {
        row2.addComponents(
          new ButtonBuilder()
            .setCustomId(`rpg_contracts:target:${t.id}`)
            .setLabel(`${t.cleared ? '✓ ' : ''}${getTargetName(locale, t.id)}`.slice(0, 80))
            .setEmoji(t.emoji)
            .setStyle(t.isChallenge ? ButtonStyle.Danger : t.cleared ? ButtonStyle.Secondary : ButtonStyle.Primary)
        );
      }
      components.push(row2);
    }

    // Token exchange row
    const exRow = new ActionRowBuilder<ButtonBuilder>();
    for (const offer of CONTRACT_EXCHANGE_OFFERS) {
      exRow.addComponents(
        new ButtonBuilder()
          .setCustomId(`rpg_contracts:exchange:${offer.id}`)
          .setLabel(`${offer.tokenCost} 🎖️ → ${offer.shardsReward} 💎`)
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(state.tokens < offer.tokenCost)
      );
    }
    components.push(exRow);
  }

  // Silence unused variable lint for emoji if footer uses none
  void emoji;
  return { embeds: [embed], components };
}

export function buildContractTargetView(
  guild: Guild,
  userId: string,
  targetId: string,
  settings: GuildSettings,
  banner?: string
) {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const state = getContractsState(guild.id, userId, settings);
  const target = state.targets.find((t) => t.id === targetId);
  if (!state.enabled || !target || !target.unlocked) {
    return buildContractsOverviewView(guild, userId, settings);
  }

  const modLine = target.modifierKey
    ? `\n⚠️ **${tRpg(locale, `rpg.contracts.modifier.${target.modifierKey}`)}**`
    : '';
  const modeTag = target.isChallenge && target.cleared
    ? ` • ${tRpg(locale, 'rpg.contracts.challengePracticeLine')}`
    : target.isRepeat
      ? ` • ${tRpg(locale, 'rpg.contracts.repeatBadge')}`
      : '';
  const onCooldown = Boolean(state.nextAttemptAtMs && state.nextAttemptAtMs > Date.now());
  const atDailyLimit = state.dailyWinsUsed >= state.dailyWinLimit;
  const cdBanner = onCooldown
    ? tRpg(locale, 'rpg.contracts.cooldown', { mins: Math.max(1, Math.ceil(((state.nextAttemptAtMs ?? 0) - Date.now()) / 60000)) })
    : atDailyLimit
      ? tRpg(locale, 'rpg.contracts.dailyLimit', { used: state.dailyWinsUsed, limit: state.dailyWinLimit })
      : '';
  const approachLines = target.approaches.map((a) => {
    const scoutLine = a.scoutTreasureChancePct > 0
      ? ` • 🪙 ${a.scoutTreasureChancePct}% (${a.scoutTreasureCoins} ${emoji}, ${tRpg(locale, 'rpg.contracts.noUnlockNote')})`
      : '';
    return `• **${getApproachLabel(locale, a.approach)}**: **${a.winChancePct}%** (${getRiskLabel(locale, a.risk)}) • ~${a.expectedCoins} ${emoji} / ~${a.expectedTokens} 🎖️${scoutLine}`;
  });

  const desc = [
    banner ? `${banner}\n` : '',
    cdBanner ? `${cdBanner}\n` : '',
    `${getPowerEmojiString()} **${tRpg(locale, 'rpg.contracts.enemyPowerLabel')}**: ${target.enemyPower} • ⚡ **${tRpg(locale, 'rpg.contracts.costLabel')}**: ${target.energyCost} (${state.energy} ${tRpg(locale, 'rpg.contracts.available')})`,
    `📌 **${tRpg(locale, 'rpg.contracts.traitLabel')}**: ${getTraitDesc(locale, target.traitKey)}${modLine}`,
    `🎁 **${tRpg(locale, 'rpg.contracts.rewardLabel')}**: ${target.rewardCoins} ${emoji} • ${target.xpReward} XP • ${target.repeatTokens} 🎖️${modeTag}`,
    '',
    ...approachLines,
  ]
    .filter((l) => l !== '')
    .join('\n');

  const embed = new EmbedBuilder()
    .setColor(target.isChallenge ? 0xEF4444 : 0xD9A441)
    .setTitle(`${target.emoji} ${getTargetName(locale, target.id)}`)
    .setDescription(desc);

  // Fresh unique attempt nonce embedded in each button so double-clicks are idempotent!
  const nonce = crypto.randomBytes(4).toString('hex');
  const actionRow = new ActionRowBuilder<ButtonBuilder>();
  for (const ap of target.approaches) {
    actionRow.addComponents(
      new ButtonBuilder()
        .setCustomId(`rpg_contracts:go:${target.id}:${ap.approach}:${target.energyCost}:${target.enemyPower}:${nonce}`)
        .setLabel(`${getApproachLabel(locale, ap.approach)} (${ap.winChancePct}%)`.slice(0, 80))
        .setStyle(ap.approach === target.recommendedApproach ? ButtonStyle.Success : ButtonStyle.Secondary)
        .setDisabled(state.energy < target.energyCost || onCooldown || atDailyLimit)
    );
  }
  actionRow.addComponents(
    new ButtonBuilder()
      .setCustomId('rpg_contracts:open')
      .setLabel(tRpg(locale, 'rpg.contracts.backBtn'))
      .setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [actionRow] };
}

export async function handleContractsButton(interaction: ButtonInteraction): Promise<boolean> {
  if (!interaction.guild) return false;
  const id = interaction.customId;
  if (!id.startsWith('rpg_contracts:')) return false;

  const guild = interaction.guild;
  const settings = getGuildSettings(guild.id);
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const parts = id.split(':');
  const action = parts[1];

  if (action === 'open') {
    const view = buildContractsOverviewView(guild, interaction.user.id, settings);
    let payload: Record<string, unknown> = { embeds: view.embeds, files: [], attachments: [], components: view.components };
    if (isCardUiEnabledForUser(guild.id, interaction.user.id, settings)) {
      try {
        const file = await buildContractsOverviewCard(guild, interaction.user.id, settings);
        payload = { content: '', embeds: [], files: [file], attachments: [], components: view.components };
      } catch (err) {
        console.error('[card-ui] Contracts overview render failed:', err);
      }
    }
    if (interaction.message?.flags?.has?.(MessageFlags.Ephemeral)) {
      await interaction.update(payload).catch(async () => {
        await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral }).catch(() => {});
      });
    } else {
      await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
    }
    return true;
  }

  if (action === 'target') {
    const targetId = parts[2] ?? '';
    const view = buildContractTargetView(guild, interaction.user.id, targetId, settings);
    let payload: Record<string, unknown> = { embeds: view.embeds, files: [], attachments: [], components: view.components };
    if (isCardUiEnabledForUser(guild.id, interaction.user.id, settings)) {
      try {
        const file = await buildContractTargetCard(guild, interaction.user.id, targetId, settings);
        payload = { content: '', embeds: [], files: [file], attachments: [], components: view.components };
      } catch (err) {
        console.error('[card-ui] Contracts target render failed:', err);
      }
    }
    await interaction.update(payload).catch(() => {});
    return true;
  }

  if (action === 'reward') {
    const tier = Number.parseInt(parts[2] ?? '', 10) as ContractTier;
    const choice = (parts[3] ?? '') as ContractRewardChoice;
    const res = claimContractTierReward({
      guildId: guild.id,
      userId: interaction.user.id,
      tier,
      choice,
      settings,
    });
    const text = res.ok
      ? res.choice === 'shards'
        ? tRpg(locale, 'rpg.contracts.rewardClaimedShards', { tier, amount: res.shardsGranted ?? 0 })
        : tRpg(locale, 'rpg.contracts.rewardClaimedTokens', { tier, amount: res.tokensGranted ?? 0 })
      : `❌ ${res.error}`;
    const view = buildContractsOverviewView(guild, interaction.user.id, settings);
    if (isCardUiEnabledForUser(guild.id, interaction.user.id, settings)) {
      try {
        const file = await buildContractsOverviewCard(guild, interaction.user.id, settings, { tone: res.ok ? 'success' : 'error', text });
        await interaction.update({ content: '', embeds: [], files: [file], attachments: [], components: view.components }).catch(() => {});
        return true;
      } catch (err) {
        console.error('[card-ui] Contracts reward render failed:', err);
      }
    }
    await interaction.update(view).catch(() => {});
    await interaction.followUp({ content: text, flags: MessageFlags.Ephemeral }).catch(() => {});
    return true;
  }

  if (action === 'exchange') {
    const offerId = parts[2] ?? '';
    const res = exchangeContractTokens({
      guildId: guild.id,
      userId: interaction.user.id,
      offerId,
      settings,
    });
    const text = res.ok
      ? tRpg(locale, 'rpg.contracts.exchanged', { tokens: res.tokensSpent ?? 0, shards: res.shardsGranted ?? 0 })
      : `❌ ${res.error}`;
    const view = buildContractsOverviewView(guild, interaction.user.id, settings);
    if (isCardUiEnabledForUser(guild.id, interaction.user.id, settings)) {
      try {
        const file = await buildContractsOverviewCard(guild, interaction.user.id, settings, { tone: res.ok ? 'success' : 'error', text });
        await interaction.update({ content: '', embeds: [], files: [file], attachments: [], components: view.components }).catch(() => {});
        return true;
      } catch (err) {
        console.error('[card-ui] Contracts exchange render failed:', err);
      }
    }
    await interaction.update(view).catch(() => {});
    await interaction.followUp({ content: text, flags: MessageFlags.Ephemeral }).catch(() => {});
    return true;
  }

  if (action === 'go') {
    const targetId = parts[2] ?? '';
    const approach = (parts[3] ?? '') as ContractApproach;
    const expectedEnergyCost = Number.parseInt(parts[4] ?? '', 10);
    const expectedEnemyPower = Number.parseInt(parts[5] ?? '', 10);
    const nonce = parts[6] ?? crypto.randomBytes(4).toString('hex');
    const idempotencyKey = `discord:${interaction.user.id}:${targetId}:${nonce}`;

    const res = executeContractAttempt({
      guildId: guild.id,
      userId: interaction.user.id,
      targetId,
      approach,
      expectedEnergyCost,
      expectedEnemyPower,
      idempotencyKey,
      settings,
    });

    if (!res.ok || !res.attempt) {
      const msg = res.code === 'STALE_OFFER'
        ? tRpg(locale, 'rpg.contracts.staleOffer')
        : res.code === 'NO_ENERGY'
          ? tRpg(locale, 'rpg.contracts.noEnergy', { required: res.requiredEnergy ?? 0 })
          : res.code === 'COOLDOWN'
            ? tRpg(locale, 'rpg.contracts.cooldown', { mins: Math.max(1, Math.ceil(((res.nextAttemptAtMs ?? 0) - Date.now()) / 60000)) })
            : res.code === 'DAILY_LIMIT'
              ? tRpg(locale, 'rpg.contracts.dailyLimit', { used: res.dailyWinsUsed ?? 0, limit: res.dailyWinLimit ?? 0 })
              : `❌ ${res.error}`;
      const view = buildContractTargetView(guild, interaction.user.id, targetId, settings, msg);
      if (isCardUiEnabledForUser(guild.id, interaction.user.id, settings)) {
        try {
          const file = await buildContractTargetCard(guild, interaction.user.id, targetId, settings, msg);
          await interaction.update({ content: '', embeds: [], files: [file], attachments: [], components: view.components }).catch(() => {});
          return true;
        } catch (err) {
          console.error('[card-ui] Contracts target error render failed:', err);
        }
      }
      await interaction.update(view).catch(() => {});
      return true;
    }

    const a = res.attempt;
    const targetCfg = getContractTarget(a.targetId);
    const lines = [
      a.won
        ? tRpg(locale, 'rpg.contracts.victory', { target: getTargetName(locale, a.targetId) })
        : tRpg(locale, 'rpg.contracts.defeat', { target: getTargetName(locale, a.targetId) }),
      `${getPowerEmojiString()} **${a.playerPower}** vs **${a.enemyPower}** (${a.winChancePct}%) • -${a.energySpent} ⚡`,
    ];
    if (a.won) {
      lines.push(`+${a.coinsEarned} ${emoji} • +${a.xpEarned} XP • +${a.tokensEarned} 🎖️`);
      if (a.unlockedNextTier) {
        lines.push(`🔓 ${tRpg(locale, 'rpg.contracts.unlockedTier', { tier: a.unlockedNextTier })}`);
      }
      if (a.unlockedChallenge) {
        lines.push(`🔥 ${tRpg(locale, 'rpg.contracts.unlockedChallenge')}`);
      }
      if (a.tierRewardNowPending) {
        lines.push(`🎁 ${tRpg(locale, 'rpg.contracts.rewardNowPending', { tier: a.tierRewardNowPending })}`);
      }
      if (a.challengeAchievementUnlocked) {
        lines.push(`🏆 ${tRpg(locale, 'rpg.contracts.challengeAchUnlocked')}`);
      }
    } else {
      if (a.scoutTreasureFound) {
        lines.push(`🪙 ${tRpg(locale, 'rpg.contracts.scoutTreasure', { coins: a.scoutTreasureCoins, emoji })}`);
      }
      if (a.adviceKey) {
        lines.push(`💡 ${tRpg(locale, `rpg.contracts.advice.${a.adviceKey}`)}`);
      }
    }

    const embed = new EmbedBuilder()
      .setColor(a.won ? 0x10B981 : 0xEF4444)
      .setTitle(`${targetCfg?.emoji ?? '📜'} ${getTargetName(locale, a.targetId)}`)
      .setDescription(lines.join('\n'));

    const row = new ActionRowBuilder<ButtonBuilder>();
    if (a.won && a.nextTargetId) {
      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`rpg_contracts:target:${a.nextTargetId}`)
          .setLabel(tRpg(locale, 'rpg.contracts.nextTargetBtn'))
          .setEmoji('➡️')
          .setStyle(ButtonStyle.Success)
      );
    }
    row.addComponents(
      new ButtonBuilder()
        .setCustomId(`rpg_contracts:target:${a.targetId}`)
        .setLabel(tRpg(locale, 'rpg.contracts.retryTargetBtn'))
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId('rpg_contracts:open')
        .setLabel(tRpg(locale, 'rpg.contracts.backBtn'))
        .setStyle(ButtonStyle.Secondary)
    );

    if (isCardUiEnabledForUser(guild.id, interaction.user.id, settings)) {
      try {
        const file = await buildContractResultCard(guild, settings, a);
        await interaction.update({ content: '', embeds: [], files: [file], attachments: [], components: [row] }).catch(() => {});
        return true;
      } catch (err) {
        console.error('[card-ui] Contracts result render failed:', err);
      }
    }
    await interaction.update({ embeds: [embed], components: [row] }).catch(() => {});
    return true;
  }

  return false;
}
