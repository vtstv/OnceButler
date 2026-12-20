// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Multiplayer Casino Games Repository (Durak & Battleship)
// Licensed under MIT License

import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, TextChannel, type ButtonInteraction, type Client } from 'discord.js';
import { getDb } from '../database/db.js';
import { addBalance, getWallet, logTransaction, removeBalance } from '../database/repositories/economyRepo.js';
import { getGuildSettings, type GuildSettings } from '../database/repositories/settingsRepo.js';
import {
  applyBattleshipPlaceFleet,
  applyBattleshipShot,
  initBattleshipState,
  sanitizeBattleshipView,
  type BattleshipShip,
  type BattleshipState,
} from './rpgBattleshipEngine.js';
import {
  applyDurakAction,
  initDurakState,
  sanitizeDurakView,
  type DurakAction,
  type DurakState,
} from './rpgDurakEngine.js';
import {
  applyDicePokerAction,
  initDicePokerState,
  sanitizeDicePokerView,
  type DicePokerState,
} from './rpgDicePokerEngine.js';
import {
  applyCheckersMove,
  initCheckersState,
  sanitizeCheckersView,
  type CheckerPos,
  type CheckersState,
} from './rpgCheckersEngine.js';
import {
  applyChessDrawAction,
  applyChessMove,
  initChessState,
  sanitizeChessView,
  type ChessState,
} from './rpgChessEngine.js';
import { getCurrencyEmoji, resolveEconomyLocale, tRpg } from './rpgFormat.js';
import { incrementQuestProgress } from './rpgQuestsService.js';

export type MpGameType = 'durak' | 'battleship' | 'dice_poker' | 'checkers' | 'chess';
export type MpGameStatus = 'pending' | 'setup' | 'active' | 'completed' | 'declined' | 'cancelled' | 'expired';

function getMpGameLabelKey(gameType: MpGameType): string {
  return `rpg.mp.${gameType}`;
}

export interface MpGameRow {
  id: number;
  guildId: string;
  gameType: MpGameType;
  challengerId: string;
  opponentId: string;
  betCoins: number;
  status: MpGameStatus;
  turnUserId: string | null;
  winnerId: string | null;
  stateJson: string;
  discordChannelId: string | null;
  discordMessageId: string | null;
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
}

const PENDING_TTL_MS = 15 * 60 * 1000;
const ACTIVE_TTL_MS = 24 * 60 * 60 * 1000;

function mapRow(r: any): MpGameRow {
  return {
    id: r.id,
    guildId: r.guild_id,
    gameType: r.game_type as MpGameType,
    challengerId: r.challenger_id,
    opponentId: r.opponent_id,
    betCoins: r.bet_coins ?? 0,
    status: r.status as MpGameStatus,
    turnUserId: r.turn_user_id ?? null,
    winnerId: r.winner_id ?? null,
    stateJson: r.state_json || '{}',
    discordChannelId: r.discord_channel_id ?? null,
    discordMessageId: r.discord_message_id ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    expiresAt: r.expires_at,
  };
}

export function expireDueMpGames(guildId: string, nowMs = Date.now()): MpGameRow[] {
  const db = getDb();
  const expiredRows: MpGameRow[] = [];
  const tx = db.transaction(() => {
    const expired = db.prepare(`
      SELECT * FROM rpg_mp_games
      WHERE guild_id = ? AND status IN ('pending', 'setup', 'active') AND expires_at <= ?
    `).all(guildId, nowMs) as any[];

    for (const raw of expired) {
      const g = mapRow(raw);
      db.prepare(`UPDATE rpg_mp_games SET status = 'expired', updated_at = ? WHERE id = ?`).run(nowMs, g.id);
      if (g.betCoins > 0) {
        if (g.status === 'pending') {
          addBalance(guildId, g.challengerId, g.betCoins);
          logTransaction(guildId, g.challengerId, 'gamble', g.betCoins, `${g.gameType} #${g.id} expired refund`);
        } else {
          addBalance(guildId, g.challengerId, g.betCoins);
          addBalance(guildId, g.opponentId, g.betCoins);
          logTransaction(guildId, g.challengerId, 'gamble', g.betCoins, `${g.gameType} #${g.id} expired refund`);
          logTransaction(guildId, g.opponentId, 'gamble', g.betCoins, `${g.gameType} #${g.id} expired refund`);
        }
      }
      expiredRows.push({ ...g, status: 'expired', updatedAt: nowMs });
    }
  });
  tx();
  return expiredRows;
}

