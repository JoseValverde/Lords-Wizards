/**
 * La economía del Básico: atrición (regla 14), ingresos (17 y 18) y
 * contratación (13), con las unidades especiales (13a.1 y 13a.2).
 *
 * Son cálculos puros sobre el estado. Las tiradas y los cobros van como
 * órdenes del motor (rollAttrition, applyAttrition, collectIncome, hireUnit,
 * searchSpecial, hireSpecial…) para que queden en el registro y se rehagan al
 * importar un fichero.
 */

import { territoryProblem } from './dealings.ts';
import { warFleetHiringProblem } from './naval.ts';
import { hexKey, neighbors, type Hex } from './hex.ts';
import type { MapTerrain } from './movement.ts';
import { isIncomePlace, PLACES, placeAt, type Place } from './places.ts';
import type { Alignment, GameState, PlayerId, Unit } from './state.ts';
import { isRebelHeld, taxMultiplier } from './taxes.ts';
import { UNIT_TYPES, unitType, type UnitType } from './units.ts';

// --- Atrición (regla 14) ---------------------------------------------------

/** Tabla de atrición (AT): el porcentaje de tropas que se pierde con cada cara del dado. */
export const ATTRITION_PERCENT: readonly number[] = [30, 25, 20, 15, 10, 5];

export function attritionPercent(die: number): number {
  const percent = ATTRITION_PERCENT[die - 1];
  if (percent === undefined || !Number.isInteger(die)) throw new Error(`Dado de atrición no válido: ${die}`);
  return percent;
}

/**
 * Si una ficha cuenta para la atrición: ni líderes, ni unidades especiales, ni
 * flotas (regla 14a.2), ni lo recién contratado (la atrición va antes de contratar).
 */
export function suffersAttrition(unit: Unit, turn: number): boolean {
  const type = unitType(unit.kind);
  if (!type || unit.owner === null) return false;
  if (type.race === 'leader' || type.special || type.guard || type.symbol === 'fleet') return false;
  return unit.hiredTurn !== turn;
}

/** Las fichas de un jugador que cuentan para la atrición y que puede perder, de arriba abajo en cada pila. */
export function attritionPool(state: GameState, playerId: PlayerId): Unit[] {
  return Object.values(state.units)
    .filter((u) => u.owner === playerId && suffersAttrition(u, state.turn))
    .sort((a, b) => b.z - a.z);
}

/** Fichas que se pierden: el porcentaje del total, redondeado "normalmente" (regla 14). Con medio exacto, hacia arriba. */
export function attritionLoss(count: number, die: number): number {
  return Math.floor((2 * count * attritionPercent(die) + 100) / 200);
}

// --- Ingresos (reglas 17 y 18) -----------------------------------------------

/** Ciudades y pueblos que controla un jugador. */
export function controlledPlaces(state: GameState, playerId: PlayerId): Place[] {
  return PLACES.filter((p) => isIncomePlace(p) && state.control[hexKey(p.hex)] === playerId);
}

export interface Income {
  readonly total: number;
  /** Lo que aporta cada lugar, de mayor a menor. */
  readonly places: readonly Place[];
}

/**
 * GT al mes de un jugador: la suma del valor de sus ciudades y pueblos (regla 17). Una ciudad en manos de los rebeldes no da nada
 * hasta que se recupere (Avanzado, regla 2a), y con `taxed` cuentan los impuestos extra cobrados este mes (Avanzado, regla 1).
 */
export function incomeOf(state: GameState, playerId: PlayerId, taxed = true): Income {
  const places = controlledPlaces(state, playerId)
    .filter((p) => !isRebelHeld(state, p.hex))
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  return { total: places.reduce((sum, p) => sum + p.value * (taxed ? taxMultiplier(state, p.hex) : 1), 0), places };
}

export interface ControlChange {
  readonly place: Place;
  readonly from: PlayerId | null;
  readonly to: PlayerId;
}

