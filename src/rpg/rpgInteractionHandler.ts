// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Interactive RPG Button, Select Menu & Modal Handler
// Licensed under MIT License

import {
  ActionRowBuilder,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from 'discord.js';
import {
  depositToBank,
  getWallet,
  withdrawFromBank,
} from '../database/repositories/economyRepo.js';
import {
  equipItem,
  purchaseItemDefinition,
  unequipItem,
} from '../database/repositories/inventoryRepo.js';
import { doUse } from '../bot/commands/inventory/actions.js';
import { buildCasinoComponents, buildCasinoMenu } from '../bot/commands/casino/menuBuilder.js';
import { getGuildSettings } from '../database/repositories/settingsRepo.js';
import { executeDailyClaim, executeWorkClaim } from './rpgActions.js';
import { executeCampfireRest } from './rpgEnergyService.js';
import { buildHuntDescription, executeHunt, type HuntDifficulty, type HuntEncounterMode } from './rpgCombat.js';
import { handleDropClaimButton } from './rpgDropsService.js';
import { handleDuelChallengeButton } from './rpgDuelButtonHandler.js';
import { handleRpgV2Interaction } from './rpgInteractionsV2.js';
import { purchaseShopRoleSafe } from './rpgRolePurchaseService.js';
import { formatRelativeTimestamp, getCurrencyEmoji, localizeRpgItemName, resolveEconomyLocale, tRpg } from './rpgFormat.js';
import {
  buildHuntMenuView,
  buildInventoryMenuView,
  buildLeaderboardView,
  buildShopMenuView,
  buildWalletView,
  normalizeShopTab,
} from './rpgHubService.js';
import { isCardUiEnabledForUser, setUserDiscordUiMode } from './cards/cardConfig.js';
import type { CardNotice } from './cards/forgeCardView.js';
import { buildInventoryCardView } from './cards/inventoryCardView.js';
import { buildShopCardView, type ShopCardTab } from './cards/shopCardView.js';

async function buildShopPayload(
  guild: NonNullable<ButtonInteraction['guild']>,
  userId: string,
  settings: ReturnType<typeof getGuildSettings>,
  tab: ShopCardTab,
  page = 0,
  notice?: CardNotice
) {
  if (!isCardUiEnabledForUser(guild.id, userId, settings)) {
    return { isCard: false as const, payload: buildShopMenuView(guild, userId, settings, tab, page) };
  }
  try {
    return { isCard: true as const, payload: await buildShopCardView(guild, userId, settings, tab, page, notice) };
  } catch (err) {
    console.error('[card-ui] Shop render failed, falling back to embed:', err);
    return { isCard: false as const, payload: buildShopMenuView(guild, userId, settings, tab, page) };
  }
}

async function buildInventoryPayload(
  guild: NonNullable<ButtonInteraction['guild']>,
  userId: string,
  settings: ReturnType<typeof getGuildSettings>,
  page = 0,
  notice?: CardNotice
) {
  if (!isCardUiEnabledForUser(guild.id, userId, settings)) {
    return { isCard: false as const, payload: buildInventoryMenuView(guild, userId, settings) };
  }
  try {
    return { isCard: true as const, payload: await buildInventoryCardView(guild, userId, settings, page, notice) };
  } catch (err) {
    console.error('[card-ui] Inventory render failed, falling back to embed:', err);
    return { isCard: false as const, payload: buildInventoryMenuView(guild, userId, settings) };
  }
}

export async function handleRpgInteraction(
  interaction: ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction
): Promise<void> {
  // Handle cross-platform duel buttons first so they work from both guild channels AND DMs
  if (interaction.isButton() && (await handleDuelChallengeButton(interaction))) {
    return;
  }

  if (!interaction.guild) {
    if (interaction.isRepliable()) {
      await interaction.reply({ content: tRpg('en', 'rpg.int.serverOnly'), flags: MessageFlags.Ephemeral }).catch(() => {});
    }
    return;
  }

  const guild = interaction.guild;
  const settings = getGuildSettings(guild.id);
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);

  if (!settings.enableEconomy) {
    await interaction.reply({
      content: tRpg(locale, 'rpg.int.economyDisabled'),
      flags: MessageFlags.Ephemeral,
    }).catch(() => {});
    return;
  }

  if (await handleRpgV2Interaction(interaction)) {
    return;
  }

  if (interaction.isButton()) {
    if (interaction.customId.startsWith('rpg_drop_claim:')) {
      await handleDropClaimButton(interaction);
      return;
    }

    const id = interaction.customId;
    if (id === 'rpg_hub:ui_mode:toggle') {
      const currentlyCards = isCardUiEnabledForUser(guild.id, interaction.user.id, settings);
      const nextMode = currentlyCards ? 'text' : 'cards';
      setUserDiscordUiMode(guild.id, interaction.user.id, nextMode);
      await interaction.reply({
        content: tRpg(locale, nextMode === 'text' ? 'rpg.v2.uiModeText' : 'rpg.v2.uiModeCards'),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (id === 'rpg_hub:wallet') {
      const view = buildWalletView(guild, interaction.user.id, interaction.user.username, interaction.user.displayAvatarURL(), settings);
      await interaction.reply({ ...view, flags: MessageFlags.Ephemeral });
      return;
    }

    if (id === 'rpg_hub:daily') {
      const res = executeDailyClaim(guild.id, interaction.user.id, settings);
      if (!res.ok) {
        const when = res.nextDailyAtMs ? formatRelativeTimestamp(res.nextDailyAtMs) : '';
        await interaction.reply({
          content: tRpg(locale, 'rpg.int.dailyCooldown', { when }),
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const embed = new EmbedBuilder()
        .setColor(0x10B981)
        .setTitle(tRpg(locale, 'rpg.int.dailyTitle'))
        .setDescription(
          `+**${res.totalAmount?.toLocaleString()}** ${emoji}` +
          (res.bonusAmount && res.bonusAmount > 0 ? tRpg(locale, 'rpg.int.dailyBonus', { base: res.baseAmount ?? 0, bonus: res.bonusAmount }) : '') +
          `\n🔥 ${tRpg(locale, 'rpg.wallet.streak')}: **${res.streak}**` +
          (res.xpEarned ? ` • ⭐ +${res.xpEarned} XP` : '') +
          (res.energyRestored ? ` • ⚡ +${res.energyRestored}` : '') +
          (res.leveledUp ? `\n🎉 **Lv. ${res.newLevel}!**` : '')
        );
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (id === 'rpg_hub:rest') {
      const res = executeCampfireRest(guild.id, interaction.user.id, settings);
      if (!res.ok) {
        const msg =
          res.error === 'cooldown'
            ? tRpg(locale, 'rpg.int.restCooldown', { when: res.nextRestAtMs ? formatRelativeTimestamp(res.nextRestAtMs) : '' })
            : res.error === 'energy_full'
              ? tRpg(locale, 'rpg.int.restFull')
              : tRpg(locale, 'rpg.int.restDisabled');
        await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
        return;
      }
      const embed = new EmbedBuilder()
        .setColor(0xF59E0B)
        .setTitle(tRpg(locale, 'rpg.int.restTitle'))
        .setDescription(
          tRpg(locale, 'rpg.int.restDone', {
            amount: res.energyRestored ?? 0,
            energy: res.newEnergy ?? 0,
          })
        );
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (id === 'rpg_hub:work') {
      const res = executeWorkClaim(guild.id, interaction.user.id, settings);
      if (!res.ok) {
        const when = res.nextWorkAtMs ? formatRelativeTimestamp(res.nextWorkAtMs) : '';
        await interaction.reply({
          content: tRpg(locale, 'rpg.int.workCooldown', { when }),
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const embed = new EmbedBuilder()
        .setColor(0x3B82F6)
        .setTitle(tRpg(locale, 'rpg.int.workTitle'))
        .setDescription(
          `+**${res.amount?.toLocaleString()}** ${emoji}` +
          (res.xpEarned ? ` • ⭐ +${res.xpEarned} XP` : '') +
          (res.leveledUp ? `\n🎉 **Lv. ${res.newLevel}!**` : '')
        );
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (id === 'rpg_hub:hunt') {
      const view = buildHuntMenuView(guild, interaction.user.id, settings);
      await interaction.reply({ ...view, flags: MessageFlags.Ephemeral });
      return;
    }

    if (id.startsWith('rpg_hub:hunt_go:')) {
      const parts = id.split(':');
      const diff = parts[2] as HuntDifficulty;
      const enc = (parts[3] as HuntEncounterMode | undefined) ?? 'attack';
      const outcome = executeHunt(guild.id, interaction.user.id, diff, settings, locale, enc);
      if (!outcome.ok) {
        const msg =
          outcome.error === 'cooldown'
            ? tRpg(locale, 'rpg.int.huntCooldown', { when: formatRelativeTimestamp(outcome.nextHuntAtMs!) })
            : outcome.error === 'no_energy'
              ? tRpg(locale, 'rpg.int.huntNoEnergy', { energy: outcome.requiredEnergy ?? 0 })
              : tRpg(locale, 'rpg.int.huntDisabled');
        await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
        return;
      }
      const embed = new EmbedBuilder()
        .setColor(outcome.won ? 0x10B981 : 0xEF4444)
        .setTitle(`${outcome.tier?.emoji ?? '⚔️'} ${outcome.tier?.label[locale] ?? tRpg(locale, 'rpg.int.huntFallbackTitle')}`)
        .setDescription(buildHuntDescription(outcome, locale, emoji));
      const next = buildHuntMenuView(guild, interaction.user.id, settings);
      await interaction.update({ embeds: [embed], components: next.components }).catch(async () => {
        await interaction.reply({ embeds: [embed], components: next.components, flags: MessageFlags.Ephemeral });
      });
      return;
    }

    if (id === 'rpg_hub:shop') {
      const defaultTab = normalizeShopTab(undefined, settings.economyEnableRpg);
      const { payload } = await buildShopPayload(guild, interaction.user.id, settings, defaultTab, 0);
      await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
      return;
    }

    if (id.startsWith('rpg_hub:shop_tab:')) {
      const rawTab = id.slice('rpg_hub:shop_tab:'.length);
      const tab = normalizeShopTab(rawTab, settings.economyEnableRpg);
      const { payload } = await buildShopPayload(guild, interaction.user.id, settings, tab, 0);
      await interaction.update(payload).catch(() => {});
      return;
    }

    if (id.startsWith('rpg_hub:shop_page:')) {
      const parts = id.split(':');
      const tab = normalizeShopTab(parts[2], settings.economyEnableRpg);
      const page = Number.parseInt(parts[3] ?? '0', 10) || 0;
      const { payload } = await buildShopPayload(guild, interaction.user.id, settings, tab, page);
      await interaction.update(payload).catch(() => {});
      return;
    }

    if (id === 'rpg_hub:inventory') {
      const { payload } = await buildInventoryPayload(guild, interaction.user.id, settings, 0);
      await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
      return;
    }

    if (id.startsWith('rpg_hub:inv_page:')) {
      const page = Number.parseInt(id.split(':')[2] ?? '0', 10) || 0;
      const { payload } = await buildInventoryPayload(guild, interaction.user.id, settings, page);
      await interaction.update(payload).catch(() => {});
      return;
    }

    if (id === 'rpg_hub:casino') {
      if (!settings.economyEnableCasino) {
        await interaction.reply({
          content: tRpg(locale, 'rpg.int.casinoDisabled'),
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const wallet = getWallet(guild.id, interaction.user.id);
      const embed = buildCasinoMenu(wallet.balance, locale, emoji);
      const components = buildCasinoComponents(locale);
      await interaction.reply({ embeds: [embed], components, flags: MessageFlags.Ephemeral });
      return;
    }

    if (id === 'rpg_hub:leaderboard') {
      const view = await buildLeaderboardView(guild, settings, 'power');
      await interaction.reply({ ...view, flags: MessageFlags.Ephemeral });
      return;
    }

    if (id === 'rpg_hub:leaderboard:power' || id === 'rpg_hub:leaderboard:wealth') {
      const mode = id.endsWith(':wealth') ? 'wealth' : 'power';
      const view = await buildLeaderboardView(guild, settings, mode);
      await interaction.update(view).catch(async () => {
        await interaction.reply({ ...view, flags: MessageFlags.Ephemeral }).catch(() => {});
      });
      return;
    }

    if (id === 'rpg_hub:bank_dep_all') {
      const wallet = getWallet(guild.id, interaction.user.id);
      if (wallet.balance > 0) depositToBank(guild.id, interaction.user.id, wallet.balance);
      const view = buildWalletView(guild, interaction.user.id, interaction.user.username, interaction.user.displayAvatarURL(), settings);
      await interaction.update(view).catch(() => {});
      return;
    }

    if (id === 'rpg_hub:bank_wd_all') {
      const wallet = getWallet(guild.id, interaction.user.id);
      if (wallet.bank > 0) withdrawFromBank(guild.id, interaction.user.id, wallet.bank);
      const view = buildWalletView(guild, interaction.user.id, interaction.user.username, interaction.user.displayAvatarURL(), settings);
      await interaction.update(view).catch(() => {});
      return;
    }

    if (id === 'rpg_hub:bank_modal_open') {
      const modal = new ModalBuilder()
        .setCustomId('rpg_bank_modal')
        .setTitle(tRpg(locale, 'rpg.int.bankModalTitle'))
        .addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder()
              .setCustomId('mode')
              .setLabel(tRpg(locale, 'rpg.int.bankModeLabel'))
              .setValue('deposit')
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
          ),
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder()
              .setCustomId('amount')
              .setLabel(tRpg(locale, 'rpg.int.bankAmountLabel'))
              .setPlaceholder('100')
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
          )
        );
      await interaction.showModal(modal);
      return;
    }
  }

  if (interaction.isStringSelectMenu()) {
    if (interaction.customId.startsWith('rpg_shop_buy:roles')) {
      const parts = interaction.customId.split(':');
      const page = Number.parseInt(parts[2] ?? '0', 10) || 0;
      const itemId = Number.parseInt(interaction.values[0] ?? '', 10);
      const res = await purchaseShopRoleSafe(interaction.client, guild.id, interaction.user.id, itemId);
      if (!res.ok) {
        const errText =
          res.code === 'ALREADY_OWNED'
            ? tRpg(locale, 'rpg.int.roleAlreadyOwned')
            : res.code === 'DISCORD_UNAVAILABLE'
              ? tRpg(locale, 'rpg.int.roleDiscordUnavailable')
              : `❌ ${res.error}`;
        if (isCardUiEnabledForUser(guild.id, interaction.user.id, settings)) {
          const { payload } = await buildShopPayload(guild, interaction.user.id, settings, 'roles', page, { tone: 'error', text: errText });
          await interaction.update(payload).catch(() => {});
        } else {
          await interaction.reply({ content: errText, flags: MessageFlags.Ephemeral });
        }
        return;
      }
      const messageKey =
        res.status === 'granted'
          ? 'rpg.int.bought'
          : res.status === 'pending_role'
            ? 'rpg.int.rolePending'
            : 'rpg.int.roleRefunded';
      const msg = tRpg(locale, messageKey, {
        item: res.purchase.itemName,
        price: res.purchase.price.toLocaleString(),
        emoji,
      });
      const tone: CardNotice['tone'] = res.status === 'granted' ? 'success' : 'warn';
      const { isCard, payload } = await buildShopPayload(guild, interaction.user.id, settings, 'roles', page, { tone, text: msg });
      await interaction.update(payload).catch(() => {});
      if (!isCard) {
        await interaction.followUp({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
      }
      return;
    }

    if (interaction.customId.startsWith('rpg_shop_buy:')) {
      const parts = interaction.customId.split(':');
      const tab = normalizeShopTab(parts[1], settings.economyEnableRpg);
      const page = Number.parseInt(parts[2] ?? '0', 10) || 0;
      const itemId = Number.parseInt(interaction.values[0] ?? '', 10);
      const res = purchaseItemDefinition(guild.id, interaction.user.id, itemId);
      if (!res.success || !res.item) {
        const errText = `❌ ${res.error}`;
        if (isCardUiEnabledForUser(guild.id, interaction.user.id, settings)) {
          const { payload } = await buildShopPayload(guild, interaction.user.id, settings, tab, page, { tone: 'error', text: errText });
          await interaction.update(payload).catch(() => {});
        } else {
          await interaction.reply({ content: errText, flags: MessageFlags.Ephemeral });
        }
        return;
      }
      const msg = tRpg(locale, 'rpg.int.bought', {
        item: localizeRpgItemName(res.item.name, locale),
        price: res.item.price.toLocaleString(),
        emoji,
      });
      const { isCard, payload } = await buildShopPayload(guild, interaction.user.id, settings, tab, page, { tone: 'success', text: msg });
      await interaction.update(payload).catch(() => {});
      if (!isCard) {
        await interaction.followUp({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
      }
      return;
    }

    if (interaction.customId === 'rpg_inv_action') {
      const [action, rawId, rawPage, rawInvId] = (interaction.values[0] ?? '').split(':');
      const itemId = Number.parseInt(rawId ?? '', 10);
      const page = Number.parseInt(rawPage ?? '0', 10) || 0;
      const parsedInvId = Number.parseInt(rawInvId ?? '', 10);
      const inventoryId = Number.isInteger(parsedInvId) && parsedInvId > 0 ? parsedInvId : undefined;
      let ok = false;
      let errCode: string | undefined;
      if (action === 'equip') {
        const res = equipItem(guild.id, interaction.user.id, itemId, undefined, inventoryId);
        ok = res.success;
        errCode = res.error;
      } else if (action === 'unequip') ok = unequipItem(guild.id, interaction.user.id, itemId, inventoryId);
      else if (action === 'use') ok = await doUse(guild.id, interaction.user.id, itemId);

      const errText =
        errCode && errCode.startsWith('CLASS_RESTRICTED:')
          ? tRpg(locale, 'rpg.weapon.classRestricted', {
              cls: tRpg(locale, `rpg.class.${errCode.split(':')[1]}.label`),
            })
          : tRpg(locale, 'rpg.int.actionFailed');
      const notice: CardNotice | undefined = ok ? undefined : { tone: 'error', text: errText };
      const { isCard, payload } = await buildInventoryPayload(guild, interaction.user.id, settings, page, notice);
      await interaction.update(payload).catch(() => {});
      if (!ok && !isCard) {
        await interaction.followUp({
          content: errText,
          flags: MessageFlags.Ephemeral,
        }).catch(() => {});
      }
      return;
    }
  }

  if (interaction.isModalSubmit() && interaction.customId === 'rpg_bank_modal') {
    const mode = interaction.fields.getTextInputValue('mode').trim().toLowerCase();
    const amount = Number.parseInt(interaction.fields.getTextInputValue('amount').trim(), 10);
    if (!Number.isInteger(amount) || amount <= 0) {
      await interaction.reply({ content: tRpg(locale, 'rpg.int.invalidAmount'), flags: MessageFlags.Ephemeral });
      return;
    }
    const ok = mode.startsWith('w')
      ? withdrawFromBank(guild.id, interaction.user.id, amount)
      : depositToBank(guild.id, interaction.user.id, amount);
    if (!ok) {
      await interaction.reply({ content: tRpg(locale, 'rpg.int.insufficientFunds'), flags: MessageFlags.Ephemeral });
      return;
    }
    const view = buildWalletView(guild, interaction.user.id, interaction.user.username, interaction.user.displayAvatarURL(), settings);
    await interaction.reply({ ...view, flags: MessageFlags.Ephemeral });
  }
}
