import { describe, expect, it } from 'vitest';
import { battleOdds, canAttackFrom, possibleAttackerPlayers, possibleAttackers } from '../src/battle.ts';
import { cityDefenseLossProblem, hexHolders, sharableHex, weakestDefenses } from '../src/cities.ts';
import { controlSuggestions } from '../src/economy.ts';
import type { Command } from '../src/events.ts';
import { createGame, dispatch, type Game } from '../src/game.ts';
import { fromOffset, hexKey, type Hex } from '../src/hex.ts';
import { blockedFor, mapTerrainFromFile, type MapTerrain, type TerrainFile } from '../src/movement.ts';
import { placeById } from '../src/places.ts';
import type { Unit } from '../src/state.ts';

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

const C = (col: number, row: number): Hex => fromOffset({ col, row }, 'odd-q');
const LEGEND = { c: 'clear', w: 'woods', d: 'desert', m: 'mountain', s: 'swamp', S: 'sea', L: 'lake' };
const map: MapTerrain = mapTerrainFromFile(
  { version: 1, legend: LEGEND, rows: Array(7).fill('ccccccc'), cities: [[3, 3]], coast: [], rivers: [], roads: [], trails: [], cliffs: [] } satisfies TerrainFile,
  'odd-q',
);
const CITY = C(3, 3);
const NEXT = C(3, 4);

