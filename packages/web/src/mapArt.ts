/**
 * El mapa dibujado en vector a partir de los datos (data/map): terreno por
 * hex, costa, ríos, carreteras, caminos, acantilados y lugares.
 *
 * Estilo "hex plano con trama": cada hex lleva el color de su terreno y, en
 * el centro, un pequeño signo que lo nombra (árboles, picos, punteado...).
 * Las tramas son patrones SVG alineados con la cuadrícula, así que el dibujo
 * pesa poco aunque haya 1.760 hexes. La costa y los ríos se suavizan para que
 * no parezcan escaleras; el terreno, que es lo que cuenta para las reglas,
 * sigue siendo hexagonal.
 *
 * Todo es puro: `buildMapArt()` devuelve el interior de un <svg> en las
 * coordenadas del mundo de la vista (las de grid.json).
 */

import { fromOffset, hexCorners, hexKey, hexToPixel, neighbors, PLACES, type Hex, type HexLayout, type Place, type Point } from '@lw/engine';
import gridJson from '../../../data/map/grid.json';
import { FONTS, INK, MAP_PAPER, VERMILION } from './theme.ts';
import terrainJson from '../../../data/map/terrain.json';

interface GridFile {
  readonly image: { readonly width: number; readonly height: number };
  readonly layout: HexLayout;
  readonly fit: { readonly hexRadiusPx: number };
  readonly hexes: readonly (readonly [number, number])[];
}

interface TerrainRows {
  readonly rows: readonly string[];
  readonly rivers: readonly (readonly number[])[];
  readonly roads: readonly (readonly number[])[];
  readonly trails: readonly (readonly number[])[];
  readonly cliffs: readonly (readonly number[])[];
}

const grid = gridJson as unknown as GridFile;
const data = terrainJson as unknown as TerrainRows;
const layout = grid.layout;
const R = grid.fit.hexRadiusPx;

/** Terreno de fondo que se pinta: el de las reglas sin "ciudad", que es un lugar encima. */
export type ArtTerrain = 'clear' | 'woods' | 'desert' | 'mountain' | 'swamp' | 'sea' | 'lake';

const LETTERS: Readonly<Record<string, ArtTerrain>> = { c: 'clear', w: 'woods', d: 'desert', m: 'mountain', s: 'swamp', S: 'sea', L: 'lake' };

/**
 * Paleta del mapa: papel, tinta y tierras apagadas, para que las fichas de
 * colores vivos sean lo que más resalta.
 */
export const MAP_PALETTE = {
  paper: MAP_PAPER,
  ink: INK,
  inkSoft: '#5b4a39',
  accent: VERMILION,
  sea: '#6c93a8',
  seaDeep: '#5d8299',
  seaLine: '#a9c5cf',
  lake: '#86afbf',
  river: '#3e7491',
  road: '#4a3424',
  terrain: {
    clear: MAP_PAPER,
    woods: '#aebd8d',
    desert: '#ead2a2',
    mountain: '#cdac86',
    swamp: '#c0c59f',
    sea: '#6c93a8',
    lake: '#86afbf',
  } satisfies Record<ArtTerrain, string>,
  glyph: {
    woods: '#4c6a3a',
    desert: '#b48d55',
    mountain: '#6b4a2d',
    swamp: '#66734c',
    sea: '#dfeaeb',
    lake: '#eef4f3',
  },
} as const;

/** Versalitas de rótulo de mapa (ver theme.ts). */
export const MAP_FONT = FONTS.labels;

// --- Geometría -------------------------------------------------------------

const at = (col: number, row: number): Hex => fromOffset({ col, row }, 'odd-q');

const mapHexes: readonly Hex[] = grid.hexes.map(([q, r]) => ({ q, r }));
const onMap = new Set(mapHexes.map(hexKey));

const det = layout.q.x * layout.r.y - layout.r.x * layout.q.y;

/**
 * Clave exacta de un vértice de la cuadrícula: sus coordenadas axiales son
 * múltiplos de 1/3, así que multiplicadas por 3 son enteros. Evita que dos
 * hexes vecinos den el mismo vértice con decimales distintos.
 */
