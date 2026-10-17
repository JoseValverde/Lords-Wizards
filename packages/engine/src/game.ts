import { LAST_TURN } from './calendar.ts';
import { MOVE_REASON_RANGE, type Command, type GameEvent } from './events.ts';
import { dealLegends, identifyItem, maxSpots } from './deal.ts';
import { hexDistance, hexEquals, hexKey, isHex } from './hex.ts';
import { LEGEND_POOL, legendDefinition, magicItem } from './legends.ts';
import { rollDice, seedRng } from './rng.ts';
import { ALIGNMENTS, type GameState, type Legend, type Player, type Unit } from './state.ts';
import { isUnitKind, unitType } from './units.ts';

/** Máximo de jugadores del reglamento (regla 23c). */
export const MAX_PLAYERS = 12;
/** Tope de dados en una sola tirada; el reglamento nunca pide más de unos pocos. */
export const MAX_DICE_PER_ROLL = 20;

/** MP de un paso: de medio en medio, como cuestan carreteras y ciudades. */
export const isMp = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n * 2) && n >= 0 && n <= 100;

/**
 * Una partida: su historial y el estado que resulta de él.
 *
 * El historial agrupa los eventos por orden: cada entrada son los eventos que
 * produjo una orden. Deshacer quita entradas enteras, nunca medias órdenes.
 */
export interface Game {
  readonly history: readonly (readonly GameEvent[])[];
  readonly state: GameState;
}

export type DecideResult =
  | { readonly ok: true; readonly events: readonly GameEvent[] }
  | { readonly ok: false; readonly error: string };

export type DispatchResult =
  | { readonly ok: true; readonly game: Game; readonly events: readonly GameEvent[] }
  | { readonly ok: false; readonly error: string };

export function createGame(seed: string): Game {
  if (seed.trim() === '') throw new Error('La semilla no puede estar vacía.');
  const created: GameEvent = { type: 'GameCreated', seed };
  return { history: [[created]], state: initialState(seed) };
}

