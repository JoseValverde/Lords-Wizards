import type { LegendDeal } from './deal.ts';
import type { SearchGround } from './economy.ts';
import type { EndReason, GameMode, PhaseId } from './flow.ts';
import type { Hex } from './hex.ts';
import type { LeaderKind } from './leaders.ts';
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
  | { readonly type: 'PlayerJoined'; readonly playerId: PlayerId; readonly name: string; readonly alignment: Alignment; readonly set?: 1 | 2 }
  | {
      readonly type: 'UnitPlaced';
      readonly unitId: UnitId;
      readonly owner: PlayerId | null;
      readonly kind: string;
      readonly hex: Hex;
      /** Contratada este turno (regla 13): no sufre la atrición de ese turno. */
      readonly hired?: true;
      /** Entra directamente en el castillo del hex (regla 13b). */
      readonly inCastle?: true;
      /** Es una tropa rebelde de una ciudad (Avanzado, regla 2): sin dueño. */
      readonly rebel?: true;
      /** Son los Elementales de una Jarra (hoja MIT, JOE): de qué leyenda. */
      readonly immune?: LegendId;
      /** Es la guardia de un líder por un objeto (Túnicas de las Águilas y de los Halcones): de qué líder. */
      readonly guardOf?: UnitId;
    }
  /**
   * mp: puntos de movimiento que gasta la ficha en este paso (regla 7a); sin él, no gasta.
   * reason: si es una retirada o un avance tras el combate (regla 8c), que no gastan MP.
   */
  | { readonly type: 'UnitMoved'; readonly unitId: UnitId; readonly to: Hex; readonly mp?: number; readonly reason?: MoveReason }
  /** reason: se quita por la atrición (regla 14) o por acabar el combate si estaba arrebatada por un pergamino (regla 21d); sin él, por bajas en combate o a mano. */
  | { readonly type: 'UnitRemoved'; readonly unitId: UnitId; readonly reason?: 'attrition' | 'control' }
  | { readonly type: 'GoldAdjusted'; readonly playerId: PlayerId; readonly amount: number; readonly reason: string }
  | { readonly type: 'GoldTransferred'; readonly from: PlayerId; readonly to: PlayerId; readonly amount: number }
  | {
      readonly type: 'DiceRolled';
      readonly purpose: string;
      readonly sides: number;
      readonly values: readonly number[];
      /** Estado del dado después de tirar: la repetición no vuelve a tirar. */
      readonly rng: RngState;
      /** Si es la ronda de una batalla (rollRound): contra qué hex, quién ataca y el número de ronda. */
      readonly round?: { readonly hex: Hex; readonly attacker: PlayerId | null; readonly number: number };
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
  | { readonly type: 'ItemTransferred'; readonly legendId: LegendId; readonly from: PlayerId; readonly to: PlayerId }
  /** Una ficha entra en el castillo de su hex o sale de él (regla 9). */
  | { readonly type: 'UnitCastled'; readonly unitId: UnitId; readonly inside: boolean }
  /**
   * Se declara el ataque a una ciudad con leyenda (regla 10): el dado da la fuerza de las
   * defensas, que aparecen como fichas en los eventos siguientes, y, si la leyenda es un
   * líder local, los dos dados de su tipo y su nivel (regla 22).
   */
  | {
      readonly type: 'CityAttacked';
      readonly hex: Hex;
      readonly attacker: PlayerId;
      readonly die: number;
      readonly strength: number;
      readonly leader?: { readonly kind: 'lord' | 'wizard'; readonly level: number; readonly rolls: readonly [number, number] };
      readonly rng: RngState;
    }
  /**
   * Un jugador explora una ciudad con leyenda desde un hex vecino (Avanzado, regla 5): con un 1 en el dado, o sin tirar con la
   * Túnica de los Ojos, ve las defensas (que aparecen como fichas en los eventos siguientes) y mira la leyenda en secreto.
   */
  | {
      readonly type: 'CityScouted';
      readonly hex: Hex;
      readonly player: PlayerId;
      readonly unitId: UnitId;
      /** El dado de la exploración; sin él, la Túnica de los Ojos la hizo sin tirar. */
      readonly die?: number;
      readonly found: boolean;
      /** Si las defensas no habían aparecido todavía: el dado, su fuerza y, si la leyenda es un líder local, sus dados. */
      readonly defense?: { readonly die: number; readonly strength: number; readonly leader?: { readonly kind: 'lord' | 'wizard'; readonly level: number; readonly rolls: readonly [number, number] } };
      readonly rng: RngState;
    }
  /**
   * Un líder regatea con una ciudad con leyenda (Avanzado, regla 3): primero se sabe la fuerza de las defensas (un dado por el
   * valor de la ciudad, si no habían salido) y después se tira el dado en la tabla de regateo, según el nivel del líder.
   */
  | {
      readonly type: 'CityBargained';
      readonly hex: Hex;
      readonly player: PlayerId;
      readonly leaderId: UnitId;
      readonly level: number;
      /** El dado de las defensas, si salieron ahora. */
      readonly defenseDie?: number;
      /** Fuerza de ataque de las defensas de la ciudad. */
      readonly strength: number;
      readonly die: number;
      /** Se une (j), se paga una vez la fuerza por este número, no hay trato (6 o un monstruo) o el jugador no tiene con qué pagar. */
      readonly outcome: 'join' | 'pay' | 'nodeal' | 'broke';
      readonly times?: number;
      /** GT que paga (outcome pay). */
      readonly cost?: number;
      readonly rng: RngState;
    }
  /** Quién controla una ciudad o un pueblo (regla 17); owner null: de nadie. */
  | { readonly type: 'PlaceControlled'; readonly hex: Hex; readonly owner: PlayerId | null }
  /** Dado de atrición de un jugador y fichas que le toca perder (regla 14). */
  | { readonly type: 'AttritionRolled'; readonly playerId: PlayerId; readonly die: number; readonly loss: number; readonly rng: RngState }
  /** Ingresos del mes: lo que suman las ciudades y pueblos que controla (reglas 17 y 18). */
  | { readonly type: 'IncomeCollected'; readonly playerId: PlayerId; readonly amount: number; readonly placeIds: readonly string[] }
  /** Un líder busca una unidad especial en un terreno con un dado (regla 13a.2). */
  | {
      readonly type: 'SpecialSought';
      readonly leaderId: UnitId;
      readonly kind: string;
      readonly ground: SearchGround;
      readonly die: number;
      readonly found: boolean;
      readonly rng: RngState;
    }
  /** El dragón encontrado pide 10 GT por lo que salga en el dado (regla 13a.2.1). */
  | { readonly type: 'DragonPriceRolled'; readonly leaderId: UnitId; readonly die: number; readonly rng: RngState }
  /** Se contrata la unidad especial encontrada; aparece en el hex del líder. */
  | {
      readonly type: 'SpecialHired';
      readonly leaderId: UnitId;
      readonly kind: string;
      readonly unitId: UnitId;
      readonly paid: { readonly gold: number } | { readonly item: LegendId };
    }
  /**
   * Duelo de líderes al empezar una batalla (reglas 8f y 8g): los niveles de cada bando,
   * el dado de la tabla y lo que sale. Los líderes de `gains` suben un nivel; `involved`
   * son todos los líderes de la batalla, y quien estudiaba deja de estudiar.
   */
  | {
      readonly type: 'LeadersEngaged';
      readonly kind: LeaderKind;
      /** Quién ataca; null si atacan los rebeldes de una ciudad. */
      readonly attacker: PlayerId | null;
      readonly hex: Hex;
      readonly attackerLeader: UnitId | null;
      readonly defenderLeader: UnitId | null;
      readonly attackerLevel: number;
      readonly defenderLevel: number;
      readonly die: number;
      readonly attackerLoss: number;
      readonly defenderLoss: number;
      /** Wizard contra Wizard: columnas que desplaza la tabla de combate; positivo a favor del atacante. */
      readonly shift: number;
      readonly gains: readonly UnitId[];
      readonly involved: readonly UnitId[];
      /** Líderes que usaron su Anillo de Poder para contar como líder del otro tipo (hoja MIT). */
      readonly power?: readonly UnitId[];
      readonly rng: RngState;
    }
  /** Un líder cambia de nivel por la experiencia (regla 23h), el estudio (23i) o a mano; el duelo lo hace en LeadersEngaged. */
  | { readonly type: 'LevelChanged'; readonly unitId: UnitId; readonly level: number; readonly reason: LevelReason }
  /** Un Wizard empieza a estudiar magia (regla 23i) o lo deja. */
  | { readonly type: 'StudyStarted'; readonly unitId: UnitId }
  | { readonly type: 'StudyStopped'; readonly unitId: UnitId }
  /** Una ficha embarca en una flota en un puerto (regla 7c.2:1): gasta todo el movimiento de las dos. */
  | { readonly type: 'UnitEmbarked'; readonly unitId: UnitId; readonly fleetId: UnitId }
  /** Una ficha desembarca de su flota en un puerto (regla 7c.2:2): gasta todo el movimiento de las dos. */
  | { readonly type: 'UnitDebarked'; readonly unitId: UnitId }
  /**
   * Combate naval (Avanzado, regla 6c): las flotas de guerra de un jugador atacan a las flotas enemigas de su hex. Un dado por flota
   * que ataca (con un 1 destruye una flota de guerra enemiga; contra transportes, lo que sale son las fichas que se pierden) y otro
   * por cada flota de guerra enemiga que responde. Lo que resulta se rehace con los dados.
   */
  | {
      readonly type: 'FleetsFought';
      readonly hex: Hex;
      readonly attacker: PlayerId;
      readonly fleetIds: readonly UnitId[];
      /** La flota de transporte a la que van los golpes que sobran. */
      readonly target?: UnitId;
      readonly rolls: readonly number[];
      readonly counter: readonly number[];
      readonly rng: RngState;
    }
  /** Se cambia el modo de la mesa: consejo o árbitro. */
  | { readonly type: 'ModeSet'; readonly mode: GameMode }
  /** Se activa o se quita el Avanzado: la fase de impuestos y lo que sigue (Fase 4). */
  | { readonly type: 'AdvancedSet'; readonly on: boolean }
  /**
   * Impuestos extra a una ciudad (Avanzado, regla 1): lo que declaró el jugador, el dado de la tabla y lo que sale. Si hay
   * rebelión, `rebelDie` es el dado de las tropas rebeldes y las fichas aparecen en los eventos siguientes (UnitPlaced con `rebel`).
   */
  | {
      readonly type: 'CityTaxed';
      readonly hex: Hex;
      readonly player: PlayerId;
      readonly stated: 2 | 3;
      readonly die: number;
      readonly times: 0 | 1 | 2 | 3;
      readonly rebellion: boolean;
      readonly rebelDie?: number;
      readonly rng: RngState;
    }
  /** Cambia de jugador o de fase dentro del turno (reglas 15a y 15b): la posición nueva. */
  | { readonly type: 'PhaseSet'; readonly turnPlayer: number; readonly phase: PhaseId }
  /** La partida acaba (regla 16) y quién gana. */
  | { readonly type: 'GameEnded'; readonly reason: EndReason; readonly winners: readonly PlayerId[] }
  /** Un roc, un narque o un skorre lleva una ficha hasta siete hexes (regla 7d.21): los dos gastan todo su movimiento. */
  | { readonly type: 'AirTransported'; readonly carrierId: UnitId; readonly unitId: UnitId; readonly to: Hex }
  /**
   * Un líder usa un objeto mágico en una batalla (regla 21c): el dado de eficacia de la hoja MIT
   * (1 a 3 funciona, 4 y 5 nada, 6 se vuelve contra quien lo usa) y, en los objetos que lo piden, un dado por
   * ficha afectada. Las fichas que caen se deducen de las tiradas y el efecto del objeto.
   */
  | ItemActedEvent
  /** Una ficha pasa a otro jugador por un pergamino de control y se pone en `to`, con su nuevo bando (regla 21d). */
  | { readonly type: 'UnitControlled'; readonly unitId: UnitId; readonly by: PlayerId; readonly to: Hex }
  /** El dueño de un Anillo de la Riqueza cobra su oro del turno (hoja MIT, RWE). */
  | { readonly type: 'WealthClaimed'; readonly legendId: LegendId; readonly playerId: PlayerId; readonly amount: number }
  /** Un objeto de movimiento da a un líder más MP, vuelo o viaje por mar este turno (hoja MIT). */
  | {
      readonly type: 'MoveItemSet';
      readonly legendId: LegendId;
      readonly leaderId: UnitId;
      readonly mp: number;
      readonly mode: 'land' | 'air' | 'sea';
      /** Las fichas que van con el líder y se mueven como él: las que lleva la Túnica de los Barcos (hoja MIT, RSH). */
      readonly carry?: readonly UnitId[];
      /** La guardia que recibe el líder este turno (Túnicas de las Águilas y de los Halcones). */
      readonly guard?: { readonly unitId: UnitId; readonly kind: string };
    }
  | {
      readonly type: 'ItemUsed';
      readonly legendId: LegendId;
      readonly leaderId: UnitId;
      readonly side: 'attacker' | 'defender';
      readonly hex: Hex;
      readonly die: number;
      readonly rolls: readonly { readonly unitId: UnitId; readonly die: number }[];
      /** Cuerno del Pánico: el dado que decide si las fichas a las que apunta se retiran (con un 1). */
      readonly panic?: number;
      /** Cuerno del Pánico anulado por un Cuerno de la Inspiración del bando al que apuntaba: no hay dado. */
      readonly negated?: true;
      readonly rng: RngState;
    };

/**
 * Lo que hace un líder con un objeto fuera de una batalla (reglas 21c y 21d). `die` es la eficacia de la hoja MIT
 * (1 a 3 funciona, 4 y 5 nada, 6 se vuelve contra quien lo usa); lo que resulta va en los eventos que le siguen
 * (UnitPlaced, CastlePlaced, UnitControlled, LegendRemoved).
 */
export type ItemActedEvent = {
  readonly type: 'ItemActed';
  readonly legendId: LegendId;
  readonly leaderId: UnitId;
  readonly action: 'summon' | 'build' | 'control';
  readonly die: number;
  readonly rng: RngState;
};

/** Por qué cambia el nivel de un líder: la experiencia de un Lord, el estudio de un Wizard, o una corrección a mano. */
export type LevelReason = 'experience' | 'study' | 'manual';

/** Lo que un jugador pide hacer. El motor lo valida y lo convierte en eventos. */
export type Command =
  | { readonly type: 'joinPlayer'; readonly playerId: PlayerId; readonly name: string; readonly alignment: Alignment; readonly set?: 1 | 2 }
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
  | {
      readonly type: 'removeUnits';
      readonly unitIds: readonly UnitId[];
      /** Son las bajas de un duelo de líderes, que es magia: solo ahí caen los Elementales de una Jarra (hoja MIT, JOE). */
      readonly duel?: true;
    }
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
  | { readonly type: 'transferItem'; readonly legendId: LegendId; readonly to: PlayerId }
  /** Mete fichas en el castillo de su hex o las saca (regla 9): caben cinco de combate, y los líderes aparte. */
  | { readonly type: 'setCastle'; readonly unitIds: readonly UnitId[]; readonly inside: boolean }
  /** Declara el ataque a una ciudad con leyenda: tira las defensas y descubre la leyenda (regla 10). */
  | { readonly type: 'attackCity'; readonly hex: Hex; readonly attacker: PlayerId }
  /** Explorar una ciudad con leyenda desde un hex vecino (Avanzado, regla 5). Con `legendId`, usa una Túnica de los Ojos y no tira. */
  /** Combate naval: las flotas de guerra de `playerId` atacan a las flotas enemigas de su hex (Avanzado, regla 6c). */
  | { readonly type: 'fleetBattle'; readonly playerId: PlayerId; readonly hex: Hex; readonly fleetIds: readonly UnitId[]; readonly target?: UnitId }
  | { readonly type: 'scoutCity'; readonly playerId: PlayerId; readonly unitId: UnitId; readonly hex: Hex; readonly legendId?: LegendId }
  /** Regatear con una ciudad con leyenda desde un hex vecino (Avanzado, regla 3); entra con él la pila de `accompany`. */
  | { readonly type: 'bargainCity'; readonly playerId: PlayerId; readonly leaderId: UnitId; readonly hex: Hex; readonly accompany?: readonly UnitId[] }
  /** Apunta quién controla cada ciudad y pueblo: al empezar, o cuando cambia de manos. */
  | { readonly type: 'setControl'; readonly places: readonly { readonly hex: Hex; readonly owner: PlayerId | null }[] }
  /** Tira el dado de atrición del jugador (turnos 6, 12 y 18 de cada año). */
  | { readonly type: 'rollAttrition'; readonly playerId: PlayerId }
  /** Quita las fichas que el jugador elige perder por la atrición, tantas como dijo el dado. */
  | { readonly type: 'applyAttrition'; readonly playerId: PlayerId; readonly unitIds: readonly UnitId[] }
  /** Cobra los ingresos del mes: lo que suman sus ciudades y pueblos. */
  | { readonly type: 'collectIncome'; readonly playerId: PlayerId }
  /** Contrata tropas corrientes en una ciudad que controla, pagando su coste. */
  | { readonly type: 'hireUnits'; readonly playerId: PlayerId; readonly kind: string; readonly hex: Hex; readonly count?: number; readonly inCastle?: boolean }
  /** Un líder busca una unidad especial en el terreno donde está. */
  | { readonly type: 'searchSpecial'; readonly leaderId: UnitId; readonly kind: string; readonly ground: SearchGround }
  /** Tira el precio del dragón encontrado: 10 GT por el dado. */
  | { readonly type: 'rollDragonPrice'; readonly leaderId: UnitId }
  /** Contrata la unidad especial encontrada. Un dragón se paga con un objeto mágico (item) o con su precio en GT. */
  | { readonly type: 'hireSpecial'; readonly leaderId: UnitId; readonly item?: LegendId }
  /**
   * Duelo de líderes de una batalla (reglas 8f y 8g), antes de la primera ronda: tira el dado de la
   * tabla de Lord contra Lord o de Wizard contra Wizard con los líderes de cada bando.
   */
  | {
      readonly type: 'fightLeaders';
      readonly kind: LeaderKind;
      /** Quién ataca; null si atacan los rebeldes de una ciudad (Avanzado, regla 2b). */
      readonly attacker: PlayerId | null;
      readonly attackerIds: readonly UnitId[];
      readonly defenderIds: readonly UnitId[];
      /** Rondas que lleva la batalla (0, antes de la primera): en árbitro el duelo solo se hace con 0. */
      readonly round?: number;
      /** Líderes que usan su Anillo de Poder para contar como líder del otro tipo, con nivel 3 (hoja MIT). */
      readonly power?: readonly UnitId[];
    }
  /**
   * Tira una ronda de combate (regla 8): un dado, como rollDice, pero la mesa sabe que es de una batalla. En árbitro
   * la primera ronda (round 1) no se tira sin los duelos de líderes que toquen (reglas 8f y 8g).
   */
  | {
      readonly type: 'rollRound';
      readonly attacker: PlayerId | null;
      readonly attackerIds: readonly UnitId[];
      readonly defenderIds: readonly UnitId[];
      /** Número de la ronda que se tira, desde 1. */
      readonly round: number;
      readonly purpose?: string;
    }
  /** Un Wizard empieza a estudiar magia en una ciudad o unas ruinas; a los cuatro turnos seguidos, sube un nivel (regla 23i). */
  | { readonly type: 'startStudy'; readonly leaderId: UnitId }
  | { readonly type: 'stopStudy'; readonly leaderId: UnitId }
  /**
   * Un líder usa un objeto mágico en la batalla de las fichas dadas (regla 21c). Quien usa el objeto
   * tira su eficacia y, si el objeto lo pide, un dado por cada ficha enemiga.
   */
  | {
      readonly type: 'useItem';
      readonly legendId: LegendId;
      readonly leaderId: UnitId;
      readonly attacker: PlayerId | null;
      readonly attackerIds: readonly UnitId[];
      readonly defenderIds: readonly UnitId[];
    }
  /** Un líder invoca con un objeto (reglas 21c y hoja MIT): tira la eficacia y, si funciona, aparecen las fichas elegidas en su hex. */
  | { readonly type: 'summon'; readonly legendId: LegendId; readonly leaderId: UnitId; readonly kinds: readonly string[] }
  /** Un líder construye un castillo con un Pergamino de construir castillos en el hex donde está (hoja MIT, SCB). */
  | { readonly type: 'buildCastle'; readonly legendId: LegendId; readonly leaderId: UnitId }
  /**
   * Un líder lee un pergamino de control en una batalla, antes de la primera ronda (regla 21d): si funciona, arrebata la
   * ficha `targetId` del enemigo y se pone en `to` (por defecto, con su nuevo bando). El pergamino se quema.
   */
  | {
      readonly type: 'controlUnit';
      readonly legendId: LegendId;
      readonly leaderId: UnitId;
      readonly targetId: UnitId;
      readonly attacker: PlayerId | null;
      readonly attackerIds: readonly UnitId[];
      readonly defenderIds: readonly UnitId[];
      readonly to?: Hex;
      readonly round?: number;
    }
  /** Un líder llama a los Elementales de su Jarra: una ficha 10-14 que va con él (hoja MIT, JOE). */
  | { readonly type: 'callElementals'; readonly legendId: LegendId; readonly leaderId: UnitId }
  /** El dueño de un Anillo de la Riqueza cobra los GT del turno: una vez por turno (hoja MIT, RWE). */
  | { readonly type: 'claimWealth'; readonly legendId: LegendId; readonly leaderId: UnitId }
  /** Acaba el combate: se quitan del mapa las fichas arrebatadas por pergaminos de control (regla 21d). */
  | { readonly type: 'releaseControlled' }
  /** Un objeto de movimiento da a un líder 20 MP, vuelo o viaje por mar este turno (hoja MIT). `mode`: en la Bota de Emyaj, 'speed' o 'fly'. */
  | { readonly type: 'setMoveItem'; readonly legendId: LegendId; readonly leaderId: UnitId; readonly mode?: 'speed' | 'fly' }
  /** Elige cómo funciona la mesa: consejo (avisa) o árbitro (hace cumplir). */
  | { readonly type: 'setMode'; readonly mode: GameMode }
  /** Activa o quita el Avanzado: añade la fase de impuestos al acabar cada mes (Fase 4). */
  | { readonly type: 'setAdvanced'; readonly on: boolean }
  /** Cobra el doble o el triple de GT a una ciudad propia, con el riesgo de que se rebele (Avanzado, regla 1). */
  | { readonly type: 'taxCity'; readonly playerId: PlayerId; readonly hex: Hex; readonly stated: 2 | 3 }
  /** Pasa a la fase siguiente del jugador al que le toca (reglas 15a y 15b). */
  | { readonly type: 'nextPhase' }
  /** El jugador al que le toca da por acabado su turno: sigue el siguiente jugador, o todos han acabado. */
  | { readonly type: 'endTurn' }
  /** Marca a mano en qué fase está el turno: solo en modo consejo. */
  | { readonly type: 'setPhase'; readonly phase: PhaseId }
  /** Acaba la partida: porque solo queda un líder o uno de los jugadores, porque se acabó el tiempo o por voto unánime (regla 16). */
  | { readonly type: 'endGame'; readonly reason: EndReason }
  /** Embarca fichas en la flota de su hex: cuesta 1 GT por ficha y solo se hace en un puerto (regla 7c.2). */
  | { readonly type: 'embark'; readonly fleetId: UnitId; readonly unitIds: readonly UnitId[] }
  /** Desembarca fichas de su flota en el puerto donde está (regla 7c.2). */
  | { readonly type: 'debark'; readonly unitIds: readonly UnitId[] }
  /** Pone a mano el nivel de un líder: para corregir un error o preparar una partida empezada. */
  | { readonly type: 'setLevel'; readonly unitId: UnitId; readonly level: number };
