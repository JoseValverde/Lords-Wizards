/**
 * Regatear con las ciudades, explorarlas y contratar por territorios (Avanzado, reglas 3, 5 y 4).
 *
 * Son cálculos puros sobre el estado. Regatear (bargainCity) y explorar (scoutCity) van como órdenes del motor, para que las
 * tiradas queden en el registro y se rehagan al importar un fichero.
 */

import { cityDefenders, legendAt } from './cities.ts';
import { hexDistance, hexKey, type Hex } from './hex.ts';
import { itemsHeldBy } from './items.ts';
import { leaderKindOf, levelOf } from './leaders.ts';
import { canUse } from './legends.ts';
import { placeAt, placeById } from './places.ts';
import { rollDie, type RngState } from './rng.ts';
import type { Dealings, GameState, PlayerId, Unit, UnitId } from './state.ts';
import { unitType } from './units.ts';

// --- Contratar por territorios (regla 4) ----------------------------------------------

export type TerritoryRace = 'orc' | 'elf' | 'dwarf';

/** Las ciudades donde se contrata cada raza en el Avanzado (regla 4 y hoja de tablas). Los hombres se contratan en cualquier ciudad. */
export const TERRITORIES: Readonly<Record<TerritoryRace, readonly string[]>> = {
  orc: ['zestrad', 'mukten', 'bork', 'xlmek'],
  elf: ['gesmarth', 'staberstar', 'tenmor', 'asgarth'],
  dwarf: ['welkton', 'adenburg', 'illbridge', 'egmar'],
};

const RACE_NAMES: Readonly<Record<TerritoryRace, string>> = { orc: 'los orcos', elf: 'los elfos', dwarf: 'los enanos' };

/** Por qué una tropa no se contrata en un hex por el territorio, o null si se puede (Avanzado, regla 4): solo con el Avanzado. */
export function territoryProblem(state: GameState, kind: string, hex: Hex): string | null {
  if (!state.advanced) return null;
  const race = unitType(kind)?.race;
  if (race !== 'orc' && race !== 'elf' && race !== 'dwarf') return null;
  const place = placeAt(hex);
  if (place && TERRITORIES[race].includes(place.id)) return null;
  const names = TERRITORIES[race].map((id) => placeById(id).name).join(', ');
  return `En el Avanzado ${RACE_NAMES[race]} solo se contratan en ${names} (regla 4).`;
}

// --- Regatear (regla 3) ----------------------------------------------------------------

/** Nivel más alto de la tabla de regateo (la columna 12+). */
export const BARGAIN_MAX_LEVEL = 12;

/** Niveles que suman la Túnica de la Astucia y el Anillo del Carisma al regatear (hoja MIT). */
export const BARGAIN_ITEM_LEVELS = 7;

/** Lo que sale al regatear: la ciudad se une (j), se le paga esa vez la fuerza de sus defensas, o no hay trato. */
export type BargainResult =
  | { readonly kind: 'join' }
  | { readonly kind: 'pay'; readonly times: 0.25 | 0.5 | 1 | 1.5 | 2 }
  | { readonly kind: 'nodeal' };

type Cell = 'j' | 0.25 | 0.5 | 1 | 1.5 | 2;

/** Tabla de regateo (hoja de tablas, página 80): una fila por dado del 1 al 5, una columna por nivel del 1 al 12+. Transcrita de la imagen. */
const BARGAIN_TABLE: readonly (readonly Cell[])[] = [
  ['j', 'j', 'j', 'j', 'j', 'j', 'j', 'j', 'j', 'j', 'j', 'j'],
  [2, 1.5, 1.5, 1.5, 1.5, 1.5, 1.5, 1, 1, 1, 1, 1],
  [2, 1.5, 1.5, 1.5, 1.5, 1.5, 1, 1, 1, 0.5, 0.5, 0.5],
  [1.5, 1.5, 1.5, 1, 1, 1, 1, 0.5, 0.5, 0.5, 0.5, 0.25],
  [1, 1, 1, 1, 1, 0.5, 0.5, 0.5, 0.5, 0.25, 0.25, 0.25],
];