/**
 * Lugares donde las fichas de un jugador están sobre una ciudad o pueblo que
 * la mesa da por de otro (o de nadie). Quien tiene fichas en el lugar lo
 * controla (regla 9); un lugar que aún guarda su leyenda no se ha conquistado.
 */
export function controlSuggestions(state: GameState): ControlChange[] {
  // Una ciudad la controla quien tiene fichas en la ciudad, no en el castillo; si solo hay fichas en el castillo, su dueño (regla 9d).
  const inCity = new Map<string, Set<PlayerId>>();
  const inCastle = new Map<string, Set<PlayerId>>();
  for (const u of Object.values(state.units)) {
    if (u.owner === null || u.carrier !== undefined) continue;
    const key = hexKey(u.hex);
    const group = u.inCastle ? inCastle : inCity;
    const set = group.get(key) ?? new Set<PlayerId>();
    set.add(u.owner);
    group.set(key, set);
  }
  const occupants = new Map<string, Set<PlayerId>>();
  for (const key of new Set([...inCity.keys(), ...inCastle.keys()])) occupants.set(key, inCity.get(key) ?? inCastle.get(key)!);
  const legendHexes = new Set(Object.values(state.legends).flatMap((l) => (l.place.at === 'hex' ? [hexKey(l.place.hex)] : [])));
  const changes: ControlChange[] = [];
  for (const place of PLACES) {
    if (!isIncomePlace(place)) continue;
    const key = hexKey(place.hex);
    const here = occupants.get(key);
    if (!here || here.size !== 1 || legendHexes.has(key)) continue;
    const [to] = [...here] as [PlayerId];
    const from = state.control[key] ?? null;
    if (from !== to) changes.push({ place, from, to });
  }
  return changes;
}

// --- Contratación (regla 13) -------------------------------------------------

/** Tropas corrientes: se contratan en cualquier ciudad propia pagando su coste (regla 13a). */
export const isRegularUnit = (t: UnitType): boolean => !t.special && t.cost !== null && t.alignments.length > 0;

/** Las tropas corrientes que puede contratar un alineamiento (regla 13c). */
export const regularUnitsFor = (alignment: Alignment): UnitType[] => UNIT_TYPES.filter((t) => isRegularUnit(t) && t.alignments.includes(alignment));

/** Mayor número de fichas que se contratan de golpe. */
export const MAX_HIRE_COUNT = 20;

/** Por qué no se puede contratar tropas corrientes en un hex, o null si se puede (regla 13b). */
export function hiringPlaceProblem(state: GameState, playerId: PlayerId, hex: Hex): string | null {
  const place = placeAt(hex);
  if (!place || place.kind !== 'city') return 'Las tropas se contratan en una ciudad.';
  if (state.control[hexKey(hex)] !== playerId) return `${place.name} no es de ${state.players[playerId]?.name ?? playerId}: solo se contrata en ciudades que controlas.`;
  if (isRebelHeld(state, hex)) return `${place.name} está en manos de los rebeldes: no se contrata hasta recuperarla (Avanzado, regla 2a).`;
  return null;
}

// --- Unidades especiales (reglas 13a.1 y 13a.2) ---------------------------------

/** Dónde se busca cada unidad especial. */
export type SearchGround = 'woods' | 'mountain' | 'swamp' | 'desert' | 'bridge';

export const SEARCH_GROUND_NAMES: Readonly<Record<SearchGround, string>> = {
  woods: 'bosque',
  mountain: 'montaña',
  swamp: 'pantano',
  desert: 'desierto',
  bridge: 'un hex con puente (fuera de ciudades y pueblos)',
};

export interface SpecialFind {
  readonly ground: SearchGround;
  /** Se encuentra si el dado sale hasta este número. */
  readonly max: 1 | 2;
}

