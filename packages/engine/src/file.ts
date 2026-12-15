import { LAST_TURN } from './calendar.ts';
import { cityDefenders, legendAt, rollCityDefense } from './cities.ts';
import { bargainLevel, bargainOutcome, eyesOf, rollBargain } from './dealings.ts';
import { fleetSides, rollFleets, transportTarget } from './naval.ts';
import { dealLegends, identifyItem } from './deal.ts';
import { attritionLoss, attritionPool, incomeOf, SEARCH_GROUND_NAMES, searchSucceeds, SPECIAL_FINDS } from './economy.ts';
import { MOVE_REASON_RANGE, type GameEvent } from './events.ts';
import { applyEvent, isMp, MAX_DICE_PER_ROLL, replay, type Game } from './game.ts';
import { isHex } from './hex.ts';
import { levelBonus, replayItemUse, ringProblem } from './items.ts';
import { duelResult, clampDifference, levelOf, MAX_LEVEL, POWER_RING_LEVEL, START_LEVEL } from './leaders.ts';
import { placeAt } from './places.ts';
import { legendDefinition, magicItem } from './legends.ts';
import { rollDice, rollDie, type RngState } from './rng.ts';
import { ALIGNMENTS, type GameState } from './state.ts';
import { taxOutcome } from './taxes.ts';
import { isUnitKind } from './units.ts';

/**
 * Fichero de partida: el historial de eventos y poco más. Sirve para guardar
 * en el navegador y para jugar a distancia pasándose el fichero por turnos.
 */

export const GAME_FILE_FORMAT = 'lords-and-wizards-partida';
export const GAME_FILE_VERSION = 1;

export interface GameFile {
  readonly format: typeof GAME_FILE_FORMAT;
  readonly version: typeof GAME_FILE_VERSION;
  /** Nombre que le da quien guarda, para reconocer la partida. */
  readonly name: string;
  /** Fecha ISO de cuando se guardó. */
  readonly savedAt: string;
  /** Órdenes de preparación: no se deshacen y el registro las resume en una. */
  readonly setupSteps: number;
  readonly history: readonly (readonly GameEvent[])[];
}

export type ReadGameFileResult =
  | { readonly ok: true; readonly file: GameFile; readonly game: Game }
  | { readonly ok: false; readonly error: string };

export function toGameFile(game: Game, options: { name: string; setupSteps: number; savedAt?: Date }): GameFile {
  return {
    format: GAME_FILE_FORMAT,
    version: GAME_FILE_VERSION,
    name: options.name,
    savedAt: (options.savedAt ?? new Date()).toISOString(),
    setupSteps: options.setupSteps,
    history: game.history,
  };
}

/**
 * Lee y comprueba un fichero de partida ya convertido desde JSON.
 *
 * Además de la forma de cada evento, rehace la partida comprobando que cada
 * tirada sale del dado con semilla en el punto en que se hizo: un fichero con
 * los dados retocados se rechaza.
 */
