import {
  fromOffset,
  hexCorners,
  hexKey,
  mapTerrainFromFile,
  neighbors,
  TERRAIN,
  toOffset,
  type Hex,
  type HexLayout,
  type MapTerrain,
  type OffsetCoord,
  type OffsetKind,
  type TerrainFile,
} from '@lw/engine';
import gridJson from '../../../data/map/grid.json';
import placesJson from '../../../data/map/places.json';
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

export type PlaceKind = 'city' | 'village' | 'ruins';

export interface Place {
  readonly id: string;
  readonly name: string;
  readonly kind: PlaceKind;
  readonly hex: Hex;
  /** GT al mes; las ruinas no dan. */
  readonly value: number;
  /** Imperio de la regla 23a; null en las ciudades y pueblos libres y en las ruinas. */
  readonly empire: number | null;
  readonly capital: boolean;
}

interface PlacesFile {
  readonly cities: readonly { id: string; name: string; value: number; empire: number | null; capital: boolean; col: number; row: number }[];
  readonly villages: readonly { id: string; name: string; value: number; empire: number | null; col: number; row: number }[];
  readonly ruins: readonly { id: string; name: string; col: number; row: number }[];
}

const placesFile = placesJson as unknown as PlacesFile;

/** Ciudades, pueblos y ruinas del mapa (data/map/places.json). */
export const PLACES: readonly Place[] = [
  ...placesFile.cities.map((c) => ({ ...c, kind: 'city' as const, hex: fromMapCoord(c.col, c.row) })),
  ...placesFile.villages.map((v) => ({ ...v, kind: 'village' as const, capital: false, hex: fromMapCoord(v.col, v.row) })),
  ...placesFile.ruins.map((r) => ({ ...r, kind: 'ruins' as const, value: 0, empire: null, capital: false, hex: fromMapCoord(r.col, r.row) })),
].map(({ id, name, kind, hex, value, empire, capital }) => ({ id, name, kind, hex, value, empire, capital }));

const PLACES_BY_HEX = new Map(PLACES.map((p) => [hexKey(p.hex), p]));

export const placeAt = (h: Hex): Place | undefined => PLACES_BY_HEX.get(hexKey(h));

/** Nombre del lugar de un hex, si lo tiene. */
export const nameOf = (h: Hex): string | undefined => placeAt(h)?.name;

export const placeById = (id: string): Place => {
  const found = PLACES.find((p) => p.id === id);
  if (!found) throw new Error(`Lugar desconocido: ${id}`);
  return found;
};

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
