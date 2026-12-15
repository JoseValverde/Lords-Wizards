/**
 * Flujo de la partida (reglas 15, 15a, 15b y 16): de quién es el turno, en qué
 * fase está, y cómo se gana.
 *
 * La mesa funciona en dos modos. En **consejo** calcula, sugiere y avisa, pero
 * deja hacer cualquier cosa en cualquier momento. En **árbitro** hace cumplir el
 * orden: cada jugador pasa por sus fases (movimiento, leyendas, combate,
 * atrición si toca y contratación) y después empieza el siguiente; hasta que
 * han acabado todos no se pasa de turno.
 *
 * Son cálculos puros sobre el estado. Cambiar de modo, de fase o de jugador y
 * acabar la partida van como órdenes del motor, para que queden en el registro
 * y viajen en el fichero.
 */

import { LAST_TURN, turnInfo } from './calendar.ts';
import { incomeOf } from './economy.ts';
import type { Command } from './events.ts';
import { rebellionBattle } from './battle.ts';
import { levelOf } from './leaders.ts';
import { rebelsAt } from './taxes.ts';
import { WORLD } from './world.ts';
import type { GameState, PlayerId } from './state.ts';

export type GameMode = 'council' | 'referee';

export const MODE_NAMES: Readonly<Record<GameMode, string>> = { council: 'Consejo', referee: 'Árbitro' };

export const MODE_SUMMARIES: Readonly<Record<GameMode, string>> = {
  council: 'La mesa calcula, sugiere y avisa; deja hacer cualquier cosa en cualquier momento.',
  referee: 'La mesa hace cumplir el orden de las fases y de los jugadores, y no deja pasar de turno hasta que todos han acabado.',
};

export type PhaseId = 'move' | 'legends' | 'combat' | 'attrition' | 'tax' | 'hire' | 'done';

export const PHASE_NAMES: Readonly<Record<PhaseId, string>> = {
  move: 'Movimiento',
  legends: 'Leyendas',
  combat: 'Combate',
  attrition: 'Atrición',
  tax: 'Impuestos',
  hire: 'Contratación',
  done: 'Turno acabado',
};

/**
 * Las fases del turno de un jugador, en orden. La atrición va después del combate y antes de cobrar y contratar (reglas 14 y 18),
 * no al final como en la hoja de fases, y solo en los turnos 6, 12 y 18 de cada año. En el Avanzado, los turnos que acaban el
 * mes añaden la fase de impuestos, después de la atrición y antes de contratar (Avanzado, regla 1).
 */
export function phasesFor(turn: number, advanced = false): readonly Exclude<PhaseId, 'done'>[] {
  const info = turnInfo(turn);
  return [
    'move',
    'legends',
    'combat',
    ...(info.attrition ? (['attrition'] as const) : []),
    ...(advanced && info.endsMonth ? (['tax'] as const) : []),
    'hire',
  ];
}

/** El jugador al que le toca ahora, o null si todavía no hay jugadores. */
export const activePlayer = (state: GameState): PlayerId | null => state.playerOrder[state.turnPlayer] ?? null;

const playerName = (state: GameState, id: PlayerId | null): string => (id ? (state.players[id]?.name ?? id) : 'nadie');

// --- Cambiar de fase y de jugador -----------------------------------------------

export interface Position {
  readonly turnPlayer: number;
  readonly phase: PhaseId;
}

/** Si el jugador aún tiene la atrición de este turno por hacer (regla 14): tirar el dado y quitar las fichas. */
export function attritionPending(state: GameState, player: PlayerId): string | null {
  if (!turnInfo(state.turn).attrition) return null;
  const record = state.attrition[player];
  if (record && record.turn === state.turn && record.removed >= record.loss) return null;
  return `${playerName(state, player)} todavía tiene pendiente la atrición de este turno (regla 14): tira el dado y quita las fichas.`;
}

/** Si quedan fichas arrebatadas por un pergamino de control, que se quitan al acabar el combate (regla 21d). */
export function controlledPending(state: GameState): string | null {
  const n = Object.values(state.units).filter((u) => u.controlled !== undefined).length;
  return n === 0 ? null : `${n === 1 ? 'Queda una ficha arrebatada' : `Quedan ${n} fichas arrebatadas`} por un pergamino de control: se quita${n === 1 ? '' : 'n'} del mapa al acabar el combate (regla 21d).`;
}