/** Valida una orden contra el estado y devuelve los eventos que produce. No cambia nada. */
export function decide(state: GameState, command: Command): DecideResult {
  const fail = (error: string): DecideResult => ({ ok: false, error });
  const ok = (...events: GameEvent[]): DecideResult => ({ ok: true, events });

  switch (command.type) {
    case 'joinPlayer': {
      const playerId = command.playerId.trim();
      const name = command.name.trim();
      if (playerId === '') return fail('El jugador necesita un identificador.');
      if (name === '') return fail('El jugador necesita un nombre.');
      if (state.players[playerId]) return fail(`Ya hay un jugador "${playerId}".`);
      if (!ALIGNMENTS.includes(command.alignment)) return fail(`Alineamiento no válido: ${command.alignment}.`);
      if (state.playerOrder.length >= MAX_PLAYERS) return fail(`La partida admite como mucho ${MAX_PLAYERS} jugadores.`);
      return ok({ type: 'PlayerJoined', playerId, name, alignment: command.alignment });
    }

    case 'placeUnit': {
      if (command.owner !== null && !state.players[command.owner]) return fail(`No hay ningún jugador "${command.owner}".`);
      if (!isUnitKind(command.kind)) return fail(`Tipo de ficha desconocido: "${command.kind}".`);
      if (!isHex(command.hex)) return fail('Hex no válido.');
      return ok({
        type: 'UnitPlaced',
        unitId: `u${state.nextUnitNumber}`,
        owner: command.owner,
        kind: command.kind,
        hex: { q: command.hex.q, r: command.hex.r },
      });
    }

    case 'moveUnit':
      return decide(state, { type: 'moveUnits', unitIds: [command.unitId], to: command.to });

    case 'moveUnits': {
      if (command.unitIds.length === 0) return fail('No hay fichas que mover.');
      if (new Set(command.unitIds).size !== command.unitIds.length) return fail('Una ficha aparece dos veces.');
      if (!isHex(command.to)) return fail('Hex no válido.');
      const units: Unit[] = [];
      for (const id of command.unitIds) {
        const unit = state.units[id];
        if (!unit) return fail(`No hay ninguna ficha "${id}".`);
        units.push(unit);
      }
      const from = units[0]!.hex;
      if (units.some((u) => !hexEquals(u.hex, from))) return fail('Las fichas no están en el mismo hex.');
      if (hexEquals(from, command.to)) return fail(units.length === 1 ? 'La ficha ya está en ese hex.' : 'Las fichas ya están en ese hex.');
      const mp = command.mp;
      if (command.reason !== undefined) {
        if (!(command.reason in MOVE_REASON_RANGE)) return fail('Motivo de movimiento no válido.');
        if (mp !== undefined) return fail('Una retirada o un avance no gastan MP.');
        const range = MOVE_REASON_RANGE[command.reason];
        if (hexDistance(from, command.to) > range) {
          return fail(command.reason === 'retreat' ? 'La retirada es de uno a tres hexes.' : 'Tras el combate solo se avanza un hex.');
        }
      }
      if (mp !== undefined) {
        if (mp.length !== units.length) return fail('Faltan los MP de alguna ficha.');
        if (mp.some((n) => !isMp(n))) return fail('MP no válidos.');
        // Nunca se gasta más movimiento del que tiene la ficha en el turno (regla 7a).
        for (const [i, u] of units.entries()) {
          const move = unitType(u.kind)?.move ?? 0;
          if (u.mpSpent + mp[i]! > move) {
            return fail(`${unitType(u.kind)?.name ?? 'La ficha'} no tiene MP para eso: le quedan ${Math.max(0, move - u.mpSpent)} y harían falta ${mp[i]}.`);
          }
        }
      }
      const spent = new Map(units.map((u, i) => [u.id, mp?.[i]]));
      // Se mueven de abajo arriba para que la pila conserve su orden al llegar.
      const ordered = [...units].sort((a, b) => a.z - b.z);
      return ok(
        ...ordered.map((u): GameEvent => {
          const cost = spent.get(u.id);
          const to = { q: command.to.q, r: command.to.r };
          if (command.reason) return { type: 'UnitMoved', unitId: u.id, to, reason: command.reason };
          return cost === undefined ? { type: 'UnitMoved', unitId: u.id, to } : { type: 'UnitMoved', unitId: u.id, to, mp: cost };
        }),
      );
    }

    case 'removeUnit': {
      if (!state.units[command.unitId]) return fail(`No hay ninguna ficha "${command.unitId}".`);
      return ok({ type: 'UnitRemoved', unitId: command.unitId });
    }

    case 'removeUnits': {
      if (command.unitIds.length === 0) return fail('No hay fichas que quitar.');
      if (new Set(command.unitIds).size !== command.unitIds.length) return fail('Una ficha aparece dos veces.');
      const missing = command.unitIds.find((id) => !state.units[id]);
      if (missing) return fail(`No hay ninguna ficha "${missing}".`);
      return ok(...command.unitIds.map((unitId): GameEvent => ({ type: 'UnitRemoved', unitId })));
    }

    case 'adjustGold': {
      const player = state.players[command.playerId];
      if (!player) return fail(`No hay ningún jugador "${command.playerId}".`);
      if (!Number.isInteger(command.amount) || command.amount === 0) return fail('La cantidad debe ser un entero distinto de cero.');
      if (player.gold + command.amount < 0) return fail(`${player.name} solo tiene ${player.gold} GT.`);
      return ok({ type: 'GoldAdjusted', playerId: player.id, amount: command.amount, reason: command.reason?.trim() ?? '' });
    }

    case 'transferGold': {
      const from = state.players[command.from];
      const to = state.players[command.to];
      if (!from) return fail(`No hay ningún jugador "${command.from}".`);
      if (!to) return fail(`No hay ningún jugador "${command.to}".`);
      if (from.id === to.id) return fail('No se puede transferir oro a uno mismo.');
      if (!Number.isInteger(command.amount) || command.amount <= 0) return fail('La cantidad debe ser un entero positivo.');
      if (command.amount > from.gold) return fail(`${from.name} solo tiene ${from.gold} GT.`);
      return ok({ type: 'GoldTransferred', from: from.id, to: to.id, amount: command.amount });
    }

    case 'rollDice': {
      const sides = command.sides ?? 6;
      if (!Number.isInteger(command.count) || command.count < 1 || command.count > MAX_DICE_PER_ROLL) {
        return fail(`Se pueden tirar de 1 a ${MAX_DICE_PER_ROLL} dados.`);
      }
      if (!Number.isInteger(sides) || sides < 2) return fail('El dado necesita al menos dos caras.');
      const [values, rng] = rollDice(state.rng, command.count, sides);
      return ok({ type: 'DiceRolled', purpose: command.purpose?.trim() ?? '', sides, values, rng });
    }

    case 'advanceTurn': {
      if (state.turn >= LAST_TURN) return fail(`La partida termina en el turno ${LAST_TURN}.`);
      return ok({ type: 'TurnAdvanced', turn: state.turn + 1 });
    }

    case 'placeCastle': {
      if (!isHex(command.hex)) return fail('Hex no válido.');
      if (command.owner !== null && !state.players[command.owner]) return fail(`No hay ningún jugador "${command.owner}".`);
      if (Object.values(state.castles).some((c) => hexEquals(c.hex, command.hex))) return fail('Ya hay un castillo en ese hex.');
      return ok({ type: 'CastlePlaced', castleId: `c${state.nextCastleNumber}`, hex: { q: command.hex.q, r: command.hex.r }, owner: command.owner });
    }

    case 'setUpLegends': {
      if (Object.keys(state.legends).length > 0) return fail('Las leyendas ya están repartidas.');
      for (const d of command.deals) {
        if (!state.players[d.playerId]) return fail(`No hay ningún jugador "${d.playerId}".`);
        if (!Number.isInteger(d.cities) || d.cities < 0) return fail('El número de ciudades debe ser un entero positivo.');
      }
      if (new Set(command.deals.map((d) => d.playerId)).size !== command.deals.length) return fail('Un jugador aparece dos veces en el reparto.');
      if (!command.spots.every(isHex)) return fail('Hay un hex no válido entre las ciudades y ruinas.');
      if (new Set(command.spots.map(hexKey)).size !== command.spots.length) return fail('Una ciudad o ruina aparece dos veces.');
      const dealtCount = command.deals.reduce((n, d) => n + d.cities, 0);
      if (command.spots.length > maxSpots(dealtCount)) return fail('No hay leyendas para tantas ciudades y ruinas.');
      const result = dealLegends(state.rng, command.deals, command.spots);
      return ok({
        type: 'LegendsSetUp',
        deals: command.deals.map((d) => ({ playerId: d.playerId, cities: d.cities })),
        spots: command.spots.map((h) => ({ q: h.q, r: h.r })),
        ...result,
      });
    }

    case 'revealLegend': {
      const legend = state.legends[command.legendId];
      if (!legend || legend.place.at !== 'hex') return fail('Esa leyenda no está en el mapa.');
      if (legend.revealed) return fail('Esa leyenda ya está boca arriba.');
      return ok({ type: 'LegendRevealed', legendId: legend.id });
    }

    case 'takeLegendItem': {
      const legend = state.legends[command.legendId];
      if (!legend || legend.place.at !== 'hex') return fail('Esa leyenda no está en el mapa.');
      if (!legend.revealed) return fail('Primero hay que darle la vuelta a la leyenda.');
      if (legend.counter.kind !== 'item') return fail('Esa leyenda no es un objeto mágico.');
      if (!state.players[command.playerId]) return fail(`No hay ningún jugador "${command.playerId}".`);
      return ok({ type: 'LegendItemTaken', legendId: legend.id, playerId: command.playerId });
    }

    case 'removeLegend': {
      const legend = state.legends[command.legendId];
      if (!legend || legend.place.at !== 'hex') return fail('Esa leyenda no está en el mapa.');
      if (!legend.revealed) return fail('Primero hay que darle la vuelta a la leyenda.');
      return ok({ type: 'LegendRemoved', legendId: legend.id });
    }

    case 'identifyItem': {
      const legend = state.legends[command.legendId];
      if (!legend || legend.counter.kind !== 'item') return fail('Eso no es un objeto mágico.');
      if (!legend.revealed) return fail('Primero hay que darle la vuelta a la leyenda.');
      if (legend.item) return fail('Ese objeto ya está identificado.');
      const result = identifyItem(state, legend.counter);
      return ok({ type: 'ItemIdentified', legendId: legend.id, ...result });
    }

    case 'transferItem': {
      const legend = state.legends[command.legendId];
      if (!legend || legend.place.at !== 'player') return fail('Ese objeto no lo tiene ningún jugador.');
      if (!state.players[command.to]) return fail(`No hay ningún jugador "${command.to}".`);
      if (legend.place.playerId === command.to) return fail('Ese jugador ya tiene el objeto.');
      return ok({ type: 'ItemTransferred', legendId: legend.id, from: legend.place.playerId, to: command.to });
    }
  }
}