export function listPendingMpGamesForUser(guildId: string, userId: string, limit = 10): MpGameRow[] {
  const rows = getDb().prepare(`
    SELECT * FROM rpg_mp_games
    WHERE guild_id = ? AND status = 'pending' AND (challenger_id = ? OR opponent_id = ?)
    ORDER BY created_at DESC
    LIMIT ?
  `).all(guildId, userId, userId, Math.min(20, Math.max(1, limit))) as any[];
  return rows.map(mapRow);
}

export function getMpGameById(id: number): MpGameRow | null {
  const r = getDb().prepare(`SELECT * FROM rpg_mp_games WHERE id = ?`).get(id);
  return r ? mapRow(r) : null;
}

export function listPlayerMpGames(guildId: string, userId: string, limit = 20): MpGameRow[] {
  expireDueMpGames(guildId);
  const rows = getDb().prepare(`
    SELECT * FROM rpg_mp_games
    WHERE guild_id = ? AND (challenger_id = ? OR opponent_id = ?)
    ORDER BY CASE WHEN status IN ('pending', 'setup', 'active') THEN 0 ELSE 1 END, updated_at DESC
    LIMIT ?
  `).all(guildId, userId, userId, Math.min(50, Math.max(1, limit))) as any[];
  return rows.map(mapRow);
}

export function sanitizeMpGameForViewer(game: MpGameRow, viewerId: string) {
  const isParticipant = viewerId === game.challengerId || viewerId === game.opponentId;
  const opponentId = viewerId === game.challengerId ? game.opponentId : game.challengerId;
  let stateView: Record<string, unknown> | null = null;
  if (isParticipant && (game.status === 'setup' || game.status === 'active' || game.status === 'completed')) {
    try {
      const parsed = JSON.parse(game.stateJson || '{}');
      if (game.gameType === 'durak' && parsed.hands) {
        stateView = sanitizeDurakView(parsed as DurakState, viewerId, opponentId);
      } else if (game.gameType === 'battleship' && parsed.fleets) {
        stateView = sanitizeBattleshipView(parsed as BattleshipState, viewerId, opponentId, game.status === 'completed');
      } else if (game.gameType === 'dice_poker' && parsed.current) {
        stateView = sanitizeDicePokerView(parsed as DicePokerState, viewerId, opponentId, game.status === 'completed');
      } else if (game.gameType === 'checkers' && parsed.board) {
        stateView = sanitizeCheckersView(parsed as CheckersState, viewerId);
      } else if (game.gameType === 'chess' && parsed.fen) {
        stateView = sanitizeChessView(parsed as ChessState, viewerId);
      }
    } catch {
      stateView = null;
    }
  }
  return {
    id: game.id,
    guildId: game.guildId,
    gameType: game.gameType,
    challengerId: game.challengerId,
    opponentId: game.opponentId,
    betCoins: game.betCoins,
    status: game.status,
    turnUserId: game.turnUserId,
    winnerId: game.winnerId,
    isIncoming: game.opponentId === viewerId,
    isMyTurn:
      game.gameType === 'dice_poker' && game.status === 'active'
        ? !Boolean((stateView as { myLocked?: boolean } | null)?.myLocked)
        : game.turnUserId === viewerId,
    createdAt: game.createdAt,
    updatedAt: game.updatedAt,
    expiresAt: game.expiresAt,
    state: stateView,
  };
}

export function createMpChallenge(
  guildId: string,
  challengerId: string,
  opponentId: string,
  gameType: MpGameType,
  betCoins: number,
  settings: GuildSettings
): { ok: true; game: MpGameRow } | { ok: false; code: string; error: string } {
  if (!settings.enableEconomy || !settings.economyEnableCasino) {
    return { ok: false, code: 'MODULE_DISABLED', error: 'Casino is disabled on this server' };
  }
  if (challengerId === opponentId) {
    return { ok: false, code: 'SELF_CHALLENGE', error: 'Cannot challenge yourself' };
  }
  const safeBet = Math.max(0, Math.floor(betCoins));
  const maxBet = Math.max(0, settings.economyDuelMaxBet ?? 1000);
  if (safeBet > maxBet) {
    return { ok: false, code: 'BET_TOO_HIGH', error: `Max wager is ${maxBet}` };
  }

  expireDueMpGames(guildId);
  const db = getDb();
  const tx = db.transaction(() => {
    const activeCount = (db.prepare(`
      SELECT COUNT(*) AS c FROM rpg_mp_games
      WHERE guild_id = ? AND status IN ('pending', 'setup', 'active')
        AND (challenger_id = ? OR opponent_id = ?)
    `).get(guildId, challengerId, challengerId) as { c: number }).c;
    if (activeCount >= 5) {
      return { ok: false as const, code: 'TOO_MANY_GAMES', error: 'Finish active games first (max 5)' };
    }
    if (safeBet > 0 && !removeBalance(guildId, challengerId, safeBet)) {
      return { ok: false as const, code: 'INSUFFICIENT_FUNDS', error: 'Insufficient balance for wager' };
    }

    const now = Date.now();
    const res = db.prepare(`
      INSERT INTO rpg_mp_games (
        guild_id, game_type, challenger_id, opponent_id, bet_coins, status,
        state_json, created_at, updated_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, 'pending', '{}', ?, ?, ?)
    `).run(guildId, gameType, challengerId, opponentId, safeBet, now, now, now + PENDING_TTL_MS);
    return { ok: true as const, game: getMpGameById(Number(res.lastInsertRowid))! };
  });
  return tx();
}

