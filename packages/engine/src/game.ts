import { LAST_TURN, turnInfo } from './calendar.ts';
import { castleAt, castleEntryProblem, cityDefenders, cityDefenseUnits, isCastleCombatUnit, legendAt, rollCityDefense } from './cities.ts';
import { accompanyProblem, bargainLevel, bargainOutcome, bargainProblem, dealingsAt, knownDefense, rollBargain, scoutProblem, territoryProblem } from './dealings.ts';
import { MOVE_REASON_RANGE, type Command, type GameEvent } from './events.ts';
import { dealLegends, identifyItem, maxSpots } from './deal.ts';
import {
  attritionLoss,
  attritionPool,
  dragonPrice,
  hiringPlaceProblem,
  incomeOf,
  isDragon,
  isLeader,
  isRegularUnit,
  MAX_HIRE_COUNT,
  searchGrounds,
  searchIsLive,
  searchSucceeds,
  SEARCH_GROUND_NAMES,
  SPECIAL_FINDS,
  specialCost,
} from './economy.ts';
import { hexDistance, hexEquals, hexKey, isHex, type Hex } from './hex.ts';
import { airLiftPair, AIR_LIFT_RANGE, debarkProblem, EMBARK_COST, embarkProblem, isFleet, passengersOf } from './transport.ts';
import { canAttackFrom, possibleAttackers } from './battle.ts';
import { enemyHexes, moveCosts, movePoints } from './movement.ts';
import { WORLD } from './world.ts';
import { activePlayer, afterTurn, endCondition, firstToPlay, followingPosition, leaveProblem, MODE_NAMES, PHASE_NAMES, phaseProblem, phasesFor, winnersOf, type PhaseId } from './flow.ts';
import { LEGEND_POOL, legendDefinition, magicItem } from './legends.ts';
import {
  actionContext,
  antimagicOf,
  bestLeader,
  controllableBy,
  hasInspiration,
  isWaterStart,
  itemEffect,
  itemEliminated,
  itemOutcome,
  itemUseProblem,
  killVictims,
  levelBonus,
  moveBoostOf,
  ringProblem,
  rollItemUse,
  summonProblem,
  type ItemAction,
} from './items.ts';
import {
  duelBetween,
  duelGains,
  duelResult,
  isLeaderMonsterKind,
  isLeaderUnit,
  LEADER_KIND_NAMES,
  levelOf,
  type LeaderKind,
  lordsGainExperience,
  MAX_LEVEL,
  pendingDuels,
  START_LEVEL,
  studyProblem,
  STUDY_TURNS,
  wizardsFinishingStudy,
} from './leaders.ts';
import { fleetResult, fleetSides, rollFleets, transportTarget, warFleetHiringProblem } from './naval.ts';
import { isIncomePlace, placeAt } from './places.ts';
import { rollDice, rollDie, seedRng } from './rng.ts';
import { rebelPlacement, rebelStrength, rebelUnits, taxOutcome, taxProblem } from './taxes.ts';
import { ALIGNMENTS, type BattleRecord, type GameState, type Legend, type Player, type Unit, type UnitId } from './state.ts';
import { isUnitKind, unitType } from './units.ts';

/** Máximo de jugadores del reglamento (regla 23c). */
/** Seis jugadores como mucho: cada alineamiento tiene dos juegos de fichas y solo hay tres (reglas 5c y 20). */
export const MAX_PLAYERS = 6;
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
/** En modo árbitro las fichas solo entran por sus reglas: contratándolas, invocándolas o al salir de una leyenda. */
export const MANUAL_PLACE_REFEREE =
  'En modo árbitro no se ponen fichas a mano: las tropas se contratan en la fase de contratación (panel Economía), y los Lords y Wizards no se contratan nunca (regla 5). Para corregir la mesa, pasa a modo consejo.';

/** Correcciones a mano que en modo árbitro no se hacen: el oro, los niveles, las fichas y el control de las ciudades cambian por sus reglas. */
export const MANUAL_REFEREE = {
  adjustGold: 'En modo árbitro el oro no se corrige a mano: cambia por ingresos, impuestos, contrataciones y tratos entre jugadores (reglas 17 y 18). Para corregir la mesa, pasa a modo consejo.',
  setLevel: 'En modo árbitro los niveles no se corrigen a mano: se ganan por experiencia, estudio o duelos (reglas 5a y 5b). Para corregir la mesa, pasa a modo consejo.',
  removeUnit: 'En modo árbitro las fichas no se retiran a mano: caen en combate, por atrición o con su flota (reglas 8c.3 y 14). Para corregir la mesa, pasa a modo consejo.',
  setControl: 'En modo árbitro el control de las ciudades no se apunta a mano: lo gana quien termina el movimiento en ellas (regla 9d). Para corregir la mesa, pasa a modo consejo.',
} as const;

