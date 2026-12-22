// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Inventory Types and Constants
// Licensed under MIT License

import { ActionRowBuilder, ButtonBuilder, StringSelectMenuBuilder, EmbedBuilder } from 'discord.js';
import { ItemDefinition, ItemType, scaleCritStat, scaleItemStat } from '../../../database/repositories/inventoryRepo.js';

export interface ViewData {
  embeds: EmbedBuilder[];
  components: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[];
}

export const RARITY_COLORS: Record<string, number> = {
  common: 0x9E9E9E,
  uncommon: 0x4CAF50,
  rare: 0x2196F3,
  epic: 0x9C27B0,
  legendary: 0xFF9800,
};

export const RARITY_EMOJI: Record<string, string> = {
  common: '⚪',
  uncommon: '🟢',
  rare: '🔵',
  epic: '🟣',
  legendary: '🟠',
};

export const TYPE_EMOJI: Record<string, string> = {
  weapon: '⚔️',
  offhand: '🛡️',
  head: '👑',
  armor: '🦺',
  gloves: '🧤',
  boots: '👢',
  amulet: '📿',
  ring: '💍',
  accessory: '✨',
  potion: '🧪',
};

export const CURRENCY_EMOJI = '🪙';
export const COLLECTOR_TIMEOUT = 5 * 60 * 1000;

export type ViewMode = 'inventory' | 'shop' | 'stats' | 'item_detail';

export interface ViewState {
  mode: ViewMode;
  category: ItemType | 'all';
  selectedItemId: number | null;
  page: number;
}

export function getStatPreview(item: ItemDefinition, upgradeLevel = 0): string {
  const lv = item.type === 'potion' ? 0 : Math.max(0, upgradeLevel);
  const parts: string[] = [];
  if (item.attackBonus > 0) parts.push(`⚔️+${scaleItemStat(item.attackBonus, lv)}`);
  if (item.defenseBonus > 0) parts.push(`🛡️+${scaleItemStat(item.defenseBonus, lv)}`);
  if (item.healthBonus > 0) parts.push(`❤️+${scaleItemStat(item.healthBonus, lv)}`);
  if (item.critChanceBonus > 0) parts.push(`💥+${scaleCritStat(item.critChanceBonus, lv)}%`);
  if (item.energyRestore > 0) parts.push(`⚡+${item.energyRestore}`);
  if (item.moodRestore > 0) parts.push(`😊+${item.moodRestore}`);
  return parts.length > 0 ? `[${parts.join(' ')}]` : '';
}
