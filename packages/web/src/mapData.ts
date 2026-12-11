import {
  fromOffset,
  hexCorners,
  hexKey,
  mapTerrainFromFile,
  neighbors,
  placeAt,
  TERRAIN,
  toOffset,
  type Hex,
  type HexLayout,
  type MapTerrain,
  type OffsetCoord,
  type OffsetKind,
  type PlaceKind,
  type TerrainFile,
} from '@lw/engine';
import gridJson from '../../../data/map/grid.json';
import terrainJson from '../../../data/map/terrain.json';

interface GridFile {
  /** El mapa girado y recortado: el "mundo" de la vista, en píxeles. */
  readonly image: { readonly width: number; readonly height: number };
  readonly layout: HexLayout;
  readonly offset: OffsetKind;
  readonly fit: { readonly hexRadiusPx: number };
  readonly hexes: readonly (readonly [number, number])[];
}

const grid = gridJson as unknown as GridFile;

/** Cuadrícula calibrada sobre el mapa girado (data/map/grid.json). */
export const layout: HexLayout = grid.layout;

export const offsetKind: OffsetKind = grid.offset;

export const hexRadius = grid.fit.hexRadiusPx;

export const worldSize = { width: grid.image.width, height: grid.image.height };

export const mapHexes: readonly Hex[] = grid.hexes.map(([q, r]) => ({ q, r }));

const mapHexKeys = new Set(mapHexes.map(hexKey));

export const isMapHex = (h: Hex): boolean => mapHexKeys.has(hexKey(h));

/** Columna y fila del mapa: columna 0 a la izquierda, fila 0 arriba. */
export const toMapCoord = (h: Hex): OffsetCoord => toOffset(h, offsetKind);

export const fromMapCoord = (col: number, row: number): Hex => fromOffset({ col, row }, offsetKind);

export { PLACES, placeAt, placeById, type Place, type PlaceKind } from '@lw/engine';

/** Nombre del lugar de un hex, si lo tiene. */
export const nameOf = (h: Hex): string | undefined => placeAt(h)?.name;

/** "8, 1": columna y fila, como se muestran en la interfaz. */
export const describeHex = (h: Hex): string => {
  const { col, row } = toMapCoord(h);
  return `${col}, ${row}`;
};

/** Contorno de un hex como atributo `points` de SVG. */
export const hexPoints = (h: Hex): string =>
  hexCorners(layout, h)
    .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(' ');

/** Contorno de un hex como trozo de trazado SVG. */
export const hexPath = (h: Hex): string => {
  const [first, ...rest] = hexCorners(layout, h);
  return `M${first!.x.toFixed(1)},${first!.y.toFixed(1)}${rest.map((p) => `L${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('')}Z`;
};

/** Todos los contornos de la cuadrícula en un solo trazado SVG. */
export const gridPath: string = mapHexes.map(hexPath).join('');

/** Terreno de cada hex y de sus lados, sacado del escaneo (data/map/terrain.json). */
export const terrain: MapTerrain = mapTerrainFromFile(terrainJson as unknown as TerrainFile, offsetKind);

const PLACE_KINDS: Record<PlaceKind, string> = { city: 'ciudad', village: 'pueblo', ruins: 'ruinas' };

/** Lo que hay en un hex, en frases cortas: terreno, lugar y lados especiales. */
export function hexFacts(h: Hex): string[] {
  const t = terrain.terrainAt(h);
  if (t === null) return [];
  const facts: string[] = [];
  const place = placeAt(h);
  const effect = TERRAIN[t];
  if (place) facts.push(`${place.name}: ${PLACE_KINDS[place.kind]}${place.value ? ` de ${place.value} GT al mes` : ''}.`);
  if (effect.moveCost === null) facts.push(`${effect.name}: solo en barco.`);
  else {
    const shift = effect.columnShift ? `; quien defiende aquí desplaza ${effect.columnShift} columna a la izquierda` : '';
    const noHorses = t === 'swamp' ? ', y la caballería no puede entrar' : '';
    facts.push(`${effect.name}: entrar cuesta ${effect.moveCost === 0.5 ? 'medio MP' : `${effect.moveCost} MP`}${noHorses}${shift}.`);
  }
  if (terrain.isCoast(h)) facts.push('Costa: se pasa a otra costa vecina salvo que haya acantilado.');
  const sides = neighbors(h).map((n) => terrain.side(h, n));
  const count = (f: (s: (typeof sides)[number]) => boolean) => sides.filter(f).length;
  const roads = count((s) => s.road);
  const trails = count((s) => s.trail);
  const rivers = count((s) => s.river && !s.road && !s.trail);
  const bridges = count((s) => s.river && (s.road || s.trail));
  const cliffs = count((s) => s.cliff);
  if (roads) facts.push(`Carretera por ${roads === 1 ? 'un lado' : `${roads} lados`}: medio MP si se viene por ella.`);
  if (trails) facts.push(`Camino por ${trails === 1 ? 'un lado' : `${trails} lados`}: 1 MP si se viene por él.`);
  if (rivers) facts.push(`Río en ${rivers === 1 ? 'un lado' : `${rivers} lados`}: cruzarlo cuesta 2 MP más.`);
  if (bridges) facts.push(`${bridges === 1 ? 'Un puente' : `${bridges} puentes`}: el río no cuesta de más.`);
  if (cliffs) facts.push(`Acantilado en ${cliffs === 1 ? 'un lado' : `${cliffs} lados`}: por ahí no se pasa sin carretera.`);
  return facts;
}

/** Nombre del terreno del hex, para la barra superior. */
export const terrainName = (h: Hex): string => {
  const t = terrain.terrainAt(h);
  return t ? TERRAIN[t].name : '';
};

export type StepKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';

/**
 * El hex al que se pasa con una flecha del teclado: izquierda y derecha
 * cambian de columna, arriba y abajo de fila. Fuera del mapa no se va: se
 * queda en el mismo hex.
 */
export function stepHex(h: Hex, key: StepKey): Hex {
  const { col, row } = toMapCoord(h);
  const [dc, dr] = key === 'ArrowLeft' ? [-1, 0] : key === 'ArrowRight' ? [1, 0] : key === 'ArrowUp' ? [0, -1] : [0, 1];
  const next = fromMapCoord(col + dc, row + dr);
  return isMapHex(next) ? next : h;
}

/** El hex del centro del mapa, donde empieza el cursor del teclado. */
export const centerHex: Hex = (() => {
  const cols = mapHexes.map((h) => toMapCoord(h).col);
  const rows = mapHexes.map((h) => toMapCoord(h).row);
  const mid = fromMapCoord(Math.round((Math.min(...cols) + Math.max(...cols)) / 2), Math.round((Math.min(...rows) + Math.max(...rows)) / 2));
  return isMapHex(mid) ? mid : mapHexes[0]!;
})();