export function vertexKey(p: Point): string {
  const dx = p.x - layout.origin.x;
  const dy = p.y - layout.origin.y;
  const fq = (dx * layout.r.y - layout.r.x * dy) / det;
  const fr = (layout.q.x * dy - dx * layout.q.y) / det;
  return `${Math.round(fq * 3)}:${Math.round(fr * 3)}`;
}

/** Los dos extremos del lado común de dos hexes vecinos. */
export function sharedEdge(a: Hex, b: Hex): [Point, Point] {
  const cb = new Set(hexCorners(layout, b).map(vertexKey));
  const shared = hexCorners(layout, a).filter((p) => cb.has(vertexKey(p)));
  if (shared.length !== 2) throw new Error(`Los hexes ${hexKey(a)} y ${hexKey(b)} no son vecinos`);
  return [shared[0]!, shared[1]!];
}

type Segment = readonly [Point, Point];

export interface Polyline {
  readonly points: readonly Point[];
  readonly closed: boolean;
}

/**
 * Une segmentos sueltos en líneas: se corta en los extremos y en los cruces
 * (donde llegan más de dos), y lo que queda son anillos cerrados.
 */
export function chainSegments(segments: readonly Segment[], keyOf: (p: Point) => string = vertexKey): Polyline[] {
  const points = new Map<string, Point>();
  const edges: [string, string][] = [];
  const touching = new Map<string, number[]>();
  for (const [p, q] of segments) {
    const a = keyOf(p);
    const b = keyOf(q);
    if (a === b) continue;
    points.set(a, p);
    points.set(b, q);
    const i = edges.push([a, b]) - 1;
    touching.set(a, [...(touching.get(a) ?? []), i]);
    touching.set(b, [...(touching.get(b) ?? []), i]);
  }
  const used = new Set<number>();
  const degree = (k: string) => touching.get(k)?.length ?? 0;
  const walk = (start: string): Polyline => {
    const keys = [start];
    let cur = start;
    for (;;) {
      const next = (touching.get(cur) ?? []).find((i) => !used.has(i));
      if (next === undefined) break;
      used.add(next);
      const [a, b] = edges[next]!;
      cur = a === cur ? b : a;
      keys.push(cur);
      if (degree(cur) !== 2) break;
    }
    const closed = keys.length > 2 && keys[0] === keys[keys.length - 1];
    if (closed) keys.pop();
    return { points: keys.map((k) => points.get(k)!), closed };
  };
  const lines: Polyline[] = [];
  for (const k of touching.keys()) {
    if (degree(k) === 2) continue;
    while ((touching.get(k) ?? []).some((i) => !used.has(i))) lines.push(walk(k));
  }
  for (const [i, [a]] of edges.entries()) if (!used.has(i)) lines.push(walk(a));
  return lines;
}

/**
 * Suaviza una línea cortando las esquinas (Chaikin). Los extremos de una
 * línea abierta no se mueven, y el punto medio de cada tramo original sigue
 * en la curva: ahí van los puentes.
 */
export function chaikin(line: Polyline, iterations = 2, cut = 0.25): Polyline {
  let pts = line.points;
  for (let n = 0; n < iterations; n++) {
    if (pts.length < 3) break;
    const out: Point[] = [];
    const count = line.closed ? pts.length : pts.length - 1;
    if (!line.closed) out.push(pts[0]!);
    for (let i = 0; i < count; i++) {
      const p = pts[i]!;
      const q = pts[(i + 1) % pts.length]!;
      out.push({ x: p.x + (q.x - p.x) * cut, y: p.y + (q.y - p.y) * cut });
      out.push({ x: p.x + (q.x - p.x) * (1 - cut), y: p.y + (q.y - p.y) * (1 - cut) });
    }
    if (!line.closed) out.push(pts[pts.length - 1]!);
    pts = out;
  }
  return { points: pts, closed: line.closed };
}

const n1 = (v: number): string => (Math.round(v * 10) / 10).toString();

