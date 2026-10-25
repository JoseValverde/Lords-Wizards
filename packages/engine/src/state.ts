import type { EndReason, GameMode, PhaseId } from './flow.ts';
import type { Hex } from './hex.ts';
import type { LegendCounter } from './legends.ts';
import type { RngState } from './rng.ts';

export type Alignment = 'order' | 'neutral' | 'chaos';

export const ALIGNMENTS: readonly Alignment[] = ['order', 'neutral', 'chaos'];

export type PlayerId = string;
export type UnitId = string;

export interface Player {
  readonly id: PlayerId;
  readonly name: string;
  readonly alignment: Alignment;
  /** Talentos de Oro (GT) en caja. */
  readonly gold: number;
}

export interface Unit {
  readonly id: UnitId;
  /** null para lo que no es de ningún jugador: defensas de ciudad, monstruos, rebeldes. */
  readonly owner: PlayerId | null;
  /** Tipo de ficha, del catálogo de units.ts. */
  readonly kind: string;
  readonly hex: Hex;
  /** Altura en la pila: la ficha que llega a un hex se pone encima. */
  readonly z: number;
  /** MP gastados en el turno en curso; vuelven a 0 al pasar el turno. */
  readonly mpSpent: number;
  /** Turno en que se contrató, si se contrató: ese turno no sufre atrición (regla 14). */
  readonly hiredTurn?: number;
  /** Dentro del castillo del hex (regla 9): +1 de defensa, y no se retira del combate. */
  readonly inCastle?: true;
  /** Nivel de un líder (reglas 5a.1 y 5b.1). Sin él, nivel 1: así las partidas anteriores a los niveles siguen valiendo. */
  readonly level?: number;
  /** El líder local de una ciudad (regla 22) es una ficha de monstruo: esto dice si es Lord o Wizard. */
  readonly leaderKind?: 'lord' | 'wizard';
  /** Último turno en que un Lord subió de nivel por experiencia (regla 23h): una sola vez por turno. */
  readonly expTurn?: number;
  /** Flota que lleva esta ficha (regla 7c): va debajo de ella, se mueve con ella y no combate. */
  readonly carrier?: UnitId;
  /** Turno en que un Wizard empezó a estudiar magia en su hex (regla 23i); moverse o combatir lo interrumpe. */
  readonly studySince?: number;
}

/** La tirada de atrición de un jugador en un turno (regla 14). */
export interface AttritionRecord {
  readonly turn: number;
  readonly die: number;
  /** Fichas que tiene que perder. */
  readonly loss: number;
  /** Fichas que ya ha quitado por la atrición; cuando llega a `loss`, está hecha. */
  readonly removed: number;
}

/** Búsqueda de una unidad especial por un líder en un turno (reglas 13a.1 y 13a.2). */
export interface SpecialSearch {
  readonly turn: number;
  /** Tipo de unidad buscada (id del catálogo). */
  readonly kind: string;
  readonly die: number;
  readonly found: boolean;
  /** GT que pide un dragón, una vez tirado el dado (10 por el dado); null si no se ha tirado o no es un dragón. */
  readonly price: number | null;
  readonly hired: boolean;
}

export type CastleId = string;
export type LegendId = string;

/** Castillo (regla 9). Por ahora solo se marca dónde está y de quién es. */
export interface Castle {
  readonly id: CastleId;
  readonly hex: Hex;
  readonly owner: PlayerId | null;
}

export type LegendPlace =
  /** En una ciudad o unas ruinas. */
  | { readonly at: 'hex'; readonly hex: Hex }
  /** En manos de un jugador: solo los objetos mágicos. */
  | { readonly at: 'player'; readonly playerId: PlayerId }
  /** No salió en el reparto; queda en la caja. */
  | { readonly at: 'reserve' }
  /** Fuera de la partida. */
  | { readonly at: 'removed' };

export interface Legend {
  readonly id: LegendId;
  readonly counter: LegendCounter;
  readonly place: LegendPlace;
  /** Boca arriba: todos saben qué es (regla 12). */
  readonly revealed: boolean;
  /** Objeto concreto de la tabla de objetos mágicos, una vez identificado (clave de MAGIC_ITEMS). */
  readonly item: string | null;
  /** Si es un líder local, lo que salió con los dados: Lord o Wizard y su nivel (regla 22). */
  readonly leader?: { readonly kind: 'lord' | 'wizard'; readonly level: number };
}

export interface DiceRoll {
  readonly purpose: string;
  readonly sides: number;
  readonly values: readonly number[];
}

export interface GameState {
  readonly seed: string;
  readonly rng: RngState;
  /** Turno absoluto, de 1 a 54. */
  readonly turn: number;
  readonly players: Readonly<Record<PlayerId, Player>>;
  /** Orden de juego de los jugadores. */
  readonly playerOrder: readonly PlayerId[];
  readonly units: Readonly<Record<UnitId, Unit>>;
  /** Contador para dar identificadores estables a las fichas nuevas. */
  readonly nextUnitNumber: number;
  /** Siguiente altura de pila libre. */
  readonly nextZ: number;
  readonly lastRoll: DiceRoll | null;
  readonly castles: Readonly<Record<CastleId, Castle>>;
  readonly nextCastleNumber: number;
  /** Las 51 leyendas de la caja, una vez repartidas. Vacío hasta el reparto. */
  readonly legends: Readonly<Record<LegendId, Legend>>;
  /** Quién controla cada ciudad y pueblo, por clave de hex (regla 17). Lo que no está aquí no es de nadie. */
  readonly control: Readonly<Record<string, PlayerId>>;
  /** Última tirada de atrición de cada jugador. */
  readonly attrition: Readonly<Record<PlayerId, AttritionRecord>>;
  /** Último turno en que cada jugador cobró sus ingresos. */
  readonly incomeTurn: Readonly<Record<PlayerId, number>>;
  /** Última búsqueda de unidades especiales de cada líder. */
  readonly searches: Readonly<Record<UnitId, SpecialSearch>>;
  /** Cómo funciona la mesa: en consejo calcula y avisa; en árbitro hace cumplir el orden (flow.ts). */
  readonly mode: GameMode;
  /** A quién le toca en este turno: posición en playerOrder (regla 15a). */
  readonly turnPlayer: number;
  /** En qué fase de su turno está el jugador al que le toca (regla 15b). */
  readonly phase: PhaseId;
  /** Cómo y cuándo acabó la partida, si ha acabado (regla 16). */
  readonly ended?: { readonly reason: EndReason; readonly winners: readonly PlayerId[] };
}