const players: Command[] = [
  { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' },
  { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
  { type: 'joinPlayer', playerId: 'neutral', name: 'Neutral', alignment: 'neutral' },
];

const unitsOf = (game: Game, owner: string | null, kind?: string): Unit[] => Object.values(game.state.units).filter((u) => u.owner === owner && (kind === undefined || u.kind === kind));
const ids = (units: readonly Unit[]) => units.map((u) => u.id);
const times = <T>(n: number, x: T): T[] => Array(n).fill(x);

/** Orden con cinco fichas en el castillo de una ciudad y Caos con cuatro en la ciudad, fuera del castillo. */
function shared(extra: Command[] = []): Game {
  let game = run(
    createGame('ciudad-compartida'),
    ...players,
    { type: 'placeCastle', hex: CITY, owner: 'orden' },
    ...times(5, { type: 'placeUnit', owner: 'orden', kind: 'dwarf-light-infantry', hex: CITY } as Command),
    ...times(4, { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: CITY } as Command),
    ...extra,
  );
  game = run(game, { type: 'setCastle', unitIds: ids(unitsOf(game, 'orden')), inside: true });
  return game;
}

describe('pasar por una ciudad con fichas enemigas en el castillo (reglas 9d y 9e)', () => {
  it('con fichas enemigas solo en el castillo, se pasa y se para', () => {
    const game = shared();
    const forOrden = blockedFor(game.state, map, 'orden');
    // Caos está en la ciudad: Orden, que solo tiene el castillo, no puede entrar... pero sí si fuera al revés.
    expect(forOrden(CITY)).toBe(true);
    const onlyCastle = run(createGame('castillo-solo'), ...players, { type: 'placeCastle', hex: CITY, owner: 'orden' }, { type: 'placeUnit', owner: 'orden', kind: 'dwarf-light-infantry', hex: CITY });
    const inside = run(onlyCastle, { type: 'setCastle', unitIds: ids(unitsOf(onlyCastle, 'orden')), inside: true });
    expect(sharableHex(inside.state, CITY, 'caos')).toBe(true);
    expect(blockedFor(inside.state, map, 'caos')(CITY)).toBe(false);
    // Una sola ficha enemiga en la ciudad lo cierra (regla 9e).
    const withOne = run(inside, { type: 'placeUnit', owner: 'orden', kind: 'man-light-infantry', hex: CITY });
    expect(sharableHex(withOne.state, CITY, 'caos')).toBe(false);
    expect(blockedFor(withOne.state, map, 'caos')(CITY)).toBe(true);
    // Sin castillo, no hay hex compartido.
    const bare = run(createGame('sin-castillo'), ...players, { type: 'placeUnit', owner: 'orden', kind: 'man-light-infantry', hex: CITY });
    expect(sharableHex(bare.state, CITY, 'caos')).toBe(false);
  });

  it('quien llega a una ciudad con enemigos solo en el castillo la controla (regla 9d)', () => {
    const base = run(createGame('conquista-castillo'), ...players, { type: 'placeCastle', hex: placeById('delvor').hex, owner: 'orden' }, { type: 'placeUnit', owner: 'orden', kind: 'dwarf-light-infantry', hex: placeById('delvor').hex });
    const inside = run(base, { type: 'setCastle', unitIds: ids(unitsOf(base, 'orden')), inside: true }, { type: 'setControl', places: [{ hex: placeById('delvor').hex, owner: 'orden' }] });
    const next = { q: placeById('delvor').hex.q, r: placeById('delvor').hex.r + 1 };
    const moved = run(inside, { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: next });
    const arrived = run(moved, { type: 'moveUnits', unitIds: ids(unitsOf(moved, 'caos')), to: placeById('delvor').hex });
    expect(arrived.history.at(-1)!.map((e) => e.type)).toEqual(['UnitMoved', 'PlaceControlled']);
    expect(arrived.state.control[hexKey(placeById('delvor').hex)]).toBe('caos');
    // Y con una ficha enemiga en la ciudad, no.
    const blocked = run(inside, { type: 'placeUnit', owner: 'orden', kind: 'man-light-infantry', hex: placeById('delvor').hex }, { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: next });
    const stays = run(blocked, { type: 'moveUnits', unitIds: ids(unitsOf(blocked, 'caos')), to: placeById('delvor').hex });
    expect(stays.history.at(-1)!.map((e) => e.type)).toEqual(['UnitMoved']);
  });

  it('el control lo da quien tiene fichas en la ciudad, y si solo hay en el castillo, el dueño de estas', () => {
    const delvor = placeById('delvor').hex;
    let game = run(createGame('control'), ...players, { type: 'placeCastle', hex: delvor, owner: 'orden' }, { type: 'placeUnit', owner: 'orden', kind: 'dwarf-light-infantry', hex: delvor }, { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: delvor });
    game = run(game, { type: 'setCastle', unitIds: ids(unitsOf(game, 'orden')), inside: true });
    expect(hexHolders(game.state, delvor)).toEqual({ city: ['caos'], castle: ['orden'] });
    expect(controlSuggestions(game.state).map((c) => c.to)).toEqual(['caos']);
    const castleOnly = run(game, { type: 'removeUnits', unitIds: ids(unitsOf(game, 'caos')) });
    expect(controlSuggestions(castleOnly.state).map((c) => c.to)).toEqual(['orden']);
  });

  it('un movimiento no mezcla fichas de dos jugadores', () => {
    const game = shared();
    expect(rejection(game, { type: 'moveUnits', unitIds: [unitsOf(game, 'orden')[0]!.id, unitsOf(game, 'caos')[0]!.id], to: NEXT })).toMatch(/jugadores distintos/);
  });
});

describe('atacar dentro de la misma ciudad (regla 9f)', () => {
  it('la ciudad ataca al castillo y el castillo ataca a la ciudad', () => {
    const game = shared();
    const caos = unitsOf(game, 'caos');
    const orden = unitsOf(game, 'orden');
    expect(possibleAttackers(game.state, map, CITY, 'caos').map((u) => u.id).sort()).toEqual(ids(caos).sort());
    expect(possibleAttackers(game.state, map, CITY, 'orden').map((u) => u.id).sort()).toEqual(ids(orden).sort());
    expect(possibleAttackerPlayers(game.state, map, CITY).sort()).toEqual(['caos', 'orden']);
    expect(canAttackFrom(game.state, map, caos[0]!, CITY)).toBe(true);
    // Sin enemigos en la otra mitad no hay ataque.
    const lone = run(createGame('sola'), ...players, { type: 'placeCastle', hex: CITY, owner: 'orden' }, { type: 'placeUnit', owner: 'orden', kind: 'man-light-infantry', hex: CITY });
    expect(canAttackFrom(lone.state, map, unitsOf(lone, 'orden')[0]!, CITY)).toBe(false);
  });

  it('la ciudad ataca a todo el castillo: +1 por ficha y dos columnas a la izquierda', () => {
    const game = shared();
    const odds = battleOdds(game.state, map, ids(unitsOf(game, 'caos')), CITY);
    // El ejemplo de la regla 9f: cinco 4-5-2 en el castillo suman 25 + 5.
    expect([odds.attack, odds.defense, odds.position, odds.shift, odds.inside, odds.doughnut]).toEqual([16, 30, 'castle', 2, true, false]);
    expect(odds.defenders.map((u) => u.owner)).toEqual(times(5, 'orden'));
    expect(odds.problems).toEqual([]);
    // Se puede atacar con solo algunas fichas, pero el castillo se ataca entero.
    const few = battleOdds(game.state, map, [ids(unitsOf(game, 'caos'))[0]!], CITY);
    expect([few.attack, few.defenders.length]).toEqual([4, 5]);
  });

  it('el castillo ataca a todas las fichas de la ciudad: reciben el +1 y una columna', () => {
    const game = shared();
    const odds = battleOdds(game.state, map, ids(unitsOf(game, 'orden')), CITY);
    expect([odds.attack, odds.defense, odds.position, odds.shift, odds.inside]).toEqual([20, 16, 'city', 1, true]);
    expect(odds.defenders.every((u) => u.owner === 'caos')).toBe(true);
  });

  it('un ataque de fuera y del castillo a la vez es una rosquilla: la ciudad pierde el +1 pero no la columna (regla 9i)', () => {
    const game = run(shared(), { type: 'placeUnit', owner: 'orden', kind: 'man-heavy-infantry', hex: NEXT });
    const attackers = [...ids(unitsOf(game, 'orden', 'dwarf-light-infantry')), ...ids(unitsOf(game, 'orden', 'man-heavy-infantry'))];
    const odds = battleOdds(game.state, map, attackers, CITY);
    expect([odds.inside, odds.doughnut, odds.position]).toEqual([true, true, 'city']);
    expect([odds.defense, odds.shift]).toEqual([12, 1]);
    expect(odds.reasons.some((r) => /rosquilla/.test(r))).toBe(true);
    // Solo el castillo: sin rosquilla y con el +1.
    const castleOnly = battleOdds(game.state, map, ids(unitsOf(game, 'orden', 'dwarf-light-infantry')), CITY);
    expect([castleOnly.doughnut, castleOnly.defense]).toEqual([false, 16]);
    // Solo de fuera, contra la ciudad con el castillo de Orden atacando: se ataca al hex entero como siempre.
    const outside = battleOdds(game.state, map, ids(unitsOf(game, 'orden', 'man-heavy-infantry')), CITY);
    expect([outside.inside, outside.doughnut]).toEqual([false, false]);
  });

  it('desde dentro no se mezclan las fichas del castillo con las de la ciudad', () => {
    const game = run(shared(), { type: 'placeUnit', owner: 'orden', kind: 'man-light-infantry', hex: CITY });
    const odds = battleOdds(game.state, map, ids(unitsOf(game, 'orden')), CITY);
    expect(odds.problems.join(' ')).toMatch(/todas del castillo o todas de la ciudad/);
  });

  it('con fichas de dos jugadores enemigos en la ciudad se elige contra quién', () => {
    const game = run(shared(), { type: 'placeUnit', owner: 'neutral', kind: 'man-heavy-infantry', hex: NEXT });
    const attackers = ids(unitsOf(game, 'neutral'));
    expect(battleOdds(game.state, map, attackers, CITY, { against: 'caos' }).defenders.every((u) => u.owner === 'caos')).toBe(true);
    expect(battleOdds(game.state, map, attackers, CITY, { against: 'orden' }).defenders.every((u) => u.owner === 'orden')).toBe(true);
  });
});

describe('el orden de bajas de las defensas de ciudad (regla 10d)', () => {
  const game = run(
    createGame('defensas'),
    ...players,
    ...['city-defense-4', 'city-defense-4', 'city-defense-2', 'city-defense-1', 'city-defense-1'].map((kind): Command => ({ type: 'placeUnit', owner: null, kind, hex: CITY })),
  );
  const defenders = unitsOf(game, null);
  const pick = (...kinds: string[]) => {
    const left = [...defenders];
    return kinds.map((k) => left.splice(left.findIndex((u) => u.kind === k), 1)[0]!);
  };

  it('caen primero las más débiles', () => {
    expect(cityDefenseLossProblem(defenders, pick('city-defense-1'))).toBeNull();
    expect(cityDefenseLossProblem(defenders, pick('city-defense-1', 'city-defense-1'))).toBeNull();
    expect(cityDefenseLossProblem(defenders, pick('city-defense-1', 'city-defense-1', 'city-defense-2'))).toBeNull();
    expect(cityDefenseLossProblem(defenders, [])).toBeNull();
    // Con una defensa de 1 en pie no cae una de 2 ni una de 4.
    expect(cityDefenseLossProblem(defenders, pick('city-defense-1', 'city-defense-2'))).toMatch(/más débiles/);
    expect(cityDefenseLossProblem(defenders, pick('city-defense-4'))).toMatch(/más débiles/);
    expect(cityDefenseLossProblem(defenders, pick('city-defense-2'))).toMatch(/más débiles/);
  });

  it('weakestDefenses propone las bajas legales', () => {
    expect(weakestDefenses(defenders, 3).map((u) => u.kind)).toEqual(['city-defense-1', 'city-defense-1', 'city-defense-2']);
    expect(cityDefenseLossProblem(defenders, weakestDefenses(defenders, 4))).toBeNull();
  });
});
