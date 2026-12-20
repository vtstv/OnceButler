// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Russian Checkers (8x8) Engine
// Licensed under MIT License

export type CheckerPiece = 'w' | 'W' | 'b' | 'B' | null;
export type CheckerColor = 'w' | 'b';

export interface CheckerPos {
  r: number;
  c: number;
}

export interface CheckerMove {
  from: CheckerPos;
  to: CheckerPos;
  capture: CheckerPos | null;
}

export interface CheckersState {
  board: CheckerPiece[][];
  turn: CheckerColor;
  whiteId: string;
  blackId: string;
  forcedPiece: CheckerPos | null;
  /** Enemy pieces captured during the current multi-jump chain; stay blocking until chain ends. */
  capturedInChain?: CheckerPos[];
  lastMove: { from: CheckerPos; to: CheckerPos } | null;
  quietMoves: number;
}

const DIRS: Array<[number, number]> = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

function pieceColor(p: CheckerPiece): CheckerColor | null {
  if (!p) return null;
  return p === 'w' || p === 'W' ? 'w' : 'b';
}

function isKing(p: CheckerPiece): boolean {
  return p === 'W' || p === 'B';
}

export function initCheckersState(whiteId: string, blackId: string): CheckersState {
  const board: CheckerPiece[][] = Array.from({ length: 8 }, () => Array<CheckerPiece>(8).fill(null));
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if ((r + c) % 2 !== 1) continue;
      if (r < 3) board[r][c] = 'b';
      else if (r > 4) board[r][c] = 'w';
    }
  }
  return {
    board,
    turn: 'w',
    whiteId,
    blackId,
    forcedPiece: null,
    capturedInChain: [],
    lastMove: null,
    quietMoves: 0,
  };
}

function isCapturedInChain(captured: CheckerPos[], r: number, c: number): boolean {
  return captured.some((p) => p.r === r && p.c === c);
}

function capturesForPiece(
  board: CheckerPiece[][],
  r: number,
  c: number,
  capturedInChain: CheckerPos[] = []
): CheckerMove[] {
  const p = board[r][c];
  const color = pieceColor(p);
  if (!p || !color) return [];
  const enemy: CheckerColor = color === 'w' ? 'b' : 'w';
  const moves: CheckerMove[] = [];

  if (!isKing(p)) {
    // Russian checkers: men capture forward AND backward, but cannot re-capture already captured pieces in the same chain
    for (const [dr, dc] of DIRS) {
      const mr = r + dr;
      const mc = c + dc;
      const lr = r + dr * 2;
      const lc = c + dc * 2;
      if (
        inBounds(lr, lc) &&
        !isCapturedInChain(capturedInChain, mr, mc) &&
        pieceColor(board[mr][mc]) === enemy &&
        board[lr][lc] === null
      ) {
        moves.push({ from: { r, c }, to: { r: lr, c: lc }, capture: { r: mr, c: mc } });
      }
    }
  } else {
    // Flying king captures any single enemy along diagonal and lands on any empty square after it.
    // Pieces captured earlier in the chain stay on the board blocking the diagonal and cannot be captured again.
    for (const [dr, dc] of DIRS) {
      let nr = r + dr;
      let nc = c + dc;
      let foundEnemy: CheckerPos | null = null;
      while (inBounds(nr, nc)) {
        const cell = board[nr][nc];
        if (!foundEnemy) {
          if (cell === null) {
            nr += dr;
            nc += dc;
            continue;
          }
          if (pieceColor(cell) === color || isCapturedInChain(capturedInChain, nr, nc)) break;
          foundEnemy = { r: nr, c: nc };
        } else {
          if (cell !== null) break;
          moves.push({ from: { r, c }, to: { r: nr, c: nc }, capture: foundEnemy });
        }
        nr += dr;
        nc += dc;
      }
    }
  }
  return moves;
}

function quietMovesForPiece(board: CheckerPiece[][], r: number, c: number): CheckerMove[] {
  const p = board[r][c];
  const color = pieceColor(p);
  if (!p || !color) return [];
  const moves: CheckerMove[] = [];

  if (!isKing(p)) {
    const forward = color === 'w' ? -1 : 1;
    for (const dc of [-1, 1]) {
      const nr = r + forward;
      const nc = c + dc;
      if (inBounds(nr, nc) && board[nr][nc] === null) {
        moves.push({ from: { r, c }, to: { r: nr, c: nc }, capture: null });
      }
    }
  } else {
    for (const [dr, dc] of DIRS) {
      let nr = r + dr;
      let nc = c + dc;
      while (inBounds(nr, nc) && board[nr][nc] === null) {
        moves.push({ from: { r, c }, to: { r: nr, c: nc }, capture: null });
        nr += dr;
        nc += dc;
      }
    }
  }
  return moves;
}

