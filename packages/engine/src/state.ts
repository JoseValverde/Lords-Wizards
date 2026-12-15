import type { EndReason, GameMode, PhaseId } from './flow.ts';
import type { Hex } from './hex.ts';
import type { LeaderKind } from './leaders.ts';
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
  /**
   * Cuál de los dos juegos de fichas de su alineamiento usa (regla 20): cada alineamiento tiene dos colores, el
   * fuerte (1) y el pálido (2), así que nunca hay más de dos jugadores del mismo alineamiento. Sin él, el 1.
   */
  readonly set?: 1 | 2;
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
  /** Último turno en que esta flota de guerra atacó o respondió a otra (Avanzado, regla 6c.1.2): una vez por turno. */
  readonly fleetTurn?: number;
  /** Fichas que le faltan por quitar a esta flota de transporte tras un ataque de flotas de guerra: las elige su dueño (regla 6c). */
  readonly pendingLoss?: number;
  /** Último turno en que este líder regateó con una ciudad (Avanzado, regla 3b): una vez por turno. */
  readonly bargainTurn?: number;
  /** Último turno en que un Lord subió de nivel por experiencia (regla 23h): una sola vez por turno. */
  readonly expTurn?: number;
  /** Flota que lleva esta ficha (regla 7c): va debajo de ella, se mueve con ella y no combate. */
  readonly carrier?: UnitId;
  /** Turno en que un Wizard empezó a estudiar magia en su hex (regla 23i); moverse o combatir lo interrumpe. */
  readonly studySince?: number;
  /** Ficha arrebatada por un pergamino de control (regla 21d): de quién era. Se quita al acabar el combate. */
  readonly controlled?: { readonly from: PlayerId | null };
  /** Tropa rebelde de una ciudad a la que su dueño ha cobrado demasiados impuestos (Avanzado, regla 2): sin dueño, como las defensas. */
  readonly rebel?: true;
  /** Guardia de un líder por un objeto (Túnicas de las Águilas y de los Halcones): se va al acabar el turno. */
  readonly guardOf?: UnitId;
  /** Elementales de una Jarra (hoja MIT, JOE): no caen en combate normal, solo en el mágico; si caen, la jarra se quita. */
  readonly immune?: LegendId;
  /** Poción de Poder bebida (hoja MIT, POP): vale como un Anillo de Poder en el próximo duelo de este líder. */
  readonly potion?: true;
  /** Un objeto de movimiento de este turno (reglas 21d y hoja MIT): sus MP y cómo se mueve el líder. Vale hasta el turno siguiente. */
  readonly moveBoost?: { readonly mp: number; readonly mode: 'land' | 'air' | 'sea'; readonly legendId: LegendId };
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

/**
 * Lo que la mesa sabe de la batalla en curso contra un hex (reglas 8f y 8g): cuántas rondas se han tirado y qué
 * duelos de líderes se han hecho. Sirve al árbitro para exigir los duelos antes de la primera ronda.
 */
export interface BattleRecord {
  readonly turn: number;
  /** Quién ataca; null cuando atacan los rebeldes de una ciudad (Avanzado, regla 2). */
  readonly attacker: PlayerId | null;
  /** Rondas de combate tiradas; con 0, la batalla aún no ha empezado y los duelos van ahora. */
  readonly rounds: number;
  /** Duelos de líderes ya hechos en esta batalla. */
  readonly duels: readonly LeaderKind[];
  /** Wizards que usaron su Anillo de Poder para contar como Lord: ya no hacen el duelo de Wizard contra Wizard (hoja MIT). */
  readonly asLord: readonly UnitId[];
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
  /** Último turno en que se usó fuera de una batalla (invocar, construir, moverse): una vez por turno. */
  readonly usedTurn?: number;
}

/** Lo que salió al cobrar impuestos extra a una ciudad (Avanzado, regla 1): una vez por mes. */
export interface TaxRecord {
  /** Turno en que se cobró: los impuestos valen para los ingresos de ese turno. */
  readonly turn: number;
  readonly player: PlayerId;
  /** Lo que declaró: el doble o el triple. */
  readonly stated: 2 | 3;
  /** Lo que sale en la tabla: multiplica el valor de la ciudad (x0 a x3). */
  readonly times: 0 | 1 | 2 | 3;
  /** Si la ciudad se ha rebelado. */
  readonly rebellion: boolean;
}

/** Lo que ha pasado entre los jugadores y una ciudad con leyenda (Avanzado, reglas 3 y 5), por clave de hex. */
export interface Dealings {
  /** Los jugadores con los que la ciudad no negocia nunca más (regla 3a.3). */
  readonly noDeal: readonly PlayerId[];
  /** Último turno en que cada jugador regateó con ella (regla 3b). */
  readonly bargained: Readonly<Record<PlayerId, number>>;
  /** Quién la ha explorado este turno, si alguien: solo una vez por turno (regla 5). */
  readonly scouted?: { readonly turn: number; readonly player: PlayerId };
  /** Los jugadores que han mirado su leyenda en secreto (regla 5a). */
  readonly spies: readonly PlayerId[];
  /** Último ataque declarado contra ella y de quién: no se ataca y se regatea el mismo turno (regla 3b). */
  readonly attacked?: { readonly turn: number; readonly player: PlayerId };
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
  /** La última batalla contra cada hex, por clave de hex (reglas 8f y 8g). */
  readonly battles: Readonly<Record<string, BattleRecord>>;
  /** Si se juega el Avanzado: añade la fase de impuestos y lo que sigue (Fase 4). */
  readonly advanced: boolean;
  /** Impuestos extra cobrados a cada ciudad en su último mes, por clave de hex (Avanzado, regla 1). */
  readonly taxes: Readonly<Record<string, TaxRecord>>;
  /** Regateos, exploraciones y ataques a cada ciudad con leyenda, por clave de hex (Avanzado, reglas 3 y 5). */
  readonly dealings: Readonly<Record<string, Dealings>>;
}
