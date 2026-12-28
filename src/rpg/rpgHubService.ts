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
  getInventory,
  getItemDefinition,
  getShopItemDefinitions,
} from '../database/repositories/inventoryRepo.js';
import { getMemberStats } from '../database/repositories/memberStatsRepo.js';
import { getGuildSettings, updateGuildSettings, type GuildSettings } from '../database/repositories/settingsRepo.js';
import { RARITY_EMOJI, TYPE_EMOJI, getStatPreview } from '../bot/commands/inventory/types.js';
import { getCurrencyEmoji, getCurrencyName, localizeRpgItemName, parseEmbedColor, resolveEconomyLocale, resolveRpgAvatarUrl, tRpg } from './rpgFormat.js';
import { getPowerEmojiString, getRpgItemEmojiString, getRpgItemSelectEmoji, RPG_POWER_EMOJI, stripLeadingEmoji } from './rpgItemEmojis.js';
import { HUNT_TIERS } from './rpgCombat.js';
import { getTopPower } from './rpgPowerService.js';
import { isCardUiEnabled } from './cards/cardConfig.js';
import { buildHubCardAttachment } from './cards/hubCardView.js';

export type LeaderboardMode = 'power' | 'wealth';

function buildHubButtonRows(guild: Guild, settings: GuildSettings): ActionRowBuilder<ButtonBuilder>[] {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const globalCfg = getGlobalEconomyRpgConfig();
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];

  // Row 1 — Play & Daily Actions
  const playRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('rpg_hub:daily').setLabel(tRpg(locale, 'rpg.hub.btnDaily')).setEmoji('🎁').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('rpg_hub:work').setLabel(tRpg(locale, 'rpg.hub.btnWork')).setEmoji('💼').setStyle(ButtonStyle.Secondary)
  );
  if (settings.economyEnableRpg && settings.economyEnablePve && globalCfg.allowPveGlobal) {
    playRow.addComponents(
      new ButtonBuilder().setCustomId('rpg_hub:hunt').setLabel(tRpg(locale, 'rpg.hub.btnHunt')).setEmoji('⚔️').setStyle(ButtonStyle.Danger)
    );
  }
  if (settings.economyEnableRpg && settings.economyEnableContracts) {
    playRow.addComponents(
      new ButtonBuilder().setCustomId('rpg_contracts:open').setLabel(tRpg(locale, 'rpg.hub.btnContracts')).setEmoji('📜').setStyle(ButtonStyle.Primary)
    );
  }
  if (settings.economyEnableRpg && settings.economyEnableQuests) {
    playRow.addComponents(
      new ButtonBuilder().setCustomId('rpg_v2:quests').setLabel(tRpg(locale, 'rpg.hub.btnQuests')).setEmoji('📋').setStyle(ButtonStyle.Success)
    );
  }
  rows.push(playRow);

  // Row 2 — Character & Gear
  const charRow = new ActionRowBuilder<ButtonBuilder>();
  if (settings.economyEnableRpg) {
    charRow.addComponents(
      new ButtonBuilder().setCustomId('rpg_v2:hero').setLabel(tRpg(locale, 'rpg.hub.btnHero')).setEmoji('🎭').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('rpg_hub:inventory').setLabel(tRpg(locale, 'rpg.hub.btnInventory')).setEmoji('🎒').setStyle(ButtonStyle.Secondary)
    );
    if (settings.economyEnableCrafting) {
      charRow.addComponents(
        new ButtonBuilder().setCustomId('rpg_v2:craft').setLabel(tRpg(locale, 'rpg.hub.btnForge')).setEmoji('⚒️').setStyle(ButtonStyle.Secondary)
      );
    }
  }
  charRow.addComponents(
    new ButtonBuilder().setCustomId('rpg_hub:wallet').setLabel(tRpg(locale, 'rpg.hub.btnWallet')).setEmoji('💰').setStyle(ButtonStyle.Secondary)
  );
  rows.push(charRow);

  // Row 3 — Town & Social
  const townRow = new ActionRowBuilder<ButtonBuilder>();
  if (settings.economyEnableShop) {
    townRow.addComponents(
      new ButtonBuilder().setCustomId('rpg_hub:shop').setLabel(tRpg(locale, 'rpg.hub.btnShop')).setEmoji('🏪').setStyle(ButtonStyle.Secondary)
    );
  }
  if (settings.economyEnableRpg && settings.economyEnableMarket) {
    townRow.addComponents(
      new ButtonBuilder().setCustomId('rpg_v2:market').setLabel(tRpg(locale, 'rpg.hub.btnMarket')).setEmoji('🛒').setStyle(ButtonStyle.Secondary)
    );
  }
  if (settings.economyEnableRpg && settings.economyEnableClans) {
    townRow.addComponents(
      new ButtonBuilder().setCustomId('rpg_v2:clans').setLabel(tRpg(locale, 'rpg.hub.btnClans')).setEmoji('🏰').setStyle(ButtonStyle.Secondary)
    );
  }
  if (settings.economyEnableCasino) {
    townRow.addComponents(
      new ButtonBuilder().setCustomId('rpg_hub:casino').setLabel(tRpg(locale, 'rpg.hub.btnCasino')).setEmoji('🎲').setStyle(ButtonStyle.Secondary)
    );
  }
  townRow.addComponents(
    new ButtonBuilder().setCustomId('rpg_hub:leaderboard').setLabel(tRpg(locale, 'rpg.hub.btnTop')).setEmoji('🏆').setStyle(ButtonStyle.Secondary)
  );
  rows.push(townRow);

  // Row 4 — Web Client & personal UI mode toggle
  if (settings.economyEnableRpg) {
    rows.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setLabel(tRpg(locale, 'rpg.hub.btnPlayWeb'))
          .setEmoji('🌐')
          .setStyle(ButtonStyle.Link)
          .setURL(`https://rpg.murr.li/play/${guild.id}`),
        new ButtonBuilder()
          .setCustomId('rpg_hub:ui_mode:toggle')
          .setLabel(tRpg(locale, 'rpg.hub.btnToggleUiMode'))
          .setEmoji('📝')
          .setStyle(ButtonStyle.Secondary)
      )
    );
  }

  return rows;
}

