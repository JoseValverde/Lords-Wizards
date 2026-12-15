/**
 * Una batalla (regla 8): quién ataca a quién, con qué fuerza, en qué columna
 * de la tabla de combate, y adónde puede retirarse cada bando.
 *
 * Es el cálculo, no el árbitro: la mesa lo usa para proponer la columna y los
 * resultados, y las tiradas, bajas, retiradas y avances van como órdenes
 * normales (rollDice, removeUnits, moveUnits con reason).
 */

import { castleAt, legendAt } from './cities.ts';
import { bridgeBuilderOf, otherSide, wallBuilderOf, walledUnits, type ItemEffect, type Side } from './items.ts';
import { CRT, CRT_COLUMNS, crtColumnIndex, shiftColumn, type CombatResult } from './combat.ts';
import { hexEquals, hexKey, neighbors, type Hex } from './hex.ts';
import { blockedFor, type MapTerrain, unitMoveMode } from './movement.ts';
import { placeAt } from './places.ts';
import { garrisonAt, rebelsAt } from './taxes.ts';
import { unitsAt } from './stacks.ts';
import { isFleet } from './transport.ts';
import type { GameState, PlayerId, Unit, UnitId } from './state.ts';
import { CASTLE, defenseColumnShift, defenseStrength, TERRAIN, type DefensePosition } from './terrain.ts';
import { unitType } from './units.ts';

/** Si una ficha se retira con este dado (regla 8c2.1): con 1 o 2. */
export const withdrawSucceeds = (die: number): boolean => die === 1 || die === 2;

const isMonster = (u: Unit): boolean => unitType(u.kind)?.symbol === 'monster';

/** Fichas que no pueden retirarse: las defensas de ciudad y su monstruo (reglas 10b y 22) y las del castillo (regla 9g). */
const cannotWithdraw = (u: Unit): boolean => unitType(u.kind)?.symbol === 'city-defense' || isMonster(u) || u.inCastle === true;

/**
 * A quién se ataca cuando el defensor tiene fichas dentro del castillo y fuera
 * de él (regla 9h): solo a las de la ciudad (+1 y una columna), o a todas las del
 * hex (+1 y dos columnas). Si no hay de las dos clases, no importa.
 */
export type CastleTarget = 'city' | 'hex';

/** Un objeto mágico usado en la ronda, con el bando al que favorece (reglas 21c y 21d). */
export interface AppliedItem {
  readonly name: string;
  readonly effect: ItemEffect;
  readonly favors: Side;
}

export interface BattleOptions {
  readonly target?: CastleTarget;
  /** Contra qué jugador se ataca, si en el hex hay fichas de varios; por defecto, el primero que haya. */
  readonly against?: PlayerId | null;
  /** Objetos usados en esta ronda: cambian la fuerza de las fichas y la columna. */
  readonly items?: readonly AppliedItem[];
  /**
   * Columnas que ha desplazado el duelo de Wizard contra Wizard (regla 8g): positivo a la derecha,
   * a favor del atacante; negativo a la izquierda, a favor del defensor.
   */
  readonly leaderShift?: number;
  /** Fichas que el defensor mete en el castillo provisional de su Anillo del Constructor de Murallas (hoja MIT, WR). */
  readonly wall?: readonly UnitId[];
}

