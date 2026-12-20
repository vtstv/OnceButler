// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Multiplayer Casino Routes (Durak & Battleship)
// Licensed under MIT License

import type { Client } from 'discord.js';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { getWallet } from '../../database/repositories/economyRepo.js';
import type { GuildSettings } from '../../database/repositories/settingsRepo.js';
import { resolveRpgAvatarUrl } from '../../rpg/rpgFormat.js';
import {
  acceptMpChallenge,
  announceMpChallengeInDiscord,
  cancelOrDeclineMpGame,
  createMpChallenge,
  expireDueMpGames,
  expireMpGameIfDue,
  getMpGameById,
  listPlayerMpGames,
  performBattleshipAction,
  performCheckersAction,
  performChessAction,
  performDicePokerAction,
  performDurakAction,
  sanitizeMpGameForViewer,
  syncMpChallengeDiscordMessage,
} from '../../rpg/rpgMpRepo.js';
import { sendError, sendOk } from '../utils/httpHelpers.js';
import { SNOWFLAKE_REGEX } from '../utils/validators.js';

const challengeSchema = z.object({
  gameType: z.enum(['durak', 'battleship', 'dice_poker', 'checkers', 'chess']),
  opponentId: z.string().regex(SNOWFLAKE_REGEX),
  betCoins: z.number().int().min(0).max(1_000_000).optional().default(0),
});

const cardSchema = z.object({
  rank: z.enum(['6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A']),
  suit: z.enum(['S', 'H', 'D', 'C']),
});

const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('attack'), card: cardSchema }),
  z.object({ type: z.literal('defend'), attackIndex: z.number().int().min(0).max(5), card: cardSchema }),
  z.object({ type: z.literal('take') }),
  z.object({ type: z.literal('bito') }),
  z.object({ type: z.literal('surrender') }),
  z.object({
    type: z.literal('place_fleet'),
    randomize: z.boolean().optional(),
    ships: z.array(z.object({
      cells: z.array(z.object({
        x: z.number().int().min(0).max(9),
        y: z.number().int().min(0).max(9),
      })).min(1).max(4),
    })).optional(),
  }),
  z.object({
    type: z.literal('shoot'),
    x: z.number().int().min(0).max(9),
    y: z.number().int().min(0).max(9),
  }),
  z.object({
    type: z.literal('reroll'),
    hold: z.array(z.number().int().min(0).max(4)).max(5),
  }),
  z.object({ type: z.literal('lock') }),
  z.object({
    type: z.literal('checkers_move'),
    from: z.object({ r: z.number().int().min(0).max(7), c: z.number().int().min(0).max(7) }),
    to: z.object({ r: z.number().int().min(0).max(7), c: z.number().int().min(0).max(7) }),
  }),
  z.object({
    type: z.literal('chess_move'),
    from: z.string().regex(/^[a-h][1-8]$/),
    to: z.string().regex(/^[a-h][1-8]$/),
    promotion: z.enum(['q', 'r', 'b', 'n']).optional(),
  }),
  z.object({ type: z.literal('offer_draw') }),
  z.object({ type: z.literal('accept_draw') }),
  z.object({ type: z.literal('decline_draw') }),
]);

