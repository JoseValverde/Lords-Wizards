/**
 * Partida simulada de la partida de estreno en modo árbitro: dos jugadores muy simples
 * (avanzan hacia la capital enemiga o hacia las ciudades con leyenda, atacan lo que tienen al
 * lado, contratan y cobran) para ver qué se atasca, qué rechaza el árbitro sin razón y qué
 * no cuadra. No es una inteligencia: solo recorre el flujo entero de la mesa.
 */
import {
  activePlayer,
  antimagicOf,
  applyEvent,
  attritionPool,
  bargainProblem,
  battleOdds,
  canTryWithdraw,
  canUse,
  castleAt,
  controllableBy,
  crtResult,
  dealingsAt,
  dispatch,
  endCondition,
  hexDistance,
  hexKey,
  hiringCitiesFor,
  favoredSide,
  incomeOf,
  isActiveEffect,
  itemAction,
  itemEffect,
  itemOutcome,
  itemsHeldBy,
  legendAt,
  lossesFor,
  moveCosts,
  movePoints,
  otherSide,
  parseGameFile,
  placeAt,
  reachableHexes,
  placeById as enginePlaceById,
  possibleAttackers,
  rebellionBattle,
  replay,
  retreatHexes,
  ringProblem,
  scoutProblem,
  stackReach,
  standings,
  summonableKinds,
  taxProblem,
  toGameFile,
  turnInfo,
  unitType,
  unitsAt,
  wallBuilderOf,
  WORLD,
  type AppliedItem,
  type Command,
  type Game,
  type GameState,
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

/**
 * Juega una partida de estreno en modo árbitro con dos jugadores sencillos. Con `withItems`, cada jugador se queda al
 * empezar los objetos de las ciudades de su alineamiento y los usa: se mueve con ellos, invoca, construye, lee pergaminos
 * de control, usa el Anillo de Poder en los duelos y los objetos de combate antes de cada ronda. Con `advanced`, cada
 * jugador cobra impuestos dobles o triples a sus ciudades cuando acaba el mes y combate las rebeliones.
 */
export function simulate(seed: string, turns: number, bot: 'march' | 'explore' = 'march', withItems = false, advanced = false): Simulation {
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

if (withItems) {
  // Cada jugador se queda los objetos de las ciudades de su alineamiento (y la mitad de los de Magia), identificados.
  let magic = 0;
  for (const legend of Object.values(game.state.legends)) {
    if (legend.place.at !== 'hex' || legend.counter.kind !== 'item') continue;
    const c = legend.counter;
    const owner = c.category === 'magic' ? (magic++ % 2 === 0 ? 'orden' : 'caos') : c.alignment === 'order' ? 'orden' : c.alignment === 'chaos' ? 'caos' : null;
    if (!owner) continue;
    send({ type: 'revealLegend', legendId: legend.id });
    send({ type: 'takeLegendItem', legendId: legend.id, playerId: owner });
  }
  for (const legend of Object.values(game.state.legends)) {
    if (legend.place.at === 'player' && legend.counter.kind === 'item' && !legend.item) send({ type: 'identifyItem', legendId: legend.id });
  }
}

if (advanced) send({ type: 'setAdvanced', on: true });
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
      // Sin nada que hacer: ya está en la meta, o tiene al enemigo pegado y su camino se resuelve combatiendo.
      const touching = Object.values(state().units).some((o) => o.owner !== id && o.carrier === undefined && hexDistance(o.hex, units[0]!.hex) === 1);
      if (bot === 'explore' || bestDistance === 0 || touching) continue;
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

// --- Objetos mágicos (solo con `withItems`) ----------------------------------------

const isLord = (u: Unit): boolean => u.kind === 'lord' || u.kind === 'wizard';
const leadersOf = (units: readonly Unit[], owner: string): Unit[] => units.filter((u) => isLord(u) && u.owner === owner);
const alignmentOf = (id: string) => state().players[id]!.alignment;
const lastEvents = () => game.history.at(-1)!;

/** Antes de mover: los objetos de velocidad, vuelo y navegación se asignan a un líder que no se haya movido. */
function useMoveItems(id: string): void {
  for (const held of itemsHeldBy(state(), id)) {
    const action = itemAction(held.item);
    // La Túnica de los Barcos (`ship`) lleva a toda la pila por agua: el jugador simulado solo camina por tierra, así que no la usa.
    if (!action || !['speed', 'fly', 'sail'].includes(action.type) || held.legend.usedTurn === state().turn) continue;
    const leader = leadersOf(mine(id), id).find((u) => u.mpSpent === 0 && !u.moveBoost && u.carrier === undefined && canUse(held.item, { alignment: alignmentOf(id), kind: u.kind as 'lord' | 'wizard' }));
    if (!leader) continue;
    // El Anillo de las Olas pide salir de la costa, un río, un lago o el mar; si no, se queda sin usar.
    if (action.type === 'sail' && !(WORLD.isCoast(leader.hex) || ['sea', 'lake'].includes(WORLD.terrainAt(leader.hex) ?? ''))) continue;
    send({ type: 'setMoveItem', legendId: held.legend.id, leaderId: leader.id, ...(action.type === 'fly' && action.speed ? { mode: 'speed' as const } : {}) }, held.item.name);
  }
}

/** En la contratación: invoca con los objetos que invocan y construye un castillo con el pergamino. */
function useHireItems(id: string): void {
  for (const held of itemsHeldBy(state(), id)) {
    const action = itemAction(held.item);
    if (!action || !['summon', 'build', 'wealth', 'jar'].includes(action.type) || held.legend.usedTurn === state().turn) continue;
    const leader = leadersOf(mine(id), id).find((u) => u.carrier === undefined && canUse(held.item, { alignment: alignmentOf(id), kind: u.kind as 'lord' | 'wizard' }));
    if (!leader) continue;
    if (action.type === 'wealth') {
      send({ type: 'claimWealth', legendId: held.legend.id, leaderId: leader.id }, held.item.name);
      continue;
    }
    if (action.type === 'jar') {
      if (!Object.values(state().units).some((u) => u.immune === held.legend.id)) send({ type: 'callElementals', legendId: held.legend.id, leaderId: leader.id }, held.item.name);
      continue;
    }
    if (action.type !== 'summon' && action.type !== 'build') continue;
    if (action.type === 'build') {
      const terrain = WORLD.terrainAt(leader.hex);
      if (terrain === null || terrain === 'sea' || terrain === 'lake' || castleAt(state(), leader.hex)) continue;
      send({ type: 'buildCastle', legendId: held.legend.id, leaderId: leader.id }, held.item.name);
      continue;
    }
    // Las fichas más fuertes que pueda invocar con ese objeto.
    const best = summonableKinds(action.from, alignmentOf(id)).sort((a, b) => b.attack + b.defense - (a.attack + a.defense))[0];
    if (best) send({ type: 'summon', legendId: held.legend.id, leaderId: leader.id, kinds: Array.from({ length: action.count }, () => best.id) }, held.item.name);
  }
}

/** Antes de la primera ronda: cada bando lee los pergaminos de control que pueda contra fichas del otro. */
function readControls(id: string, hex: Hex, attackers: string[]): string[] {
  let ids = attackers;
  for (const player of [id, ENEMY[id]!]) {
    for (const held of itemsHeldBy(state(), player)) {
      const action = itemAction(held.item);
      if (action?.type !== 'control') continue;
      const odds = battleOdds(state(), WORLD, ids, hex);
      if (odds.problems.length > 0) return ids;
      const own = player === id ? odds.attackers : odds.defenders;
      const foes = player === id ? odds.defenders : odds.attackers;
      if (antimagicOf(state(), foes)) continue;
      const leader = leadersOf(own, player).find((u) => canUse(held.item, { alignment: alignmentOf(player), kind: u.kind as 'lord' | 'wizard' }));
      const target = foes.find((u) => controllableBy(action, u));
      if (!leader || !target) continue;
      const sent = send(
        { type: 'controlUnit', legendId: held.legend.id, leaderId: leader.id, targetId: target.id, attacker: id, attackerIds: odds.attackers.map((u) => u.id), defenderIds: odds.defenders.map((u) => u.id), round: 0 },
        held.item.name,
      );
      if (!sent) continue;
      const grab = lastEvents().find((e) => e.type === 'UnitControlled');
      const current = odds.attackers.map((u) => u.id);
      if (grab) ids = grab.by === id ? [...current.filter((x) => x !== grab.unitId), grab.unitId] : current.filter((x) => x !== grab.unitId);
      log(`    ${held.item.name}: ${grab ? `${grab.by} se queda con una ficha de ${unitType(state().units[grab.unitId]!.kind)?.name}` : 'no pasa nada'}`);
    }
  }
  return ids;
}

/** Los líderes que cuentan como el otro tipo con su Anillo de Poder en un duelo (uno por jugador). */
function ringUsers(kind: 'lord' | 'wizard', odds: ReturnType<typeof battleOdds>): string[] {
  const power: string[] = [];
  for (const [side, owner] of [[odds.attackers, odds.attackers[0]?.owner], [odds.defenders, odds.defenders[0]?.owner]] as const) {
    // Solo cuando le falta un líder de ese tipo, o en los turnos pares, para que el anillo se vea en la partida.
    if (!owner || (side.some((u) => u.kind === kind) && state().turn % 2 !== 0)) continue;
    const candidate = leadersOf(side, owner).find((u) => ringProblem(state(), kind, [u.id], odds.attackers, odds.defenders) === null);
    if (candidate) power.push(candidate.id);
  }
  return power;
}

interface RoundItems {
  /** Se acabó la batalla: un Laúd de las Tormentas, o una retirada por el Cuerno del Pánico. */
  readonly over: boolean;
}

/** Antes de cada ronda: cada bando usa un objeto de combate por líder. Lo que cambia la fuerza o la columna entra en `applied`. */
function useBattleItems(id: string, hex: Hex, attackers: string[], applied: AppliedItem[], leaderShift: number, only?: 'potion'): RoundItems {
  const usedLeaders = new Set<string>();
  for (const player of [id, ENEMY[id]!]) {
    for (const held of itemsHeldBy(state(), player)) {
      const effect = itemEffect(held.item);
      // Las pociones se beben antes de los duelos y los demás objetos, antes de cada ronda.
      if (!effect || !isActiveEffect(effect) || (only === 'potion') !== (effect.type === 'potion') || !state().legends[held.legend.id] || state().legends[held.legend.id]!.place.at !== 'player') continue;
      const alive = attackers.filter((a) => state().units[a]);
      const odds = battleOdds(state(), WORLD, alive, hex, { items: applied, leaderShift });
      if (odds.problems.length > 0 || odds.attackers.length === 0 || odds.defenders.length === 0) return { over: true };
      const own = player === id ? odds.attackers : odds.defenders;
      const foes = player === id ? odds.defenders : odds.attackers;
      if (antimagicOf(state(), foes)) continue;
      const leader = leadersOf(own, player).find((u) => !usedLeaders.has(u.id) && canUse(held.item, { alignment: alignmentOf(player), kind: u.kind as 'lord' | 'wizard' }));
      if (!leader) continue;
      if (!send({ type: 'useItem', legendId: held.legend.id, leaderId: leader.id, attacker: id, attackerIds: odds.attackers.map((u) => u.id), defenderIds: odds.defenders.map((u) => u.id) }, held.item.name)) continue;
      usedLeaders.add(leader.id);
      const used = lastEvents().find((e) => e.type === 'ItemUsed');
      if (!used) continue;
      const favors = favoredSide(used.side, itemOutcome(used.die));
      log(`    ${held.item.name} (${leader.owner}): dado ${used.die}${used.panic !== undefined ? `, pánico ${used.panic}` : ''}${used.negated ? ', anulado' : ''}`);
      if (favors !== null && ['weaken', 'boost', 'bane', 'shift'].includes(effect.type)) applied.push({ name: held.item.name, effect, favors });
      if (favors !== null && effect.type === 'stop') return { over: true };
      if (favors !== null && used.panic === 1) {
        // Se retiran las fichas del bando al que apunta el pánico, las que pueden retirarse.
        const panicked = otherSide(favors);
        const after = battleOdds(state(), WORLD, attackers.filter((a) => state().units[a]), hex);
        const fleeing = (panicked === 'attacker' ? after.attackers : after.defenders).filter((u) => canTryWithdraw([u]));
        const byHex = new Map<string, Unit[]>();
        for (const u of fleeing) byHex.set(hexKey(u.hex), [...(byHex.get(hexKey(u.hex)) ?? []), u]);
        for (const group of byHex.values()) {
          const options = [...retreatHexes(state(), WORLD, group.map((u) => u.id), group[0]!.hex)].sort((a, b) => a[1] - b[1]);
          if (options.length === 0) {
            send({ type: 'removeUnits', unitIds: group.map((u) => u.id) }, 'sin adónde retirarse');
            continue;
          }
          const [q, r] = options[0]![0].split(',').map(Number) as [number, number];
          send({ type: 'moveUnits', unitIds: group.map((u) => u.id), to: { q, r }, reason: 'retreat' }, 'retirada por pánico');
        }
        return { over: true };
      }
    }
  }
  return { over: false };
}

/** Acaba el combate: las fichas arrebatadas por pergaminos se quitan del mapa (regla 21d). */
function releaseControlled(): void {
  if (Object.values(state().units).some((u) => u.controlled !== undefined)) send({ type: 'releaseControlled' }, 'fin del combate');
}

/** Ataca el hex enemigo vecino más débil con todo lo que tiene al lado. */
function fight(id: string): void {
  const enemy = ENEMY[id]!;
  void enemy;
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
    // Una ciudad explorada o regateada este turno no se ataca hasta el siguiente (Avanzado, reglas 3b y 5).
    const dealt = dealingsAt(state(), hex);
    if ((dealt.scouted?.turn === state().turn && dealt.scouted.player === id) || dealt.bargained[id] === state().turn) continue;
    // Al otro lado de un acantilado, o con las fichas sin MP de más, no hay quien ataque.
    if (possibleAttackers(state(), WORLD, hex, id).length === 0) continue;
    log(`  combate de ${id} en ${hexKey(hex)}`);
    fightAt(id, hex);
    releaseControlled();
  }
}

function fightAt(id: string, hex: Hex): void {
  let attackers = possibleAttackers(state(), WORLD, hex, id).map((u) => u.id);
  let applied: AppliedItem[] = [];
  let leaderShift = 0;
  // Si los defensores tienen un Anillo del Constructor de Murallas, meten en su castillo provisional a las cinco fichas de combate más fuertes.
  const wall = () =>
    withItems
      ? unitsAt(state(), hex)
          .filter((u) => u.owner !== id && !isLord(u) && u.carrier === undefined)
          .sort((a, b) => (unitType(b.kind)?.defense ?? 0) - (unitType(a.kind)?.defense ?? 0))
          .slice(0, 5)
          .map((u) => u.id)
      : [];
  const oddsNow = () => battleOdds(state(), WORLD, attackers, hex, { items: applied, leaderShift, wall: wall() });
  for (let round = 1; round <= 6; round++) {
    let odds = oddsNow();
    if (odds.needsDeclaration) {
      if (!send({ type: 'attackCity', hex, attacker: id })) return;
      attackers = possibleAttackers(state(), WORLD, hex, id).map((u) => u.id);
      odds = oddsNow();
    }
    if (odds.problems.length > 0) {
      note(`combate ${hexKey(hex)}: ${odds.problems.join(' ')}`);
      return;
    }
    if (round === 1) {
      if (withItems) {
        attackers = readControls(id, hex, attackers);
        useBattleItems(id, hex, attackers, [], leaderShift, 'potion');
        attackers = attackers.filter((a) => state().units[a]);
        odds = oddsNow();
      }
      for (const kind of ['lord', 'wizard'] as const) {
        // Las bajas de un duelo cambian los bandos: el siguiente se plantea con las fichas que quedan.
        attackers = attackers.filter((a) => state().units[a]);
        odds = oddsNow();
        // Si las bajas de un duelo dejan sin fichas a un bando, no hay más duelos.
        if (odds.attackers.length === 0 || odds.defenders.length === 0) break;
        const power = withItems ? ringUsers(kind, odds) : [];
        const try1 = dispatch(game, {
          type: 'fightLeaders',
          kind,
          attacker: id,
          attackerIds: odds.attackers.map((u) => u.id),
          defenderIds: odds.defenders.map((u) => u.id),
          round: 0,
          ...(power.length > 0 ? { power } : {}),
        });
        if (try1.ok) {
          game = try1.game;
          const e = try1.events[0]!;
          if (e.type === 'LeadersEngaged') {
            if (e.power) log(`    Anillo de Poder en el duelo de ${kind}: ${e.power.join(', ')}`);
            if (e.kind === 'wizard') leaderShift = e.shift;
            const fighters = (units: readonly Unit[]) => units.filter((u) => u.kind !== 'lord' && u.kind !== 'wizard' && u.immune === undefined);
            const att = fighters(odds.attackers).sort((a, b) => (unitType(a.kind)?.attack ?? 0) - (unitType(b.kind)?.attack ?? 0)).slice(0, e.attackerLoss);
            const def = fighters(odds.defenders).sort((a, b) => (unitType(a.kind)?.defense ?? 0) - (unitType(b.kind)?.defense ?? 0)).slice(0, e.defenderLoss);
            if (att.length + def.length > 0) send({ type: 'removeUnits', unitIds: [...att, ...def].map((u) => u.id) });
          }
        } else if (withItems && power.length > 0) {
          note(`fightLeaders con anillo rechazada: ${try1.error}`);
        }
      }
      attackers = attackers.filter((a) => state().units[a]);
      odds = oddsNow();
      // Los duelos pueden dejar un bando sin fichas: la batalla acaba ahí.
      if (odds.attackers.length === 0 || odds.defenders.length === 0) break;
    }
    if (withItems) {
      applied = [];
      const items = useBattleItems(id, hex, attackers, applied, leaderShift);
      attackers = attackers.filter((a) => state().units[a]);
      if (items.over) break;
      odds = oddsNow();
      if (odds.attackers.length === 0 || odds.defenders.length === 0) break;
    }
    if (!send({ type: 'rollRound', attacker: id, attackerIds: odds.attackers.map((u) => u.id), defenderIds: odds.defenders.map((u) => u.id), round, purpose: `combate ronda ${round}` })) return;
    const die = state().lastRoll!.values[0]!;
    // Los Elementales de una Jarra no caen en combate normal: ni cuentan ni se eligen como bajas.
    const mortal = (units: readonly Unit[]) => units.filter((u) => u.immune === undefined);
    const result = lossesFor(crtResult(odds.column, die), mortal(odds.attackers).length, mortal(odds.defenders).length);
    // Los líderes se guardan para el final: se pierden las tropas más débiles primero.
    const isLeader = (u: Unit) => u.kind === 'lord' || u.kind === 'wizard';
    const att = [...mortal(odds.attackers)].sort((a, b) => Number(isLeader(a)) - Number(isLeader(b)) || (unitType(a.kind)?.attack ?? 0) - (unitType(b.kind)?.attack ?? 0)).slice(0, result.attacker).map((u) => u.id);
    const def = [...mortal(odds.defenders)].sort((a, b) => Number(isLeader(a)) - Number(isLeader(b)) || (unitType(a.kind)?.defense ?? 0) - (unitType(b.kind)?.defense ?? 0)).slice(0, result.defender).map((u) => u.id);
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
    const movers = attackers.filter((a) => state().units[a] && hexKey(state().units[a]!.hex) === hexKey(from) && state().units[a]!.controlled === undefined);
    if (movers.length > 0) send({ type: 'moveUnits', unitIds: movers, to: hex, reason: 'advance' });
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
  if (withItems) useHireItems(id);
  const info = turnInfo(state().turn);
  if (info.endsMonth && incomeOf(state(), id).total > 0 && state().incomeTurn[id] !== state().turn) send({ type: 'collectIncome', playerId: id });
  const gold = state().players[id]!.gold;
  // Con el Avanzado, orcos y elfos solo se contratan en sus ciudades: si el jugador no tiene una, contrata hombres.
  const preferred = state().players[id]!.alignment === 'order' ? 'elf-infantry' : 'orc-heavy-infantry';
  for (const kind of advanced ? [preferred, 'man-heavy-infantry'] : [state().players[id]!.alignment === 'order' ? 'man-heavy-infantry' : 'orc-heavy-infantry']) {
    const cities = hiringCitiesFor(state(), id, kind);
    const city = cities.find((c) => c.capital) ?? cities[0];
    if (!city) continue;
    const count = Math.min(10, Math.floor((gold - 10) / unitType(kind)!.cost!));
    if (count > 0) send({ type: 'hireUnits', playerId: id, kind, hex: city.hex, count }, `${count} × ${kind} en ${city.name}`);
    break;
  }
}

/** Con el Avanzado, junto a una ciudad con leyenda, un líder regatea y, si no puede, una ficha la explora. */
function deal(id: string): void {
  if (!advanced) return;
  const cities = Object.values(state().legends).flatMap((l) => (l.place.at === 'hex' && placeAt(l.place.hex)?.kind === 'city' ? [l.place.hex] : []));
  for (const hex of cities) {
    const beside = mine(id).filter((u) => u.carrier === undefined && hexDistance(u.hex, hex) === 1);
    if (beside.length === 0) continue;
    const leader = beside.filter(isLord).find((u) => bargainProblem(state(), id, u.id, hex) === null);
    if (leader && (bot === 'explore' || state().turn % 2 === 0)) {
      const escort = mine(id).filter((u) => u.id !== leader.id && u.carrier === undefined && u.hex.q === leader.hex.q && u.hex.r === leader.hex.r).map((u) => u.id);
      if (send({ type: 'bargainCity', playerId: id, leaderId: leader.id, hex, accompany: escort }, placeAt(hex)?.name)) {
        const e = lastEvents().find((x) => x.type === 'CityBargained');
        log(`  ${id} regatea con ${placeAt(hex)?.name}: ${e?.type === 'CityBargained' ? `${e.outcome} (nivel ${e.level}, dado ${e.die}, fuerza ${e.strength}${e.cost !== undefined ? `, ${e.cost} GT` : ''})` : '?'}`);
        continue;
      }
    }
    const scout = beside.find((u) => scoutProblem(state(), id, u.id, hex) === null);
    if (scout && send({ type: 'scoutCity', playerId: id, unitId: scout.id, hex }, placeAt(hex)?.name)) {
      const e = lastEvents().find((x) => x.type === 'CityScouted');
      log(`  ${id} explora ${placeAt(hex)?.name}: ${e?.type === 'CityScouted' ? (e.found ? 'descubre las defensas' : `nada (dado ${e.die})`) : '?'}`);
    }
  }
}

// --- Impuestos y rebeliones (solo con `advanced`) ------------------------------------

/** Cobra el doble a la capital y el triple a las demás ciudades que pueda, y combate las rebeliones en las que hay guarnición. */
function taxes(id: string): void {
  const cities = incomeOf(state(), id, false).places.filter((p) => p.kind === 'city');
  for (const place of cities) {
    const stated = place.capital ? 2 : 3;
    if (taxProblem(state(), id, place.hex, stated) !== null) continue;
    if (!send({ type: 'taxCity', playerId: id, hex: place.hex, stated }, place.name)) continue;
    const e = lastEvents().find((x) => x.type === 'CityTaxed');
    log(`  ${id} cobra ${stated === 2 ? 'el doble' : 'el triple'} a ${place.name}: dado ${e?.type === 'CityTaxed' ? `${e.die}, x${e.times}${e.rebellion ? '*' : ''}${e.rebelDie ? `, rebeldes ${e.rebelDie}` : ''}` : '?'}`);
    if (rebellionBattle(state(), WORLD, place.hex)) fightRebellion(place.hex);
  }
}

/** La batalla de una rebelión: ataca quien dice la mesa, con los duelos antes de la primera ronda. Si nadie puede atacar, la guarnición lo deja. */
function fightRebellion(hex: Hex): void {
  log(`  rebelión en ${hexKey(hex)}`);
  for (let round = 1; round <= 12; round++) {
    const fight = rebellionBattle(state(), WORLD, hex);
    if (!fight) return;
    if (fight.optional) {
      log('    nadie puede atacar: la guarnición lo deja');
      return;
    }
    let odds = fight.odds;
    const side = (units: readonly Unit[]) => ({ attackerIds: units.map((u) => u.id) });
    void side;
    if (round === 1) {
      for (const kind of ['lord', 'wizard'] as const) {
        const now = rebellionBattle(state(), WORLD, hex);
        if (!now || now.optional) break;
        odds = now.odds;
        const duel = dispatch(game, { type: 'fightLeaders', kind, attacker: now.attacker, attackerIds: odds.attackers.map((u) => u.id), defenderIds: odds.defenders.map((u) => u.id), round: 0 });
        if (!duel.ok) continue;
        game = duel.game;
        const e = duel.events[0]!;
        if (e.type === 'LeadersEngaged') {
          const fighters = (units: readonly Unit[]) => units.filter((u) => u.kind !== 'lord' && u.kind !== 'wizard' && u.immune === undefined);
          const att = fighters(odds.attackers).sort((a, b) => (unitType(a.kind)?.attack ?? 0) - (unitType(b.kind)?.attack ?? 0)).slice(0, e.attackerLoss);
          const def = fighters(odds.defenders).sort((a, b) => (unitType(a.kind)?.defense ?? 0) - (unitType(b.kind)?.defense ?? 0)).slice(0, e.defenderLoss);
          if (att.length + def.length > 0) send({ type: 'removeUnits', unitIds: [...att, ...def].map((u) => u.id) });
        }
      }
      const after = rebellionBattle(state(), WORLD, hex);
      if (!after) return;
      odds = after.odds;
      if (after.optional) return;
    }
    const current = rebellionBattle(state(), WORLD, hex);
    if (!current || current.optional) return;
    odds = current.odds;
    if (!send({ type: 'rollRound', attacker: current.attacker, attackerIds: odds.attackers.map((u) => u.id), defenderIds: odds.defenders.map((u) => u.id), round, purpose: `rebelión ronda ${round}` }, 'rebelión')) return;
    const die = state().lastRoll!.values[0]!;
    const mortal = (units: readonly Unit[]) => units.filter((u) => u.immune === undefined);
    const result = lossesFor(crtResult(odds.column, die), mortal(odds.attackers).length, mortal(odds.defenders).length);
    const isLeader = (u: Unit) => u.kind === 'lord' || u.kind === 'wizard';
    const att = [...mortal(odds.attackers)].sort((a, b) => Number(isLeader(a)) - Number(isLeader(b)) || (unitType(a.kind)?.attack ?? 0) - (unitType(b.kind)?.attack ?? 0)).slice(0, result.attacker).map((u) => u.id);
    const def = [...mortal(odds.defenders)].sort((a, b) => Number(isLeader(a)) - Number(isLeader(b)) || (unitType(a.kind)?.defense ?? 0) - (unitType(b.kind)?.defense ?? 0)).slice(0, result.defender).map((u) => u.id);
    log(`    ronda ${round} (${current.attacker ?? 'rebeldes'} ataca): ${odds.attack} contra ${odds.defense}, columna ${odds.columnLabel}, dado ${die}: pierde ${att.length}/${def.length}`);
    if (att.length + def.length > 0) send({ type: 'removeUnits', unitIds: [...att, ...def] });
  }
}

const ORDER = ['move', 'legends', 'combat', 'attrition', 'tax', 'hire'];
function phase(id: string, target: string): void {
  // Si ese turno no hay esa fase (la atrición casi siempre, los impuestos fuera del Avanzado), se va a la siguiente que haya.
  const info = turnInfo(state().turn);
  const wanted = target === 'attrition' && !info.attrition ? (advanced && info.endsMonth ? 'tax' : 'hire') : target === 'tax' && !(advanced && info.endsMonth) ? 'hire' : target;
  let guard = 0;
  while (ORDER.indexOf(state().phase) < ORDER.indexOf(wanted) && state().phase !== 'done' && guard++ < 8) {
    if (!send({ type: 'nextPhase' }, `hacia ${wanted}`)) break;
  }
}

log(`Semilla ${seed}. Se juegan ${turns} turnos en modo árbitro.`);
for (let t = 0; t < turns; t++) {
  const info = turnInfo(state().turn);
  log(`\n== Turno ${state().turn} (año ${info.year}, turno ${info.turnOfYear}, ${info.monthName})${info.attrition ? ' · atrición' : ''}${info.endsMonth ? ' · ingresos' : ''}`);
  // Los jugadores sin líderes salen del Básico y no tienen turno: se juega hasta que acaban los que quedan.
  for (let p = 0; p < state().playerOrder.length && state().phase !== 'done'; p++) {
    const id = activePlayer(state())!;
    const before = army(id).length;
    if (state().turn === 1) {
      // El primer turno se contrata antes de mover (regla 18).
      hire(id);
    }
    if (withItems) useMoveItems(id);
    moveArmy(id);
    phase(id, 'legends');
    deal(id);
    phase(id, 'combat');
    fight(id);
    phase(id, 'attrition');
    economy(id);
    phase(id, 'tax');
    if (advanced && turnInfo(state().turn).endsMonth) taxes(id);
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
for (const problem of historyProblems(game)) note(problem);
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


/**
 * Recorre el historial evento a evento y comprueba lo que tiene que cumplirse siempre, juegue quien juegue: las
 * retiradas son de uno a tres hexes y no gastan MP, nadie gasta más movimiento del que tiene, al pasar de turno no queda
 * ninguna ficha arrebatada ni ningún objeto de movimiento, lo invocado aparece donde está el líder y los pergaminos
 * se queman.
 */
export function historyProblems(game: Game): string[] {
  const problems: string[] = [];
  let state: GameState | null = null;
  for (const [i, entry] of game.history.entries()) {
    for (const event of entry) {
      if (event.type === 'GameCreated') {
        state = applyEventInitial(game);
        continue;
      }
      const before = state!;
      const where = `orden ${i} (${event.type})`;
      if (event.type === 'UnitMoved') {
        const unit = before.units[event.unitId];
        if (event.reason === 'retreat') {
          if (event.mp !== undefined) problems.push(`${where}: una retirada gasta MP`);
          if (unit && hexDistance(unit.hex, event.to) > 3) problems.push(`${where}: una retirada de más de tres hexes`);
        }
        if (event.reason === 'advance' && unit && hexDistance(unit.hex, event.to) > 1) problems.push(`${where}: un avance de más de un hex`);
        if (unit && event.mp !== undefined && unit.mpSpent + event.mp > movePoints(unit).move) problems.push(`${where}: ${unit.id} gasta más MP de los que tiene`);
        if (unit?.controlled && event.reason === undefined) problems.push(`${where}: se mueve una ficha arrebatada`);
      }
      if (event.type === 'CityTaxed') {
        if (!before.advanced) problems.push(`${where}: se cobran impuestos sin el Avanzado`);
        if (!turnInfo(before.turn).endsMonth) problems.push(`${where}: se cobran impuestos fuera del final de mes`);
        if (event.rebellion && !entry.some((e) => e.type === 'UnitPlaced' && e.rebel === true)) problems.push(`${where}: una rebelión sin tropas rebeldes`);
      }
      if (event.type === 'TurnAdvanced') {
        const left = Object.values(before.units).filter((u) => u.controlled !== undefined);
        if (left.length > 0) problems.push(`${where}: quedan ${left.length} fichas arrebatadas al pasar de turno`);
      }
      if (event.type === 'ItemActed' && event.action === 'summon') {
        const leader = before.units[event.leaderId];
        for (const placed of entry.filter((e) => e.type === 'UnitPlaced')) {
          if (!leader || hexDistance(leader.hex, placed.hex) !== 0 || placed.hired !== true) problems.push(`${where}: lo invocado no aparece en el hex del líder, contratado`);
        }
      }
      if (event.type === 'ItemActed') {
        const legend = before.legends[event.legendId];
        const scroll = legend?.item?.startsWith('scroll:');
        if (scroll && !entry.some((e) => e.type === 'LegendRemoved')) problems.push(`${where}: un pergamino leído no se quema`);
      }
      state = applyEvent(before, event);
      if (event.type === 'TurnAdvanced') {
        const boosted = Object.values(state.units).filter((u) => u.moveBoost !== undefined);
        if (boosted.length > 0) problems.push(`${where}: quedan objetos de movimiento al pasar de turno`);
      }
    }
  }
  return problems;
}

function applyEventInitial(game: Game): GameState {
  return replay([game.history[0]!]);
}
