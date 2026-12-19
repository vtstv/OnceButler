// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Economy Message/Voice Activity Reward Hooks
// Licensed under MIT License

import { addBalance, logTransaction } from '../database/repositories/economyRepo.js';
import { getGuildSettings } from '../database/repositories/settingsRepo.js';
import { incrementQuestProgress } from './rpgQuestsService.js';

const msgCooldowns = new Map<string, number>();

export function handleEconomyMessageActivity(guildId: string, userId: string): void {
  const settings = getGuildSettings(guildId);
  if (!settings.enableEconomy) return;

  if (settings.economyEnableQuests) {
    incrementQuestProgress(guildId, userId, 'messages', 1, settings);
  }

  const perMsg = Math.max(0, settings.economyCoinsPerMessage ?? 0);
  if (perMsg <= 0) return;

  const key = `${guildId}:${userId}`;
  const now = Date.now();
  const cdMs = Math.max(5, settings.economyMessageCooldownSec ?? 60) * 1000;
  const last = msgCooldowns.get(key) ?? 0;
  if (now - last < cdMs) return;

  if (msgCooldowns.size > 5000) {
    const oldest = msgCooldowns.keys().next().value;
    if (oldest) msgCooldowns.delete(oldest);
  }
  msgCooldowns.set(key, now);
  addBalance(guildId, userId, perMsg);
  logTransaction(guildId, userId, 'activity', perMsg, 'Chat activity reward');
}
