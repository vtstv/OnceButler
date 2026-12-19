// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Classic 36-Card Podkidnoy Durak (1v1) Engine
// Licensed under MIT License

import { randomInt } from '../utils/random.js';

export type DurakSuit = 'S' | 'H' | 'D' | 'C';
export type DurakRank = '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K' | 'A';

export interface DurakCard {
  rank: DurakRank;
  suit: DurakSuit;
}

export interface DurakTablePair {
  attack: DurakCard;
  defense: DurakCard | null;
}

export interface DurakState {
  deck: DurakCard[];
  trumpSuit: DurakSuit;
  trumpCard: DurakCard | null;
  hands: Record<string, DurakCard[]>;
  table: DurakTablePair[];
  attackerId: string;
  defenderId: string;
  discardCount: number;
  lastEvent: string;
}

export type DurakAction =
  | { type: 'attack'; card: DurakCard }
  | { type: 'defend'; attackIndex: number; card: DurakCard }
  | { type: 'take' }
  | { type: 'bito' };

export const DURAK_SUITS: DurakSuit[] = ['S', 'H', 'D', 'C'];
export const DURAK_RANKS: DurakRank[] = ['6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const RANK_POWER: Record<DurakRank, number> = {
  '6': 6, '7': 7, '8': 8, '9': 9, '10': 10, J: 11, Q: 12, K: 13, A: 14,
};

function cardEq(a: DurakCard, b: DurakCard): boolean {
  return a.rank === b.rank && a.suit === b.suit;
}

function buildShuffledDeck(): DurakCard[] {
  const deck: DurakCard[] = [];
  for (const suit of DURAK_SUITS) {
    for (const rank of DURAK_RANKS) deck.push({ rank, suit });
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(0, i);
    const tmp = deck[i];
    deck[i] = deck[j];
    deck[j] = tmp;
  }
  return deck;
}

export function sortDurakHand(hand: DurakCard[], trumpSuit: DurakSuit): DurakCard[] {
  return [...hand].sort((a, b) => {
    const aT = a.suit === trumpSuit ? 1 : 0;
    const bT = b.suit === trumpSuit ? 1 : 0;
    if (aT !== bT) return aT - bT;
    if (a.suit !== b.suit) return DURAK_SUITS.indexOf(a.suit) - DURAK_SUITS.indexOf(b.suit);
    return RANK_POWER[a.rank] - RANK_POWER[b.rank];
  });
}

export function canBeatCard(attack: DurakCard, defense: DurakCard, trumpSuit: DurakSuit): boolean {
  if (defense.suit === attack.suit) {
    return RANK_POWER[defense.rank] > RANK_POWER[attack.rank];
  }
  return defense.suit === trumpSuit && attack.suit !== trumpSuit;
}

export function initDurakState(playerA: string, playerB: string): { state: DurakState; turnUserId: string } {
  const deck = buildShuffledDeck();
  const handA = deck.splice(0, 6);
  const handB = deck.splice(0, 6);
  // Bottom card is trump
  const trumpCard = deck[deck.length - 1];
  const trumpSuit = trumpCard.suit;

  const lowestTrump = (hand: DurakCard[]) => {
    const trumps = hand.filter((c) => c.suit === trumpSuit);
    if (trumps.length === 0) return 99;
    return Math.min(...trumps.map((c) => RANK_POWER[c.rank]));
  };
  const lowA = lowestTrump(handA);
  const lowB = lowestTrump(handB);
  const attackerId = lowB < lowA ? playerB : playerA;
  const defenderId = attackerId === playerA ? playerB : playerA;

  return {
    state: {
      deck,
      trumpSuit,
      trumpCard,
      hands: {
        [playerA]: sortDurakHand(handA, trumpSuit),
        [playerB]: sortDurakHand(handB, trumpSuit),
      },
      table: [],
      attackerId,
      defenderId,
      discardCount: 0,
      lastEvent: 'started',
    },
    turnUserId: attackerId,
  };
}

function refillHands(state: DurakState): void {
  for (const pid of [state.attackerId, state.defenderId]) {
    const hand = state.hands[pid];
    while (hand.length < 6 && state.deck.length > 0) {
      const card = state.deck.shift()!;
      hand.push(card);
    }
    state.hands[pid] = sortDurakHand(hand, state.trumpSuit);
  }
  if (state.deck.length === 0) state.trumpCard = null;
}

function checkDurakWinner(state: DurakState): { done: boolean; winnerId: string | null } {
  if (state.deck.length > 0) return { done: false, winnerId: null };
  const aLeft = state.hands[state.attackerId].length;
  const dLeft = state.hands[state.defenderId].length;
  if (aLeft === 0 && dLeft === 0) return { done: true, winnerId: 'draw' };
  if (aLeft === 0) return { done: true, winnerId: state.attackerId };
  if (dLeft === 0) return { done: true, winnerId: state.defenderId };
  return { done: false, winnerId: null };
}

