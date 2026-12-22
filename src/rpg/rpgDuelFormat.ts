// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Structured Discord Duel Result Field Formatter
// Licensed under MIT License

import type { InventoryItem, ItemDefinition } from '../database/repositories/inventoryRepo.js';
import type { Locale } from '../utils/i18n.js';
import { localizeRpgItemName, tRpg } from './rpgFormat.js';
import { getPowerEmojiString, stripLeadingEmoji } from './rpgItemEmojis.js';

export type DuelEquippedItem = InventoryItem & { definition: ItemDefinition };

export interface DuelCombatSummary {
  attackBonus: number;
  defenseBonus: number;
  healthBonus: number;
  critChanceBonus: number;
}

const SLOT_ORDER: readonly string[] = [
  'weapon',
  'offhand',
  'head',
  'armor',
  'gloves',
  'boots',
  'amulet',
  'ring1',
  'ring2',
];

const DISCORD_FIELD_MAX = 1024;

function resolveSlotKey(item: DuelEquippedItem): string {
  if (item.equipSlot && SLOT_ORDER.includes(item.equipSlot)) {
    return item.equipSlot;
  }
  const type = item.definition.type;
  if (type === 'ring') return 'ring1';
  if (SLOT_ORDER.includes(type)) return type;
  return 'accessory';
}

function getSlotOrderIndex(slotKey: string): number {
  const idx = SLOT_ORDER.indexOf(slotKey);
  return idx >= 0 ? idx : SLOT_ORDER.length;
}

function truncateFieldLines(lines: string[], maxLen: number = DISCORD_FIELD_MAX): string {
  const result: string[] = [];
  let totalLen = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const sep = result.length > 0 ? 1 : 0;
    const reserve = i < lines.length - 1 ? 2 : 0; // room for "\n…"
    if (totalLen + sep + line.length + reserve > maxLen) {
      result.push('…');
      break;
    }
    result.push(line);
    totalLen += sep + line.length;
  }
  return result.join('\n').slice(0, maxLen);
}

export function formatDuelFighterField(params: {
  locale: Locale;
  energyDeltaText: string;
  coinDeltaText?: string;
  power: number;
  combat: DuelCombatSummary;
  items: DuelEquippedItem[];
}): string {
  const { locale, energyDeltaText, coinDeltaText, power, combat, items } = params;

  const rewardLine = coinDeltaText
    ? `${energyDeltaText} ⚡ • ${coinDeltaText}`
    : `${energyDeltaText} ⚡`;

  const powerLine = `${getPowerEmojiString()} ${tRpg(locale, 'rpg.duel.powerLabel')}: **${Math.round(power).toLocaleString()}**`;
  const statLine = `\`ATK +${combat.attackBonus} • DEF +${combat.defenseBonus} • HP +${combat.healthBonus} • CRIT +${combat.critChanceBonus}%\``;

  const lines: string[] = [rewardLine, powerLine, statLine, ''];

  if (items.length === 0) {
    lines.push(`*${tRpg(locale, 'rpg.duel.noEquipment')}*`);
    return truncateFieldLines(lines);
  }

  const sorted = [...items].sort((a, b) => {
    const diff = getSlotOrderIndex(resolveSlotKey(a)) - getSlotOrderIndex(resolveSlotKey(b));
    if (diff !== 0) return diff;
    return a.definition.name.localeCompare(b.definition.name);
  });

  for (const eq of sorted) {
    const slotKey = resolveSlotKey(eq);
    const slotLabel = tRpg(locale, `rpg.duel.slot.${slotKey}`);
    const cleanName = stripLeadingEmoji(localizeRpgItemName(eq.definition.name, locale)).trim();
    const upgradeSuffix = (eq.upgradeLevel ?? 0) > 0 ? ` +${eq.upgradeLevel}` : '';
    lines.push(`**${slotLabel}:** ${cleanName}${upgradeSuffix}`);
  }

  return truncateFieldLines(lines);
}

export function buildDuelResultFields(params: {
  locale: Locale;
  currencyEmoji: string;
  winnerName: string;
  loserName: string;
  energyWon: number;
  energyLost: number;
  coinsWon: number;
  coinsLost: number;
  winnerPower: number;
  loserPower: number;
  winnerCombat: DuelCombatSummary;
  loserCombat: DuelCombatSummary;
  winnerItems: DuelEquippedItem[];
  loserItems: DuelEquippedItem[];
}): Array<{ name: string; value: string; inline: boolean }> {
  const {
    locale,
    currencyEmoji,
    winnerName,
    loserName,
    energyWon,
    energyLost,
    coinsWon,
    coinsLost,
    winnerPower,
    loserPower,
    winnerCombat,
    loserCombat,
    winnerItems,
    loserItems,
  } = params;

  return [
    {
      name: `🏆 ${winnerName}`,
      value: formatDuelFighterField({
        locale,
        energyDeltaText: `+${energyWon}`,
        coinDeltaText: coinsWon > 0 ? `+${coinsWon.toLocaleString()} ${currencyEmoji}` : undefined,
        power: winnerPower,
        combat: winnerCombat,
        items: winnerItems,
      }),
      inline: true,
    },
    {
      name: `💀 ${loserName}`,
      value: formatDuelFighterField({
        locale,
        energyDeltaText: `-${energyLost}`,
        coinDeltaText: coinsLost > 0 ? `-${coinsLost.toLocaleString()} ${currencyEmoji}` : undefined,
        power: loserPower,
        combat: loserCombat,
        items: loserItems,
      }),
      inline: true,
    },
  ];
}
