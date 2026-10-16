import { describe, expect, it } from 'vitest';
import gridJson from '../../../data/map/grid.json';
import {
  fromOffset,
  hex,
  hexCorners,
  hexDistance,
  hexKey,
  hexRound,
  hexToPixel,
  neighbors,
  OFFSET_KINDS,
  parseHexKey,
  pixelToHex,
  toOffset,
  type Hex,
  type HexLayout,
  type OffsetKind,
} from '../src/hex.ts';

interface GridFile {
  image: { width: number; height: number };
  layout: HexLayout;
  orientation: string;
  offset: OffsetKind;
  size: { cols: number; rows: number };
  fit: { hexRadiusPx: number };
  hexes: [number, number][];
}

const grid = gridJson as unknown as GridFile;

describe('geometría de hexes', () => {
  it('cada hex tiene seis vecinos a distancia 1', () => {
    const center = hex(3, -2);
    const around = neighbors(center);
    expect(around).toHaveLength(6);
    expect(new Set(around.map(hexKey)).size).toBe(6);
    expect(around.every((n) => hexDistance(center, n) === 1)).toBe(true);
  });

  it('la distancia es simétrica y cuenta pasos', () => {
    const a = hex(0, 0);
    const b = hex(3, -1);
    expect(hexDistance(a, b)).toBe(3);
    expect(hexDistance(b, a)).toBe(3);
    expect(hexDistance(hex(0, 0), hex(-2, 4))).toBe(4);
  });

  it('las claves van y vuelven', () => {
    const h = hex(-14, 50);
    expect(parseHexKey(hexKey(h))).toEqual(h);
    expect(() => parseHexKey('a,b')).toThrow();
  });

  it('el redondeo nunca devuelve -0', () => {
    expect(Object.is(hexRound(-0.1, 0.05).q, -0)).toBe(false);
  });

  it('las cuatro convenciones de columna y fila van y vuelven', () => {
    for (const kind of OFFSET_KINDS) {
      for (let q = -6; q <= 6; q++) {
        for (let r = -6; r <= 6; r++) {
          expect(fromOffset(toOffset({ q, r }, kind), kind)).toEqual({ q, r });
        }
      }
    }
  });

  it('en odd-q las columnas impares bajan medio hex', () => {
    // La columna 1 empieza con el hex que queda entre las filas 0 y 1 de la columna 0.
    expect(toOffset({ q: 1, r: 0 }, 'odd-q')).toEqual({ col: 1, row: 0 });
    expect(toOffset({ q: 1, r: -1 }, 'odd-q')).toEqual({ col: 1, row: -1 });
    expect(toOffset({ q: 2, r: -1 }, 'odd-q')).toEqual({ col: 2, row: 0 });
  });
});

describe('cuadrícula del mapa girado', () => {
  const hexes: Hex[] = grid.hexes.map(([q, r]) => ({ q, r }));
  const coord = (h: Hex) => toOffset(h, grid.offset);

  it('es apaisada, de hexes de punta lateral, sin las pistas impresas', () => {
    expect(grid.orientation).toBe('flat');
    expect(grid.offset).toBe('odd-q');
    expect(grid.image.width).toBeGreaterThan(grid.image.height);
  });

  it('cubre el mapa entero: 51 columnas alternando 35 y 34 hexes', () => {
    expect(grid.size).toEqual({ cols: 51, rows: 35 });
    expect(hexes).toHaveLength(26 * 35 + 25 * 34);
    for (const h of hexes) {
      const { col, row } = coord(h);
      expect(col).toBeGreaterThanOrEqual(0);
      expect(col).toBeLessThan(51);
      expect(row).toBeGreaterThanOrEqual(0);
      expect(row).toBeLessThan(col % 2 === 0 ? 35 : 34);
    }
  });

  it('el hex (0, 0) es el de arriba a la izquierda', () => {
    expect(coord(hex(0, 0))).toEqual({ col: 0, row: 0 });
  });

  it('todos los hexes caen dentro de la imagen', () => {
    for (const h of hexes) {
      for (const p of hexCorners(grid.layout, h)) {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(grid.image.width);
        expect(p.y).toBeLessThanOrEqual(grid.image.height);
      }
    }
  });

  it('de píxel a hex y vuelta da el mismo hex', () => {
    for (const h of hexes) {
      expect(pixelToHex(grid.layout, hexToPixel(grid.layout, h))).toEqual(h);
    }
  });

  it('las columnas van hacia la derecha y las filas hacia abajo', () => {
    const a = hexToPixel(grid.layout, fromOffset({ col: 10, row: 10 }, grid.offset));
    const right = hexToPixel(grid.layout, fromOffset({ col: 12, row: 10 }, grid.offset));
    const down = hexToPixel(grid.layout, fromOffset({ col: 10, row: 11 }, grid.offset));
    expect(right.x).toBeGreaterThan(a.x);
    expect(Math.abs(right.y - a.y)).toBeLessThan(1);
    expect(down.y).toBeGreaterThan(a.y);
    expect(Math.abs(down.x - a.x)).toBeLessThan(1);
  });

  it('las esquinas quedan a un radio del centro', () => {
    const h = fromOffset({ col: 25, row: 17 }, grid.offset);
    const c = hexToPixel(grid.layout, h);
    for (const corner of hexCorners(grid.layout, h)) {
      const d = Math.hypot(corner.x - c.x, corner.y - c.y);
      // La afín no es un hexágono perfecto: el escaneo está algo aplastado en un eje.
      expect(Math.abs(d - grid.fit.hexRadiusPx) / grid.fit.hexRadiusPx).toBeLessThan(0.02);
    }
  });

  it('Lavidian y Delvor caen en su hex', () => {
    // Centros medidos a mano sobre el escaneo y llevados al mapa girado.
    expect(coord(pixelToHex(grid.layout, { x: 1468, y: 308 }))).toEqual({ col: 8, row: 1 });
    expect(coord(pixelToHex(grid.layout, { x: 1296, y: 6022 }))).toEqual({ col: 7, row: 30 });
  });
});