/** Lo que dice la tabla para un nivel y un dado; el 6 es siempre "no hay trato". */
export function bargainResult(level: number, die: number): BargainResult {
  if (!Number.isInteger(die) || die < 1 || die > 6) throw new Error(`Dado no válido: ${die}`);
  if (die === 6) return { kind: 'nodeal' };
  const column = Math.max(1, Math.min(BARGAIN_MAX_LEVEL, Math.floor(level))) - 1;
  const cell = BARGAIN_TABLE[die - 1]![column]!;
  return cell === 'j' ? { kind: 'join' } : { kind: 'pay', times: cell };
}

/** Las seis casillas de una columna de la tabla, para enseñarlas. */
export const bargainColumn = (level: number): readonly BargainResult[] => [1, 2, 3, 4, 5, 6].map((die) => bargainResult(level, die));

/** "j", "1 1/2", "1/4", "No hay trato": como se escribe en la hoja. */
export function bargainText(result: BargainResult): string {
  if (result.kind === 'join') return 'j';
  if (result.kind === 'nodeal') return 'No hay trato';
  return ({ 0.25: '1/4', 0.5: '1/2', 1: '1', 1.5: '1 1/2', 2: '2' } as const)[result.times];
}

/** GT que paga el líder: la fuerza de las defensas por el número de la tabla, redondeado hacia arriba (a favor de la ciudad). */
export const bargainCost = (strength: number, times: number): number => Math.ceil(strength * times);

export interface BargainLevel {
  /** El nivel con el que se mira la tabla: el del líder más lo que suman sus objetos, hasta 12. */
  readonly level: number;
  readonly base: number;
  /** Nombres de los objetos que suman. */
  readonly items: readonly string[];
}

/** El nivel de regateo de un líder: su nivel, más 7 por la Túnica de la Astucia y 7 por el Anillo del Carisma de su jugador. */
export function bargainLevel(state: GameState, leader: Unit): BargainLevel {
  const base = levelOf(leader);
  const player = leader.owner ? state.players[leader.owner] : undefined;
  const kind = leaderKindOf(leader);
  const items: string[] = [];
  if (player && kind) {
    for (const { item } of itemsHeldBy(state, player.id)) {
      if (((item.category === 'robe' && item.code === 'RG') || (item.category === 'ring' && item.code === 'RC')) && canUse(item, { alignment: player.alignment, kind })) items.push(item.name);
    }
  }
  return { level: Math.min(BARGAIN_MAX_LEVEL, base + BARGAIN_ITEM_LEVELS * items.length), base, items };
}

export const dealingsAt = (state: GameState, hex: Hex): Dealings => state.dealings[hexKey(hex)] ?? { noDeal: [], bargained: {}, spies: [] };

const isDefenseUnit = (u: Unit): boolean => unitType(u.kind)?.symbol === 'city-defense';

/** Las defensas de ciudad que ya han aparecido en un hex (sin dueño) y la fuerza de ataque que suman. */
export function knownDefense(state: GameState, hex: Hex): { readonly units: Unit[]; readonly strength: number; readonly monster: boolean } {
  const all = cityDefenders(state, hex);
  const units = all.filter(isDefenseUnit);
  return { units, strength: units.reduce((n, u) => n + (unitType(u.kind)?.attack ?? 0), 0), monster: all.some((u) => u.kind.startsWith('monster-')) };
}

/** Si la leyenda de una ciudad es un monstruo: con él no se regatea nunca (regla 3). */
export const holdsMonster = (state: GameState, hex: Hex): boolean => {
  const legend = legendAt(state, hex);
  return legend?.counter.kind === 'monster' || knownDefense(state, hex).monster;
};

/** Los dados de un regateo: el de las defensas (si no habían salido) y el de la tabla. Se usa para decidir la orden y para comprobar un fichero. */
export interface BargainRoll {
  readonly defenseDie?: number;
  readonly strength: number;
  readonly die: number;
  readonly rng: RngState;
}

