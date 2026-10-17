/**
 * Hasta dónde puede llegar una ficha en su turno (regla 7).
 *
 * El terreno sale de data/map/terrain.json, que se saca del escaneo con
 * tools/extract_terrain.py. Con él se busca el camino más barato a cada hex
 * (Dijkstra), pagando lo que dice la tabla de terreno.
 */

import { fromOffset, hexKey, neighbors, type Hex, type OffsetKind } from './hex.ts';
import type { GameState, PlayerId, Unit, UnitId } from './state.ts';
import { stepCost, type MoveStep, type Terrain } from './terrain.ts';
import { unitType, type UnitType } from './units.ts';

/** El fichero data/map/terrain.json. Los lados van como [col, fila, col, fila]. */
export interface TerrainFile {
  readonly version: 1;
  readonly legend: Readonly<Record<string, string>>;
  /** Una cadena por fila del mapa, una letra por columna; "." fuera del mapa. */
  readonly rows: readonly string[];
  readonly cities: readonly (readonly [number, number])[];
  readonly coast: readonly (readonly [number, number])[];
  readonly rivers: readonly (readonly number[])[];
  readonly roads: readonly (readonly number[])[];
  readonly trails: readonly (readonly number[])[];
  readonly cliffs: readonly (readonly number[])[];
}

/** Lo que hay en el lado común de dos hexes vecinos. */
export interface HexSide {
  readonly river: boolean;
  readonly road: boolean;
  readonly trail: boolean;
  /** Zigzag negro entre dos hexes de costa (regla 7b.4). */
  readonly cliff: boolean;
}

export interface MapTerrain {
  /** Terreno del hex; null si no es del mapa. */
  readonly terrainAt: (h: Hex) => Terrain | null;
  /** Hex de tierra que toca el mar o un lago. */
  readonly isCoast: (h: Hex) => boolean;
  readonly side: (a: Hex, b: Hex) => HexSide;
}

const NO_SIDE: HexSide = { river: false, road: false, trail: false, cliff: false };

const sideKey = (a: Hex, b: Hex): string => {
  const ka = hexKey(a);
  const kb = hexKey(b);
  return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
};

export function mapTerrainFromFile(file: TerrainFile, offset: OffsetKind): MapTerrain {
  const at = (col: number, row: number) => fromOffset({ col, row }, offset);
  const terrain = new Map<string, Terrain>();
  file.rows.forEach((line, row) => {
    [...line].forEach((letter, col) => {
      const name = file.legend[letter];
      if (name) terrain.set(hexKey(at(col, row)), name as Terrain);
    });
  });
  for (const [col, row] of file.cities) terrain.set(hexKey(at(col, row)), 'city');
  const coast = new Set(file.coast.map(([col, row]) => hexKey(at(col, row))));

  const sides = new Map<string, { river: boolean; road: boolean; trail: boolean; cliff: boolean }>();
  const mark = (list: readonly (readonly number[])[], field: keyof HexSide) => {
    for (const [c1, r1, c2, r2] of list) {
      const key = sideKey(at(c1!, r1!), at(c2!, r2!));
      const side = sides.get(key) ?? { ...NO_SIDE };
      side[field] = true;
      sides.set(key, side);
    }
  };
  mark(file.rivers, 'river');
  mark(file.roads, 'road');
  mark(file.trails, 'trail');
  mark(file.cliffs, 'cliff');

  return {
    terrainAt: (h) => terrain.get(hexKey(h)) ?? null,
    isCoast: (h) => coast.has(hexKey(h)),
    side: (a, b) => sides.get(sideKey(a, b)) ?? NO_SIDE,
  };
}

const isWater = (t: Terrain | null): boolean => t === 'sea' || t === 'lake';

/**
 * Cómo se mueve una ficha: por tierra, a caballo, por aire (regla 7d) o por
 * agua (regla 7c). La caballería va por tierra pero no entra en pantanos.
 */
export type MoveMode = 'land' | 'cavalry' | 'air' | 'sea';

const HORSE_SYMBOLS: ReadonlySet<UnitType['symbol']> = new Set(['light-horse', 'medium-horse', 'heavy-horse']);

/** Caballería: ligera, media y pesada, de hombres y de elfos. Los líderes no lo son. */
export const isCavalry = (t: UnitType): boolean => HORSE_SYMBOLS.has(t.symbol);

export const moveMode = (t: UnitType): MoveMode => (t.air ? 'air' : t.symbol === 'fleet' ? 'sea' : isCavalry(t) ? 'cavalry' : 'land');