export function decide(state: GameState, command: Command): DecideResult {
  const fail = (error: string): DecideResult => ({ ok: false, error });
  const ok = (...events: GameEvent[]): DecideResult => ({ ok: true, events });

  // En modo árbitro la mesa hace cumplir el orden de las fases y de los jugadores (reglas 15a y 15b).
  if (state.mode === 'referee') {
    if (state.ended && command.type !== 'setMode') return fail('La partida ha terminado. Puedes deshacer, o cambiar el modo para seguir tocando la mesa.');
    if (command.type === 'placeUnit') return fail(MANUAL_PLACE_REFEREE);
    if (command.type in MANUAL_REFEREE) return fail(MANUAL_REFEREE[command.type as keyof typeof MANUAL_REFEREE]);
    const problem = phaseProblem(state, command);
    if (problem) return fail(problem);
  }

  switch (command.type) {
    case 'joinPlayer': {
      const playerId = command.playerId.trim();
      const name = command.name.trim();
      if (playerId === '') return fail('El jugador necesita un identificador.');
      if (name === '') return fail('El jugador necesita un nombre.');
      if (state.players[playerId]) return fail(`Ya hay un jugador "${playerId}".`);
      if (!ALIGNMENTS.includes(command.alignment)) return fail(`Alineamiento no válido: ${command.alignment}.`);
      if (state.playerOrder.length >= MAX_PLAYERS) return fail(`La partida admite como mucho ${MAX_PLAYERS} jugadores.`);
      const same = state.playerOrder.map((id) => state.players[id]!).filter((p) => p.alignment === command.alignment);
      const taken = new Set(same.map((p) => p.set ?? 1));
      if (command.set !== undefined && command.set !== 1 && command.set !== 2) return fail('El juego de fichas es el 1 o el 2.');
      const set = command.set ?? (taken.has(1) ? 2 : 1);
      if (taken.has(set)) return fail(`Ya hay un jugador de ese alineamiento con ese juego de fichas: cada alineamiento tiene solo dos (regla 20).`);
      return ok({ type: 'PlayerJoined', playerId, name, alignment: command.alignment, set });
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
      if (units.some((u) => u.owner !== units[0]!.owner)) return fail('Las fichas son de jugadores distintos: se mueven por separado.');
      if (hexEquals(from, command.to)) return fail(units.length === 1 ? 'La ficha ya está en ese hex.' : 'Las fichas ya están en ese hex.');
      if (command.reason === undefined && units.some((u) => u.controlled !== undefined)) return fail('Una ficha arrebatada por un pergamino no se mueve: se quita al acabar el combate (regla 21d).');
      // Una ficha embarcada solo se mueve con su flota (regla 7c.1): sola, tiene que desembarcar antes.
      const chosen = new Set(command.unitIds);
      const stranded = units.find((u) => u.carrier !== undefined && !chosen.has(u.carrier));
      if (stranded) return fail(`${unitType(stranded.kind)?.name ?? 'La ficha'} va embarcada: se mueve con su flota, o desembarca antes en un puerto (regla 7c.2).`);
      // Un roc, un narque o un skorre con una ficha de su jugador (regla 7d.2): los dos gastan todo su movimiento.
      const lift = command.reason === undefined ? airLiftPair(units) : null;
      if (lift) {
        if (hexDistance(from, command.to) > AIR_LIFT_RANGE) return fail(`Un roc, un narque o un skorre lleva una ficha hasta ${AIR_LIFT_RANGE} hexes (regla 7d.21).`);
        return ok({ type: 'AirTransported', carrierId: lift.carrier.id, unitId: lift.passenger.id, to: { q: command.to.q, r: command.to.r } });
      }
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
          const move = movePoints(u).move;
          if (u.mpSpent + mp[i]! > move) {
            return fail(`${unitType(u.kind)?.name ?? 'La ficha'} no tiene MP para eso: le quedan ${Math.max(0, move - u.mpSpent)} y harían falta ${mp[i]}.`);
          }
        }
      }
      // En modo árbitro cada movimiento paga lo que cuesta el camino más barato, sin pasar por hexes con enemigos ni ciudades con leyenda (reglas 7a y 7b).
      if (state.mode === 'referee' && command.reason === undefined) {
        if (mp === undefined) return fail('En modo árbitro cada movimiento paga sus MP: la mesa los calcula al mover la pila.');
        const costs = moveCosts(state, WORLD, command.unitIds, command.to);
        if (!costs) return fail('Esas fichas no llegan hasta ahí este turno: les faltan MP, o hay fichas enemigas o una ciudad con leyenda por el camino (reglas 7a y 7b).');
        const short = units.findIndex((u, i) => mp[i]! < costs[i]!);
        if (short >= 0) return fail(`${unitType(units[short]!.kind)?.name ?? 'La ficha'} gasta ${costs[short]} MP para llegar hasta ahí y se han pagado ${mp[short]}.`);
      }
      // Tras un combate se retira o se avanza a un hex sin fichas de otros jugadores (regla 7a.1: nunca se entra en un hex con fichas enemigas).
      if (command.reason !== undefined && enemyHexes(state, units[0]!.owner)(command.to)) {
        return fail(command.reason === 'retreat' ? 'No se puede retirar a un hex con fichas enemigas (regla 7a.1).' : 'No se puede avanzar a un hex con fichas enemigas (regla 7a.1).');
      }
      // La retirada y el avance salen de un combate de este turno: junto al hex donde se libró (reglas 8c.2.1 y 8j).
      if (command.reason !== undefined) {
        const fought = Object.entries(state.battles).filter(([, b]) => b.turn === state.turn).map(([key]) => key.split(',').map(Number) as [number, number]);
        if (!units.every((u) => fought.some(([q, r]) => hexDistance(u.hex, { q: q!, r: r! }) <= 1))) {
          return fail(`${command.reason === 'retreat' ? 'Solo se retira' : 'Solo se avanza'} después de un combate de este turno, junto al hex donde se libró (regla ${command.reason === 'retreat' ? '8c.2.1' : '8j'}).`);
        }
      }
      const spent = new Map(units.map((u, i) => [u.id, mp?.[i]]));
      // Se mueven de abajo arriba para que la pila conserve su orden al llegar.
      // Las fichas embarcadas no se mueven por su cuenta: van con su flota, que se mueve antes.
      const ordered = units.filter((u) => u.carrier === undefined).sort((a, b) => a.z - b.z);
      const moved = ordered.map((u): GameEvent => {
        const cost = spent.get(u.id);
        const to = { q: command.to.q, r: command.to.r };
        if (command.reason) return { type: 'UnitMoved', unitId: u.id, to, reason: command.reason };
        return cost === undefined ? { type: 'UnitMoved', unitId: u.id, to } : { type: 'UnitMoved', unitId: u.id, to, mp: cost };
      });
      // Las fichas que van en una flota viajan con ella sin gastar nada (regla 7c.1).
      const riding = units.filter(isFleet).flatMap((fleet) => passengersOf(state, fleet.id));
      const carried = riding.map((u): GameEvent => ({ type: 'UnitMoved', unitId: u.id, to: { q: command.to.q, r: command.to.r } }));
      // Quien acaba en una ciudad o un pueblo conquistado lo controla (regla 9d): sin leyenda y sin fichas de otros.
      const mover = units[0]!.owner;
      const place = placeAt(command.to);
      const conquers =
        mover !== null &&
        units.every((u) => u.owner === mover) &&
        place !== undefined &&
        isIncomePlace(place) &&
        legendAt(state, command.to) === undefined &&
        state.control[hexKey(command.to)] !== mover &&
        // Con fichas enemigas solo en el castillo, la ciudad se conquista igual: la controla quien tiene fichas en ella (regla 9d).
        !Object.values(state.units).some((u) => hexEquals(u.hex, command.to) && u.owner !== mover && u.inCastle !== true);
      return ok(...moved, ...carried, ...(conquers ? [{ type: 'PlaceControlled', hex: { q: command.to.q, r: command.to.r }, owner: mover } satisfies GameEvent] : []));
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
      // Los Elementales de una Jarra no caen en combate normal, solo en el mágico, si su dueño quiere (hoja MIT, JOE).
      const stuck = command.unitIds.find((id) => state.units[id]!.immune !== undefined);
      if (stuck !== undefined && !command.duel) return fail('Los Elementales de la Jarra no caen en combate: solo en el combate mágico, si su dueño quiere (hoja MIT).');
      // Si cae una flota caen con ella las fichas que lleva (regla 7c.1): no se quitan dos veces.
      const gone = new Set(command.unitIds);
      const alone = command.unitIds.filter((id) => !gone.has(state.units[id]!.carrier ?? ''));
      // Si caen los Elementales, la jarra se quita del mapa.
      const jars = alone.flatMap((id) => {
        const jar = state.units[id]!.immune;
        return jar !== undefined && state.legends[jar]?.place.at === 'player' ? [{ type: 'LegendRemoved', legendId: jar } satisfies GameEvent] : [];
      });
      return ok(...alone.map((unitId): GameEvent => ({ type: 'UnitRemoved', unitId })), ...jars);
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
      if (state.mode === 'referee' && state.playerOrder.length > 0 && state.phase !== 'done') {
        return fail(`Aún no han acabado todos: ahora es la fase de ${PHASE_NAMES[state.phase].toLowerCase()} de ${state.players[activePlayer(state) ?? '']?.name ?? 'un jugador'}. Cada jugador acaba su turno antes de pasar al siguiente.`);
      }
      const advanced: GameEvent = { type: 'TurnAdvanced', turn: state.turn + 1 };
      const next = applyEvent(state, advanced);
      // Al acabar la atrición cada Lord sube un nivel por experiencia (reglas 5a.1 y 23h)...
      const experience = turnInfo(state.turn).attrition ? lordsGainExperience(next) : [];
      // ...y el Wizard que cumple cuatro turnos seguidos estudiando también sube uno (reglas 5b.1 y 23i).
      const studied = wizardsFinishingStudy(state);
      return ok(
        advanced,
        ...experience.map((u): GameEvent => ({ type: 'LevelChanged', unitId: u.id, level: levelOf(u) + 1, reason: 'experience' })),
        ...studied.map((u): GameEvent => ({ type: 'LevelChanged', unitId: u.id, level: levelOf(u) + 1, reason: 'study' })),
      );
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
      const guarded = state.mode === 'referee' ? legendKeepProblem(state, legend.place.hex) : null;
      if (guarded) return fail(guarded);
      return ok({ type: 'LegendItemTaken', legendId: legend.id, playerId: command.playerId });
    }

    case 'removeLegend': {
      const legend = state.legends[command.legendId];
      if (!legend || legend.place.at !== 'hex') return fail('Esa leyenda no está en el mapa.');
      if (!legend.revealed) return fail('Primero hay que darle la vuelta a la leyenda.');
      const guarded = state.mode === 'referee' ? legendKeepProblem(state, legend.place.hex) : null;
      if (guarded) return fail(guarded);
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

    case 'setCastle': {
      if (command.unitIds.length === 0) return fail('No hay fichas que mover al castillo.');
      if (new Set(command.unitIds).size !== command.unitIds.length) return fail('Una ficha aparece dos veces.');
      const units: Unit[] = [];
      for (const id of command.unitIds) {
        const unit = state.units[id];
        if (!unit) return fail(`No hay ninguna ficha "${id}".`);
        units.push(unit);
      }
      const hex = units[0]!.hex;
      if (units.some((u) => !hexEquals(u.hex, hex))) return fail('Las fichas no están en el mismo hex.');
      if (!castleAt(state, hex)) return fail('No hay ningún castillo en ese hex.');
      const owner = units[0]!.owner;
      if (units.some((u) => u.owner !== owner)) return fail('Las fichas tienen que ser del mismo jugador.');
      const changing = units.filter((u) => (u.inCastle === true) !== command.inside);
      if (changing.length === 0) return fail(command.inside ? 'Esas fichas ya están dentro del castillo.' : 'Esas fichas ya están fuera del castillo.');
      if (command.inside) {
        let extra = 0;
        for (const u of changing) {
          const problem = castleEntryProblem(state, hex, owner, u.kind, extra);
          if (problem) return fail(problem);
          if (isCastleCombatUnit(u)) extra++;
        }
      }
      return ok(...changing.map((u): GameEvent => ({ type: 'UnitCastled', unitId: u.id, inside: command.inside })));
    }

    case 'attackCity': {
      if (!state.players[command.attacker]) return fail(`No hay ningún jugador "${command.attacker}".`);
      if (!isHex(command.hex)) return fail('Hex no válido.');
      const place = placeAt(command.hex);
      if (!place || place.kind !== 'city') return fail('Solo una ciudad con leyenda tiene defensas que descubrir.');
      const legend = legendAt(state, command.hex);
      if (!legend) return fail(`${place.name} no guarda ninguna leyenda: se ataca como cualquier otro hex.`);
      if (state.mode === 'referee' && possibleAttackers(state, WORLD, command.hex, command.attacker).length === 0) return fail(`${state.players[command.attacker]!.name} no tiene fichas junto a ${place.name} para atacarla (regla 8e.1).`);
      const dealt = dealingsAt(state, command.hex);
      if (dealt.scouted?.turn === state.turn && dealt.scouted.player === command.attacker) return fail(`${place.name} se ha explorado este turno: no se explora y se ataca el mismo turno (regla 5).`);
      if (dealt.bargained[command.attacker] === state.turn) return fail(`Se ha regateado con ${place.name} este turno: no se regatea y se ataca el mismo turno (regla 3b).`);
      if (cityDefenders(state, command.hex).length > 0) {
        // Las defensas ya salieron al explorarla (Avanzado, regla 5): el ataque solo descubre la leyenda.
        if (legend.revealed) return fail(`Las defensas de ${place.name} ya han aparecido.`);
        return ok({ type: 'LegendRevealed', legendId: legend.id });
      }
      const roll = rollCityDefense(state, place, legend);
      const hex = { q: command.hex.q, r: command.hex.r };
      const kinds = [...roll.units, ...(roll.monster ? [roll.monster] : [])];
      return ok(
        {
          type: 'CityAttacked',
          hex,
          attacker: command.attacker,
          die: roll.die,
          strength: roll.strength,
          ...(roll.leader ? { leader: roll.leader } : {}),
          rng: roll.rng,
        },
        ...(legend.revealed ? [] : [{ type: 'LegendRevealed', legendId: legend.id } satisfies GameEvent]),
        ...kinds.map((kind, i): GameEvent => ({ type: 'UnitPlaced', unitId: `u${state.nextUnitNumber + i}`, owner: null, kind, hex })),
      );
    }

    case 'setControl': {
      if (command.places.length === 0) return fail('No hay lugares que apuntar.');
      const seen = new Set<string>();
      const changes: GameEvent[] = [];
      for (const entry of command.places) {
        if (!isHex(entry.hex)) return fail('Hex no válido.');
        const place = placeAt(entry.hex);
        if (!place || !isIncomePlace(place)) return fail('Solo se apunta el control de ciudades y pueblos.');
        const key = hexKey(entry.hex);
        if (seen.has(key)) return fail(`${place.name} aparece dos veces.`);
        seen.add(key);
        if (entry.owner !== null && !state.players[entry.owner]) return fail(`No hay ningún jugador "${entry.owner}".`);
        if ((state.control[key] ?? null) !== entry.owner) changes.push({ type: 'PlaceControlled', hex: { q: entry.hex.q, r: entry.hex.r }, owner: entry.owner });
      }
      if (changes.length === 0) return fail('Ya estaba apuntado así.');
      return ok(...changes);
    }

    case 'rollAttrition': {
      const player = state.players[command.playerId];
      if (!player) return fail(`No hay ningún jugador "${command.playerId}".`);
      const info = turnInfo(state.turn);
      if (!info.attrition) return fail(`El turno ${info.turnOfYear} no es de atrición: toca en los turnos 6, 12 y 18 de cada año.`);
      if (state.attrition[player.id]?.turn === state.turn) return fail(`${player.name} ya ha tirado la atrición en este turno.`);
      const [die, rng] = rollDie(state.rng);
      return ok({ type: 'AttritionRolled', playerId: player.id, die, loss: attritionLoss(attritionPool(state, player.id).length, die), rng });
    }

    case 'applyAttrition': {
      const player = state.players[command.playerId];
      if (!player) return fail(`No hay ningún jugador "${command.playerId}".`);
      const record = state.attrition[player.id];
      if (!record || record.turn !== state.turn) return fail(`${player.name} aún no ha tirado la atrición en este turno.`);
      if (record.removed >= record.loss) return fail(`${player.name} ya ha perdido sus fichas por la atrición.`);
      if (new Set(command.unitIds).size !== command.unitIds.length) return fail('Una ficha aparece dos veces.');
      if (command.unitIds.length !== record.loss) return fail(`${player.name} tiene que perder ${record.loss} ${record.loss === 1 ? 'ficha' : 'fichas'} y se han marcado ${command.unitIds.length}.`);
      const pool = new Set(attritionPool(state, player.id).map((u) => u.id));
      const wrong = command.unitIds.find((id) => !pool.has(id));
      if (wrong) return fail('La atrición solo quita tropas de ese jugador: ni líderes, ni unidades especiales, ni flotas, ni lo recién contratado (regla 14a.2).');
      return ok(...command.unitIds.map((unitId): GameEvent => ({ type: 'UnitRemoved', unitId, reason: 'attrition' })));
    }

    case 'collectIncome': {
      const player = state.players[command.playerId];
      if (!player) return fail(`No hay ningún jugador "${command.playerId}".`);
      if (!turnInfo(state.turn).endsMonth) return fail('Los ingresos se cobran al acabar el mes, cada dos turnos (regla 17b).');
      if (state.incomeTurn[player.id] === state.turn) return fail(`${player.name} ya ha cobrado los ingresos de este turno.`);
      const income = incomeOf(state, player.id);
      if (income.total === 0) return fail(`${player.name} no controla ninguna ciudad ni pueblo: no hay ingresos.`);
      return ok({ type: 'IncomeCollected', playerId: player.id, amount: income.total, placeIds: income.places.map((p) => p.id) });
    }

    case 'hireUnits': {
      const player = state.players[command.playerId];
      if (!player) return fail(`No hay ningún jugador "${command.playerId}".`);
      const type = unitType(command.kind);
      if (!type) return fail(`Tipo de ficha desconocido: "${command.kind}".`);
      if (!isRegularUnit(type)) return fail(`${type.name} no se contrata así: ${type.special ? 'es una unidad especial, hay que buscarla con un líder (regla 13a.1)' : 'no se puede contratar'}.`);
      if (!type.alignments.includes(player.alignment)) return fail(`${player.name} no puede contratar ${type.name.toLowerCase()}: no es de su alineamiento (regla 13c).`);
      const count = command.count ?? 1;
      if (!Number.isInteger(count) || count < 1 || count > MAX_HIRE_COUNT) return fail(`Se contratan de 1 a ${MAX_HIRE_COUNT} fichas cada vez.`);
      if (!isHex(command.hex)) return fail('Hex no válido.');
      const problem = hiringPlaceProblem(state, player.id, command.hex) ?? territoryProblem(state, type.id, command.hex) ?? warFleetHiringProblem(state, type.id, command.hex);
      if (problem) return fail(problem);
      const total = (type.cost ?? 0) * count;
      if (total > player.gold) return fail(`${player.name} tiene ${player.gold} GT y harían falta ${total}.`);
      if (command.inCastle) {
        const entry = castleEntryProblem(state, command.hex, player.id, type.id, count - 1);
        if (entry) return fail(entry);
      }
      const hex = { q: command.hex.q, r: command.hex.r };
      const placed = Array.from(
        { length: count },
        (_, i): GameEvent => ({ type: 'UnitPlaced', unitId: `u${state.nextUnitNumber + i}`, owner: player.id, kind: type.id, hex, hired: true, ...(command.inCastle ? { inCastle: true as const } : {}) }),
      );
      const reason = `Contrata ${count === 1 ? '1' : `${count} ×`} ${type.name.toLowerCase()}`;
      return ok(...placed, ...(total > 0 ? [{ type: 'GoldAdjusted', playerId: player.id, amount: -total, reason } satisfies GameEvent] : []));
    }

    case 'searchSpecial': {
      const leader = state.units[command.leaderId];
      if (!leader || !isLeader(leader)) return fail('Solo un Lord o un Wizard puede buscar unidades especiales (regla 13a.1).');
      const player = state.players[leader.owner!];
      if (!player) return fail('El líder no es de ningún jugador.');
      const type = unitType(command.kind);
      const find = SPECIAL_FINDS[command.kind];
      if (!type || !type.special || !find) return fail(`No es una unidad especial: "${command.kind}".`);
      if (!type.alignments.includes(player.alignment)) return fail(`${player.name} no puede contratar ${type.name.toLowerCase()}: no es de su alineamiento (regla 13c).`);
      if (command.ground !== find.ground) return fail(`${type.name} se busca en ${SEARCH_GROUND_NAMES[find.ground]}.`);
      if (state.mode === 'referee' && !searchGrounds(WORLD, leader.hex).includes(find.ground)) return fail(`El líder no está en ${SEARCH_GROUND_NAMES[find.ground]}: ${type.name.toLowerCase()} solo se busca ahí (regla 13a.1).`);
      if (state.searches[leader.id]?.turn === state.turn) return fail('Este líder ya ha buscado en este turno: solo se intenta un tipo por fase de contratación (regla 13a.2).');
      const [die, rng] = rollDie(state.rng);
      return ok({ type: 'SpecialSought', leaderId: leader.id, kind: type.id, ground: find.ground, die, found: searchSucceeds(type.id, die), rng });
    }

    case 'rollDragonPrice': {
      const search = state.searches[command.leaderId];
      if (!searchIsLive(search, state.turn)) return fail('Este líder no tiene ningún dragón encontrado en este turno.');
      if (!isDragon(unitType(search!.kind)!)) return fail('Solo los dragones piden un precio aparte.');
      if (search!.price !== null) return fail('El dragón ya ha dicho su precio.');
      const [die, rng] = rollDie(state.rng);
      return ok({ type: 'DragonPriceRolled', leaderId: command.leaderId, die, rng });
    }

    case 'hireSpecial': {
      const search = state.searches[command.leaderId];
      const leader = state.units[command.leaderId];
      if (!leader || !isLeader(leader)) return fail('No hay ningún líder con ese identificador.');
      if (!searchIsLive(search, state.turn)) return fail('Este líder no ha encontrado ninguna unidad especial en este turno.');
      const type = unitType(search!.kind)!;
      const player = state.players[leader.owner!]!;
      const unitId = `u${state.nextUnitNumber}`;
      const placed: GameEvent = { type: 'UnitPlaced', unitId, owner: player.id, kind: type.id, hex: { q: leader.hex.q, r: leader.hex.r }, hired: true };
      if (isDragon(type) && command.item !== undefined) {
        const legend = state.legends[command.item];
        if (!legend || legend.counter.kind !== 'item' || legend.place.at !== 'player' || legend.place.playerId !== player.id) {
          return fail(`${player.name} no tiene ese objeto mágico.`);
        }
        return ok({ type: 'SpecialHired', leaderId: leader.id, kind: type.id, unitId, paid: { item: legend.id } }, placed, { type: 'LegendRemoved', legendId: legend.id });
      }
      if (command.item !== undefined) return fail('Solo los dragones se pagan con un objeto mágico.');
      let cost: number;
      if (isDragon(type)) {
        if (search!.price === null) return fail('Tira primero el precio del dragón, o págale con un objeto mágico.');
        cost = search!.price;
      } else {
        cost = specialCost(type);
      }
      if (cost > player.gold) return fail(`${player.name} tiene ${player.gold} GT y ${type.name.toLowerCase()} piden ${cost}.`);
      const pay: GameEvent[] = cost > 0 ? [{ type: 'GoldAdjusted', playerId: player.id, amount: -cost, reason: `Contrata ${type.name.toLowerCase()}` }] : [];
      return ok({ type: 'SpecialHired', leaderId: leader.id, kind: type.id, unitId, paid: { gold: cost } }, placed, ...pay);
    }

    case 'fightLeaders': {
      if (command.kind !== 'lord' && command.kind !== 'wizard') return fail('El duelo es de Lord contra Lord o de Wizard contra Wizard.');
      const sides = battleSides(state, command.attacker, command.attackerIds, command.defenderIds);
      if (typeof sides === 'string') return fail(sides);
      const { attackers, defenders } = sides;
      // Un líder con Anillo de Poder puede contar como del otro tipo, de nivel 3 (hoja MIT).
      const power = command.power ?? [];
      const ringError = power.length > 0 ? ringProblem(state, command.kind, power, attackers, defenders) : null;
      if (ringError) return fail(ringError);
      const current = battleOf(state, defenders[0]!.hex, command.attacker);
      const benched = new Set(command.kind === 'wizard' && current?.rounds === 0 ? current.asLord : []);
      const duel = duelBetween(command.kind, attackers, defenders, (u) => levelBonus(state, u, command.kind, attackers.includes(u) ? defenders : attackers), { ring: new Set(power), benched });
      if (duel.problem) return fail(duel.problem);
      // En árbitro los duelos van antes de la primera ronda, una sola vez cada uno y Lord contra Lord antes que Wizard contra Wizard (reglas 8f y 8g).
      if (state.mode === 'referee') {
        if ((command.round ?? 0) > 0) return fail('Los duelos de líderes van antes de la primera ronda (reglas 8f y 8g).');
        const done = duelsDone(battleOf(state, defenders[0]!.hex, command.attacker));
        if (done.includes(command.kind)) return fail(`El duelo de ${LEADER_KIND_NAMES[command.kind]} contra ${LEADER_KIND_NAMES[command.kind]} ya se ha hecho en esta batalla.`);
        if (command.kind === 'wizard' && pendingDuels(done, attackers, defenders, benched).includes('lord')) return fail('Primero el duelo de Lord contra Lord, y después el de Wizard contra Wizard (regla 8f).');
      }
      const [die, rng] = rollDie(state.rng);
      const result = duelResult(command.kind, duel.difference, die);
      return ok({
        type: 'LeadersEngaged',
        kind: command.kind,
        attacker: command.attacker,
        hex: { q: defenders[0]!.hex.q, r: defenders[0]!.hex.r },
        attackerLeader: duel.attacker.leader?.id ?? null,
        defenderLeader: duel.defender.leader?.id ?? null,
        attackerLevel: duel.attacker.level,
        defenderLevel: duel.defender.level,
        die,
        attackerLoss: result.attackerLoss,
        defenderLoss: result.defenderLoss,
        shift: result.shift,
        gains: duelGains(duel, result),
        involved: [...duel.attacker.leaders, ...duel.defender.leaders].map((u) => u.id),
        ...(power.length > 0 ? { power: [...power] } : {}),
        rng,
      });
    }

    case 'rollRound': {
      const sides = battleSides(state, command.attacker, command.attackerIds, command.defenderIds);
      if (typeof sides === 'string') return fail(sides);
      if (!Number.isInteger(command.round) || command.round < 1) return fail('La ronda empieza en 1.');
      const { attackers, defenders } = sides;
      const hex = defenders[0]!.hex;
      if (state.mode === 'referee' && command.round === 1) {
        const record = battleOf(state, hex, command.attacker);
        const pending = pendingDuels(duelsDone(record), attackers, defenders, new Set(record?.rounds === 0 ? record.asLord : []));
        if (pending.length > 0) return fail(`Antes de la primera ronda hay que resolver el duelo de ${pending.map((k) => `${LEADER_KIND_NAMES[k]} contra ${LEADER_KIND_NAMES[k]}`).join(' y el de ')} (reglas 8f y 8g).`);
      }
      const [values, rng] = rollDice(state.rng, 1, 6);
      return ok({ type: 'DiceRolled', purpose: command.purpose?.trim() ?? '', sides: 6, values, rng, round: { hex: { q: hex.q, r: hex.r }, attacker: command.attacker, number: command.round } });
    }

    case 'useItem': {
      const leader = state.units[command.leaderId];
      const problem = itemUseProblem(state, command.legendId, leader);
      if (problem) return fail(problem);
      const sides = battleSides(state, command.attacker, command.attackerIds, command.defenderIds);
      if (typeof sides === 'string') return fail(sides);
      const { attackers, defenders } = sides;
      const side = attackers.some((u) => u.id === leader!.id) ? 'attacker' : defenders.some((u) => u.id === leader!.id) ? 'defender' : null;
      if (side === null) return fail('El líder tiene que estar en la batalla para usar el objeto.');
      // Un Sombrero Antimagia en el bando contrario anula los objetos de esta batalla.
      const hatProblem = itemUseProblem(state, command.legendId, leader, side === 'attacker' ? defenders : attackers);
      if (hatProblem) return fail(hatProblem);
      const legend = state.legends[command.legendId]!;
      const effect = itemEffect(magicItem(legend.item!)!)!;
      const own = side === 'attacker' ? attackers : defenders;
      const enemy = side === 'attacker' ? defenders : attackers;
      // El Bastón de Golpear apunta al líder de más nivel de cada bando; los demás efectos con dado, a las fichas.
      const pick = (units: readonly Unit[]): string[] => (effect.type === 'mind' ? [bestLeader(units)?.id].filter((id): id is string => id !== undefined) : killVictims(effect, units).map((u) => u.id));
      const dice = rollItemUse(state.rng, effect, { enemy: pick(enemy), own: pick(own) }, { enemy: hasInspiration(state, enemy), own: hasInspiration(state, own) });
      return ok({
        type: 'ItemUsed',
        legendId: legend.id,
        leaderId: leader!.id,
        side,
        hex: { q: defenders[0]!.hex.q, r: defenders[0]!.hex.r },
        die: dice.die,
        rolls: dice.rolls.map((r) => ({ unitId: r.unitId, die: r.die })),
        ...(dice.panic !== undefined ? { panic: dice.panic } : {}),
        ...(dice.negated ? { negated: true as const } : {}),
        rng: dice.rng,
      }, ...(effect.type === 'potion' ? [{ type: 'LegendRemoved', legendId: legend.id } satisfies GameEvent] : []));
    }

    case 'summon': {
      const ctx = actionContext(state, command.legendId, command.leaderId, ['summon']);
      if (typeof ctx === 'string') return fail(ctx);
      const action = ctx.action as Extract<ItemAction, { type: 'summon' }>;
      if (ctx.legend.usedTurn === state.turn) return fail(`${ctx.item.name} ya se ha usado en este turno.`);
      if (command.kinds.length !== action.count) {
        const count = action.count === 1 ? 'una ficha' : action.count === 2 ? 'dos fichas' : `${action.count} fichas`;
        return fail(`${ctx.item.name} invoca ${count}: hay que elegir ${action.count === 1 ? 'una' : action.count === 2 ? 'dos' : action.count}.`);
      }
      for (const kind of command.kinds) {
        const problem = summonProblem(kind, action.from, ctx.player.alignment);
        if (problem) return fail(problem);
      }
      const [die, rng] = rollDie(state.rng);
      const hex = { q: ctx.leader.hex.q, r: ctx.leader.hex.r };
      const placed = itemOutcome(die) === 'works' ? command.kinds.map((kind, i): GameEvent => ({ type: 'UnitPlaced', unitId: `u${state.nextUnitNumber + i}`, owner: ctx.player.id, kind, hex, hired: true })) : [];
      return ok({ type: 'ItemActed', legendId: ctx.legend.id, leaderId: ctx.leader.id, action: 'summon', die, rng }, ...placed, ...(action.once ? [{ type: 'LegendRemoved', legendId: ctx.legend.id } satisfies GameEvent] : []));
    }

    case 'buildCastle': {
      const ctx = actionContext(state, command.legendId, command.leaderId, ['build']);
      if (typeof ctx === 'string') return fail(ctx);
      const terrain = WORLD.terrainAt(ctx.leader.hex);
      if (terrain === null || terrain === 'sea' || terrain === 'lake') return fail('Un castillo se construye en tierra, en el hex donde está el líder.');
      if (castleAt(state, ctx.leader.hex)) return fail('Ya hay un castillo en ese hex.');
      const [die, rng] = rollDie(state.rng);
      const hex = { q: ctx.leader.hex.q, r: ctx.leader.hex.r };
      const built: GameEvent[] = itemOutcome(die) === 'works' ? [{ type: 'CastlePlaced', castleId: `c${state.nextCastleNumber}`, hex, owner: ctx.player.id }] : [];
      return ok({ type: 'ItemActed', legendId: ctx.legend.id, leaderId: ctx.leader.id, action: 'build', die, rng }, ...built, { type: 'LegendRemoved', legendId: ctx.legend.id });
    }

    case 'controlUnit': {
      const ctx = actionContext(state, command.legendId, command.leaderId, ['control']);
      if (typeof ctx === 'string') return fail(ctx);
      const action = ctx.action as Extract<ItemAction, { type: 'control' }>;
      const sides = battleSides(state, command.attacker, command.attackerIds, command.defenderIds);
      if (typeof sides === 'string') return fail(sides);
      const { attackers, defenders } = sides;
      const side = attackers.some((u) => u.id === ctx.leader.id) ? 'attacker' : defenders.some((u) => u.id === ctx.leader.id) ? 'defender' : null;
      if (side === null) return fail('El líder tiene que estar en la batalla para leer el pergamino.');
      if (state.mode === 'referee' && (command.round ?? 0) > 0) return fail('Los pergaminos de control se leen antes de todo combate, antes de la primera ronda (regla 21d).');
      const own = side === 'attacker' ? attackers : defenders;
      const foes = side === 'attacker' ? defenders : attackers;
      const hat = antimagicOf(state, foes);
      if (hat) return fail(`${hat.name} del enemigo anula los objetos mágicos de esta batalla (hoja MIT).`);
      const target = foes.find((u) => u.id === command.targetId);
      if (!target) return fail('La ficha que se quiere arrebatar tiene que ser del enemigo y estar en la batalla.');
      if (!controllableBy(action, target)) return fail(`${unitType(target.kind)?.name ?? 'Esa ficha'} no es de un tipo que ${ctx.item.name} arrebate.`);
      const joinHex = (units: readonly Unit[], wanted: Hex | undefined): Hex | string => {
        const hex = wanted ?? units[0]!.hex;
        return units.some((u) => hexEquals(u.hex, hex)) ? { q: hex.q, r: hex.r } : 'La ficha arrebatada se pone con las fichas del bando que la lee.';
      };
      const [die, rng] = rollDie(state.rng);
      const outcome = itemOutcome(die);
      const burned: GameEvent = { type: 'LegendRemoved', legendId: ctx.legend.id };
      const acted: GameEvent = { type: 'ItemActed', legendId: ctx.legend.id, leaderId: ctx.leader.id, action: 'control', die, rng };
      if (outcome === 'works') {
        const to = side === 'defender' ? { q: defenders[0]!.hex.q, r: defenders[0]!.hex.r } : joinHex(attackers, command.to);
        if (typeof to === 'string') return fail(to);
        return ok(acted, { type: 'UnitControlled', unitId: target.id, by: ctx.player.id, to }, burned);
      }
      if (outcome === 'perverts' && target.owner !== null) {
        // Se vuelve contra quien lo lee: el enemigo arrebata su ficha más fuerte de ese tipo.
        const loss = own.filter((u) => controllableBy(action, u)).sort((a, b) => (unitType(b.kind)?.attack ?? 0) + (unitType(b.kind)?.defense ?? 0) - ((unitType(a.kind)?.attack ?? 0) + (unitType(a.kind)?.defense ?? 0)) || b.z - a.z)[0];
        if (loss) {
          const to = side === 'attacker' ? { q: defenders[0]!.hex.q, r: defenders[0]!.hex.r } : joinHex(attackers, undefined);
          if (typeof to === 'string') return fail(to);
          return ok(acted, { type: 'UnitControlled', unitId: loss.id, by: target.owner, to }, burned);
        }
      }
      return ok(acted, burned);
    }

    case 'callElementals': {
      const ctx = actionContext(state, command.legendId, command.leaderId, ['jar']);
      if (typeof ctx === 'string') return fail(ctx);
      if (Object.values(state.units).some((u) => u.immune === ctx.legend.id)) return fail('Los Elementales de la Jarra ya están en el mapa.');
      const hex = { q: ctx.leader.hex.q, r: ctx.leader.hex.r };
      return ok({ type: 'UnitPlaced', unitId: `u${state.nextUnitNumber}`, owner: ctx.player.id, kind: 'elementals', hex, hired: true, immune: ctx.legend.id });
    }

    case 'claimWealth': {
      const ctx = actionContext(state, command.legendId, command.leaderId, ['wealth']);
      if (typeof ctx === 'string') return fail(ctx);
      if (ctx.legend.usedTurn === state.turn) return fail(`${ctx.item.name} ya ha dado su oro en este turno.`);
      const action = ctx.action as Extract<ItemAction, { type: 'wealth' }>;
      return ok({ type: 'WealthClaimed', legendId: ctx.legend.id, playerId: ctx.player.id, amount: action.gold });
    }

    case 'releaseControlled': {
      const grabbed = Object.values(state.units).filter((u) => u.controlled !== undefined);
      if (grabbed.length === 0) return fail('No hay ninguna ficha arrebatada por un pergamino.');
      return ok(...grabbed.map((u): GameEvent => ({ type: 'UnitRemoved', unitId: u.id, reason: 'control' })));
    }

    case 'setMoveItem': {
      const ctx = actionContext(state, command.legendId, command.leaderId, ['speed', 'fly', 'sail', 'ship']);
      if (typeof ctx === 'string') return fail(ctx);
      if (ctx.legend.usedTurn === state.turn) return fail(`${ctx.item.name} ya se ha usado en este turno.`);
      if (command.mode !== undefined && (command.mode !== 'speed' && command.mode !== 'fly')) return fail('El objeto da más movimiento o vuelo.');
      if (command.mode === 'speed' && !(ctx.action.type === 'speed' || (ctx.action.type === 'fly' && ctx.action.speed))) return fail(`${ctx.item.name} no da más movimiento por tierra.`);
      if (command.mode === 'fly' && ctx.action.type !== 'fly') return fail(`${ctx.item.name} no deja volar.`);
      const boost = moveBoostOf(ctx.action, command.mode);
      if (!boost) return fail(`${ctx.item.name} no da movimiento.`);
      if (ctx.leader.carrier !== undefined) return fail('Un líder que va en una flota se mueve con ella.');
      if (ctx.leader.moveBoost) return fail('Este líder ya usa un objeto de movimiento en este turno.');
      if (ctx.leader.mpSpent > 0) return fail('El líder ya se ha movido en este turno: el objeto se usa en lugar del movimiento normal (hoja MIT).');
      if (boost.mode === 'sea' && !isWaterStart(WORLD, ctx.leader.hex)) return fail('El líder tiene que salir de un puerto, el mar, un lago, la costa o un río (hoja MIT, RWA y RSH).');
      // La Túnica de los Barcos lleva gratis a todas las fichas apiladas con el líder, si no se han movido.
      let carry: UnitId[] | undefined;
      if (ctx.action.type === 'ship') {
        const riders = Object.values(state.units).filter((u) => u.id !== ctx.leader.id && u.owner === ctx.leader.owner && hexEquals(u.hex, ctx.leader.hex) && u.carrier === undefined && !isFleet(u));
        if (riders.some((u) => u.mpSpent > 0 || u.moveBoost)) return fail('La Túnica de los Barcos lleva a todas las fichas apiladas con el líder, y ninguna puede haberse movido este turno (hoja MIT, RSH).');
        carry = riders.map((u) => u.id);
      }
      const guardKind = ctx.action.type === 'fly' && command.mode !== 'speed' ? ctx.action.guard : undefined;
      return ok({
        type: 'MoveItemSet',
        legendId: ctx.legend.id,
        leaderId: ctx.leader.id,
        mp: boost.mp,
        mode: boost.mode,
        ...(carry && carry.length > 0 ? { carry } : {}),
        ...(guardKind ? { guard: { unitId: `u${state.nextUnitNumber}`, kind: guardKind } } : {}),
      });
    }

    case 'setAdvanced': {
      if (typeof command.on !== 'boolean') return fail('El Avanzado se activa o se quita.');
      if (state.mode === 'referee' && !command.on && state.phase === 'tax') return fail('No se quita el Avanzado en plena fase de impuestos: acaba la fase y entonces cámbialo.');
      if (state.advanced === command.on) return fail(`El Avanzado ya está ${command.on ? 'activado' : 'quitado'}.`);
      return ok({ type: 'AdvancedSet', on: command.on });
    }

    case 'taxCity': {
      const player = state.players[command.playerId];
      if (!player) return fail(`No hay ningún jugador "${command.playerId}".`);
      if (!isHex(command.hex)) return fail('Hex no válido.');
      const problem = taxProblem(state, player.id, command.hex, command.stated);
      if (problem) return fail(problem);
      const place = placeAt(command.hex)!;
      const [die, afterDie] = rollDie(state.rng);
      const outcome = taxOutcome(command.stated, die);
      const hex = { q: command.hex.q, r: command.hex.r };
      if (!outcome.rebellion) return ok({ type: 'CityTaxed', hex, player: player.id, stated: command.stated, die, times: outcome.times, rebellion: false, rng: afterDie });
      // La rebelión: el dado por el valor de la ciudad son las fichas rebeldes que salen (regla 2).
      const [rebelDie, rng] = rollDie(afterDie);
      const kinds = rebelPlacement(state, hex, rebelUnits(rebelStrength(rebelDie, place.value)));
      return ok(
        { type: 'CityTaxed', hex, player: player.id, stated: command.stated, die, times: outcome.times, rebellion: true, rebelDie, rng },
        ...kinds.map(({ kind, inCastle }, i): GameEvent => ({ type: 'UnitPlaced', unitId: `u${state.nextUnitNumber + i}`, owner: null, kind, hex, rebel: true, ...(inCastle ? { inCastle: true as const } : {}) })),
      );
    }

    case 'fleetBattle': {
      if (!isHex(command.hex)) return fail('Hex no válido.');
      const sides = fleetSides(state, command.playerId, command.hex, command.fleetIds);
      if (typeof sides === 'string') return fail(sides);
      const target = transportTarget(sides, command.target);
      if (typeof target === 'string') return fail(target);
      const roll = rollFleets(state, sides);
      return ok({
        type: 'FleetsFought',
        hex: { q: command.hex.q, r: command.hex.r },
        attacker: command.playerId,
        fleetIds: [...command.fleetIds],
        ...(target ? { target: target.id } : {}),
        rolls: roll.rolls,
        counter: roll.counter,
        rng: roll.rng,
      });
    }

    case 'scoutCity': {
      const player = state.players[command.playerId];
      if (!player) return fail(`No hay ningún jugador "${command.playerId}".`);
      if (!isHex(command.hex)) return fail('Hex no válido.');
      const problem = scoutProblem(state, player.id, command.unitId, command.hex, command.legendId);
      if (problem) return fail(problem);
      const place = placeAt(command.hex)!;
      const legend = legendAt(state, command.hex)!;
      const hex = { q: command.hex.q, r: command.hex.r };
      // Con la Túnica de los Ojos no se tira; si no, hace falta un 1 (regla 5).
      let rng = state.rng;
      let die: number | undefined;
      if (command.legendId === undefined) {
        [die, rng] = rollDie(rng);
      }
      const found = command.legendId !== undefined || die === 1;
      const base = { type: 'CityScouted' as const, hex, player: player.id, unitId: command.unitId, ...(die !== undefined ? { die } : {}), found };
      if (!found || cityDefenders(state, hex).length > 0) return ok({ ...base, rng });
      // Las defensas todavía no habían salido: aparecen ahora, con el monstruo si lo hay, sin que ataque al explorador.
      const roll = rollCityDefense({ ...state, rng }, place, legend);
      const kinds = [...roll.units, ...(roll.monster ? [roll.monster] : [])];
      return ok(
        { ...base, defense: { die: roll.die, strength: roll.strength, ...(roll.leader ? { leader: roll.leader } : {}) }, rng: roll.rng },
        ...kinds.map((kind, i): GameEvent => ({ type: 'UnitPlaced', unitId: `u${state.nextUnitNumber + i}`, owner: null, kind, hex })),
      );
    }

    case 'bargainCity': {
      const player = state.players[command.playerId];
      if (!player) return fail(`No hay ningún jugador "${command.playerId}".`);
      if (!isHex(command.hex)) return fail('Hex no válido.');
      const problem = bargainProblem(state, player.id, command.leaderId, command.hex);
      if (problem) return fail(problem);
      const leader = state.units[command.leaderId]!;
      const accompany = command.accompany ?? [];
      const withProblem = accompanyProblem(state, player.id, leader, accompany);
      if (withProblem) return fail(withProblem);
      const place = placeAt(command.hex)!;
      const legend = legendAt(state, command.hex)!;
      const hex = { q: command.hex.q, r: command.hex.r };
      const { level } = bargainLevel(state, leader);
      const roll = rollBargain(state, hex);
      const result = bargainOutcome(state, player.id, hex, level, roll);
      const bargained: GameEvent = {
        type: 'CityBargained',
        hex,
        player: player.id,
        leaderId: leader.id,
        level,
        ...(roll.defenseDie !== undefined ? { defenseDie: roll.defenseDie } : {}),
        strength: roll.strength,
        die: roll.die,
        outcome: result.outcome,
        ...(result.times !== undefined ? { times: result.times } : {}),
        ...(result.cost !== undefined ? { cost: result.cost } : {}),
        rng: roll.rng,
      };
      if (result.outcome === 'nodeal' || result.outcome === 'broke') return ok(bargained);
      // La ciudad se une o se le paga: sus defensas se quedan con el jugador (j) o desaparecen, el líder entra con su pila y se queda la leyenda (regla 3a).
      const known = knownDefense(state, hex);
      const kinds = known.units.length > 0 ? known.units.map((u) => u.kind) : cityDefenseUnits(roll.strength);
      const events: GameEvent[] = [bargained, ...known.units.map((u): GameEvent => ({ type: 'UnitRemoved', unitId: u.id }))];
      if (result.outcome === 'join') {
        events.push(...kinds.map((kind, i): GameEvent => ({ type: 'UnitPlaced', unitId: `u${state.nextUnitNumber + i}`, owner: player.id, kind, hex })));
      } else {
        events.push({ type: 'GoldAdjusted', playerId: player.id, amount: -(result.cost ?? 0), reason: `Regatea con ${place.name}` });
      }
      for (const id of [leader.id, ...accompany]) events.push({ type: 'UnitMoved', unitId: id, to: hex, reason: 'advance' });
      events.push({ type: 'PlaceControlled', hex, owner: player.id });
      if (!legend.revealed) events.push({ type: 'LegendRevealed', legendId: legend.id });
      events.push(legend.counter.kind === 'item' ? { type: 'LegendItemTaken', legendId: legend.id, playerId: player.id } : { type: 'LegendRemoved', legendId: legend.id });
      return ok(...events);
    }

    case 'setMode': {
      if (command.mode !== 'council' && command.mode !== 'referee') return fail('El modo es consejo o árbitro.');
      if (state.mode === command.mode) return fail(`La mesa ya está en modo ${MODE_NAMES[command.mode].toLowerCase()}.`);
      return ok({ type: 'ModeSet', mode: command.mode });
    }

    case 'nextPhase': {
      if (state.playerOrder.length === 0) return fail('Todavía no hay jugadores.');
      if (state.phase === 'done') return fail('Todos han acabado su turno: toca pasar al turno siguiente.');
      const problem = leaveProblem(state, activePlayer(state), 'phase');
      if (problem) return fail(problem);
      const next = followingPosition(state);
      return ok({ type: 'PhaseSet', turnPlayer: next.turnPlayer, phase: next.phase });
    }

    case 'endTurn': {
      if (state.playerOrder.length === 0) return fail('Todavía no hay jugadores.');
      if (state.phase === 'done') return fail('Todos han acabado su turno: toca pasar al turno siguiente.');
      const problem = leaveProblem(state, activePlayer(state), 'turn');
      if (problem) return fail(problem);
      const next = afterTurn(state);
      return ok({ type: 'PhaseSet', turnPlayer: next.turnPlayer, phase: next.phase });
    }

    case 'setPhase': {
      if (state.mode === 'referee') return fail('En modo árbitro las fases se pasan con "Siguiente fase": no se marcan a mano.');
      if (state.playerOrder.length === 0) return fail('Todavía no hay jugadores.');
      if (command.phase !== 'done' && !phasesFor(state.turn, state.advanced).includes(command.phase)) return fail(`En este turno no hay fase de ${PHASE_NAMES[command.phase]?.toLowerCase() ?? command.phase}.`);
      if (command.phase === state.phase) return fail('Ya está en esa fase.');
      return ok({ type: 'PhaseSet', turnPlayer: command.phase === 'done' ? state.playerOrder.length - 1 : state.turnPlayer, phase: command.phase });
    }

    case 'endGame': {
      if (state.ended) return fail('La partida ya ha terminado.');
      if (command.reason === 'vote') return ok({ type: 'GameEnded', reason: 'vote', winners: winnersOf(state) });
      const condition = endCondition(state);
      if (!condition || condition.reason !== command.reason) {
        return fail(command.reason === 'time' ? `La partida solo acaba por tiempo al final del turno ${LAST_TURN}.` : 'Todavía no se cumple esa condición: quedan líderes de varios jugadores.');
      }
      return ok({ type: 'GameEnded', reason: condition.reason, winners: condition.winners });
    }

    case 'embark': {
      const fleet = state.units[command.fleetId];
      if (new Set(command.unitIds).size !== command.unitIds.length) return fail('Una ficha aparece dos veces.');
      const units: Unit[] = [];
      for (const id of command.unitIds) {
        const unit = state.units[id];
        if (!unit) return fail(`No hay ninguna ficha "${id}".`);
        units.push(unit);
      }
      const problem = embarkProblem(state, WORLD, fleet, units);
      if (problem) return fail(problem);
      const player = state.players[fleet!.owner!];
      if (!player) return fail('La flota no es de ningún jugador.');
      const cost = units.length * EMBARK_COST;
      if (cost > player.gold) return fail(`${player.name} tiene ${player.gold} GT y embarcar ${units.length === 1 ? 'una ficha cuesta' : `${units.length} fichas cuesta`} ${cost} (regla 7c.2:1).`);
      return ok(
        ...units.map((u): GameEvent => ({ type: 'UnitEmbarked', unitId: u.id, fleetId: fleet!.id })),
        { type: 'GoldAdjusted', playerId: player.id, amount: -cost, reason: `Embarca ${units.length === 1 ? '1 ficha' : `${units.length} fichas`}` },
      );
    }

    case 'debark': {
      if (new Set(command.unitIds).size !== command.unitIds.length) return fail('Una ficha aparece dos veces.');
      const units: Unit[] = [];
      for (const id of command.unitIds) {
        const unit = state.units[id];
        if (!unit) return fail(`No hay ninguna ficha "${id}".`);
        units.push(unit);
      }
      const problem = debarkProblem(state, WORLD, units);
      if (problem) return fail(problem);
      return ok(...units.map((u): GameEvent => ({ type: 'UnitDebarked', unitId: u.id })));
    }

    case 'startStudy': {
      const wizard = state.units[command.leaderId];
      if (!wizard) return fail('No hay ningún Wizard con ese identificador.');
      const problem = studyProblem(state, wizard);
      if (problem) return fail(problem);
      return ok({ type: 'StudyStarted', unitId: wizard.id });
    }

    case 'stopStudy': {
      const wizard = state.units[command.leaderId];
      if (!wizard || wizard.studySince === undefined) return fail('Ese Wizard no está estudiando.');
      return ok({ type: 'StudyStopped', unitId: wizard.id });
    }

    case 'setLevel': {
      const unit = state.units[command.unitId];
      if (!unit || !isLeaderUnit(unit)) return fail('Solo un líder tiene nivel.');
      if (!Number.isInteger(command.level) || command.level < START_LEVEL || command.level > MAX_LEVEL) return fail(`El nivel va de ${START_LEVEL} a ${MAX_LEVEL}.`);
      if (levelOf(unit) === command.level) return fail(`Ya es de nivel ${command.level}.`);
      return ok({ type: 'LevelChanged', unitId: unit.id, level: command.level, reason: 'manual' });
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
      const player: Player = { id: event.playerId, name: event.name, alignment: event.alignment, ...(event.set === 2 ? { set: 2 as const } : {}), gold: 0 };
      return {
        ...state,
        players: { ...state.players, [player.id]: player },
        playerOrder: [...state.playerOrder, player.id],
      };
    }

    case 'UnitPlaced': {
      if (state.units[event.unitId]) throw new Error(`Ficha repetida: ${event.unitId}`);
      // El líder local de una ciudad (regla 22) aparece con el tipo y el nivel que salieron en sus dados.
      const local = isLeaderMonsterKind(event.kind) ? legendAt(state, event.hex)?.leader : undefined;
      const unit: Unit = {
        id: event.unitId,
        owner: event.owner,
        kind: event.kind,
        hex: event.hex,
        z: state.nextZ,
        mpSpent: 0,
        ...(event.hired ? { hiredTurn: state.turn } : {}),
        ...(event.inCastle ? { inCastle: true as const } : {}),
        ...(event.rebel ? { rebel: true as const } : {}),
        ...(event.immune ? { immune: event.immune } : {}),
        ...(event.guardOf ? { guardOf: event.guardOf } : {}),
        ...(local ? { level: local.level, leaderKind: local.kind } : {}),
      };
      if (event.inCastle && !event.rebel) {
        const problem = castleEntryProblem(state, event.hex, event.owner, event.kind);
        if (problem) throw new Error(`Ficha en el castillo que no cabe: ${problem}`);
      }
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
      const move = movePoints(unit).move;
      // Una ficha embarcada solo se mueve a donde está su flota (regla 7c.1).
      if (unit.carrier !== undefined && !hexEquals(requireUnit(state, unit.carrier).hex, event.to)) throw new Error(`Una ficha embarcada no se mueve sola: ${unit.id}`);
      if (event.mp !== undefined && unit.mpSpent + event.mp > move) throw new Error(`Movimiento de más: ${unit.id} gasta ${unit.mpSpent + event.mp} de ${move} MP`);
      // Quien se mueve sale del castillo: dentro de él solo se está en el hex donde está.
      // Y un Wizard que se mueve deja de estudiar: hacen falta cuatro turnos seguidos (regla 5b.1).
      const { inCastle: _left, studySince: _studying, ...outside } = unit;
      return {
        ...state,
        units: { ...state.units, [unit.id]: { ...outside, hex: event.to, z: state.nextZ, mpSpent: unit.mpSpent + (event.mp ?? 0) } },
        nextZ: state.nextZ + 1,
      };
    }

    case 'UnitRemoved': {
      const unit = requireUnit(state, event.unitId);
      // Si cae una flota, caen con ella las fichas que lleva (regla 7c.1).
      const sunk = new Set([event.unitId, ...(isFleet(unit) ? passengersOf(state, unit.id).map((u) => u.id) : [])]);
      const units = Object.fromEntries(Object.entries(state.units).filter(([id]) => !sunk.has(id)));
      if (event.reason === 'control' && unit.controlled === undefined) throw new Error(`Esa ficha no estaba arrebatada: ${unit.id}`);
      // Una ficha que cae de una flota de transporte herida cuenta contra lo que le falta por quitar (Avanzado, regla 6c).
      const carrier = unit.carrier === undefined ? undefined : units[unit.carrier];
      if (carrier?.pendingLoss !== undefined) {
        const { pendingLoss, ...rest } = carrier;
        units[carrier.id] = pendingLoss > 1 ? { ...rest, pendingLoss: pendingLoss - 1 } : rest;
      }
      if (event.reason !== 'attrition') return { ...state, units };
      // Una baja por atrición cuenta contra lo que dijo el dado: un fichero retocado no puede quitar más.
      const record = unit.owner === null ? undefined : state.attrition[unit.owner];
      if (!record || record.turn !== state.turn || record.removed >= record.loss) throw new Error(`Atrición que no toca: ${unit.id}`);
      return { ...state, units, attrition: { ...state.attrition, [unit.owner!]: { ...record, removed: record.removed + 1 } } };
    }

    case 'GoldAdjusted':
      return withGold(state, event.playerId, event.amount);

    case 'GoldTransferred':
      return withGold(withGold(state, event.from, -event.amount), event.to, event.amount);

    case 'DiceRolled': {
      const rolled = { ...state, rng: event.rng, lastRoll: { purpose: event.purpose, sides: event.sides, values: event.values } };
      const round = event.round;
      // La ronda 1 empieza una batalla; las demás cuentan sobre la que sigue.
      return round ? withBattle(rolled, round.hex, round.attacker, (b) => ({ ...b, rounds: round.number === 1 ? 1 : b.rounds + 1 })) : rolled;
    }

    case 'TurnAdvanced':
      if (event.turn !== state.turn + 1) throw new Error(`Salto de turno: del ${state.turn} al ${event.turn}`);
      // Cada turno, cada ficha vuelve a tener todos sus MP (regla 7a).
      return {
        ...state,
        turn: event.turn,
        // Empieza un turno nuevo: otra vez el primer jugador, en su movimiento.
        turnPlayer: firstToPlay(state),
        phase: 'move',
        units: Object.fromEntries(
          Object.entries(state.units)
            // La guardia de una túnica se va al acabar el turno.
            .filter(([, u]) => u.guardOf === undefined)
            .map(([id, u]) => {
              // Un objeto de movimiento vale un turno: el líder vuelve a moverse como siempre. Y la poción, si no se usó, se evapora.
              const { moveBoost: _spent, potion: _drunk, ...rest } = u;
              return [id, u.mpSpent || u.moveBoost || u.potion ? { ...rest, mpSpent: 0 } : u];
            }),
        ),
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

    case 'UnitCastled': {
      const unit = requireUnit(state, event.unitId);
      if (!event.inside) {
        const { inCastle: _out, ...outside } = unit;
        return { ...state, units: { ...state.units, [unit.id]: outside } };
      }
      const problem = castleEntryProblem(state, unit.hex, unit.owner, unit.kind);
      if (problem) throw new Error(`Ficha en el castillo que no cabe: ${problem}`);
      return { ...state, units: { ...state.units, [unit.id]: { ...unit, inCastle: true as const } } };
    }

    case 'CityAttacked': {
      const legend = legendAt(state, event.hex);
      if (!legend || !state.players[event.attacker]) throw new Error('Ataque a una ciudad sin leyenda.');
      const next = event.leader ? { ...legend, leader: { kind: event.leader.kind, level: event.leader.level } } : legend;
      const dealt = dealingsAt(state, event.hex);
      return {
        ...state,
        rng: event.rng,
        legends: { ...state.legends, [legend.id]: next },
        dealings: { ...state.dealings, [hexKey(event.hex)]: { ...dealt, attacked: { turn: state.turn, player: event.attacker } } },
      };
    }

    case 'CityScouted': {
      const legend = legendAt(state, event.hex);
      if (!legend || !state.players[event.player]) throw new Error('Exploración de una ciudad sin leyenda.');
      const dealt = dealingsAt(state, event.hex);
      const leader = event.defense?.leader;
      return {
        ...state,
        rng: event.rng,
        legends: leader ? { ...state.legends, [legend.id]: { ...legend, leader: { kind: leader.kind, level: leader.level } } } : state.legends,
        dealings: {
          ...state.dealings,
          [hexKey(event.hex)]: {
            ...dealt,
            scouted: { turn: state.turn, player: event.player },
            spies: event.found && !dealt.spies.includes(event.player) ? [...dealt.spies, event.player] : dealt.spies,
          },
        },
      };
    }

    case 'CityBargained': {
      const leader = requireUnit(state, event.leaderId);
      if (!state.players[event.player]) throw new Error(`Jugador desconocido: ${event.player}`);
      const dealt = dealingsAt(state, event.hex);
      return {
        ...state,
        rng: event.rng,
        units: { ...state.units, [leader.id]: { ...leader, bargainTurn: state.turn } },
        dealings: {
          ...state.dealings,
          [hexKey(event.hex)]: {
            ...dealt,
            bargained: { ...dealt.bargained, [event.player]: state.turn },
            noDeal: event.outcome === 'nodeal' && !dealt.noDeal.includes(event.player) ? [...dealt.noDeal, event.player] : dealt.noDeal,
          },
        },
      };
    }

    case 'PlaceControlled': {
      const key = hexKey(event.hex);
      const place = placeAt(event.hex);
      if (!place || !isIncomePlace(place)) throw new Error(`Eso no es una ciudad ni un pueblo: ${key}`);
      if (event.owner === null) {
        const { [key]: _lost, ...control } = state.control;
        return { ...state, control };
      }
      if (!state.players[event.owner]) throw new Error(`Jugador desconocido: ${event.owner}`);
      return { ...state, control: { ...state.control, [key]: event.owner } };
    }

    case 'AttritionRolled': {
      if (!state.players[event.playerId]) throw new Error(`Jugador desconocido: ${event.playerId}`);
      if (!turnInfo(state.turn).attrition) throw new Error(`El turno ${state.turn} no es de atrición.`);
      if (state.attrition[event.playerId]?.turn === state.turn) throw new Error(`Atrición repetida: ${event.playerId}`);
      return {
        ...state,
        rng: event.rng,
        attrition: { ...state.attrition, [event.playerId]: { turn: state.turn, die: event.die, loss: event.loss, removed: 0 } },
      };
    }

    case 'IncomeCollected': {
      if (!turnInfo(state.turn).endsMonth) throw new Error(`El turno ${state.turn} no cierra el mes.`);
      if (state.incomeTurn[event.playerId] === state.turn) throw new Error(`Ingresos cobrados dos veces: ${event.playerId}`);
      return { ...withGold(state, event.playerId, event.amount), incomeTurn: { ...state.incomeTurn, [event.playerId]: state.turn } };
    }

    case 'SpecialSought': {
      requireUnit(state, event.leaderId);
      if (state.searches[event.leaderId]?.turn === state.turn) throw new Error(`Búsqueda repetida: ${event.leaderId}`);
      return {
        ...state,
        rng: event.rng,
        searches: { ...state.searches, [event.leaderId]: { turn: state.turn, kind: event.kind, die: event.die, found: event.found, price: null, hired: false } },
      };
    }

    case 'DragonPriceRolled': {
      const search = state.searches[event.leaderId];
      if (!searchIsLive(search, state.turn) || search!.price !== null) throw new Error(`Precio de dragón que no toca: ${event.leaderId}`);
      return { ...state, rng: event.rng, searches: { ...state.searches, [event.leaderId]: { ...search!, price: dragonPrice(event.die) } } };
    }

    case 'SpecialHired': {
      const search = state.searches[event.leaderId];
      if (!searchIsLive(search, state.turn) || search!.kind !== event.kind) throw new Error(`Contratación que no toca: ${event.leaderId}`);
      return { ...state, searches: { ...state.searches, [event.leaderId]: { ...search!, hired: true } } };
    }

    case 'LeadersEngaged': {
      const involved = new Set(event.involved);
      for (const id of event.involved) if (!isLeaderUnit(requireUnit(state, id))) throw new Error(`Eso no es un líder: ${id}`);
      let units = state.units;
      for (const id of event.gains) {
        if (!involved.has(id)) throw new Error(`Sube de nivel quien no combate: ${id}`);
        const unit = units[id]!;
        units = { ...units, [id]: { ...unit, level: levelOf(unit) + 1 } };
      }
      // Quien combate deja de estudiar (regla 5b.1).
      for (const id of event.involved) {
        const { studySince: _stopped, potion: _drunk, ...rest } = units[id]!;
        units = { ...units, [id]: rest };
      }
      // Con la batalla sin empezar, el duelo se suma a los de antes; si ya hubo rondas, es una batalla nueva.
      const turnedLord = event.kind === 'lord' ? (event.power ?? []).filter((id) => units[id]?.kind === 'wizard') : [];
      return withBattle({ ...state, rng: event.rng, units }, event.hex, event.attacker, (b) =>
        b.rounds === 0 ? { ...b, duels: [...b.duels, event.kind], asLord: [...b.asLord, ...turnedLord] } : { ...b, rounds: 0, duels: [event.kind], asLord: turnedLord },
      );
    }

    case 'AdvancedSet':
      return { ...state, advanced: event.on };

    case 'CityTaxed': {
      const key = hexKey(event.hex);
      const place = placeAt(event.hex);
      if (!place || place.kind !== 'city' || state.control[key] !== event.player) throw new Error(`Impuestos a una ciudad que no es del jugador: ${key}`);
      if (state.taxes[key]?.turn === state.turn) throw new Error(`Impuestos cobrados dos veces en un mes: ${key}`);
      const record = { turn: state.turn, player: event.player, stated: event.stated, times: event.times, rebellion: event.rebellion };
      return { ...state, rng: event.rng, taxes: { ...state.taxes, [key]: record } };
    }

    case 'ModeSet':
      return { ...state, mode: event.mode };

    case 'PhaseSet': {
      if (!Number.isInteger(event.turnPlayer) || event.turnPlayer < 0 || event.turnPlayer >= Math.max(1, state.playerOrder.length)) throw new Error(`Jugador de turno fuera de la partida: ${event.turnPlayer}`);
      if (event.phase !== 'done' && !phasesFor(state.turn, state.advanced).includes(event.phase)) throw new Error(`Fase que no hay en este turno: ${event.phase}`);
      // En modo árbitro el turno solo avanza: nunca vuelve a una fase ni a un jugador anteriores.
      const forward = event.turnPlayer > state.turnPlayer || (event.turnPlayer === state.turnPlayer && phaseRank(state.turn, state.advanced, event.phase) > phaseRank(state.turn, state.advanced, state.phase));
      if (state.mode === 'referee' && !forward) throw new Error('En modo árbitro el turno no vuelve atrás.');
      return { ...state, turnPlayer: event.turnPlayer, phase: event.phase };
    }

    case 'GameEnded': {
      if (state.ended) throw new Error('La partida ya había terminado.');
      if (event.winners.some((id) => !state.players[id])) throw new Error('Ganador desconocido.');
      return { ...state, ended: { reason: event.reason, winners: event.winners } };
    }

    case 'UnitEmbarked': {
      const unit = requireUnit(state, event.unitId);
      const fleet = requireUnit(state, event.fleetId);
      if (!isFleet(fleet) || isFleet(unit) || unit.carrier !== undefined || !hexEquals(unit.hex, fleet.hex)) throw new Error(`Embarque que no toca: ${unit.id}`);
      // Embarcar gasta todo el movimiento de la ficha y de la flota (regla 7c.2:4).
      const spend = (u: Unit): Unit => ({ ...u, mpSpent: movePoints(u).move || u.mpSpent });
      return { ...state, units: { ...state.units, [unit.id]: { ...spend(unit), carrier: fleet.id }, [fleet.id]: spend(fleet) } };
    }

    case 'UnitDebarked': {
      const unit = requireUnit(state, event.unitId);
      const fleet = unit.carrier !== undefined ? requireUnit(state, unit.carrier) : undefined;
      if (!fleet) throw new Error(`Desembarque que no toca: ${unit.id}`);
      const { carrier: _off, ...free } = unit;
      const spend = (u: Unit): Unit => ({ ...u, mpSpent: movePoints(u).move || u.mpSpent });
      return { ...state, units: { ...state.units, [unit.id]: spend(free as Unit), [fleet.id]: spend(fleet) } };
    }

    case 'FleetsFought': {
      const sides = fleetSides(state, event.attacker, event.hex, event.fleetIds);
      if (typeof sides === 'string') throw new Error(sides);
      const target = event.target === undefined ? null : (sides.enemyTransports.find((u) => u.id === event.target) ?? null);
      if (event.target !== undefined && !target) throw new Error('Combate naval contra una flota que no está.');
      const outcome = fleetResult(state, sides, target, event);
      // Las flotas de guerra que atacan o responden no vuelven a atacar este turno (regla 6c.1.2).
      const tired = new Set([...sides.attackers, ...(event.counter.length > 0 ? sides.enemyWar : [])].map((u) => u.id));
      const gone = new Set<string>([...outcome.enemyLost, ...outcome.ownLost]);
      if (outcome.sunk && outcome.target) {
        gone.add(outcome.target);
        for (const u of passengersOf(state, outcome.target)) gone.add(u.id);
      }
      const units: Record<string, Unit> = {};
      for (const [id, u] of Object.entries(state.units)) {
        if (gone.has(id)) continue;
        // Una flota de transporte herida pierde fichas a elección de su dueño: se apuntan las que faltan por quitar.
        const hurt = !outcome.sunk && outcome.target === id ? { pendingLoss: (u.pendingLoss ?? 0) + outcome.loss } : {};
        units[id] = tired.has(id) ? { ...u, ...hurt, fleetTurn: state.turn } : { ...u, ...hurt };
      }
      return { ...state, rng: event.rng, units };
    }

    case 'AirTransported': {
      const carrier = requireUnit(state, event.carrierId);
      const passenger = requireUnit(state, event.unitId);
      if (!airLiftPair([carrier, passenger]) || hexDistance(carrier.hex, event.to) > AIR_LIFT_RANGE || hexEquals(carrier.hex, event.to)) throw new Error(`Transporte por aire que no toca: ${carrier.id}`);
      // Los dos gastan todo su movimiento (regla 7d.21).
      const arrive = (u: Unit, z: number): Unit => {
        const { inCastle: _left, studySince: _studying, ...rest } = u;
        return { ...rest, hex: event.to, z, mpSpent: movePoints(u).move || u.mpSpent };
      };
      return {
        ...state,
        units: { ...state.units, [carrier.id]: arrive(carrier, state.nextZ), [passenger.id]: arrive(passenger, state.nextZ + 1) },
        nextZ: state.nextZ + 2,
      };
    }

    case 'ItemActed': {
      requireUnit(state, event.leaderId);
      const legend = state.legends[event.legendId];
      if (!legend || legend.place.at !== 'player') throw new Error(`Objeto que no se puede usar: ${event.legendId}`);
      if (legend.usedTurn === state.turn && event.action === 'summon') throw new Error(`Objeto usado dos veces en el turno: ${event.legendId}`);
      return { ...withLegend(state, event.legendId, (l) => ({ ...l, usedTurn: state.turn })), rng: event.rng };
    }

    case 'WealthClaimed': {
      const legend = state.legends[event.legendId];
      if (!legend || legend.place.at !== 'player' || legend.place.playerId !== event.playerId || legend.usedTurn === state.turn) throw new Error(`Oro de un objeto que no toca: ${event.legendId}`);
      return withLegend(withGold(state, event.playerId, event.amount), event.legendId, (l) => ({ ...l, usedTurn: state.turn }));
    }

    case 'UnitControlled': {
      const unit = requireUnit(state, event.unitId);
      if (unit.controlled !== undefined || !state.players[event.by]) throw new Error(`Control que no toca: ${unit.id}`);
      const { inCastle: _out, studySince: _studying, ...rest } = unit;
      return { ...state, units: { ...state.units, [unit.id]: { ...rest, owner: event.by, hex: event.to, z: state.nextZ, controlled: { from: unit.owner } } }, nextZ: state.nextZ + 1 };
    }

    case 'MoveItemSet': {
      const unit = requireUnit(state, event.leaderId);
      if (!isLeaderUnit(unit) || unit.mpSpent > 0 || unit.moveBoost) throw new Error(`Objeto de movimiento que no toca: ${unit.id}`);
      const boost = { mp: event.mp, mode: event.mode, legendId: event.legendId };
      let units: Record<string, Unit> = { ...state.units, [unit.id]: { ...unit, moveBoost: boost } };
      // Las fichas que lleva la Túnica de los Barcos se mueven con el líder, gratis.
      for (const id of event.carry ?? []) {
        const rider = requireUnit(state, id);
        if (rider.mpSpent > 0 || rider.moveBoost || !hexEquals(rider.hex, unit.hex) || rider.owner !== unit.owner) throw new Error(`Ficha que no puede ir con el líder: ${id}`);
        units = { ...units, [id]: { ...rider, moveBoost: boost } };
      }
      let next: GameState = { ...withLegend(state, event.legendId, (l) => ({ ...l, usedTurn: state.turn })), units };
      // La guardia de roc o de halcón aparece con el líder y se va al acabar el turno.
      if (event.guard) {
        if (state.units[event.guard.unitId] || !unitType(event.guard.kind)?.guard) throw new Error(`Guardia que no toca: ${event.guard.unitId}`);
        const guard: Unit = { id: event.guard.unitId, owner: unit.owner, kind: event.guard.kind, hex: unit.hex, z: next.nextZ, mpSpent: 0, guardOf: unit.id };
        next = { ...next, units: { ...next.units, [guard.id]: guard }, nextUnitNumber: next.nextUnitNumber + 1, nextZ: next.nextZ + 1 };
      }
      return next;
    }

    case 'ItemUsed': {
      const legend = state.legends[event.legendId];
      const item = legend?.place.at === 'player' && legend.item ? magicItem(legend.item) : undefined;
      const effect = item ? itemEffect(item) : undefined;
      if (!legend || !effect) throw new Error(`Objeto que no se puede usar: ${event.legendId}`);
      requireUnit(state, event.leaderId);
      const outcome = itemOutcome(event.die);
      if (outcome === 'nothing' && event.rolls.length > 0) throw new Error(`Un objeto que no hace nada no tira por fichas: ${event.legendId}`);
      if ((event.panic !== undefined || event.negated) && (effect.type !== 'panic' || outcome === 'nothing' || (event.panic !== undefined && event.negated))) {
        throw new Error(`Pánico que no toca: ${event.legendId}`);
      }
      let units = state.units;
      if (outcome !== 'nothing' && effect.type === 'kill') {
        for (const id of itemEliminated(effect, event.rolls)) {
          requireUnit({ ...state, units }, id);
          const { [id]: _fallen, ...rest } = units;
          units = rest;
        }
      }
      if (outcome !== 'nothing' && effect.type === 'mind') {
        for (const r of event.rolls) {
          const target = requireUnit({ ...state, units }, r.unitId);
          if (r.die === 1) units = { ...units, [target.id]: { ...target, level: START_LEVEL } };
        }
      }
      // La Poción de Poder: con 1 a 3 vale como un Anillo de Poder en el próximo duelo; con un 6 baja al líder a nivel 1 (hoja MIT, POP).
      if (effect.type === 'potion') {
        const drinker = requireUnit({ ...state, units }, event.leaderId);
        if (outcome === 'works') units = { ...units, [drinker.id]: { ...drinker, potion: true as const } };
        else if (outcome === 'perverts') units = { ...units, [drinker.id]: { ...drinker, level: START_LEVEL } };
      }
      return { ...state, rng: event.rng, units };
    }

    case 'LevelChanged': {
      const unit = requireUnit(state, event.unitId);
      if (!isLeaderUnit(unit)) throw new Error(`Eso no es un líder: ${unit.id}`);
      if (event.level < START_LEVEL || event.level > MAX_LEVEL) throw new Error(`Nivel fuera de rango: ${event.level}`);
      if (event.reason === 'manual') return { ...state, units: { ...state.units, [unit.id]: { ...unit, level: event.level } } };
      if (event.level !== levelOf(unit) + 1) throw new Error(`Un nivel por vez: ${unit.id} de ${levelOf(unit)} a ${event.level}`);
      if (event.reason === 'experience') {
        // Solo un Lord y solo al acabar un turno de atrición, una vez (reglas 5a.1 y 23h).
        if (unit.kind !== 'lord' || unit.owner === null || state.turn < 2 || !turnInfo(state.turn - 1).attrition || unit.expTurn === state.turn) {
          throw new Error(`Experiencia que no toca: ${unit.id}`);
        }
        return { ...state, units: { ...state.units, [unit.id]: { ...unit, level: event.level, expTurn: state.turn } } };
      }
      // Estudio: un Wizard con cuatro turnos seguidos sin moverse ni combatir (reglas 5b.1 y 23i).
      if (unit.kind !== 'wizard' || unit.studySince === undefined || state.turn - unit.studySince < STUDY_TURNS) throw new Error(`Estudio que no toca: ${unit.id}`);
      const { studySince: _done, ...rest } = unit;
      return { ...state, units: { ...state.units, [unit.id]: { ...rest, level: event.level } } };
    }

    case 'StudyStarted': {
      const unit = requireUnit(state, event.unitId);
      const problem = studyProblem(state, unit);
      if (problem) throw new Error(`Estudio que no toca: ${problem}`);
      return { ...state, units: { ...state.units, [unit.id]: { ...unit, studySince: state.turn } } };
    }

    case 'StudyStopped': {
      const unit = requireUnit(state, event.unitId);
      if (unit.studySince === undefined) throw new Error(`${unit.id} no estaba estudiando.`);
      const { studySince: _stopped, ...rest } = unit;
      return { ...state, units: { ...state.units, [unit.id]: rest } };
    }
  }
}