export const polylinePath = (line: Polyline): string =>
  line.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${n1(p.x)} ${n1(p.y)}`).join('') + (line.closed ? 'Z' : '');

const polygonPath = (pts: readonly Point[]): string => polylinePath({ points: pts, closed: true });

// --- Terreno ---------------------------------------------------------------

const terrainByKey = new Map<string, ArtTerrain>();
data.rows.forEach((line, row) => {
  [...line].forEach((letter, col) => {
    const t = LETTERS[letter];
    if (t) terrainByKey.set(hexKey(at(col, row)), t);
  });
});

/** Terreno que se pinta en un hex del mapa; null fuera del mapa. */
export const artTerrainAt = (h: Hex): ArtTerrain | null => terrainByKey.get(hexKey(h)) ?? null;

const isWater = (t: ArtTerrain | null | undefined): boolean => t === 'sea' || t === 'lake';

/** Los hexes del mapa agrupados por terreno. */
export function hexesByTerrain(): Map<ArtTerrain, Hex[]> {
  const groups = new Map<ArtTerrain, Hex[]>();
  for (const h of mapHexes) {
    const t = artTerrainAt(h);
    if (!t) continue;
    groups.set(t, [...(groups.get(t) ?? []), h]);
  }
  return groups;
}

/**
 * Contorno de la tierra: los lados entre tierra y agua. Los trozos de hex
 * que asoman fuera de la cuadrícula, en el borde del mapa, son mar.
 */
function landOutline(): Polyline[] {
  const landAt = (h: Hex): boolean => onMap.has(hexKey(h)) && !isWater(artTerrainAt(h));
  const segments: Segment[] = [];
  for (const h of mapHexes) {
    for (const n of neighbors(h)) if (landAt(h) && !landAt(n)) segments.push(sharedEdge(h, n));
  }
  return chainSegments(segments).map((l) => chaikin(l, 2, 0.18));
}

const sideHexes = (list: readonly (readonly number[])[]): [Hex, Hex][] =>
  list.map(([c1, r1, c2, r2]) => [at(c1!, r1!), at(c2!, r2!)]);

const sideKey = (a: Hex, b: Hex): string => [hexKey(a), hexKey(b)].sort().join('|');

// --- Tramas ----------------------------------------------------------------

/**
 * Signos de cada terreno en un hex ideal de radio 1 (punta a los lados),
 * centrados en (0, 0). Lo de en medio lo tapan las fichas, así que el dibujo
 * se reparte por el hex.
 */
function glyph(t: ArtTerrain): string {
  const c = MAP_PALETTE.glyph;
  switch (t) {
    case 'woods': {
      const tree = (x: number, y: number, r: number) =>
        `<path d="M${x} ${y + r * 0.9}V${y + r * 1.7}" stroke="${c.woods}" stroke-width="0.04" stroke-linecap="round"/>` +
        `<circle cx="${x}" cy="${y}" r="${r}" fill="#8fa66f" stroke="${c.woods}" stroke-width="0.04"/>`;
      return `<g>${tree(-0.5, -0.12, 0.15)}${tree(0.02, -0.5, 0.13)}${tree(0.5, 0.02, 0.16)}${tree(-0.1, 0.36, 0.13)}</g>`;
    }
    case 'mountain':
      return (
        `<g fill="#dcc09b" stroke="${c.mountain}" stroke-width="0.045" stroke-linejoin="round" stroke-linecap="round">` +
        `<path d="M-0.72 0.34L-0.36 -0.3L0 0.34"/>` +
        `<path d="M-0.1 0.34L0.3 -0.46L0.72 0.34"/>` +
        `<path d="M-0.36 -0.3L-0.24 0.34M0.3 -0.46L0.4 0.34M0.33 -0.15L0.52 0.1M0.38 0.05L0.6 0.28" fill="none" stroke-width="0.03"/>` +
        `</g>`
      );
    case 'desert': {
      const dots: [number, number][] = [
        [-0.6, -0.1], [-0.42, -0.42], [-0.18, -0.6], [0.2, -0.56], [0.46, -0.34], [0.64, 0.02],
        [0.44, 0.38], [0.12, 0.6], [-0.26, 0.56], [-0.52, 0.32], [-0.3, -0.18], [0.3, 0.12],
      ];
      return (
        `<g fill="${c.desert}">${dots.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="0.035"/>`).join('')}</g>` +
        `<path d="M-0.5 0.12Q-0.25 -0.06 0 0.1T0.5 0.1" fill="none" stroke="${c.desert}" stroke-width="0.035" stroke-linecap="round"/>`
      );
    }
    case 'swamp': {
      const tuft = (x: number, y: number) => `M${x} ${y}v-0.16M${x - 0.07} ${y}l-0.05 -0.12M${x + 0.07} ${y}l0.05 -0.12`;
      return (
        `<path d="M-0.62 -0.2h0.26M-0.24 -0.2h0.18M0.2 -0.46h0.3M-0.2 0.46h0.34M0.3 0.22h0.34M-0.7 0.18h0.22" stroke="${c.swamp}" stroke-width="0.035" stroke-linecap="round"/>` +
        `<path d="${tuft(-0.38, 0.12)}${tuft(0.44, -0.12)}${tuft(0.02, -0.5)}${tuft(-0.04, 0.42)}" fill="none" stroke="${c.swamp}" stroke-width="0.035" stroke-linecap="round"/>`
      );
    }
    case 'sea':
    case 'lake': {
      const wave = (x: number, y: number) => `M${x - 0.2} ${y}q0.1 -0.09 0.2 0t0.2 0`;
      const d = t === 'sea' ? `${wave(-0.36, -0.3)}${wave(0.34, 0.28)}` : wave(0.0, 0.32);
      return `<path d="${d}" fill="none" stroke="${c[t]}" stroke-width="0.04" stroke-linecap="round" opacity="0.7"/>`;
    }
    case 'clear':
      return '';
  }
}