export function registerWebRpgMpRoutes(
  app: FastifyInstance,
  base: string,
  client: Client,
  guard: any,
  getContext: (req: FastifyRequest) => { guildId: string; userId: string; settings: GuildSettings }
): void {
  function enrich(guildId: string, viewerId: string, raw: NonNullable<ReturnType<typeof getMpGameById>>) {
    const guild = client.guilds.cache.get(guildId);
    const infoOf = (uid: string) => {
      const m = guild?.members.cache.get(uid);
      const w = getWallet(guildId, uid);
      return {
        displayName: m?.displayName || m?.user.username || `User ${uid.slice(-4)}`,
        avatarUrl: resolveRpgAvatarUrl(m ? m.user.displayAvatarURL({ size: 128 }) : null, w.rpgClass, w.rpgGender, w.rpgAvatarMode),
      };
    };
    const ch = infoOf(raw.challengerId);
    const op = infoOf(raw.opponentId);
    return {
      ...sanitizeMpGameForViewer(raw, viewerId),
      challengerName: ch.displayName,
      challengerAvatar: ch.avatarUrl,
      opponentName: op.displayName,
      opponentAvatar: op.avatarUrl,
    };
  }

  function handleMpFailure(
    reply: any,
    guildId: string,
    userId: string,
    settings: GuildSettings,
    res: { code: string; error: string; expiredGame?: NonNullable<ReturnType<typeof getMpGameById>> }
  ) {
    if (res.code === 'GAME_EXPIRED' && res.expiredGame) {
      void syncMpChallengeDiscordMessage(client, res.expiredGame, settings, 'expired').catch(() => {});
      return sendError(reply, 409, res.code, res.error, { game: enrich(guildId, userId, res.expiredGame) });
    }
    return sendError(reply, res.code === 'MODULE_DISABLED' ? 403 : 409, res.code, res.error);
  }

  app.get(`${base}/casino/mp`, { preHandler: guard }, async (req, reply) => {
    const { guildId, userId, settings } = getContext(req);
    const expired = expireDueMpGames(guildId);
    for (const eg of expired) {
      void syncMpChallengeDiscordMessage(client, eg, settings, 'expired').catch(() => {});
    }
    const games = listPlayerMpGames(guildId, userId, 20).map((g) => enrich(guildId, userId, g));
    return sendOk(reply, { games });
  });

  app.get(`${base}/casino/mp/:gameId`, { preHandler: guard }, async (req, reply) => {
    const { guildId, userId, settings } = getContext(req);
    const gameId = Number.parseInt((req.params as { gameId: string }).gameId, 10);
    if (!Number.isInteger(gameId) || gameId <= 0) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid game ID');
    const { game, newlyExpired } = expireMpGameIfDue(guildId, gameId);
    if (newlyExpired) {
      void syncMpChallengeDiscordMessage(client, newlyExpired, settings, 'expired').catch(() => {});
    }
    if (!game || game.guildId !== guildId || (game.challengerId !== userId && game.opponentId !== userId)) {
      return sendError(reply, 404, 'NOT_FOUND', 'Game not found');
    }
    return sendOk(reply, { game: enrich(guildId, userId, game) });
  });

  app.post(`${base}/casino/mp/challenge`, { preHandler: guard }, async (req, reply) => {
    const { guildId, userId, settings } = getContext(req);
    const parsed = challengeSchema.safeParse(req.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid challenge payload');
    const res = createMpChallenge(guildId, userId, parsed.data.opponentId, parsed.data.gameType, parsed.data.betCoins, settings);
    if (!res.ok) return sendError(reply, res.code === 'MODULE_DISABLED' ? 403 : 409, res.code, res.error);
    await announceMpChallengeInDiscord(client, res.game, settings).catch(() => {});
    return sendOk(reply, { game: enrich(guildId, userId, res.game) }, 201);
  });

  app.post(`${base}/casino/mp/:gameId/accept`, { preHandler: guard }, async (req, reply) => {
    const { guildId, userId, settings } = getContext(req);
    const gameId = Number.parseInt((req.params as { gameId: string }).gameId, 10);
    if (!Number.isInteger(gameId) || gameId <= 0) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid game ID');
    const res = acceptMpChallenge(guildId, gameId, userId);
    if (!res.ok) return handleMpFailure(reply, guildId, userId, settings, res);
    void syncMpChallengeDiscordMessage(client, res.game, settings, 'accepted').catch(() => {});
    return sendOk(reply, { game: enrich(guildId, userId, res.game) });
  });

  app.post(`${base}/casino/mp/:gameId/decline`, { preHandler: guard }, async (req, reply) => {
    const { guildId, userId, settings } = getContext(req);
    const gameId = Number.parseInt((req.params as { gameId: string }).gameId, 10);
    if (!Number.isInteger(gameId) || gameId <= 0) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid game ID');
    const res = cancelOrDeclineMpGame(guildId, gameId, userId, 'decline');
    if (!res.ok) return handleMpFailure(reply, guildId, userId, settings, res);
    void syncMpChallengeDiscordMessage(client, res.game, settings, 'declined').catch(() => {});
    return sendOk(reply, { game: enrich(guildId, userId, res.game) });
  });

  app.post(`${base}/casino/mp/:gameId/cancel`, { preHandler: guard }, async (req, reply) => {
    const { guildId, userId, settings } = getContext(req);
    const gameId = Number.parseInt((req.params as { gameId: string }).gameId, 10);
    if (!Number.isInteger(gameId) || gameId <= 0) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid game ID');
    const res = cancelOrDeclineMpGame(guildId, gameId, userId, 'cancel');
    if (!res.ok) return handleMpFailure(reply, guildId, userId, settings, res);
    void syncMpChallengeDiscordMessage(client, res.game, settings, 'cancelled').catch(() => {});
    return sendOk(reply, { game: enrich(guildId, userId, res.game) });
  });

  app.post(`${base}/casino/mp/:gameId/action`, { preHandler: guard }, async (req, reply) => {
    const { guildId, userId, settings } = getContext(req);
    const gameId = Number.parseInt((req.params as { gameId: string }).gameId, 10);
    if (!Number.isInteger(gameId) || gameId <= 0) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid game ID');
    const parsed = actionSchema.safeParse(req.body);
    if (!parsed.success) return sendError(reply, 400, 'BAD_REQUEST', 'Invalid move payload');

    const a = parsed.data;
    if (a.type === 'surrender') {
      const res = cancelOrDeclineMpGame(guildId, gameId, userId, 'surrender');
      if (!res.ok) return handleMpFailure(reply, guildId, userId, settings, res);
      return sendOk(reply, { game: enrich(guildId, userId, res.game) });
    }

    if (a.type === 'place_fleet' || a.type === 'shoot') {
      const res = performBattleshipAction(guildId, gameId, userId, a, settings);
      if (!res.ok) return handleMpFailure(reply, guildId, userId, settings, res);
      return sendOk(reply, { game: enrich(guildId, userId, res.game), shotResult: res.shotResult });
    }

    if (a.type === 'reroll' || a.type === 'lock') {
      const res = performDicePokerAction(guildId, gameId, userId, a, settings);
      if (!res.ok) return handleMpFailure(reply, guildId, userId, settings, res);
      return sendOk(reply, { game: enrich(guildId, userId, res.game), roundResolved: res.roundResolved });
    }

    if (a.type === 'checkers_move') {
      const res = performCheckersAction(guildId, gameId, userId, a.from, a.to, settings);
      if (!res.ok) return handleMpFailure(reply, guildId, userId, settings, res);
      return sendOk(reply, { game: enrich(guildId, userId, res.game) });
    }

    if (a.type === 'chess_move' || a.type === 'offer_draw' || a.type === 'accept_draw' || a.type === 'decline_draw') {
      const res = performChessAction(guildId, gameId, userId, a, settings);
      if (!res.ok) return handleMpFailure(reply, guildId, userId, settings, res);
      return sendOk(reply, { game: enrich(guildId, userId, res.game) });
    }

    const res = performDurakAction(guildId, gameId, userId, a, settings);
    if (!res.ok) return handleMpFailure(reply, guildId, userId, settings, res);
    return sendOk(reply, { game: enrich(guildId, userId, res.game) });
  });
}
