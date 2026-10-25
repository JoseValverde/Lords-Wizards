import { describe, expect, it } from 'vitest';
import { battleOdds, possibleAttackerPlayers, possibleAttackers } from '../src/battle.ts';
import type { Command } from '../src/events.ts';
import { parseGameFile, toGameFile } from '../src/file.ts';
import { createGame, dispatch, type Game } from '../src/game.ts';
import { fromOffset, hexKey, neighbors, type Hex } from '../src/hex.ts';
import { closedToFleets, mapTerrainFromFile, moveCosts, reachableHexes, stackReach, type MapTerrain, type TerrainFile } from '../src/movement.ts';
import { placeById } from '../src/places.ts';
import type { Unit } from '../src/state.ts';
import { AIR_LIFT_RANGE, airLiftPair, isPort, passengersOf } from '../src/transport.ts';
import { PORT_CITIES, WORLD } from '../src/world.ts';

function run(game: Game, ...commands: Command[]): Game {
  return commands.reduce((g, command) => {
    const result = dispatch(g, command);
    if (!result.ok) throw new Error(`${command.type}: ${result.error}`);
    return result.game;
  }, game);
}

function rejection(game: Game, command: Command): string {
  const result = dispatch(game, command);
  if (result.ok) throw new Error(`Se esperaba un rechazo de ${command.type}`);
  return result.error;
}

const advance = (game: Game, turns: number): Game => run(game, ...Array.from({ length: turns }, (): Command => ({ type: 'advanceTurn' })));

const C = (col: number, row: number): Hex => fromOffset({ col, row }, 'odd-q');
const PORT = placeById('lavidian').hex;
const INLAND = placeById('delvor').hex;
const NEXT = neighbors(PORT)[0]!;