const SQRT3 = Math.sqrt(3);

/**
 * Lleva el hex ideal de radio 1 a la cuadrícula calibrada: el hex axial (q, r)
 * ideal tiene su centro en (1,5q, √3/2·q + √3·r).
 */
const latticeMatrix = (() => {
  const c2 = { x: layout.r.x / SQRT3, y: layout.r.y / SQRT3 };
  const c1 = { x: (layout.q.x - layout.r.x / 2) / 1.5, y: (layout.q.y - layout.r.y / 2) / 1.5 };
  return `matrix(${[c1.x, c1.y, c2.x, c2.y, layout.origin.x, layout.origin.y].map((v) => +v.toFixed(5)).join(' ')})`;
})();

/** Patrón con el signo de un terreno en el centro de cada hex de la cuadrícula. */
function pattern(t: ArtTerrain): string {
  const centers: [number, number][] = [
    [0, 0], [3, 0], [0, SQRT3], [3, SQRT3], [1.5, SQRT3 / 2],
  ];
  return (
    `<pattern id="trama-${t}" patternUnits="userSpaceOnUse" width="3" height="${+SQRT3.toFixed(6)}" patternTransform="${latticeMatrix}">` +
    centers.map(([x, y]) => `<use href="#signo-${t}" x="${+x.toFixed(6)}" y="${+y.toFixed(6)}"/>`).join('') +
    `</pattern>`
  );
}

// --- Lugares ---------------------------------------------------------------

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/** Estrella de cinco puntas centrada en (0, 0). */
const star = (outer: number, inner: number): string =>
  Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 === 0 ? outer : inner;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    return `${i === 0 ? 'M' : 'L'}${n1(r * Math.cos(a))} ${n1(r * Math.sin(a))}`;
  }).join('') + 'Z';

/** Torreón: anillo con almenas. */
const crenellatedRing = (r: number, teeth: number, depth: number): string => {
  const pts: string[] = [];
  for (let i = 0; i < teeth * 4; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / (teeth * 4);
    const rr = Math.floor(i / 2) % 2 === 0 ? r : r - depth;
    pts.push(`${i === 0 ? 'M' : 'L'}${n1(rr * Math.cos(a))} ${n1(rr * Math.sin(a))}`);
  }
  return pts.join('') + 'Z';
};

