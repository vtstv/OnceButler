// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Authoritative Battle Choreography Generator
// Generates a compact, deterministic-outcome round log for animated PvE & PvP playback.
// Licensed under MIT License

import type { InventoryItem, ItemDefinition, ItemRarity } from '../database/repositories/inventoryRepo.js';
import { randomInt } from '../utils/random.js';

export type BattleActorSide = 'player' | 'enemy';
export type BattleEventKind = 'hit' | 'crit' | 'block' | 'dodge' | 'pet';

export interface BattleRoundEvent {
  attacker: BattleActorSide;
  kind: BattleEventKind;
  damage: number;
  hpAfter: {
    player: number;
    enemy: number;
  };
  petKey?: string | null;
}

export interface BattleVisualMeta {
  playerClass: string;
  enemyClass: string;
  playerPet: string | null;
  enemyPet: string | null;
  playerWeaponRarity: ItemRarity;
  enemyWeaponRarity: ItemRarity;
  playerPower: number;
  enemyPower: number;
  playerMaxHp: number;
  enemyMaxHp: number;
}

export interface BattleChoreography {
  version: 1;
  meta: BattleVisualMeta;
  rounds: BattleRoundEvent[];
}

export function resolveWeaponRarity(
  equipped: Array<InventoryItem & { definition: ItemDefinition }>
): ItemRarity {
  const weapon =
    equipped.find((e) => e.equipSlot === 'weapon') ??
    equipped.find((e) => e.definition.type === 'weapon');
  return weapon?.definition.rarity ?? 'common';
}