const players: Command[] = [
  { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' },
  { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
];

const unitsOf = (game: Game, kind: string, owner = 'orden'): Unit[] => Object.values(game.state.units).filter((u) => u.owner === owner && u.kind === kind);
const one = (game: Game, kind: string, owner = 'orden'): Unit => unitsOf(game, kind, owner)[0]!;
const get = (game: Game, id: string): Unit => game.state.units[id]!;

/** Orden con 20 GT, una flota y tres fichas en el hex dado. */
function harbor(hex: Hex = PORT, gold = 20): Game {
  return run(
    createGame('puerto'),
    ...players,
    { type: 'adjustGold', playerId: 'orden', amount: gold, reason: 'prueba' },
    { type: 'placeUnit', owner: 'orden', kind: 'transport-fleet', hex },
    { type: 'placeUnit', owner: 'orden', kind: 'man-light-infantry', hex },
    { type: 'placeUnit', owner: 'orden', kind: 'man-light-infantry', hex },
    { type: 'placeUnit', owner: 'orden', kind: 'lord', hex },
  );
}

const embarkAll = (game: Game): Game => run(game, { type: 'embark', fleetId: one(game, 'transport-fleet').id, unitIds: [...unitsOf(game, 'man-light-infantry'), one(game, 'lord')].map((u) => u.id) });

const LEGEND = { c: 'clear', w: 'woods', d: 'desert', m: 'mountain', s: 'swamp', S: 'sea', L: 'lake' };
function makeMap(rows: string[], extra: { coast?: [number, number][]; rivers?: number[][]; cities?: [number, number][] } = {}): MapTerrain {
  const file: TerrainFile = { version: 1, legend: LEGEND, rows, cities: extra.cities ?? [], coast: extra.coast ?? [], rivers: extra.rivers ?? [], roads: [], trails: [], cliffs: [] };
  return mapTerrainFromFile(file, 'odd-q');
}

describe('puertos (regla 7c.2:3)', () => {
  it('una ciudad en la costa o en un río es un puerto; una de tierra adentro, no', () => {
    expect(isPort(WORLD, PORT)).toBe(true);
    expect(isPort(WORLD, INLAND)).toBe(false);
    expect(isPort(WORLD, placeById('pueblo-c').hex)).toBe(false);
    expect(PORT_CITIES.length).toBeGreaterThan(10);
    expect(PORT_CITIES.every((p) => p.kind === 'city')).toBe(true);
  });
});

describe('embarcar y desembarcar (regla 7c.2)', () => {
  it('embarcar cuesta 1 GT por ficha, mete las fichas bajo la flota y gasta todo el movimiento de las dos', () => {
    const game = embarkAll(harbor());
    expect(game.state.players.orden!.gold).toBe(20 - 3);
    const fleet = one(game, 'transport-fleet');
    expect(passengersOf(game.state, fleet.id)).toHaveLength(3);
    expect(fleet.mpSpent).toBe(16);
    expect(one(game, 'lord').mpSpent).toBe(10);
    expect(one(game, 'lord').carrier).toBe(fleet.id);
  });

  it('solo en un puerto, con fichas y flota sin mover, del mismo jugador y con oro', () => {
    const inland = harbor(INLAND);
    expect(rejection(inland, { type: 'embark', fleetId: one(inland, 'transport-fleet').id, unitIds: [one(inland, 'lord').id] })).toMatch(/puerto/);
    const game = harbor();
    const fleet = one(game, 'transport-fleet');
    const infantry = unitsOf(game, 'man-light-infantry');
    expect(rejection(game, { type: 'embark', fleetId: infantry[0]!.id, unitIds: [infantry[1]!.id] })).toMatch(/flota de transporte/);
    expect(rejection(game, { type: 'embark', fleetId: fleet.id, unitIds: [] })).toMatch(/No hay fichas/);
    expect(rejection(game, { type: 'embark', fleetId: fleet.id, unitIds: [fleet.id] })).toMatch(/no embarca/);
    const poor = harbor(PORT, 2);
    expect(rejection(poor, { type: 'embark', fleetId: one(poor, 'transport-fleet').id, unitIds: [...unitsOf(poor, 'man-light-infantry'), one(poor, 'lord')].map((u) => u.id) })).toMatch(/tiene 2 GT/);
    // Un movimiento previo lo impide: embarcar gasta todo el movimiento.
    const moved = run(game, { type: 'moveUnits', unitIds: [infantry[0]!.id], to: NEXT, mp: [1] }, { type: 'moveUnits', unitIds: [infantry[0]!.id], to: PORT, mp: [1] });
    expect(rejection(moved, { type: 'embark', fleetId: fleet.id, unitIds: [infantry[0]!.id] })).toMatch(/sin moverse/);
    // Otro jugador, otro hex.
    const foreign = run(game, { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: PORT });
    expect(rejection(foreign, { type: 'embark', fleetId: fleet.id, unitIds: [one(foreign, 'man-light-infantry', 'caos').id] })).toMatch(/mismo jugador/);
    const apart = run(game, { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: NEXT });
    expect(rejection(apart, { type: 'embark', fleetId: fleet.id, unitIds: [unitsOf(apart, 'lord')[1]!.id] })).toMatch(/hex de la flota/);
  });

  it('no se embarca dos veces ni se embarca y desembarca el mismo turno', () => {
    const game = embarkAll(harbor());
    const fleet = one(game, 'transport-fleet');
    expect(rejection(game, { type: 'embark', fleetId: fleet.id, unitIds: [one(game, 'lord').id] })).toMatch(/ya va en una flota/);
    expect(rejection(game, { type: 'debark', unitIds: [one(game, 'lord').id] })).toMatch(/al empezar el turno/);
  });

  it('al turno siguiente se desembarca en el puerto, y otra vez gasta todo el movimiento', () => {
    let game = advance(embarkAll(harbor()), 1);
    const lord = one(game, 'lord');
    game = run(game, { type: 'debark', unitIds: [lord.id] });
    expect(get(game, lord.id).carrier).toBeUndefined();
    expect(get(game, lord.id).mpSpent).toBe(10);
    expect(one(game, 'transport-fleet').mpSpent).toBe(16);
    // Ya no puede embarcar de nuevo este turno, ni desembarcar a los demás: la flota gastó su movimiento.
    expect(rejection(game, { type: 'embark', fleetId: one(game, 'transport-fleet').id, unitIds: [lord.id] })).toMatch(/sin moverse/);
    expect(rejection(game, { type: 'debark', unitIds: [unitsOf(game, 'man-light-infantry')[0]!.id] })).toMatch(/al empezar el turno/);
    // Al siguiente turno sí.
    game = run(advance(game, 1), { type: 'debark', unitIds: unitsOf(game, 'man-light-infantry').map((u) => u.id) });
    expect(passengersOf(game.state, one(game, 'transport-fleet').id)).toEqual([]);
  });

  it('una flota que ha movido no desembarca ese turno, ni en un hex que no es puerto', () => {
    let game = advance(embarkAll(harbor()), 1);
    const fleet = one(game, 'transport-fleet');
    game = run(game, { type: 'moveUnits', unitIds: [fleet.id], to: NEXT, mp: [1] });
    expect(rejection(game, { type: 'debark', unitIds: [one(game, 'lord').id] })).toMatch(/puerto/);
    game = advance(game, 1);
    expect(rejection(game, { type: 'debark', unitIds: [one(game, 'lord').id] })).toMatch(/puerto/);
  });
});

describe('la flota lleva a las fichas', () => {
  it('mover la flota mueve a sus pasajeros sin gastarles nada, también si se arrastra toda la pila', () => {
    let game = advance(embarkAll(harbor()), 1);
    const fleet = one(game, 'transport-fleet');
    const stack = [fleet, ...passengersOf(game.state, fleet.id)].map((u) => u.id);
    game = run(game, { type: 'moveUnits', unitIds: stack, to: NEXT, mp: stack.map((id) => (id === fleet.id ? 1 : 0)) });
    expect(passengersOf(game.state, fleet.id).every((u) => u.hex.q === NEXT.q && u.hex.r === NEXT.r)).toBe(true);
    expect(get(game, fleet.id).mpSpent).toBe(1);
    expect(one(game, 'lord').mpSpent).toBe(0);
    // Solo la flota: los pasajeros van igual.
    const solo = run(advance(embarkAll(harbor()), 1), { type: 'moveUnits', unitIds: [fleet.id], to: NEXT, mp: [1] });
    expect(passengersOf(solo.state, fleet.id).every((u) => u.hex.q === NEXT.q && u.hex.r === NEXT.r)).toBe(true);
  });

  it('una ficha embarcada no se mueve sola', () => {
    const game = advance(embarkAll(harbor()), 1);
    expect(rejection(game, { type: 'moveUnits', unitIds: [one(game, 'lord').id], to: NEXT })).toMatch(/va embarcada/);
  });

  it('las fichas embarcadas no tienen alcance propio: la pila llega donde llega la flota', () => {
    const game = advance(embarkAll(harbor()), 1);
    const fleet = one(game, 'transport-fleet');
    const stack = [fleet, ...passengersOf(game.state, fleet.id)].map((u) => u.id);
    const alone = stackReach(game.state, WORLD, [fleet.id]);
    const together = stackReach(game.state, WORLD, stack);
    expect([...together!.hexes.keys()].sort()).toEqual([...alone!.hexes.keys()].sort());
    // Un pasajero solo no se mueve.
    expect(stackReach(game.state, WORLD, [one(game, 'lord').id])!.hexes.size).toBe(1);
    const to = neighbors(PORT).find((h) => together!.hexes.has(hexKey(h)));
    if (to) expect(moveCosts(game.state, WORLD, stack, to)!.slice(1)).toEqual([0, 0, 0]);
  });

  it('si cae la flota, caen con ella las fichas que lleva', () => {
    const game = embarkAll(harbor());
    const fleet = one(game, 'transport-fleet');
    const both = run(game, { type: 'removeUnits', unitIds: [fleet.id, one(game, 'lord').id] });
    expect(Object.keys(both.state.units)).toEqual([]);
    const single = run(game, { type: 'removeUnit', unitId: fleet.id });
    expect(Object.keys(single.state.units)).toEqual([]);
    const passenger = run(game, { type: 'removeUnit', unitId: one(game, 'lord').id });
    expect(Object.keys(passenger.state.units)).toHaveLength(3);
  });

  it('el fichero guarda y rehace el embarque, el viaje y el desembarque', () => {
    let game = advance(embarkAll(harbor()), 1);
    game = run(game, { type: 'moveUnits', unitIds: [one(game, 'transport-fleet').id], to: NEXT, mp: [1] });
    const read = parseGameFile(JSON.stringify(toGameFile(game, { name: 'mar', setupSteps: 0 })));
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.game.state).toEqual(game.state);
    // Un pasajero que se mueve solo en el fichero se rechaza.
    const file = JSON.parse(JSON.stringify(toGameFile(game, { name: 'mar', setupSteps: 0 })));
    file.history.push([{ type: 'UnitMoved', unitId: one(game, 'lord').id, to: { q: 0, r: 0 } }]);
    expect(parseGameFile(JSON.stringify(file))).toMatchObject({ ok: false, error: expect.stringMatching(/embarcada/) });
  });
});

describe('la flota en el mapa', () => {
  const rows = ['SSSSSSS', 'SccccSS', 'SccccSS', 'SccccSS', 'SSSSSSS', 'ccccccc', 'ccccccc'];
  const coast: [number, number][] = [[1, 1], [2, 1], [3, 1], [4, 1], [1, 2], [4, 2], [1, 3], [2, 3], [3, 3], [4, 3]];
  const reach = (map: MapTerrain, start: Hex, mp = 16) => reachableHexes(start, { map, mode: 'sea', mp, blocked: () => false });
  const at = (col: number, row: number) => hexKey(C(col, row));

  it('va por el mar y la costa pero no por tierra adentro', () => {
    const map = makeMap(rows, { coast });
    const r = reach(map, C(0, 0));
    expect(r.has(at(1, 1))).toBe(true);
    expect(r.has(at(2, 2))).toBe(false);
  });

  it('sube por un río: cada lado de río cuesta 1 MP y se acaba donde nace', () => {
    // Un río de (2,2) a (2,3) y de (2,3) a (2,4): nace en (2,4), pegado al mar en (2,1)... (2,1) es costa.
    const map = makeMap(rows, { coast, rivers: [[2, 1, 2, 2], [2, 2, 2, 3]] });
    const r = reach(map, C(2, 1));
    expect(r.get(at(2, 2))?.cost).toBe(1);
    // Más allá del último lado de río no hay camino: (3, 2) no está en el río ni es costa.
    expect(r.has(at(3, 2))).toBe(false);
    // Sin río, el hex del interior no se alcanza.
    expect(reach(makeMap(rows, { coast }), C(2, 1)).has(at(2, 2))).toBe(false);
  });

  it('las ciudades con costa a los dos lados no las cruza una flota si las controla otro jugador (regla 7c.5)', () => {
    const wasserton = placeById('wasserton').hex;
    let game = createGame('cruce');
    game = run(game, ...players, { type: 'setControl', places: [{ hex: wasserton, owner: 'caos' }] });
    expect(closedToFleets(game.state, 'orden')(wasserton)).toBe(true);
    expect(closedToFleets(game.state, 'caos')(wasserton)).toBe(false);
    expect(closedToFleets(game.state, 'orden')(placeById('pelendior').hex)).toBe(false);
  });
});

describe('combate con flotas (regla 8d)', () => {
  const rows = ['SSSSSSS', 'SSSSSSS', 'SSSccSS', 'SSSccSS', 'SSSSSSS', 'SSSSSSS', 'SSSSSSS'];
  const map = makeMap(rows);
  const city = makeMap(Array(7).fill('ccccccc'), { cities: [[3, 3]] });
  const DEFENDER = C(3, 3);
  const SOUTH = C(3, 4);

  const table = (hex: Hex, ...kinds: string[]): Game =>
    run(
      createGame('flotas'),
      ...players,
      ...kinds.map((kind): Command => ({ type: 'placeUnit', owner: 'caos', kind, hex })),
      { type: 'placeUnit', owner: 'orden', kind: 'man-heavy-infantry', hex: SOUTH },
    );

  it('una flota en el mar o en un lago no se puede atacar por tierra', () => {
    const water = makeMap(Array(7).fill('SSSSSSS'));
    const game = table(DEFENDER, 'transport-fleet');
    expect(possibleAttackerPlayers(game.state, water, DEFENDER)).toEqual([]);
    expect(battleOdds(game.state, water, [one(game, 'man-heavy-infantry').id], DEFENDER).problems.join(' ')).toMatch(/mar o en un lago/);
    // En la costa o en un puerto sí.
    expect(possibleAttackerPlayers(game.state, city, DEFENDER)).toEqual(['orden']);
    expect(rows.length).toBe(7);
    expect(map.terrainAt(C(0, 0))).toBe('sea');
  });

  it('una flota defiende con 4 y en un puerto no recibe la ventaja de la ciudad', () => {
    const game = table(DEFENDER, 'transport-fleet');
    const odds = battleOdds(game.state, city, [one(game, 'man-heavy-infantry').id], DEFENDER);
    expect([odds.defense, odds.position, odds.shift]).toEqual([4, 'open', 0]);
    // Con otras fichas en la ciudad, sí la hay.
    const mixed = table(DEFENDER, 'transport-fleet', 'man-light-infantry');
    expect(battleOdds(mixed.state, city, [one(mixed, 'man-heavy-infantry').id], DEFENDER).position).toBe('city');
  });

  it('las fichas embarcadas ni atacan ni defienden: caen con la flota', () => {
    const game = embarkAll(harbor());
    const enemy = run(game, { type: 'placeUnit', owner: 'caos', kind: 'man-heavy-infantry', hex: NEXT });
    expect(possibleAttackers(enemy.state, WORLD, NEXT, 'orden').filter((u) => u.carrier !== undefined)).toEqual([]);
    const odds = battleOdds(enemy.state, WORLD, [one(enemy, 'man-heavy-infantry', 'caos').id], PORT);
    expect(odds.defenders.map((u) => u.kind)).toEqual(['transport-fleet']);
    expect(odds.defense).toBe(4);
  });
});

describe('transporte por aire (regla 7d)', () => {
  function lift(carrier = 'roc', passenger = 'man-light-infantry'): Game {
    return run(
      createGame('aire'),
      ...players,
      { type: 'placeUnit', owner: 'orden', kind: carrier, hex: INLAND },
      { type: 'placeUnit', owner: 'orden', kind: passenger, hex: INLAND },
    );
  }
  const far = (n: number): Hex => ({ q: INLAND.q + n, r: INLAND.r });
  const pair = (g: Game) => Object.values(g.state.units).map((u) => u.id);

  it('un roc lleva una ficha hasta siete hexes y los dos gastan todo su movimiento', () => {
    const game = run(lift(), { type: 'moveUnits', unitIds: pair(lift()), to: far(AIR_LIFT_RANGE) });
    expect(game.history.at(-1)!.map((e) => e.type)).toEqual(['AirTransported']);
    for (const u of Object.values(game.state.units)) {
      expect(u.hex).toEqual(far(AIR_LIFT_RANGE));
      expect(u.mpSpent).toBe(u.kind === 'roc' ? 16 : 3);
    }
  });

  it('no pasa de siete hexes', () => {
    expect(rejection(lift(), { type: 'moveUnits', unitIds: pair(lift()), to: far(AIR_LIFT_RANGE + 1) })).toMatch(/hasta 7 hexes/);
  });

  it('solo hombres, elfos, orcos y líderes, de su jugador y con los dos sin mover', () => {
    for (const ok of ['elf-infantry', 'orc-heavy-infantry', 'lord', 'wizard', 'man-heavy-horse']) {
      const game = lift('skorre', ok);
      expect(airLiftPair(Object.values(game.state.units))).not.toBeNull();
    }
    for (const no of ['dwarf-light-infantry', 'dragon-gold', 'giant', 'roc', 'transport-fleet']) {
      expect(airLiftPair(Object.values(lift('roc', no).state.units))).toBeNull();
    }
    const other = run(createGame('otro'), ...players, { type: 'placeUnit', owner: 'orden', kind: 'roc', hex: INLAND }, { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: INLAND });
    expect(airLiftPair(Object.values(other.state.units))).toBeNull();
    // Si ya se ha movido uno, el roc vuela solo.
    const spent = run(lift(), { type: 'moveUnits', unitIds: [one(lift(), 'man-light-infantry').id], to: far(1), mp: [1] });
    expect(airLiftPair(Object.values(spent.state.units))).toBeNull();
  });

  it('el alcance y el coste del par son los del roc con siete hexes, y la ficha no gasta', () => {
    const game = lift();
    const ids = pair(game);
    const reach = stackReach(game.state, WORLD, ids)!;
    expect(reach.mode).toBe('air');
    expect(reach.hexes.has(hexKey(far(AIR_LIFT_RANGE)))).toBe(false);
    const target = neighbors(INLAND).find((h) => reach.hexes.has(hexKey(h)));
    expect(target).toBeDefined();
    const costs = moveCosts(game.state, WORLD, ids, target!)!;
    expect(costs).toHaveLength(2);
    expect(Math.max(...costs)).toBe(1);
  });
});

describe('vuelo (regla 7d.1)', () => {
  const map = makeMap(Array(7).fill('ccccccc'));
  const start = C(0, 3);
  const enemy = hexKey(C(2, 3));
  const options = { map, mode: 'air' as const, mp: 4 };

  it('se pasa por encima de una ficha enemiga, pero no se para en su hex', () => {
    const over = reachableHexes(start, { ...options, blocked: (h) => hexKey(h) === enemy, overfly: (h) => hexKey(h) === enemy });
    expect(over.has(enemy)).toBe(false);
    expect(over.has(hexKey(C(3, 3)))).toBe(true);
    const walled = reachableHexes(start, { ...options, mode: 'land', mp: 8, blocked: (h) => hexKey(h) === enemy });
    expect(walled.has(enemy)).toBe(false);
  });

  it('una ciudad con leyenda sigue cerrada: no se puede sobrevolar', () => {
    const shut = reachableHexes(start, { ...options, blocked: (h) => hexKey(h) === enemy });
    expect(shut.has(hexKey(C(3, 3)))).toBe(true); // se rodea
    expect(shut.has(enemy)).toBe(false);
  });
});
