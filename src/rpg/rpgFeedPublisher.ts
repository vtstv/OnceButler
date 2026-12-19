// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Publish RPG Server Feed Events to Discord Log Channel
// Licensed under MIT License

import { EmbedBuilder, TextChannel, type Client } from 'discord.js';
import { getGuildSettings } from '../database/repositories/settingsRepo.js';
import type { RpgEventType } from './rpgFeedRepo.js';
import { getCurrencyEmoji, localizeRpgItemName, resolveEconomyLocale, tRpg } from './rpgFormat.js';

let clientRef: Client | null = null;

export function setRpgFeedClient(client: Client): void {
  clientRef = client;
}

const EVENT_COLORS: Record<RpgEventType, number> = {
  loot: 0x3b82f6,
  boss_defeat: 0xd9a441,
  duel_win: 0xef4444,
  rob: 0xf97316,
  upgrade: 0xa855f7,
  clan_create: 0x10b981,
  chest: 0xf59e0b,
};

export function publishRpgEventToDiscord(data: {
  guildId: string;
  eventType: RpgEventType;
  actorId?: string | null;
  targetId?: string | null;
  summary: string;
  meta?: Record<string, unknown>;
}): void {
  if (!clientRef) return;
  const settings = getGuildSettings(data.guildId);
  const logChannelId = settings.economyLogChannelId;
  if (!logChannelId) return;

  const guild = clientRef.guilds.cache.get(data.guildId);
  if (!guild) return;
  const channel = guild.channels.cache.get(logChannelId);
  if (!(channel instanceof TextChannel)) return;

  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const actor = data.actorId ? `<@${data.actorId}>` : '—';
  const target = data.targetId ? `<@${data.targetId}>` : '—';
  const meta = data.meta ?? {};
  const rawItem = typeof meta.itemName === 'string' ? meta.itemName : '';
  const item = rawItem ? localizeRpgItemName(rawItem, locale) : data.summary;
  const amount = typeof meta.amount === 'number'
    ? meta.amount.toLocaleString()
    : typeof meta.coins === 'number'
      ? meta.coins.toLocaleString()
      : data.summary;
  const level = meta.level !== undefined ? String(meta.level) : meta.newLevel !== undefined ? String(meta.newLevel) : '';
  const name = typeof meta.clanName === 'string' ? meta.clanName : typeof meta.bossName === 'string' ? meta.bossName : data.summary;

  const feedKey =
    data.eventType === 'rob' || data.eventType === 'duel_win'
      ? `rpg.feed.${data.eventType}.${Math.floor(Math.random() * 3)}`
      : `rpg.feed.${data.eventType}`;
  const line = tRpg(locale, feedKey, {
    actor,
    target,
    item,
    amount,
    emoji,
    level,
    name,
    summary: data.summary,
  });

  const embed = new EmbedBuilder()
    .setColor(EVENT_COLORS[data.eventType] ?? 0x6366f1)
    .setDescription(line)
    .setTimestamp();

  void channel.send({
    embeds: [embed],
    allowedMentions: { parse: [] },
  }).catch(() => {});
}
