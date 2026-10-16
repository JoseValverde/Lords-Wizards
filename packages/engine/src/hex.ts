/**
 * Geometría de hexes en coordenadas axiales (q, r).
 *
 * Las axiales, los vecinos y las distancias no dependen de cómo se dibuje el
 * hex: eso lo decide la afín de HexLayout. El mapa del juego, girado para leer
 * los rótulos, tiene hexes de punta lateral, con q hacia la derecha y r hacia
 * abajo, y sus coordenadas de columna y fila son "odd-q".
 */

export interface Hex {
  readonly q: number;
  readonly r: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Columna y fila en la cuadrícula rectangular del mapa. */
export interface OffsetCoord {
  readonly col: number;
  readonly row: number;
}

export type HexDirection = 'E' | 'NE' | 'NW' | 'W' | 'SW' | 'SE';

export const HEX_DIRECTIONS: Readonly<Record<HexDirection, Hex>> = {
  E: { q: 1, r: 0 },
  NE: { q: 1, r: -1 },
  NW: { q: 0, r: -1 },
  W: { q: -1, r: 0 },
  SW: { q: -1, r: 1 },
  SE: { q: 0, r: 1 },
};

export const hex = (q: number, r: number): Hex => ({ q, r });

export const hexEquals = (a: Hex, b: Hex): boolean => a.q === b.q && a.r === b.r;

export const hexAdd = (a: Hex, b: Hex): Hex => ({ q: a.q + b.q, r: a.r + b.r });

/** Clave estable para usar un hex como índice de un mapa u objeto. */
export const hexKey = (h: Hex): string => `${h.q},${h.r}`;

export function parseHexKey(key: string): Hex {
  const match = /^(-?\d+),(-?\d+)$/.exec(key);
  if (!match) throw new Error(`Clave de hex no válida: "${key}"`);
  return { q: Number(match[1]), r: Number(match[2]) };
}

export const isHex = (value: unknown): value is Hex =>
  typeof value === 'object' &&
  value !== null &&
  Number.isInteger((value as Hex).q) &&
  Number.isInteger((value as Hex).r);

export const neighbor = (h: Hex, direction: HexDirection): Hex => hexAdd(h, HEX_DIRECTIONS[direction]);

export const neighbors = (h: Hex): Hex[] => Object.values(HEX_DIRECTIONS).map((d) => hexAdd(h, d));

export function hexDistance(a: Hex, b: Hex): number {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

/** Redondea coordenadas axiales fraccionarias al hex que las contiene. */
export function hexRound(q: number, r: number): Hex {
  const s = -q - r;
  let rq = Math.round(q);
  let rr = Math.round(r);
  const rs = Math.round(s);
  const dq = Math.abs(rq - q);
  const dr = Math.abs(rr - r);
  const ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  // Evita -0, que rompería las claves y las comparaciones con JSON.
  return { q: rq + 0, r: rr + 0 };
}

/**
 * Convenciones de columna y fila. Con hexes de punta arriba se desplazan las
 * filas ("odd-r": las impares medio hex a la derecha); con hexes de punta
 * lateral, las columnas ("odd-q": las impares medio hex hacia abajo).
 */
export type OffsetKind = 'odd-r' | 'even-r' | 'odd-q' | 'even-q';

export const OFFSET_KINDS: readonly OffsetKind[] = ['odd-r', 'even-r', 'odd-q', 'even-q'];

export function toOffset(h: Hex, kind: OffsetKind): OffsetCoord {
  switch (kind) {
    case 'odd-r':
      return { col: h.q + (h.r - (h.r & 1)) / 2, row: h.r };
    case 'even-r':
      return { col: h.q + (h.r + (h.r & 1)) / 2, row: h.r };
    case 'odd-q':
      return { col: h.q, row: h.r + (h.q - (h.q & 1)) / 2 };
    case 'even-q':
      return { col: h.q, row: h.r + (h.q + (h.q & 1)) / 2 };
  }
}

export function fromOffset(c: OffsetCoord, kind: OffsetKind): Hex {
  switch (kind) {
    case 'odd-r':
      return { q: c.col - (c.row - (c.row & 1)) / 2, r: c.row };
    case 'even-r':
      return { q: c.col - (c.row + (c.row & 1)) / 2, r: c.row };
    case 'odd-q':
      return { q: c.col, r: c.row - (c.col - (c.col & 1)) / 2 };
    case 'even-q':
      return { q: c.col, r: c.row - (c.col + (c.col & 1)) / 2 };
  }
}

/**
 * Transformación afín de hex a píxel: centro = origin + q·qVector + r·rVector.
 * Permite encajar la cuadrícula ideal sobre un escaneo con escala o
 * inclinación ligeramente distintas en cada eje.
 */
export interface HexLayout {
  readonly origin: Point;
  readonly q: Point;
  readonly r: Point;
}

export function hexToPixel(layout: HexLayout, h: Hex): Point {
  return fracToPixel(layout, h.q, h.r);
}

export function pixelToHex(layout: HexLayout, p: Point): Hex {
  const { q: Q, r: R, origin } = layout;
  const det = Q.x * R.y - R.x * Q.y;
  const dx = p.x - origin.x;
  const dy = p.y - origin.y;
  return hexRound((dx * R.y - R.x * dy) / det, (Q.x * dy - dx * Q.y) / det);
}

// Esquinas de un hex en coordenadas axiales fraccionarias. Se calculan con un
// hex ideal de punta arriba, pero el conjunto es el mismo para cualquier
// orientación: la afín de HexLayout las lleva a su sitio.
const SQRT3 = Math.sqrt(3);
const CORNER_FRACTIONS: readonly (readonly [number, number])[] = Array.from({ length: 6 }, (_, k) => {
  const angle = ((-90 + 60 * k) * Math.PI) / 180;
  const x = Math.cos(angle);
  const y = Math.sin(angle);
  const r = y / 1.5;
  return [(x - (SQRT3 / 2) * r) / SQRT3, r] as const;
});

/** Las seis esquinas del hex en píxeles, empezando por la de arriba. */
export function hexCorners(layout: HexLayout, h: Hex): Point[] {
  return CORNER_FRACTIONS.map(([fq, fr]) => fracToPixel(layout, h.q + fq, h.r + fr));
}

function fracToPixel(layout: HexLayout, q: number, r: number): Point {
  return {
    x: layout.origin.x + q * layout.q.x + r * layout.r.x,
    y: layout.origin.y + q * layout.q.y + r * layout.r.y,
  };
}