function placeMark(p: Place): string {
  const { x, y } = hexToPixel(layout, p.hex);
  const { paper, ink, accent, inkSoft } = MAP_PALETTE;
  const head = `<g class="lugar lugar--${p.kind}" data-place="${esc(p.id)}" transform="translate(${n1(x)} ${n1(y)})">`;
  let mark: string;
  let label: string;
  const text = (t: string, size: number, dy: number, extra = '') =>
    `<text y="${n1(dy)}" font-size="${n1(size)}" text-anchor="middle" fill="${ink}" stroke="${paper}" stroke-width="${n1(size * 0.22)}" stroke-linejoin="round" paint-order="stroke" ${extra}>${t}</text>`;
  if (p.kind === 'city') {
    mark =
      `<path d="${crenellatedRing(R * 0.42, 10, R * 0.07)}" fill="${paper}" stroke="${ink}" stroke-width="${n1(R * 0.05)}" stroke-linejoin="round"/>` +
      (p.capital
        ? `<path d="${star(R * 0.25, R * 0.11)}" fill="${accent}" stroke="${ink}" stroke-width="${n1(R * 0.025)}" stroke-linejoin="round"/>`
        : `<circle r="${n1(R * 0.13)}" fill="${ink}"/>`);
    label = text(
      `${esc(p.name)}<tspan dx="${n1(R * 0.08)}" fill="${accent}" font-weight="700">${p.value}</tspan>`,
      R * 0.34,
      R * 0.88,
      `font-weight="${p.capital ? 700 : 500}" letter-spacing="${n1(R * 0.02)}"`,
    );
  } else if (p.kind === 'village') {
    const s = R * 0.2;
    mark = `<path d="M${n1(-s)} ${n1(s * 0.9)}V${n1(-s * 0.1)}L0 ${n1(-s)}L${n1(s)} ${n1(-s * 0.1)}V${n1(s * 0.9)}Z" fill="${paper}" stroke="${ink}" stroke-width="${n1(R * 0.04)}" stroke-linejoin="round"/>`;
    label = text(
      `${esc(p.name)}<tspan dx="${n1(R * 0.06)}" fill="${accent}" font-weight="700">${p.value}</tspan>`,
      R * 0.26,
      R * 0.84,
      `font-style="italic" font-family="${esc(FONTS.display)}"`,
    );
  } else {
    const r = R * 0.24;
    mark =
      `<circle r="${n1(r)}" fill="none" stroke="${inkSoft}" stroke-width="${n1(R * 0.04)}" stroke-dasharray="${n1(r * 0.55)} ${n1(r * 0.35)}"/>` +
      `<path d="M${n1(-r * 0.45)} ${n1(r * 0.45)}V${n1(-r * 0.3)}M0 ${n1(r * 0.45)}V${n1(-r * 0.55)}M${n1(r * 0.45)} ${n1(r * 0.45)}V${n1(-r * 0.05)}" stroke="${inkSoft}" stroke-width="${n1(R * 0.05)}" stroke-linecap="round"/>`;
    label = text('ruinas', R * 0.24, R * 0.84, `font-style="italic" fill-opacity="0.85" font-family="${esc(FONTS.display)}"`);
  }
  return `${head}<title>${esc(p.name)}</title>${mark}${label}</g>`;
}

// --- Montaje ---------------------------------------------------------------

export interface MapArt {
  /** Interior del <svg> del mapa, en coordenadas del mundo. */
  readonly svg: string;
}

/** Una línea a lo largo de un lado de hex, en zigzag, para los acantilados. */
function zigzag(a: Point, b: Point, teeth: number, amp: number): string {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const nx = -dy / len;
  const ny = dx / len;
  const pts: Point[] = [a];
  for (let i = 1; i < teeth * 2; i++) {
    const t = i / (teeth * 2);
    const s = i % 2 === 0 ? 0 : amp;
    pts.push({ x: a.x + dx * t + nx * s, y: a.y + dy * t + ny * s });
  }
  pts.push(b);
  return polylinePath({ points: pts, closed: false });
}

