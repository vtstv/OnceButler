// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - RPG Seasons Archive & Reset Service
// Licensed under MIT License

import type { Client } from 'discord.js';
import { getDb } from '../database/db.js';
import { getTopBalances } from '../database/repositories/economyRepo.js';
import { getGuildSettings, updateGuildSettings } from '../database/repositories/settingsRepo.js';

export interface SeasonWinner {
  rank: number;
  userId: string;
  total: number;
  rpgLevel: number;
}

export interface SeasonArchiveRow {
  id: number;
  guildId: string;
  seasonNumber: number;
  startedAt: number;
  endedAt: number;
  winners: SeasonWinner[];
}

export function getSeasonArchive(guildId: string): SeasonArchiveRow[] {
  const db = getDb();
  const rows = db.prepare(
    `SELECT * FROM rpg_seasons WHERE guild_id = ? ORDER BY season_number DESC LIMIT 20`
  ).all(guildId) as any[];
  return rows.map(r => ({
    id: r.id,
    guildId: r.guild_id,
    seasonNumber: r.season_number,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    winners: JSON.parse(r.winners_json || '[]') as SeasonWinner[],
  }));
}

export async function startNewSeason(
  client: Client,
  guildId: string,
  keepItems: boolean = true
): Promise<{ seasonNumber: number; winners: SeasonWinner[] }> {
  const settings = getGuildSettings(guildId);
  const seasonNum = settings.economySeasonNumber ?? 1;
  const top = getTopBalances(guildId, 3);
  const winners: SeasonWinner[] = top.map((e, i) => ({
    rank: i + 1,
    userId: e.userId,
    total: e.balance + e.bank,
    rpgLevel: e.rpgLevel,
  }));

  // Award optional Discord prize roles to Top 3
  const guild = client.guilds.cache.get(guildId);
  if (guild) {
    const prizeRoles = [settings.economySeasonRole1Id, settings.economySeasonRole2Id, settings.economySeasonRole3Id];
    for (let i = 0; i < winners.length; i++) {
      const roleId = prizeRoles[i];
      if (!roleId) continue;
      const role = guild.roles.cache.get(roleId);
      const member = await guild.members.fetch(winners[i].userId).catch(() => null);
      if (role && member) {
        await member.roles.add(role, `OnceButler RPG Season #${seasonNum} Rank #${i + 1}`).catch(() => {});
      }
    }
  }

  const db = getDb();
  const now = Date.now();
  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO rpg_seasons (guild_id, season_number, started_at, ended_at, winners_json)
      VALUES (?, ?, ?, ?, ?)
    `).run(guildId, seasonNum, now - 30 * 24 * 60 * 60 * 1000, now, JSON.stringify(winners));

    db.prepare(`DELETE FROM economy_wallets WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM economy_transactions WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM rpg_daily_quests WHERE guild_id = ?`).run(guildId);
    db.prepare(`DELETE FROM rpg_drops WHERE guild_id = ?`).run(guildId);
    if (!keepItems) {
      db.prepare(`DELETE FROM user_inventory WHERE guild_id = ?`).run(guildId);
    }
  });
  tx();

  updateGuildSettings(guildId, { economySeasonNumber: seasonNum + 1 });
  return { seasonNumber: seasonNum + 1, winners };
}
