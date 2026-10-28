import { MONSTERS, type MonsterId } from './legends.ts';
import type { Alignment } from './state.ts';

/**
 * Catálogo de tipos de ficha.
 *
 * Fuerzas y movimiento de las fichas y de la historia del reglamento; coste y
 * mantenimiento de la tabla de costes (UCT); fuerza de proyectil de la tabla
 * de misiles del Avanzado.
 */

export type Race = 'man' | 'elf' | 'orc' | 'dwarf' | 'creature' | 'dragon' | 'leader' | 'none';

/** Dibujo de la ficha: el símbolo del recuadro superior de las fichas originales. */
export type UnitSymbol =
  | 'light-infantry'
  | 'heavy-infantry'
  | 'bow'
  | 'crossbow'
  | 'light-horse'
  | 'medium-horse'
  | 'heavy-horse'
  | 'lord'
  | 'wizard'
  | 'fleet'
  | 'dragon'
  | 'ent'
  | 'troll'
  | 'giant'
  | 'flyer'
  | 'city-defense'
  | 'monster';

export interface UnitType {
  readonly id: string;
  readonly name: string;
  readonly race: Race;
  readonly attack: number;
  readonly defense: number;
  readonly move: number;
  /** Alineamientos que pueden contratarla (regla 13c). Vacío: no se contrata. */
  readonly alignments: readonly Alignment[];
  /** Coste en GT; null si no tiene precio fijo (dragones, flotas de transporte, líderes). */
  readonly cost: number | null;
  /** Mantenimiento en GT cada tres meses (Opcional); null si no tiene fijo. */
  readonly upkeep: number | null;
  readonly symbol: UnitSymbol;
  /** Letra junto al símbolo: raza (E, O, D) o color del dragón. */
  readonly mark?: string;
  /** Unidad especial: solo se encuentra con tirada en cierto terreno (regla 13a.1). */
  readonly special?: true;
  /** Se mueve por aire (regla 7d). */
  readonly air?: true;
  /** Fuerza de proyectil (Avanzado, regla 7b.1). */
  readonly missile?: number;
  /** Guardia de un líder por un objeto (hoja MIT): no se contrata, no sufre atrición ni cuesta mantenimiento. */
  readonly guard?: true;
}

const ALL: readonly Alignment[] = ['order', 'neutral', 'chaos'];
const ORDER: readonly Alignment[] = ['order'];
const NEUTRAL: readonly Alignment[] = ['neutral'];
const CHAOS: readonly Alignment[] = ['chaos'];