/**
 * Si hay una rebelión por resolver en una ciudad del jugador (Avanzado, regla 2b): rebeldes y guarnición en el mismo hex y
 * una batalla que no se puede dejar (alguien tiene diferencia de 0 o más).
 */
export function rebellionPending(state: GameState, player: PlayerId): string | null {
  const hexes = new Map(Object.values(state.units).filter((u) => u.rebel === true).map((u) => [`${u.hex.q},${u.hex.r}`, u.hex]));
  for (const hex of hexes.values()) {
    if (rebelsAt(state, hex).length === 0) continue;
    const fight = rebellionBattle(state, WORLD, hex);
    if (fight && fight.owner === player && !fight.optional) {
      return `${playerName(state, player)} tiene una rebelión por resolver en la ciudad del hex ${hex.q}, ${hex.r}: la guarnición y los rebeldes combaten antes de seguir (Avanzado, regla 2b).`;
    }
  }
  return null;
}

/** Si el jugador aún no ha cobrado los ingresos del mes, que se pierden si no se cobran ahora (reglas 17 y 18). */
export function incomePending(state: GameState, player: PlayerId): string | null {
  if (!turnInfo(state.turn).endsMonth || incomeOf(state, player).total === 0 || state.incomeTurn[player] === state.turn) return null;
  return `${playerName(state, player)} todavía no ha cobrado los ingresos de este mes (regla 17): se pierden si no se cobran ahora, en la fase de contratación.`;
}

/**
 * Por qué un jugador no puede dejar la fase o el turno en modo árbitro, o null si puede: la atrición tiene
 * que estar hecha al salir de su fase, y los ingresos cobrados al acabar el turno. `scope` es lo que se deja:
 * la fase en curso, o todo lo que queda del turno.
 */
export function leaveProblem(state: GameState, player: PlayerId | null, scope: 'phase' | 'turn'): string | null {
  if (state.mode !== 'referee' || !player || state.phase === 'done') return null;
  const passesTax = state.advanced && phasesFor(state.turn, true).includes('tax') && (scope === 'turn' ? ['move', 'legends', 'combat', 'attrition', 'tax'].includes(state.phase) : state.phase === 'tax');
  const rebellion = passesTax ? rebellionPending(state, player) : null;
  if (rebellion) return rebellion;
  const order = phasesFor(state.turn, state.advanced);
  const index = order.indexOf(state.phase);
  const attritionIndex = order.indexOf('attrition');
  const passesAttrition = attritionIndex >= 0 && (scope === 'turn' ? index <= attritionIndex : index === attritionIndex);
  const combatIndex = order.indexOf('combat');
  const passesCombat = scope === 'turn' ? index <= combatIndex : index === combatIndex;
  const endsTurn = scope === 'turn' || index === order.length - 1;
  return (passesCombat ? controlledPending(state) : null) ?? (passesAttrition ? attritionPending(state, player) : null) ?? (endsTurn ? incomePending(state, player) : null);
}

/** La posición que sigue a una fase del jugador al que le toca: la fase siguiente, o su turno acabado y el del siguiente jugador. */
export function followingPosition(state: GameState): Position {
  const order = phasesFor(state.turn, state.advanced);
  const index = order.indexOf(state.phase as Exclude<PhaseId, 'done'>);
  if (index >= 0 && index < order.length - 1) return { turnPlayer: state.turnPlayer, phase: order[index + 1]! };
  return afterTurn(state);
}

/** Acaba el turno del jugador: empieza el siguiente en su movimiento, o, si era el último, todos han acabado. */
export function afterTurn(state: GameState): Position {
  const last = state.playerOrder.length - 1;
  for (let i = state.turnPlayer + 1; i <= last; i++) if (!isOut(state, state.playerOrder[i]!)) return { turnPlayer: i, phase: 'move' };
  return { turnPlayer: Math.max(0, last), phase: 'done' };
}

/** A quién le toca primero en un turno nuevo: el primero del orden que sigue en la partida. */
export function firstToPlay(state: GameState): number {
  const index = state.playerOrder.findIndex((id) => !isOut(state, id));
  return index < 0 ? 0 : index;
}

// --- Qué se puede hacer en cada fase (modo árbitro) --------------------------------