export function getLegalCheckersMoves(state: CheckersState): CheckerMove[] {
  const captured = state.capturedInChain ?? [];
  if (state.forcedPiece) {
    return capturesForPiece(state.board, state.forcedPiece.r, state.forcedPiece.c, captured);
  }
  const captures: CheckerMove[] = [];
  const quiets: CheckerMove[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (pieceColor(state.board[r][c]) !== state.turn) continue;
      captures.push(...capturesForPiece(state.board, r, c, captured));
      quiets.push(...quietMovesForPiece(state.board, r, c));
    }
  }
  return captures.length > 0 ? captures : quiets;
}

function countPieces(board: CheckerPiece[][]): { w: number; b: number } {
  let w = 0;
  let b = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const col = pieceColor(board[r][c]);
      if (col === 'w') w++;
      else if (col === 'b') b++;
    }
  }
  return { w, b };
}

export function applyCheckersMove(
  state: CheckersState,
  userId: string,
  from: CheckerPos,
  to: CheckerPos
): { ok: true; state: CheckersState; turnUserId: string; done: boolean; winnerId?: string } | { ok: false; error: string } {
  const expectedUserId = state.turn === 'w' ? state.whiteId : state.blackId;
  if (userId !== expectedUserId) return { ok: false, error: 'It is not your turn' };

  const legal = getLegalCheckersMoves(state);
  const move = legal.find(
    (m) => m.from.r === from.r && m.from.c === from.c && m.to.r === to.r && m.to.c === to.c
  );
  if (!move) {
    const mustCapture = legal.some((m) => m.capture !== null);
    return { ok: false, error: mustCapture ? 'You must capture when a capture is available' : 'Illegal move' };
  }

  const nextBoard = state.board.map((row) => [...row]);
  let piece = nextBoard[move.from.r][move.from.c]!;
  nextBoard[move.from.r][move.from.c] = null;

  // Keep captured piece on the board until the multi-jump chain finishes (Russian checkers rule).
  const nextCaptured: CheckerPos[] = move.capture
    ? [...(state.capturedInChain ?? []), move.capture]
    : [...(state.capturedInChain ?? [])];

  // Immediate promotion in Russian checkers
  const promoted = (piece === 'w' && move.to.r === 0) || (piece === 'b' && move.to.r === 7);
  if (promoted) piece = piece === 'w' ? 'W' : 'B';
  nextBoard[move.to.r][move.to.c] = piece;

  const nextQuiet = move.capture || !isKing(piece) ? 0 : state.quietMoves + 1;

  // Multi-jump continuation (even if just promoted!)
  if (move.capture) {
    const more = capturesForPiece(nextBoard, move.to.r, move.to.c, nextCaptured);
    if (more.length > 0) {
      const next: CheckersState = {
        ...state,
        board: nextBoard,
        forcedPiece: { r: move.to.r, c: move.to.c },
        capturedInChain: nextCaptured,
        lastMove: { from: move.from, to: move.to },
        quietMoves: 0,
      };
      return { ok: true, state: next, turnUserId: expectedUserId, done: false };
    }
  }

  // Chain finished: remove all captured pieces now.
  for (const pos of nextCaptured) {
    nextBoard[pos.r][pos.c] = null;
  }

  const nextTurn: CheckerColor = state.turn === 'w' ? 'b' : 'w';
  const nextTurnUserId = nextTurn === 'w' ? state.whiteId : state.blackId;
  const next: CheckersState = {
    ...state,
    board: nextBoard,
    turn: nextTurn,
    forcedPiece: null,
    capturedInChain: [],
    lastMove: { from: move.from, to: move.to },
    quietMoves: nextQuiet,
  };

  const counts = countPieces(nextBoard);
  if (counts.w === 0) return { ok: true, state: next, turnUserId: nextTurnUserId, done: true, winnerId: state.blackId };
  if (counts.b === 0) return { ok: true, state: next, turnUserId: nextTurnUserId, done: true, winnerId: state.whiteId };

  const oppLegal = getLegalCheckersMoves(next);
  if (oppLegal.length === 0) {
    return { ok: true, state: next, turnUserId: nextTurnUserId, done: true, winnerId: expectedUserId };
  }
  if (next.quietMoves >= 40) {
    return { ok: true, state: next, turnUserId: nextTurnUserId, done: true, winnerId: 'draw' };
  }

  return { ok: true, state: next, turnUserId: nextTurnUserId, done: false };
}

export function sanitizeCheckersView(state: CheckersState, viewerId: string) {
  const myColor: CheckerColor = viewerId === state.whiteId ? 'w' : 'b';
  const isMyTurn = state.turn === myColor;
  const counts = countPieces(state.board);
  return {
    board: state.board,
    turn: state.turn,
    myColor,
    isMyTurn,
    whiteCount: counts.w,
    blackCount: counts.b,
    forcedPiece: isMyTurn ? state.forcedPiece : null,
    capturedInChain: state.capturedInChain ?? [],
    lastMove: state.lastMove,
    legalMoves: isMyTurn ? getLegalCheckersMoves(state) : [],
    mustCapture: isMyTurn ? getLegalCheckersMoves(state).some((m) => m.capture !== null) : false,
  };
}