export interface BattleOdds {
  readonly attackers: readonly Unit[];
  readonly defenders: readonly Unit[];
  readonly attack: number;
  readonly defense: number;
  /** Ataque menos defensa. */
  readonly difference: number;
  readonly position: DefensePosition;
  /** El defensor tiene fichas dentro y fuera del castillo: el atacante elige a quién ataca (regla 9h). */
  readonly mixed: boolean;
  /** Algún atacante está en el mismo hex que el defensor: el castillo contra la ciudad, o la ciudad contra el castillo (regla 9f). */
  readonly inside: boolean;
  /** Ataque "en rosquilla" (regla 9i): las fichas de la ciudad, atacadas a la vez desde el castillo y desde fuera, pierden el +1. */
  readonly doughnut: boolean;
  /** Es una ciudad con leyenda y aún no ha aparecido su defensa: hay que declarar el ataque (regla 10). */
  readonly needsDeclaration: boolean;
  /**
   * Desglose de la fuerza: lo impreso en las fichas, lo que suman o restan los objetos y el +1 por ficha de la ciudad o el castillo
   * (solo en la defensa). Impreso + objetos + terreno = fuerza total.
   */
  readonly breakdown: {
    readonly attack: { readonly printed: number; readonly items: number };
    readonly defense: { readonly printed: number; readonly items: number; readonly terrain: number };
  };
  /** Lo que aporta cada ficha a la fuerza de su bando (con sus objetos y su ventaja de terreno), para saber cuánto queda tras unas bajas. */
  readonly perUnit: { readonly attack: Readonly<Record<UnitId, number>>; readonly defense: Readonly<Record<UnitId, number>> };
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

/** Una ciudad que aún guarda su leyenda: sin conquistar (regla 10). */
export const isUnconqueredCity = (state: GameState, hex: Hex): boolean => placeAt(hex)?.kind === 'city' && legendAt(state, hex) !== undefined;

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

/**
 * Si una ficha puede atacar un hex: desde un hex vecino (salvo a través de un acantilado), o desde el mismo hex
 * cuando hay un castillo y enfrente hay fichas de otro jugador en la otra mitad, la ciudad o el castillo (regla 9f).
 */
export function canAttackFrom(state: GameState, map: MapTerrain, unit: Unit, defenderHex: Hex): boolean {
  if (!hexEquals(unit.hex, defenderHex)) return canAttackAcross(map, unit.hex, defenderHex);
  // Rebelión (Avanzado, regla 2b): la guarnición y los rebeldes de una ciudad se atacan desde el mismo hex.
  const here = Object.values(state.units).filter((e) => hexEquals(e.hex, defenderHex) && e.carrier === undefined);
  if (unit.rebel) return here.some((e) => e.owner !== null && e.rebel !== true);
  if (unit.owner !== null && here.some((e) => e.rebel === true)) return true;
  if (!castleAt(state, defenderHex) || unit.owner === null) return false;
  return Object.values(state.units).some((e) => hexEquals(e.hex, defenderHex) && e.owner !== unit.owner && e.owner !== null && e.carrier === undefined && (e.inCastle === true) !== (unit.inCastle === true));
}

/** Fichas de un jugador que pueden atacar un hex: las de los hexes vecinos, salvo a través de un acantilado, y las del mismo hex que están frente a las de otro jugador (regla 9f). */
export function possibleAttackers(state: GameState, map: MapTerrain, defenderHex: Hex, attacker: PlayerId | null): Unit[] {
  return Object.values(state.units)
    // Con `null` atacan los rebeldes de una ciudad (Avanzado, regla 2b).
    // Las flotas no atacan a las fichas de tierra ni al aire (Avanzado, regla 6b).
    .filter((u) => (attacker === null ? u.rebel === true : u.owner === attacker) && u.carrier === undefined && !isFleet(u) && canAttackFrom(state, map, u, defenderHex))
    .sort((a, b) => b.z - a.z);
}

/** Jugadores que podrían atacar un hex ocupado por otro: los que tienen fichas al lado y los que están frente a él en la misma ciudad. */
export function possibleAttackerPlayers(state: GameState, map: MapTerrain, defenderHex: Hex): PlayerId[] {
  // Una flota en el mar o en un lago no se ataca por tierra (regla 8d).
  if (isOpenWater(map, defenderHex)) return [];
  const defenders = unitsAt(state, defenderHex).filter((u) => u.carrier === undefined);
  if (defenders.length === 0 && !isUnconqueredCity(state, defenderHex)) return [];
  const players = new Set<PlayerId>();
  for (const u of Object.values(state.units)) {
    if (u.owner === null || u.carrier !== undefined || !canAttackFrom(state, map, u, defenderHex)) continue;
    // Tiene que haber enfrente alguien que no sea él.
    if (defenders.length === 0 || defenders.some((d) => d.owner !== u.owner)) players.add(u.owner);
  }
  return [...players];
}

/** Mar o lago: ahí solo hay flotas, y las fichas de tierra no las atacan (regla 8d). */
const isOpenWater = (map: MapTerrain, hex: Hex): boolean => {
  const t = map.terrainAt(hex);
  return t === 'sea' || t === 'lake';
};

const columnsText = (n: number): string => (n === 1 ? '1 columna' : `${n} columnas`);

/**
 * La batalla tal como está planteada: fuerzas, columna y resultados. La
 * defensa suma todas las fichas del hex atacado (regla 8a.1) y el ataque, las
 * de todos los atacantes, vengan de los hexes que vengan (regla 8a.2.1).
 */
export function battleOdds(state: GameState, map: MapTerrain, attackerIds: readonly UnitId[], defenderHex: Hex, options: BattleOptions = {}): BattleOdds {
  // Las fichas que van en una flota no combaten: si cae la flota, caen con ella (regla 8d).
  const attackers = attackerIds.map((id) => state.units[id]).filter((u): u is Unit => u !== undefined && u.carrier === undefined);
  const attackerOwner = attackers[0]?.owner;
  const inHex = unitsAt(state, defenderHex).filter((u) => u.carrier === undefined);
  const problems: string[] = [];
  const reasons: string[] = [];

  // Quien defiende: las fichas del hex que no son del atacante y, si hay de varios jugadores, las del elegido (reglas 9d y 9f).
  const enemies = inHex.filter((u) => u.owner !== attackerOwner);
  const defenderOwner = options.against !== undefined ? options.against : (enemies[0]?.owner ?? null);
  const theirs = enemies.filter((u) => u.owner === defenderOwner);
  const hasCastle = castleAt(state, defenderHex) !== undefined;
  // Sin castillo, un Anillo del Constructor de Murallas da la ventaja del castillo a cinco fichas de quien defiende.
  const attackerUnits = attackerIds.map((id) => state.units[id]).filter((u): u is Unit => u !== undefined);
  const walled = hasCastle ? [] : walledUnits(state, theirs, attackerUnits, options.wall ?? []);
  const walledIds = new Set(walled.map((u) => u.id));
  const insiders = hasCastle ? theirs.filter((u) => u.inCastle) : theirs.filter((u) => walledIds.has(u.id));
  const outsiders = theirs.filter((u) => !insiders.includes(u));

  // Rebelión (Avanzado, regla 2b): los rebeldes y la guarnición de una ciudad combaten desde el mismo hex como fichas de fuera.
  const rebelFight = attackers.some((u) => hexEquals(u.hex, defenderHex)) && (attackers.some((u) => u.rebel === true) || theirs.some((u) => u.rebel === true));
  // Los atacantes de dentro: las fichas de la ciudad contra el castillo, o las del castillo contra la ciudad (regla 9f).
  const fromInside = !rebelFight && attackers.some((u) => hexEquals(u.hex, defenderHex));
  const fromOutside = attackers.some((u) => !hexEquals(u.hex, defenderHex));
  const insideAttackers = attackers.filter((u) => hexEquals(u.hex, defenderHex));
  const castleAttacks = insideAttackers.length > 0 && insideAttackers.every((u) => u.inCastle === true);
  const cityAttacks = insideAttackers.length > 0 && insideAttackers.every((u) => u.inCastle !== true);

  const mixed = !fromInside && insiders.length > 0 && outsiders.length > 0;
  const target = options.target ?? 'hex';
  const onlyCity = mixed && target === 'city';
  // Desde dentro no se elige: quien está en la ciudad ataca a todo el castillo, y quien está en el castillo, a toda la ciudad (regla 9f).
  const defenders = fromInside ? (castleAttacks ? outsiders : cityAttacks ? insiders : []) : onlyCity ? outsiders : theirs;
  // Una ciudad con leyenda se declara antes de atacarla; si las defensas ya salieron al explorarla (Avanzado, regla 5), la declaración solo descubre la leyenda.
  const hiddenLegend = legendAt(state, defenderHex)?.revealed === false;
  const needsDeclaration = isUnconqueredCity(state, defenderHex) && (enemies.length === 0 || hiddenLegend);

  if (attackers.length === 0) problems.push('No hay fichas atacando.');
  if (isOpenWater(map, defenderHex)) problems.push('Una flota en el mar o en un lago no se ataca por tierra: solo las que están en un puerto, un río o la costa (regla 8d).');
  if (needsDeclaration) problems.push(enemies.length === 0 ? 'Esta ciudad aún guarda su leyenda: declara el ataque para ver sus defensas (regla 10).' : 'Esta ciudad aún guarda su leyenda boca abajo: declara el ataque para descubrirla (regla 10).');
  else if (defenders.length === 0) problems.push('No hay fichas que atacar en ese hex.');
  const owners = new Set(attackers.map((u) => u.owner));
  if (owners.size > 1) problems.push('Todas las fichas que atacan tienen que ser del mismo jugador.');
  if (defenderOwner !== null && attackers.some((u) => u.owner === defenderOwner)) problems.push('No se ataca a fichas propias.');
  if (attackers.some((u) => !canAttackFrom(state, map, u, defenderHex))) {
    problems.push('Solo atacan las fichas de los hexes vecinos y las del mismo hex que están frente al otro jugador, y nunca a través de un acantilado (reglas 8e.1 y 9f).');
  }
  if (fromInside && !castleAttacks && !cityAttacks) problems.push('Las fichas de dentro tienen que ser todas del castillo o todas de la ciudad (regla 9f).');

  // En una rebelión no cuenta el terreno de la ciudad (regla 2b).
  const terrain = rebelFight ? 'clear' : (map.terrainAt(defenderHex) ?? 'clear');
  // Una flota en un puerto no recibe la ventaja del terreno, y una flota no recibe bonos de líder (regla 8d).
  const fleetsOnly = defenders.length > 0 && defenders.every(isFleet);
  const defendersInCastle = defenders.length > 0 && defenders.every((u) => u.inCastle === true) && hasCastle;
  // Si toda la guarnición está en el castillo, los rebeldes que atacan desde ahí reciben la ventaja de la ciudad (regla 2b.2).
  const garrisonInCastle = rebelFight && attackers.every((u) => u.inCastle === true && u.rebel !== true);
  const position: DefensePosition = defendersInCastle || (!fromInside && insiders.length > 0 && !onlyCity) ? 'castle' : (terrain === 'city' && !fleetsOnly) || garrisonInCastle ? 'city' : 'open';
  // Rosquilla: la ciudad, atacada a la vez desde el castillo y desde fuera, pierde el +1 (regla 9i).
  const doughnut = castleAttacks && fromOutside && position === 'city';

  // Río: solo si todos los atacantes lo cruzan; un puente no lo anula (regla 8e.2).
  const fromHexes = attackingHexes(attackers);
  const crossing = fromHexes.filter((h) => map.side(h, defenderHex).river).length;
  // Un Anillo del Constructor de Puentes en el bando atacante anula la ventaja del río (hoja MIT, BR).
  const bridge = crossing > 0 ? bridgeBuilderOf(state, attackers, theirs.length > 0 ? theirs : inHex) : undefined;
  const river = fromHexes.length === 0 || crossing === 0 || bridge ? 'none' : crossing === fromHexes.length ? 'all' : 'some';
  if (bridge) reasons.push(`${bridge.name}: los defensores no reciben la ventaja del río.`);

  // Fuerza de cada ficha, con lo que cambian los objetos usados en la ronda (regla 21c): perdiciones, luego restas y sumas.
  const strengths = {
    attacker: attackers.map((u) => ({ kind: u.kind, attack: unitType(u.kind)?.attack ?? 0, defense: unitType(u.kind)?.defense ?? 0 })),
    defender: defenders.map((u) => ({ kind: u.kind, attack: unitType(u.kind)?.attack ?? 0, defense: unitType(u.kind)?.defense ?? 0 })),
  };
  const items = options.items ?? [];
  let itemShift = 0;
  for (const type of ['bane', 'weaken', 'boost', 'shift'] as const) {
    for (const item of items.filter((i) => i.effect.type === type)) {
      const e = item.effect;
      const foe = otherSide(item.favors);
      if (e.type === 'bane') {
        strengths[foe] = strengths[foe].map((s) => (e.kinds.includes(s.kind) ? { ...s, attack: Math.min(s.attack, 1), defense: Math.min(s.defense, 1) } : s));
        reasons.push(`${item.name}: las fichas ${foe === 'attacker' ? 'atacantes' : 'defensoras'} de ese tipo quedan con ataque y defensa 1.`);
      } else if (e.type === 'weaken') {
        strengths[foe] = strengths[foe].map((s) => ({ ...s, attack: Math.max(0, s.attack - (e.attack ?? 0)), defense: Math.max(0, s.defense - (e.defense ?? 0)) }));
        reasons.push(`${item.name}: resta ${[e.attack ? `${e.attack} al ataque` : '', e.defense ? `${e.defense} a la defensa` : ''].filter(Boolean).join(' y ')} de cada ficha ${foe === 'attacker' ? 'atacante' : 'defensora'}.`);
      } else if (e.type === 'boost') {
        strengths[item.favors] = strengths[item.favors].map((s) => ({ ...s, attack: s.attack + (e.attack ?? 0), defense: s.defense + (e.defense ?? 0) }));
        reasons.push(`${item.name}: suma ${[e.attack ? `${e.attack} al ataque` : '', e.defense ? `${e.defense} a la defensa` : ''].filter(Boolean).join(' y ')} de cada ficha ${item.favors === 'attacker' ? 'atacante' : 'defensora'}.`);
      } else if (e.type === 'shift') {
        itemShift += item.favors === 'attacker' ? e.columns : -e.columns;
        reasons.push(`${item.name}: ${columnsText(e.columns)} a la ${item.favors === 'attacker' ? 'derecha, a favor del atacante' : 'izquierda, a favor del defensor'}.`);
      }
    }
  }
  const attack = strengths.attacker.reduce((sum, s) => sum + s.attack, 0);
  let defense = defenseStrength(
    strengths.defender.map((s) => s.defense),
    { position, unbonused: defenders.filter(isMonster).length, doughnut },
  );
  // El castillo provisional da su +1 solo a las fichas de dentro; las demás conservan lo que les da el terreno.
  if (walledIds.size > 0 && position === 'castle') {
    const cityBonus = terrain === 'city' && !fleetsOnly && !doughnut ? TERRAIN.city.defensePerUnit : 0;
    defense = strengths.defender.reduce((sum, s, i) => sum + s.defense + (isMonster(defenders[i]!) ? 0 : walledIds.has(defenders[i]!.id) ? CASTLE.defensePerUnit : cityBonus), 0);
  }
  const perUnitBonus = (u: Unit): number =>
    isMonster(u) ? 0 : walledIds.size > 0 && position === 'castle' ? (walledIds.has(u.id) ? CASTLE.defensePerUnit : terrain === 'city' && !fleetsOnly && !doughnut ? TERRAIN.city.defensePerUnit : 0) : position === 'castle' ? CASTLE.defensePerUnit : position === 'city' && !doughnut ? TERRAIN.city.defensePerUnit : 0;
  const perUnit = {
    attack: Object.fromEntries(attackers.map((u, i) => [u.id, strengths.attacker[i]!.attack])),
    defense: Object.fromEntries(defenders.map((u, i) => [u.id, strengths.defender[i]!.defense + perUnitBonus(u)])),
  };
  const printedAttack = attackers.reduce((sum, u) => sum + (unitType(u.kind)?.attack ?? 0), 0);
  const printedDefense = defenders.reduce((sum, u) => sum + (unitType(u.kind)?.defense ?? 0), 0);
  const itemsDefense = strengths.defender.reduce((sum, s) => sum + s.defense, 0) - printedDefense;
  const breakdown = {
    attack: { printed: printedAttack, items: attack - printedAttack },
    defense: { printed: printedDefense, items: itemsDefense, terrain: defense - printedDefense - itemsDefense },
  };
  const shift = defenseColumnShift({ terrain: fleetsOnly ? 'clear' : terrain, position, river, doughnut });

  if (position === 'castle') reasons.push(`Castillo: +${CASTLE.defensePerUnit} de defensa por ficha y ${columnsText(CASTLE.columnShift)} a la izquierda (regla 9).`);
  else if (position === 'city') reasons.push(`Ciudad: +${TERRAIN.city.defensePerUnit} de defensa por ficha y ${columnsText(TERRAIN.city.columnShift)} a la izquierda.`);
  else if (TERRAIN[terrain].columnShift > 0) reasons.push(`${TERRAIN[terrain].name}: ${columnsText(TERRAIN[terrain].columnShift)} a la izquierda.`);
  if (fromInside && castleAttacks) reasons.push('Las fichas del castillo atacan a todas las de la ciudad, que reciben el +1 y la columna de la ciudad (regla 9f).');
  if (fromInside && cityAttacks) reasons.push('Las fichas de la ciudad atacan a todas las del castillo: +1 de defensa para ellas y dos columnas a la izquierda (reglas 9f y 9k).');
  if (doughnut) reasons.push('Ataque "en rosquilla": las fichas de la ciudad, atacadas desde el castillo y desde fuera, pierden el +1 de defensa pero conservan la columna (regla 9i).');
  if (walledIds.size > 0 && position === 'castle') {
    reasons.push(`${wallBuilderOf(state, theirs, attackerUnits)?.name}: castillo provisional para ${walledIds.size === 1 ? 'una ficha' : `${walledIds.size} fichas`}, con el +1 y las dos columnas del castillo; no vale como castillo para nada más (hoja MIT).`);
  }
  if (rebelFight) reasons.push(`Rebelión: ${attackers.some((u) => u.rebel === true) ? 'los rebeldes atacan a la guarnición' : 'la guarnición ataca a los rebeldes'}; el terreno de la ciudad no cuenta${garrisonInCastle ? ', salvo que los rebeldes reciben la ventaja de la ciudad porque toda la guarnición está en el castillo' : ''} (regla 2b).`);
  if (onlyCity) reasons.push(`Solo se ataca a las fichas de la ciudad: las ${insiders.length} del castillo no combaten (regla 9h).`);
  if (mixed && !onlyCity) reasons.push('Se ataca a todo el hex, castillo incluido (regla 9h).');
  if (defenders.some(isMonster)) reasons.push('El monstruo defiende con su fuerza impresa y no recibe el +1 de la ciudad; su ataque no cuenta en el Básico (reglas 10e y 22).');
  if (river === 'all') reasons.push('Río entre el defensor y todos los atacantes: 1 columna más a la izquierda (regla 8e.2).');
  if (river === 'some') reasons.push('Río solo frente a parte de los atacantes: no da ventaja (regla 8e.2).');

  const leaderShift = options.leaderShift ?? 0;
  if (leaderShift !== 0) reasons.push(`Duelo de Wizards: ${columnsText(Math.abs(leaderShift))} a la ${leaderShift > 0 ? 'derecha, a favor del atacante' : 'izquierda, a favor del defensor'} (regla 8g).`);
  const difference = attack - defense;
  const column = shiftColumn(crtColumnIndex(difference), leaderShift + itemShift - shift);
  return {
    attackers,
    defenders,
    attack,
    defense,
    difference,
    position,
    mixed,
    inside: fromInside,
    doughnut,
    needsDeclaration,
    breakdown,
    perUnit,
    shift,
    column,
    columnLabel: CRT_COLUMNS[column]!.label,
    results: CRT[column]!,
    reasons,
    problems,
  };
}

/**
 * La batalla de una rebelión entre la guarnición de una ciudad y las tropas rebeldes (Avanzado, reglas 2b y 2b.1): se comparan
 * las diferencias de los dos ataques y ataca el que tenga la mayor; con empate, la guarnición. Si las dos son negativas, nadie
 * puede atacar y el dueño de la guarnición decide si ataca así (`optional`).
 */
export interface RebellionBattle {
  /** El dueño de la guarnición. */
  readonly owner: PlayerId;
  readonly garrison: readonly Unit[];
  readonly rebels: readonly Unit[];
  /** Quién ataca: el dueño de la guarnición, o null si atacan los rebeldes. */
  readonly attacker: PlayerId | null;
  /** La batalla tal como se plantea con ese atacante. */
  readonly odds: BattleOdds;
  /** Las diferencias de la guarnición contra los rebeldes y de los rebeldes contra la guarnición. */
  readonly garrisonDifference: number;
  readonly rebelDifference: number;
  /** Las dos diferencias son negativas: la guarnición puede atacar o dejarlo. */
  readonly optional: boolean;
}

export function rebellionBattle(state: GameState, map: MapTerrain, hex: Hex): RebellionBattle | null {
  const rebels = rebelsAt(state, hex).filter((u) => u.carrier === undefined);
  const garrison = garrisonAt(state, hex);
  const owner = garrison[0]?.owner;
  if (rebels.length === 0 || owner === undefined || owner === null) return null;
  const mine = garrison.filter((u) => u.owner === owner);
  const byGarrison = battleOdds(state, map, mine.map((u) => u.id), hex);
  const byRebels = battleOdds(state, map, rebels.map((u) => u.id), hex, { against: owner });
  const optional = byGarrison.difference < 0 && byRebels.difference < 0;
  const garrisonAttacks = optional || byGarrison.difference >= byRebels.difference;
  return {
    owner,
    garrison: mine,
    rebels,
    attacker: garrisonAttacks ? owner : null,
    odds: garrisonAttacks ? byGarrison : byRebels,
    garrisonDifference: byGarrison.difference,
    rebelDifference: byRebels.difference,
    optional,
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
    return t ? unitMoveMode(u, t) === 'cavalry' : false;
  });
  const air = units.every((u) => {
    const t = unitType(u.kind);
    return t ? unitMoveMode(u, t) === 'air' : false;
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

/** Si unas fichas pueden intentar retirarse: ni las del castillo, ni las defensas de ciudad, ni su monstruo (reglas 8c2.1, 9g y 10b). */
export function canTryWithdraw(units: readonly Unit[]): boolean {
  return units.length > 0 && !units.some(cannotWithdraw);
}
