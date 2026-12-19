// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Classic 10x10 Battleship (1v1) Engine
// Licensed under MIT License

import { randomInt } from '../utils/random.js';

export interface ShipCell {
  x: number;
  y: number;
}

export interface BattleshipShip {
  cells: ShipCell[];
}

export interface BattleshipState {
  fleets: Record<string, BattleshipShip[]>;
  ready: Record<string, boolean>;
  /** Shots fired BY key player AT opponent: "x,y" -> 'miss' | 'hit' | 'sunk' */
  shotsBy: Record<string, Record<string, 'miss' | 'hit' | 'sunk'>>;
  lastEvent: string;
}

export const BOARD_SIZE = 10;
export const REQUIRED_FLEET_SIZES = [4, 3, 3, 2, 2, 2, 1, 1, 1, 1];

const keyOf = (x: number, y: number) => `${x},${y}`;

export function validateFleet(ships: BattleshipShip[]): { ok: true } | { ok: false; error: string } {
  if (!Array.isArray(ships) || ships.length !== REQUIRED_FLEET_SIZES.length) {
    return { ok: false, error: 'Fleet must contain exactly 10 ships' };
  }

  const lengths: number[] = [];
  const shipIndexAt = new Map<string, number>();

  for (let i = 0; i < ships.length; i++) {
    const cells = ships[i]?.cells;
    if (!Array.isArray(cells) || cells.length < 1 || cells.length > 4) {
      return { ok: false, error: 'Invalid ship length' };
    }
    const xs = new Set<number>();
    const ys = new Set<number>();
    for (const c of cells) {
      if (!Number.isInteger(c.x) || !Number.isInteger(c.y) || c.x < 0 || c.x >= BOARD_SIZE || c.y < 0 || c.y >= BOARD_SIZE) {
        return { ok: false, error: 'Ship cell out of bounds' };
      }
      const k = keyOf(c.x, c.y);
      if (shipIndexAt.has(k)) return { ok: false, error: 'Overlapping ships' };
      shipIndexAt.set(k, i);
      xs.add(c.x);
      ys.add(c.y);
    }

    if (xs.size > 1 && ys.size > 1) return { ok: false, error: 'Ships must be straight lines' };
    const sorted = (xs.size > 1 ? [...xs] : [...ys]).sort((a, b) => a - b);
    for (let j = 1; j < sorted.length; j++) {
      if (sorted[j] !== sorted[j - 1] + 1) return { ok: false, error: 'Ship cells must be contiguous' };
    }
    lengths.push(cells.length);
  }

  // No-touching rule (including diagonals)
  for (let i = 0; i < ships.length; i++) {
    for (const c of ships[i].cells) {
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const nk = keyOf(c.x + dx, c.y + dy);
          const owner = shipIndexAt.get(nk);
          if (owner !== undefined && owner !== i) {
            return { ok: false, error: 'Ships cannot touch each other' };
          }
        }
      }
    }
  }

  const expected = [...REQUIRED_FLEET_SIZES].sort((a, b) => b - a);
  const actual = [...lengths].sort((a, b) => b - a);
  for (let i = 0; i < expected.length; i++) {
    if (expected[i] !== actual[i]) {
      return { ok: false, error: 'Fleet must be 1×4, 2×3, 3×2, 4×1' };
    }
  }

  return { ok: true };
}

export function generateRandomFleet(): BattleshipShip[] {
  for (let attempt = 0; attempt < 50; attempt++) {
    const blocked = new Set<string>();
    const ships: BattleshipShip[] = [];
    let ok = true;

    for (const size of REQUIRED_FLEET_SIZES) {
      let placed = false;
      for (let tries = 0; tries < 200; tries++) {
        const horiz = randomInt(0, 1) === 0;
        const maxX = horiz ? BOARD_SIZE - size : BOARD_SIZE - 1;
        const maxY = horiz ? BOARD_SIZE - 1 : BOARD_SIZE - size;
        const sx = randomInt(0, maxX);
        const sy = randomInt(0, maxY);
        const cells: ShipCell[] = [];
        let collides = false;
        for (let k = 0; k < size; k++) {
          const cx = horiz ? sx + k : sx;
          const cy = horiz ? sy : sy + k;
          if (blocked.has(keyOf(cx, cy))) {
            collides = true;
            break;
          }
          cells.push({ x: cx, y: cy });
        }
        if (collides) continue;
        ships.push({ cells });
        for (const c of cells) {
          for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
              blocked.add(keyOf(c.x + dx, c.y + dy));
            }
          }
        }
        placed = true;
        break;
      }
      if (!placed) {
        ok = false;
        break;
      }
    }
    if (ok && ships.length === REQUIRED_FLEET_SIZES.length) return ships;
  }
  // Fallback guaranteed valid layout
  return [
    { cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }] },
    { cells: [{ x: 5, y: 0 }, { x: 6, y: 0 }, { x: 7, y: 0 }] },
    { cells: [{ x: 0, y: 2 }, { x: 1, y: 2 }, { x: 2, y: 2 }] },
    { cells: [{ x: 4, y: 2 }, { x: 5, y: 2 }] },
    { cells: [{ x: 7, y: 2 }, { x: 8, y: 2 }] },
    { cells: [{ x: 0, y: 4 }, { x: 1, y: 4 }] },
    { cells: [{ x: 3, y: 4 }] },
    { cells: [{ x: 5, y: 4 }] },
    { cells: [{ x: 7, y: 4 }] },
    { cells: [{ x: 9, y: 4 }] },
  ];
}