export const UNIT_TYPES: readonly UnitType[] = [
  // Líderes (regla 5): no se contratan.
  { id: 'lord', name: 'Lord', race: 'leader', attack: 0, defense: 0, move: 10, alignments: [], cost: null, upkeep: null, symbol: 'lord' },
  { id: 'wizard', name: 'Wizard', race: 'leader', attack: 0, defense: 0, move: 10, alignments: [], cost: null, upkeep: null, symbol: 'wizard' },

  // Hombres: de los tres alineamientos.
  { id: 'man-light-infantry', name: 'Infantería ligera', race: 'man', attack: 4, defense: 3, move: 3, alignments: ALL, cost: 4, upkeep: 2, symbol: 'light-infantry' },
  { id: 'man-heavy-infantry', name: 'Infantería pesada', race: 'man', attack: 5, defense: 4, move: 3, alignments: ALL, cost: 5, upkeep: 3, symbol: 'heavy-infantry' },
  { id: 'man-bow', name: 'Arqueros', race: 'man', attack: 2, defense: 2, move: 4, alignments: ALL, cost: 4, upkeep: 2, symbol: 'bow', missile: 1 },
  { id: 'man-crossbow', name: 'Ballesteros', race: 'man', attack: 4, defense: 2, move: 4, alignments: ALL, cost: 5, upkeep: 3, symbol: 'crossbow', missile: 2 },
  { id: 'man-light-horse', name: 'Caballería ligera', race: 'man', attack: 3, defense: 3, move: 10, alignments: ALL, cost: 6, upkeep: 3, symbol: 'light-horse' },
  { id: 'man-medium-horse', name: 'Caballería media', race: 'man', attack: 5, defense: 4, move: 8, alignments: ALL, cost: 8, upkeep: 4, symbol: 'medium-horse' },
  { id: 'man-heavy-horse', name: 'Caballería pesada', race: 'man', attack: 7, defense: 5, move: 6, alignments: ALL, cost: 10, upkeep: 5, symbol: 'heavy-horse' },

  // Elfos: Orden.
  { id: 'elf-infantry', name: 'Infantería élfica', race: 'elf', attack: 4, defense: 4, move: 4, alignments: ORDER, cost: 5, upkeep: 3, symbol: 'heavy-infantry', mark: 'E' },
  { id: 'elf-bow', name: 'Arqueros élficos', race: 'elf', attack: 4, defense: 2, move: 4, alignments: ORDER, cost: 5, upkeep: 3, symbol: 'bow', mark: 'E', missile: 1.5 },
  { id: 'elf-light-horse', name: 'Caballería élfica', race: 'elf', attack: 3, defense: 3, move: 10, alignments: ORDER, cost: 7, upkeep: 4, symbol: 'light-horse', mark: 'E' },

  // Orcos: Caos.
  { id: 'orc-light-infantry', name: 'Infantería ligera orca', race: 'orc', attack: 3, defense: 3, move: 3, alignments: CHAOS, cost: 3, upkeep: 2, symbol: 'light-infantry', mark: 'O' },
  { id: 'orc-heavy-infantry', name: 'Igrash (infantería pesada orca)', race: 'orc', attack: 5, defense: 5, move: 3, alignments: CHAOS, cost: 5, upkeep: 3, symbol: 'heavy-infantry', mark: 'O' },
  { id: 'orc-bow', name: 'Arqueros orcos', race: 'orc', attack: 3, defense: 3, move: 3, alignments: CHAOS, cost: 4, upkeep: 2, symbol: 'bow', mark: 'O', missile: 1 },

  // Enanos: Neutralidad.
  { id: 'dwarf-light-infantry', name: 'Infantería ligera enana', race: 'dwarf', attack: 4, defense: 5, move: 2, alignments: NEUTRAL, cost: 4, upkeep: 2, symbol: 'light-infantry', mark: 'D' },
  { id: 'dwarf-heavy-infantry', name: 'Infantería pesada enana', race: 'dwarf', attack: 5, defense: 6, move: 2, alignments: NEUTRAL, cost: 5, upkeep: 3, symbol: 'heavy-infantry', mark: 'D' },

  // Unidades especiales (regla 13a.1).
  { id: 'ent', name: 'Ents', race: 'creature', attack: 7, defense: 8, move: 2, alignments: ORDER, cost: 0, upkeep: 0, symbol: 'ent', special: true },
  { id: 'roc', name: 'Rocs', race: 'creature', attack: 5, defense: 5, move: 16, alignments: ORDER, cost: 10, upkeep: 5, symbol: 'flyer', mark: 'r', special: true, air: true },
  { id: 'troll', name: 'Trolls', race: 'creature', attack: 8, defense: 6, move: 4, alignments: CHAOS, cost: 10, upkeep: 5, symbol: 'troll', special: true },
  { id: 'skorre', name: 'Skorres', race: 'creature', attack: 4, defense: 4, move: 16, alignments: CHAOS, cost: 9, upkeep: 5, symbol: 'flyer', mark: 'S', special: true, air: true },
  { id: 'giant', name: 'Gigantes', race: 'creature', attack: 7, defense: 7, move: 4, alignments: NEUTRAL, cost: 10, upkeep: 5, symbol: 'giant', special: true, missile: 2.5 },
  { id: 'narque', name: 'Narques', race: 'creature', attack: 3, defense: 7, move: 12, alignments: NEUTRAL, cost: 9, upkeep: 5, symbol: 'flyer', mark: 'N', special: true, air: true },

  // Dragones: se pagan con un objeto mágico o 10 GT por la tirada de un dado (regla 13a.2.1).
  { id: 'dragon-gold', name: 'Dragón de oro', race: 'dragon', attack: 15, defense: 15, move: 8, alignments: ORDER, cost: null, upkeep: null, symbol: 'dragon', mark: 'G', special: true, air: true },
  { id: 'dragon-silver', name: 'Dragón de plata', race: 'dragon', attack: 9, defense: 12, move: 8, alignments: ORDER, cost: null, upkeep: null, symbol: 'dragon', mark: 'S', special: true, air: true },
  { id: 'dragon-red', name: 'Dragón rojo', race: 'dragon', attack: 12, defense: 12, move: 8, alignments: CHAOS, cost: null, upkeep: null, symbol: 'dragon', mark: 'R', special: true, air: true },
  { id: 'dragon-green', name: 'Dragón verde', race: 'dragon', attack: 9, defense: 12, move: 8, alignments: CHAOS, cost: null, upkeep: null, symbol: 'dragon', mark: 'V', special: true, air: true },
  { id: 'dragon-purple', name: 'Dragones púrpura', race: 'dragon', attack: 9, defense: 9, move: 8, alignments: CHAOS, cost: null, upkeep: null, symbol: 'dragon', mark: 'P', special: true, air: true },
  { id: 'dragon-black', name: 'Dragones negros', race: 'dragon', attack: 6, defense: 9, move: 8, alignments: CHAOS, cost: null, upkeep: null, symbol: 'dragon', mark: 'B', special: true, air: true },

  // Guardias de un líder por un objeto (hoja MIT): la guardia de roc de la Túnica de las Águilas, la de halcón de la
  // Túnica de los Halcones y los Elementales de la Jarra. No se contratan.
  { id: 'eagle-guard', name: 'Guardia de roc', race: 'creature', attack: 5, defense: 5, move: 16, alignments: [], cost: null, upkeep: null, symbol: 'flyer', mark: 'r', air: true, guard: true },
  { id: 'hawk-guard', name: 'Guardia de halcón', race: 'creature', attack: 4, defense: 4, move: 16, alignments: [], cost: null, upkeep: null, symbol: 'flyer', mark: 'h', air: true, guard: true },
  { id: 'elementals', name: 'Elementales de la Jarra', race: 'creature', attack: 10, defense: 14, move: 10, alignments: [], cost: null, upkeep: null, symbol: 'giant', mark: 'J', guard: true },

  // Flota de transporte (regla 7c): se paga 1 GT por unidad embarcada.
  { id: 'transport-fleet', name: 'Flota de transporte', race: 'none', attack: 0, defense: 4, move: 16, alignments: ALL, cost: null, upkeep: null, symbol: 'fleet' },

  // Flota de guerra (Avanzado, regla 6b): 20 GT, no lleva fichas, no sufre la atrición y combate con otras flotas.
  { id: 'war-fleet', name: 'Flota de guerra', race: 'none', attack: 0, defense: 4, move: 16, alignments: ALL, cost: 20, upkeep: 10, symbol: 'fleet' },

  // Defensas de ciudad (regla 10a): aparecen al atacar una ciudad, no se contratan.
  { id: 'city-defense-4', name: 'Defensa de ciudad', race: 'none', attack: 4, defense: 4, move: 0, alignments: [], cost: null, upkeep: null, symbol: 'city-defense' },
  { id: 'city-defense-2', name: 'Defensa de ciudad', race: 'none', attack: 2, defense: 2, move: 0, alignments: [], cost: null, upkeep: null, symbol: 'city-defense' },
  { id: 'city-defense-1', name: 'Defensa de ciudad', race: 'none', attack: 1, defense: 1, move: 0, alignments: [], cost: null, upkeep: null, symbol: 'city-defense' },
];

/** Ficha de un monstruo de leyenda (regla 10e): una sola ficha con la fuerza que lleva impresa. */
export const monsterKind = (id: MonsterId): string => `monster-${id}`;

/**
 * Las fichas de monstruo no se contratan ni salen en el catálogo: aparecen en
 * una ciudad al atacarla, con su letra de la tabla de monstruos.
 */
const MONSTER_TYPES: readonly UnitType[] = Object.values(MONSTERS).map((m) => ({
  id: monsterKind(m.id),
  name: m.name,
  race: 'creature',
  attack: m.attack,
  defense: m.defense,
  move: 0,
  alignments: [],
  cost: null,
  upkeep: null,
  symbol: 'monster',
  mark: m.id,
}));

const BY_ID = new Map([...UNIT_TYPES, ...MONSTER_TYPES].map((t) => [t.id, t]));

export const unitType = (id: string): UnitType | undefined => BY_ID.get(id);

export const isUnitKind = (id: string): boolean => BY_ID.has(id);

/** "4-3-3": ataque, defensa y movimiento, como en la ficha. */
export const strengthLabel = (t: UnitType): string => `${t.attack}-${t.defense}-${t.move}`;
