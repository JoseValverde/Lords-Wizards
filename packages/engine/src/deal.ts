import type { Hex } from './hex.ts';
import { isRingOfPower, itemForRoll, LEGEND_POOL, magicItem, type LegendCounter } from './legends.ts';
import { rollDie, type RngState } from './rng.ts';
import type { GameState, LegendId, PlayerId } from './state.ts';

/**
 * Reparto de leyendas e identificación de objetos: funciones puras que usan
 * el dado de la partida. Las usa el motor al decidir y el fichero de partida
 * al comprobar que nadie ha tocado el resultado.
 */

/** Baraja con Fisher-Yates usando el dado con semilla. */
export function shuffle<T>(items: readonly T[], rng: RngState): [T[], RngState] {
  const out = [...items];
  let state = rng;
  for (let i = out.length - 1; i > 0; i--) {
    const [roll, next] = rollDie(state, i + 1);
    state = next;
    const j = roll - 1;
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return [out, state];
}

export interface LegendDeal {
  readonly playerId: PlayerId;
  /** Ciudades que controla: recibe una leyenda por cada una. */
  readonly cities: number;
}

export interface DealResult {
  readonly dealt: readonly { readonly legendId: LegendId; readonly playerId: PlayerId }[];
  readonly discarded: readonly LegendId[];
  readonly placed: readonly { readonly legendId: LegendId; readonly hex: Hex }[];
  readonly rng: RngState;
}

/** Leyendas sin los Anillos de Poder, que no se reparten a los jugadores. */
const DEALABLE = LEGEND_POOL.filter((l) => !isRingOfPower(l.counter)).map((l) => l.id);
const RINGS_OF_POWER = LEGEND_POOL.filter((l) => isRingOfPower(l.counter)).map((l) => l.id);
const COUNTERS = new Map(LEGEND_POOL.map((l) => [l.id, l.counter]));

/** Máximo de ciudades y ruinas que pueden recibir leyenda tras un reparto a jugadores de `dealtCount`. */
export const maxSpots = (dealtCount: number): number => LEGEND_POOL.length - dealtCount;

/**
 * Reglas 11a y 23f. Se baraja la mezcla sin los Anillos de Poder y cada
 * jugador recibe una leyenda por ciudad: si es un objeto mágico se lo queda;
 * si es un monstruo o una leyenda en blanco, sale de la partida. Después se
 * vuelven a meter los Anillos de Poder, se baraja otra vez y se pone una
 * leyenda boca abajo en cada ciudad neutral y en cada ruina.
 */
export function dealLegends(rng: RngState, deals: readonly LegendDeal[], spots: readonly Hex[]): DealResult {
  const total = deals.reduce((n, d) => n + d.cities, 0);
  if (total > DEALABLE.length) throw new Error(`No hay leyendas para repartir ${total}.`);
  if (spots.length > maxSpots(total)) throw new Error(`No hay leyendas para ${spots.length} ciudades y ruinas.`);

  const [first, afterFirst] = shuffle(DEALABLE, rng);
  const dealt: { legendId: LegendId; playerId: PlayerId }[] = [];
  const discarded: LegendId[] = [];
  let next = 0;
  for (const deal of deals) {
    for (let i = 0; i < deal.cities; i++) {
      const legendId = first[next++]!;
      if (COUNTERS.get(legendId)!.kind === 'item') dealt.push({ legendId, playerId: deal.playerId });
      else discarded.push(legendId);
    }
  }
  const [second, rngOut] = shuffle([...first.slice(next), ...RINGS_OF_POWER], afterFirst);
  const placed = spots.map((hex, i) => ({ legendId: second[i]!, hex: { q: hex.q, r: hex.r } }));
  return { dealt, discarded, placed, rng: rngOut };
}

export interface IdentifyResult {
  /** Dados tirados en la MIT; vacío en los Anillos de Poder. */
  readonly rolls: readonly number[];
  readonly item: string;
  readonly rng: RngState;
}

/**
 * Identifica un objeto con la tabla de objetos mágicos (regla 21). En la
 * categoría Magia no puede haber dos iguales (21b.1): se vuelve a tirar
 * hasta que sale uno que nadie tiene.
 */
export function identifyItem(state: GameState, counter: LegendCounter): IdentifyResult {
  if (counter.kind !== 'item') throw new Error('Solo se identifican objetos mágicos.');
  if (counter.category === 'ring-of-power') {
    return { rolls: [], item: itemForRoll('ring-of-power', counter.alignment, 0).key, rng: state.rng };
  }
  const taken = new Set(
    Object.values(state.legends)
      .map((l) => (l.item ? magicItem(l.item) : undefined))
      .filter((i) => i?.category === 'magic')
      .map((i) => i!.key),
  );
  const rolls: number[] = [];
  let rng = state.rng;
  for (;;) {
    const [roll, next] = rollDie(rng);
    rng = next;
    rolls.push(roll);
    const item = itemForRoll(counter.category, counter.alignment, roll);
    if (counter.category !== 'magic' || !taken.has(item.key)) return { rolls, item: item.key, rng };
    if (taken.size >= 6) throw new Error('Ya están todos los objetos de Magia.');
  }
}
