import { createGame, dispatch, type Alignment, type Command, type Game, type Hex } from '@lw/engine';
import { PLACES, type Place } from './mapData.ts';

/**
 * Partida de estreno: Delvor (Orden, imperio 2) contra Lavidian (Caos,
 * imperio 1), con las reglas 5a.2, 5b.2, 9, 17 y 23.
 */

export const ESTRENO_NAME = 'Estreno: Delvor contra Lavidian';

/** Un asiento de la mesa: quién juega, con qué alineamiento y en qué imperio empieza (regla 23a). */
export interface Seat {
  readonly id: string;
  readonly name: string;
  readonly alignment: Alignment;
  /** Imperio del 1 al 6; su capital es la ciudad de partida y lleva castillo. */
  readonly empire: number;
}

export const EMPIRES = [1, 2, 3, 4, 5, 6] as const;

/** La capital de un imperio. */
export const capitalOf = (empire: number): Place => {
  const capital = PLACES.find((p) => p.empire === empire && p.capital);
  if (!capital) throw new Error(`El imperio ${empire} no tiene capital.`);
  return capital;
};

/** Los dos primeros jugadores del estreno: Delvor (Orden, imperio 2) contra Lavidian (Caos, imperio 1). */
export const ESTRENO_SEATS: readonly Seat[] = [
  { id: 'orden', name: 'Orden', alignment: 'order', empire: 2 },
  { id: 'caos', name: 'Caos', alignment: 'chaos', empire: 1 },
];

/** Por qué estos asientos no valen para empezar, o null si valen (reglas 20 y 23a). */
export function seatsProblem(seats: readonly Seat[]): string | null {
  if (seats.length < 2 || seats.length > 6) return 'La partida es de dos a seis jugadores.';
  if (seats.some((s) => s.name.trim() === '')) return 'Todos los jugadores necesitan un nombre.';
  if (new Set(seats.map((s) => s.name.trim())).size !== seats.length) return 'Dos jugadores no pueden llamarse igual.';
  if (new Set(seats.map((s) => s.empire)).size !== seats.length) return 'Cada jugador necesita un imperio distinto.';
  for (const a of ['order', 'neutral', 'chaos'] as const) {
    if (seats.filter((s) => s.alignment === a).length > 2) return 'Solo hay dos juegos de fichas de cada alineamiento: como mucho dos jugadores de uno (regla 20).';
  }
  return null;
}

/** Quién controla qué al empezar: con seis jugadores, solo su capital (regla 23b); con menos, todo su imperio (regla 23a). */
export function startingControl(seats: readonly Seat[]): { readonly hex: Hex; readonly owner: string }[] {
  return seats.flatMap((seat) =>
    PLACES.filter((p) => p.kind !== 'ruins' && p.empire === seat.empire && (seats.length < 6 || p.capital)).map((p) => ({ hex: p.hex, owner: seat.id })),
  );
}

/** Quién controla qué en el estreno: las ciudades y pueblos de cada imperio. Sirve para apuntar el control de partidas guardadas antes de los ingresos. */
export const ESTRENO_CONTROL: readonly { readonly hex: Hex; readonly owner: string }[] = startingControl(ESTRENO_SEATS);

/** Ejército inicial: el Wizard trae 2 ballesteros y el Lord 3 de infantería ligera. Se apilan con el Lord encima. */
const STARTING_UNITS = ['man-crossbow', 'man-crossbow', 'man-light-infantry', 'man-light-infantry', 'man-light-infantry', 'wizard', 'lord'];

/** Semilla nueva para cada partida, para que el reparto de leyendas no se repita. */
export function randomSeed(): string {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function must(game: Game, command: Command): Game {
  const result = dispatch(game, command);
  if (!result.ok) throw new Error(result.error);
  return result.game;
}

/**
 * Prepara una partida de dos a seis jugadores (reglas 23a a 23f): cada uno con su Lord y su Wizard, el tesoro
 * inicial, un castillo en su capital, sus ciudades y las leyendas repartidas. Los asientos van en el orden de
 * juego.
 */
export function setupGame(seed: string, seats: readonly Seat[]): Game {
  const problem = seatsProblem(seats);
  if (problem) throw new Error(problem);
  let game = createGame(seed);
  for (const seat of seats) {
    const capital = capitalOf(seat.empire).hex;
    game = must(game, { type: 'joinPlayer', playerId: seat.id, name: seat.name.trim(), alignment: seat.alignment });
    game = must(game, { type: 'adjustGold', playerId: seat.id, amount: 195, reason: 'Tesoro inicial: Lord 120 y Wizard 75' });
    for (const kind of STARTING_UNITS) game = must(game, { type: 'placeUnit', owner: seat.id, kind, hex: capital });
  }
  for (const seat of seats) game = must(game, { type: 'placeCastle', hex: capitalOf(seat.empire).hex, owner: seat.id });
  game = must(game, { type: 'setControl', places: startingControl(seats) });

  // Con menos de seis jugadores, cada uno recibe una leyenda por ciudad de su imperio (regla 23f); con seis, una cada
  // uno. Las demás ciudades y las dos ruinas reciben una boca abajo.
  const cities = PLACES.filter((p) => p.kind === 'city');
  const mine = (empire: number) => cities.filter((c) => c.empire === empire);
  const six = seats.length === 6;
  const deals = seats.map((s) => ({ playerId: s.id, cities: six ? 1 : mine(s.empire).length }));
  const taken = new Set(seats.map((s) => (six ? capitalOf(s.empire).id : null)));
  const owned = new Set<number>(six ? [] : seats.map((s) => s.empire));
  const spots = [...cities.filter((c) => !taken.has(c.id) && (c.empire === null || !owned.has(c.empire))), ...PLACES.filter((p) => p.kind === 'ruins')].map((p) => p.hex);
  return must(game, { type: 'setUpLegends', deals, spots });
}

export const setupEstreno = (seed: string): Game => setupGame(seed, ESTRENO_SEATS);

/** Nombre de una partida nueva. */
export function gameName(seats: readonly Seat[]): string {
  const same = seats.length === ESTRENO_SEATS.length && seats.every((s, i) => s.id === ESTRENO_SEATS[i]!.id && s.empire === ESTRENO_SEATS[i]!.empire);
  return same ? ESTRENO_NAME : `${seats.length} jugadores: ${seats.map((s) => s.name.trim()).join(', ')}`.slice(0, 80);
}
