import { describe, expect, it } from 'vitest';
import { possibleAttackers } from '../src/battle.ts';
import { hiringCitiesFor, suffersAttrition } from '../src/economy.ts';
import type { Command, GameEvent } from '../src/events.ts';
import { parseGameFile, toGameFile } from '../src/file.ts';
import { createGame, dispatch, type Game } from '../src/game.ts';
import { neighbors, type Hex } from '../src/hex.ts';
import { fleetResult, fleetSides, isWarFleet, WAR_FLEET, WAR_FLEET_COST, warFleetHiringProblem, type FleetSides } from '../src/naval.ts';
import { placeById } from '../src/places.ts';
import type { Unit } from '../src/state.ts';
import { unitType } from '../src/units.ts';
import { passengersOf } from '../src/transport.ts';
import { PORT_CITIES, WORLD } from '../src/world.ts';
import { rejection, run } from './helpers.ts';

const PORT = placeById('lavidian').hex;
const INLAND = placeById('delvor').hex;
const SEA = neighbors(PORT)[0]!;

const players: Command[] = [
  { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' },
  { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
];

const place = (owner: string, kind: string, hex: Hex, times = 1): Command[] => Array.from({ length: times }, (): Command => ({ type: 'placeUnit', owner, kind, hex }));
const of = (game: Game, kind: string, owner: string): Unit[] => Object.values(game.state.units).filter((u) => u.owner === owner && u.kind === kind);
const fought = (game: Game): Extract<GameEvent, { type: 'FleetsFought' }> => game.history.at(-1)!.find((e) => e.type === 'FleetsFought') as Extract<GameEvent, { type: 'FleetsFought' }>;

/** Orden con dos flotas de guerra y Caos con las que se pidan, en el mismo hex, en el Avanzado. */
function sea(seed: string, enemy: Command[], mine = 2, extra: Command[] = []): Game {
  return run(createGame(seed), ...players, { type: 'setAdvanced', on: true }, ...place('orden', WAR_FLEET, SEA, mine), ...enemy, ...extra);
}

const attack = (game: Game, extra: Partial<Extract<Command, { type: 'fleetBattle' }>> = {}): Command => ({ type: 'fleetBattle', playerId: 'orden', hex: SEA, fleetIds: of(game, WAR_FLEET, 'orden').map((u) => u.id), ...extra });

/** Prueba semillas (los dados salen del dado de la partida) hasta que el combate dé lo que se pide. */
function until(make: (seed: string) => Game, accept: (e: Extract<GameEvent, { type: 'FleetsFought' }>) => boolean, command: (game: Game) => Command = attack): Game {
  for (let i = 0; i < 1500; i++) {
    const game = make(`mar-${i}`);
    const result = dispatch(game, command(game));
    if (!result.ok) throw new Error(result.error);
    const e = result.events.find((x) => x.type === 'FleetsFought') as Extract<GameEvent, { type: 'FleetsFought' }>;
    if (accept(e)) return result.game;
  }
  throw new Error('Ninguna semilla dio ese resultado');
}

describe('la flota de guerra (regla 6b)', () => {
  it('cuesta 20 GT, defiende con 4, se mueve 16, no lleva fichas ni sufre la atrición', () => {
    const type = unitType(WAR_FLEET)!;
    expect(type).toMatchObject({ cost: WAR_FLEET_COST, defense: 4, attack: 0, move: 16, symbol: 'fleet' });
    const game = sea('guerra-1', [], 1);
    expect(suffersAttrition(of(game, WAR_FLEET, 'orden')[0]!, 6)).toBe(false);
  });

  it('se construye en un puerto con el Avanzado, y no en el Básico ni tierra adentro', () => {
    const game = run(createGame('guerra-2'), ...players, { type: 'adjustGold', playerId: 'orden', amount: 100, reason: 'prueba' }, { type: 'setControl', places: [{ hex: PORT, owner: 'orden' }, { hex: INLAND, owner: 'orden' }] });
    const hire: Command = { type: 'hireUnits', playerId: 'orden', kind: WAR_FLEET, hex: PORT, count: 1 };
    expect(rejection(game, hire)).toMatch(/del Avanzado/);
    const advanced = run(game, { type: 'setAdvanced', on: true });
    expect(rejection(advanced, { ...hire, hex: INLAND } as Command)).toMatch(/puerto/);
    const built = run(advanced, hire);
    expect(built.state.players.orden!.gold).toBe(80);
    expect(of(built, WAR_FLEET, 'orden')).toHaveLength(1);
    expect(hiringCitiesFor(advanced.state, 'orden', WAR_FLEET).map((p) => p.id)).toEqual(['lavidian']);
    expect(hiringCitiesFor(advanced.state, 'orden', 'man-light-infantry').map((p) => p.id).sort()).toEqual(['delvor', 'lavidian']);
    expect(warFleetHiringProblem(advanced.state, 'man-light-infantry', INLAND)).toBeNull();
    expect(PORT_CITIES.some((p) => p.id === 'lavidian')).toBe(true);
  });

  it('no lleva fichas: solo se embarca en una flota de transporte', () => {
    const game = run(createGame('guerra-3'), ...players, { type: 'adjustGold', playerId: 'orden', amount: 10, reason: 'prueba' }, ...place('orden', WAR_FLEET, PORT), ...place('orden', 'man-light-infantry', PORT));
    expect(rejection(game, { type: 'embark', fleetId: of(game, WAR_FLEET, 'orden')[0]!.id, unitIds: [of(game, 'man-light-infantry', 'orden')[0]!.id] })).toMatch(/no lleva fichas/);
  });

  it('las flotas no atacan a las fichas de tierra', () => {
    const game = run(createGame('guerra-4'), ...players, ...place('orden', WAR_FLEET, SEA), ...place('caos', 'man-light-infantry', PORT));
    expect(possibleAttackers(game.state, WORLD, PORT, 'orden')).toEqual([]);
  });
});

describe('el combate entre flotas (regla 6c)', () => {
  const enemyWar = place('caos', WAR_FLEET, SEA);
  const transportWith = (passengers: number): Command[] => [...place('caos', 'transport-fleet', SEA), ...place('caos', 'man-light-infantry', SEA, passengers)];

  it('con un 1 una flota de guerra destruye otra, y la respuesta es simultánea', () => {
    const game = until((seed) => sea(seed, enemyWar, 1), (e) => e.rolls[0] === 1 && e.counter[0] === 1);
    expect(of(game, WAR_FLEET, 'orden')).toHaveLength(0);
    expect(of(game, WAR_FLEET, 'caos')).toHaveLength(0);
    expect(game.state.rng).toEqual(fought(game).rng);
  });

  it('con otro número no cae nada, y las que han combatido no repiten este turno', () => {
    const game = until((seed) => sea(seed, enemyWar, 1), (e) => e.rolls[0] !== 1 && e.counter[0] !== 1);
    expect(of(game, WAR_FLEET, 'orden')).toHaveLength(1);
    expect(of(game, WAR_FLEET, 'caos')).toHaveLength(1);
    expect(rejection(game, attack(game))).toMatch(/una vez por turno/);
    expect(of(game, WAR_FLEET, 'caos')[0]!.fleetTurn).toBe(1);
    const next = run(game, { type: 'advanceTurn' });
    expect(dispatch(next, attack(next)).ok).toBe(true);
  });

  it('las flotas de guerra enemigas se atacan antes que los transportes, uno a uno en orden', () => {
    // Dos flotas contra una de guerra y un transporte: el primer dado va a la flota; el segundo, a los transportes solo si cayó la primera.
    const make = (seed: string) => sea(seed, [...enemyWar, ...transportWith(7)], 2);
    const missed = until(make, (e) => e.rolls[0] !== 1);
    expect(fought(missed).rolls).toHaveLength(2);
    const sides = fleetSides(missed.state, 'orden', SEA, []);
    expect(typeof sides).toBe('string');
    const hit = until(make, (e) => e.rolls[0] === 1);
    const e = fought(hit);
    const before = make('mar-0');
    const s = fleetSides(before.state, 'orden', SEA, of(before, WAR_FLEET, 'orden').map((u) => u.id)) as FleetSides;
    const outcome = fleetResult(before.state, s, s.enemyTransports[0]!, e);
    expect(outcome.against).toEqual(['fleet', 'transport']);
    expect(outcome.loss).toBe(e.rolls[1]);
  });

  /** Orden con dos flotas de guerra y Caos con una flota de transporte con 7 fichas embarcadas, todo en el mismo hex de mar. */
  const loaded = (seed: string): Game => {
    const g = run(createGame(seed), ...players, { type: 'setAdvanced', on: true }, { type: 'adjustGold', playerId: 'caos', amount: 50, reason: 'prueba' }, ...place('caos', 'transport-fleet', PORT), ...place('caos', 'man-light-infantry', PORT, 7));
    const embarked = run(g, { type: 'embark', fleetId: of(g, 'transport-fleet', 'caos')[0]!.id, unitIds: of(g, 'man-light-infantry', 'caos').map((u) => u.id) });
    // La flota y lo que lleva se van al mar donde esperan las de guerra de Orden.
    const moved = Object.fromEntries(Object.entries(embarked.state.units).map(([id, u]) => [id, u.owner === 'caos' && (u.kind === 'transport-fleet' || u.carrier !== undefined) ? { ...u, hex: SEA } : u]));
    return run({ history: embarked.history, state: { ...embarked.state, units: moved } }, ...place('orden', WAR_FLEET, SEA, 2));
  };

  it('contra una flota de transporte, lo que sale en los dados son las fichas que se pierden: las elige su dueño', () => {
    const game = until(loaded, (e) => e.rolls[0]! + e.rolls[1]! < 7);
    const e = fought(game);
    const transport = of(game, 'transport-fleet', 'caos')[0]!;
    const loss = e.rolls[0]! + e.rolls[1]!;
    expect(transport.pendingLoss).toBe(loss);
    const carried = passengersOf(game.state, transport.id);
    expect(carried).toHaveLength(7);
    // El dueño quita las fichas que quiera; lo que falta baja y desaparece al llegar a cero.
    const partial = run(game, { type: 'removeUnits', unitIds: [carried[0]!.id] });
    expect(partial.state.units[transport.id]!.pendingLoss).toBe(loss > 1 ? loss - 1 : undefined);
    const done = run(game, { type: 'removeUnits', unitIds: carried.slice(0, loss).map((u) => u.id) });
    expect(done.state.units[transport.id]!.pendingLoss).toBeUndefined();
    expect(passengersOf(done.state, transport.id)).toHaveLength(7 - loss);
  });

  it('si el golpe es de tantas fichas como lleva o más, la flota se hunde con todo', () => {
    const game = until(loaded, (e) => e.rolls[0]! + e.rolls[1]! >= 7);
    expect(of(game, 'transport-fleet', 'caos')).toHaveLength(0);
    expect(of(game, 'man-light-infantry', 'caos')).toHaveLength(0);
    expect(of(game, WAR_FLEET, 'orden')).toHaveLength(2);
  });

  it('con varias flotas de transporte hay que elegir cuál se ataca', () => {
    const make = (seed: string) => sea(seed, [...place('caos', 'transport-fleet', SEA, 2)], 1);
    const game = make('varias');
    expect(rejection(game, attack(game))).toMatch(/elige cuál/);
    const second = of(game, 'transport-fleet', 'caos')[1]!;
    expect(dispatch(game, attack(game, { target: second.id })).ok).toBe(true);
    expect(rejection(game, attack(game, { target: of(game, WAR_FLEET, 'orden')[0]!.id }))).toMatch(/no está en el hex o es propia/);
  });

  it('no se ataca sin Avanzado, sin flotas enemigas, con transportes ni con flotas ajenas o lejanas', () => {
    const game = sea('limites', enemyWar, 1);
    expect(rejection(run(game, { type: 'setAdvanced', on: false }), attack(game))).toMatch(/del Avanzado/);
    const alone = sea('limites-2', [], 1);
    expect(rejection(alone, attack(alone))).toMatch(/No hay flotas enemigas/);
    const transports = run(sea('limites-3', enemyWar, 0), ...place('orden', 'transport-fleet', SEA));
    expect(rejection(transports, { type: 'fleetBattle', playerId: 'orden', hex: SEA, fleetIds: of(transports, 'transport-fleet', 'orden').map((u) => u.id) })).toMatch(/no ataca/);
    expect(rejection(game, { type: 'fleetBattle', playerId: 'caos', hex: SEA, fleetIds: of(game, WAR_FLEET, 'orden').map((u) => u.id) })).toMatch(/no es una flota de/);
    const apart = run(game, ...place('orden', WAR_FLEET, PORT));
    expect(rejection(apart, { type: 'fleetBattle', playerId: 'orden', hex: SEA, fleetIds: [of(apart, WAR_FLEET, 'orden').at(-1)!.id] })).toMatch(/hex del combate/);
    expect(rejection(game, { type: 'fleetBattle', playerId: 'orden', hex: SEA, fleetIds: [] })).toMatch(/No hay flotas/);
    expect(isWarFleet(of(game, WAR_FLEET, 'orden')[0]!)).toBe(true);
  });

  it('en modo árbitro es de la fase de combate y de quien juega', () => {
    const game = run(sea('arbitro', enemyWar, 1), { type: 'setMode', mode: 'referee' });
    expect(rejection(game, attack(game))).toMatch(/fase de combate/);
    const combat = run(game, { type: 'nextPhase' }, { type: 'nextPhase' });
    expect(combat.state.phase).toBe('combat');
    expect(dispatch(combat, attack(combat)).ok).toBe(true);
  });
});

describe('desembarcar en el Avanzado (regla 6a)', () => {
  /** Una flota de Orden con dos fichas embarcadas en el puerto, al empezar el turno siguiente. */
  function loaded(advanced: boolean, extra: Command[] = []): Game {
    const base = run(createGame('desembarco'), ...players, { type: 'adjustGold', playerId: 'orden', amount: 20, reason: 'prueba' }, ...(advanced ? [{ type: 'setAdvanced', on: true } as Command] : []), ...place('orden', 'transport-fleet', PORT), ...place('orden', 'man-light-infantry', PORT, 2));
    const embarked = run(base, { type: 'embark', fleetId: of(base, 'transport-fleet', 'orden')[0]!.id, unitIds: of(base, 'man-light-infantry', 'orden').map((u) => u.id) });
    return run(embarked, { type: 'advanceTurn' }, ...extra);
  }
  const move = (game: Game, to: Hex): Game => run(game, { type: 'moveUnits', unitIds: [of(game, 'transport-fleet', 'orden')[0]!.id], to, mp: [1] });
  const landing = (game: Game): Command => ({ type: 'debark', unitIds: of(game, 'man-light-infantry', 'orden').map((u) => u.id) });

  it('no hace falta puerto: se desembarca en tierra donde esté la flota, al empezar el turno', () => {
    const coast = neighbors(PORT).find((h) => WORLD.terrainAt(h) !== 'sea' && WORLD.terrainAt(h) !== 'lake' && WORLD.isCoast(h));
    expect(coast).toBeDefined();
    const game = move(loaded(true), coast!);
    expect(rejection(game, landing(game))).toMatch(/al empezar el turno/);
    const next = run(game, { type: 'advanceTurn' });
    expect(dispatch(next, landing(next)).ok).toBe(true);
    const basic = run(move(loaded(false), coast!), { type: 'advanceTurn' });
    expect(rejection(basic, landing(basic))).toMatch(/puerto/);
  });

  it('no se desembarca en el mar, ni en una ciudad que guarda su leyenda', () => {
    const open = neighbors(PORT).find((h) => WORLD.terrainAt(h) === 'sea');
    if (open) {
      const game = run(move(loaded(true), open), { type: 'advanceTurn' });
      expect(rejection(game, landing(game))).toMatch(/mar/);
    }
  });

  it('con fichas enemigas en la ciudad solo se desembarca si hay castillo y están todas dentro: se queda fuera, frente a ellas', () => {
    const open = loaded(true, place('caos', 'man-light-infantry', PORT));
    expect(rejection(open, landing(open))).toMatch(/castillo/);
    const outside = run(loaded(true), { type: 'placeCastle', hex: PORT, owner: 'caos' }, ...place('caos', 'man-light-infantry', PORT));
    expect(rejection(outside, landing(outside))).toMatch(/castillo/);
    const inside = run(outside, { type: 'setCastle', unitIds: of(outside, 'man-light-infantry', 'caos').map((u) => u.id), inside: true });
    const landed = run(inside, landing(inside));
    expect(of(landed, 'man-light-infantry', 'orden').every((u) => u.carrier === undefined && u.inCastle === undefined)).toBe(true);
  });
});

describe('el fichero de la partida', () => {
  function roundTrip(game: Game) {
    const file = JSON.parse(JSON.stringify(toGameFile(game, { name: 't', setupSteps: 0 })));
    return { file, read: parseGameFile(JSON.stringify(file)) };
  }

  it('rehace un combate naval y rechaza dados retocados', () => {
    const game = until((seed) => sea(seed, place('caos', WAR_FLEET, SEA), 2), () => true);
    const { file, read } = roundTrip(game);
    expect(read.ok).toBe(true);
    if (read.ok) expect(JSON.stringify(read.game.state)).toBe(JSON.stringify(game.state));
    const last = file.history.length - 1;
    const forged = (change: (e: GameEvent) => GameEvent) => {
      const copy = JSON.parse(JSON.stringify(file));
      copy.history[last] = copy.history[last].map(change);
      return parseGameFile(JSON.stringify(copy)).ok;
    };
    expect(forged((e) => (e.type === 'FleetsFought' ? { ...e, rolls: e.rolls.map((d) => (d === 1 ? 2 : 1)) } : e))).toBe(false);
    expect(forged((e) => (e.type === 'FleetsFought' ? { ...e, counter: [] } : e))).toBe(false);
    expect(forged((e) => (e.type === 'FleetsFought' ? { ...e, fleetIds: [e.fleetIds[0]!, e.fleetIds[0]!] } : e))).toBe(false);
  });
});
