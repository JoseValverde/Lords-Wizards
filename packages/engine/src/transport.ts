/**
 * Mar y aire (reglas 7c y 7d): puertos, embarcar y desembarcar con una flota
 * de transporte, y el transporte por aire de un roc, un narque o un skorre.
 *
 * Son cálculos puros sobre el estado. Embarcar, desembarcar y el transporte
 * por aire van como órdenes del motor (embark, debark, moveUnits) para que
 * queden en el registro y viajen en el fichero.
 */

import { legendAt, sharableHex } from './cities.ts';
import { hexEquals, neighbors, type Hex } from './hex.ts';
import type { MapTerrain } from './movement.ts';
import { placeAt } from './places.ts';
import type { GameState, Unit, UnitId } from './state.ts';
import { unitType } from './units.ts';

/** GT por cada ficha que embarca (regla 7c.2:1). */
export const EMBARK_COST = 1;

/** Hexes que lleva un roc, un narque o un skorre a una ficha (regla 7d.21). */
export const AIR_LIFT_RANGE = 7;

/** Tipos que transportan por aire: rocs, narques y skorres (regla 7d.2). */
const AIR_CARRIERS: ReadonlySet<string> = new Set(['roc', 'narque', 'skorre']);

/** Razas que se pueden llevar por aire: hombres, elfos y orcos, y los líderes (regla 7d.2). */
const LIFTABLE_RACES: ReadonlySet<string> = new Set(['man', 'elf', 'orc', 'leader']);

export const isFleet = (u: Pick<Unit, 'kind'>): boolean => unitType(u.kind)?.symbol === 'fleet';

/** Una ficha que va debajo de una flota: no combate ni se mueve sola. */
export const isPassenger = (u: Pick<Unit, 'carrier'>): boolean => u.carrier !== undefined;

/** Puertos: las ciudades en el agua, en la costa o en un río (regla 7c.2:3). */
export function isPort(map: MapTerrain, hex: Hex): boolean {
  if (placeAt(hex)?.kind !== 'city') return false;
  return map.isCoast(hex) || neighbors(hex).some((n) => map.side(hex, n).river);
}

/** Las fichas que lleva una flota. */
export const passengersOf = (state: GameState, fleetId: UnitId): Unit[] => Object.values(state.units).filter((u) => u.carrier === fleetId);

/**
 * Por qué unas fichas no pueden embarcar en una flota, o null si pueden (regla 7c.2): las dos tienen que
 * estar en el mismo puerto, sin haberse movido este turno, porque embarcar gasta todo el movimiento de
 * la flota y de las fichas.
 */
export function embarkProblem(state: GameState, map: MapTerrain, fleet: Unit | undefined, units: readonly Unit[]): string | null {
  if (!fleet || !isFleet(fleet) || fleet.owner === null) return 'Solo se embarca en una flota de transporte.';
  if (fleet.kind !== 'transport-fleet') return 'Una flota de guerra no lleva fichas: solo las de transporte (Avanzado, regla 6b).';
  if (units.length === 0) return 'No hay fichas que embarcar.';
  if (units.some((u) => u.owner !== fleet.owner)) return 'Las fichas y la flota tienen que ser del mismo jugador.';
  if (units.some((u) => isFleet(u))) return 'Una flota no embarca en otra.';
  if (units.some((u) => u.carrier !== undefined)) return 'Alguna ficha ya va en una flota.';
  if (units.some((u) => !hexEquals(u.hex, fleet.hex))) return 'Las fichas tienen que estar en el hex de la flota.';
  if (!isPort(map, fleet.hex)) return 'Solo se embarca en un puerto: una ciudad en la costa o en un río (regla 7c.2:3).';
  if (fleet.mpSpent > 0 || units.some((u) => u.mpSpent > 0)) {
    return 'Embarcar gasta todo el movimiento de la flota y de las fichas: tienen que estar sin moverse este turno (regla 7c.2:4).';
  }
  return null;
}

/**
 * Por qué unas fichas no pueden desembarcar, o null si pueden (regla 7c.2): ni la flota ni las fichas pueden haber
 * gastado movimiento este turno. En el Básico, la flota tiene que estar en un puerto. En el Avanzado se desembarca donde
 * esté la flota, con tierra (regla 6a): no en una ciudad que aún guarda su leyenda, y en una ciudad con fichas enemigas solo
 * si hay un castillo y están todas dentro.
 */
export function debarkProblem(state: GameState, map: MapTerrain, units: readonly Unit[]): string | null {
  if (units.length === 0) return 'No hay fichas que desembarcar.';
  const fleet = state.units[units[0]!.carrier ?? ''];
  if (!fleet || units.some((u) => u.carrier !== fleet.id)) return 'Las fichas tienen que ir en la misma flota.';
  if (!state.advanced && !isPort(map, fleet.hex)) return 'Solo se desembarca en un puerto (regla 7c.2:3).';
  if (fleet.mpSpent > 0) return 'La flota tiene que estar donde desembarca al empezar el turno: no ha movido ni embarcado antes (regla 7c.2:4).';
  if (units.some((u) => u.mpSpent > 0)) return 'Esas fichas ya han gastado movimiento este turno (regla 7c.2:4).';
  if (!state.advanced) return null;
  const terrain = map.terrainAt(fleet.hex);
  if (terrain === 'sea' || terrain === 'lake') return 'No se desembarca en el mar ni en un lago: hace falta tierra (regla 6a).';
  if (legendAt(state, fleet.hex)) return 'Esa ciudad aún guarda su leyenda: no se pisa hasta conquistarla (regla 7b.61).';
  // Con fichas enemigas en la ciudad solo se desembarca si hay un castillo y están todas dentro: se queda fuera de él, frente a ellas (reglas 6a y 9d).
  if (hasEnemies(state, fleet) && !sharableHex(state, fleet.hex, fleet.owner)) return 'En una ciudad con fichas enemigas solo se desembarca si hay un castillo y están todas dentro (regla 6a).';
  return null;
}

/** Si el hex de la flota tiene fichas de otro jugador (Avanzado, regla 6a). */
const hasEnemies = (state: GameState, fleet: Unit): boolean =>
  Object.values(state.units).some((u) => hexEquals(u.hex, fleet.hex) && u.owner !== null && u.owner !== fleet.owner && u.carrier === undefined && u.rebel !== true);

/**
 * Un roc, un narque o un skorre que lleva una ficha de su jugador (regla 7d.2): hombres, elfos, orcos o un
 * líder, sin otro transportador ni dragones (7d.3). Las dos fichas tienen que empezar el turno juntas (7d.21).
 */
export function airLiftPair(units: readonly Unit[]): { readonly carrier: Unit; readonly passenger: Unit } | null {
  if (units.length !== 2) return null;
  const carrier = units.find((u) => AIR_CARRIERS.has(u.kind));
  const passenger = units.find((u) => u !== carrier);
  if (!carrier || !passenger || carrier.owner === null || passenger.owner !== carrier.owner) return null;
  if (!hexEquals(carrier.hex, passenger.hex) || carrier.mpSpent > 0 || passenger.mpSpent > 0) return null;
  if (carrier.carrier !== undefined || passenger.carrier !== undefined) return null;
  const type = unitType(passenger.kind);
  if (!type || AIR_CARRIERS.has(passenger.kind) || !LIFTABLE_RACES.has(type.race)) return null;
  return { carrier, passenger };
}