/** Aplica un evento ya validado. Lanza un error si el evento no encaja con el estado. */
export function applyEvent(state: GameState, event: GameEvent): GameState {
  switch (event.type) {
    case 'GameCreated':
      throw new Error('GameCreated solo puede ser el primer evento de la partida.');

    case 'PlayerJoined': {
      if (state.players[event.playerId]) throw new Error(`Jugador repetido: ${event.playerId}`);
      const player: Player = { id: event.playerId, name: event.name, alignment: event.alignment, gold: 0 };
      return {
        ...state,
        players: { ...state.players, [player.id]: player },
        playerOrder: [...state.playerOrder, player.id],
      };
    }

    case 'UnitPlaced': {
      if (state.units[event.unitId]) throw new Error(`Ficha repetida: ${event.unitId}`);
      const unit: Unit = { id: event.unitId, owner: event.owner, kind: event.kind, hex: event.hex, z: state.nextZ, mpSpent: 0 };
      return {
        ...state,
        units: { ...state.units, [unit.id]: unit },
        nextUnitNumber: state.nextUnitNumber + 1,
        nextZ: state.nextZ + 1,
      };
    }

    case 'UnitMoved': {
      const unit = requireUnit(state, event.unitId);
      // Un fichero retocado no puede dar a una ficha más movimiento del que tiene.
      const move = unitType(unit.kind)?.move ?? 0;
      if (event.mp !== undefined && unit.mpSpent + event.mp > move) throw new Error(`Movimiento de más: ${unit.id} gasta ${unit.mpSpent + event.mp} de ${move} MP`);
      return {
        ...state,
        units: { ...state.units, [unit.id]: { ...unit, hex: event.to, z: state.nextZ, mpSpent: unit.mpSpent + (event.mp ?? 0) } },
        nextZ: state.nextZ + 1,
      };
    }

    case 'UnitRemoved': {
      requireUnit(state, event.unitId);
      const { [event.unitId]: _removed, ...units } = state.units;
      return { ...state, units };
    }

    case 'GoldAdjusted':
      return withGold(state, event.playerId, event.amount);

    case 'GoldTransferred':
      return withGold(withGold(state, event.from, -event.amount), event.to, event.amount);

    case 'DiceRolled':
      return { ...state, rng: event.rng, lastRoll: { purpose: event.purpose, sides: event.sides, values: event.values } };

    case 'TurnAdvanced':
      if (event.turn !== state.turn + 1) throw new Error(`Salto de turno: del ${state.turn} al ${event.turn}`);
      // Cada turno, cada ficha vuelve a tener todos sus MP (regla 7a).
      return {
        ...state,
        turn: event.turn,
        units: Object.fromEntries(Object.entries(state.units).map(([id, u]) => [id, u.mpSpent ? { ...u, mpSpent: 0 } : u])),
      };

    case 'CastlePlaced': {
      if (state.castles[event.castleId]) throw new Error(`Castillo repetido: ${event.castleId}`);
      if (event.owner !== null && !state.players[event.owner]) throw new Error(`Jugador desconocido: ${event.owner}`);
      const castle = { id: event.castleId, hex: event.hex, owner: event.owner };
      return { ...state, castles: { ...state.castles, [castle.id]: castle }, nextCastleNumber: state.nextCastleNumber + 1 };
    }

    case 'LegendsSetUp': {
      if (Object.keys(state.legends).length > 0) throw new Error('Las leyendas ya estaban repartidas.');
      const place = new Map<string, Legend>();
      for (const { legendId, playerId } of event.dealt) {
        if (!state.players[playerId]) throw new Error(`Jugador desconocido: ${playerId}`);
        place.set(legendId, newLegend(legendId, { at: 'player', playerId }, true));
      }
      for (const legendId of event.discarded) place.set(legendId, newLegend(legendId, { at: 'removed' }, false));
      for (const { legendId, hex } of event.placed) place.set(legendId, newLegend(legendId, { at: 'hex', hex }, false));
      const legends: Record<string, Legend> = {};
      for (const def of LEGEND_POOL) legends[def.id] = place.get(def.id) ?? newLegend(def.id, { at: 'reserve' }, false);
      return { ...state, legends, rng: event.rng };
    }

    case 'LegendRevealed':
      return withLegend(state, event.legendId, (l) => ({ ...l, revealed: true }));

    case 'LegendItemTaken':
      if (!state.players[event.playerId]) throw new Error(`Jugador desconocido: ${event.playerId}`);
      return withLegend(state, event.legendId, (l) => ({ ...l, place: { at: 'player', playerId: event.playerId } }));

    case 'LegendRemoved':
      return withLegend(state, event.legendId, (l) => ({ ...l, place: { at: 'removed' } }));

    case 'ItemIdentified':
      if (!magicItem(event.item)) throw new Error(`Objeto desconocido: ${event.item}`);
      return { ...withLegend(state, event.legendId, (l) => ({ ...l, item: event.item })), rng: event.rng };

    case 'ItemTransferred': {
      if (!state.players[event.to]) throw new Error(`Jugador desconocido: ${event.to}`);
      return withLegend(state, event.legendId, (l) => {
        if (l.place.at !== 'player' || l.place.playerId !== event.from) throw new Error(`El objeto ${event.legendId} no es de ${event.from}`);
        return { ...l, place: { at: 'player', playerId: event.to } };
      });
    }
  }
}

