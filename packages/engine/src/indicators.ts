/**
 * Indicadores de fase para la mesa: qué leyendas se pueden explorar y qué
 * hexes se pueden atacar, sin tocar el estado. Solo consultas.
 */

import { possibleAttackers, possibleAttackerPlayers } from './battle.ts';
import { hexEquals, hexKey, neighbors, type Hex } from './hex.ts';
import type { MapTerrain } from './movement.ts';
import type { GameState, PlayerId } from './state.ts';
import { isFleet } from './transport.ts';

/** Estado de una ciudad con leyenda: explorable ahora, ya explorada o por explorar (aún lejos). */
export type LegendMarkStatus = 'explorable' | 'explored' | 'unexplored';

export interface LegendMark {
  readonly hex: Hex;
  readonly legendId: string;
  readonly status: LegendMarkStatus;
}

/** Cómo está cada leyenda de ciudad para un jugador: explorable si tiene fichas de tierra en un hex vecino. */
export function legendMarks(state: GameState, player: PlayerId | null): LegendMark[] {
  const marks: LegendMark[] = [];
  for (const legend of Object.values(state.legends)) {
    if (legend.place.at !== 'hex') continue;
    const hex = legend.place.hex;
    const near =
      player !== null &&
      neighbors(hex).some((n) => Object.values(state.units).some((u) => u.owner === player && u.carrier === undefined && !isFleet(u) && hexEquals(u.hex, n)));
    marks.push({ hex, legendId: legend.id, status: legend.revealed ? 'explored' : near ? 'explorable' : 'unexplored' });
  }
  return marks;
}

export interface AttackMark {
  readonly hex: Hex;
  /** Hexes desde donde el jugador puede atacarlo (sin contar el propio hex). */
  readonly from: readonly Hex[];
}

/** Hexes que un jugador puede atacar ahora; los que no se pueden atacar no salen. */
export function attackMarks(state: GameState, map: MapTerrain, player: PlayerId | null): AttackMark[] {
  if (player === null) return [];
  const candidates = new Map<string, Hex>();
  for (const u of Object.values(state.units)) if (u.owner !== player && u.carrier === undefined) candidates.set(hexKey(u.hex), u.hex);
  for (const legend of Object.values(state.legends)) if (legend.place.at === 'hex' && !legend.revealed) candidates.set(hexKey(legend.place.hex), legend.place.hex);
  const marks: AttackMark[] = [];
  for (const hex of candidates.values()) {
    if (!possibleAttackerPlayers(state, map, hex).includes(player)) continue;
    const from = new Map<string, Hex>();
    for (const u of possibleAttackers(state, map, hex, player)) if (!hexEquals(u.hex, hex)) from.set(hexKey(u.hex), u.hex);
    marks.push({ hex, from: [...from.values()] });
  }
  return marks;
}