export function buildHubPanelMessage(guild: Guild, settings: GuildSettings): {
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<ButtonBuilder>[];
} {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const name = getCurrencyName(settings);

  const title = settings.economyHubTitle?.trim() || tRpg(locale, 'rpg.hub.defaultTitle', { emoji });
  const description = settings.economyHubDescription?.trim() || tRpg(locale, 'rpg.hub.defaultDesc', { name });

  const embed = new EmbedBuilder()
    .setColor(parseEmbedColor(settings.economyHubColor, 0xF59E0B))
    .setTitle(title)
    .setDescription(description)
    .addFields(
      { name: tRpg(locale, 'rpg.hub.fieldCurrency'), value: `${emoji} ${name}`, inline: true },
      {
        name: tRpg(locale, 'rpg.hub.fieldDaily'),
        value: `${settings.economyDailyAmount ?? 100} ${emoji} (+${settings.economyDailyStreakBonus ?? 10}%/${tRpg(locale, 'rpg.hub.perDay')})`,
        inline: true,
      },
      {
        name: tRpg(locale, 'rpg.hub.fieldBank'),
        value: settings.economyEnableBank
          ? `${(settings.economyBankInterest * 100).toFixed(1)}% / ${settings.economyBankInterestIntervalHours ?? 24}h`
          : tRpg(locale, 'rpg.hub.off'),
        inline: true,
      }
    );

  return { embeds: [embed], components: buildHubButtonRows(guild, settings) };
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

  let payload: {
    content?: string;
    embeds: EmbedBuilder[];
    files: Awaited<ReturnType<typeof buildHubCardAttachment>>[];
    attachments: [];
    components: ActionRowBuilder<ButtonBuilder>[];
  };

  if (isCardUiEnabled(settings)) {
    try {
      const file = await buildHubCardAttachment(guild, settings);
      payload = {
        content: '',
        embeds: [],
        files: [file],
        attachments: [],
        components: buildHubButtonRows(guild, settings),
      };
    } catch (err) {
      console.error('[card-ui] Hub banner render failed, falling back to embed:', err);
      const classic = buildHubPanelMessage(guild, settings);
      payload = { content: '', embeds: classic.embeds, files: [], attachments: [], components: classic.components };
    }
  } else {
    const classic = buildHubPanelMessage(guild, settings);
    payload = { content: '', embeds: classic.embeds, files: [], attachments: [], components: classic.components };
  }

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
  const classLabel = wallet.rpgClass !== 'none' ? tRpg(locale, `rpg.class.${wallet.rpgClass}.label`) : tRpg(locale, 'rpg.panel.none');
  const petLabel = wallet.petKey ? `${tRpg(locale, `rpg.pet.${wallet.petKey}.label`)} Lv.${wallet.petLevel}` : '—';

  const embed = new EmbedBuilder()
    .setColor(0xF1C40F)
    .setTitle(`${emoji} ${username}`)
    .setThumbnail(resolveRpgAvatarUrl(avatarUrl, wallet.rpgClass, wallet.rpgGender, wallet.rpgAvatarMode))
    .addFields(
      { name: tRpg(locale, 'rpg.wallet.cash'), value: `${wallet.balance.toLocaleString()} ${emoji}`, inline: true },
      { name: tRpg(locale, 'rpg.wallet.bank'), value: `${wallet.bank.toLocaleString()} ${emoji}`, inline: true },
      { name: tRpg(locale, 'rpg.wallet.total'), value: `${(wallet.balance + wallet.bank).toLocaleString()} ${emoji}`, inline: true },
      { name: tRpg(locale, 'rpg.wallet.streak'), value: `🔥 ${wallet.dailyStreak}`, inline: true },
      { name: tRpg(locale, 'rpg.wallet.rpgLevel'), value: `Lv. ${wallet.rpgLevel} (${wallet.rpgXp}/${neededXp} XP)`, inline: true },
      { name: tRpg(locale, 'rpg.wallet.energy'), value: `⚡ ${Math.round(memberStats.energy)}/100`, inline: true },
      {
        name: tRpg(locale, 'rpg.wallet.combatStats'),
        value: `⚔️ +${combat.attackBonus}  🛡️ +${combat.defenseBonus}  ❤️ +${combat.healthBonus}  💥 +${combat.critChanceBonus}%`,
        inline: false,
      },
      {
        name: tRpg(locale, 'rpg.wallet.record'),
        value: tRpg(locale, 'rpg.wallet.recordValue', {
          pveW: wallet.pveWins,
          pveL: wallet.pveLosses,
          duelW: wallet.duelWins,
          duelL: wallet.duelLosses,
          shards: wallet.shards,
        }),
        inline: false,
      },
      {
        name: tRpg(locale, 'rpg.wallet.hero'),
        value: tRpg(locale, 'rpg.wallet.heroValue', {
          cls: classLabel,
          pet: petLabel,
          robW: wallet.robWins,
          robL: wallet.robLosses,
        }),
        inline: false,
      }
    );

  const row = new ActionRowBuilder<ButtonBuilder>();
  if (settings.economyEnableBank) {
    row.addComponents(
      new ButtonBuilder().setCustomId('rpg_hub:bank_dep_all').setLabel(tRpg(locale, 'rpg.wallet.depositAll')).setStyle(ButtonStyle.Success).setDisabled(wallet.balance <= 0),
      new ButtonBuilder().setCustomId('rpg_hub:bank_wd_all').setLabel(tRpg(locale, 'rpg.wallet.withdrawAll')).setStyle(ButtonStyle.Secondary).setDisabled(wallet.bank <= 0),
      new ButtonBuilder().setCustomId('rpg_hub:bank_modal_open').setLabel(tRpg(locale, 'rpg.wallet.bankTransfer')).setStyle(ButtonStyle.Primary)
    );
  }
  row.addComponents(
    new ButtonBuilder().setCustomId('rpg_hub:daily').setLabel(tRpg(locale, 'rpg.hub.btnDaily')).setEmoji('🎁').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('rpg_hub:work').setLabel(tRpg(locale, 'rpg.hub.btnWork')).setEmoji('💼').setStyle(ButtonStyle.Secondary)
  );

  const components: ActionRowBuilder<ButtonBuilder>[] = [row];
  if (settings.economyRestEnabled) {
    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId('rpg_hub:rest')
          .setLabel(tRpg(locale, 'rpg.hub.btnRest'))
          .setEmoji('🔥')
          .setStyle(ButtonStyle.Primary)
          .setDisabled(memberStats.energy >= 100)
      )
    );
  }

  return { embeds: [embed], components };
}