export function acceptMpChallenge(
  guildId: string,
  gameId: number,
  userId: string
): { ok: true; game: MpGameRow } | { ok: false; code: string; error: string } {
  expireDueMpGames(guildId);
  const db = getDb();
  const tx = db.transaction(() => {
    const g = getMpGameById(gameId);
    if (!g || g.guildId !== guildId || g.status !== 'pending') {
      return { ok: false as const, code: 'GAME_NOT_PENDING', error: 'Challenge is no longer pending' };
    }
    if (g.opponentId !== userId) {
      return { ok: false as const, code: 'NOT_OPPONENT', error: 'Only the challenged player can accept' };
    }
    if (g.betCoins > 0) {
      const oppWallet = getWallet(guildId, userId);
      if (oppWallet.balance < g.betCoins || !removeBalance(guildId, userId, g.betCoins)) {
        return { ok: false as const, code: 'INSUFFICIENT_FUNDS', error: 'Insufficient balance to match wager' };
      }
    }

    const now = Date.now();
    let status: MpGameStatus = 'active';
    let turnUserId: string | null = null;
    let stateJson = '{}';

    if (g.gameType === 'durak') {
      const init = initDurakState(g.challengerId, g.opponentId);
      status = 'active';
      turnUserId = init.turnUserId;
      stateJson = JSON.stringify(init.state);
    } else if (g.gameType === 'battleship') {
      status = 'setup';
      turnUserId = null;
      stateJson = JSON.stringify(initBattleshipState(g.challengerId, g.opponentId));
    } else if (g.gameType === 'dice_poker') {
      status = 'active';
      turnUserId = null;
      stateJson = JSON.stringify(initDicePokerState(g.challengerId, g.opponentId));
    } else if (g.gameType === 'checkers') {
      status = 'active';
      turnUserId = g.challengerId;
      stateJson = JSON.stringify(initCheckersState(g.challengerId, g.opponentId));
    } else {
      status = 'active';
      turnUserId = g.challengerId;
      stateJson = JSON.stringify(initChessState(g.challengerId, g.opponentId));
    }

    db.prepare(`
      UPDATE rpg_mp_games
      SET status = ?, turn_user_id = ?, state_json = ?, updated_at = ?, expires_at = ?
      WHERE id = ?
    `).run(status, turnUserId, stateJson, now, now + ACTIVE_TTL_MS, gameId);
    return { ok: true as const, game: getMpGameById(gameId)! };
  });
  return tx();
}

