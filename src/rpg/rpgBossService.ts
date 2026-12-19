// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Co-op Server Raid Boss Service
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
import { getDb } from '../database/db.js';
import { addBalance, addRpgXp, addShards, getWallet, logTransaction } from '../database/repositories/economyRepo.js';
import { addToInventory, getCombatStats } from '../database/repositories/inventoryRepo.js';
import { getMemberStats, upsertMemberStats } from '../database/repositories/memberStatsRepo.js';
import { getGuildSettings, updateGuildSettings } from '../database/repositories/settingsRepo.js';
import { randomInt } from '../utils/random.js';
import { unlockAchievement } from './rpgAchievements.js';
import { getActiveModifiers } from './rpgClassesPets.js';
import { pickRandomLootItem } from './rpgCombat.js';
import { getCurrencyEmoji, pickText, resolveEconomyLocale } from './rpgFormat.js';
import { incrementQuestProgress } from './rpgQuestsService.js';

const BOSS_NAMES = {
  en: ['Ancient Wyrm', 'Obsidian Titan', 'Abyssal Sovereign', 'Storm Leviathan', 'Iron Colossus'],
  ru: ['Древний змей', 'Обсидиановый титан', 'Владыка Бездны', 'Штормовой левиафан', 'Железный колосс'],
  de: ['Uralter Lindwurm', 'Obsidiantitan', 'Abgrundherrscher', 'Sturmleviathan', 'Eisenkoloss'],
};

function hpBar(cur: number, max: number): string {
  const ratio = max > 0 ? Math.max(0, Math.min(1, cur / max)) : 0;
  const filled = Math.round(ratio * 12);
  return `${'█'.repeat(filled)}${'░'.repeat(12 - filled)} ${Math.round(ratio * 100)}%`;
}

export function getActiveBoss(guildId: string): any | null {
  const db = getDb();
  return db.prepare(`SELECT * FROM rpg_raid_bosses WHERE guild_id = ? AND status = 'active' ORDER BY id DESC LIMIT 1`).get(guildId) ?? null;
}

export async function spawnRaidBoss(
  client: Client,
  guildId: string,
  channelOverride?: string | null
): Promise<{ ok: boolean; bossId?: number; error?: string }> {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return { ok: false, error: 'Guild not found' };
  const settings = getGuildSettings(guildId);
  if (!settings.enableEconomy || !settings.economyEnableBoss) return { ok: false, error: 'Raid bosses are disabled.' };
  const channelId = channelOverride || settings.economyBossChannelId || settings.economyHubChannelId;
  if (!channelId) return { ok: false, error: 'No boss channel configured.' };
  const channel = guild.channels.cache.get(channelId);
  if (!channel || !(channel instanceof TextChannel)) return { ok: false, error: 'Invalid text channel.' };

  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const names = BOSS_NAMES[locale] ?? BOSS_NAMES.en;
  const name = names[randomInt(0, names.length - 1)];
  const maxHp = Math.max(200, settings.economyBossBaseHp ?? 1200);
  const rewardPool = Math.max(100, settings.economyBossRewardPool ?? 1500);
  const now = Date.now();
  const endsAt = now + 6 * 60 * 60 * 1000;

  const embed = new EmbedBuilder()
    .setColor(0xDC2626)
    .setTitle(pickText(locale, { en: `👑 RAID BOSS: ${name}!`, ru: `👑 РЕЙД-БОСС: ${name}!`, de: `👑 RAID-BOSS: ${name}!` }))
    .setDescription(
      `❤️ **HP:** \`${hpBar(maxHp, maxHp)}\` (${maxHp}/${maxHp})\n` +
      `💰 **Pool:** **${rewardPool.toLocaleString()}** ${emoji}\n` +
      `⏱️ <t:${Math.floor(endsAt / 1000)}:R>`
    );

  const msg = await channel.send({ embeds: [embed] });
  const db = getDb();
  const res = db.prepare(`
    INSERT INTO rpg_raid_bosses (guild_id, channel_id, message_id, name, max_hp, current_hp, reward_pool, status, spawned_at, ends_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
  `).run(guildId, channel.id, msg.id, name, maxHp, maxHp, rewardPool, now, endsAt);
  const bossId = Number(res.lastInsertRowid);

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`rpg_boss:hit:${bossId}`).setLabel(pickText(locale, { en: 'Strike', ru: 'Удар', de: 'Schlag' })).setEmoji('⚔️').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`rpg_boss:heavy:${bossId}`).setLabel(pickText(locale, { en: 'Heavy Strike', ru: 'Мощный удар', de: 'Schwerer Schlag' })).setEmoji('💥').setStyle(ButtonStyle.Primary)
  );
  await msg.edit({ embeds: [embed], components: [row] }).catch(() => {});
  updateGuildSettings(guildId, { economyLastBossAt: now });
  return { ok: true, bossId };
}

