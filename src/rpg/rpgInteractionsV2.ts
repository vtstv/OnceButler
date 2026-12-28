// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Interactive RPG v2 Event Handler
// Licensed under MIT License

import {
  ActionRowBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from 'discord.js';
import { getInventoryItemById, getItemDefinition } from '../database/repositories/inventoryRepo.js';
import { getGuildSettings } from '../database/repositories/settingsRepo.js';
import { getAchievementDef, selectActiveTitle, type TitleBonus } from './rpgAchievements.js';
import { handleBossInteraction } from './rpgBossService.js';
import { handleContractsButton } from './rpgContractsDiscord.js';
import { createClan, donateToClan, joinClan, leaveClan, upgradeClan } from './rpgClansRepo.js';
import { performPetAction, selectRpgClass, type RpgClassKey, type RpgPetKey } from './rpgClassesPets.js';
import { salvageItem, upgradeItem } from './rpgCraftService.js';
import { getCurrencyEmoji, localizeRpgItemName, resolveEconomyLocale, tRpg } from './rpgFormat.js';
import { buyMarketListing, cancelMarketListing, createMarketListing } from './rpgMarketRepo.js';
import { buildMarketSellView } from './rpgMarketSellView.js';
import { isValidMountKey, performMountAction } from './rpgMounts.js';
import { buildClansView, buildCraftView, buildHeroView, buildMarketView, buildQuestsView } from './rpgPanelsV2.js';
import { claimDailyQuest, type QuestKey } from './rpgQuestsService.js';
import { isCardUiEnabledForUser, setUserDiscordUiMode } from './cards/cardConfig.js';
import { buildCraftCardView, type CardNotice } from './cards/forgeCardView.js';
import { buildHeroCardView } from './cards/heroCardView.js';

async function buildCraftPayload(
  guild: NonNullable<ButtonInteraction['guild']>,
  userId: string,
  settings: ReturnType<typeof getGuildSettings>,
  notice?: CardNotice,
  page = 0
) {
  if (!isCardUiEnabledForUser(guild.id, userId, settings)) {
    return { isCard: false as const, payload: buildCraftView(guild, userId, settings) };
  }
  try {
    return { isCard: true as const, payload: await buildCraftCardView(guild, userId, settings, notice, page) };
  } catch (err) {
    console.error('[card-ui] Forge render failed, falling back to embed:', err);
    return { isCard: false as const, payload: buildCraftView(guild, userId, settings) };
  }
}

async function buildHeroPayload(
  guild: NonNullable<ButtonInteraction['guild']>,
  userId: string,
  settings: ReturnType<typeof getGuildSettings>,
  displayName?: string,
  notice?: CardNotice
) {
  if (!isCardUiEnabledForUser(guild.id, userId, settings)) {
    return { isCard: false as const, payload: buildHeroView(guild, userId, settings) };
  }
  try {
    return { isCard: true as const, payload: await buildHeroCardView(guild, userId, settings, displayName, notice) };
  } catch (err) {
    console.error('[card-ui] Hero render failed, falling back to embed:', err);
    return { isCard: false as const, payload: buildHeroView(guild, userId, settings) };
  }
}

function formatTitleBonusInline(b: TitleBonus): string {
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

export async function handleRpgV2Interaction(
  interaction: ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction
): Promise<boolean> {
  if (!interaction.guild) return false;
  const guild = interaction.guild;
  const settings = getGuildSettings(guild.id);
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const id = interaction.customId;

  if (interaction.isButton()) {
    if (id.startsWith('rpg_boss:')) {
      await handleBossInteraction(interaction);
      return true;
    }
    if (id.startsWith('rpg_contracts:')) {
      return handleContractsButton(interaction);
    }
    if (id === 'rpg_v2:quests') {
      await interaction.reply({ ...buildQuestsView(guild, interaction.user.id, settings), flags: MessageFlags.Ephemeral });
      return true;
    }
    if (id.startsWith('rpg_craft:page:')) {
      const t0 = performance.now();
      const page = Number.parseInt(id.split(':')[2] ?? '0', 10) || 0;
      const { isCard, payload } = await buildCraftPayload(guild, interaction.user.id, settings, undefined, page);
      await interaction.update(payload).catch(() => {});
      if (isCard) console.log(`[card-ui] ack forge page: ${Math.round(performance.now() - t0)}ms`);
      return true;
    }
    if (id === 'rpg_v2:craft') {
      const t0 = performance.now();
      const { isCard, payload } = await buildCraftPayload(guild, interaction.user.id, settings);
      await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
      if (isCard) console.log(`[card-ui] ack forge reply: ${Math.round(performance.now() - t0)}ms`);
      return true;
    }
    if (id === 'rpg_v2:market') {
      await interaction.reply({ ...buildMarketView(guild, interaction.user.id, settings), flags: MessageFlags.Ephemeral });
      return true;
    }
    if (id === 'rpg_v2:clans') {
      await interaction.reply({ ...buildClansView(guild, interaction.user.id, settings), flags: MessageFlags.Ephemeral });
      return true;
    }
    if (id === 'rpg_hero:ui_mode:text' || id === 'rpg_hero:ui_mode:cards') {
      const nextMode = id.endsWith(':text') ? 'text' : 'cards';
      setUserDiscordUiMode(guild.id, interaction.user.id, nextMode);
      const memberName = interaction.member && 'displayName' in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName;
      const msg = tRpg(locale, nextMode === 'text' ? 'rpg.v2.uiModeText' : 'rpg.v2.uiModeCards');
      const { isCard, payload } = await buildHeroPayload(guild, interaction.user.id, settings, memberName, {
        tone: 'success',
        text: msg,
      });
      await interaction.update({
        content: '',
        embeds: 'embeds' in payload ? payload.embeds : [],
        files: 'files' in payload ? payload.files : [],
        attachments: [],
        components: payload.components,
      }).catch(() => {});
      if (!isCard) {
        await interaction.followUp({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
      }
      return true;
    }
    if (id === 'rpg_v2:hero') {
      const t0 = performance.now();
      const memberName = interaction.member && 'displayName' in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName;
      const { isCard, payload } = await buildHeroPayload(guild, interaction.user.id, settings, memberName);
      await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
      if (isCard) console.log(`[card-ui] ack hero reply: ${Math.round(performance.now() - t0)}ms`);
      return true;
    }
    if (id.startsWith('rpg_quest:claim:')) {
      const questKey = id.split(':')[2] as QuestKey;
      const res = claimDailyQuest(guild.id, interaction.user.id, questKey, settings);
      if (!res.ok) {
        await interaction.reply({ content: `❌ ${res.error}`, flags: MessageFlags.Ephemeral });
        return true;
      }
      await interaction.update(buildQuestsView(guild, interaction.user.id, settings)).catch(() => {});
      await interaction.followUp({ content: `🎁 +**${res.coins}** ${emoji} • +**${res.xp} XP** • +**${res.shards}** ✨`, flags: MessageFlags.Ephemeral }).catch(() => {});
      return true;
    }
    if (id === 'rpg_market:sell_modal') {
      await interaction.update(buildMarketSellView(guild, interaction.user.id, settings, 0)).catch(async () => {
        await interaction.reply({ ...buildMarketSellView(guild, interaction.user.id, settings, 0), flags: MessageFlags.Ephemeral });
      });
      return true;
    }
    if (id === 'rpg_market:back') {
      await interaction.update(buildMarketView(guild, interaction.user.id, settings)).catch(() => {});
      return true;
    }
    if (id.startsWith('rpg_market:sell_page:')) {
      const page = Number.parseInt(id.split(':')[2] ?? '0', 10) || 0;
      await interaction.update(buildMarketSellView(guild, interaction.user.id, settings, page)).catch(() => {});
      return true;
    }
    if (id === 'rpg_clan:create_modal') {
      const modal = new ModalBuilder()
        .setCustomId('rpg_clan_create_submit')
        .setTitle(tRpg(locale, 'rpg.v2.clanCreateTitle'))
        .addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('name').setLabel(tRpg(locale, 'rpg.v2.clanNameLabel')).setMaxLength(32).setStyle(TextInputStyle.Short).setRequired(true)
          )
        );
      await interaction.showModal(modal);
      return true;
    }
    if (id === 'rpg_clan:donate_modal') {
      const modal = new ModalBuilder()
        .setCustomId('rpg_clan_donate_submit')
        .setTitle(tRpg(locale, 'rpg.v2.clanDonateTitle'))
        .addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId('amount').setLabel(tRpg(locale, 'rpg.v2.amountLabel')).setPlaceholder('100').setStyle(TextInputStyle.Short).setRequired(true)
          )
        );
      await interaction.showModal(modal);
      return true;
    }
    if (id === 'rpg_clan:upgrade') {
      const res = upgradeClan(guild.id, interaction.user.id, settings);
      if (!res.ok) {
        await interaction.reply({ content: `❌ ${res.error}`, flags: MessageFlags.Ephemeral });
        return true;
      }
      await interaction.update(buildClansView(guild, interaction.user.id, settings)).catch(() => {});
      await interaction.followUp({ content: tRpg(locale, 'rpg.v2.clanUpgraded', { level: res.newLevel ?? 1, bonus: res.bonusPct ?? 0 }), flags: MessageFlags.Ephemeral }).catch(() => {});
      return true;
    }
    if (id === 'rpg_clan:leave') {
      leaveClan(guild.id, interaction.user.id);
      await interaction.update(buildClansView(guild, interaction.user.id, settings)).catch(() => {});
      return true;
    }
  }

  if (interaction.isStringSelectMenu()) {
    if (id === 'rpg_craft:action') {
      const t0 = performance.now();
      const [act, rawItem, rawPage, rawInvId] = (interaction.values[0] ?? '').split(':');
      const itemId = Number.parseInt(rawItem ?? '', 10);
      const page = Number.parseInt(rawPage ?? '0', 10) || 0;
      const parsedInvId = Number.parseInt(rawInvId ?? '', 10);
      const inventoryId = Number.isInteger(parsedInvId) && parsedInvId > 0 ? parsedInvId : undefined;
      if (act === 'salvage') {
        const res = salvageItem(guild.id, interaction.user.id, itemId, settings, inventoryId);
        const msg = res.ok
          ? tRpg(locale, 'rpg.v2.salvaged', { item: localizeRpgItemName(res.itemName ?? '', locale), coins: res.coins ?? 0, emoji, shards: res.shards ?? 0 })
          : `❌ ${res.error}`;
        const notice: CardNotice = { tone: res.ok ? 'success' : 'error', text: msg };
        const { isCard, payload } = await buildCraftPayload(guild, interaction.user.id, settings, notice, page);
        await interaction.update(payload).catch(() => {});
        if (isCard) {
          console.log(`[card-ui] ack forge salvage: ${Math.round(performance.now() - t0)}ms`);
        } else {
          await interaction.followUp({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
        }
      } else {
        const res = upgradeItem(guild.id, interaction.user.id, itemId, act === 'safe', settings, inventoryId);
        const msg = res.ok
          ? res.succeeded
            ? tRpg(locale, 'rpg.v2.upgraded', { item: localizeRpgItemName(res.itemName ?? '', locale), level: res.newLevel ?? 0 })
            : tRpg(locale, 'rpg.v2.upgradeFailed', { item: localizeRpgItemName(res.itemName ?? '', locale), level: res.newLevel ?? 0 })
          : `❌ ${res.error}`;
        const notice: CardNotice = { tone: res.ok ? (res.succeeded ? 'success' : 'warn') : 'error', text: msg };
        const { isCard, payload } = await buildCraftPayload(guild, interaction.user.id, settings, notice, page);
        await interaction.update(payload).catch(() => {});
        if (isCard) {
          console.log(`[card-ui] ack forge upgrade: ${Math.round(performance.now() - t0)}ms`);
        } else {
          await interaction.followUp({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
        }
      }
      return true;
    }
    if (id === 'rpg_market:sell_pick') {
      const raw = interaction.values[0] ?? '';
      const [, rawInvId, rawItemId] = raw.split(':');
      const invId = Number.parseInt(rawInvId ?? '', 10);
      const itemId = Number.parseInt(rawItemId ?? '', 10);
      const inv = Number.isInteger(invId) ? getInventoryItemById(guild.id, interaction.user.id, invId) : null;
      const def = Number.isInteger(itemId) ? getItemDefinition(itemId) : null;
      if (!inv || !def || inv.itemId !== itemId || inv.quantity <= 0 || (inv.equipped && inv.quantity <= 1)) {
        await interaction.update(buildMarketSellView(guild, interaction.user.id, settings, 0)).catch(() => {});
        await interaction.followUp({ content: tRpg(locale, 'rpg.v2.marketItemMissing'), flags: MessageFlags.Ephemeral }).catch(() => {});
        return true;
      }
      const up = inv.upgradeLevel > 0 && def.type !== 'potion' ? ` +${inv.upgradeLevel}` : '';
      const localName = `${localizeRpgItemName(def.name, locale)}${up}`;
      const modalTitle = `${tRpg(locale, 'rpg.v2.marketSellTitle')}: ${localName}`.slice(0, 45);
      const modal = new ModalBuilder()
        .setCustomId(`rpg_market_sell_price:${inv.id}:${def.id}`)
        .setTitle(modalTitle)
        .addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder()
              .setCustomId('price')
              .setLabel(tRpg(locale, 'rpg.v2.marketPriceLabel').slice(0, 45))
              .setPlaceholder(tRpg(locale, 'rpg.v2.marketPricePlaceholder', { price: Math.max(1, def.price) }).slice(0, 100))
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
          )
        );
      await interaction.showModal(modal);
      return true;
    }
    if (id === 'rpg_title:select') {
      const t0 = performance.now();
      const selected = interaction.values[0] ?? 'none';
      const nextTitle = selected === 'none' ? null : selected;
      const res = selectActiveTitle(guild.id, interaction.user.id, nextTitle);
      const memberName = interaction.member && 'displayName' in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName;
      let msg: string;
      let tone: CardNotice['tone'] = 'success';
      if (!res.ok) {
        msg = `❌ ${res.error}`;
        tone = 'error';
      } else if (!res.activeTitle) {
        msg = tRpg(locale, 'rpg.v2.titleUnequipped');
      } else {
        const ach = getAchievementDef(res.activeTitle);
        const bonus = ach ? formatTitleBonusInline(ach.titleBonus) : '';
        msg = tRpg(locale, 'rpg.v2.titleEquipped', {
          emoji: ach?.emoji ?? '🏷️',
          title: ach?.title[locale] ?? res.activeTitle,
          bonusPart: bonus ? ` (\`${bonus}\`)` : '',
        });
      }
      const { isCard, payload } = await buildHeroPayload(guild, interaction.user.id, settings, memberName, { tone, text: msg });
      await interaction.update(payload).catch(() => {});
      if (isCard) {
        console.log(`[card-ui] ack hero title: ${Math.round(performance.now() - t0)}ms`);
      } else {
        await interaction.followUp({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
      }
      return true;
    }
    if (id === 'rpg_market:buy') {
      const [act, rawId] = (interaction.values[0] ?? '').split(':');
      const listingId = Number.parseInt(rawId ?? '', 10);
      const res = act === 'cancel'
        ? cancelMarketListing(guild.id, listingId, interaction.user.id, false)
        : buyMarketListing(guild.id, interaction.user.id, listingId, settings);
      await interaction.update(buildMarketView(guild, interaction.user.id, settings)).catch(() => {});
      await interaction.followUp({
        content: res.ok
          ? act === 'cancel'
            ? tRpg(locale, 'rpg.v2.listingCancelled')
            : tRpg(locale, 'rpg.v2.listingBought', { price: String('price' in res ? res.price ?? '' : ''), emoji })
          : `❌ ${res.error}`,
        flags: MessageFlags.Ephemeral,
      }).catch(() => {});
      return true;
    }
    if (id === 'rpg_clan:join') {
      const clanId = Number.parseInt(interaction.values[0] ?? '', 10);
      const res = joinClan(guild.id, interaction.user.id, clanId, settings);
      await interaction.update(buildClansView(guild, interaction.user.id, settings)).catch(() => {});
      if (!res.ok) await interaction.followUp({ content: `❌ ${res.error}`, flags: MessageFlags.Ephemeral }).catch(() => {});
      return true;
    }
    if (id === 'rpg_class:select') {
      const t0 = performance.now();
      const res = selectRpgClass(guild.id, interaction.user.id, interaction.values[0] as RpgClassKey, settings);
      let msg = res.ok ? tRpg(locale, 'rpg.v2.classUpdated', { costPart: res.cost ? ` (-${res.cost} ${emoji})` : '' }) : `❌ ${res.error}`;
      if (res.ok && res.unequippedItems && res.unequippedItems.length > 0) {
        const names = res.unequippedItems.map((n) => localizeRpgItemName(n, locale)).join(', ');
        msg += ` ${tRpg(locale, 'rpg.weapon.autoUnequipped', { items: names })}`;
      }
      const memberName = interaction.member && 'displayName' in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName;
      const { isCard, payload } = await buildHeroPayload(guild, interaction.user.id, settings, memberName, { tone: res.ok ? 'success' : 'error', text: msg });
      await interaction.update(payload).catch(() => {});
      if (isCard) {
        console.log(`[card-ui] ack hero class: ${Math.round(performance.now() - t0)}ms`);
      } else {
        await interaction.followUp({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
      }
      return true;
    }
    if (id === 'rpg_pet:select') {
      const t0 = performance.now();
      const memberName = interaction.member && 'displayName' in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName;
      const raw = interaction.values[0] ?? '';
      const parts = raw.split(':');
      const act = parts[0];
      const petKey = parts[1] as RpgPetKey | undefined;
      const validPets = new Set(['fox', 'wolf', 'owl', 'cat']);

      if (!petKey || !validPets.has(petKey) || (act !== 'buy' && act !== 'select' && act !== 'upgrade')) {
        // Reject legacy menu values that lack an explicit action — never silently upgrade!
        const msg = tRpg(locale, 'rpg.v2.petActionRequired');
        const { isCard, payload } = await buildHeroPayload(guild, interaction.user.id, settings, memberName, { tone: 'warn', text: msg });
        await interaction.update(payload).catch(() => {});
        if (!isCard) await interaction.followUp({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
        return true;
      }

      let res;
      if (act === 'upgrade') {
        const expectedLevel = Number.parseInt(parts[2] ?? '', 10);
        const expectedCostCoins = Number.parseInt(parts[3] ?? '', 10);
        const expectedCostShards = Number.parseInt(parts[4] ?? '', 10);
        if (!Number.isInteger(expectedLevel) || !Number.isInteger(expectedCostCoins) || !Number.isInteger(expectedCostShards)) {
          const msg = tRpg(locale, 'rpg.v2.petActionRequired');
          const { isCard, payload } = await buildHeroPayload(guild, interaction.user.id, settings, memberName, { tone: 'warn', text: msg });
          await interaction.update(payload).catch(() => {});
          if (!isCard) await interaction.followUp({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
          return true;
        }
        res = performPetAction(
          guild.id,
          interaction.user.id,
          petKey,
          { action: 'upgrade', expectedLevel, expectedCostCoins, expectedCostShards },
          settings
        );
      } else {
        res = performPetAction(guild.id, interaction.user.id, petKey, { action: act }, settings);
      }

      const message = res.ok
        ? res.action === 'equipped'
          ? tRpg(locale, 'rpg.v2.petSwitched', { level: res.level ?? 1 })
          : res.action === 'noop'
            ? tRpg(locale, 'rpg.v2.petAlreadyActive', { level: res.level ?? 1 })
            : tRpg(locale, 'rpg.v2.petReady', { level: res.level ?? 1 })
        : res.code === 'STALE_STATE' || res.code === 'COST_CHANGED'
          ? tRpg(locale, 'rpg.v2.petStaleConfirm')
          : res.code === 'ACTION_REQUIRED'
            ? tRpg(locale, 'rpg.v2.petActionRequired')
            : `❌ ${res.error}`;
      const tone: CardNotice['tone'] = res.ok ? 'success' : (res.code === 'STALE_STATE' || res.code === 'COST_CHANGED' || res.code === 'ACTION_REQUIRED') ? 'warn' : 'error';
      const { isCard, payload } = await buildHeroPayload(guild, interaction.user.id, settings, memberName, { tone, text: message });
      await interaction.update(payload).catch(() => {});
      if (isCard) {
        console.log(`[card-ui] ack hero pet: ${Math.round(performance.now() - t0)}ms`);
      } else {
        await interaction.followUp({ content: message, flags: MessageFlags.Ephemeral }).catch(() => {});
      }
      return true;
    }
    if (id === 'rpg_mount:select') {
      const t0 = performance.now();
      const memberName = interaction.member && 'displayName' in interaction.member
        ? interaction.member.displayName
        : interaction.user.displayName;
      const raw = interaction.values[0] ?? '';
      const parts = raw.split(':');
      const act = parts[0];
      const mountKey = parts[1];

      if (!isValidMountKey(mountKey) || (act !== 'buy' && act !== 'select' && act !== 'upgrade')) {
        const msg = tRpg(locale, 'rpg.v2.mountActionRequired');
        const { isCard, payload } = await buildHeroPayload(guild, interaction.user.id, settings, memberName, { tone: 'warn', text: msg });
        await interaction.update(payload).catch(() => {});
        if (!isCard) await interaction.followUp({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
        return true;
      }

      let res;
      if (act === 'upgrade') {
        const expectedLevel = Number.parseInt(parts[2] ?? '', 10);
        const expectedCostCoins = Number.parseInt(parts[3] ?? '', 10);
        const expectedCostShards = Number.parseInt(parts[4] ?? '', 10);
        if (!Number.isInteger(expectedLevel) || !Number.isInteger(expectedCostCoins) || !Number.isInteger(expectedCostShards)) {
          const msg = tRpg(locale, 'rpg.v2.mountActionRequired');
          const { isCard, payload } = await buildHeroPayload(guild, interaction.user.id, settings, memberName, { tone: 'warn', text: msg });
          await interaction.update(payload).catch(() => {});
          if (!isCard) await interaction.followUp({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
          return true;
        }
        res = performMountAction(
          guild.id,
          interaction.user.id,
          mountKey,
          { action: 'upgrade', expectedLevel, expectedCostCoins, expectedCostShards },
          settings
        );
      } else {
        res = performMountAction(guild.id, interaction.user.id, mountKey, { action: act }, settings);
      }

      const message = res.ok
        ? res.action === 'equipped'
          ? tRpg(locale, 'rpg.v2.mountSwitched', { level: res.level ?? 1 })
          : res.action === 'noop'
            ? tRpg(locale, 'rpg.v2.mountAlreadyActive', { level: res.level ?? 1 })
            : tRpg(locale, 'rpg.v2.mountReady', { level: res.level ?? 1 })
        : res.code === 'STALE_STATE' || res.code === 'COST_CHANGED'
          ? tRpg(locale, 'rpg.v2.mountStaleConfirm')
          : res.code === 'ACTION_REQUIRED'
            ? tRpg(locale, 'rpg.v2.mountActionRequired')
            : `❌ ${res.error}`;
      const tone: CardNotice['tone'] = res.ok ? 'success' : (res.code === 'STALE_STATE' || res.code === 'COST_CHANGED' || res.code === 'ACTION_REQUIRED') ? 'warn' : 'error';
      const { isCard, payload } = await buildHeroPayload(guild, interaction.user.id, settings, memberName, { tone, text: message });
      await interaction.update(payload).catch(() => {});
      if (isCard) {
        console.log(`[card-ui] ack hero mount: ${Math.round(performance.now() - t0)}ms`);
      } else {
        await interaction.followUp({ content: message, flags: MessageFlags.Ephemeral }).catch(() => {});
      }
      return true;
    }
  }

  if (interaction.isModalSubmit()) {
    if (id.startsWith('rpg_market_sell_price:')) {
      const [, rawInvId, rawItemId] = id.split(':');
      const invId = Number.parseInt(rawInvId ?? '', 10);
      const itemId = Number.parseInt(rawItemId ?? '', 10);
      const price = Number.parseInt(interaction.fields.getTextInputValue('price').trim(), 10);
      const inv = Number.isInteger(invId) ? getInventoryItemById(guild.id, interaction.user.id, invId) : null;
      const def = Number.isInteger(itemId) ? getItemDefinition(itemId) : null;
      const up = inv && inv.upgradeLevel > 0 && def?.type !== 'potion' ? ` +${inv.upgradeLevel}` : '';
      const res = createMarketListing(guild.id, interaction.user.id, itemId, price, settings, invId);
      if (interaction.isFromMessage()) {
        await interaction.update(buildMarketView(guild, interaction.user.id, settings)).catch(() => {});
        await interaction.followUp({
          content: res.ok
            ? tRpg(locale, 'rpg.v2.listingCreatedDetail', {
                id: res.listingId ?? '',
                item: `${localizeRpgItemName(def?.name ?? `#${itemId}`, locale)}${up}`,
                price: price.toLocaleString(),
                emoji,
              })
            : `❌ ${res.error}`,
          flags: MessageFlags.Ephemeral,
        }).catch(() => {});
      } else {
        await interaction.reply({
          content: res.ok
            ? tRpg(locale, 'rpg.v2.listingCreatedDetail', {
                id: res.listingId ?? '',
                item: `${localizeRpgItemName(def?.name ?? `#${itemId}`, locale)}${up}`,
                price: price.toLocaleString(),
                emoji,
              })
            : `❌ ${res.error}`,
          flags: MessageFlags.Ephemeral,
        });
      }
      return true;
    }
    if (id === 'rpg_market_sell_submit') {
      const itemId = Number.parseInt(interaction.fields.getTextInputValue('item_id').trim(), 10);
      const price = Number.parseInt(interaction.fields.getTextInputValue('price').trim(), 10);
      const res = createMarketListing(guild.id, interaction.user.id, itemId, price, settings);
      await interaction.reply({
        content: res.ok ? tRpg(locale, 'rpg.v2.listingCreated', { id: res.listingId ?? '' }) : `❌ ${res.error}`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (id === 'rpg_clan_create_submit') {
      const name = interaction.fields.getTextInputValue('name');
      const res = createClan(guild.id, interaction.user.id, name, settings);
      await interaction.reply({
        content: res.ok ? tRpg(locale, 'rpg.v2.clanFounded', { name: name.trim() }) : `❌ ${res.error}`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
    if (id === 'rpg_clan_donate_submit') {
      const amount = Number.parseInt(interaction.fields.getTextInputValue('amount').trim(), 10);
      const res = donateToClan(guild.id, interaction.user.id, amount);
      await interaction.reply({
        content: res.ok ? tRpg(locale, 'rpg.v2.clanDonated', { treasury: res.treasury?.toLocaleString() ?? '0', emoji }) : `❌ ${res.error}`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }
  }
  return false;
}
