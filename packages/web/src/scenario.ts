import { createGame, dispatch, type Command, type Game, type Hex } from '@lw/engine';
import { PLACES, placeById } from './mapData.ts';

/**
 * Partida de estreno: Delvor (Orden, imperio 2) contra Lavidian (Caos,
 * imperio 1), con las reglas 5a.2, 5b.2, 9, 17 y 23.
 */

export const ESTRENO_NAME = 'Estreno: Delvor contra Lavidian';

const SIDES = [
  { id: 'orden', name: 'Orden', alignment: 'order', empire: 2, capital: 'delvor' },
  { id: 'caos', name: 'Caos', alignment: 'chaos', empire: 1, capital: 'lavidian' },
] as const;

/** Quién controla qué al empezar: cada bando, las ciudades y pueblos de su imperio (regla 23a). */
export const ESTRENO_CONTROL: readonly { readonly hex: Hex; readonly owner: string }[] = SIDES.flatMap((side) =>
  PLACES.filter((p) => p.kind !== 'ruins' && p.empire === side.empire).map((p) => ({ hex: p.hex, owner: side.id })),
);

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

export function setupEstreno(seed: string): Game {
  let game = createGame(seed);
  for (const side of SIDES) {
    const capital = placeById(side.capital).hex;
    game = must(game, { type: 'joinPlayer', playerId: side.id, name: side.name, alignment: side.alignment });
    game = must(game, { type: 'adjustGold', playerId: side.id, amount: 195, reason: 'Tesoro inicial: Lord 120 y Wizard 75' });
    for (const kind of STARTING_UNITS) game = must(game, { type: 'placeUnit', owner: side.id, kind, hex: capital });
  }
  for (const side of SIDES) game = must(game, { type: 'placeCastle', hex: placeById(side.capital).hex, owner: side.id });

  // Cada bando controla las ciudades y pueblos de su imperio (regla 23a): de ahí salen sus ingresos.
  game = must(game, { type: 'setControl', places: ESTRENO_CONTROL });

  // Cada jugador recibe una leyenda por ciudad de su imperio; las ciudades
  // neutrales y las dos ruinas reciben una boca abajo.
  const playerEmpires = new Set<number>(SIDES.map((s) => s.empire));
  const cities = PLACES.filter((p) => p.kind === 'city');
  const deals = SIDES.map((s) => ({ playerId: s.id, cities: cities.filter((c) => c.empire === s.empire).length }));
  const spots = [...cities.filter((c) => c.empire === null || !playerEmpires.has(c.empire)), ...PLACES.filter((p) => p.kind === 'ruins')].map((p) => p.hex);
  return must(game, { type: 'setUpLegends', deals, spots });
}
