// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - 1v1 Tavern Dice Poker Engine (Best of 3 rounds, 5 dice)
// Licensed under MIT License

import { randomInt } from '../utils/random.js';

export type DicePokerHandRank =
  | 'high_die'
  | 'pair'
  | 'two_pair'
  | 'three_of_a_kind'
  | 'low_straight'
  | 'high_straight'
  | 'full_house'
  | 'four_of_a_kind'
  | 'five_of_a_kind';

export interface DicePokerEval {
  rank: DicePokerHandRank;
  strength: number;
  tiebreak: number[];
}

export interface DicePokerPlayerRound {
  dice: number[];
  rollsLeft: number;
  locked: boolean;
}

export interface DicePokerRoundHistory {
  round: number;
  dice: Record<string, number[]>;
  ranks: Record<string, DicePokerHandRank>;
  winnerId: string | 'draw';
}

export interface DicePokerState {
  round: number;
  targetWins: number;
  maxRounds: number;
  scores: Record<string, number>;
  current: Record<string, DicePokerPlayerRound>;
  history: DicePokerRoundHistory[];
}

const MAX_ROLLS_PER_ROUND = 3; // 1 initial auto-roll + up to 2 rerolls

function rollFive(): number[] {
  return [randomInt(1, 6), randomInt(1, 6), randomInt(1, 6), randomInt(1, 6), randomInt(1, 6)];
}

export function evaluateDicePokerHand(dice: number[]): DicePokerEval {
  const counts = new Map<number, number>();
  for (const d of dice) counts.set(d, (counts.get(d) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : b[0] - a[0]));
  const freqs = groups.map((g) => g[1]);
  const tiebreak = groups.map((g) => g[0]);
  const sorted = [...dice].sort((a, b) => a - b).join(',');

  if (freqs[0] === 5) return { rank: 'five_of_a_kind', strength: 8, tiebreak };
  if (freqs[0] === 4) return { rank: 'four_of_a_kind', strength: 7, tiebreak };
  if (freqs[0] === 3 && freqs[1] === 2) return { rank: 'full_house', strength: 6, tiebreak };
  if (sorted === '2,3,4,5,6') return { rank: 'high_straight', strength: 5, tiebreak: [6] };
  if (sorted === '1,2,3,4,5') return { rank: 'low_straight', strength: 4, tiebreak: [5] };
  if (freqs[0] === 3) return { rank: 'three_of_a_kind', strength: 3, tiebreak };
  if (freqs[0] === 2 && freqs[1] === 2) return { rank: 'two_pair', strength: 2, tiebreak };
  if (freqs[0] === 2) return { rank: 'pair', strength: 1, tiebreak };
  return { rank: 'high_die', strength: 0, tiebreak };
}

export function compareDiceHands(a: DicePokerEval, b: DicePokerEval): number {
  if (a.strength !== b.strength) return a.strength > b.strength ? 1 : -1;
  const len = Math.max(a.tiebreak.length, b.tiebreak.length);
  for (let i = 0; i < len; i++) {
    const va = a.tiebreak[i] ?? 0;
    const vb = b.tiebreak[i] ?? 0;
    if (va !== vb) return va > vb ? 1 : -1;
  }
  return 0;
}

export function initDicePokerState(playerA: string, playerB: string): DicePokerState {
  return {
    round: 1,
    targetWins: 2,
    maxRounds: 5,
    scores: { [playerA]: 0, [playerB]: 0 },
    current: {
      [playerA]: { dice: rollFive(), rollsLeft: MAX_ROLLS_PER_ROUND - 1, locked: false },
      [playerB]: { dice: rollFive(), rollsLeft: MAX_ROLLS_PER_ROUND - 1, locked: false },
    },
    history: [],
  };
}