const ACTIVE_ONLY = 'solo lo hace el jugador al que le toca';

/**
 * Por qué una orden no toca ahora, o null si toca. En modo árbitro la mesa la rechaza; en modo consejo avisa
 * de lo mismo y la deja hacer. Solo mira las órdenes que dependen de la fase o del jugador; el resto (oro,
 * dados, objetos, niveles a mano…) vale siempre.
 */
export function phaseProblem(state: GameState, command: Command): string | null {
  const active = activePlayer(state);
  if (active === null) return null;
  if (state.phase === 'done') return isPhased(command) ? `Todos han acabado su turno: pasad al turno ${Math.min(LAST_TURN, state.turn + 1)}.` : null;
  const who = playerName(state, active);
  const now = `Ahora es la fase de ${PHASE_NAMES[state.phase].toLowerCase()} de ${who}`;
  const ownerOf = (unitId: string): PlayerId | null => state.units[unitId]?.owner ?? null;
  const inPhase = (...phases: PhaseId[]) => phases.includes(state.phase);
  const turnOne = state.turn === 1 && state.phase === 'move';
  // La batalla de una rebelión se libra en la fase de impuestos, en cuanto salen los rebeldes (Avanzado, regla 2b).
  const rebelFight = (ids: readonly string[]) => ids.some((id) => state.units[id]?.rebel === true);
  const fightPhase = (ids: readonly string[]) => inPhase('combat') || (inPhase('tax') && rebelFight(ids));
  const wrongPlayer = (player: PlayerId | null, what: string): string | null =>
    player !== null && player !== active ? `Es el turno de ${who}: ${what} ${ACTIVE_ONLY}.` : null;

  switch (command.type) {
    case 'moveUnits': {
      if (command.reason !== undefined) return inPhase('combat', 'tax') ? null : `${now}: la retirada y el avance son del combate.`;
      if (!inPhase('move')) return `${now}: mover es de la fase de movimiento.`;
      // Las defensas de una ciudad, los monstruos y los rebeldes no tienen dueño: no se mueven.
      if (command.unitIds.some((id) => state.units[id] !== undefined && state.units[id]!.owner === null)) return 'Las fichas sin dueño (defensas de ciudad, monstruos y rebeldes) no se mueven.';
      return wrongPlayer(ownerOf(command.unitIds[0] ?? ''), 'mover fichas');
    }
    case 'moveUnit':
      return phaseProblem(state, { type: 'moveUnits', unitIds: [command.unitId], to: command.to });
    case 'embark':
      return inPhase('move') ? wrongPlayer(ownerOf(command.fleetId), 'embarcar') : `${now}: embarcar es de la fase de movimiento.`;
    case 'debark':
      return inPhase('move') ? wrongPlayer(ownerOf(command.unitIds[0] ?? ''), 'desembarcar') : `${now}: desembarcar es de la fase de movimiento.`;
    case 'revealLegend':
      return inPhase('legends', 'combat') ? null : `${now}: las leyendas se investigan en su fase.`;
    case 'attackCity':
      return inPhase('combat') ? wrongPlayer(command.attacker, 'atacar') : `${now}: atacar es de la fase de combate.`;
    case 'fightLeaders':
      return fightPhase([...command.attackerIds, ...command.defenderIds]) ? wrongPlayer(command.attacker, 'atacar') : `${now}: los duelos de líderes son de la fase de combate.`;
    case 'rollRound':
      return fightPhase([...command.attackerIds, ...command.defenderIds]) ? wrongPlayer(command.attacker, 'atacar') : `${now}: las rondas de combate son de la fase de combate.`;
    case 'useItem':
      return fightPhase([...command.attackerIds, ...command.defenderIds]) ? wrongPlayer(command.attacker, 'atacar') : `${now}: los objetos mágicos se usan en la batalla, en la fase de combate.`;
    case 'summon':
    case 'buildCastle':
      return inPhase('hire') || turnOne ? wrongPlayer(ownerOf(command.leaderId), command.type === 'summon' ? 'invocar' : 'construir') : `${now}: invocar y construir con objetos son de la fase de contratación.`;
    case 'callElementals':
      return inPhase('hire') || turnOne ? wrongPlayer(ownerOf(command.leaderId), 'llamar a los Elementales') : `${now}: los Elementales de la Jarra se llaman en la fase de contratación.`;
    case 'claimWealth':
      return inPhase('hire') || turnOne ? wrongPlayer(ownerOf(command.leaderId), 'cobrar') : `${now}: el oro de un objeto se cobra en la fase de contratación.`;
    case 'controlUnit':
      return inPhase('combat') ? wrongPlayer(command.attacker, 'atacar') : `${now}: los pergaminos de control se leen en la fase de combate, antes de todo combate.`;
    case 'takeLegendItem':
      return inPhase('legends', 'combat') ? wrongPlayer(command.playerId, 'quedarse el objeto') : `${now}: el objeto de una leyenda se coge en su fase o al vencer a las defensas, en el combate.`;
    case 'removeLegend':
      return inPhase('legends', 'combat') ? null : `${now}: las leyendas se resuelven en su fase o en el combate.`;
    case 'startStudy':
    case 'stopStudy':
      return wrongPlayer(ownerOf(command.leaderId), 'estudiar');
    case 'setCastle':
      return inPhase('combat', 'tax') ? null : wrongPlayer(ownerOf(command.unitIds[0] ?? ''), 'meter fichas en el castillo o sacarlas');
    case 'releaseControlled':
      return inPhase('combat') ? null : `${now}: las fichas arrebatadas se quitan al acabar el combate.`;
    case 'setMoveItem':
      return inPhase('move') ? wrongPlayer(ownerOf(command.leaderId), 'mover') : `${now}: los objetos de movimiento se usan en la fase de movimiento.`;
    case 'fleetBattle':
      return inPhase('combat') ? wrongPlayer(command.playerId, 'atacar con flotas') : `${now}: los combates entre flotas son de la fase de combate (Avanzado, regla 6c).`;
    case 'scoutCity':
      return inPhase('move', 'legends') ? wrongPlayer(command.playerId, 'explorar') : `${now}: las ciudades se exploran al acabar el movimiento (Avanzado, regla 5).`;
    case 'bargainCity':
      return inPhase('legends') ? wrongPlayer(command.playerId, 'regatear') : `${now}: se regatea en la fase de leyendas, después de mover y antes de combatir (Avanzado, regla 3a).`;
    case 'taxCity':
      return inPhase('tax') ? wrongPlayer(command.playerId, 'cobrar impuestos') : `${now}: los impuestos tienen su fase, después de la atrición y antes de contratar.`;
    case 'rollAttrition':
    case 'applyAttrition':
      return inPhase('attrition') ? wrongPlayer(command.playerId, 'la atrición') : `${now}: la atrición tiene su fase, después del combate y antes de contratar.`;
    case 'collectIncome':
      return inPhase('hire') ? wrongPlayer(command.playerId, 'cobrar') : `${now}: los ingresos se cobran en la contratación, después de la atrición.`;
    case 'hireUnits':
      return inPhase('hire') || turnOne ? wrongPlayer(command.playerId, 'contratar') : `${now}: contratar es de la fase de contratación (solo el primer turno se contrata antes de mover).`;
    case 'searchSpecial':
      return inPhase('hire') || turnOne ? wrongPlayer(ownerOf(command.leaderId), 'contratar') : `${now}: buscar unidades especiales es de la fase de contratación.`;
    case 'rollDragonPrice':
    case 'hireSpecial':
      return inPhase('hire') || turnOne ? wrongPlayer(ownerOf(command.leaderId), 'contratar') : `${now}: contratar es de la fase de contratación.`;
    default:
      return null;
  }
}

