import { describe, expect, it } from 'vitest';
import { battleOdds, canTryWithdraw, lossesFor, possibleAttackerPlayers, possibleAttackers, retreatHexes, withdrawSucceeds } from '../src/battle.ts';
import type { Command } from '../src/events.ts';
import { createGame, dispatch, type Game } from '../src/game.ts';
import { fromOffset, hexKey, type Hex } from '../src/hex.ts';
import { mapTerrainFromFile, movePoints, type MapTerrain, type TerrainFile } from '../src/movement.ts';

const C = (col: number, row: number): Hex => fromOffset({ col, row }, 'odd-q');
const LEGEND = { c: 'clear', w: 'woods', d: 'desert', m: 'mountain', s: 'swamp', S: 'sea', L: 'lake' };
const CLEAR = Array(7).fill('ccccccc');

function makeMap(
  rows: string[] = CLEAR,
  sides: Partial<Record<'rivers' | 'roads' | 'trails' | 'cliffs', number[][]>> = {},
  extra: { coast?: [number, number][]; cities?: [number, number][] } = {},
): MapTerrain {
  const file: TerrainFile = {
    version: 1,
    legend: LEGEND,
    rows,
    cities: extra.cities ?? [],
    coast: extra.coast ?? [],
    rivers: sides.rivers ?? [],
    roads: sides.roads ?? [],
    trails: sides.trails ?? [],
    cliffs: sides.cliffs ?? [],
  };
  return mapTerrainFromFile(file, 'odd-q');
}

function run(game: Game, ...commands: Command[]): Game {
  return commands.reduce((g, command) => {
    const result = dispatch(g, command);
    if (!result.ok) throw new Error(`${command.type}: ${result.error}`);
    return result.game;
  }, game);
}

