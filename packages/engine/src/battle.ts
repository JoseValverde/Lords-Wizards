/**
 * Una batalla (regla 8): quién ataca a quién, con qué fuerza, en qué columna
 * de la tabla de combate, y adónde puede retirarse cada bando.
 *
 * Es el cálculo, no el árbitro: la mesa lo usa para proponer la columna y los
 * resultados, y las tiradas, bajas, retiradas y avances van como órdenes
 * normales (rollDice, removeUnits, moveUnits con reason).
 */

import { CRT, CRT_COLUMNS, crtColumnIndex, shiftColumn, type CombatResult } from './combat.ts';
import { hexEquals, hexKey, neighbors, type Hex } from './hex.ts';
import { blockedFor, moveMode, type MapTerrain } from './movement.ts';
import { unitsAt } from './stacks.ts';
import type { GameState, PlayerId, Unit, UnitId } from './state.ts';
import { CASTLE, defenseColumnShift, defenseStrength, TERRAIN, type DefensePosition } from './terrain.ts';
import { unitType } from './units.ts';

/** Si una ficha se retira con este dado (regla 8c2.1): con 1 o 2. */
export const withdrawSucceeds = (die: number): boolean => die === 1 || die === 2;

/** Fichas que no pueden retirarse: las defensas de ciudad (regla 8c2.1). */
const cannotWithdraw = (u: Unit): boolean => unitType(u.kind)?.symbol === 'city-defense';

export interface BattleOptions {
  /** Los defensores están dentro del castillo del hex (regla 9). */
  readonly inCastle?: boolean;
}

export interface BattleOdds {
  readonly attackers: readonly Unit[];
  readonly defenders: readonly Unit[];
  readonly attack: number;
  readonly defense: number;
  /** Ataque menos defensa. */
  readonly difference: number;
  readonly position: DefensePosition;
  /** Columnas a la izquierda a favor del defensor. */
  readonly shift: number;
  /** Columna de la tabla, ya desplazada. */
  readonly column: number;
  readonly columnLabel: string;
  /** Los seis resultados posibles de esa columna, del dado 1 al 6. */
  readonly results: readonly CombatResult[];
  /** Qué ha movido la columna o la defensa, en frases cortas. */
  readonly reasons: readonly string[];
  /** Por qué no se puede librar la batalla tal como está planteada. */
  readonly problems: readonly string[];
}

/** Hexes distintos desde los que atacan unas fichas. */
export function attackingHexes(attackers: readonly Unit[]): Hex[] {
  const seen = new Map<string, Hex>();
  for (const u of attackers) seen.set(hexKey(u.hex), u.hex);
  return [...seen.values()];
}

/**
 * Se puede atacar de un hex al vecino si son vecinos y no los separa un
 * acantilado entre costas (regla 8e.1).
 */
export function canAttackAcross(map: MapTerrain, from: Hex, to: Hex): boolean {
  if (!neighbors(from).some((n) => hexEquals(n, to))) return false;
  return !map.side(from, to).cliff;
}

/** Fichas de un jugador que pueden atacar un hex: las de los hexes vecinos, salvo a través de un acantilado. */
export function possibleAttackers(state: GameState, map: MapTerrain, defenderHex: Hex, attacker: PlayerId): Unit[] {
  return Object.values(state.units)
    .filter((u) => u.owner === attacker && canAttackAcross(map, u.hex, defenderHex))
    .sort((a, b) => b.z - a.z);
}

/** Jugadores con fichas junto a un hex ocupado por otro, que podrían atacarlo. */
export function possibleAttackerPlayers(state: GameState, map: MapTerrain, defenderHex: Hex): PlayerId[] {
  const defenders = unitsAt(state, defenderHex);
  if (defenders.length === 0) return [];
  const owner = defenders[0]!.owner;
  const players = new Set<PlayerId>();
  for (const u of Object.values(state.units)) {
    if (u.owner !== null && u.owner !== owner && canAttackAcross(map, u.hex, defenderHex)) players.add(u.owner);
  }
  return [...players];
}

const columnsText = (n: number): string => (n === 1 ? '1 columna' : `${n} columnas`);

/**
 * La batalla tal como está planteada: fuerzas, columna y resultados. La
 * defensa suma todas las fichas del hex atacado (regla 8a.1) y el ataque, las
 * de todos los atacantes, vengan de los hexes que vengan (regla 8a.2.1).
 */