/** Órdenes que dependen de la fase: cuando todos han acabado su turno ya no se hacen. */
function isPhased(command: Command): boolean {
  return ['moveUnits', 'moveUnit', 'embark', 'debark', 'attackCity', 'fightLeaders', 'rollRound', 'useItem', 'summon', 'buildCastle', 'taxCity', 'scoutCity', 'bargainCity', 'fleetBattle', 'claimWealth', 'callElementals', 'controlUnit', 'releaseControlled', 'takeLegendItem', 'removeLegend', 'startStudy', 'stopStudy', 'setCastle', 'setMoveItem', 'rollAttrition', 'applyAttrition', 'collectIncome', 'hireUnits', 'searchSpecial', 'rollDragonPrice', 'hireSpecial'].includes(command.type);
}

// --- Cómo se gana (regla 16) -------------------------------------------------------

export interface Standing {
  readonly playerId: PlayerId;
  /** Lords y Wizards que le quedan. */
  readonly leaders: number;
  /** Niveles de todos sus líderes sumados (regla 16a). */
  readonly levels: number;
  /** GT al mes que le dan sus ciudades y pueblos. */
  readonly income: number;
  /** Objetos mágicos de su mismo alineamiento. */
  readonly items: number;
  readonly gold: number;
}

/** Los líderes que están en el mapa, de los jugadores. */
const leadersOnMap = (state: GameState) => Object.values(state.units).filter((u) => (u.kind === 'lord' || u.kind === 'wizard') && u.owner !== null);

