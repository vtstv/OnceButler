// Copyright (c) 2026 Murr (https://github.com/vtstv)
// OnceButler Discord Bot - Authoritative Battle Choreography Generator
// Generates a compact, deterministic-outcome round log for animated PvE & PvP playback.
// Licensed under MIT License

import type { InventoryItem, ItemDefinition, ItemRarity } from '../database/repositories/inventoryRepo.js';
import { getClassWeaponSpecByPerk, type WeaponPerkKey } from './rpgClassWeapons.js';
import { randomInt } from '../utils/random.js';

export type BattleActorSide = 'player' | 'enemy';
export type BattleEventKind = 'hit' | 'crit' | 'block' | 'dodge' | 'pet' | 'perk';

export interface BattleRoundEvent {
  attacker: BattleActorSide;
  kind: BattleEventKind;
  damage: number;
  hpAfter: {
    player: number;
    enemy: number;
  };
  petKey?: string | null;
  perkKey?: WeaponPerkKey | null;
  perkEffect?: 'sunder' | 'poison' | 'poison_tick' | 'lightning' | 'freeze' | 'reflect' | null;
}

export interface BattleVisualMeta {
  playerClass: string;
  enemyClass: string;
  playerPet: string | null;
  enemyPet: string | null;
  playerWeaponRarity: ItemRarity;
  enemyWeaponRarity: ItemRarity;
  playerWeaponPerk?: WeaponPerkKey | null;
  enemyWeaponPerk?: WeaponPerkKey | null;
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

export function resolveWeaponPerk(
  equipped: Array<InventoryItem & { definition: ItemDefinition }>,
  actorClass?: string | null
): WeaponPerkKey | null {
  const weapon =
    equipped.find((e) => e.equipSlot === 'weapon') ??
    equipped.find((e) => e.definition.type === 'weapon');
  if (!weapon?.definition.weaponPerk) return null;
  if (weapon.definition.requiredClass && actorClass && weapon.definition.requiredClass !== actorClass) {
    return null;
  }
  const spec = getClassWeaponSpecByPerk(weapon.definition.weaponPerk);
  return spec?.perk ?? null;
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
  playerWeaponPerk?: WeaponPerkKey | null;
  enemyWeaponPerk?: WeaponPerkKey | null;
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
    playerWeaponPerk: input.playerWeaponPerk ?? null,
    enemyWeaponPerk: input.enemyWeaponPerk ?? null,
    playerPower: Math.max(1, Math.round(input.playerPower)),
    enemyPower: Math.max(1, Math.round(input.enemyPower)),
    playerMaxHp,
    enemyMaxHp,
  };

  let pHp = playerMaxHp;
  let eHp = enemyMaxHp;
  let enemyPoisonTurns = 0;
  let enemyFrozen = false;
  let playerPoisonTurns = 0;
  let playerFrozen = false;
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

    // Player poison tick on enemy (from rogue venom perk)
    if (enemyPoisonTurns > 0 && eHp > Math.round(enemyMaxHp * 0.15)) {
      enemyPoisonTurns -= 1;
      const tickDmg = Math.max(4, Math.round(enemyMaxHp * 0.06 * ratio));
      eHp = Math.max(Math.round(enemyMaxHp * 0.12), eHp - tickDmg);
      rounds.push({
        attacker: 'player',
        kind: 'perk',
        damage: tickDmg,
        hpAfter: { player: pHp, enemy: eHp },
        perkKey: 'venom',
        perkEffect: 'poison_tick',
      });
    }