export function applyDicePokerAction(
  state: DicePokerState,
  userId: string,
  opponentId: string,
  action: { type: 'reroll'; hold: number[] } | { type: 'lock' }
): { ok: true; state: DicePokerState; done: boolean; winnerId?: string; roundResolved?: boolean } | { ok: false; error: string } {
  const me = state.current[userId];
  const opp = state.current[opponentId];
  if (!me || !opp) return { ok: false, error: 'Invalid player state' };
  if (me.locked) return { ok: false, error: 'You already locked your hand for this round' };

  const next: DicePokerState = {
    ...state,
    scores: { ...state.scores },
    current: {
      [userId]: { ...me, dice: [...me.dice] },
      [opponentId]: { ...opp, dice: [...opp.dice] },
    },
    history: [...state.history],
  };
  const myNext = next.current[userId];

  if (action.type === 'reroll') {
    if (myNext.rollsLeft <= 0) return { ok: false, error: 'No rerolls left this round' };
    const holdSet = new Set(action.hold.filter((i) => Number.isInteger(i) && i >= 0 && i < 5));
    if (holdSet.size === 5) return { ok: false, error: 'Unselect at least one die to reroll' };
    myNext.dice = myNext.dice.map((val, idx) => (holdSet.has(idx) ? val : randomInt(1, 6)));
    myNext.rollsLeft -= 1;
    if (myNext.rollsLeft <= 0) myNext.locked = true;
  } else {
    myNext.locked = true;
  }

  // Wait until opponent also locks in their hand
  if (!next.current[opponentId].locked) {
    return { ok: true, state: next, done: false, roundResolved: false };
  }

  // Resolve round
  const myEval = evaluateDicePokerHand(myNext.dice);
  const oppEval = evaluateDicePokerHand(next.current[opponentId].dice);
  const cmp = compareDiceHands(myEval, oppEval);
  const roundWinner: string | 'draw' = cmp > 0 ? userId : cmp < 0 ? opponentId : 'draw';

  if (roundWinner !== 'draw') {
    next.scores[roundWinner] = (next.scores[roundWinner] ?? 0) + 1;
  }

  next.history.push({
    round: next.round,
    dice: {
      [userId]: [...myNext.dice],
      [opponentId]: [...next.current[opponentId].dice],
    },
    ranks: {
      [userId]: myEval.rank,
      [opponentId]: oppEval.rank,
    },
    winnerId: roundWinner,
  });

  const sMe = next.scores[userId] ?? 0;
  const sOpp = next.scores[opponentId] ?? 0;
  if (sMe >= next.targetWins || sOpp >= next.targetWins || next.round >= next.maxRounds) {
    const matchWinner = sMe > sOpp ? userId : sOpp > sMe ? opponentId : 'draw';
    return { ok: true, state: next, done: true, winnerId: matchWinner, roundResolved: true };
  }

  // Start next round with fresh auto-roll
  next.round += 1;
  next.current[userId] = { dice: rollFive(), rollsLeft: MAX_ROLLS_PER_ROUND - 1, locked: false };
  next.current[opponentId] = { dice: rollFive(), rollsLeft: MAX_ROLLS_PER_ROUND - 1, locked: false };
  return { ok: true, state: next, done: false, roundResolved: true };
}

export function sanitizeDicePokerView(
  state: DicePokerState,
  viewerId: string,
  opponentId: string,
  revealOpponent: boolean
) {
  const me = state.current[viewerId];
  const opp = state.current[opponentId];
  const myEval = me ? evaluateDicePokerHand(me.dice) : null;
  const oppEval = opp && revealOpponent ? evaluateDicePokerHand(opp.dice) : null;
  return {
    round: state.round,
    targetWins: state.targetWins,
    maxRounds: state.maxRounds,
    myScore: state.scores[viewerId] ?? 0,
    opponentScore: state.scores[opponentId] ?? 0,
    myDice: me?.dice ?? [],
    myRank: myEval?.rank ?? 'high_die',
    myRollsLeft: me?.rollsLeft ?? 0,
    myLocked: Boolean(me?.locked),
    opponentLocked: Boolean(opp?.locked),
    opponentRollsLeft: opp?.rollsLeft ?? 0,
    opponentDice: revealOpponent ? (opp?.dice ?? []) : null,
    opponentRank: oppEval?.rank ?? null,
    history: state.history.map((h) => ({
      round: h.round,
      myDice: h.dice[viewerId] ?? [],
      opponentDice: h.dice[opponentId] ?? [],
      myRank: h.ranks[viewerId] ?? 'high_die',
      opponentRank: h.ranks[opponentId] ?? 'high_die',
      winnerId: h.winnerId,
    })),
  };
}
