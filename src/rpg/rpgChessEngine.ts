// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Classic 1v1 Chess Engine (chess.js)
// Licensed under MIT License

import { Chess } from 'chess.js';

export interface ChessState {
  fen: string;
  whiteId: string;
  blackId: string;
  lastMove: { from: string; to: string } | null;
  moves: string[]; // SAN move list
  drawOfferBy: string | null;
}

export function initChessState(whiteId: string, blackId: string): ChessState {
  const c = new Chess();
  return {
    fen: c.fen(),
    whiteId,
    blackId,
    lastMove: null,
    moves: [],
    drawOfferBy: null,
  };
}

export function applyChessMove(
  state: ChessState,
  userId: string,
  from: string,
  to: string,
  promotion?: 'q' | 'r' | 'b' | 'n'
): { ok: true; state: ChessState; turnUserId: string; done: boolean; winnerId?: string } | { ok: false; error: string } {
  const chess = new Chess(state.fen);
  const turn = chess.turn();
  const expectedUserId = turn === 'w' ? state.whiteId : state.blackId;
  if (userId !== expectedUserId) return { ok: false, error: 'It is not your turn' };

  let played;
  try {
    played = chess.move({ from, to, promotion: promotion ?? 'q' });
  } catch {
    return { ok: false, error: 'Illegal chess move' };
  }
  if (!played) return { ok: false, error: 'Illegal chess move' };

  const next: ChessState = {
    ...state,
    fen: chess.fen(),
    lastMove: { from: played.from, to: played.to },
    moves: [...state.moves, played.san],
    drawOfferBy: null,
  };

  const nextTurnUserId = chess.turn() === 'w' ? state.whiteId : state.blackId;
  if (chess.isCheckmate()) {
    return { ok: true, state: next, turnUserId: nextTurnUserId, done: true, winnerId: expectedUserId };
  }
  if (chess.isDraw() || chess.isStalemate() || chess.isThreefoldRepetition() || chess.isInsufficientMaterial()) {
    return { ok: true, state: next, turnUserId: nextTurnUserId, done: true, winnerId: 'draw' };
  }
  return { ok: true, state: next, turnUserId: nextTurnUserId, done: false };
}

export function applyChessDrawAction(
  state: ChessState,
  userId: string,
  action: 'offer_draw' | 'accept_draw' | 'decline_draw'
): { ok: true; state: ChessState; done: boolean; winnerId?: string } | { ok: false; error: string } {
  if (userId !== state.whiteId && userId !== state.blackId) {
    return { ok: false, error: 'Not a participant' };
  }
  if (action === 'offer_draw') {
    if (state.drawOfferBy === userId) return { ok: false, error: 'Draw already offered' };
    return { ok: true, state: { ...state, drawOfferBy: userId }, done: false };
  }
  if (action === 'accept_draw') {
    if (!state.drawOfferBy || state.drawOfferBy === userId) {
      return { ok: false, error: 'No pending draw offer from opponent' };
    }
    return { ok: true, state: { ...state, drawOfferBy: null }, done: true, winnerId: 'draw' };
  }
  if (!state.drawOfferBy || state.drawOfferBy === userId) {
    return { ok: false, error: 'No pending draw offer to decline' };
  }
  return { ok: true, state: { ...state, drawOfferBy: null }, done: false };
}

export function sanitizeChessView(state: ChessState, viewerId: string) {
  const chess = new Chess(state.fen);
  const myColor: 'w' | 'b' = viewerId === state.whiteId ? 'w' : 'b';
  const turn = chess.turn();
  const isMyTurn = turn === myColor;
  const board = chess.board().map((row) =>
    row.map((sq) => (sq ? { type: sq.type, color: sq.color } : null))
  );
  const legalMoves = isMyTurn && !chess.isGameOver()
    ? chess.moves({ verbose: true }).map((m) => ({
        from: m.from,
        to: m.to,
        promotion: m.promotion ?? null,
      }))
    : [];

  return {
    fen: state.fen,
    board,
    turn,
    myColor,
    isMyTurn,
    inCheck: chess.inCheck(),
    isCheckmate: chess.isCheckmate(),
    isStalemate: chess.isStalemate(),
    isDraw: chess.isDraw(),
    lastMove: state.lastMove,
    recentMoves: state.moves.slice(-16),
    moveCount: state.moves.length,
    drawOfferBy: state.drawOfferBy,
    legalMoves,
  };
}