    // Player strike
    const finalPlayerKill = input.playerWon && isFinalExchange;
    let pKind: BattleEventKind = 'hit';
    let pDmg = 0;
    let pPerkKey: WeaponPerkKey | null = null;
    let pPerkEffect: BattleRoundEvent['perkEffect'] = null;
    if (finalPlayerKill) {
      pKind = input.winnerCrit ? 'crit' : 'hit';
      pDmg = eHp;
    } else if (playerFrozen) {
      playerFrozen = false;
      pKind = 'perk';
      pDmg = 0;
      pPerkKey = 'tempest';
      pPerkEffect = 'freeze';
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

      // Trigger player's class weapon perk on non-dodged strikes
      if (pDmg > 0 && meta.playerWeaponPerk && eHp - pDmg > floor) {
        const spec = getClassWeaponSpecByPerk(meta.playerWeaponPerk);
        if (spec && randomInt(1, 100) <= spec.triggerChancePct) {
          if (spec.perk === 'cleave') {
            pKind = 'perk';
            pPerkKey = 'cleave';
            pPerkEffect = 'sunder';
            pDmg = Math.min(eHp - floor, Math.round(pDmg * 1.22));
          } else if (spec.perk === 'venom' && enemyPoisonTurns === 0) {
            pKind = 'perk';
            pPerkKey = 'venom';
            pPerkEffect = 'poison';
            enemyPoisonTurns = randomInt(2, 3);
          } else if (spec.perk === 'tempest') {
            pKind = 'perk';
            pPerkKey = 'tempest';
            if (randomInt(1, 100) <= 50 && !enemyFrozen) {
              pPerkEffect = 'freeze';
              enemyFrozen = true;
            } else {
              pPerkEffect = 'lightning';
              pDmg = Math.min(eHp - floor, Math.round(pDmg * 1.28));
            }
          }
        }
      }
    }
    eHp = Math.max(0, eHp - pDmg);
    rounds.push({
      attacker: 'player',
      kind: pKind,
      damage: pDmg,
      hpAfter: { player: pHp, enemy: eHp },
      ...(pPerkKey ? { perkKey: pPerkKey, perkEffect: pPerkEffect } : {}),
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

    // Enemy poison tick on player (PvP)
    if (playerPoisonTurns > 0 && pHp > Math.round(playerMaxHp * 0.15)) {
      playerPoisonTurns -= 1;
      const tickDmg = Math.max(4, Math.round(playerMaxHp * 0.06 / ratio));
      pHp = Math.max(Math.round(playerMaxHp * 0.12), pHp - tickDmg);
      rounds.push({
        attacker: 'enemy',
        kind: 'perk',
        damage: tickDmg,
        hpAfter: { player: pHp, enemy: eHp },
        perkKey: 'venom',
        perkEffect: 'poison_tick',
      });
    }

    // Enemy strike
    const finalEnemyKill = !input.playerWon && isFinalExchange;
    let eKind: BattleEventKind = 'hit';
    let eDmg = 0;
    let ePerkKey: WeaponPerkKey | null = null;
    let ePerkEffect: BattleRoundEvent['perkEffect'] = null;
    let reflectDmg = 0;
    if (finalEnemyKill) {
      eKind = input.winnerCrit ? 'crit' : 'hit';
      eDmg = pHp;
    } else if (enemyFrozen) {
      enemyFrozen = false;
      eKind = 'perk';
      eDmg = 0;
      ePerkKey = 'tempest';
      ePerkEffect = 'freeze';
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

      // Guardian Aegis reflect when player is hit
      if (eDmg > 0 && meta.playerWeaponPerk === 'aegis' && randomInt(1, 100) <= getClassWeaponSpecByPerk('aegis')!.triggerChancePct) {
        reflectDmg = Math.max(4, Math.round(eDmg * 0.35));
        eDmg = Math.max(2, Math.round(eDmg * 0.5));
        const eFloor = input.playerWon ? Math.round(enemyMaxHp * 0.12) : Math.round(enemyMaxHp * 0.18);
        reflectDmg = Math.max(0, Math.min(eHp - eFloor, reflectDmg));
      }

      // Enemy class weapon perk (PvP)
      if (eDmg > 0 && !reflectDmg && meta.enemyWeaponPerk && pHp - eDmg > floor) {
        const spec = getClassWeaponSpecByPerk(meta.enemyWeaponPerk);
        if (spec && randomInt(1, 100) <= spec.triggerChancePct) {
          if (spec.perk === 'cleave') {
            eKind = 'perk';
            ePerkKey = 'cleave';
            ePerkEffect = 'sunder';
            eDmg = Math.min(pHp - floor, Math.round(eDmg * 1.22));
          } else if (spec.perk === 'venom' && playerPoisonTurns === 0) {
            eKind = 'perk';
            ePerkKey = 'venom';
            ePerkEffect = 'poison';
            playerPoisonTurns = randomInt(2, 3);
          } else if (spec.perk === 'tempest') {
            eKind = 'perk';
            ePerkKey = 'tempest';
            if (randomInt(1, 100) <= 50 && !playerFrozen) {
              ePerkEffect = 'freeze';
              playerFrozen = true;
            } else {
              ePerkEffect = 'lightning';
              eDmg = Math.min(pHp - floor, Math.round(eDmg * 1.28));
            }
          }
        }
      }
    }
    pHp = Math.max(0, pHp - eDmg);
    rounds.push({
      attacker: 'enemy',
      kind: eKind,
      damage: eDmg,
      hpAfter: { player: pHp, enemy: eHp },
      ...(ePerkKey ? { perkKey: ePerkKey, perkEffect: ePerkEffect } : {}),
    });
    if (reflectDmg > 0) {
      eHp = Math.max(0, eHp - reflectDmg);
      rounds.push({
        attacker: 'player',
        kind: 'perk',
        damage: reflectDmg,
        hpAfter: { player: pHp, enemy: eHp },
        perkKey: 'aegis',
        perkEffect: 'reflect',
      });
    }
    if (pHp <= 0 || eHp <= 0) break;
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