/**
 * El paso de a a su vecino b por tierra, o null si no se puede. Las
 * carreteras y caminos cuentan si unen los dos hexes; un río con carretera o
 * camino encima tiene puente (regla 7b.31). Un acantilado corta el paso entre
 * dos hexes de costa salvo que los una una carretera o un camino (regla 7b.4).
 */
export function landStep(map: MapTerrain, a: Hex, b: Hex): MoveStep | null {
  const terrain = map.terrainAt(b);
  if (terrain === null || isWater(terrain)) return null;
  const side = map.side(a, b);
  const linked = side.road || side.trail;
  if (side.cliff && !linked) return null;
  return {
    terrain,
    alongRoad: side.road,
    alongTrail: side.trail && !side.road,
    river: side.river ? (linked ? 'bridge' : 'river') : 'none',
  };
}

/** MP de un paso según cómo se mueve la ficha; null si no puede darlo. */
export function moveCost(map: MapTerrain, mode: MoveMode, a: Hex, b: Hex): number | null {
  const terrain = map.terrainAt(b);
  if (terrain === null) return null;
  if (mode === 'air') return 1;
  if (mode === 'sea') return isWater(terrain) || map.isCoast(b) ? 1 : null;
  // La tabla de terreno da el pantano solo a lo que no es caballería ("3, non-horse"),
  // y la regla de nieve (7c) da por hecho que los caballos solo pisan pantano helado.
  if (mode === 'cavalry' && terrain === 'swamp') return null;
  const step = landStep(map, a, b);
  return step ? stepCost(step) : null;
}

/** Un hex al que se llega: los MP gastados por el camino más barato. */
export interface ReachedHex {
  readonly cost: number;
  /** Solo se llega gracias a la regla 7b.5: un hex aunque no lleguen los MP. */
  readonly onlyHex: boolean;
}

export interface ReachOptions {
  readonly map: MapTerrain;
  readonly mode: MoveMode;
  readonly mp: number;
  /** Hexes en los que no se puede entrar: fichas enemigas, ciudades sin conquistar. */
  readonly blocked: (h: Hex) => boolean;
  /** Si la ficha aún no se ha movido este turno: solo entonces vale la regla 7b.5. Por defecto, sí. */
  readonly firstMove?: boolean;
}

/**
 * Hexes en los que una ficha puede acabar su movimiento, con los MP que le
 * cuesta llegar. Incluye el de salida. Las fichas aéreas no pueden acabar en
 * el agua, aunque la sobrevuelen.
 */
export function reachableHexes(start: Hex, { map, mode, mp, blocked, firstMove = true }: ReachOptions): Map<string, ReachedHex> {
  const best = new Map<string, number>([[hexKey(start), 0]]);
  const hexes = new Map<string, Hex>([[hexKey(start), start]]);
  const queue: { hex: Hex; cost: number }[] = [{ hex: start, cost: 0 }];
  while (queue.length > 0) {
    // Cola sencilla: el mapa tiene 1.760 hexes y el alcance es pequeño.
    let i = 0;
    for (let j = 1; j < queue.length; j++) if (queue[j]!.cost < queue[i]!.cost) i = j;
    const { hex, cost } = queue.splice(i, 1)[0]!;
    if (cost > (best.get(hexKey(hex)) ?? Infinity)) continue;
    for (const next of neighbors(hex)) {
      const step = moveCost(map, mode, hex, next);
      if (step === null || blocked(next)) continue;
      const total = cost + step;
      const key = hexKey(next);
      if (total <= mp && total < (best.get(key) ?? Infinity)) {
        best.set(key, total);
        hexes.set(key, next);
        queue.push({ hex: next, cost: total });
      }
    }
  }

  const result = new Map<string, ReachedHex>();
  const canStop = (h: Hex) => mode !== 'air' || !isWater(map.terrainAt(h));
  for (const [key, cost] of best) if (canStop(hexes.get(key)!)) result.set(key, { cost, onlyHex: false });
  // Regla 7b.5: siempre se puede mover un hex, aunque no lleguen los MP, si es lo único que se mueve.
  if (mp > 0 && firstMove) {
    for (const next of neighbors(start)) {
      const key = hexKey(next);
      if (result.has(key) || blocked(next) || !canStop(next)) continue;
      if (moveCost(map, mode, start, next) !== null) result.set(key, { cost: mp, onlyHex: true });
    }
  }
  return result;
}

/** Movimiento de una ficha este turno: el de su tipo, lo gastado y lo que le queda. */
export function movePoints(unit: Unit): { readonly move: number; readonly spent: number; readonly left: number } {
  const move = unitType(unit.kind)?.move ?? 0;
  return { move, spent: unit.mpSpent, left: Math.max(0, move - unit.mpSpent) };
}