export function cancelOrDeclineMpGame(
  guildId: string,
  gameId: number,
  userId: string,
  mode: 'decline' | 'cancel' | 'surrender'
): { ok: true; game: MpGameRow } | { ok: false; code: string; error: string } {
  const db = getDb();
  const tx = db.transaction(() => {
    const g = getMpGameById(gameId);
    if (!g || g.guildId !== guildId) {
      return { ok: false as const, code: 'NOT_FOUND', error: 'Game not found' };
    }
    if (userId !== g.challengerId && userId !== g.opponentId) {
      return { ok: false as const, code: 'FORBIDDEN', error: 'Not a participant' };
    }
    const now = Date.now();

    if (g.status === 'pending') {
      if (mode === 'decline' && userId !== g.opponentId) {
        return { ok: false as const, code: 'FORBIDDEN', error: 'Only opponent can decline' };
      }
      if (mode === 'cancel' && userId !== g.challengerId) {
        return { ok: false as const, code: 'FORBIDDEN', error: 'Only challenger can cancel' };
      }
      const nextStatus: MpGameStatus = mode === 'cancel' ? 'cancelled' : 'declined';
      db.prepare(`UPDATE rpg_mp_games SET status = ?, updated_at = ? WHERE id = ?`).run(nextStatus, now, gameId);
      if (g.betCoins > 0) {
        addBalance(guildId, g.challengerId, g.betCoins);
        logTransaction(guildId, g.challengerId, 'gamble', g.betCoins, `${g.gameType} #${gameId} ${nextStatus} refund`);
      }
      return { ok: true as const, game: getMpGameById(gameId)! };
    }

    if ((g.status === 'setup' || g.status === 'active') && mode === 'surrender') {
      const winnerId = userId === g.challengerId ? g.opponentId : g.challengerId;
      finishMpGameTx(db, g, winnerId, g.stateJson, now);
      return { ok: true as const, game: getMpGameById(gameId)! };
    }

    return { ok: false as const, code: 'INVALID_STATE', error: 'Cannot perform that action in current state' };
  });
  return tx();
}

function finishMpGameTx(
  db: ReturnType<typeof getDb>,
  game: MpGameRow,
  winnerId: string,
  stateJson: string,
  nowMs: number
): void {
  db.prepare(`
    UPDATE rpg_mp_games
    SET status = 'completed', winner_id = ?, turn_user_id = NULL, state_json = ?, updated_at = ?
    WHERE id = ?
  `).run(winnerId, stateJson, nowMs, game.id);

  if (game.betCoins > 0) {
    const pot = game.betCoins * 2;
    if (winnerId === 'draw') {
      addBalance(game.guildId, game.challengerId, game.betCoins);
      addBalance(game.guildId, game.opponentId, game.betCoins);
      logTransaction(game.guildId, game.challengerId, 'gamble', game.betCoins, `${game.gameType} #${game.id} draw refund`);
      logTransaction(game.guildId, game.opponentId, 'gamble', game.betCoins, `${game.gameType} #${game.id} draw refund`);
    } else {
      const loserId = winnerId === game.challengerId ? game.opponentId : game.challengerId;
      addBalance(game.guildId, winnerId, pot);
      logTransaction(game.guildId, winnerId, 'gamble', game.betCoins, `Won ${game.gameType} #${game.id}`);
      logTransaction(game.guildId, loserId, 'gamble', -game.betCoins, `Lost ${game.gameType} #${game.id}`);
    }
  }
}

export function performDurakAction(
  guildId: string,
  gameId: number,
  userId: string,
  action: DurakAction,
  settings: GuildSettings
): { ok: true; game: MpGameRow } | { ok: false; code: string; error: string } {
  const db = getDb();
  const tx = db.transaction(() => {
    const g = getMpGameById(gameId);
    if (!g || g.guildId !== guildId || g.gameType !== 'durak' || g.status !== 'active') {
      return { ok: false as const, code: 'INVALID_STATE', error: 'Game is not active' };
    }
    if (userId !== g.challengerId && userId !== g.opponentId) {
      return { ok: false as const, code: 'FORBIDDEN', error: 'Not a participant' };
    }
    const state = JSON.parse(g.stateJson) as DurakState;
    const res = applyDurakAction(state, userId, action);
    if (!res.ok) return { ok: false as const, code: 'INVALID_MOVE', error: res.error };

    const now = Date.now();
    const nextJson = JSON.stringify(res.state);
    if (res.done && res.winnerId) {
      finishMpGameTx(db, g, res.winnerId, nextJson, now);
      incrementQuestProgress(guildId, g.challengerId, 'casino', 1, settings);
      incrementQuestProgress(guildId, g.opponentId, 'casino', 1, settings);
    } else {
      db.prepare(`
        UPDATE rpg_mp_games SET turn_user_id = ?, state_json = ?, updated_at = ?, expires_at = ? WHERE id = ?
      `).run(res.turnUserId, nextJson, now, now + ACTIVE_TTL_MS, gameId);
    }
    return { ok: true as const, game: getMpGameById(gameId)! };
  });
  return tx();
}

