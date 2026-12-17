// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Control API - Shared Types
// Licensed under MIT License

export type RbacTier = 'bot_admin' | 'guild_admin' | 'guild_manager';

export type GuildAccessRole = 'guild_admin' | 'guild_manager';

export interface ApiErrorPayload {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
  meta: {
    timestamp: number;
  };
}

export interface ApiSuccessPayload<T> {
  success: true;
  data: T;
  meta: {
    timestamp: number;
  };
}

declare module 'fastify' {
  interface FastifyRequest {
    rawBody?: Buffer;
    obUserId?: string;
    obGuildTier?: RbacTier;
  }
}
