import { describe, expect, it } from 'vitest';
import {
  castleController,
  castleEntryProblem,
  cityDefenders,
  cityDefenseStrength,
  cityDefenseUnits,
  legendAt,
} from '../src/cities.ts';
import type { Command } from '../src/events.ts';
import { parseGameFile, toGameFile } from '../src/file.ts';
import { createGame, dispatch, type Game } from '../src/game.ts';
import { MONSTERS } from '../src/legends.ts';
import { placeById } from '../src/places.ts';
import { unitType } from '../src/units.ts';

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

const DELVOR = placeById('delvor').hex;
const STABERSTAR = placeById('staberstar');

const players: Command[] = [
  { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' },
  { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
];

/** Orden con castillo en Delvor y un ejército de seis fichas de combate, un Lord y una flota. */
function castleTable(): Game {
  return run(
    createGame('castillo'),
    ...players,
    { type: 'placeCastle', hex: DELVOR, owner: 'orden' },
    ...Array.from({ length: 6 }, (): Command => ({ type: 'placeUnit', owner: 'orden', kind: 'man-light-infantry', hex: DELVOR })),
    { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: DELVOR },
    { type: 'placeUnit', owner: 'orden', kind: 'transport-fleet', hex: DELVOR },
  );
}

const unitsOf = (game: Game, kind: string) => Object.values(game.state.units).filter((u) => u.kind === kind);

describe('dentro del castillo (regla 9)', () => {
  it('caben cinco fichas de combate; los líderes entran aparte', () => {
    const game = castleTable();
    const infantry = unitsOf(game, 'man-light-infantry').map((u) => u.id);
    const lord = unitsOf(game, 'lord')[0]!.id;
    expect(rejection(game, { type: 'setCastle', unitIds: infantry, inside: true })).toMatch(/caben 5/);
    const five = run(game, { type: 'setCastle', unitIds: infantry.slice(0, 5), inside: true });
    expect(unitsOf(five, 'man-light-infantry').filter((u) => u.inCastle)).toHaveLength(5);
    expect(rejection(five, { type: 'setCastle', unitIds: [infantry[5]!], inside: true })).toMatch(/caben 5/);
    // Un líder entra aunque estén las cinco (regla 9a).
    expect(unitsOf(run(five, { type: 'setCastle', unitIds: [lord], inside: true }), 'lord')[0]!.inCastle).toBe(true);
  });

  it('una flota no cabe, y hace falta un castillo en el hex', () => {
    const game = castleTable();
    const fleet = unitsOf(game, 'transport-fleet')[0]!.id;
    expect(rejection(game, { type: 'setCastle', unitIds: [fleet], inside: true })).toMatch(/flota/);
    const away = run(game, { type: 'placeUnit', owner: 'orden', kind: 'man-light-infantry', hex: { q: 0, r: 0 } });
    expect(rejection(away, { type: 'setCastle', unitIds: [Object.keys(away.state.units).at(-1)!], inside: true })).toMatch(/No hay ningún castillo/);
  });

  it('las fichas tienen que ser de un jugador, del mismo hex y no estar ya donde se pide', () => {
    const game = run(castleTable(), { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: DELVOR });
    const ids = Object.keys(game.state.units);
    const infantry = unitsOf(game, 'man-light-infantry');
    expect(rejection(game, { type: 'setCastle', unitIds: [infantry[0]!.id, infantry.at(-1)!.id], inside: true })).toMatch(/mismo jugador/);
    expect(rejection(game, { type: 'setCastle', unitIds: [infantry[0]!.id], inside: false })).toMatch(/ya están fuera/);
    expect(rejection(game, { type: 'setCastle', unitIds: [], inside: true })).toMatch(/No hay fichas/);
    expect(rejection(game, { type: 'setCastle', unitIds: ['u999'], inside: true })).toMatch(/No hay ninguna ficha/);
    expect(ids.length).toBeGreaterThan(0);
  });

  it('lo controla quien tiene fichas dentro, y otro jugador no entra (regla 9c)', () => {
    let game = castleTable();
    const castle = Object.values(game.state.castles)[0]!;
    expect(castleController(game.state, castle)).toBe('orden');
    game = run(game, { type: 'setCastle', unitIds: [unitsOf(game, 'man-light-infantry')[0]!.id], inside: true });
    expect(castleEntryProblem(game.state, DELVOR, 'caos', 'man-light-infantry')).toMatch(/otro jugador/);
    expect(castleEntryProblem(game.state, DELVOR, 'orden', 'man-light-infantry')).toBeNull();
    expect(castleEntryProblem(game.state, DELVOR, null, 'man-light-infantry')).toMatch(/Solo las fichas de un jugador/);
  });

  it('quien se mueve sale del castillo', () => {
    let game = castleTable();
    const id = unitsOf(game, 'man-light-infantry')[0]!.id;
    game = run(game, { type: 'setCastle', unitIds: [id], inside: true });
    expect(game.state.units[id]!.inCastle).toBe(true);
    game = run(game, { type: 'moveUnits', unitIds: [id], to: { q: DELVOR.q + 1, r: DELVOR.r } });
    expect(game.state.units[id]!.inCastle).toBeUndefined();
    game = run(game, { type: 'moveUnits', unitIds: [id], to: DELVOR });
    expect(game.state.units[id]!.inCastle).toBeUndefined();
    game = run(game, { type: 'setCastle', unitIds: [id], inside: true }, { type: 'setCastle', unitIds: [id], inside: false });
    expect(game.state.units[id]!.inCastle).toBeUndefined();
  });

  it('las tropas contratadas entran en el castillo si caben (regla 13b)', () => {
    let game = run(castleTable(), { type: 'adjustGold', playerId: 'orden', amount: 100 }, { type: 'setControl', places: [{ hex: DELVOR, owner: 'orden' }] });
    game = run(game, { type: 'hireUnits', playerId: 'orden', kind: 'man-light-infantry', hex: DELVOR, count: 5, inCastle: true });
    expect(Object.values(game.state.units).filter((u) => u.inCastle && u.hiredTurn === 1)).toHaveLength(5);
    expect(rejection(game, { type: 'hireUnits', playerId: 'orden', kind: 'man-light-infantry', hex: DELVOR, inCastle: true })).toMatch(/caben 5/);
    // Fuera sí se puede.
    expect(() => run(game, { type: 'hireUnits', playerId: 'orden', kind: 'man-light-infantry', hex: DELVOR })).not.toThrow();
  });
});

describe('defensas de ciudad (regla 10a)', () => {
  it('la fuerza es el dado por el valor de la ciudad: ejemplo con valor 5 y un 6', () => {
    expect(cityDefenseStrength(6, { value: 5 })).toBe(30);
  });

  it('se forman con las fichas mayores: ejemplos de las reglas 10a.1 y 10a.2', () => {
    const count = (strength: number) => {
      const units = cityDefenseUnits(strength);
      return [units.filter((u) => u === 'city-defense-4').length, units.filter((u) => u === 'city-defense-2').length, units.filter((u) => u === 'city-defense-1').length];
    };
    expect(count(30)).toEqual([7, 1, 0]);
    expect(count(12)).toEqual([3, 0, 0]);
    expect(count(15)).toEqual([3, 1, 1]);
    expect(count(25)).toEqual([6, 0, 1]);
    expect(count(10)).toEqual([2, 1, 0]);
    expect(count(0)).toEqual([0, 0, 0]);
    for (let s = 0; s <= 48; s++) {
      expect(cityDefenseUnits(s).reduce((n, kind) => n + unitType(kind)!.defense, 0)).toBe(s);
    }
  });
});

describe('atacar una ciudad con leyenda (reglas 10 y 22)', () => {
  const spots = [STABERSTAR.hex];

  /** Una partida con las leyendas repartidas hasta que la de Staberstar cumple la condición. */
  function withLegend(ok: (counter: { kind: string; monster?: string }) => boolean): Game {
    for (let i = 0; i < 2000; i++) {
      const game = run(createGame(`ciudad-${i}`), ...players, { type: 'setUpLegends', deals: [{ playerId: 'orden', cities: 4 }, { playerId: 'caos', cities: 4 }], spots });
      const legend = legendAt(game.state, STABERSTAR.hex);
      if (legend && ok(legend.counter as { kind: string; monster?: string })) return game;
    }
    throw new Error('Ninguna semilla dio esa leyenda');
  }

  const isLeaderMonster = (c: { kind: string; monster?: string }) => c.kind === 'monster' && MONSTERS[c.monster as keyof typeof MONSTERS].leader === true;
  const isPlainMonster = (c: { kind: string; monster?: string }) => c.kind === 'monster' && !MONSTERS[c.monster as keyof typeof MONSTERS].leader;

  it('tira las defensas, descubre la leyenda y las pone en la ciudad', () => {
    const game = withLegend((c) => c.kind === 'blank');
    const attacked = run(game, { type: 'attackCity', hex: STABERSTAR.hex, attacker: 'orden' });
    const events = attacked.history.at(-1)!;
    const first = events[0]!;
    expect(first.type).toBe('CityAttacked');
    if (first.type !== 'CityAttacked') return;
    expect(first.strength).toBe(first.die * STABERSTAR.value);
    expect(events[1]!.type).toBe('LegendRevealed');
    const defenders = cityDefenders(attacked.state, STABERSTAR.hex);
    expect(defenders.every((u) => u.owner === null)).toBe(true);
    expect(defenders.reduce((n, u) => n + unitType(u.kind)!.defense, 0)).toBe(first.strength);
    expect(legendAt(attacked.state, STABERSTAR.hex)!.revealed).toBe(true);
    expect(attacked.state.rng).toEqual(first.rng);
  });

  it('solo una vez, y solo en una ciudad con leyenda', () => {
    const game = withLegend((c) => c.kind === 'blank');
    const attacked = run(game, { type: 'attackCity', hex: STABERSTAR.hex, attacker: 'orden' });
    expect(rejection(attacked, { type: 'attackCity', hex: STABERSTAR.hex, attacker: 'orden' })).toMatch(/ya han aparecido/);
    expect(rejection(game, { type: 'attackCity', hex: placeById('delvor').hex, attacker: 'orden' })).toMatch(/no guarda ninguna leyenda/);
    expect(rejection(game, { type: 'attackCity', hex: placeById('pueblo-c').hex, attacker: 'orden' })).toMatch(/Solo una ciudad/);
    expect(rejection(game, { type: 'attackCity', hex: STABERSTAR.hex, attacker: 'nadie' })).toMatch(/No hay ningún jugador/);
  });

  it('un monstruo aparece como una ficha con su fuerza, y se queda en la ciudad', () => {
    const game = withLegend(isPlainMonster);
    const attacked = run(game, { type: 'attackCity', hex: STABERSTAR.hex, attacker: 'orden' });
    const legend = legendAt(attacked.state, STABERSTAR.hex)!;
    if (legend.counter.kind !== 'monster') throw new Error('no es un monstruo');
    const monster = cityDefenders(attacked.state, STABERSTAR.hex).find((u) => unitType(u.kind)!.symbol === 'monster')!;
    expect(monster.kind).toBe(`monster-${legend.counter.monster}`);
    expect(unitType(monster.kind)).toMatchObject({ attack: MONSTERS[legend.counter.monster].attack, defense: MONSTERS[legend.counter.monster].defense, move: 0 });
    expect(legend.leader).toBeUndefined();
  });

  it('un líder local tira su tipo y su nivel con dos dados (regla 22)', () => {
    const game = withLegend(isLeaderMonster);
    const attacked = run(game, { type: 'attackCity', hex: STABERSTAR.hex, attacker: 'caos' });
    const first = attacked.history.at(-1)![0]!;
    if (first.type !== 'CityAttacked') throw new Error('falta el ataque');
    expect(first.leader).toBeDefined();
    const [kindRoll, levelRoll] = first.leader!.rolls;
    expect(first.leader!.kind).toBe(kindRoll <= 3 ? 'lord' : 'wizard');
    expect(first.leader!.level).toBe(levelRoll);
    expect(legendAt(attacked.state, STABERSTAR.hex)!.leader).toEqual({ kind: first.leader!.kind, level: first.leader!.level });
  });

  it('conquistar: al acabar en una ciudad ya sin leyenda ni enemigos, pasa a ser del que llega', () => {
    const game = withLegend((c) => c.kind === 'blank');
    const next = { q: STABERSTAR.hex.q + 1, r: STABERSTAR.hex.r };
    let table = run(game, { type: 'placeUnit', owner: 'orden', kind: 'man-heavy-infantry', hex: next }, { type: 'attackCity', hex: STABERSTAR.hex, attacker: 'orden' });
    const id = Object.values(table.state.units).find((u) => u.owner === 'orden')!.id;

    // Con la leyenda en el hex y las defensas dentro, no pasa nada: no está conquistada.
    expect(table.state.control).toEqual({});
    table = run(table, { type: 'rollRound', attacker: 'orden', attackerIds: [id], defenderIds: cityDefenders(table.state, STABERSTAR.hex).map((u) => u.id), round: 1 });
    table = run(table, { type: 'removeUnits', unitIds: cityDefenders(table.state, STABERSTAR.hex).map((u) => u.id) });
    const early = run(table, { type: 'moveUnits', unitIds: [id], to: STABERSTAR.hex, reason: 'advance' });
    expect(early.state.control).toEqual({});

    // Resuelta la leyenda, sí.
    const conquered = run(table, { type: 'removeLegend', legendId: legendAt(table.state, STABERSTAR.hex)!.id }, { type: 'moveUnits', unitIds: [id], to: STABERSTAR.hex, reason: 'advance' });
    expect(conquered.history.at(-1)!.map((e) => e.type)).toEqual(['UnitMoved', 'PlaceControlled']);
    expect(Object.values(conquered.state.control)).toEqual(['orden']);
    // Otra vez en la misma ciudad no repite el cambio.
    const out = run(conquered, { type: 'moveUnits', unitIds: [id], to: next }, { type: 'moveUnits', unitIds: [id], to: STABERSTAR.hex });
    expect(out.history.at(-1)!.map((e) => e.type)).toEqual(['UnitMoved']);
  });

  it('un pueblo cambia de manos al llegar con fichas', () => {
    const village = placeById('pueblo-c').hex;
    const game = run(createGame('pueblo'), ...players, { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: { q: village.q + 1, r: village.r } }, { type: 'setControl', places: [{ hex: village, owner: 'orden' }] });
    const moved = run(game, { type: 'moveUnits', unitIds: ['u1'], to: village });
    expect(moved.state.control[`${village.q},${village.r}`]).toBe('caos');
  });
});

describe('fichero de partida con ciudades', () => {
  function played(): Game {
    for (let i = 0; i < 2000; i++) {
      const game = run(createGame(`fichero-${i}`), ...players, { type: 'setUpLegends', deals: [{ playerId: 'orden', cities: 4 }, { playerId: 'caos', cities: 4 }], spots: [STABERSTAR.hex] });
      const legend = legendAt(game.state, STABERSTAR.hex);
      if (legend?.counter.kind !== 'monster' || !MONSTERS[legend.counter.monster].leader) continue;
      return run(
        game,
        { type: 'placeCastle', hex: DELVOR, owner: 'orden' },
        { type: 'placeUnit', owner: 'orden', kind: 'man-light-infantry', hex: DELVOR },
        { type: 'setCastle', unitIds: [`u${Object.keys(game.state.units).length + 1}`], inside: true },
        { type: 'attackCity', hex: STABERSTAR.hex, attacker: 'orden' },
      );
    }
    throw new Error('Ninguna semilla dio un líder local');
  }

  it('guarda y lee el castillo y el ataque, y rehace el mismo estado', () => {
    const game = played();
    const read = parseGameFile(JSON.stringify(toGameFile(game, { name: 'ciudades', setupSteps: 0 })));
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.game.state).toEqual(game.state);
  });

  const tampered = (change: (event: any) => void): string => {
    const file = JSON.parse(JSON.stringify(toGameFile(played(), { name: 'ciudades', setupSteps: 0 })));
    change(file.history.flat().find((e: any) => e.type === 'CityAttacked'));
    return JSON.stringify(file);
  };

  it('rechaza una defensa o un líder local retocados', () => {
    expect(parseGameFile(tampered((e) => (e.die = e.die === 6 ? 1 : e.die + 1)))).toMatchObject({ ok: false });
    expect(parseGameFile(tampered((e) => (e.strength += 4)))).toMatchObject({ ok: false });
    expect(parseGameFile(tampered((e) => (e.leader.level = e.leader.level === 6 ? 1 : e.leader.level + 1)))).toMatchObject({ ok: false });
    expect(parseGameFile(tampered((e) => delete e.leader))).toMatchObject({ ok: false });
  });

  it('rechaza una ficha metida en un castillo que no existe', () => {
    const file = JSON.parse(JSON.stringify(toGameFile(played(), { name: 'ciudades', setupSteps: 0 })));
    file.history.push([{ type: 'UnitPlaced', unitId: 'u99', owner: 'orden', kind: 'man-light-infantry', hex: { q: 0, r: 0 }, inCastle: true }]);
    expect(parseGameFile(JSON.stringify(file))).toMatchObject({ ok: false, error: expect.stringContaining('castillo') });
  });
});