export function performBattleshipAction(
  guildId: string,
  gameId: number,
  userId: string,
  action:
    | { type: 'place_fleet'; ships?: BattleshipShip[]; randomize?: boolean }
    | { type: 'shoot'; x: number; y: number },
  settings: GuildSettings
): { ok: true; game: MpGameRow; shotResult?: 'miss' | 'hit' | 'sunk' } | { ok: false; code: string; error: string } {
  const db = getDb();
  const tx = db.transaction(() => {
    const g = getMpGameById(gameId);
    if (!g || g.guildId !== guildId || g.gameType !== 'battleship') {
      return { ok: false as const, code: 'NOT_FOUND', error: 'Battleship game not found' };
    }
    if (userId !== g.challengerId && userId !== g.opponentId) {
      return { ok: false as const, code: 'FORBIDDEN', error: 'Not a participant' };
    }
    const opponentId = userId === g.challengerId ? g.opponentId : g.challengerId;
    const state = JSON.parse(g.stateJson) as BattleshipState;
    const now = Date.now();

    if (action.type === 'place_fleet') {
      if (g.status !== 'setup') {
        return { ok: false as const, code: 'INVALID_STATE', error: 'Not in setup phase' };
      }
      const res = applyBattleshipPlaceFleet(state, userId, action.ships ?? null, Boolean(action.randomize), g.challengerId, g.opponentId);
      if (!res.ok) return { ok: false as const, code: 'INVALID_FLEET', error: res.error };
      db.prepare(`
        UPDATE rpg_mp_games SET status = ?, turn_user_id = ?, state_json = ?, updated_at = ?, expires_at = ? WHERE id = ?
      `).run(res.allReady ? 'active' : 'setup', res.turnUserId, JSON.stringify(res.state), now, now + ACTIVE_TTL_MS, gameId);
      return { ok: true as const, game: getMpGameById(gameId)! };
    }

    if (g.status !== 'active') {
      return { ok: false as const, code: 'INVALID_STATE', error: 'Battle has not started' };
    }
    if (g.turnUserId !== userId) {
      return { ok: false as const, code: 'NOT_YOUR_TURN', error: 'It is not your turn' };
    }
    const res = applyBattleshipShot(state, userId, opponentId, action.x, action.y);
    if (!res.ok) return { ok: false as const, code: 'INVALID_SHOT', error: res.error };

    const nextJson = JSON.stringify(res.state);
    if (res.done && res.winnerId) {
      finishMpGameTx(db, g, res.winnerId, nextJson, now);
      incrementQuestProgress(guildId, g.challengerId, 'casino', 1, settings);
      incrementQuestProgress(guildId, g.opponentId, 'casino', 1, settings);
    } else {
      db.prepare(`
        UPDATE rpg_mp_games SET turn_user_id = ?, state_json = ?, updated_at = ?, expires_at = ? WHERE id = ?
      `).run(res.turnUserId, nextJson, now, now + ACTIVE_TTL_MS, gameId);
    }
    return { ok: true as const, game: getMpGameById(gameId)!, shotResult: res.result };
  });
  return tx();
}

export function performDicePokerAction(
  guildId: string,
  gameId: number,
  userId: string,
  action: { type: 'reroll'; hold: number[] } | { type: 'lock' },
  settings: GuildSettings
): { ok: true; game: MpGameRow; roundResolved?: boolean } | { ok: false; code: string; error: string } {
  const db = getDb();
  const tx = db.transaction(() => {
    const g = getMpGameById(gameId);
    if (!g || g.guildId !== guildId || g.gameType !== 'dice_poker' || g.status !== 'active') {
      return { ok: false as const, code: 'INVALID_STATE', error: 'Dice poker game is not active' };
    }
    if (userId !== g.challengerId && userId !== g.opponentId) {
      return { ok: false as const, code: 'FORBIDDEN', error: 'Not a participant' };
    }
    const opponentId = userId === g.challengerId ? g.opponentId : g.challengerId;
    const state = JSON.parse(g.stateJson) as DicePokerState;
    const res = applyDicePokerAction(state, userId, opponentId, action);
    if (!res.ok) return { ok: false as const, code: 'INVALID_MOVE', error: res.error };

    const now = Date.now();
    const nextJson = JSON.stringify(res.state);
    if (res.done && res.winnerId) {
      finishMpGameTx(db, g, res.winnerId, nextJson, now);
      incrementQuestProgress(guildId, g.challengerId, 'casino', 1, settings);
      incrementQuestProgress(guildId, g.opponentId, 'casino', 1, settings);
    } else {
      db.prepare(`
        UPDATE rpg_mp_games SET turn_user_id = NULL, state_json = ?, updated_at = ?, expires_at = ? WHERE id = ?
      `).run(nextJson, now, now + ACTIVE_TTL_MS, gameId);
    }
    return { ok: true as const, game: getMpGameById(gameId)!, roundResolved: res.roundResolved };
  });
  return tx();
}