export function buildHuntMenuView(guild: Guild, userId: string, settings: GuildSettings) {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const wallet = getWallet(guild.id, userId);
  const combat = getCombatStats(guild.id, userId);
  const stats = getMemberStats(guild.id, userId);

  const baseCost = settings.economyHuntEnergyCost ?? 15;
  const estPower = Math.round(30 + (wallet.rpgLevel - 1) * 6 + combat.attackBonus * 1.4 + combat.defenseBonus * 0.9 + combat.healthBonus * 0.5);

  const header = tRpg(locale, 'rpg.hunt.menuHeader', {
    power: estPower,
    energy: Math.round(stats.energy),
    level: wallet.rpgLevel,
  });
  const rowsText = Object.values(HUNT_TIERS)
    .map(tier =>
      tRpg(locale, 'rpg.hunt.menuRow', {
        emoji: tier.emoji,
        label: tier.label[locale],
        power: tier.enemyPower,
        energy: Math.max(1, Math.round(baseCost * tier.energyMult)),
        mult: tier.rewardMult,
        currency: emoji,
      })
    )
    .join('\n');

  const embed = new EmbedBuilder()
    .setColor(0xEF4444)
    .setTitle(tRpg(locale, 'rpg.hunt.menuTitle'))
    .setDescription(header + rowsText);

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId('rpg_hub:hunt_go:easy').setLabel(HUNT_TIERS.easy.label[locale]).setEmoji('🟢').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('rpg_hub:hunt_go:normal').setLabel(HUNT_TIERS.normal.label[locale]).setEmoji('🟡').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('rpg_hub:hunt_go:hard').setLabel(HUNT_TIERS.hard.label[locale]).setEmoji('🔴').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('rpg_hub:hunt_go:boss').setLabel(HUNT_TIERS.boss.label[locale]).setEmoji('👑').setStyle(ButtonStyle.Danger)
  );
  const rows: ActionRowBuilder<ButtonBuilder>[] = [row];
  if (settings.economyEnableContracts) {
    rows.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId('rpg_contracts:open')
          .setLabel(tRpg(locale, 'rpg.hub.btnContracts'))
          .setEmoji('📜')
          .setStyle(ButtonStyle.Primary)
      )
    );
  }

  return { embeds: [embed], components: rows };
}