export function rollBargain(state: GameState, hex: Hex): BargainRoll {
  const known = knownDefense(state, hex);
  const place = placeAt(hex);
  let rng = state.rng;
  let defenseDie: number | undefined;
  let strength = known.strength;
  if (known.units.length === 0) {
    const [d, after] = rollDie(rng);
    rng = after;
    defenseDie = d;
    strength = d * (place?.value ?? 0);
  }
  const [die, afterRoll] = rollDie(rng);
  return { ...(defenseDie !== undefined ? { defenseDie } : {}), strength, die, rng: afterRoll };
}

export interface BargainOutcome {
  readonly outcome: 'join' | 'pay' | 'nodeal' | 'broke';
  readonly times?: number;
  readonly cost?: number;
}

/** Lo que pasa con esos dados: un monstruo escondido hace que no haya trato; si no hay con qué pagar, el trato no se cierra. */
export function bargainOutcome(state: GameState, playerId: PlayerId, hex: Hex, level: number, roll: Pick<BargainRoll, 'strength' | 'die'>): BargainOutcome {
  if (holdsMonster(state, hex)) return { outcome: 'nodeal' };
  const result = bargainResult(level, roll.die);
  if (result.kind === 'nodeal') return { outcome: 'nodeal' };
  if (result.kind === 'join') return { outcome: 'join' };
  const cost = bargainCost(roll.strength, result.times);
  return (state.players[playerId]?.gold ?? 0) >= cost ? { outcome: 'pay', times: result.times, cost } : { outcome: 'broke', times: result.times, cost };
}

/** Si dos hexes son vecinos. */
const adjacent = (a: Hex, b: Hex): boolean => hexDistance(a, b) === 1;

/**
 * Por qué un líder no puede regatear con una ciudad, o null si puede (Avanzado, reglas 3, 3a.3 y 3b): hace falta el Avanzado, un
 * líder del jugador junto a una ciudad que aún guarde su leyenda y no sea de un monstruo, que no haya regateado ya este turno
 * ni con esa ciudad ayer, ni la haya atacado o explorado hoy, y que no sea una ciudad sin trato.
 */
export function bargainProblem(state: GameState, playerId: PlayerId, leaderId: UnitId, hex: Hex): string | null {
  if (!state.advanced) return 'Regatear es del Avanzado: activa el Avanzado en el panel de fases.';
  const player = state.players[playerId];
  if (!player) return `No hay ningún jugador "${playerId}".`;
  const leader = state.units[leaderId];
  if (!leader || leader.owner !== playerId) return `${leaderId} no es un líder de ${player.name}.`;
  if (leaderKindOf(leader) === null) return 'Solo un líder regatea (regla 3a).';
  const place = placeAt(hex);
  if (!place || place.kind !== 'city') return 'Se regatea con una ciudad.';
  const legend = legendAt(state, hex);
  if (!legend) return `${place.name} ya no guarda ninguna leyenda: no hay con qué regatear, se entra sin más.`;
  if (!adjacent(leader.hex, hex)) return `El líder tiene que estar junto a ${place.name} para regatear (regla 3a).`;
  if (legend.revealed && holdsMonster(state, hex)) return `${place.name} guarda un monstruo: con un monstruo no se regatea nunca (regla 3).`;
  if (knownDefense(state, hex).monster) return `${place.name} guarda un monstruo: con un monstruo no se regatea nunca (regla 3).`;
  const dealt = dealingsAt(state, hex);
  if (dealt.noDeal.includes(playerId)) return `${place.name} es una facción sin trato para ${player.name}: no se vuelve a regatear con ella (regla 3a.3).`;
  if (leader.bargainTurn === state.turn) return 'Un líder solo regatea una vez por turno (regla 3b).';
  const last = dealt.bargained[playerId];
  if (last !== undefined && last >= state.turn - 1) return last === state.turn ? `Ya se ha regateado con ${place.name} este turno (regla 3b).` : `No se regatea con ${place.name} el turno siguiente a haberlo hecho: se puede atacar (regla 3b).`;
  if (dealt.attacked && dealt.attacked.turn === state.turn && dealt.attacked.player === playerId) return `${place.name} ya se ha atacado este turno: no se regatea y se ataca el mismo turno (regla 3b).`;
  if (dealt.scouted && dealt.scouted.turn === state.turn && dealt.scouted.player === playerId) return `${place.name} ya se ha explorado este turno: no se explora y se regatea el mismo turno.`;
  return null;
}