export function performCheckersAction(
  guildId: string,
  gameId: number,
  userId: string,
  from: CheckerPos,
  to: CheckerPos,
  settings: GuildSettings
): { ok: true; game: MpGameRow } | { ok: false; code: string; error: string } {
  const db = getDb();
  const tx = db.transaction(() => {
    const g = getMpGameById(gameId);
    if (!g || g.guildId !== guildId || g.gameType !== 'checkers' || g.status !== 'active') {
      return { ok: false as const, code: 'INVALID_STATE', error: 'Checkers game is not active' };
    }
    if (userId !== g.challengerId && userId !== g.opponentId) {
      return { ok: false as const, code: 'FORBIDDEN', error: 'Not a participant' };
    }
    const state = JSON.parse(g.stateJson) as CheckersState;
    const res = applyCheckersMove(state, userId, from, to);
    if (!res.ok) return { ok: false as const, code: 'INVALID_MOVE', error: res.error };

    const now = Date.now();
    const nextJson = JSON.stringify(res.state);
    if (res.done && res.winnerId) {
      finishMpGameTx(db, g, res.winnerId, nextJson, now);
      incrementQuestProgress(guildId, g.challengerId, 'casino', 1, settings);
      incrementQuestProgress(guildId, g.opponentId, 'casino', 1, settings);
    } else {
      db.prepare(`
        UPDATE rpg_mp_games SET turn_user_id = ?, state_json = ?, updated_at = ?, expires_at = ? WHERE id = ?
      `).run(res.turnUserId, nextJson, now, now + ACTIVE_TTL_MS, gameId);
    }
    return { ok: true as const, game: getMpGameById(gameId)! };
  });
  return tx();
}

export function performChessAction(
  guildId: string,
  gameId: number,
  userId: string,
  action:
    | { type: 'chess_move'; from: string; to: string; promotion?: 'q' | 'r' | 'b' | 'n' }
    | { type: 'offer_draw' | 'accept_draw' | 'decline_draw' },
  settings: GuildSettings
): { ok: true; game: MpGameRow } | { ok: false; code: string; error: string } {
  const db = getDb();
  const tx = db.transaction(() => {
    const g = getMpGameById(gameId);
    if (!g || g.guildId !== guildId || g.gameType !== 'chess' || g.status !== 'active') {
      return { ok: false as const, code: 'INVALID_STATE', error: 'Chess game is not active' };
    }
    if (userId !== g.challengerId && userId !== g.opponentId) {
      return { ok: false as const, code: 'FORBIDDEN', error: 'Not a participant' };
    }
    const state = JSON.parse(g.stateJson) as ChessState;
    const now = Date.now();

    if (action.type === 'chess_move') {
      const res = applyChessMove(state, userId, action.from, action.to, action.promotion);
      if (!res.ok) return { ok: false as const, code: 'INVALID_MOVE', error: res.error };
      const nextJson = JSON.stringify(res.state);
      if (res.done && res.winnerId) {
        finishMpGameTx(db, g, res.winnerId, nextJson, now);
        incrementQuestProgress(guildId, g.challengerId, 'casino', 1, settings);
        incrementQuestProgress(guildId, g.opponentId, 'casino', 1, settings);
      } else {
        db.prepare(`
          UPDATE rpg_mp_games SET turn_user_id = ?, state_json = ?, updated_at = ?, expires_at = ? WHERE id = ?
        `).run(res.turnUserId, nextJson, now, now + ACTIVE_TTL_MS, gameId);
      }
      return { ok: true as const, game: getMpGameById(gameId)! };
    }

    const res = applyChessDrawAction(state, userId, action.type);
    if (!res.ok) return { ok: false as const, code: 'INVALID_MOVE', error: res.error };
    const nextJson = JSON.stringify(res.state);
    if (res.done && res.winnerId) {
      finishMpGameTx(db, g, res.winnerId, nextJson, now);
      incrementQuestProgress(guildId, g.challengerId, 'casino', 1, settings);
      incrementQuestProgress(guildId, g.opponentId, 'casino', 1, settings);
    } else {
      db.prepare(`
        UPDATE rpg_mp_games SET state_json = ?, updated_at = ?, expires_at = ? WHERE id = ?
      `).run(nextJson, now, now + ACTIVE_TTL_MS, gameId);
    }
    return { ok: true as const, game: getMpGameById(gameId)! };
  });
  return tx();
}