/**
 * En el Básico, el jugador que pierde todos sus líderes sale de la partida (reglas 5a.3 y 5b.3) y ya no tiene
 * turno, mientras quede algún líder en el mapa. En el Avanzado puede seguir sin líder (los líderes se capturan).
 */
export const isOut = (state: GameState, id: PlayerId): boolean => {
  if (state.advanced) return false;
  const leaders = leadersOnMap(state);
  return leaders.length > 0 && !leaders.some((u) => u.owner === id);
};

/** Un jugador sigue en la partida mientras le quede algún líder (reglas 5a.3 y 5b.3). */
export const survivors = (state: GameState): PlayerId[] => {
  const owners = new Set(leadersOnMap(state).map((u) => u.owner!));
  return state.playerOrder.filter((id) => owners.has(id));
};

/** Los jugadores que siguen en la partida con lo que cuenta para ganar, del mejor al peor (regla 16). */
export function standings(state: GameState): Standing[] {
  const leaders = leadersOnMap(state);
  const rows = survivors(state).map((id): Standing => {
    const mine = leaders.filter((u) => u.owner === id);
    const alignment = state.players[id]!.alignment;
    return {
      playerId: id,
      leaders: mine.length,
      levels: mine.reduce((sum, u) => sum + levelOf(u), 0),
      income: incomeOf(state, id, false).total,
      items: Object.values(state.legends).filter((l) => l.place.at === 'player' && l.place.playerId === id && l.counter.kind === 'item' && l.counter.alignment === alignment).length,
      gold: state.players[id]!.gold,
    };
  });
  // Primero quien tiene más niveles; si empatan, más ingresos; después más objetos de su alineamiento y por último más oro.
  return rows.sort((a, b) => b.levels - a.levels || b.income - a.income || b.items - a.items || b.gold - a.gold);
}

const sameScore = (a: Standing, b: Standing): boolean => a.levels === b.levels && a.income === b.income && a.items === b.items && a.gold === b.gold;

/** Quién gana según los cuatro criterios; si empatan en todos, la victoria es compartida. */
export function winnersOf(state: GameState): PlayerId[] {
  const table = standings(state);
  return table.length === 0 ? [] : table.filter((s) => sameScore(s, table[0]!)).map((s) => s.playerId);
}

export type EndReason = 'last-leader' | 'one-player' | 'time' | 'vote';

export const END_REASON_NAMES: Readonly<Record<EndReason, string>> = {
  'last-leader': 'solo queda un líder en el mapa',
  'one-player': 'todos los líderes que quedan son de un solo jugador',
  time: 'se acabó el turno 54',
  vote: 'todos los jugadores votaron acabar',
};

/**
 * Qué condición de fin se cumple ahora, o null (regla 16): queda un solo líder, o todos los líderes son de
 * un jugador, o se llegó al final del turno 54. El voto unánime se pide aparte.
 */
export function endCondition(state: GameState): { readonly reason: EndReason; readonly winners: readonly PlayerId[] } | null {
  const leaders = leadersOnMap(state);
  if (state.playerOrder.length >= 2 && leaders.length >= 1) {
    const owners = [...new Set(leaders.map((u) => u.owner!))];
    if (leaders.length === 1) return { reason: 'last-leader', winners: owners };
    if (owners.length === 1) return { reason: 'one-player', winners: owners };
  }
  const finished = state.turn >= LAST_TURN && (state.mode === 'council' || state.phase === 'done');
  return finished && survivors(state).length > 0 ? { reason: 'time', winners: winnersOf(state) } : null;
}