/**
 * Las fichas que entran con el líder en la ciudad (regla 3a): las que él diga, de su jugador y en su mismo hex.
 */
export function accompanyProblem(state: GameState, playerId: PlayerId, leader: Unit, ids: readonly UnitId[]): string | null {
  for (const id of ids) {
    const unit = state.units[id];
    if (!unit || unit.owner !== playerId) return `${id} no es una ficha de ${state.players[playerId]?.name ?? playerId}.`;
    if (unit.hex.q !== leader.hex.q || unit.hex.r !== leader.hex.r) return `${id} no está con el líder.`;
    if (unit.carrier !== undefined) return `${id} va embarcada: no entra con el líder.`;
    if (id === leader.id) return 'El líder entra solo: no hace falta pedirlo.';
  }
  return new Set(ids).size === ids.length ? null : 'Una ficha aparece dos veces.';
}

// --- Explorar (regla 5) ----------------------------------------------------------------

/** La Túnica de los Ojos de un jugador que su líder puede usar (hoja MIT, REY), con su leyenda. */
export function eyesOf(state: GameState, playerId: PlayerId, leader: Unit, legendId?: string) {
  const player = state.players[playerId];
  const kind = leaderKindOf(leader);
  if (!player || !kind) return undefined;
  return itemsHeldBy(state, playerId).find((h) => h.item.category === 'robe' && h.item.code === 'REY' && (legendId === undefined || h.legend.id === legendId) && canUse(h.item, { alignment: player.alignment, kind }));
}

/**
 * Por qué una ficha no puede explorar una ciudad, o null si puede (Avanzado, regla 5): hace falta el Avanzado y una ficha del
 * jugador junto a una ciudad que aún guarde su leyenda, que no se haya explorado ya este turno ni se haya atacado ni regateado hoy.
 * Con la Túnica de los Ojos, solo un líder y sin tirar.
 */
export function scoutProblem(state: GameState, playerId: PlayerId, unitId: UnitId, hex: Hex, legendId?: string): string | null {
  if (!state.advanced) return 'Explorar es del Avanzado: activa el Avanzado en el panel de fases.';
  const player = state.players[playerId];
  if (!player) return `No hay ningún jugador "${playerId}".`;
  const unit = state.units[unitId];
  if (!unit || unit.owner !== playerId) return `${unitId} no es una ficha de ${player.name}.`;
  if (unit.carrier !== undefined) return 'Una ficha embarcada no explora.';
  const place = placeAt(hex);
  if (!place || place.kind !== 'city') return 'Se explora una ciudad.';
  const legend = legendAt(state, hex);
  if (!legend) return `${place.name} ya no guarda ninguna leyenda: no hay nada que explorar.`;
  if (!adjacent(unit.hex, hex)) return `La ficha tiene que estar junto a ${place.name} para explorarla (regla 5).`;
  if (legendId !== undefined && !eyesOf(state, playerId, unit, legendId)) return `${player.name} no tiene una Túnica de los Ojos que ${leaderKindOf(unit) !== null ? 'este líder pueda usar' : 'una ficha corriente pueda usar: solo la usa un líder'}.`;
  const dealt = dealingsAt(state, hex);
  if (dealt.scouted && dealt.scouted.turn === state.turn) return `${place.name} ya se ha explorado este turno (regla 5).`;
  if (dealt.attacked && dealt.attacked.turn === state.turn && dealt.attacked.player === playerId) return `${place.name} ya se ha atacado este turno: no se explora y se ataca el mismo turno (regla 5).`;
  if (dealt.bargained[playerId] === state.turn) return `Ya se ha regateado con ${place.name} este turno.`;
  return null;
}