export async function announceMpChallengeInDiscord(
  client: Client,
  game: MpGameRow,
  settings: GuildSettings
): Promise<void> {
  const guild = client.guilds.cache.get(game.guildId);
  if (!guild) return;
  const locale = resolveEconomyLocale(settings, guild.preferredLocale);
  const emoji = getCurrencyEmoji(settings);
  const gameName = tRpg(locale, getMpGameLabelKey(game.gameType));
  const betLine = game.betCoins > 0
    ? tRpg(locale, 'rpg.mp.betLine', { bet: game.betCoins.toLocaleString(), emoji })
    : tRpg(locale, 'rpg.mp.freeLine');

  const webUrl = `https://rpg.murr.li/?guild=${encodeURIComponent(game.guildId)}`;
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setStyle(ButtonStyle.Link)
      .setURL(webUrl)
      .setEmoji('🌐')
      .setLabel(tRpg(locale, 'rpg.duel.btnWeb')),
    new ButtonBuilder()
      .setCustomId(`casino_mp_decline:${game.guildId}:${game.id}`)
      .setStyle(ButtonStyle.Danger)
      .setEmoji('✖️')
      .setLabel(tRpg(locale, 'rpg.duel.btnDecline'))
  );

  const gameChannelId = settings.economyHubChannelId || settings.economyBossChannelId || settings.economyDropChannelId;
  if (gameChannelId) {
    const ch = guild.channels.cache.get(gameChannelId);
    if (ch instanceof TextChannel) {
      const embed = new EmbedBuilder()
        .setColor(0xd9a441)
        .setTitle(tRpg(locale, 'rpg.mp.inviteTitle', { game: gameName }))
        .setDescription(
          tRpg(locale, 'rpg.mp.inviteDesc', {
            challengerId: game.challengerId,
            opponentId: game.opponentId,
            game: gameName,
            betLine,
          })
        );
      const sent = await ch.send({
        content: `<@${game.opponentId}>`,
        embeds: [embed],
        components: [row],
        allowedMentions: { users: [game.opponentId] },
      }).catch(() => null);
      if (sent) {
        getDb().prepare(`UPDATE rpg_mp_games SET discord_channel_id = ?, discord_message_id = ? WHERE id = ?`)
          .run(ch.id, sent.id, game.id);
      }
    }
  }

  if (settings.economyDuelDmNotifications && typeof client.users?.fetch === 'function') {
    const challengerName = guild.members.cache.get(game.challengerId)?.displayName ?? game.challengerId;
    void client.users.fetch(game.opponentId).then((opp) => {
      const dmEmbed = new EmbedBuilder()
        .setColor(0xd9a441)
        .setTitle(tRpg(locale, 'rpg.mp.inviteTitle', { game: gameName }))
        .setDescription(
          tRpg(locale, 'rpg.mp.dmDesc', {
            challenger: challengerName,
            guild: guild.name,
            game: gameName,
            betLine,
          })
        );
      return opp.send({ embeds: [dmEmbed], components: [row] });
    }).catch(() => {});
  }
}

export async function handleMpDeclineButton(interaction: ButtonInteraction): Promise<void> {
  const parts = interaction.customId.split(':');
  const guildId = parts[1];
  const gameId = Number.parseInt(parts[2] ?? '', 10);
  if (!guildId || !Number.isInteger(gameId) || gameId <= 0) return;
  const settings = getGuildSettings(guildId);
  const guild = interaction.client.guilds.cache.get(guildId);
  const locale = resolveEconomyLocale(settings, guild?.preferredLocale);

  const game = getMpGameById(gameId);
  if (!game || game.guildId !== guildId || game.status !== 'pending') {
    await interaction.reply({ content: tRpg(locale, 'rpg.duel.notPending'), ephemeral: true }).catch(() => {});
    return;
  }
  const mode = interaction.user.id === game.opponentId ? 'decline' : interaction.user.id === game.challengerId ? 'cancel' : null;
  if (!mode) {
    await interaction.reply({ content: tRpg(locale, 'rpg.duel.onlyParticipants'), ephemeral: true }).catch(() => {});
    return;
  }

  const res = cancelOrDeclineMpGame(guildId, gameId, interaction.user.id, mode);
  if (!res.ok) {
    await interaction.reply({ content: res.error, ephemeral: true }).catch(() => {});
    return;
  }

  getDb().prepare(`UPDATE rpg_mp_games SET discord_message_id = NULL WHERE id = ?`).run(gameId);
  if (settings.economyMpDeleteExpired) {
    await interaction.message.delete().catch(() => {});
    await interaction.reply({
      content: mode === 'cancel'
        ? tRpg(locale, 'rpg.mp.cancelledTitle')
        : tRpg(locale, 'rpg.mp.declinedTitle'),
      ephemeral: true,
    }).catch(() => {});
    return;
  }

  const gameName = tRpg(locale, getMpGameLabelKey(game.gameType));
  const embed = new EmbedBuilder()
    .setColor(0x6b7280)
    .setTitle(tRpg(locale, mode === 'cancel' ? 'rpg.mp.cancelledTitle' : 'rpg.mp.declinedTitle'))
    .setDescription(
      mode === 'cancel'
        ? tRpg(locale, 'rpg.mp.cancelledDesc', { challengerId: game.challengerId, game: gameName })
        : tRpg(locale, 'rpg.mp.declinedDesc', { userId: interaction.user.id })
    )
    .setFooter({ text: tRpg(locale, 'rpg.mp.statusFooter') });
  await interaction.update({ embeds: [embed], components: [] }).catch(() => {});
}

