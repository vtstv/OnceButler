// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Publish RPG Server Feed Events to Discord Log Channel
// Licensed under MIT License

import { EmbedBuilder, TextChannel, type Client } from 'discord.js';
import { getGuildSettings } from '../database/repositories/settingsRepo.js';
import {
  getPendingPublishRpgEvents,
  getRpgEventById,
  markRpgEventPublished,
  type RpgEventType,
} from './rpgFeedRepo.js';
import { getCurrencyEmoji, localizeRpgItemName, resolveEconomyLocale, tRpg } from './rpgFormat.js';
import { getRpgItemEmojiString, stripLeadingEmoji } from './rpgItemEmojis.js';

let clientRef: Client | null = null;

export function setRpgFeedClient(client: Client | null): void {
  clientRef = client;
}

const EVENT_COLORS: Record<RpgEventType, number> = {
  loot: 0x3b82f6,
  boss_spawn: 0xdc2626,
  boss_defeat: 0xd9a441,
  boss_class_drop: 0xf59e0b,
  duel_win: 0xef4444,
  rob: 0xf97316,
  upgrade: 0xa855f7,
  clan_create: 0x10b981,
  chest: 0xf59e0b,
};

export interface PublishRpgEventResult {
  delivered: boolean;
  permanent: boolean;
}

export async function publishRpgEventToDiscordAsync(data: {
  guildId: string;
  eventType: RpgEventType;
  actorId?: string | null;
  targetId?: string | null;
  summary: string;
  meta?: Record<string, unknown>;
}): Promise<PublishRpgEventResult> {
  // Rare item drop notifications are intentionally suppressed from Discord & web feed
  if (data.eventType === 'loot') {
    return { delivered: false, permanent: true };
  }
  // Raid boss spawn is already announced as its interactive card in the dedicated boss channel
  if (data.eventType === 'boss_spawn' || data.meta?.skipDiscordLog === true) {
    return { delivered: false, permanent: true };
  }
  if (!clientRef) {
    return { delivered: false, permanent: false };
  }
  const settings = getGuildSettings(data.guildId);
  const logChannelId = settings.economyLogChannelId;
  if (!logChannelId) {
    return { delivered: false, permanent: true };
  }
  // Avoid duplicate message right below the edited chest drop card when both share a channel
  if (data.eventType === 'chest') {
    const dropChannelId =
      typeof data.meta?.channelId === 'string'
        ? data.meta.channelId
        : settings.economyDropChannelId;
    if (dropChannelId && dropChannelId === logChannelId) {
      return { delivered: false, permanent: true };
    }
  }

  const guild = clientRef.guilds.cache.get(data.guildId);
  if (!guild) {
    return { delivered: false, permanent: false };
  }
  const channel = guild.channels.cache.get(logChannelId);
  if (!(channel instanceof TextChannel)) {
    return { delivered: false, permanent: false };
  }

  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const actor = data.actorId ? `<@${data.actorId}>` : '—';
  const target = data.targetId ? `<@${data.targetId}>` : '—';
  const meta = data.meta ?? {};
  const rawItem = typeof meta.itemName === 'string' ? meta.itemName : '';
  const item = rawItem
    ? data.eventType === 'boss_class_drop'
      ? `${getRpgItemEmojiString(rawItem)} ${stripLeadingEmoji(localizeRpgItemName(rawItem, locale))}`
      : localizeRpgItemName(rawItem, locale)
    : data.summary;
  const amount = typeof meta.amount === 'number'
    ? meta.amount.toLocaleString()
    : typeof meta.coins === 'number'
      ? meta.coins.toLocaleString()
      : data.summary;
  const level = meta.level !== undefined ? String(meta.level) : meta.newLevel !== undefined ? String(meta.newLevel) : '';
  const name = typeof meta.clanName === 'string' ? meta.clanName : typeof meta.bossName === 'string' ? meta.bossName : data.summary;

  const feedKey =
    data.eventType === 'rob'
      ? meta.failed === true
        ? `rpg.feed.rob.fail.${Math.floor(Math.random() * 3)}`
        : `rpg.feed.rob.${Math.floor(Math.random() * 3)}`
      : data.eventType === 'duel_win'
        ? `rpg.feed.duel_win.${Math.floor(Math.random() * 3)}`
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

  try {
    await channel.send({
      embeds: [embed],
      allowedMentions: { parse: [] },
    });
    return { delivered: true, permanent: true };
  } catch {
    return { delivered: false, permanent: false };
  }
}

export function publishRpgEventToDiscord(data: {
  guildId: string;
  eventType: RpgEventType;
  actorId?: string | null;
  targetId?: string | null;
  summary: string;
  meta?: Record<string, unknown>;
}): void {
  void publishRpgEventToDiscordAsync(data).catch(() => {});
}

export async function flushRpgEventById(eventId: number): Promise<boolean> {
  const ev = getRpgEventById(eventId);
  if (!ev || !ev.needsDiscordPublish || ev.discordPublishedAt) return false;
  const res = await publishRpgEventToDiscordAsync({
    guildId: ev.guildId,
    eventType: ev.eventType,
    actorId: ev.actorId,
    targetId: ev.targetId,
    summary: ev.summary,
    meta: ev.meta,
  });
  if (res.delivered || res.permanent) {
    markRpgEventPublished(ev.id, res.delivered);
  }
  return res.delivered;
}

export async function flushPendingRpgEvents(limit = 20): Promise<{ delivered: number; skipped: number; failed: number }> {
  const pending = getPendingPublishRpgEvents(limit);
  let delivered = 0;
  let skipped = 0;
  let failed = 0;
  for (const ev of pending) {
    const res = await publishRpgEventToDiscordAsync({
      guildId: ev.guildId,
      eventType: ev.eventType,
      actorId: ev.actorId,
      targetId: ev.targetId,
      summary: ev.summary,
      meta: ev.meta,
    });
    if (res.delivered) {
      markRpgEventPublished(ev.id, true);
      delivered += 1;
    } else if (res.permanent) {
      markRpgEventPublished(ev.id, false);
      skipped += 1;
    } else {
      failed += 1;
    }
  }
  return { delivered, skipped, failed };
}
