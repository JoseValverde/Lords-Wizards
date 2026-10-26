/**
 * Partida simulada de la partida de estreno en modo árbitro: dos jugadores muy simples
 * (avanzan hacia la capital enemiga o hacia las ciudades con leyenda, atacan lo que tienen al
 * lado, contratan y cobran) para ver qué se atasca, qué rechaza el árbitro sin razón y qué
 * no cuadra. No es una inteligencia: solo recorre el flujo entero de la mesa.
 */
import {
  activePlayer,
  attritionPool,
  battleOdds,
  crtResult,
  dispatch,
  endCondition,
  hexDistance,
  hexKey,
  hiringCities,
  incomeOf,
  legendAt,
  lossesFor,
  moveCosts,
  parseGameFile,
  placeAt,
  reachableHexes,
  placeById as enginePlaceById,
  possibleAttackers,
  replay,
  stackReach,
  standings,
  toGameFile,
  turnInfo,
  unitType,
  unitsAt,
  WORLD,
  type Command,
  type Game,
  type Hex,
  type Unit,
} from '@lw/engine';
import { setupEstreno } from '../src/scenario.ts';


export interface Simulation {
  /** Lo que no cuadró: órdenes rechazadas sin razón, fichas que no se pueden leer, estados que no se rehacen. */
  readonly issues: readonly string[];
  readonly log: readonly string[];
  readonly game: Game;
  readonly turns: number;
  readonly ended: string | null;
}