export function readGameFile(data: unknown): ReadGameFileResult {
  const fail = (error: string): ReadGameFileResult => ({ ok: false, error });
  if (!isObject(data)) return fail('El fichero no es una partida de Lords & Wizards.');
  if (data.format !== GAME_FILE_FORMAT) return fail('El fichero no es una partida de Lords & Wizards.');
  if (data.version !== GAME_FILE_VERSION) return fail(`Versión de fichero no compatible: ${String(data.version)}.`);
  if (typeof data.name !== 'string') return fail('Falta el nombre de la partida.');
  if (typeof data.savedAt !== 'string' || Number.isNaN(Date.parse(data.savedAt))) return fail('Falta la fecha de guardado.');
  if (!Array.isArray(data.history) || data.history.length === 0) return fail('La partida no tiene historial.');
  const setupSteps = data.setupSteps;
  if (!Number.isInteger(setupSteps) || (setupSteps as number) < 0 || (setupSteps as number) > data.history.length - 1) {
    return fail('El número de órdenes de preparación no cuadra con el historial.');
  }

  const history: GameEvent[][] = [];
  for (const [i, entry] of data.history.entries()) {
    if (!Array.isArray(entry) || entry.length === 0) return fail(`La orden ${i} está vacía o mal formada.`);
    for (const event of entry) {
      const problem = eventProblem(event);
      if (problem) return fail(`La orden ${i} tiene un evento no válido: ${problem}`);
    }
    history.push(entry as GameEvent[]);
  }
  const first = history[0]!;
  if (first.length !== 1 || first[0]!.type !== 'GameCreated') return fail('El historial debe empezar creando la partida.');

  try {
    let state = replay([first]);
    for (const [i, entry] of history.slice(1).entries()) {
      for (const event of entry) {
        if (!randomnessMatches(state, event)) {
          return fail(`El azar de la orden ${i + 1} no sale del dado de la partida: el fichero se ha modificado.`);
        }
        state = applyEvent(state, event);
      }
    }
    const file: GameFile = {
      format: GAME_FILE_FORMAT,
      version: GAME_FILE_VERSION,
      name: data.name,
      savedAt: data.savedAt,
      setupSteps: setupSteps as number,
      history,
    };
    return { ok: true, file, game: { history, state } };
  } catch (error) {
    return fail(`La partida no se puede rehacer: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Lee un fichero de partida desde su texto JSON. */
export function parseGameFile(text: string): ReadGameFileResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'El fichero no es JSON válido.' };
  }
  return readGameFile(data);
}

/**
 * Si `next` continúa la partida `current`: mismo principio y, como mucho,
 * órdenes nuevas al final. Devuelve cuántas órdenes nuevas trae, o null si
 * es otra partida o una versión que ha deshecho algo de la actual.
 */
export function continuation(current: Game, next: Game): number | null {
  if (next.history.length < current.history.length) return null;
  for (let i = 0; i < current.history.length; i++) {
    if (JSON.stringify(current.history[i]) !== JSON.stringify(next.history[i])) return null;
  }
  return next.history.length - current.history.length;
}

/**
 * Los eventos con azar (tiradas, reparto de leyendas, identificación de
 * objetos, atrición, búsqueda de unidades especiales) se rehacen con el dado
 * de la partida, y los ingresos con lo que controla cada jugador: tienen que
 * dar lo mismo.
 */
function randomnessMatches(state: GameState, event: GameEvent): boolean {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  switch (event.type) {
    case 'DiceRolled': {
      const [values, rng] = rollDice(state.rng, event.values.length, event.sides);
      return same(values, event.values) && same(rng, event.rng);
    }
    case 'LegendsSetUp': {
      const result = dealLegends(state.rng, event.deals, event.spots);
      return same(result.dealt, event.dealt) && same(result.discarded, event.discarded) && same(result.placed, event.placed) && same(result.rng, event.rng);
    }
    case 'ItemIdentified': {
      const legend = state.legends[event.legendId];
      if (!legend) return false;
      const result = identifyItem(state, legend.counter);
      return same(result.rolls, event.rolls) && result.item === event.item && same(result.rng, event.rng);
    }
    case 'CityAttacked': {
      const legend = legendAt(state, event.hex);
      const place = placeAt(event.hex);
      if (!legend || !place) return false;
      const roll = rollCityDefense(state, place, legend);
      return roll.die === event.die && roll.strength === event.strength && same(roll.rng, event.rng) && same(roll.leader ?? undefined, event.leader);
    }
    case 'AttritionRolled': {
      const [die, rng] = rollDie(state.rng);
      return die === event.die && same(rng, event.rng) && attritionLoss(attritionPool(state, event.playerId).length, die) === event.loss;
    }
    case 'IncomeCollected': {
      const income = incomeOf(state, event.playerId);
      return income.total === event.amount && same(income.places.map((p) => p.id), event.placeIds);
    }
    case 'SpecialSought': {
      const [die, rng] = rollDie(state.rng);
      return die === event.die && same(rng, event.rng) && searchSucceeds(event.kind, die) === event.found;
    }
    case 'DragonPriceRolled': {
      const [die, rng] = rollDie(state.rng);
      return die === event.die && same(rng, event.rng);
    }
    case 'LeadersEngaged': {
      const [die, rng] = rollDie(state.rng);
      if (die !== event.die || !same(rng, event.rng)) return false;
      // Los niveles son los de los líderes con lo que suman sus objetos.
      const involved = event.involved.map((id) => state.units[id]).filter((u): u is NonNullable<typeof u> => u !== undefined);
      const levelOfLeader = (id: string | null): number => {
        if (id === null) return 0;
        const u = state.units[id];
        if (!u) return Number.NaN;
        // Un Sombrero Antimagia en el bando contrario anula los niveles de los objetos.
        if (event.power?.includes(id)) return POWER_RING_LEVEL;
        const foes = involved.filter((x) => (x.owner === event.attacker) !== (u.owner === event.attacker));
        return levelOf(u) + levelBonus(state, u, event.kind, foes).total;
      };
      // Quien cuenta como del otro tipo por su Anillo de Poder tiene que llevarlo, y no sube de nivel.
      if (event.power) {
        if (ringProblem(state, event.kind, event.power, involved.filter((x) => x.owner === event.attacker), involved.filter((x) => x.owner !== event.attacker))) return false;
        if (event.gains.some((id) => event.power!.includes(id))) return false;
      }
      if (levelOfLeader(event.attackerLeader) !== event.attackerLevel || levelOfLeader(event.defenderLeader) !== event.defenderLevel) return false;
      const result = duelResult(event.kind, clampDifference(event.attackerLevel - event.defenderLevel), die);
      if (result.attackerLoss !== event.attackerLoss || result.defenderLoss !== event.defenderLoss || result.shift !== event.shift) return false;
      // Solo suben de nivel los líderes a quienes el asterisco señala.
      return event.gains.every((id) => (id === event.attackerLeader && result.attackerGains) || (id === event.defenderLeader && result.defenderGains));
    }
    case 'CityTaxed': {
      const [die, afterDie] = rollDie(state.rng);
      if (die !== event.die) return false;
      const outcome = taxOutcome(event.stated, die);
      if (outcome.times !== event.times || outcome.rebellion !== event.rebellion || (outcome.rebellion !== (event.rebelDie !== undefined))) return false;
      if (event.rebelDie === undefined) return same(afterDie, event.rng);
      const [rebelDie, rng] = rollDie(afterDie);
      return rebelDie === event.rebelDie && same(rng, event.rng);
    }
    case 'CityScouted': {
      let rng = state.rng;
      if (event.die !== undefined) {
        const [die, after] = rollDie(rng);
        if (die !== event.die) return false;
        rng = after;
      } else {
        // Sin dado, solo con una Túnica de los Ojos en manos de un líder.
        const scout = state.units[event.unitId];
        if (!scout || eyesOf(state, event.player, scout) === undefined) return false;
      }
      if (event.found !== (event.die === undefined || event.die === 1)) return false;
      const defenders = cityDefenders(state, event.hex).length;
      if ((event.defense !== undefined) !== (event.found && defenders === 0)) return false;
      if (event.defense === undefined) return same(rng, event.rng);
      const legend = legendAt(state, event.hex);
      const place = placeAt(event.hex);
      if (!legend || !place) return false;
      const roll = rollCityDefense({ ...state, rng }, place, legend);
      return roll.die === event.defense.die && roll.strength === event.defense.strength && same(roll.rng, event.rng) && same(roll.leader ?? undefined, event.defense.leader);
    }
    case 'FleetsFought': {
      const sides = fleetSides(state, event.attacker, event.hex, event.fleetIds);
      if (typeof sides === 'string') return false;
      const target = transportTarget(sides, event.target);
      if (typeof target === 'string' || (event.target !== undefined && target?.id !== event.target)) return false;
      const roll = rollFleets(state, sides);
      return same(roll.rolls, event.rolls) && same(roll.counter, event.counter) && same(roll.rng, event.rng);
    }
    case 'CityBargained': {
      const leader = state.units[event.leaderId];
      if (!leader) return false;
      const roll = rollBargain(state, event.hex);
      const level = bargainLevel(state, leader).level;
      const result = bargainOutcome(state, event.player, event.hex, level, roll);
      return (
        roll.die === event.die &&
        roll.strength === event.strength &&
        roll.defenseDie === event.defenseDie &&
        level === event.level &&
        result.outcome === event.outcome &&
        result.times === event.times &&
        result.cost === event.cost &&
        same(roll.rng, event.rng)
      );
    }
    case 'ItemActed': {
      const [die, rng] = rollDie(state.rng);
      return die === event.die && same(rng, event.rng);
    }
    case 'ItemUsed': {
      const again = replayItemUse(state.rng, event.rolls, event.panic !== undefined);
      return again.die === event.die && same(again.rolls, event.rolls) && again.panic === event.panic && same(again.rng, event.rng);
    }
    default:
      return true;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isText = (v: unknown): v is string => typeof v === 'string';
const isId = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const isInt = (v: unknown): v is number => Number.isInteger(v);
const isLegendId = (v: unknown): v is string => typeof v === 'string' && legendDefinition(v) !== undefined;

function isRngState(v: unknown): v is RngState {
  return Array.isArray(v) && v.length === 4 && v.every((n) => Number.isInteger(n) && n >= 0 && n <= 0xffffffff);
}

/** Qué falla en un evento, o null si su forma es correcta. */
function eventProblem(e: unknown): string | null {
  if (!isObject(e) || !isText(e.type)) return 'no es un evento';
  switch (e.type) {
    case 'GameCreated':
      return isId(e.seed) ? null : 'semilla vacía';
    case 'PlayerJoined':
      return isId(e.playerId) && isId(e.name) && ALIGNMENTS.includes(e.alignment as never) && (e.set === undefined || e.set === 1 || e.set === 2) ? null : 'jugador mal formado';
    case 'UnitPlaced':
      if (!isId(e.unitId) || !(e.owner === null || isId(e.owner)) || !isHex(e.hex) || !(e.hired === undefined || e.hired === true) || !(e.inCastle === undefined || e.inCastle === true)) return 'ficha mal formada';
      if (!(e.immune === undefined || isLegendId(e.immune)) || !(e.guardOf === undefined || isId(e.guardOf)) || !(e.rebel === undefined || e.rebel === true)) return 'ficha mal formada';
      return isText(e.kind) && isUnitKind(e.kind) ? null : `tipo de ficha desconocido: ${String(e.kind)}`;
    case 'UnitMoved':
      if (e.reason !== undefined && !(typeof e.reason === 'string' && e.reason in MOVE_REASON_RANGE)) return 'movimiento mal formado';
      return isId(e.unitId) && isHex(e.to) && (e.mp === undefined || isMp(e.mp)) ? null : 'movimiento mal formado';
    case 'UnitRemoved':
      return isId(e.unitId) && (e.reason === undefined || e.reason === 'attrition' || e.reason === 'control') ? null : 'retirada mal formada';
    case 'GoldAdjusted':
      return isId(e.playerId) && isInt(e.amount) && e.amount !== 0 && isText(e.reason) ? null : 'cambio de oro mal formado';
    case 'GoldTransferred':
      return isId(e.from) && isId(e.to) && e.from !== e.to && isInt(e.amount) && e.amount > 0 ? null : 'transferencia mal formada';
    case 'DiceRolled': {
      const values = e.values;
      const sides = e.sides;
      if (!isText(e.purpose) || !isInt(sides) || sides < 2 || !isRngState(e.rng)) return 'tirada mal formada';
      if (!Array.isArray(values) || values.length < 1 || values.length > MAX_DICE_PER_ROLL) return 'tirada mal formada';
      const round = e.round;
      if (round !== undefined && !(isObject(round) && isHex(round.hex) && (round.attacker === null || isId(round.attacker)) && isInt(round.number) && round.number >= 1)) return 'ronda de combate mal formada';
      return values.every((v) => isInt(v) && v >= 1 && v <= sides) ? null : 'valores de dado imposibles';
    }
    case 'TurnAdvanced':
      return isInt(e.turn) && e.turn >= 2 && e.turn <= LAST_TURN ? null : 'turno fuera de partida';
    case 'CastlePlaced':
      return isId(e.castleId) && isHex(e.hex) && (e.owner === null || isId(e.owner)) ? null : 'castillo mal formado';
    case 'LegendsSetUp': {
      const deals = e.deals;
      const okDeals = Array.isArray(deals) && deals.every((d) => isObject(d) && isId(d.playerId) && isInt(d.cities) && d.cities >= 0);
      const okSpots = Array.isArray(e.spots) && e.spots.every(isHex);
      const okDealt = Array.isArray(e.dealt) && e.dealt.every((d) => isObject(d) && isLegendId(d.legendId) && isId(d.playerId));
      const okDiscarded = Array.isArray(e.discarded) && e.discarded.every(isLegendId);
      const okPlaced = Array.isArray(e.placed) && e.placed.every((p) => isObject(p) && isLegendId(p.legendId) && isHex(p.hex));
      return okDeals && okSpots && okDealt && okDiscarded && okPlaced && isRngState(e.rng) ? null : 'reparto de leyendas mal formado';
    }
    case 'LegendRevealed':
    case 'LegendRemoved':
      return isLegendId(e.legendId) ? null : 'leyenda desconocida';
    case 'LegendItemTaken':
      return isLegendId(e.legendId) && isId(e.playerId) ? null : 'objeto mal formado';
    case 'ItemIdentified':
      return isLegendId(e.legendId) && Array.isArray(e.rolls) && e.rolls.every((r) => isInt(r) && r >= 1 && r <= 6) && isText(e.item) && magicItem(e.item) && isRngState(e.rng)
        ? null
        : 'identificación mal formada';
    case 'ItemTransferred':
      return isLegendId(e.legendId) && isId(e.from) && isId(e.to) && e.from !== e.to ? null : 'paso de objeto mal formado';
    case 'UnitCastled':
      return isId(e.unitId) && typeof e.inside === 'boolean' ? null : 'ficha del castillo mal formada';
    case 'CityAttacked': {
      const leader = e.leader;
      const okLeader =
        leader === undefined ||
        (isObject(leader) &&
          (leader.kind === 'lord' || leader.kind === 'wizard') &&
          isInt(leader.level) &&
          leader.level >= 1 &&
          leader.level <= 6 &&
          Array.isArray(leader.rolls) &&
          leader.rolls.length === 2 &&
          leader.rolls.every((r) => isInt(r) && r >= 1 && r <= 6));
      return isHex(e.hex) && isId(e.attacker) && isInt(e.die) && e.die >= 1 && e.die <= 6 && isInt(e.strength) && e.strength >= 0 && okLeader && isRngState(e.rng)
        ? null
        : 'ataque a una ciudad mal formado';
    }
    case 'CityScouted': {
      const defense = e.defense;
      const leader = isObject(defense) ? defense.leader : undefined;
      const okLeader =
        leader === undefined ||
        (isObject(leader) &&
          (leader.kind === 'lord' || leader.kind === 'wizard') &&
          isInt(leader.level) &&
          leader.level >= 1 &&
          leader.level <= 6 &&
          Array.isArray(leader.rolls) &&
          leader.rolls.length === 2 &&
          leader.rolls.every((r) => isInt(r) && r >= 1 && r <= 6));
      const okDefense = defense === undefined || (isObject(defense) && isInt(defense.die) && defense.die >= 1 && defense.die <= 6 && isInt(defense.strength) && defense.strength >= 0 && okLeader);
      return isHex(e.hex) && isId(e.player) && isId(e.unitId) && (e.die === undefined || (isInt(e.die) && e.die >= 1 && e.die <= 6)) && typeof e.found === 'boolean' && okDefense && isRngState(e.rng) ? null : 'exploración mal formada';
    }
    case 'FleetsFought':
      return isHex(e.hex) && isId(e.attacker) && Array.isArray(e.fleetIds) && e.fleetIds.length > 0 && e.fleetIds.length <= 40 && e.fleetIds.every(isId) && (e.target === undefined || isId(e.target)) && Array.isArray(e.rolls) && Array.isArray(e.counter) && e.rolls.length <= 40 && e.counter.length <= 40 && [...e.rolls, ...e.counter].every((d) => isInt(d) && d >= 1 && d <= 6) && isRngState(e.rng)
        ? null
        : 'combate naval mal formado';
    case 'CityBargained':
      return isHex(e.hex) &&
        isId(e.player) &&
        isId(e.leaderId) &&
        isInt(e.level) &&
        e.level >= 1 &&
        e.level <= 12 &&
        (e.defenseDie === undefined || (isInt(e.defenseDie) && e.defenseDie >= 1 && e.defenseDie <= 6)) &&
        isInt(e.strength) &&
        e.strength >= 0 &&
        isInt(e.die) &&
        e.die >= 1 &&
        e.die <= 6 &&
        ['join', 'pay', 'nodeal', 'broke'].includes(e.outcome as string) &&
        (e.times === undefined || [0.25, 0.5, 1, 1.5, 2].includes(e.times as number)) &&
        (e.cost === undefined || (isInt(e.cost) && e.cost >= 0)) &&
        isRngState(e.rng)
        ? null
        : 'regateo mal formado';
    case 'PlaceControlled':
      return isHex(e.hex) && (e.owner === null || isId(e.owner)) ? null : 'control de un lugar mal formado';
    case 'AttritionRolled':
      return isId(e.playerId) && isInt(e.die) && e.die >= 1 && e.die <= 6 && isInt(e.loss) && e.loss >= 0 && isRngState(e.rng) ? null : 'atrición mal formada';
    case 'IncomeCollected':
      return isId(e.playerId) && isInt(e.amount) && e.amount > 0 && Array.isArray(e.placeIds) && e.placeIds.every(isId) ? null : 'ingresos mal formados';
    case 'SpecialSought':
      return isId(e.leaderId) && isText(e.kind) && e.kind in SPECIAL_FINDS && isText(e.ground) && e.ground in SEARCH_GROUND_NAMES && isInt(e.die) && e.die >= 1 && e.die <= 6 && typeof e.found === 'boolean' && isRngState(e.rng)
        ? null
        : 'búsqueda mal formada';
    case 'DragonPriceRolled':
      return isId(e.leaderId) && isInt(e.die) && e.die >= 1 && e.die <= 6 && isRngState(e.rng) ? null : 'precio de dragón mal formado';
    case 'SpecialHired': {
      const paid = e.paid;
      const okPaid = isObject(paid) && (('gold' in paid && isInt(paid.gold) && paid.gold >= 0) || ('item' in paid && isLegendId(paid.item)));
      return isId(e.leaderId) && isText(e.kind) && e.kind in SPECIAL_FINDS && isId(e.unitId) && okPaid ? null : 'contratación especial mal formada';
    }
    case 'LeadersEngaged': {
      const idList = (v: unknown): v is string[] => Array.isArray(v) && v.every(isId);
      const okLeaders = (e.attackerLeader === null || isId(e.attackerLeader)) && (e.defenderLeader === null || isId(e.defenderLeader));
      const okLevels = isInt(e.attackerLevel) && e.attackerLevel >= 0 && e.attackerLevel <= MAX_LEVEL && isInt(e.defenderLevel) && e.defenderLevel >= 0 && e.defenderLevel <= MAX_LEVEL;
      const okLosses = isInt(e.attackerLoss) && e.attackerLoss >= 0 && isInt(e.defenderLoss) && e.defenderLoss >= 0 && isInt(e.shift) && Math.abs(e.shift) <= 4;
      if (!(e.power === undefined || idList(e.power))) return 'duelo de líderes mal formado';
      return (e.kind === 'lord' || e.kind === 'wizard') && (e.attacker === null || isId(e.attacker)) && isHex(e.hex) && okLeaders && okLevels && okLosses && isInt(e.die) && e.die >= 1 && e.die <= 6 && idList(e.gains) && idList(e.involved) && isRngState(e.rng)
        ? null
        : 'duelo de líderes mal formado';
    }
    case 'LevelChanged':
      return isId(e.unitId) && isInt(e.level) && e.level >= START_LEVEL && e.level <= MAX_LEVEL && (e.reason === 'experience' || e.reason === 'study' || e.reason === 'manual') ? null : 'cambio de nivel mal formado';
    case 'ItemUsed':
      if (!(e.panic === undefined || (isInt(e.panic) && e.panic >= 1 && e.panic <= 6)) || !(e.negated === undefined || e.negated === true)) return 'uso de un objeto mal formado';
      return isLegendId(e.legendId) && isId(e.leaderId) && (e.side === 'attacker' || e.side === 'defender') && isHex(e.hex) && isInt(e.die) && e.die >= 1 && e.die <= 6 && Array.isArray(e.rolls) && e.rolls.every((r) => isObject(r) && isId(r.unitId) && isInt(r.die) && r.die >= 1 && r.die <= 6) && isRngState(e.rng)
        ? null
        : 'uso de un objeto mal formado';
    case 'ItemActed':
      return isLegendId(e.legendId) && isId(e.leaderId) && (e.action === 'summon' || e.action === 'build' || e.action === 'control') && isInt(e.die) && e.die >= 1 && e.die <= 6 && isRngState(e.rng) ? null : 'uso de un objeto mal formado';
    case 'UnitControlled':
      return isId(e.unitId) && isId(e.by) && isHex(e.to) ? null : 'ficha arrebatada mal formada';
    case 'AdvancedSet':
      return typeof e.on === 'boolean' ? null : 'Avanzado mal formado';
    case 'CityTaxed':
      return isHex(e.hex) && isId(e.player) && (e.stated === 2 || e.stated === 3) && isInt(e.die) && e.die >= 1 && e.die <= 6 && [0, 1, 2, 3].includes(e.times as number) && typeof e.rebellion === 'boolean' && (e.rebelDie === undefined || (isInt(e.rebelDie) && e.rebelDie >= 1 && e.rebelDie <= 6)) && isRngState(e.rng)
        ? null
        : 'impuestos mal formados';
    case 'WealthClaimed':
      return isLegendId(e.legendId) && isId(e.playerId) && isInt(e.amount) && e.amount > 0 && e.amount <= 100 ? null : 'oro de un objeto mal formado';
    case 'MoveItemSet': {
      const okCarry = e.carry === undefined || (Array.isArray(e.carry) && e.carry.every(isId));
      const guard = e.guard;
      const okGuard = guard === undefined || (isObject(guard) && isId(guard.unitId) && isText(guard.kind) && isUnitKind(guard.kind));
      return isLegendId(e.legendId) && isId(e.leaderId) && isInt(e.mp) && e.mp > 0 && e.mp <= 40 && (e.mode === 'land' || e.mode === 'air' || e.mode === 'sea') && okCarry && okGuard ? null : 'objeto de movimiento mal formado';
    }
    case 'ModeSet':
      return e.mode === 'council' || e.mode === 'referee' ? null : 'modo mal formado';
    case 'PhaseSet':
      return isInt(e.turnPlayer) && e.turnPlayer >= 0 && ['move', 'legends', 'combat', 'attrition', 'tax', 'hire', 'done'].includes(e.phase as string) ? null : 'fase mal formada';
    case 'GameEnded':
      return ['last-leader', 'one-player', 'time', 'vote'].includes(e.reason as string) && Array.isArray(e.winners) && e.winners.every(isId) ? null : 'fin de partida mal formado';
    case 'UnitEmbarked':
      return isId(e.unitId) && isId(e.fleetId) && e.unitId !== e.fleetId ? null : 'embarque mal formado';
    case 'UnitDebarked':
      return isId(e.unitId) ? null : 'desembarque mal formado';
    case 'AirTransported':
      return isId(e.carrierId) && isId(e.unitId) && e.carrierId !== e.unitId && isHex(e.to) ? null : 'transporte por aire mal formado';
    case 'StudyStarted':
    case 'StudyStopped':
      return isId(e.unitId) ? null : 'estudio mal formado';
    default:
      return `tipo de evento desconocido: ${e.type}`;
  }
}