/** Una ciudad con defensas en pie sigue guardando su leyenda: no se coge ni se quita hasta eliminarlas (regla 10f). */
export function legendKeepProblem(state: GameState, hex: Hex): string | null {
  return cityDefenders(state, hex).length > 0 ? 'Las defensas de la ciudad siguen en pie: la leyenda se resuelve al eliminarlas todas (regla 10f).' : null;
}

/**
 * Las fichas de una batalla: las del atacante y las del defensor, o por qué no valen. Las del defensor
 * tienen que estar en un mismo hex y no ser del atacante.
 */
function battleSides(state: GameState, attacker: string | null, attackerIds: readonly string[], defenderIds: readonly string[]): { attackers: Unit[]; defenders: Unit[] } | string {
  if (attacker !== null && !state.players[attacker]) return `No hay ningún jugador "${attacker}".`;
  if (new Set(attackerIds).size !== attackerIds.length || new Set(defenderIds).size !== defenderIds.length) return 'Una ficha aparece dos veces.';
  const attackers: Unit[] = [];
  const defenders: Unit[] = [];
  for (const [ids, into] of [[attackerIds, attackers], [defenderIds, defenders]] as const) {
    for (const id of ids) {
      const unit = state.units[id];
      if (!unit) return `No hay ninguna ficha "${id}".`;
      into.push(unit);
    }
  }
  if (attackers.length === 0 || defenders.length === 0) return 'Hacen falta fichas en los dos bandos.';
  if (attackers.some((u) => u.owner !== attacker)) return 'Las fichas que atacan tienen que ser del atacante.';
  if (attacker === null && attackers.some((u) => u.rebel !== true)) return 'Solo atacan los rebeldes de una ciudad: el resto de fichas sin dueño no se mueve.';
  if (defenders.some((u) => u.owner === attacker)) return 'No se ataca a fichas propias.';
  if (defenders.some((u) => !hexEquals(u.hex, defenders[0]!.hex))) return 'Las fichas del defensor no están en el mismo hex.';
  // En árbitro solo atacan las fichas de los hexes vecinos (salvo a través de un acantilado) y las del mismo hex que están frente al otro jugador (reglas 8e.1 y 9f).
  const stray = state.mode === 'referee' ? attackers.find((u) => u.carrier === undefined && u.controlled === undefined && !canAttackFrom(state, WORLD, u, defenders[0]!.hex)) : undefined;
  if (stray) return `${unitType(stray.kind)?.name ?? 'Una ficha'} no puede atacar ese hex: solo atacan las fichas de los hexes vecinos y las del mismo hex que están frente al otro jugador, y nunca a través de un acantilado (reglas 8e.1 y 9f).`;
  return { attackers, defenders };
}