export function initBattleshipState(playerA: string, playerB: string): BattleshipState {
  return {
    fleets: { [playerA]: [], [playerB]: [] },
    ready: { [playerA]: false, [playerB]: false },
    shotsBy: { [playerA]: {}, [playerB]: {} },
    lastEvent: 'setup',
  };
}

export function countRemainingShips(ships: BattleshipShip[], shotsAgainst: Record<string, 'miss' | 'hit' | 'sunk'>): number {
  let alive = 0;
  for (const ship of ships) {
    if (ship.cells.some((c) => !shotsAgainst[keyOf(c.x, c.y)] || shotsAgainst[keyOf(c.x, c.y)] === 'miss')) {
      alive++;
    }
  }
  return alive;
}

export function applyBattleshipPlaceFleet(
  state: BattleshipState,
  userId: string,
  ships: BattleshipShip[] | null,
  randomize: boolean,
  challengerId: string,
  opponentId: string
): { ok: true; state: BattleshipState; allReady: boolean; turnUserId: string | null } | { ok: false; error: string } {
  if (state.ready[userId]) return { ok: false, error: 'Fleet is already locked in' };
  const fleet = randomize ? generateRandomFleet() : (ships ?? []);
  const check = validateFleet(fleet);
  if (!check.ok) return { ok: false, error: check.error };

  state.fleets[userId] = fleet;
  state.ready[userId] = true;
  const allReady = Boolean(state.ready[challengerId] && state.ready[opponentId]);
  state.lastEvent = allReady ? 'battle_started' : 'fleet_ready';
  return { ok: true, state, allReady, turnUserId: allReady ? challengerId : null };
}

export function applyBattleshipShot(
  state: BattleshipState,
  shooterId: string,
  opponentId: string,
  x: number,
  y: number
): { ok: true; state: BattleshipState; result: 'miss' | 'hit' | 'sunk'; turnUserId: string; done: boolean; winnerId: string | null } | { ok: false; error: string } {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x >= BOARD_SIZE || y < 0 || y >= BOARD_SIZE) {
    return { ok: false, error: 'Invalid coordinates' };
  }
  const shots = state.shotsBy[shooterId] ?? (state.shotsBy[shooterId] = {});
  const k = keyOf(x, y);
  if (shots[k]) return { ok: false, error: 'Already fired at this cell' };

  const enemyFleet = state.fleets[opponentId] ?? [];
  const hitShip = enemyFleet.find((s) => s.cells.some((c) => c.x === x && c.y === y));

  if (!hitShip) {
    shots[k] = 'miss';
    state.lastEvent = `miss:${x},${y}`;
    return { ok: true, state, result: 'miss', turnUserId: opponentId, done: false, winnerId: null };
  }

  shots[k] = 'hit';
  const sunk = hitShip.cells.every((c) => shots[keyOf(c.x, c.y)] === 'hit' || shots[keyOf(c.x, c.y)] === 'sunk');
  if (sunk) {
    for (const c of hitShip.cells) {
      shots[keyOf(c.x, c.y)] = 'sunk';
      // Mark surrounding halo cells as miss automatically for crisp UX
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const nx = c.x + dx;
          const ny = c.y + dy;
          if (nx < 0 || nx >= BOARD_SIZE || ny < 0 || ny >= BOARD_SIZE) continue;
          const nk = keyOf(nx, ny);
          if (!shots[nk]) shots[nk] = 'miss';
        }
      }
    }
    state.lastEvent = `sunk:${hitShip.cells.length}`;
  } else {
    state.lastEvent = `hit:${x},${y}`;
  }

  const remaining = countRemainingShips(enemyFleet, shots);
  const done = remaining === 0;
  return {
    ok: true,
    state,
    result: sunk ? 'sunk' : 'hit',
    turnUserId: shooterId, // Keeps turn on hit/sunk!
    done,
    winnerId: done ? shooterId : null,
  };
}

export function sanitizeBattleshipView(
  state: BattleshipState,
  viewerId: string,
  opponentId: string,
  isCompleted: boolean
) {
  const myFleet = state.fleets[viewerId] ?? [];
  const enemyFleet = state.fleets[opponentId] ?? [];
  const myShots = state.shotsBy[viewerId] ?? {};
  const enemyShots = state.shotsBy[opponentId] ?? {};

  return {
    myFleet,
    myReady: Boolean(state.ready[viewerId]),
    enemyReady: Boolean(state.ready[opponentId]),
    myShots,
    enemyShots,
    enemyFleetRevealed: isCompleted ? enemyFleet : null,
    myRemainingShips: state.ready[viewerId] ? countRemainingShips(myFleet, enemyShots) : REQUIRED_FLEET_SIZES.length,
    enemyRemainingShips: state.ready[opponentId] ? countRemainingShips(enemyFleet, myShots) : REQUIRED_FLEET_SIZES.length,
    lastEvent: state.lastEvent,
  };
}