export function generateBattleLog(input: {
  playerWon: boolean;
  winnerCrit: boolean;
  playerClass?: string | null;
  enemyClass?: string | null;
  playerPet?: string | null;
  enemyPet?: string | null;
  playerWeaponRarity?: ItemRarity;
  enemyWeaponRarity?: ItemRarity;
  playerPower: number;
  enemyPower: number;
  playerDefense?: number;
  enemyDefense?: number;
  playerCritChance?: number;
  enemyCritChance?: number;
  playerHealthBonus?: number;
  enemyHealthBonus?: number;
  disablePlayerCrit?: boolean;
}): BattleChoreography {
  const playerMaxHp = Math.max(100, Math.round(100 + (input.playerHealthBonus ?? 0) * 1.4));
  const enemyMaxHp = Math.max(100, Math.round(100 + (input.enemyHealthBonus ?? 0) * 1.4));
  const pClass = input.playerClass && input.playerClass !== 'none' ? input.playerClass : 'warrior';
  const eClass = input.enemyClass && input.enemyClass !== 'none' ? input.enemyClass : 'enemy';

  const meta: BattleVisualMeta = {
    playerClass: pClass,
    enemyClass: eClass,
    playerPet: input.playerPet ?? null,
    enemyPet: input.enemyPet ?? null,
    playerWeaponRarity: input.playerWeaponRarity ?? 'common',
    enemyWeaponRarity: input.enemyWeaponRarity ?? 'common',
    playerPower: Math.max(1, Math.round(input.playerPower)),
    enemyPower: Math.max(1, Math.round(input.enemyPower)),
    playerMaxHp,
    enemyMaxHp,
  };

  let pHp = playerMaxHp;
  let eHp = enemyMaxHp;
  const rounds: BattleRoundEvent[] = [];
  const totalExchanges = 3;
  const ratio = Math.max(0.75, Math.min(1.4, meta.playerPower / Math.max(1, meta.enemyPower)));

  const pBlockChance = Math.min(35, 6 + Math.round((input.playerDefense ?? 0) * 0.6) + (pClass === 'guardian' ? 12 : 0));
  const eBlockChance = Math.min(35, 6 + Math.round((input.enemyDefense ?? 0) * 0.6) + (eClass === 'guardian' ? 12 : 0));
  const pDodgeChance = Math.min(28, pClass === 'rogue' ? 16 : 6);
  const eDodgeChance = Math.min(28, eClass === 'rogue' ? 16 : 6);
  const pCritChance = input.disablePlayerCrit ? 0 : Math.min(55, Math.max(8, input.playerCritChance ?? 12));
  const eCritChance = Math.min(55, Math.max(8, input.enemyCritChance ?? 10));

  for (let i = 0; i < totalExchanges; i++) {
    const isFinalExchange = i === totalExchanges - 1;

    // Optional pet assist on round 2 for player
    if (i === 1 && meta.playerPet && eHp > Math.round(enemyMaxHp * 0.25)) {
      const petDmg = Math.max(6, Math.round(enemyMaxHp * (randomInt(7, 11) / 100)));
      eHp = Math.max(Math.round(enemyMaxHp * 0.12), eHp - petDmg);
      rounds.push({
        attacker: 'player',
        kind: 'pet',
        damage: petDmg,
        hpAfter: { player: pHp, enemy: eHp },
        petKey: meta.playerPet,
      });
    }

    // Player strike
    const finalPlayerKill = input.playerWon && isFinalExchange;
    let pKind: BattleEventKind = 'hit';
    let pDmg = 0;
    if (finalPlayerKill) {
      pKind = input.winnerCrit ? 'crit' : 'hit';
      pDmg = eHp;
    } else {
      const roll = randomInt(1, 100);
      if (roll <= eDodgeChance && eHp > 20) {
        pKind = 'dodge';
        pDmg = 0;
      } else if (roll <= eDodgeChance + eBlockChance) {
        pKind = 'block';
        pDmg = Math.max(4, Math.round(enemyMaxHp * 0.08 * ratio));
      } else if (pCritChance > 0 && roll <= eDodgeChance + eBlockChance + pCritChance) {
        pKind = 'crit';
        pDmg = Math.max(12, Math.round(enemyMaxHp * 0.27 * ratio));
      } else {
        pKind = 'hit';
        pDmg = Math.max(8, Math.round(enemyMaxHp * (randomInt(16, 23) / 100) * ratio));
      }
      const floor = input.playerWon ? Math.round(enemyMaxHp * 0.12) : Math.round(enemyMaxHp * 0.18);
      pDmg = Math.max(0, Math.min(eHp - floor, pDmg));
    }
    eHp = Math.max(0, eHp - pDmg);
    rounds.push({
      attacker: 'player',
      kind: pKind,
      damage: pDmg,
      hpAfter: { player: pHp, enemy: eHp },
    });
    if (eHp <= 0) break;

    // Optional pet assist on round 2 for enemy (PvP)
    if (i === 1 && meta.enemyPet && pHp > Math.round(playerMaxHp * 0.25)) {
      const petDmg = Math.max(6, Math.round(playerMaxHp * (randomInt(7, 11) / 100)));
      pHp = Math.max(Math.round(playerMaxHp * 0.12), pHp - petDmg);
      rounds.push({
        attacker: 'enemy',
        kind: 'pet',
        damage: petDmg,
        hpAfter: { player: pHp, enemy: eHp },
        petKey: meta.enemyPet,
      });
    }

    // Enemy strike
    const finalEnemyKill = !input.playerWon && isFinalExchange;
    let eKind: BattleEventKind = 'hit';
    let eDmg = 0;
    if (finalEnemyKill) {
      eKind = input.winnerCrit ? 'crit' : 'hit';
      eDmg = pHp;
    } else {
      const roll = randomInt(1, 100);
      if (roll <= pDodgeChance && pHp > 20) {
        eKind = 'dodge';
        eDmg = 0;
      } else if (roll <= pDodgeChance + pBlockChance) {
        eKind = 'block';
        eDmg = Math.max(4, Math.round(playerMaxHp * 0.08 / ratio));
      } else if (roll <= pDodgeChance + pBlockChance + eCritChance) {
        eKind = 'crit';
        eDmg = Math.max(12, Math.round(playerMaxHp * 0.25 / ratio));
      } else {
        eKind = 'hit';
        eDmg = Math.max(8, Math.round(playerMaxHp * (randomInt(15, 22) / 100) / ratio));
      }
      const floor = !input.playerWon ? Math.round(playerMaxHp * 0.12) : Math.round(playerMaxHp * 0.18);
      eDmg = Math.max(0, Math.min(pHp - floor, eDmg));
    }
    pHp = Math.max(0, pHp - eDmg);
    rounds.push({
      attacker: 'enemy',
      kind: eKind,
      damage: eDmg,
      hpAfter: { player: pHp, enemy: eHp },
    });
    if (pHp <= 0) break;
  }

  return { version: 1, meta, rounds };
}

export function parseBattleLog(raw: string | null | undefined): BattleChoreography | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && parsed.version === 1 && Array.isArray(parsed.rounds) && parsed.meta) {
      return parsed as BattleChoreography;
    }
    return null;
  } catch {
    return null;
  }
}