/** La batalla en curso contra un hex, si es de este turno y de este atacante; null si no se ha empezado ninguna. */
function battleOf(state: GameState, hex: Hex, attacker: string | null): BattleRecord | null {
  const record = state.battles[hexKey(hex)];
  return record && record.turn === state.turn && record.attacker === attacker ? record : null;
}

/** Los duelos hechos en la batalla que aún no ha tirado ninguna ronda: son los que cuentan para la primera. */
const duelsDone = (record: BattleRecord | null): readonly LeaderKind[] => (record && record.rounds === 0 ? record.duels : []);

/** Cambia el registro de la batalla contra un hex; si el que había es de otro turno u otro atacante, parte de uno nuevo. */
function withBattle(state: GameState, hex: Hex, attacker: string | null, change: (b: BattleRecord) => BattleRecord): GameState {
  const current = battleOf(state, hex, attacker);
  const base: BattleRecord = current ?? { turn: state.turn, attacker, rounds: 0, duels: [], asLord: [] };
  return { ...state, battles: { ...state.battles, [hexKey(hex)]: change(base) } };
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
    control: {},
    attrition: {},
    incomeTurn: {},
    searches: {},
    mode: 'council',
    turnPlayer: 0,
    phase: 'move',
    battles: {},
    advanced: false,
    taxes: {},
    dealings: {},
  };
}

/** Orden de las posiciones dentro del turno de un jugador, para saber si algo va hacia delante. */
function phaseRank(turn: number, advanced: boolean, phase: PhaseId): number {
  return phase === 'done' ? Number.MAX_SAFE_INTEGER : phasesFor(turn, advanced).indexOf(phase);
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