function newLegend(id: string, place: Legend['place'], revealed: boolean): Legend {
  const def = legendDefinition(id);
  if (!def) throw new Error(`Leyenda desconocida: ${id}`);
  return { id, counter: def.counter, place, revealed, item: null };
}

function withLegend(state: GameState, legendId: string, change: (l: Legend) => Legend): GameState {
  const legend = state.legends[legendId];
  if (!legend) throw new Error(`Leyenda desconocida: ${legendId}`);
  return { ...state, legends: { ...state.legends, [legendId]: change(legend) } };
}

export function dispatch(game: Game, command: Command): DispatchResult {
  const result = decide(game.state, command);
  if (!result.ok) return result;
  const state = result.events.reduce(applyEvent, game.state);
  return { ok: true, game: { history: [...game.history, result.events], state }, events: result.events };
}

/** Reconstruye el estado desde el historial completo. */
export function replay(history: readonly (readonly GameEvent[])[]): GameState {
  const [first, ...rest] = history.flat();
  if (first?.type !== 'GameCreated') throw new Error('El historial debe empezar con GameCreated.');
  return rest.reduce(applyEvent, initialState(first.seed));
}

/** Reconstruye una partida a partir de un historial, por ejemplo uno guardado en JSON. */
export function loadGame(history: readonly (readonly GameEvent[])[]): Game {
  return { history, state: replay(history) };
}

