// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Casino Types and Constants
// Licensed under MIT License

import { Locale } from '../../../utils/i18n.js';

export const CURRENCY_EMOJI = '🪙';
export const BET_PRESETS = [10, 50, 100, 500, 1000];

export interface GameSession {
  game: string;
  bet: number;
  choice?: string;
  target?: number;
  guildId: string;
  userId: string;
  locale: Locale;
}

export interface BlackjackGame {
  bet: number;
  playerCards: string[];
  dealerCards: string[];
  guildId: string;
  userId: string;
  locale: Locale;
}

export const gameSessions = new Map<string, GameSession>();
export const blackjackGames = new Map<string, BlackjackGame>();

export const SLOT_SYMBOLS = ['🍒', '🍋', '🍊', '🍇', '💎', '7️⃣', '🎰'];
export const SLOT_PAYOUTS: Record<string, number> = {
  '🍒': 2, '🍋': 3, '🍊': 4, '🍇': 5, '💎': 10, '7️⃣': 25, '🎰': 50,
};

export const RED_NUMBERS = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];
export const ROULETTE_PAYOUTS: Record<string, number> = {
  red: 2, black: 2, green: 36, odd: 2, even: 2, low: 2, high: 2,
};

export const CARD_VALUES: Record<string, number> = {
  'A': 11, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10, 'J': 10, 'Q': 10, 'K': 10,
};
export const CARD_SUITS = ['♠️', '♥️', '♦️', '♣️'];
export const CARD_RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

export function getDiceMultiplier(target: number): number {
  // ~5% house edge (95% RTP) for parity with roulette (97.3%)
  const odds: Record<number, number> = {
    2: 34.2, 3: 17.1, 4: 11.4, 5: 8.55, 6: 6.84, 7: 5.7,
    8: 6.84, 9: 8.55, 10: 11.4, 11: 17.1, 12: 34.2,
  };
  return odds[target] || 5.7;
}

export function getGameTitle(game: string): string {
  const titles: Record<string, string> = {
    coinflip: '🪙 Coinflip',
    slots: '🎰 Slot Machine',
    roulette: '🎡 Roulette',
    blackjack: '🃏 Blackjack',
    dice: '🎲 Dice',
  };
  return titles[game] || 'Casino Game';
}
