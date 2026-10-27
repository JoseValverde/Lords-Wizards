/**
 * Impuestos y rebeliones (Avanzado, reglas 1 y 2): cobrar el doble o el triple de GT a una ciudad propia, con el riesgo de que
 * se rebele.
 *
 * Son cálculos puros sobre el estado. Cobrar impuestos (taxCity) y la tirada de la rebelión van como órdenes del motor, para
 * que queden en el registro y se rehagan al importar un fichero. Las tropas rebeldes son fichas de defensa sin dueño,
 * marcadas con `rebel`; luchan contra la guarnición con las reglas de la batalla.
 */

import { turnInfo } from './calendar.ts';
import { cityDefenseUnits, castleAt } from './cities.ts';
import { hexEquals, hexKey, type Hex } from './hex.ts';
import { placeAt } from './places.ts';
import type { GameState, PlayerId, TaxRecord, Unit } from './state.ts';

/** Lo que declara el jugador: cobrar el doble o el triple (regla 1a). */
export type TaxStated = 2 | 3;

export const TAX_STATES: readonly TaxStated[] = [2, 3];

/** Lo que sale en la tabla: cuántas veces el valor de la ciudad se cobra (x0 a x3), y si hay rebelión (el asterisco). */
export interface TaxOutcome {
  readonly times: 0 | 1 | 2 | 3;
  readonly rebellion: boolean;
}

const o = (times: TaxOutcome['times'], rebellion = false): TaxOutcome => ({ times, rebellion });

/** Tabla de impuestos y rebeliones (hoja de tablas, página 80): por lo declarado y el dado. Transcrita de la imagen. */
const TAX_TABLE: Readonly<Record<TaxStated, readonly TaxOutcome[]>> = {
  2: [o(2), o(2), o(2, true), o(1, true), o(1, true), o(1, true)],
  3: [o(3), o(3, true), o(1, true), o(1, true), o(1, true), o(0, true)],
};

export function taxOutcome(stated: TaxStated, die: number): TaxOutcome {
  if (!Number.isInteger(die) || die < 1 || die > 6) throw new Error(`Dado no válido: ${die}`);
  return TAX_TABLE[stated][die - 1]!;
}

/** Las seis casillas de una columna de la tabla, para enseñarlas. */
export const taxRow = (stated: TaxStated): readonly TaxOutcome[] => TAX_TABLE[stated];

/** "x2", "x1*", "x0*": como se escribe en la hoja. */
export const taxOutcomeText = (outcome: TaxOutcome): string => `x${outcome.times}${outcome.rebellion ? '*' : ''}`;

// --- Qué ciudades se pueden cobrar ---------------------------------------------

/** Las tropas rebeldes de un hex. */
export const rebelsAt = (state: GameState, hex: Hex): Unit[] => Object.values(state.units).filter((u) => u.rebel === true && hexEquals(u.hex, hex));

/** Una ciudad en manos de los rebeldes: no da ingresos hasta que su dueño la recupere (regla 2a). */
export const isRebelHeld = (state: GameState, hex: Hex): boolean => rebelsAt(state, hex).length > 0;

/** Lo que multiplica a una ciudad este turno por los impuestos que se le han cobrado (1 si no se le han cobrado). */
export function taxMultiplier(state: GameState, hex: Hex): number {
  const record = state.taxes[hexKey(hex)];
  return record && record.turn === state.turn ? record.times : 1;
}

/**
 * Por qué una ciudad no se puede cobrar con el doble o el triple, o null si se puede (Avanzado, reglas 1, 1a.1 y 1a.4):
 * hace falta el Avanzado y el final del mes, una ciudad propia (no un pueblo) que no se haya cobrado ya este mes ni esté
 * en manos de los rebeldes, antes de cobrar los ingresos.
 */
export function taxProblem(state: GameState, playerId: PlayerId, hex: Hex, stated: number): string | null {
  if (!state.advanced) return 'Los impuestos son del Avanzado: activa el Avanzado en el panel de fases.';
  if (stated !== 2 && stated !== 3) return 'Se cobra el doble o el triple.';
  if (!turnInfo(state.turn).endsMonth) return 'Los impuestos se cobran al acabar el mes, cada dos turnos (reglas 1 y 17b).';
  const place = placeAt(hex);
  if (!place || place.kind === 'ruins') return 'Los impuestos se cobran a una ciudad.';
  if (place.kind === 'village') return `${place.name} es un pueblo: no se puede cobrar doble ni triple (regla 1a.4).`;
  if (state.control[hexKey(hex)] !== playerId) return `${place.name} no es de ${state.players[playerId]?.name ?? playerId}: solo se cobran impuestos a ciudades propias (regla 1a.1).`;
  if (isRebelHeld(state, hex)) return `${place.name} está en manos de los rebeldes: no paga hasta que se recupere (regla 2a).`;
  const done = state.taxes[hexKey(hex)];
  if (done && done.turn === state.turn) return `A ${place.name} ya se le han cobrado impuestos este mes (regla 1a.1).`;
  if (state.incomeTurn[playerId] === state.turn) return 'Ya se han cobrado los ingresos de este mes: no se pueden cobrar más impuestos (regla 1a.1).';
  return null;
}

/** Las ciudades a las que un jugador puede cobrar impuestos extra ahora. */
export function taxableCities(state: GameState, playerId: PlayerId): Hex[] {
  return Object.keys(state.control)
    .filter((key) => state.control[key] === playerId)
    .map((key) => {
      const [q, r] = key.split(',').map(Number) as [number, number];
      return { q, r };
    })
    .filter((hex) => taxProblem(state, playerId, hex, 2) === null);
}

// --- La rebelión (regla 2) ---------------------------------------------------------

/** Fuerza de los rebeldes: el dado por el valor de la ciudad (regla 2). */
export const rebelStrength = (die: number, value: number): number => die * value;

/**
 * Las fichas rebeldes que salen, siempre las mayores posibles: de 4, de 2 y de 1, como las defensas de ciudad (reglas 2 y 10a.1):
 * con 5, una de 4 y una de 1.
 */
export const rebelUnits = (strength: number): string[] => cityDefenseUnits(strength);

/**
 * Dónde aparecen las fichas rebeldes en el hex (regla 2a): en la ciudad. Si hay castillo y ningún ficha en el hex, la ficha más
 * fuerte se pone bajo el castillo y las demás fuera; si solo hay una, se queda en la ciudad.
 */
export function rebelPlacement(state: GameState, hex: Hex, kinds: readonly string[]): { readonly kind: string; readonly inCastle: boolean }[] {
  const garrison = Object.values(state.units).filter((u) => hexEquals(u.hex, hex) && u.carrier === undefined);
  const underCastle = castleAt(state, hex) !== undefined && garrison.length === 0 && kinds.length > 1;
  return kinds.map((kind, i) => ({ kind, inCastle: underCastle && i === 0 }));
}

/** Si un jugador tiene fichas en una ciudad con rebeldes: la guarnición que tiene que combatirlos (regla 2b). */
export const garrisonAt = (state: GameState, hex: Hex): Unit[] => Object.values(state.units).filter((u) => u.owner !== null && u.rebel !== true && u.carrier === undefined && hexEquals(u.hex, hex));

export type { TaxRecord };
