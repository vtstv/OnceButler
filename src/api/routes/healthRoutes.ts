// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Health Route
// Licensed under MIT License

import type { Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import { BOT_VERSION } from '../../config/version.js';
import { countSqliteTables, sendOk } from '../utils/httpHelpers.js';

export function registerHealthRoutes(app: FastifyInstance, client: Client): void {
  app.get('/api/v1/health', async (_request, reply) => {
    const dbOk = countSqliteTables();
    const memoryMb = Math.round(process.memoryUsage().rss / (1024 * 1024));

    return sendOk(reply, {
      status: dbOk && client.isReady() ? 'ok' : 'degraded',
      botConnected: client.isReady(),
      wsPing: client.ws.ping,
      guildCount: client.guilds.cache.size,
      dbOk,
      uptimeSec: Math.floor(process.uptime()),
      memoryRssMb: memoryMb,
      version: BOT_VERSION,
    });
  });
}