export function battleOdds(state: GameState, map: MapTerrain, attackerIds: readonly UnitId[], defenderHex: Hex, options: BattleOptions = {}): BattleOdds {
  const attackers = attackerIds.map((id) => state.units[id]).filter((u) => u !== undefined);
  const defenders = unitsAt(state, defenderHex);
  const problems: string[] = [];
  const reasons: string[] = [];

  if (attackers.length === 0) problems.push('No hay fichas atacando.');
  if (defenders.length === 0) problems.push('No hay fichas que atacar en ese hex.');
  const owners = new Set(attackers.map((u) => u.owner));
  if (owners.size > 1) problems.push('Todas las fichas que atacan tienen que ser del mismo jugador.');
  const defenderOwner = defenders[0]?.owner;
  if (attackers.some((u) => u.owner === defenderOwner)) problems.push('No se ataca a fichas propias.');
  if (attackers.some((u) => !canAttackAcross(map, u.hex, defenderHex))) {
    problems.push('Solo atacan las fichas de los hexes vecinos, y nunca a través de un acantilado (regla 8e.1).');
  }

  const castleHere = Object.values(state.castles).some((c) => hexEquals(c.hex, defenderHex));
  const terrain = map.terrainAt(defenderHex) ?? 'clear';
  const position: DefensePosition = options.inCastle && castleHere ? 'castle' : terrain === 'city' ? 'city' : 'open';
  if (position === 'castle' && defenders.length > CASTLE.capacity) {
    problems.push(`En el castillo caben ${CASTLE.capacity} fichas de combate y hay ${defenders.length}.`);
  }

  // Río: solo si todos los atacantes lo cruzan; un puente no lo anula (regla 8e.2).
  const fromHexes = attackingHexes(attackers);
  const crossing = fromHexes.filter((h) => map.side(h, defenderHex).river).length;
  const river = fromHexes.length === 0 || crossing === 0 ? 'none' : crossing === fromHexes.length ? 'all' : 'some';

  const attack = attackers.reduce((sum, u) => sum + (unitType(u.kind)?.attack ?? 0), 0);
  const defense = defenseStrength(
    defenders.map((u) => unitType(u.kind)?.defense ?? 0),
    { position },
  );
  const shift = defenseColumnShift({ terrain, position, river });

  if (position === 'castle') reasons.push(`Castillo: +${CASTLE.defensePerUnit} de defensa por ficha y ${columnsText(CASTLE.columnShift)} a la izquierda (regla 9).`);
  else if (position === 'city') reasons.push(`Ciudad: +${TERRAIN.city.defensePerUnit} de defensa por ficha y ${columnsText(TERRAIN.city.columnShift)} a la izquierda.`);
  else if (TERRAIN[terrain].columnShift > 0) reasons.push(`${TERRAIN[terrain].name}: ${columnsText(TERRAIN[terrain].columnShift)} a la izquierda.`);
  if (river === 'all') reasons.push('Río entre el defensor y todos los atacantes: 1 columna más a la izquierda (regla 8e.2).');
  if (river === 'some') reasons.push('Río solo frente a parte de los atacantes: no da ventaja (regla 8e.2).');

  const difference = attack - defense;
  const column = shiftColumn(crtColumnIndex(difference), -shift);
  return {
    attackers,
    defenders,
    attack,
    defense,
    difference,
    position,
    shift,
    column,
    columnLabel: CRT_COLUMNS[column]!.label,
    results: CRT[column]!,
    reasons,
    problems,
  };
}

/**
 * Bajas reales de una ronda: si el resultado pide más fichas de las que
 * quedan, se pierden todas (regla 8c.3).
 */
export function lossesFor(result: CombatResult, attackers: number, defenders: number): CombatResult {
  return { attacker: Math.min(result.attacker, attackers), defender: Math.min(result.defender, defenders) };
}

/**
 * Hexes a los que pueden retirarse unas fichas: de uno a tres hexes de donde
 * están (regla 8c2.1), sin pasar por agua, fichas enemigas, ciudades con
 * leyenda ni acantilados, y la caballería sin pisar pantanos. La retirada no
 * gasta MP. Devuelve la distancia de cada hex.
 */
export function retreatHexes(state: GameState, map: MapTerrain, unitIds: readonly UnitId[], from?: Hex): Map<string, number> {
  const units = unitIds.map((id) => state.units[id]).filter((u) => u !== undefined);
  const result = new Map<string, number>();
  if (units.length === 0 || units.some(cannotWithdraw)) return result;
  const start = from ?? units[0]!.hex;
  const blocked = blockedFor(state, map, units[0]!.owner);
  const cavalry = units.some((u) => {
    const t = unitType(u.kind);
    return t ? moveMode(t) === 'cavalry' : false;
  });
  const air = units.every((u) => {
    const t = unitType(u.kind);
    return t ? moveMode(t) === 'air' : false;
  });

  const passable = (a: Hex, b: Hex): boolean => {
    const t = map.terrainAt(b);
    if (t === null || blocked(b)) return false;
    if (air) return true;
    if (t === 'sea' || t === 'lake') return false;
    if (cavalry && t === 'swamp') return false;
    const side = map.side(a, b);
    return !side.cliff || side.road || side.trail;
  };

  let frontier = [start];
  const seen = new Set([hexKey(start)]);
  for (let distance = 1; distance <= 3; distance++) {
    const next: Hex[] = [];
    for (const h of frontier) {
      for (const n of neighbors(h)) {
        const key = hexKey(n);
        if (seen.has(key) || !passable(h, n)) continue;
        seen.add(key);
        next.push(n);
        const t = map.terrainAt(n);
        if (!(air && (t === 'sea' || t === 'lake'))) result.set(key, distance);
      }
    }
    frontier = next;
  }
  return result;
}

/** Si unas fichas pueden intentar retirarse: ni las del castillo ni las defensas de ciudad (reglas 8c2.1 y 9g). */
export function canTryWithdraw(units: readonly Unit[], inCastle: boolean): boolean {
  return units.length > 0 && !inCastle && !units.some(cannotWithdraw);
}