/** Hexes con fichas de otro jugador o sin dueño, y ciudades con leyenda (regla 7b.61). */
export function blockedFor(state: GameState, map: MapTerrain, owner: PlayerId | null): (h: Hex) => boolean {
  const blocked = new Set<string>();
  for (const unit of Object.values(state.units)) if (unit.owner !== owner) blocked.add(hexKey(unit.hex));
  for (const legend of Object.values(state.legends)) {
    if (legend.place.at === 'hex' && map.terrainAt(legend.place.hex) === 'city') blocked.add(hexKey(legend.place.hex));
  }
  return (h) => blocked.has(hexKey(h));
}

/** Alcance de una pila: los hexes a los que llegan todas sus fichas. */
export interface StackReach {
  /** Por hex: los MP que le quedarían a la ficha más justa al llegar. */
  readonly hexes: ReadonlyMap<string, { readonly left: number; readonly onlyHex: boolean }>;
  /** Los MP que le quedan ahora a la ficha más justa de la pila. */
  readonly left: number;
  /** El movimiento de la ficha más lenta, con todos sus MP. */
  readonly mp: number;
  readonly mode: MoveMode | 'mixed';
  /** Si no es un movimiento normal sino una retirada tras el combate, que no gasta MP. */
  readonly purpose?: 'retreat';
}

/** Alcance de cada ficha desde donde está, con los MP que le quedan. */
function unitReach(state: GameState, map: MapTerrain, unit: Unit, blocked: (h: Hex) => boolean): Map<string, ReachedHex> | null {
  const type = unitType(unit.kind);
  if (!type) return null;
  const { spent, left } = movePoints(unit);
  return reachableHexes(unit.hex, { map, mode: moveMode(type), mp: left, blocked, firstMove: spent === 0 });
}

/**
 * Hasta dónde pueden llegar juntas unas fichas desde donde están, con los MP
 * que le quedan a cada una este turno: la pila llega donde llega la más
 * justa. Las fichas fuera del catálogo no limitan.
 */
export function stackReach(state: GameState, map: MapTerrain, unitIds: readonly UnitId[]): StackReach | null {
  const units = unitIds.map((id) => state.units[id]).filter((u) => u !== undefined);
  if (units.length === 0) return null;
  const blocked = blockedFor(state, map, units[0]!.owner);
  type Left = { left: number; onlyHex: boolean };
  let hexes: Map<string, Left> | null = null;
  let mp = Infinity;
  let left = Infinity;
  const modes = new Set<MoveMode>();
  for (const unit of units) {
    const reach = unitReach(state, map, unit, blocked);
    const type = unitType(unit.kind);
    if (!reach || !type) continue;
    const points = movePoints(unit);
    modes.add(moveMode(type));
    mp = Math.min(mp, points.move);
    left = Math.min(left, points.left);
    const mine = new Map<string, Left>();
    for (const [key, r] of reach) mine.set(key, { left: r.onlyHex ? 0 : points.left - r.cost, onlyHex: r.onlyHex });
    if (hexes === null) {
      hexes = mine;
    } else {
      const both = new Map<string, Left>();
      for (const [key, r] of hexes) {
        const other = mine.get(key);
        if (other) both.set(key, { left: Math.min(r.left, other.left), onlyHex: r.onlyHex || other.onlyHex });
      }
      hexes = both;
    }
  }
  if (hexes === null) return null;
  return { hexes, left: left === Infinity ? 0 : left, mp: mp === Infinity ? 0 : mp, mode: modes.size === 1 ? [...modes][0]! : 'mixed' };
}

/**
 * MP que gasta cada ficha al ir hasta `to` por el camino más barato, en el
 * orden de unitIds; null si alguna no llega. Moviendo solo un hex con la
 * regla 7b.5, la ficha gasta todo su movimiento: ya no puede seguir.
 */
export function moveCosts(state: GameState, map: MapTerrain, unitIds: readonly UnitId[], to: Hex): number[] | null {
  const units = unitIds.map((id) => state.units[id]);
  if (units.some((u) => u === undefined)) return null;
  const blocked = blockedFor(state, map, units[0]!.owner);
  const costs: number[] = [];
  for (const unit of units as Unit[]) {
    if (!unitType(unit.kind)) {
      costs.push(0);
      continue;
    }
    const reached = unitReach(state, map, unit, blocked)?.get(hexKey(to));
    if (!reached) return null;
    costs.push(reached.onlyHex ? movePoints(unit).left : reached.cost);
  }
  return costs;
}