/** Orden ataca desde (3, 4) y otros hexes; Caos defiende en (3, 3). */
function table(units: { owner: 'orden' | 'caos' | null; kind: string; at: Hex }[], extra: Command[] = []): Game {
  return run(
    createGame('batalla'),
    { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' },
    { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
    ...units.map((u): Command => ({ type: 'placeUnit', owner: u.owner, kind: u.kind, hex: u.at })),
    ...extra,
  );
}

const ids = (game: Game, owner: string) =>
  Object.values(game.state.units)
    .filter((u) => u.owner === owner)
    .map((u) => u.id);

const DEFENDER = C(3, 3);
const SOUTH = C(3, 4);
const times = <T>(n: number, x: T): T[] => Array(n).fill(x);

describe('fuerzas y columna', () => {
  it('8g: el duelo de Wizards desplaza la columna a favor de quien lo gana', () => {
    // 12 contra 8: columna "1 a 7".
    const game = table([
      ...times(3, { owner: 'orden' as const, kind: 'man-light-infantry', at: SOUTH }),
      ...times(2, { owner: 'caos' as const, kind: 'man-medium-horse', at: DEFENDER }),
    ]);
    const odds = (leaderShift = 0) => battleOdds(game.state, makeMap(), ids(game, 'orden'), DEFENDER, { leaderShift });
    expect(odds().columnLabel).toBe('1 a 7');
    expect(odds(1).columnLabel).toBe('8 a 15');
    expect(odds(-1).columnLabel).toBe('0');
    expect(odds(-2).columnLabel).toBe('−7 a −1');
    expect(odds(4).columnLabel).toBe('34 a 42');
    expect(odds(-1).reasons.some((r) => /Duelo de Wizards.*izquierda/.test(r))).toBe(true);
    expect(odds(2).reasons.some((r) => /derecha, a favor del atacante/.test(r))).toBe(true);
    expect(odds(0).reasons.some((r) => /Duelo de Wizards/.test(r))).toBe(false);
  });

  it('8c: suma todo el ataque contra toda la defensa', () => {
    // 18 contra 13: columna "1 a 7".
    const game = table([
      ...times(2, { owner: 'orden' as const, kind: 'man-heavy-horse', at: SOUTH }), // 7 + 7
      { owner: 'orden', kind: 'man-light-infantry', at: C(2, 4) }, // 4
      { owner: 'caos', kind: 'man-heavy-infantry', at: DEFENDER }, // 4
      { owner: 'caos', kind: 'troll', at: DEFENDER }, // 6
      { owner: 'caos', kind: 'man-light-infantry', at: DEFENDER }, // 3
    ]);
    const odds = battleOdds(game.state, makeMap(), ids(game, 'orden'), DEFENDER);
    expect([odds.attack, odds.defense, odds.columnLabel]).toEqual([18, 13, '1 a 7']);
    expect(odds.problems).toEqual([]);
  });

  it('8e: una 5-4-3 contra una 4-3-3 en montaña usa la columna "0"', () => {
    const rows = ['ccccccc', 'ccccccc', 'ccccccc', 'cccmccc', 'ccccccc', 'ccccccc', 'ccccccc'];
    const game = table([
      { owner: 'orden', kind: 'man-heavy-infantry', at: SOUTH },
      { owner: 'caos', kind: 'man-light-infantry', at: DEFENDER },
    ]);
    const odds = battleOdds(game.state, makeMap(rows), ids(game, 'orden'), DEFENDER);
    expect(odds.columnLabel).toBe('0');
    expect(odds.reasons[0]).toMatch(/Montaña/);
  });

  it('8e.2: sin ventaja de río si un atacante no lo cruza, pero con la del bosque', () => {
    const rows = ['ccccccc', 'ccccccc', 'ccccccc', 'cccwccc', 'ccccccc', 'ccccccc', 'ccccccc'];
    const game = table([
      ...times(2, { owner: 'caos' as const, kind: 'man-medium-horse', at: DEFENDER }),
      ...times(2, { owner: 'orden' as const, kind: 'man-heavy-infantry', at: SOUTH }),
      { owner: 'orden', kind: 'man-bow', at: C(2, 3) },
    ]);
    const map = makeMap(rows, { rivers: [[3, 4, 3, 3]] });
    const odds = battleOdds(game.state, map, ids(game, 'orden'), DEFENDER);
    expect([odds.attack, odds.defense, odds.shift, odds.columnLabel]).toEqual([12, 8, 1, '0']);
    expect(odds.reasons.some((r) => /parte de los atacantes/.test(r))).toBe(true);
  });

  it('8e.2: si todos cruzan el río hay una columna más, aunque haya puente', () => {
    const game = table([
      { owner: 'caos', kind: 'man-light-infantry', at: DEFENDER },
      { owner: 'orden', kind: 'man-heavy-infantry', at: SOUTH },
    ]);
    const bridge = makeMap(CLEAR, { rivers: [[3, 4, 3, 3]], roads: [[3, 4, 3, 3]] });
    expect(battleOdds(game.state, bridge, ids(game, 'orden'), DEFENDER).shift).toBe(1);
  });

  it('desglose: impreso + objetos + terreno suma la fuerza, y cada ficha aporta lo suyo', () => {
    const game = table([
      ...times(3, { owner: 'caos' as const, kind: 'man-light-infantry', at: DEFENDER }),
      ...times(2, { owner: 'caos' as const, kind: 'troll', at: DEFENDER }),
      { owner: 'caos', kind: 'man-crossbow', at: DEFENDER },
      { owner: 'orden', kind: 'man-heavy-infantry', at: SOUTH },
    ]);
    const odds = battleOdds(game.state, makeMap(CLEAR, {}, { cities: [[3, 3]] }), ids(game, 'orden'), DEFENDER);
    const d = odds.breakdown.defense;
    expect([d.printed, d.items, d.terrain]).toEqual([23, 0, 6]);
    expect(d.printed + d.items + d.terrain).toBe(odds.defense);
    expect(Object.values(odds.perUnit.defense).reduce((a, b) => a + b, 0)).toBe(odds.defense);
    expect(Object.values(odds.perUnit.attack).reduce((a, b) => a + b, 0)).toBe(odds.attack);
    expect(odds.breakdown.attack).toEqual({ printed: odds.attack, items: 0 });
  });

  it('9f: en la ciudad cada ficha suma 1 y hay una columna a la izquierda', () => {
    const game = table([
      ...times(3, { owner: 'caos' as const, kind: 'man-light-infantry', at: DEFENDER }),
      ...times(2, { owner: 'caos' as const, kind: 'troll', at: DEFENDER }),
      { owner: 'caos', kind: 'man-crossbow', at: DEFENDER },
      { owner: 'orden', kind: 'man-heavy-infantry', at: SOUTH },
    ]);
    const odds = battleOdds(game.state, makeMap(CLEAR, {}, { cities: [[3, 3]] }), ids(game, 'orden'), DEFENDER);
    expect([odds.defense, odds.position, odds.shift]).toEqual([29, 'city', 1]);
  });

  it('9k: cinco 4-3-3 contra tres 4-5-2 en un castillo usan la columna "−7 a −1"', () => {
    const game = table(
      [
        ...times(3, { owner: 'caos' as const, kind: 'dwarf-light-infantry', at: DEFENDER }),
        ...times(5, { owner: 'orden' as const, kind: 'man-light-infantry', at: SOUTH }),
      ],
      [{ type: 'placeCastle', hex: DEFENDER, owner: 'caos' }],
    );
    const map = makeMap(CLEAR, {}, { cities: [[3, 3]] });
    // Fuera del castillo, en la ciudad: 18 de defensa y una columna.
    expect(battleOdds(game.state, map, ids(game, 'orden'), DEFENDER).position).toBe('city');
    const inside = run(game, { type: 'setCastle', unitIds: ids(game, 'caos'), inside: true });
    const odds = battleOdds(inside.state, map, ids(inside, 'orden'), DEFENDER);
    expect([odds.attack, odds.defense, odds.position, odds.columnLabel, odds.mixed]).toEqual([20, 18, 'castle', '−7 a −1', false]);
  });

  it('9h: con fichas dentro y fuera del castillo, el atacante elige entre la ciudad y todo el hex', () => {
    const placed = table(
      [
        ...times(2, { owner: 'caos' as const, kind: 'dwarf-light-infantry', at: DEFENDER }), // defensa 5
        ...times(2, { owner: 'caos' as const, kind: 'man-light-infantry', at: DEFENDER }), // defensa 3
        { owner: 'orden', kind: 'man-heavy-horse', at: SOUTH },
      ],
      [{ type: 'placeCastle', hex: DEFENDER, owner: 'caos' }],
    );
    const dwarves = Object.values(placed.state.units).filter((u) => u.kind === 'dwarf-light-infantry').map((u) => u.id);
    const game = run(placed, { type: 'setCastle', unitIds: dwarves, inside: true });
    const map = makeMap(CLEAR, {}, { cities: [[3, 3]] });
    const attackers = ids(game, 'orden');

    // a) Solo las dos de fuera: 3 + 3 + 2 del +1 de la ciudad, y una columna.
    const city = battleOdds(game.state, map, attackers, DEFENDER, { target: 'city' });
    expect([city.defenders.length, city.defense, city.position, city.shift, city.mixed]).toEqual([2, 8, 'city', 1, true]);
    // b) Todo el hex, por defecto: 5 + 5 + 3 + 3 + 4 del +1 del castillo, y dos columnas.
    const hex = battleOdds(game.state, map, attackers, DEFENDER);
    expect([hex.defenders.length, hex.defense, hex.position, hex.shift, hex.mixed]).toEqual([4, 20, 'castle', 2, true]);
    // Las del castillo no se retiran, y las de fuera sí.
    expect(canTryWithdraw(hex.defenders)).toBe(false);
    expect(canTryWithdraw(city.defenders)).toBe(true);
  });

  it('10e: el monstruo defiende con su fuerza impresa y sin el +1 de la ciudad; las defensas de ciudad sí lo reciben', () => {
    const game = table([
      { owner: null, kind: 'city-defense-4', at: DEFENDER },
      { owner: null, kind: 'city-defense-2', at: DEFENDER },
      { owner: null, kind: 'monster-P', at: DEFENDER }, // un dragón púrpura 9-9
      { owner: 'orden', kind: 'man-heavy-horse', at: SOUTH },
    ]);
    const odds = battleOdds(game.state, makeMap(CLEAR, {}, { cities: [[3, 3]] }), ids(game, 'orden'), DEFENDER);
    expect(odds.defense).toBe(4 + 2 + 9 + 2); // el +1 solo para las dos fichas de defensa
    expect(odds.reasons.some((r) => /monstruo/.test(r))).toBe(true);
    expect(odds.problems).toEqual([]);
  });

  it('8e.1: no se ataca a través de un acantilado', () => {
    const game = table([
      { owner: 'caos', kind: 'man-light-infantry', at: DEFENDER },
      { owner: 'orden', kind: 'man-heavy-infantry', at: SOUTH },
    ]);
    const map = makeMap(CLEAR, { cliffs: [[3, 4, 3, 3]] }, { coast: [[3, 4], [3, 3]] });
    expect(battleOdds(game.state, map, ids(game, 'orden'), DEFENDER).problems.length).toBeGreaterThan(0);
    expect(possibleAttackers(game.state, map, DEFENDER, 'orden')).toEqual([]);
  });

  it('dice quién puede atacar un hex: los vecinos de otro jugador', () => {
    const game = table([
      { owner: 'caos', kind: 'man-light-infantry', at: DEFENDER },
      { owner: 'orden', kind: 'man-heavy-infantry', at: SOUTH },
      { owner: 'orden', kind: 'man-bow', at: C(0, 0) },
    ]);
    expect(possibleAttackerPlayers(game.state, makeMap(), DEFENDER)).toEqual(['orden']);
    expect(possibleAttackers(game.state, makeMap(), DEFENDER, 'orden').map((u) => u.kind)).toEqual(['man-heavy-infantry']);
  });
});

describe('bajas y retirada', () => {
  it('8c.3: si piden más bajas de las que hay, caen todas', () => {
    expect(lossesFor({ attacker: 1, defender: 3 }, 4, 2)).toEqual({ attacker: 1, defender: 2 });
  });

  it('8c2.1: se retira con 1 o 2', () => {
    expect([1, 2, 3, 4, 5, 6].map(withdrawSucceeds)).toEqual([true, true, false, false, false, false]);
  });

  it('la retirada va de uno a tres hexes, sin agua ni enemigos', () => {
    const rows = ['ccccccc', 'ccccccc', 'ccccccc', 'ccccccc', 'ccccccc', 'ccccccc', 'SSSSSSS'];
    const game = table([
      { owner: 'caos', kind: 'man-light-infantry', at: DEFENDER },
      { owner: 'orden', kind: 'man-heavy-infantry', at: SOUTH },
    ]);
    const hexes = retreatHexes(game.state, makeMap(rows), ids(game, 'orden'));
    expect(hexes.get(hexKey(C(3, 5)))).toBe(1);
    expect(hexes.has(hexKey(C(3, 6)))).toBe(false); // mar
    expect(hexes.has(hexKey(DEFENDER))).toBe(false); // enemigo
    expect(Math.max(...hexes.values())).toBe(3);
    expect(hexes.has(hexKey(SOUTH))).toBe(false); // hay que moverse
  });

  it('las defensas de ciudad y las fichas del castillo no se retiran', () => {
    const game = table([{ owner: 'caos', kind: 'man-light-infantry', at: DEFENDER }]);
    const defenders = Object.values(game.state.units);
    expect(canTryWithdraw(defenders)).toBe(true);
    expect(canTryWithdraw([{ ...defenders[0]!, inCastle: true }])).toBe(false);
    expect(canTryWithdraw([{ ...defenders[0]!, kind: 'city-defense-4' }])).toBe(false);
    expect(canTryWithdraw([{ ...defenders[0]!, kind: 'monster-A' }])).toBe(false);
  });
});

describe('órdenes de combate', () => {
  const base = () =>
    table([
      ...times(3, { owner: 'caos' as const, kind: 'man-light-infantry', at: DEFENDER }),
      { owner: 'orden', kind: 'man-heavy-infantry', at: SOUTH },
    ]);

  it('las bajas de una ronda se quitan de una vez y se deshacen de una vez', () => {
    const game = base();
    const caos = ids(game, 'caos');
    const after = run(game, { type: 'removeUnits', unitIds: caos.slice(0, 2) });
    expect(after.history.at(-1)).toHaveLength(2);
    expect(ids(after, 'caos')).toEqual([caos[2]]);
  });

  /** La batalla ya se ha librado este turno: solo entonces se retira o se avanza. */
  const fought = () => {
    const game = base();
    return run(game, { type: 'rollRound', attacker: 'orden', attackerIds: ids(game, 'orden'), defenderIds: ids(game, 'caos'), round: 1 });
  };

  it('la retirada no gasta MP y no pasa de tres hexes', () => {
    const game = fought();
    const [orden] = ids(game, 'orden');
    const back = run(game, { type: 'moveUnits', unitIds: [orden!], to: C(3, 6), reason: 'retreat' });
    expect(movePoints(back.state.units[orden!]!).spent).toBe(0);
    expect(back.history.at(-1)).toEqual([{ type: 'UnitMoved', unitId: orden, to: C(3, 6), reason: 'retreat' }]);
    expect(dispatch(game, { type: 'moveUnits', unitIds: [orden!], to: C(0, 0), reason: 'retreat' }).ok).toBe(false);
  });

  it('tras el combate solo se avanza un hex, y sin MP', () => {
    const game = fought();
    // Sin combate este turno no se avanza ni se retira.
    const quiet = dispatch(base(), { type: 'moveUnits', unitIds: [ids(game, 'orden')[0]!], to: C(3, 5), reason: 'advance' });
    expect(quiet.ok ? '' : quiet.error).toMatch(/después de un combate/);
    const quietBack = dispatch(base(), { type: 'moveUnits', unitIds: [ids(game, 'orden')[0]!], to: C(3, 5), reason: 'retreat' });
    expect(quietBack.ok ? '' : quietBack.error).toMatch(/después de un combate/);
    const [orden] = ids(game, 'orden');
    expect(dispatch(game, { type: 'moveUnits', unitIds: [orden!], to: C(3, 6), reason: 'advance' }).ok).toBe(false);
    expect(dispatch(game, { type: 'moveUnits', unitIds: [orden!], to: C(3, 5), reason: 'advance', mp: [1] }).ok).toBe(false);
    expect(dispatch(game, { type: 'moveUnits', unitIds: [orden!], to: C(3, 5), reason: 'advance' }).ok).toBe(true);
  });
});
