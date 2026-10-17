/**
 * Tabla de efectos del terreno (TEC) y lo que se deriva de ella: el coste de
 * mover a un hex (regla 7b) y la ventaja del defensor (reglas 8e y 9).
 *
 * Transcrita de la hoja de la tabla (página 83 del PDF), contrastada con la
 * imagen. Donde la tabla y el texto de las reglas no coinciden se sigue el
 * texto, que trae ejemplos resueltos, y se anota.
 */

/** Terreno de fondo de un hex. Carreteras, caminos y ríos van aparte. */
export type Terrain = 'clear' | 'woods' | 'desert' | 'mountain' | 'swamp' | 'city' | 'coast' | 'sea' | 'lake';

export interface TerrainEffect {
  readonly name: string;
  /** MP para entrar. null: no se puede entrar a pie (mar y lagos, solo en barco). */
  readonly moveCost: number | null;
  /** Columnas a la izquierda para quien defiende en este terreno. */
  readonly columnShift: number;
  /** Defensa que suma cada ficha que defiende aquí. */
  readonly defensePerUnit: number;
  readonly note?: string;
}

export const TERRAIN: Readonly<Record<Terrain, TerrainEffect>> = {
  clear: { name: 'Claro', moveCost: 1, columnShift: 0, defensePerUnit: 0 },
  woods: { name: 'Bosque', moveCost: 2, columnShift: 1, defensePerUnit: 0 },
  desert: { name: 'Desierto', moveCost: 2, columnShift: 0, defensePerUnit: 0 },
  mountain: { name: 'Montaña', moveCost: 3, columnShift: 1, defensePerUnit: 0 },
  swamp: {
    name: 'Pantano',
    moveCost: 3,
    columnShift: 1,
    defensePerUnit: 0,
    note: 'La tabla pone "3 (non-horse)". La caballería no entra: la regla de nieve (7c) solo la deja pisar pantano helado, y la elimina si se deshiela con ella dentro.',
  },
  // Las ciudades cuentan como carretera para entrar, vengas de donde vengas (regla 7b.6).
  city: { name: 'Ciudad', moveCost: 0.5, columnShift: 1, defensePerUnit: 1 },
  coast: { name: 'Costa', moveCost: 1, columnShift: 0, defensePerUnit: 0 },
  sea: { name: 'Mar', moveCost: null, columnShift: 0, defensePerUnit: 0, note: 'Solo en barco o transbordador.' },
  lake: { name: 'Lago', moveCost: null, columnShift: 0, defensePerUnit: 0, note: 'Solo en barco o transbordador.' },
};

/** Siguiendo una carretera, cada hex cuesta medio MP (regla 7b.1). */
export const ROAD_COST = 0.5;
/** Siguiendo un camino, cada hex cuesta 1 MP sea cual sea el terreno (regla 7b.2). */
export const TRAIL_COST = 1;
/** Cruzar un río cuesta 2 MP más que el hex al que se entra (regla 7b.3). */
export const RIVER_CROSSING_COST = 2;

/** Castillo (regla 9): caben cinco fichas de combate; cada una suma 1 a su defensa, y se ataca con dos columnas a la izquierda. */
export const CASTLE = { capacity: 5, defensePerUnit: 1, columnShift: 2 } as const;

/** Un paso de un hex al vecino. */
export interface MoveStep {
  /** Terreno de fondo del hex al que se entra. */
  readonly terrain: Terrain;
  /** Se va por la misma carretera desde el hex anterior. */
  readonly alongRoad?: boolean;
  /** Se va por el mismo camino desde el hex anterior. */
  readonly alongTrail?: boolean;
  /** El lado del hex que se cruza es un río; si hay puente, no cuesta de más (regla 7b.31). */
  readonly river?: 'none' | 'river' | 'bridge';
}

/**
 * MP que cuesta un paso (regla 7b). Siguiendo una carretera cuesta medio MP,
 * y siguiendo un camino, 1 MP; si se entra en la carretera o el camino desde
 * otro sitio, se paga el terreno. Las ciudades cuestan medio MP siempre.
 * Devuelve null si no se puede entrar.
 */
export function stepCost(step: MoveStep): number | null {
  const base = TERRAIN[step.terrain].moveCost;
  if (base === null) return null;
  let cost = base;
  if (step.terrain !== 'city') {
    if (step.alongRoad) cost = ROAD_COST;
    else if (step.alongTrail) cost = TRAIL_COST;
  }
  return step.river === 'river' ? cost + RIVER_CROSSING_COST : cost;
}

/**
 * Si una ficha puede dar un paso con los MP que le quedan. Aunque no le
 * lleguen, siempre puede mover un hex si es lo único que mueve en el turno
 * (regla 7b.5).
 */
export function canStep(remaining: number, cost: number | null, firstAndOnlyStep = false): boolean {
  if (cost === null) return false;
  return cost <= remaining || firstAndOnlyStep;
}

/** Dónde defienden las fichas atacadas. */
export type DefensePosition = 'open' | 'city' | 'castle';

export interface DefenseSituation {
  /** Terreno de fondo del hex del defensor (las carreteras y caminos no cuentan, regla 8e.3). */
  readonly terrain: Terrain;
  readonly position: DefensePosition;
  /**
   * Si hay un río entre el defensor y los atacantes. Solo da ventaja si todos
   * los atacantes lo cruzan; si alguno ataca desde un lado sin río, no hay
   * ventaja aunque haya puente (regla 8e.2).
   */
  readonly river?: 'all' | 'some' | 'none';
  /**
   * Ataque "en rosquilla" (regla 9i): las fichas de la ciudad atacadas a la
   * vez desde el castillo y desde fuera pierden el +1 de defensa, pero no el
   * desplazamiento de columna.
   */
  readonly doughnut?: boolean;
}

/**
 * Columnas a la izquierda a favor del defensor. El castillo sustituye a la
 * ciudad (dos columnas, no tres: regla 9h). El río suma una más (regla 8e.2).
 *
 * La TEC pone "+3" de defensa para el río, pero la regla 8e.2 y su ejemplo
 * hablan de una columna a la izquierda: se sigue la regla.
 */
export function defenseColumnShift(s: DefenseSituation): number {
  const place = s.position === 'castle' ? CASTLE.columnShift : s.position === 'city' ? TERRAIN.city.columnShift : TERRAIN[s.terrain].columnShift;
  return place + (s.river === 'all' ? 1 : 0);
}

/**
 * Defensa total: la suma de las fichas más el +1 por ficha de la ciudad o el
 * castillo. `unbonused` son las fichas que no reciben ese +1: el monstruo de
 * una leyenda no lo recibe, las defensas de ciudad sí (regla 10e).
 */
export function defenseStrength(defenses: readonly number[], s: Pick<DefenseSituation, 'position' | 'doughnut'> & { readonly unbonused?: number }): number {
  const base = defenses.reduce((a, b) => a + b, 0);
  const perUnit = s.position === 'castle' ? CASTLE.defensePerUnit : s.position === 'city' && !s.doughnut ? TERRAIN.city.defensePerUnit : 0;
  return base + perUnit * Math.max(0, defenses.length - (s.unbonused ?? 0));
}