/** Juega una partida de estreno en modo árbitro con dos jugadores sencillos. */
export function simulate(seed: string, turns: number, bot: 'march' | 'explore' = 'march'): Simulation {
const issues: string[] = [];
const lines: string[] = [];
const log = (...parts: unknown[]) => lines.push(parts.join(' '));
const note = (text: string) => {
  issues.push(text);
  log(`  ! ${text}`);
};
let ended: string | null = null;
let played = 0;

let game: Game = setupEstreno(seed);
const setupSteps = game.history.length - 1;
const send = (command: Command, why = ''): boolean => {
  const result = dispatch(game, command);
  if (!result.ok) {
    note(`${command.type} rechazada${why ? ` (${why})` : ''}: ${result.error}`);
    return false;
  }
  game = result.game;
  return true;
};

send({ type: 'setMode', mode: 'referee' });

const ENEMY: Record<string, string> = { orden: 'caos', caos: 'orden' };
const CAPITAL: Record<string, Hex> = { orden: enginePlaceById('delvor').hex, caos: enginePlaceById('lavidian').hex };
const state = () => game.state;
const mine = (id: string): Unit[] => Object.values(state().units).filter((u) => u.owner === id);
const army = (id: string): Unit[] => mine(id).filter((u) => (unitType(u.kind)?.attack ?? 0) > 0 && u.carrier === undefined && unitType(u.kind)?.symbol !== 'fleet');

const costCache = new Map<string, Map<string, number>>();
function costFromGoal(goal: Hex): Map<string, number> {
  const key = hexKey(goal);
  let map = costCache.get(key);
  if (!map) {
    map = new Map([...reachableHexes(goal, { map: WORLD, mode: 'land', mp: 400, blocked: () => false, firstMove: false })].map(([k, v]) => [k, v.cost]));
    costCache.set(key, map);
  }
  return map;
}

/** Avanza el ejército hacia la capital enemiga con lo que llegue; las fichas más lentas marcan el ritmo. */
function moveArmy(id: string): void {
  let goal = CAPITAL[ENEMY[id]!]!;
  if (bot === 'explore') {
    // Explorador: va a la ciudad con leyenda más cercana (y, cuando no quedan, a la capital enemiga).
    const here = army(id)[0]?.hex;
    const cities = Object.values(state().legends).flatMap((l) => (l.place.at === 'hex' && placeAt(l.place.hex)?.kind === 'city' ? [l.place.hex] : []));
    if (here && cities.length > 0) goal = cities.sort((a, b) => hexDistance(here, a) - hexDistance(here, b))[0]!;
  }
  // Se agrupan por hex: cada grupo se mueve junto.
  const groups = new Map<string, Unit[]>();
  for (const u of army(id)) groups.set(hexKey(u.hex), [...(groups.get(hexKey(u.hex)) ?? []), u]);
  for (const units of groups.values()) {
    const ids = units.filter((u) => u.mpSpent === 0).map((u) => u.id);
    if (ids.length === 0) continue;
    const leaders = mine(id).filter((u) => (u.kind === 'lord' || u.kind === 'wizard') && units.some((x) => x.hex.q === u.hex.q && x.hex.r === u.hex.r) && u.mpSpent === 0).map((u) => u.id);
    const stack = [...ids, ...leaders];
    const reach = stackReach(state(), WORLD, stack);
    if (!reach) continue;
    let best: Hex | null = null;
    // Se camina por el camino más barato hasta la meta, no en línea recta (hay lagos y montañas).
    const toGoal = costFromGoal(goal);
    let bestDistance = toGoal.get(hexKey(units[0]!.hex)) ?? Infinity;
    for (const key of reach.hexes.keys()) {
      const [q, r] = key.split(',').map(Number) as [number, number];
      const d = toGoal.get(key) ?? Infinity;
      if (d < bestDistance) {
        bestDistance = d;
        best = { q, r };
      }
    }
    if (!best) {
      if (bot === 'explore') continue;
      note(`${id}: el grupo de ${hexKey(units[0]!.hex)} no encuentra por dónde acercarse (distancia ${bestDistance}, MP ${reach.left}, alcance ${reach.hexes.size} hexes, fichas ${stack.map((i) => state().units[i]!.kind + ':' + state().units[i]!.mpSpent).join(' ')})`);
      continue;
    }
    const costs = moveCosts(state(), WORLD, stack, best);
    if (!costs) {
      note(`${id}: moveCosts null hacia ${hexKey(best)} aunque stackReach decía que llegaba`);
      continue;
    }
    send({ type: 'moveUnits', unitIds: stack, to: best, mp: costs }, `${stack.length} fichas a ${hexKey(best)}`);
  }
}

/** Ataca el hex enemigo vecino más débil con todo lo que tiene al lado. */
function fight(id: string): void {
  const enemy = ENEMY[id]!;
  const targets = new Map<string, Hex>();
  for (const u of army(id)) {
    for (const other of Object.values(state().units)) {
      if (other.owner !== id && other.hex !== u.hex && hexDistance(u.hex, other.hex) === 1 && other.carrier === undefined) targets.set(hexKey(other.hex), other.hex);
    }
  }
  // Una ciudad que aún guarda su leyenda también se ataca.
  for (const u of army(id)) {
    for (const legend of Object.values(state().legends)) {
      if (legend.place.at === 'hex' && hexDistance(u.hex, legend.place.hex) === 1 && placeAt(legend.place.hex)?.kind === 'city') targets.set(hexKey(legend.place.hex), legend.place.hex);
    }
  }
  for (const hex of targets.values()) {
    const owner = unitsAt(state(), hex)[0]?.owner;
    if (owner === id) continue;
    log(`  combate de ${id} en ${hexKey(hex)}`);
    let attackers = possibleAttackers(state(), WORLD, hex, id).map((u) => u.id);
    for (let round = 1; round <= 6; round++) {
      let odds = battleOdds(state(), WORLD, attackers, hex);
      if (odds.needsDeclaration) {
        if (!send({ type: 'attackCity', hex, attacker: id })) return;
        attackers = possibleAttackers(state(), WORLD, hex, id).map((u) => u.id);
        odds = battleOdds(state(), WORLD, attackers, hex);
      }
      if (odds.problems.length > 0) {
        note(`combate ${hexKey(hex)}: ${odds.problems.join(' ')}`);
        return;
      }
      if (round === 1) {
        for (const kind of ['lord', 'wizard'] as const) {
          // Las bajas de un duelo cambian los bandos: el siguiente se plantea con las fichas que quedan.
          attackers = attackers.filter((a) => state().units[a]);
          odds = battleOdds(state(), WORLD, attackers, hex);
          const try1 = dispatch(game, { type: 'fightLeaders', kind, attacker: id, attackerIds: odds.attackers.map((u) => u.id), defenderIds: odds.defenders.map((u) => u.id), round: 0 });
          if (try1.ok) {
            game = try1.game;
            const e = try1.events[0]!;
            if (e.type === 'LeadersEngaged') {
              const fighters = (units: readonly Unit[]) => units.filter((u) => u.kind !== 'lord' && u.kind !== 'wizard');
              const att = fighters(odds.attackers).sort((a, b) => (unitType(a.kind)?.attack ?? 0) - (unitType(b.kind)?.attack ?? 0)).slice(0, e.attackerLoss);
              const def = fighters(odds.defenders).sort((a, b) => (unitType(a.kind)?.defense ?? 0) - (unitType(b.kind)?.defense ?? 0)).slice(0, e.defenderLoss);
              if (att.length + def.length > 0) send({ type: 'removeUnits', unitIds: [...att, ...def].map((u) => u.id) });
            }
          }
        }
        attackers = attackers.filter((a) => state().units[a]);
        odds = battleOdds(state(), WORLD, attackers, hex);
        // Los duelos pueden dejar un bando sin fichas: la batalla acaba ahí.
        if (odds.attackers.length === 0 || odds.defenders.length === 0) break;
      }
      if (!send({ type: 'rollRound', attacker: id, attackerIds: odds.attackers.map((u) => u.id), defenderIds: odds.defenders.map((u) => u.id), round, purpose: `combate ronda ${round}` })) return;
      const die = state().lastRoll!.values[0]!;
      const result = lossesFor(crtResult(odds.column, die), odds.attackers.length, odds.defenders.length);
      // Los líderes se guardan para el final: se pierden las tropas más débiles primero.
      const isLeader = (u: Unit) => u.kind === 'lord' || u.kind === 'wizard';
      const att = [...odds.attackers].sort((a, b) => Number(isLeader(a)) - Number(isLeader(b)) || (unitType(a.kind)?.attack ?? 0) - (unitType(b.kind)?.attack ?? 0)).slice(0, result.attacker).map((u) => u.id);
      const def = [...odds.defenders].sort((a, b) => Number(isLeader(a)) - Number(isLeader(b)) || (unitType(a.kind)?.defense ?? 0) - (unitType(b.kind)?.defense ?? 0)).slice(0, result.defender).map((u) => u.id);
      log(`    ronda ${round}: ${odds.attack} contra ${odds.defense}, columna ${odds.columnLabel}, dado ${die}: pierde ${att.length}/${def.length}`);
      if (att.length + def.length > 0) send({ type: 'removeUnits', unitIds: [...att, ...def] });
      attackers = attackers.filter((a) => state().units[a]);
      if (attackers.length === 0 || unitsAt(state(), hex).length === 0) break;
    }
    // Si el hex ha quedado libre, se resuelve la leyenda y se avanza.
    const left = unitsAt(state(), hex);
    const legend = legendAt(state(), hex);
    if (left.length === 0 && legend && legend.revealed) {
      if (legend.counter.kind === 'item') send({ type: 'takeLegendItem', legendId: legend.id, playerId: id });
      else send({ type: 'removeLegend', legendId: legend.id });
    }
    if (unitsAt(state(), hex).length === 0 && attackers.length > 0) {
      const from = state().units[attackers[0]!]!.hex;
      const movers = attackers.filter((a) => state().units[a] && hexKey(state().units[a]!.hex) === hexKey(from));
      send({ type: 'moveUnits', unitIds: movers, to: hex, reason: 'advance' });
    }
  }
}

function economy(id: string): void {
  const info = turnInfo(state().turn);
  if (info.attrition) {
    if (send({ type: 'rollAttrition', playerId: id })) {
      const loss = state().attrition[id]!.loss;
      if (loss > 0) {
        const pool = attritionPool(state(), id).slice(0, loss).map((u) => u.id);
        send({ type: 'applyAttrition', playerId: id, unitIds: pool });
      }
    }
  }
}

function hire(id: string): void {
  const info = turnInfo(state().turn);
  if (info.endsMonth && incomeOf(state(), id).total > 0 && state().incomeTurn[id] !== state().turn) send({ type: 'collectIncome', playerId: id });
  const gold = state().players[id]!.gold;
  const cities = hiringCities(state(), id);
  const kind = state().players[id]!.alignment === 'order' ? 'man-heavy-infantry' : 'orc-heavy-infantry';
  const cost = unitType(kind)!.cost!;
  const city = cities.find((c) => c.capital) ?? cities[0];
  const count = Math.min(10, Math.floor((gold - 10) / cost));
  if (city && count > 0) send({ type: 'hireUnits', playerId: id, kind, hex: city.hex, count }, `${count} × ${kind} en ${city.name}`);
}

const ORDER = ['move', 'legends', 'combat', 'attrition', 'hire'];
function phase(id: string, target: string): void {
  // Si ese turno no hay esa fase (la atrición, casi siempre), se va a la siguiente que haya.
  const wanted = turnInfo(state().turn).attrition || target !== 'attrition' ? target : 'hire';
  let guard = 0;
  while (ORDER.indexOf(state().phase) < ORDER.indexOf(wanted) && state().phase !== 'done' && guard++ < 8) {
    if (!send({ type: 'nextPhase' }, `hacia ${wanted}`)) break;
  }
}

log(`Semilla ${seed}. Se juegan ${turns} turnos en modo árbitro.`);
for (let t = 0; t < turns; t++) {
  const info = turnInfo(state().turn);
  log(`\n== Turno ${state().turn} (año ${info.year}, turno ${info.turnOfYear}, ${info.monthName})${info.attrition ? ' · atrición' : ''}${info.endsMonth ? ' · ingresos' : ''}`);
  for (let p = 0; p < state().playerOrder.length; p++) {
    const id = activePlayer(state())!;
    const before = army(id).length;
    if (state().turn === 1) {
      // El primer turno se contrata antes de mover (regla 18).
      hire(id);
    }
    moveArmy(id);
    phase(id, 'combat');
    fight(id);
    phase(id, 'attrition');
    economy(id);
    phase(id, 'hire');
    if (state().turn !== 1) hire(id);
    if (!send({ type: 'endTurn' })) {
      note(`${id} no puede acabar su turno`);
      send({ type: 'endTurn' });
    }
    const pos = army(id)[0]?.hex;
    log(`  ${id}: ${before}→${army(id).length} fichas de combate, ${state().players[id]!.gold} GT${pos ? `, grupo en ${hexKey(pos)}` : ''}`);
  }
  played++;
  // Al acabar el turno 54 no se pasa de turno: la partida acaba por tiempo (regla 16).
  if (state().turn < 54 && !send({ type: 'advanceTurn' })) break;
  const end = endCondition(state());
  if (end) {
    ended = end.reason;
    log(`  FIN: ${end.reason}`);
    send({ type: 'endGame', reason: end.reason });
    break;
  }
}

log('\n== Al final');
log(standings(state()).map((s) => `${s.playerId}: niveles ${s.levels}, ingresos ${s.income}, objetos ${s.items}, oro ${s.gold}, líderes ${s.leaders}`).join('\n'));
const file = JSON.parse(JSON.stringify(toGameFile(game, { name: 'sim', setupSteps })));
const read = parseGameFile(JSON.stringify(file));
if (!read.ok) note(`el fichero de la partida simulada no se puede leer: ${read.error}`);
else if (JSON.stringify(read.game.state) !== JSON.stringify(game.state)) note('el fichero rehecho no da el mismo estado');
try {
  if (JSON.stringify(replay(game.history)) !== JSON.stringify(game.state)) note('replay no da el mismo estado');
} catch (e) {
  note(`replay falla: ${(e as Error).message}`);
}
log(`\n${issues.length} avisos.`);

return { issues, log: lines, game, turns: played, ended };
}