export async function handleBossInteraction(interaction: ButtonInteraction): Promise<void> {
  if (!interaction.guild) return;
  const [, mode, rawId] = interaction.customId.split(':');
  const bossId = Number.parseInt(rawId ?? '', 10);
  if (!Number.isInteger(bossId)) return;

  const guild = interaction.guild;
  const settings = getGuildSettings(guild.id);
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const db = getDb();

  const boss = db.prepare(`SELECT * FROM rpg_raid_bosses WHERE id = ? AND guild_id = ?`).get(bossId, guild.id) as any;
  if (!boss || boss.status !== 'active') {
    await interaction.reply({ content: pickText(locale, { en: 'This boss is already defeated or expired.', ru: 'Этот босс уже повержен или ушёл.', de: 'Dieser Boss ist bereits weg.' }), flags: MessageFlags.Ephemeral });
    return;
  }

  const now = Date.now();
  const cdMs = Math.max(5, settings.economyBossHitCooldownSec ?? 30) * 1000;
  const prev = db.prepare(`SELECT last_hit_at FROM rpg_raid_damage WHERE boss_id = ? AND user_id = ?`).get(bossId, interaction.user.id) as { last_hit_at: number } | undefined;
  if (prev && now < prev.last_hit_at + cdMs) {
    await interaction.reply({
      content: pickText(locale, {
        en: `⏳ Cooldown! Attack again <t:${Math.ceil((prev.last_hit_at + cdMs) / 1000)}:R>.`,
        ru: `⏳ Перезарядка! Следующий удар <t:${Math.ceil((prev.last_hit_at + cdMs) / 1000)}:R>.`,
        de: `⏳ Abklingzeit! Nächster Schlag <t:${Math.ceil((prev.last_hit_at + cdMs) / 1000)}:R>.`,
      }),
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const baseCost = Math.max(1, settings.economyBossEnergyCost ?? 10);
  const cost = mode === 'heavy' ? Math.round(baseCost * 1.8) : baseCost;
  const stats = getMemberStats(guild.id, interaction.user.id);
  if (stats.energy < cost) {
    await interaction.reply({ content: `⚡ ${pickText(locale, { en: `Need ${cost} energy!`, ru: `Нужно ${cost} энергии!`, de: `Benötigt ${cost} Energie!` })}`, flags: MessageFlags.Ephemeral });
    return;
  }

  const wallet = getWallet(guild.id, interaction.user.id);
  const combat = getCombatStats(guild.id, interaction.user.id);
  const mods = getActiveModifiers(guild.id, interaction.user.id);
  const crit = randomInt(1, 100) <= Math.min(80, 10 + combat.critChanceBonus + mods.critBonus);
  const rawDmg = (28 + (wallet.rpgLevel - 1) * 5 + combat.attackBonus * 1.6) * mods.atkMult * mods.bossDmgMult * (mode === 'heavy' ? 1.75 : 1) * (crit ? 1.45 : 1);
  const damage = Math.max(5, Math.round(rawDmg + randomInt(0, 18)));

  stats.energy = Math.max(0, stats.energy - cost);
  upsertMemberStats(stats);

  let defeated = false;
  let newHp = boss.current_hp;
  let topDamagers: Array<{ user_id: string; damage: number }> = [];

  const tx = db.transaction(() => {
    const fresh = db.prepare(`SELECT current_hp, status FROM rpg_raid_bosses WHERE id = ?`).get(bossId) as any;
    if (!fresh || fresh.status !== 'active') return;
    newHp = Math.max(0, fresh.current_hp - damage);
    db.prepare(`
      INSERT INTO rpg_raid_damage (boss_id, user_id, damage, hits, last_hit_at)
      VALUES (?, ?, ?, 1, ?)
      ON CONFLICT(boss_id, user_id) DO UPDATE SET
        damage = damage + excluded.damage,
        hits = hits + 1,
        last_hit_at = excluded.last_hit_at
    `).run(bossId, interaction.user.id, damage, now);
    db.prepare(`UPDATE rpg_raid_bosses SET current_hp = ? WHERE id = ?`).run(newHp, bossId);

    topDamagers = db.prepare(`SELECT user_id, damage FROM rpg_raid_damage WHERE boss_id = ? ORDER BY damage DESC LIMIT 5`).all(bossId) as any[];

    if (newHp <= 0) {
      defeated = true;
      db.prepare(`UPDATE rpg_raid_bosses SET status = 'defeated' WHERE id = ?`).run(bossId);
      const allDmg = db.prepare(`SELECT user_id, damage FROM rpg_raid_damage WHERE boss_id = ? ORDER BY damage DESC`).all(bossId) as Array<{ user_id: string; damage: number }>;
      const totalDmg = Math.max(1, allDmg.reduce((s, r) => s + r.damage, 0));
      for (let i = 0; i < allDmg.length; i++) {
        const p = allDmg[i];
        const share = Math.max(25, Math.round((p.damage / totalDmg) * boss.reward_pool));
        addBalance(guild.id, p.user_id, share);
        addRpgXp(guild.id, p.user_id, i < 3 ? 120 : 60);
        addShards(guild.id, p.user_id, i < 3 ? 5 : 2);
        logTransaction(guild.id, p.user_id, 'boss', share, `Raid boss ${boss.name} reward`);
        unlockAchievement(guild.id, p.user_id, 'boss_slayer');
        if (i < 3) {
          const loot = pickRandomLootItem(guild.id, 'hard');
          if (loot) addToInventory(guild.id, p.user_id, loot.id, 1);
        }
      }
    }
  });
  tx();

  incrementQuestProgress(guild.id, interaction.user.id, 'boss', 1, settings);

  const board = topDamagers.map((d, i) => `${i + 1}. <@${d.user_id}> — **${d.damage}**`).join('\n');
  const updatedEmbed = EmbedBuilder.from(interaction.message.embeds[0] ?? new EmbedBuilder())
    .setColor(defeated ? 0x10B981 : 0xDC2626)
    .setTitle(defeated ? `🏆 ${boss.name} ${pickText(locale, { en: 'DEFEATED!', ru: 'ПОВЕРЖЕН!', de: 'BESIEGT!' })}` : `👑 ${boss.name}`)
    .setDescription(
      `❤️ **HP:** \`${hpBar(newHp, boss.max_hp)}\` (${newHp}/${boss.max_hp})\n` +
      `💰 **Pool:** **${boss.reward_pool.toLocaleString()}** ${emoji}\n\n` +
      `**Top Damage:**\n${board}`
    );

  await interaction.update({ embeds: [updatedEmbed], components: defeated ? [] : interaction.message.components }).catch(() => {});
  await interaction.followUp({
    content: `${crit ? '💥 **CRIT!** ' : '⚔️ '}${pickText(locale, {
      en: `You dealt **${damage}** damage to **${boss.name}**! (⚡ -${cost})`,
      ru: `Вы нанесли **${damage}** урона боссу **${boss.name}**! (⚡ -${cost})`,
      de: `Du hast **${damage}** Schaden verursacht! (⚡ -${cost})`,
    })}`,
    flags: MessageFlags.Ephemeral,
  }).catch(() => {});
}
