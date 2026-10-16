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
}
