import type { LegendDeal } from './deal.ts';
import type { Hex } from './hex.ts';
import type { RngState } from './rng.ts';
import type { Alignment, CastleId, LegendId, PlayerId, UnitId } from './state.ts';

/** Por qué se mueve una ficha sin gastar MP: retirada o avance tras el combate (regla 8c). */
export type MoveReason = 'retreat' | 'advance';

/** Cuántos hexes se puede alejar una ficha en cada caso (reglas 8c2.1 y 8c.3). */
export const MOVE_REASON_RANGE: Readonly<Record<MoveReason, number>> = { retreat: 3, advance: 1 };

/**
 * Hechos ya ocurridos. El estado de partida es siempre el resultado de
 * aplicar la lista de eventos en orden, así que la lista es la partida.
 */
export type GameEvent =
  | { readonly type: 'GameCreated'; readonly seed: string }
  | { readonly type: 'PlayerJoined'; readonly playerId: PlayerId; readonly name: string; readonly alignment: Alignment }
  | {
      readonly type: 'UnitPlaced';
      readonly unitId: UnitId;
      readonly owner: PlayerId | null;
      readonly kind: string;
      readonly hex: Hex;
    }
  /**
   * mp: puntos de movimiento que gasta la ficha en este paso (regla 7a); sin él, no gasta.
   * reason: si es una retirada o un avance tras el combate (regla 8c), que no gastan MP.
   */
  | { readonly type: 'UnitMoved'; readonly unitId: UnitId; readonly to: Hex; readonly mp?: number; readonly reason?: MoveReason }
  | { readonly type: 'UnitRemoved'; readonly unitId: UnitId }
  | { readonly type: 'GoldAdjusted'; readonly playerId: PlayerId; readonly amount: number; readonly reason: string }
  | { readonly type: 'GoldTransferred'; readonly from: PlayerId; readonly to: PlayerId; readonly amount: number }
  | {
      readonly type: 'DiceRolled';
      readonly purpose: string;
      readonly sides: number;
      readonly values: readonly number[];
      /** Estado del dado después de tirar: la repetición no vuelve a tirar. */
      readonly rng: RngState;
    }
  | { readonly type: 'TurnAdvanced'; readonly turn: number }
  | { readonly type: 'CastlePlaced'; readonly castleId: CastleId; readonly hex: Hex; readonly owner: PlayerId | null }
  | {
      readonly type: 'LegendsSetUp';
      /** Lo que se pidió: con esto y el dado se puede rehacer el reparto para comprobarlo. */
      readonly deals: readonly LegendDeal[];
      readonly spots: readonly Hex[];
      readonly dealt: readonly { readonly legendId: LegendId; readonly playerId: PlayerId }[];
      readonly discarded: readonly LegendId[];
      readonly placed: readonly { readonly legendId: LegendId; readonly hex: Hex }[];
      readonly rng: RngState;
    }
  | { readonly type: 'LegendRevealed'; readonly legendId: LegendId }
  | { readonly type: 'LegendItemTaken'; readonly legendId: LegendId; readonly playerId: PlayerId }
  | { readonly type: 'LegendRemoved'; readonly legendId: LegendId }
  | { readonly type: 'ItemIdentified'; readonly legendId: LegendId; readonly rolls: readonly number[]; readonly item: string; readonly rng: RngState }
  | { readonly type: 'ItemTransferred'; readonly legendId: LegendId; readonly from: PlayerId; readonly to: PlayerId };

/** Lo que un jugador pide hacer. El motor lo valida y lo convierte en eventos. */
export type Command =
  | { readonly type: 'joinPlayer'; readonly playerId: PlayerId; readonly name: string; readonly alignment: Alignment }
  | { readonly type: 'placeUnit'; readonly owner: PlayerId | null; readonly kind: string; readonly hex: Hex }
  | { readonly type: 'moveUnit'; readonly unitId: UnitId; readonly to: Hex }
  /**
   * Mueve varias fichas de un mismo hex a la vez; se deshace de una vez.
   * mp, si va, dice los MP que gasta cada ficha, en el orden de unitIds.
   * reason marca una retirada (de uno a tres hexes) o un avance (uno) tras el combate.
   */
  | { readonly type: 'moveUnits'; readonly unitIds: readonly UnitId[]; readonly to: Hex; readonly mp?: readonly number[]; readonly reason?: MoveReason }
  | { readonly type: 'removeUnit'; readonly unitId: UnitId }
  /** Quita varias fichas de una vez, como las bajas de una ronda de combate. */
  | { readonly type: 'removeUnits'; readonly unitIds: readonly UnitId[] }
  | { readonly type: 'adjustGold'; readonly playerId: PlayerId; readonly amount: number; readonly reason?: string }
  | { readonly type: 'transferGold'; readonly from: PlayerId; readonly to: PlayerId; readonly amount: number }
  | { readonly type: 'rollDice'; readonly count: number; readonly sides?: number; readonly purpose?: string }
  | { readonly type: 'advanceTurn' }
  | { readonly type: 'placeCastle'; readonly hex: Hex; readonly owner: PlayerId | null }
  /** Reparte las leyendas: a cada jugador por sus ciudades, y boca abajo en las ciudades neutrales y ruinas. */
  | { readonly type: 'setUpLegends'; readonly deals: readonly LegendDeal[]; readonly spots: readonly Hex[] }
  /** Da la vuelta a la leyenda de un hex: al atacar la ciudad o al explorarla. */
  | { readonly type: 'revealLegend'; readonly legendId: LegendId }
  /** Un jugador se queda el objeto mágico descubierto en una ciudad. */
  | { readonly type: 'takeLegendItem'; readonly legendId: LegendId; readonly playerId: PlayerId }
  /** Retira del mapa una leyenda descubierta: un monstruo vencido o una leyenda en blanco. */
  | { readonly type: 'removeLegend'; readonly legendId: LegendId }
  /** Tira en la tabla de objetos mágicos para saber qué objeto es. */
  | { readonly type: 'identifyItem'; readonly legendId: LegendId }
  /** Un objeto mágico pasa de un jugador a otro: venta, regalo, préstamo… */
  | { readonly type: 'transferItem'; readonly legendId: LegendId; readonly to: PlayerId };