export function buildMapArt(): MapArt {
  const P = MAP_PALETTE;
  const groups = hexesByTerrain();
  const placeKeys = new Set(PLACES.map((p) => hexKey(p.hex)));

  const W = grid.image.width;
  const H = grid.image.height;
  const land = landOutline();
  const landPath = land.map(polylinePath).join('');

  const terrainOrder: ArtTerrain[] = ['clear', 'desert', 'swamp', 'woods', 'mountain'];
  const glyphTerrains: ArtTerrain[] = ['woods', 'mountain', 'desert', 'swamp', 'sea', 'lake'];

  const patch = (t: ArtTerrain, skipPlaces: boolean) =>
    (groups.get(t) ?? [])
      .filter((h) => !skipPlaces || !placeKeys.has(hexKey(h)))
      .map((h) => polygonPath(hexCorners(layout, h)))
      .join('');

  const defs =
    `<defs>` +
    glyphTerrains.map((t) => `<g id="signo-${t}">${glyph(t)}</g>`).join('') +
    glyphTerrains.map(pattern).join('') +
    `<clipPath id="tablero"><rect width="${W}" height="${H}"/></clipPath>` +
    `<clipPath id="tierra"><path d="${landPath}" clip-rule="evenodd"/></clipPath>` +
    `<path id="costa" d="${landPath}"/>` +
    `</defs>`;

  // Agua: el mar de fondo, los lagos encima y líneas de agua junto a la costa.
  const water =
    `<g class="mapa__agua">` +
    `<rect x="0" y="0" width="${W}" height="${H}" fill="${P.sea}"/>` +
    `<path d="${patch('lake', false)}" fill="${P.lake}"/>` +
    `<rect x="0" y="0" width="${W}" height="${H}" fill="url(#trama-sea)"/>` +
    `<path d="${patch('lake', false)}" fill="url(#trama-lake)"/>` +
    `<g fill="none" stroke-linejoin="round">` +
    `<use href="#costa" stroke="${P.seaLine}" stroke-width="${n1(R * 0.62)}" stroke-opacity="0.35"/>` +
    `<use href="#costa" stroke="${P.seaLine}" stroke-width="${n1(R * 0.5)}"/>` +
    `<use href="#costa" stroke="${P.sea}" stroke-width="${n1(R * 0.44)}" stroke-opacity="0.9"/>` +
    `<use href="#costa" stroke="${P.seaLine}" stroke-width="${n1(R * 0.24)}"/>` +
    `<use href="#costa" stroke="${P.lake}" stroke-width="${n1(R * 0.17)}"/>` +
    `</g></g>`;

  const terrain =
    `<g class="mapa__tierra" clip-path="url(#tierra)">` +
    `<path d="${landPath}" fill="${P.paper}" fill-rule="evenodd"/>` +
    terrainOrder
      .filter((t) => t !== 'clear')
      .map((t) => `<path d="${patch(t, false)}" fill="${P.terrain[t]}"/><path d="${patch(t, true)}" fill="url(#trama-${t})"/>`)
      .join('') +
    `</g>`;

  const gridLines =
    `<path class="mapa__rejilla" d="${mapHexes.map((h) => polygonPath(hexCorners(layout, h))).join('')}" fill="none" stroke="${P.ink}" stroke-opacity="0.16" stroke-width="${n1(R * 0.018)}"/>`;

  // Ríos por los lados de los hexes, suavizados.
  const rivers = chainSegments(sideHexes(data.rivers).map(([a, b]) => sharedEdge(a, b))).map((l) => chaikin(l, 2));
  const riverPath = rivers.map(polylinePath).join('');
  const riverLayer =
    `<g class="mapa__rios" fill="none" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="${riverPath}" stroke="${P.seaLine}" stroke-width="${n1(R * 0.16)}"/>` +
    `<path d="${riverPath}" stroke="${P.river}" stroke-width="${n1(R * 0.085)}"/>` +
    `</g>`;

  const cliffLayer =
    `<path class="mapa__acantilados" d="${sideHexes(data.cliffs)
      .map(([a, b]) => {
        const [p, q] = sharedEdge(a, b);
        return zigzag(p, q, 5, R * 0.09);
      })
      .join('')}" fill="none" stroke="${P.ink}" stroke-width="${n1(R * 0.035)}" stroke-linejoin="round"/>`;

  // Carreteras y caminos de centro a centro; un puente donde cruzan un río.
  const center = (h: Hex) => hexToPixel(layout, h);
  const centerKey = (p: Point) => `${Math.round(p.x)}:${Math.round(p.y)}`;
  const roadSides = sideHexes(data.roads);
  const trailSides = sideHexes(data.trails);
  const roads = chainSegments(roadSides.map(([a, b]) => [center(a), center(b)] as const), centerKey).map((l) => chaikin(l, 2));
  const trails = chainSegments(trailSides.map(([a, b]) => [center(a), center(b)] as const), centerKey).map((l) => chaikin(l, 2));
  const riverSides = new Set(sideHexes(data.rivers).map(([a, b]) => sideKey(a, b)));
  const bridges = [...roadSides, ...trailSides]
    .filter(([a, b]) => riverSides.has(sideKey(a, b)))
    .map(([a, b]) => {
      const p = center(a);
      const q = center(b);
      const angle = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
      const w = R * 0.34;
      const h = R * 0.22;
      return (
        `<g class="puente" transform="translate(${n1((p.x + q.x) / 2)} ${n1((p.y + q.y) / 2)}) rotate(${n1(angle)})">` +
        `<rect x="${n1(-w / 2)}" y="${n1(-h / 2)}" width="${n1(w)}" height="${n1(h)}" fill="${P.paper}"/>` +
        `<path d="M${n1(-w / 2 - R * 0.05)} ${n1(-h / 2 - R * 0.04)}L${n1(-w / 2)} ${n1(-h / 2)}H${n1(w / 2)}L${n1(w / 2 + R * 0.05)} ${n1(-h / 2 - R * 0.04)}` +
        `M${n1(-w / 2 - R * 0.05)} ${n1(h / 2 + R * 0.04)}L${n1(-w / 2)} ${n1(h / 2)}H${n1(w / 2)}L${n1(w / 2 + R * 0.05)} ${n1(h / 2 + R * 0.04)}" fill="none" stroke="${P.ink}" stroke-width="${n1(R * 0.03)}" stroke-linecap="round"/>` +
        `</g>`
      );
    })
    .join('');
  const roadLayer =
    `<g class="mapa__caminos" fill="none" stroke-linecap="round" stroke-linejoin="round">` +
    bridges +
    `<path d="${roads.map(polylinePath).join('')}" stroke="${P.paper}" stroke-opacity="0.7" stroke-width="${n1(R * 0.13)}"/>` +
    `<path d="${roads.map(polylinePath).join('')}" stroke="${P.road}" stroke-width="${n1(R * 0.065)}"/>` +
    `<path d="${trails.map(polylinePath).join('')}" stroke="${P.road}" stroke-width="${n1(R * 0.05)}" stroke-dasharray="${n1(R * 0.14)} ${n1(R * 0.11)}"/>` +
    `</g>`;

  const coastLine = `<use href="#costa" fill="none" stroke="${P.ink}" stroke-opacity="0.75" stroke-width="${n1(R * 0.03)}" stroke-linejoin="round"/>`;

  const places =
    `<g class="mapa__lugares" font-family="${esc(MAP_FONT)}" style="font-variant-numeric: lining-nums">` + PLACES.map(placeMark).join('') + `</g>`;

  // Marco de mapa impreso: un filete grueso y uno fino por dentro.
  const m = R * 0.05;
  const frame =
    `<g class="mapa__marco" fill="none" stroke="${P.ink}">` +
    `<rect x="${n1(m)}" y="${n1(m)}" width="${n1(W - 2 * m)}" height="${n1(H - 2 * m)}" stroke-width="${n1(R * 0.1)}"/>` +
    `<rect x="${n1(m * 4)}" y="${n1(m * 4)}" width="${n1(W - 8 * m)}" height="${n1(H - 8 * m)}" stroke-width="${n1(R * 0.025)}" stroke-opacity="0.7"/>` +
    `</g>`;

  const svg =
    defs +
    `<g clip-path="url(#tablero)">` +
    water +
    terrain +
    gridLines +
    riverLayer +
    cliffLayer +
    roadLayer +
    coastLine +
    places +
    `</g>` +
    frame;
  return { svg };
}
