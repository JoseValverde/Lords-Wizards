import { describe, expect, it } from 'vitest';
import terrainJson from '../../../data/map/terrain.json';
import type { Command } from '../src/events.ts';
import { createGame, dispatch, replay, type Game } from '../src/game.ts';
import { fromOffset, hexKey, type Hex } from '../src/hex.ts';
import { unitType } from '../src/units.ts';
import {
  mapTerrainFromFile,
  moveCosts,
  moveMode,
  movePoints,
  reachableHexes,
  stackReach,
  type MapTerrain,
  type MoveMode,
  type TerrainFile,
} from '../src/movement.ts';

const C = (col: number, row: number): Hex => fromOffset({ col, row }, 'odd-q');
const LEGEND = { c: 'clear', w: 'woods', d: 'desert', m: 'mountain', s: 'swamp', S: 'sea', L: 'lake' };

/** Un mapa pequeño de 7 × 7, todo claro salvo lo que se cambie. */
function makeMap(
  rows: string[] = Array(7).fill('ccccccc'),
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

const reach = (map: MapTerrain, from: Hex, mp: number, mode: MoveMode = 'land', blocked: Hex[] = []) =>
  reachableHexes(from, { map, mode, mp, blocked: (h) => blocked.some((b) => hexKey(b) === hexKey(h)) });

const costTo = (r: ReturnType<typeof reach>, h: Hex) => r.get(hexKey(h))?.cost;

describe('alcance por tierra', () => {
  it('en claro, cada hex cuesta 1 MP', () => {
    const r = reach(makeMap(), C(3, 3), 3);
    expect(costTo(r, C(3, 3))).toBe(0);
    expect(costTo(r, C(3, 2))).toBe(1);
    expect(costTo(r, C(3, 0))).toBe(3);
    expect(r.has(hexKey(C(3, 0)))).toBe(true);
    expect(r.get(hexKey(C(0, 0)))).toBeUndefined();
  });

  it('el bosque cuesta 2 y la montaña 3', () => {
    const rows = ['ccccccc', 'ccccccc', 'cccwccc', 'ccccccc', 'ccccccc', 'cccmccc', 'ccccccc'];
    const r = reach(makeMap(rows), C(3, 3), 4);
    expect(costTo(r, C(3, 2))).toBe(2);
    // Un hex de claro y luego la montaña.
    expect(costTo(r, C(3, 5))).toBe(4);
  });

  it('por carretera cada hex cuesta medio MP, y solo si se viene por ella', () => {
    const roads = [
      [3, 3, 3, 2],
      [3, 2, 3, 1],
      [3, 1, 3, 0],
    ];
    const r = reach(makeMap(undefined, { roads }), C(3, 3), 3);
    expect(costTo(r, C(3, 0))).toBe(1.5);
    // Al lado de la carretera, el terreno de siempre.
    expect(costTo(r, C(2, 0))).toBe(2.5);
  });

  it('cruzar un río cuesta 2 MP más, y nada si hay puente', () => {
    const river = { rivers: [[3, 3, 3, 2]] };
    expect(costTo(reach(makeMap(undefined, river), C(3, 3), 3), C(3, 2))).toBe(2);
    expect(costTo(reach(makeMap(undefined, { ...river, roads: [[3, 3, 3, 2]] }), C(3, 3), 3), C(3, 2))).toBe(0.5);
  });

  it('un acantilado corta el paso entre dos costas, salvo que haya carretera', () => {
    const coast: [number, number][] = [
      [3, 3],
      [3, 2],
    ];
    const cliff = makeMap(undefined, { cliffs: [[3, 3, 3, 2]] }, { coast });
    // Rodeando por (2, 3) son 2 MP.
    expect(costTo(reach(cliff, C(3, 3), 3), C(3, 2))).toBe(2);
    const withRoad = makeMap(undefined, { cliffs: [[3, 3, 3, 2]], roads: [[3, 3, 3, 2]] }, { coast });
    expect(costTo(reach(withRoad, C(3, 3), 3), C(3, 2))).toBe(0.5);
  });

  it('no se entra en el agua ni en hexes con fichas enemigas', () => {
    const rows = ['ccccccc', 'ccccccc', 'SSSSSSS', 'ccccccc', 'ccccccc', 'ccccccc', 'ccccccc'];
    const r = reach(makeMap(rows), C(3, 3), 6, 'land', [C(3, 4)]);
    expect(r.has(hexKey(C(3, 1)))).toBe(false);
    expect(r.has(hexKey(C(3, 4)))).toBe(false);
    // Rodea a la ficha enemiga: (3, 5) queda a 3 MP.
    expect(costTo(r, C(3, 5))).toBe(3);
  });

  it('regla 7b.5: siempre se puede mover un hex, aunque no lleguen los MP', () => {
    const rows = ['ccccccc', 'ccccccc', 'cccmccc', 'ccccccc', 'ccccccc', 'ccccccc', 'ccccccc'];
    // Directo, río y montaña son 5 MP; rodeando por (2, 3), 4. Con 3 MP no llega por ningún lado.
    const r = reach(makeMap(rows, { rivers: [[3, 3, 3, 2]] }), C(3, 3), 3);
    expect(r.get(hexKey(C(3, 2)))).toEqual({ cost: 3, onlyHex: true });
  });

  it('las ciudades cuestan medio MP vengas de donde vengas', () => {
    const r = reach(makeMap(undefined, {}, { cities: [[3, 2]] }), C(3, 3), 3);
    expect(costTo(r, C(3, 2))).toBe(0.5);
  });
});

describe('pantanos', () => {
  const rows = ['ccccccc', 'ccccccc', 'cccsccc', 'ccccccc', 'ccccccc', 'ccccccc', 'ccccccc'];

  it('la infantería paga 3 MP por entrar', () => {
    expect(costTo(reach(makeMap(rows), C(3, 3), 3), C(3, 2))).toBe(3);
  });

  it('la caballería no entra, ni siquiera con la regla 7b.5', () => {
    const r = reach(makeMap(rows), C(3, 3), 10, 'cavalry');
    expect(r.has(hexKey(C(3, 2)))).toBe(false);
    // Rodea el pantano: (3, 1) queda a 3 MP, por (2, 3) y (2, 2).
    expect(costTo(r, C(3, 1))).toBe(3);
  });

  it('los líderes no cuentan como caballería', () => {
    expect(moveMode(unitType('lord')!)).toBe('land');
    expect(moveMode(unitType('man-heavy-horse')!)).toBe('cavalry');
    expect(moveMode(unitType('elf-light-horse')!)).toBe('cavalry');
  });
});

describe('alcance por aire y por agua', () => {
  const rows = ['ccccccc', 'ccccccc', 'SSSSSSS', 'SSSSSSS', 'ccccccc', 'ccccccc', 'ccccccc'];

  it('las fichas aéreas pagan 1 por hex y cruzan el agua, pero no acaban en ella', () => {
    const r = reach(makeMap(rows), C(3, 5), 4, 'air');
    expect(costTo(r, C(3, 1))).toBe(4);
    expect(r.has(hexKey(C(3, 3)))).toBe(false);
  });

  it('las flotas solo van por agua y costa', () => {
    const map = makeMap(rows, {}, { coast: [[3, 4]] });
    const r = reach(map, C(3, 3), 16, 'sea');
    expect(r.has(hexKey(C(0, 2)))).toBe(true);
    expect(r.has(hexKey(C(3, 4)))).toBe(true);
    expect(r.has(hexKey(C(3, 5)))).toBe(false);
  });
});

function run(game: Game, ...commands: Command[]): Game {
  return commands.reduce((g, command) => {
    const result = dispatch(g, command);
    if (!result.ok) throw new Error(`${command.type}: ${result.error}`);
    return result.game;
  }, game);
}

describe('alcance de una pila en el turno', () => {
  const map = makeMap();
  const setup = () =>
    run(
      createGame('alcance'),
      { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' },
      { type: 'placeUnit', owner: 'orden', kind: 'man-light-infantry', hex: C(3, 3) },
      { type: 'placeUnit', owner: 'orden', kind: 'man-light-horse', hex: C(3, 3) },
    );
  /** Mueve unas fichas pagando lo que dice el mapa, como hace la mesa. */
  const step = (game: Game, unitIds: string[], to: Hex): Game => {
    const mp = moveCosts(game.state, map, unitIds, to);
    if (!mp) throw new Error('No llegan');
    return run(game, { type: 'moveUnits', unitIds, to, mp });
  };

  it('cada paso gasta MP y el alcance sale de donde está la ficha con lo que le queda', () => {
    const game = setup();
    const [infantry] = Object.keys(game.state.units);
    const moved = step(game, [infantry!], C(3, 1));
    expect(movePoints(moved.state.units[infantry!]!)).toEqual({ move: 3, spent: 2, left: 1 });
    const reach = stackReach(moved.state, map, [infantry!])!;
    expect(reach.left).toBe(1);
    expect(reach.hexes.has(hexKey(C(3, 0)))).toBe(true);
    // Volver al hex de salida cuesta 2: ya no llega.
    expect(reach.hexes.has(hexKey(C(3, 3)))).toBe(false);
    expect(moveCosts(moved.state, map, [infantry!], C(3, 3))).toBeNull();
  });

  it('sin MP, la ficha se queda donde está, y la regla 7b.5 ya no vale', () => {
    const game = setup();
    const [infantry] = Object.keys(game.state.units);
    const spent = step(game, [infantry!], C(3, 0));
    const reach = stackReach(spent.state, map, [infantry!])!;
    expect([...reach.hexes.keys()]).toEqual([hexKey(C(3, 0))]);
  });

  it('al pasar el turno vuelven todos los MP', () => {
    const game = setup();
    const [infantry] = Object.keys(game.state.units);
    const next = run(step(game, [infantry!], C(3, 0)), { type: 'advanceTurn' });
    expect(movePoints(next.state.units[infantry!]!).left).toBe(3);
  });

  it('una pila llega donde llega su ficha más justa', () => {
    const game = setup();
    const [infantry, horse] = Object.keys(game.state.units);
    const both = stackReach(game.state, map, [infantry!, horse!])!;
    const alone = stackReach(game.state, map, [horse!])!;
    expect(both.mp).toBe(3);
    expect(both.hexes.size).toBeLessThan(alone.hexes.size);
    expect(both.hexes.has(hexKey(C(3, 0)))).toBe(true);
  });

  it('dos grupos que se juntan conservan cada uno sus MP', () => {
    const game = setup();
    const [infantry, horse] = Object.keys(game.state.units);
    // La caballería va por delante y gasta 2; la infantería la alcanza gastando 2 también.
    const joined = step(step(game, [horse!], C(3, 1)), [infantry!], C(3, 1));
    expect(movePoints(joined.state.units[horse!]!).left).toBe(8);
    expect(movePoints(joined.state.units[infantry!]!).left).toBe(1);
    // Juntas solo avanzan un hex más; la caballería sola, ocho.
    expect(stackReach(joined.state, map, [infantry!, horse!])!.left).toBe(1);
    expect(moveCosts(joined.state, map, [infantry!, horse!], C(3, 0))).toEqual([1, 1]);
    expect(stackReach(joined.state, map, [horse!])!.left).toBe(8);
  });

  it('la regla 7b.5 gasta todo el movimiento', () => {
    const rows = ['ccccccc', 'ccccccc', 'cccmccc', 'ccccccc', 'ccccccc', 'ccccccc', 'ccccccc'];
    const hard = makeMap(rows, { rivers: [[3, 3, 3, 2], [2, 3, 3, 2], [4, 3, 3, 2]] });
    const game = setup();
    const [infantry] = Object.keys(game.state.units);
    expect(moveCosts(game.state, hard, [infantry!], C(3, 2))).toEqual([3]);
  });

  it('no se puede gastar más movimiento del que queda', () => {
    const game = setup();
    const [infantry] = Object.keys(game.state.units);
    const tired = step(game, [infantry!], C(3, 1));
    const result = dispatch(tired, { type: 'moveUnits', unitIds: [infantry!], to: C(3, 0), mp: [2] });
    expect(result.ok).toBe(false);
    // Tampoco reproduciendo un historial retocado.
    const forged = [...tired.history, [{ type: 'UnitMoved' as const, unitId: infantry!, to: C(3, 0), mp: 2 }]];
    expect(() => replay(forged)).toThrow(/Movimiento de más/);
  });

  it('el fichero guarda los MP de cada paso', () => {
    const game = setup();
    const [infantry] = Object.keys(game.state.units);
    const moved = step(game, [infantry!], C(3, 2));
    expect(moved.history.at(-1)).toEqual([{ type: 'UnitMoved', unitId: infantry, to: C(3, 2), mp: 1 }]);
  });
});

describe('el mapa del juego', () => {
  const map = mapTerrainFromFile(terrainJson as unknown as TerrainFile, 'odd-q');

  it('tiene el terreno de los sitios conocidos', () => {
    expect(map.terrainAt(C(8, 1))).toBe('city'); // Lavidian
    expect(map.terrainAt(C(0, 0))).toBe('sea');
    expect(map.terrainAt(C(10, 4))).toBe('mountain');
    expect(map.terrainAt(C(15, 4))).toBe('woods');
    expect(map.terrainAt(C(23, 10))).toBe('desert');
  });

  it('una 4-3-3 sale de Lavidian por la carretera del sur hasta el sexto hex', () => {
    const r = reach(map, C(8, 1), 3);
    expect(costTo(r, C(8, 7))).toBe(3);
    // Fuera de la carretera, en claro, solo tres hexes.
    expect(r.has(hexKey(C(5, 1)))).toBe(true);
    expect(r.has(hexKey(C(4, 1)))).toBe(false);
  });
});