export type ShopTabKey = 'weapons' | 'armor' | 'jewelry' | 'potions' | 'roles';

const SHOP_PAGE_SIZE = 15;

const SHOP_TAB_TYPES: Record<Exclude<ShopTabKey, 'roles'>, string[]> = {
  weapons: ['weapon', 'offhand'],
  armor: ['head', 'armor', 'gloves', 'boots'],
  jewelry: ['amulet', 'ring', 'accessory'],
  potions: ['potion'],
};

export function normalizeShopTab(raw: string | undefined, rpgEnabled: boolean): ShopTabKey {
  if (raw === 'roles') return 'roles';
  if (!rpgEnabled) return 'roles';
  if (raw === 'weapons' || raw === 'armor' || raw === 'jewelry' || raw === 'potions') return raw;
  if (raw === 'gear') return 'weapons';
  return 'weapons';
}

export function buildShopMenuView(
  guild: Guild,
  userId: string,
  settings: GuildSettings,
  rawTab: ShopTabKey | 'gear' = 'weapons',
  page: number = 0
) {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const wallet = getWallet(guild.id, userId);
  const tab = normalizeShopTab(rawTab, settings.economyEnableRpg);

  const components: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[] = [];
  const tabsRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('rpg_hub:shop_tab:weapons')
      .setLabel(tRpg(locale, 'rpg.shop.tabWeapons'))
      .setEmoji('⚔️')
      .setStyle(tab === 'weapons' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setDisabled(!settings.economyEnableRpg),
    new ButtonBuilder()
      .setCustomId('rpg_hub:shop_tab:armor')
      .setLabel(tRpg(locale, 'rpg.shop.tabArmor'))
      .setEmoji('🛡️')
      .setStyle(tab === 'armor' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setDisabled(!settings.economyEnableRpg),
    new ButtonBuilder()
      .setCustomId('rpg_hub:shop_tab:jewelry')
      .setLabel(tRpg(locale, 'rpg.shop.tabJewelry'))
      .setEmoji('💍')
      .setStyle(tab === 'jewelry' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setDisabled(!settings.economyEnableRpg),
    new ButtonBuilder()
      .setCustomId('rpg_hub:shop_tab:potions')
      .setLabel(tRpg(locale, 'rpg.shop.tabPotions'))
      .setEmoji('🧪')
      .setStyle(tab === 'potions' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setDisabled(!settings.economyEnableRpg),
    new ButtonBuilder()
      .setCustomId('rpg_hub:shop_tab:roles')
      .setLabel(tRpg(locale, 'rpg.shop.tabRoles'))
      .setEmoji('👑')
      .setStyle(tab === 'roles' ? ButtonStyle.Primary : ButtonStyle.Secondary)
  );
  components.push(tabsRow);

  const embed = new EmbedBuilder()
    .setColor(0x9B59B6)
    .setTitle(tRpg(locale, 'rpg.shop.title'));

  let totalPages = 1;
  let safePage = 0;

  if (tab === 'roles') {
    const items = getShopItems(guild.id, true);
    totalPages = Math.max(1, Math.ceil(items.length / SHOP_PAGE_SIZE));
    safePage = Math.max(0, Math.min(totalPages - 1, page));
    const slice = items.slice(safePage * SHOP_PAGE_SIZE, (safePage + 1) * SHOP_PAGE_SIZE);

    if (items.length === 0) {
      embed.setDescription(`${tRpg(locale, 'rpg.shop.balanceLabel')}: **${wallet.balance.toLocaleString()}** ${emoji}\n\n${tRpg(locale, 'rpg.shop.rolesEmpty')}`);
    } else {
      embed.setDescription(
        `💰 **${wallet.balance.toLocaleString()}** ${emoji}\n\n` +
        slice.map(i => {
          const stock = i.stock === -1 ? '∞' : String(i.stock);
          const role = i.roleId ? ` → <@&${i.roleId}>` : '';
          const lock = wallet.balance >= i.price ? '' : ' 🔒';
          return `**#${i.id}** ${i.name} — **${i.price.toLocaleString()}** ${emoji}${lock} (📦 ${stock})${role}${i.description ? `\n  ${i.description}` : ''}`;
        }).join('\n')
      );
      const select = new StringSelectMenuBuilder()
        .setCustomId(`rpg_shop_buy:roles:${safePage}`)
        .setPlaceholder(tRpg(locale, 'rpg.shop.rolesPlaceholder'))
        .addOptions(
          slice.map(i =>
            new StringSelectMenuOptionBuilder()
              .setLabel(`${i.name.slice(0, 70)} — ${i.price}`)
              .setValue(String(i.id))
              .setDescription((i.description || (i.roleId ? tRpg(locale, 'rpg.shop.roleReward') : tRpg(locale, 'rpg.shop.itemFallback'))).slice(0, 80))
          )
        );
      components.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select));
    }
  } else {
    const allowedTypes = new Set(SHOP_TAB_TYPES[tab]);
    const allGear = getShopItemDefinitions(guild.id).filter(i => i.enabled && allowedTypes.has(i.type));
    totalPages = Math.max(1, Math.ceil(allGear.length / SHOP_PAGE_SIZE));
    safePage = Math.max(0, Math.min(totalPages - 1, page));
    const slice = allGear.slice(safePage * SHOP_PAGE_SIZE, (safePage + 1) * SHOP_PAGE_SIZE);

    if (allGear.length === 0) {
      embed.setDescription(`${tRpg(locale, 'rpg.shop.balanceLabel')}: **${wallet.balance.toLocaleString()}** ${emoji}\n\n${tRpg(locale, 'rpg.shop.gearEmpty')}`);
    } else {
      embed.setDescription(
        `💰 **${wallet.balance.toLocaleString()}** ${emoji}\n\n` +
        slice.map(i => {
          const lock = wallet.balance >= i.price ? '' : ' 🔒';
          const icon = getRpgItemEmojiString(i.name, TYPE_EMOJI[i.type] ?? '📦');
          const cleanName = stripLeadingEmoji(localizeRpgItemName(i.name, locale));
          return `${RARITY_EMOJI[i.rarity] ?? '⚪'} ${icon} **${cleanName}** — **${i.price.toLocaleString()}** ${emoji}${lock} ${getStatPreview(i)}`;
        }).join('\n')
      );
      const select = new StringSelectMenuBuilder()
        .setCustomId(`rpg_shop_buy:${tab}:${safePage}`)
        .setPlaceholder(tRpg(locale, 'rpg.shop.gearPlaceholder'))
        .addOptions(
          slice.map(i => {
            const cleanName = stripLeadingEmoji(localizeRpgItemName(i.name, locale));
            return new StringSelectMenuOptionBuilder()
              .setLabel(`${cleanName.slice(0, 70)} — ${i.price.toLocaleString()}`)
              .setValue(String(i.id))
              .setEmoji(getRpgItemSelectEmoji(i.name, TYPE_EMOJI[i.type] ?? '📦'))
              .setDescription(`${i.rarity} ${getStatPreview(i)}`.trim().slice(0, 90));
          })
        );
      components.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select));
    }
  }

  if (totalPages > 1) {
    embed.setFooter({
      text: tRpg(locale, 'rpg.shop.pageLabel', { page: safePage + 1, total: totalPages }),
    });
    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`rpg_hub:shop_page:${tab}:${Math.max(0, safePage - 1)}`)
          .setLabel('◀️')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(safePage <= 0),
        new ButtonBuilder()
          .setCustomId(`rpg_hub:shop_page_indicator:${tab}:${safePage}`)
          .setLabel(`${safePage + 1} / ${totalPages}`)
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(true),
        new ButtonBuilder()
          .setCustomId(`rpg_hub:shop_page:${tab}:${Math.min(totalPages - 1, safePage + 1)}`)
          .setLabel('▶️')
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(safePage >= totalPages - 1)
      )
    );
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
    .setTitle(tRpg(locale, 'rpg.inv.title'))
    .setDescription(
      enriched.length === 0
        ? tRpg(locale, 'rpg.inv.empty')
        : enriched
            .slice(0, 20)
            .map(({ entry, def }) => {
              const icon = getRpgItemEmojiString(def.name, TYPE_EMOJI[def.type] ?? '📦');
              const cleanName = stripLeadingEmoji(localizeRpgItemName(def.name, locale));
              const eq = entry.equipped ? ' `[E]`' : '';
              const up = entry.upgradeLevel > 0 && def.type !== 'potion' ? ` **+${entry.upgradeLevel}**` : '';
              return `${RARITY_EMOJI[def.rarity] ?? '⚪'} ${icon} **${cleanName}**${up}${entry.quantity > 1 ? ` ×${entry.quantity}` : ''}${eq} ${getStatPreview(def, entry.upgradeLevel)}`;
            })
            .join('\n')
    )
    .addFields({
      name: tRpg(locale, 'rpg.inv.activeStats'),
      value: `⚔️ +${combat.attackBonus} • 🛡️ +${combat.defenseBonus} • ❤️ +${combat.healthBonus} • 💥 +${combat.critChanceBonus}% • ⚡ ${Math.round(stats.energy)}/100`,
    });

  const components: ActionRowBuilder<StringSelectMenuBuilder>[] = [];
  if (enriched.length > 0) {
    const select = new StringSelectMenuBuilder()
      .setCustomId('rpg_inv_action')
      .setPlaceholder(tRpg(locale, 'rpg.inv.placeholder'))
      .addOptions(
        enriched.slice(0, 25).map(({ entry, def }) => {
          const actLabel = def.type === 'potion'
            ? tRpg(locale, 'rpg.inv.actUse')
            : entry.equipped
              ? tRpg(locale, 'rpg.inv.actUnequip')
              : tRpg(locale, 'rpg.inv.actEquip');
          const cleanName = stripLeadingEmoji(localizeRpgItemName(def.name, locale));
          const upLabel = entry.upgradeLevel > 0 && def.type !== 'potion' ? ` +${entry.upgradeLevel}` : '';
          return new StringSelectMenuOptionBuilder()
            .setLabel(`${actLabel}: ${cleanName.slice(0, 52)}${upLabel}`.slice(0, 100))
            .setValue(`${def.type === 'potion' ? 'use' : entry.equipped ? 'unequip' : 'equip'}:${def.id}:0:${entry.id}`)
            .setEmoji(getRpgItemSelectEmoji(def.name, TYPE_EMOJI[def.type] ?? '📦'))
            .setDescription(`×${entry.quantity} ${getStatPreview(def, entry.upgradeLevel)}`.slice(0, 90));
        })
      );
    components.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select));
  }

  return { embeds: [embed], components };
}

