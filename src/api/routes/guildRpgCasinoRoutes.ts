// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Web RPG Extended Casino Routes (Roulette, Dice, Blackjack)
// Licensed under MIT License

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { addBalance, logTransaction, removeBalance } from '../../database/repositories/economyRepo.js';
import type { GuildSettings } from '../../database/repositories/settingsRepo.js';
import {
  CARD_RANKS,
  CARD_SUITS,
  CARD_VALUES,
  RED_NUMBERS,
  ROULETTE_PAYOUTS,
  getDiceMultiplier,
} from '../../bot/commands/casino/types.js';
import { checkWalletAchievements } from '../../rpg/rpgAchievements.js';
import { incrementQuestProgress } from '../../rpg/rpgQuestsService.js';
import { randomInt } from '../../utils/random.js';
import { sendError, sendOk } from '../utils/httpHelpers.js';

const rouletteSchema = z.object({
  bet: z.number().int().positive().max(1_000_000),
  choice: z.enum(['red', 'black', 'green', 'odd', 'even', 'low', 'high']),
});

const diceSchema = z.object({
  bet: z.number().int().positive().max(1_000_000),
  target: z.number().int().min(2).max(12),
});

const bjStartSchema = z.object({
  bet: z.number().int().positive().max(1_000_000),
});

const bjActionSchema = z.object({
  action: z.enum(['hit', 'stand']),
});

interface WebBlackjackSession {
  bet: number;
  playerCards: string[];
  dealerCards: string[];
  createdAt: number;
}

// Bounded TTL map to stay well within the 256 MB RAM budget
const bjSessions = new Map<string, WebBlackjackSession>();
const BJ_TTL_MS = 5 * 60 * 1000;
const BJ_MAX_SESSIONS = 500;

function cleanupBjSessions(now = Date.now()): void {
  for (const [k, s] of bjSessions) {
    if (now - s.createdAt > BJ_TTL_MS) bjSessions.delete(k);
  }
  while (bjSessions.size >= BJ_MAX_SESSIONS) {
    const oldestKey = bjSessions.keys().next().value;
    if (!oldestKey) break;
    bjSessions.delete(oldestKey);
  }
}

function drawCard(): string {
  const rank = CARD_RANKS[randomInt(0, CARD_RANKS.length - 1)];
  const suit = CARD_SUITS[randomInt(0, CARD_SUITS.length - 1)];
  return `${rank}${suit}`;
}

function handValue(cards: string[]): number {
  let sum = 0;
  let aces = 0;
  for (const card of cards) {
    const rank = card.replace(/[^\dAJQK]/g, '');
    if (rank === 'A') aces++;
    sum += CARD_VALUES[rank] ?? 0;
  }
  while (sum > 21 && aces > 0) {
    sum -= 10;
    aces--;
  }
  return sum;
}