export async function syncMpChallengeDiscordMessage(
  client: Client,
  game: MpGameRow,
  settings: GuildSettings,
  reason: 'expired' | 'declined' | 'cancelled' | 'accepted'
): Promise<void> {
  if (!game.discordChannelId || !game.discordMessageId) return;

  const clearRef = () => {
    getDb().prepare(`UPDATE rpg_mp_games SET discord_message_id = NULL WHERE id = ?`).run(game.id);
  };

  try {
    const guild = client.guilds.cache.get(game.guildId);
    const ch = guild?.channels.cache.get(game.discordChannelId);
    if (!(ch instanceof TextChannel)) {
      clearRef();
      return;
    }
    const msg = await ch.messages.fetch(game.discordMessageId).catch(() => null);
    if (!msg) {
      clearRef();
      return;
    }

    if (settings.economyMpDeleteExpired) {
      await msg.delete().catch(() => {});
      clearRef();
      return;
    }

    const locale = resolveEconomyLocale(settings, guild?.preferredLocale);
    const gameName = tRpg(locale, getMpGameLabelKey(game.gameType));
    let title = '';
    let desc = '';
    let color = 0x6b7280;

    if (reason === 'accepted') {
      color = 0x10b981;
      title = tRpg(locale, 'rpg.mp.acceptedTitle');
      desc = tRpg(locale, 'rpg.mp.acceptedDesc', {
        challengerId: game.challengerId,
        opponentId: game.opponentId,
        game: gameName,
      });
    } else if (reason === 'cancelled') {
      title = tRpg(locale, 'rpg.mp.cancelledTitle');
      desc = tRpg(locale, 'rpg.mp.cancelledDesc', {
        challengerId: game.challengerId,
        game: gameName,
      });
    } else if (reason === 'declined') {
      title = tRpg(locale, 'rpg.mp.declinedTitle');
      desc = tRpg(locale, 'rpg.mp.declinedDesc', { userId: game.opponentId });
    } else {
      title = tRpg(locale, 'rpg.mp.expiredTitle');
      desc = tRpg(locale, 'rpg.mp.expiredDesc', {
        challengerId: game.challengerId,
        opponentId: game.opponentId,
        game: gameName,
      });
    }

    const embed = new EmbedBuilder()
      .setColor(color)
      .setTitle(title)
      .setDescription(desc)
      .setFooter({ text: tRpg(locale, 'rpg.mp.statusFooter') });
    await msg.edit({ content: null, embeds: [embed], components: [] }).catch(() => {});
    clearRef();
  } catch {
    // Ignore deleted channel/message errors
  }
}

export async function processExpiredMpChallengesTick(client: Client): Promise<void> {
  const now = Date.now();
  const db = getDb();
  const guildRows = db.prepare(`
    SELECT DISTINCT guild_id FROM rpg_mp_games
    WHERE status IN ('pending', 'setup', 'active') AND expires_at <= ?
  `).all(now) as Array<{ guild_id: string }>;

  for (const { guild_id: guildId } of guildRows) {
    const expired = expireDueMpGames(guildId, now);
    if (expired.length === 0) continue;
    const settings = getGuildSettings(guildId);
    for (const g of expired) {
      await syncMpChallengeDiscordMessage(client, g, settings, 'expired').catch(() => {});
    }
  }
}