export function applyDurakAction(
  state: DurakState,
  userId: string,
  action: DurakAction
): { ok: true; state: DurakState; turnUserId: string; done: boolean; winnerId: string | null } | { ok: false; error: string } {
  const hand = state.hands[userId];
  if (!hand) return { ok: false, error: 'Not a participant' };

  const undefended = state.table.filter((p) => !p.defense).length;

  if (action.type === 'attack') {
    if (userId !== state.attackerId) return { ok: false, error: 'Only attacker can throw cards' };
    const idx = hand.findIndex((c) => cardEq(c, action.card));
    if (idx === -1) return { ok: false, error: 'Card not in hand' };

    const defHand = state.hands[state.defenderId];
    if (state.table.length >= 6) return { ok: false, error: 'Max 6 cards per bout' };
    if (undefended >= defHand.length) return { ok: false, error: 'Defender has no more cards to beat with' };

    if (state.table.length > 0) {
      const ranksOnTable = new Set<DurakRank>();
      for (const pair of state.table) {
        ranksOnTable.add(pair.attack.rank);
        if (pair.defense) ranksOnTable.add(pair.defense.rank);
      }
      if (!ranksOnTable.has(action.card.rank)) {
        return { ok: false, error: 'Rank must match a card on the table' };
      }
    }

    const [played] = hand.splice(idx, 1);
    state.table.push({ attack: played, defense: null });
    state.lastEvent = `attack:${played.rank}${played.suit}`;

    const win = checkDurakWinner(state);
    return {
      ok: true,
      state,
      turnUserId: state.defenderId,
      done: win.done,
      winnerId: win.winnerId,
    };
  }

  if (action.type === 'defend') {
    if (userId !== state.defenderId) return { ok: false, error: 'Only defender can beat cards' };
    const pair = state.table[action.attackIndex];
    if (!pair || pair.defense) return { ok: false, error: 'Invalid target card' };
    const idx = hand.findIndex((c) => cardEq(c, action.card));
    if (idx === -1) return { ok: false, error: 'Card not in hand' };
    if (!canBeatCard(pair.attack, action.card, state.trumpSuit)) {
      return { ok: false, error: 'Card cannot beat that attack card' };
    }

    const [played] = hand.splice(idx, 1);
    pair.defense = played;
    state.lastEvent = `defend:${played.rank}${played.suit}`;

    const stillOpen = state.table.some((p) => !p.defense);
    const win = checkDurakWinner(state);
    return {
      ok: true,
      state,
      turnUserId: stillOpen ? state.defenderId : state.attackerId,
      done: win.done,
      winnerId: win.winnerId,
    };
  }

  if (action.type === 'take') {
    if (userId !== state.defenderId) return { ok: false, error: 'Only defender can take' };
    if (state.table.length === 0) return { ok: false, error: 'Table is empty' };
    for (const pair of state.table) {
      hand.push(pair.attack);
      if (pair.defense) hand.push(pair.defense);
    }
    state.table = [];
    refillHands(state);
    state.lastEvent = 'take';

    const win = checkDurakWinner(state);
    return {
      ok: true,
      state,
      turnUserId: state.attackerId, // Attacker keeps turn!
      done: win.done,
      winnerId: win.winnerId,
    };
  }

  if (action.type === 'bito') {
    if (userId !== state.attackerId) return { ok: false, error: 'Only attacker can pass (bito)' };
    if (state.table.length === 0 || state.table.some((p) => !p.defense)) {
      return { ok: false, error: 'All attacks must be defended first' };
    }
    state.discardCount += state.table.reduce((n, p) => n + 1 + (p.defense ? 1 : 0), 0);
    state.table = [];
    refillHands(state);

    const prevAttacker = state.attackerId;
    state.attackerId = state.defenderId;
    state.defenderId = prevAttacker;
    state.lastEvent = 'bito';

    const win = checkDurakWinner(state);
    return {
      ok: true,
      state,
      turnUserId: state.attackerId,
      done: win.done,
      winnerId: win.winnerId,
    };
  }

  return { ok: false, error: 'Unknown action' };
}

export function sanitizeDurakView(state: DurakState, viewerId: string, opponentId: string) {
  return {
    myHand: sortDurakHand(state.hands[viewerId] ?? [], state.trumpSuit),
    opponentCardCount: (state.hands[opponentId] ?? []).length,
    deckCount: state.deck.length,
    trumpSuit: state.trumpSuit,
    trumpCard: state.deck.length > 0 ? state.trumpCard : null,
    table: state.table,
    attackerId: state.attackerId,
    defenderId: state.defenderId,
    isAttacker: viewerId === state.attackerId,
    isDefender: viewerId === state.defenderId,
    discardCount: state.discardCount,
    lastEvent: state.lastEvent,
  };
}
