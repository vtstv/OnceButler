// Copyright (c) 2025 Murr (https://github.com/vtstv)
// OnceButler - Discord bot for dynamic role management
// Licensed under MIT License

import { createClient, loginClient } from './bot/client.js';
import { registerEvents } from './bot/events.js';
import { runMigrations } from './database/migrations.js';
import { loadRoles } from './roles/roleStore.js';
import { closeDb } from './database/db.js';
import { stopTickScheduler } from './scheduler/tickScheduler.js';
import { initLocales } from './utils/i18n.js';
import { startControlApi, stopControlApi } from './api/server.js';
import { hasAnyCardUiGuild } from './rpg/cards/cardConfig.js';
import { warmUpCardRenderer } from './rpg/cards/cardRenderer.js';

async function main(): Promise<void> {
  console.log('Starting OnceButler...');

  runMigrations();
  console.log('Database migrations complete.');

  initLocales();

  loadRoles();
  console.log('Role definitions loaded.');

  const client = createClient();
  registerEvents(client);

  await startControlApi(client);
  await loginClient(client);

  if (hasAnyCardUiGuild()) {
    void warmUpCardRenderer().catch((err) => {
      console.error('[card-ui] Renderer warm-up failed:', err);
    });
  }

  process.on('SIGINT', () => void shutdown(client));
  process.on('SIGTERM', () => void shutdown(client));
}

async function shutdown(client: { destroy: () => void }): Promise<void> {
  console.log('Shutting down...');
  await stopControlApi();
  stopTickScheduler();
  client.destroy();
  closeDb();
  process.exit(0);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