/** Dónde y con qué dado se encuentra cada unidad especial (reglas 13a.1.1 a 13a.1.7 y UCT). */
export const SPECIAL_FINDS: Readonly<Record<string, SpecialFind>> = {
  ent: { ground: 'woods', max: 1 },
  roc: { ground: 'mountain', max: 2 },
  giant: { ground: 'mountain', max: 2 },
  skorre: { ground: 'mountain', max: 2 },
  narque: { ground: 'mountain', max: 2 },
  troll: { ground: 'bridge', max: 2 },
  'dragon-gold': { ground: 'mountain', max: 2 },
  'dragon-silver': { ground: 'woods', max: 2 },
  'dragon-red': { ground: 'mountain', max: 2 },
  'dragon-green': { ground: 'woods', max: 2 },
  'dragon-black': { ground: 'swamp', max: 2 },
  'dragon-purple': { ground: 'desert', max: 2 },
};

export const isDragon = (t: UnitType): boolean => t.race === 'dragon';

/** GT que pide un dragón: 10 veces lo que salga en un dado (regla 13a.2.1). */
export const dragonPrice = (die: number): number => 10 * die;

export const searchSucceeds = (kind: string, die: number): boolean => {
  const find = SPECIAL_FINDS[kind];
  return find !== undefined && die <= find.max;
};

/**
 * Terrenos donde se puede buscar unidades especiales estando en un hex:
 * bosque, montaña, pantano, desierto, o un puente que no sea de una ciudad ni
 * de un pueblo (regla 13a.1.5).
 */
export function searchGrounds(map: MapTerrain, hex: Hex): SearchGround[] {
  const grounds: SearchGround[] = [];
  const terrain = map.terrainAt(hex);
  if (terrain === 'woods' || terrain === 'mountain' || terrain === 'swamp' || terrain === 'desert') grounds.push(terrain);
  const place = placeAt(hex);
  const inTown = terrain === 'city' || place?.kind === 'city' || place?.kind === 'village';
  if (!inTown && neighbors(hex).some((n) => {
    const side = map.side(hex, n);
    return side.river && (side.road || side.trail);
  })) {
    grounds.push('bridge');
  }
  return grounds;
}

/** Unidades especiales que un alineamiento puede encontrar en esos terrenos. */
export function specialsFor(alignment: Alignment, grounds: readonly SearchGround[]): UnitType[] {
  return UNIT_TYPES.filter((t) => {
    const find = SPECIAL_FINDS[t.id];
    return t.special && find !== undefined && t.alignments.includes(alignment) && grounds.includes(find.ground);
  });
}

/** GT que cuesta contratar una unidad especial que no es un dragón; los dragones piden un precio aparte. */
export const specialCost = (t: UnitType): number => t.cost ?? 0;

/** Si un líder puede buscar y contratar: es un Lord o un Wizard de un jugador. */
export const isLeader = (u: Unit): boolean => unitType(u.kind)?.race === 'leader' && u.owner !== null;

/** Si esta búsqueda sigue viva en el turno: el dragón que no se paga desaparece al pasar el turno. */
export const searchIsLive = (search: { readonly turn: number; readonly found: boolean; readonly hired: boolean } | undefined, turn: number): boolean =>
  search !== undefined && search.turn === turn && search.found && !search.hired;

/** Hexes de un jugador donde puede contratar tropas corrientes: sus ciudades. */
/** Las ciudades donde un jugador puede contratar una tropa: las suyas, y en el Avanzado las de su territorio (regla 4). */
export const hiringCitiesFor = (state: GameState, playerId: PlayerId, kind: string): Place[] =>
  hiringCities(state, playerId).filter((p) => territoryProblem(state, kind, p.hex) === null && warFleetHiringProblem(state, kind, p.hex) === null);

export function hiringCities(state: GameState, playerId: PlayerId): Place[] {
  return controlledPlaces(state, playerId).filter((p) => p.kind === 'city' && !isRebelHeld(state, p.hex));
}