function buildLeaderboardToggleRow(mode: LeaderboardMode, locale: ReturnType<typeof resolveEconomyLocale>) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('rpg_hub:leaderboard:power')
      .setLabel(tRpg(locale, 'rpg.top.modePower'))
      .setEmoji({ id: RPG_POWER_EMOJI.id, name: RPG_POWER_EMOJI.name })
      .setStyle(mode === 'power' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setDisabled(mode === 'power'),
    new ButtonBuilder()
      .setCustomId('rpg_hub:leaderboard:wealth')
      .setLabel(tRpg(locale, 'rpg.top.modeWealth'))
      .setEmoji('💰')
      .setStyle(mode === 'wealth' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setDisabled(mode === 'wealth')
  );
}

export async function buildLeaderboardView(
  guild: Guild,
  settings: GuildSettings,
  mode: LeaderboardMode = 'power'
) {
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const components = [buildLeaderboardToggleRow(mode, locale)];

  if (mode === 'wealth') {
    const top = getTopBalances(guild.id, 10);
    if (top.length === 0) {
      return {
        embeds: [
          new EmbedBuilder()
            .setColor(0xF1C40F)
            .setTitle(tRpg(locale, 'rpg.top.wealthTitle'))
            .setDescription(tRpg(locale, 'rpg.top.empty')),
        ],
        components,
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
          .setTitle(tRpg(locale, 'rpg.top.wealthTitle'))
          .setDescription(lines.join('\n')),
      ],
      components,
    };
  }

  const top = getTopPower(guild.id, 10);
  if (top.length === 0) {
    return {
      embeds: [
        new EmbedBuilder()
          .setColor(0xF1C40F)
          .setTitle(tRpg(locale, 'rpg.top.powerTitle'))
          .setDescription(tRpg(locale, 'rpg.top.empty')),
      ],
      components,
    };
  }

  const lines = await Promise.all(
    top.map(async (entry, idx) => {
      const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `**${idx + 1}.**`;
      const member = guild.members.cache.get(entry.userId)
        ?? (await guild.members.fetch(entry.userId).catch(() => null));
      const label = member?.displayName ?? `<@${entry.userId}>`;
      return `${medal} ${label} — ${getPowerEmojiString()} **${entry.power.toLocaleString()}** • Lv.${entry.rpgLevel}`;
    })
  );

  return {
    embeds: [
      new EmbedBuilder()
        .setColor(0xF1C40F)
        .setTitle(tRpg(locale, 'rpg.top.powerTitle'))
        .setDescription(lines.join('\n')),
    ],
    components,
  };
}