export function registerWebRpgCasinoRoutes(
  app: FastifyInstance,
  base: string,
  guard: any,
  getContext: (req: FastifyRequest) => { guildId: string; userId: string; settings: GuildSettings }
): void {
  app.post(`${base}/casino/roulette`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.enableEconomy || !settings.economyEnableCasino) {
      return sendError(reply, 403, 'MODULE_DISABLED', 'Casino disabled');
    }
    const parsed = rouletteSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid roulette bet');
    const { bet, choice } = parsed.data;
    if (!removeBalance(guildId, userId, bet)) {
      return sendError(reply, 409, 'INSUFFICIENT_CASH', 'Not enough cash coins (casino uses wallet cash only)');
    }

    const number = randomInt(0, 36);
    const color: 'green' | 'red' | 'black' =
      number === 0 ? 'green' : RED_NUMBERS.includes(number) ? 'red' : 'black';

    let won = false;
    switch (choice) {
      case 'red':
        won = color === 'red';
        break;
      case 'black':
        won = color === 'black';
        break;
      case 'green':
        won = number === 0;
        break;
      case 'odd':
        won = number > 0 && number % 2 === 1;
        break;
      case 'even':
        won = number > 0 && number % 2 === 0;
        break;
      case 'low':
        won = number >= 1 && number <= 18;
        break;
      case 'high':
        won = number >= 19 && number <= 36;
        break;
    }

    const mult = won ? ROULETTE_PAYOUTS[choice] ?? 2 : 0;
    const payout = won ? Math.round(bet * mult) : 0;
    const net = payout - bet;
    if (won) addBalance(guildId, userId, payout);

    logTransaction(guildId, userId, 'gamble', net, `Roulette ${number} (${color}/${choice})`);
    incrementQuestProgress(guildId, userId, 'casino', 1, settings);
    checkWalletAchievements(guildId, userId);

    return sendOk(reply, { won, number, color, choice, mult, bet, payout, net });
  });

  app.post(`${base}/casino/dice`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.enableEconomy || !settings.economyEnableCasino) {
      return sendError(reply, 403, 'MODULE_DISABLED', 'Casino disabled');
    }
    const parsed = diceSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid dice bet');
    const { bet, target } = parsed.data;
    if (!removeBalance(guildId, userId, bet)) {
      return sendError(reply, 409, 'INSUFFICIENT_CASH', 'Not enough cash coins (casino uses wallet cash only)');
    }

    const die1 = randomInt(1, 6);
    const die2 = randomInt(1, 6);
    const sum = die1 + die2;
    const won = sum === target;
    const mult = won ? getDiceMultiplier(target) : 0;
    const payout = won ? Math.round(bet * mult) : 0;
    const net = payout - bet;
    if (won) addBalance(guildId, userId, payout);

    logTransaction(guildId, userId, 'gamble', net, `Dice ${die1}+${die2}=${sum} (target ${target})`);
    incrementQuestProgress(guildId, userId, 'casino', 1, settings);
    checkWalletAchievements(guildId, userId);

    return sendOk(reply, { won, die1, die2, sum, target, mult, bet, payout, net });
  });

  app.post(`${base}/casino/blackjack/start`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.enableEconomy || !settings.economyEnableCasino) {
      return sendError(reply, 403, 'MODULE_DISABLED', 'Casino disabled');
    }
    const parsed = bjStartSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid blackjack bet');
    const { bet } = parsed.data;

    cleanupBjSessions();
    const key = `${guildId}:${userId}`;
    if (bjSessions.has(key)) {
      return sendError(reply, 409, 'GAME_IN_PROGRESS', 'Finish current blackjack hand first');
    }
    if (!removeBalance(guildId, userId, bet)) {
      return sendError(reply, 409, 'INSUFFICIENT_CASH', 'Not enough cash coins (casino uses wallet cash only)');
    }

    const playerCards = [drawCard(), drawCard()];
    const dealerCards = [drawCard(), drawCard()];
    const pVal = handValue(playerCards);
    const dVal = handValue(dealerCards);

    if (pVal === 21) {
      const push = dVal === 21;
      const payout = push ? bet : Math.round(bet * 2.5);
      const net = payout - bet;
      addBalance(guildId, userId, payout);
      logTransaction(guildId, userId, 'gamble', net, `Blackjack ${pVal} vs ${dVal} (${push ? 'push' : 'blackjack'})`);
      incrementQuestProgress(guildId, userId, 'casino', 1, settings);
      checkWalletAchievements(guildId, userId);
      return sendOk(reply, {
        status: push ? 'push' : 'blackjack',
        playerCards,
        dealerCards,
        playerValue: pVal,
        dealerValue: dVal,
        bet,
        payout,
        net,
      });
    }

    bjSessions.set(key, { bet, playerCards, dealerCards, createdAt: Date.now() });
    return sendOk(reply, {
      status: 'playing',
      playerCards,
      dealerCards: [dealerCards[0], '🂠'],
      playerValue: pVal,
      dealerValue: handValue([dealerCards[0]]),
      bet,
      payout: 0,
      net: 0,
    });
  });

  app.post(`${base}/casino/blackjack/action`, { preHandler: guard }, async (request, reply) => {
    const { guildId, userId, settings } = getContext(request);
    if (!settings.enableEconomy || !settings.economyEnableCasino) {
      return sendError(reply, 403, 'MODULE_DISABLED', 'Casino disabled');
    }
    const parsed = bjActionSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid action');

    const key = `${guildId}:${userId}`;
    const session = bjSessions.get(key);
    if (!session) return sendError(reply, 409, 'NO_ACTIVE_GAME', 'No active blackjack hand');

    if (parsed.data.action === 'hit') {
      session.playerCards.push(drawCard());
      const pVal = handValue(session.playerCards);
      if (pVal > 21) {
        bjSessions.delete(key);
        const dVal = handValue(session.dealerCards);
        logTransaction(guildId, userId, 'gamble', -session.bet, `Blackjack ${pVal} vs ${dVal} (bust)`);
        incrementQuestProgress(guildId, userId, 'casino', 1, settings);
        checkWalletAchievements(guildId, userId);
        return sendOk(reply, {
          status: 'bust',
          playerCards: session.playerCards,
          dealerCards: session.dealerCards,
          playerValue: pVal,
          dealerValue: dVal,
          bet: session.bet,
          payout: 0,
          net: -session.bet,
        });
      }
      return sendOk(reply, {
        status: 'playing',
        playerCards: session.playerCards,
        dealerCards: [session.dealerCards[0], '🂠'],
        playerValue: pVal,
        dealerValue: handValue([session.dealerCards[0]]),
        bet: session.bet,
        payout: 0,
        net: 0,
      });
    }

    // Stand: dealer draws to 17
    bjSessions.delete(key);
    while (handValue(session.dealerCards) < 17) {
      session.dealerCards.push(drawCard());
    }
    const pVal = handValue(session.playerCards);
    const dVal = handValue(session.dealerCards);

    let status: 'win' | 'loss' | 'push' = 'loss';
    let payout = 0;
    if (dVal > 21 || pVal > dVal) {
      status = 'win';
      payout = session.bet * 2;
    } else if (pVal === dVal) {
      status = 'push';
      payout = session.bet;
    }
    if (payout > 0) addBalance(guildId, userId, payout);
    const net = payout - session.bet;

    logTransaction(guildId, userId, 'gamble', net, `Blackjack ${pVal} vs ${dVal} (${status})`);
    incrementQuestProgress(guildId, userId, 'casino', 1, settings);
    checkWalletAchievements(guildId, userId);

    return sendOk(reply, {
      status,
      playerCards: session.playerCards,
      dealerCards: session.dealerCards,
      playerValue: pVal,
      dealerValue: dVal,
      bet: session.bet,
      payout,
      net,
    });
  });
}