/** Órdenes que se pueden deshacer (la creación de la partida no). */
export const undoableSteps = (game: Game): number => game.history.length - 1;

/**
 * Deshace las últimas órdenes. Como el estado del dado vuelve atrás con
 * ellas, repetir una tirada deshecha da el mismo resultado.
 */
export function undo(game: Game, steps = 1): Game {
  if (!Number.isInteger(steps) || steps < 1) throw new Error(`Pasos no válidos: ${steps}`);
  if (steps > undoableSteps(game)) throw new Error(`Solo se pueden deshacer ${undoableSteps(game)} órdenes.`);
  return loadGame(game.history.slice(0, -steps));
}

function initialState(seed: string): GameState {
  return {
    seed,
    rng: seedRng(seed),
    turn: 1,
    players: {},
    playerOrder: [],
    units: {},
    nextUnitNumber: 1,
    nextZ: 1,
    lastRoll: null,
    castles: {},
    nextCastleNumber: 1,
    legends: {},
  };
}

function requireUnit(state: GameState, unitId: string): Unit {
  const unit = state.units[unitId];
  if (!unit) throw new Error(`Ficha desconocida: ${unitId}`);
  return unit;
}

function withGold(state: GameState, playerId: string, amount: number): GameState {
  const player = state.players[playerId];
  if (!player) throw new Error(`Jugador desconocido: ${playerId}`);
  if (player.gold + amount < 0) throw new Error(`Oro negativo para ${playerId}`);
  return { ...state, players: { ...state.players, [playerId]: { ...player, gold: player.gold + amount } } };
}
