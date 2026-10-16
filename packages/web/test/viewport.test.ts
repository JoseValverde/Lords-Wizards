import { describe, expect, it } from 'vitest';
import {
  clampViewport,
  fitToView,
  MAX_SCALE,
  pickDownsample,
  scaleLimits,
  screenToWorld,
  visibleTiles,
  worldToScreen,
  zoomAt,
  type TileManifest,
} from '../src/viewport.ts';

const world = { width: 7016, height: 9921 };
const screen = { width: 1200, height: 800 };
const manifest: TileManifest = { width: 7016, height: 9921, tileSize: 512, downsamples: [1, 2, 4, 8, 16], baseDownsample: 16 };

describe('vista del mapa', () => {
  it('encaja el mapa entero centrado', () => {
    const v = fitToView(world, screen, 16);
    expect(world.height * v.scale).toBeCloseTo(800 - 32);
    const center = worldToScreen(v, { x: world.width / 2, y: world.height / 2 });
    expect(center.x).toBeCloseTo(600);
    expect(center.y).toBeCloseTo(400);
  });

  it('pantalla y mundo van y vuelven', () => {
    const v = { x: -300, y: 120, scale: 0.37 };
    const p = { x: 412, y: 8360 };
    const back = screenToWorld(v, worldToScreen(v, p));
    expect(back.x).toBeCloseTo(p.x);
    expect(back.y).toBeCloseTo(p.y);
  });

  it('el zoom deja quieto el punto bajo el cursor', () => {
    const v = fitToView(world, screen);
    const anchor = { x: 300, y: 500 };
    const before = screenToWorld(v, anchor);
    const zoomed = zoomAt(v, anchor, 3, scaleLimits(world, screen));
    const after = screenToWorld(zoomed, anchor);
    expect(zoomed.scale).toBeCloseTo(v.scale * 3);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it('el zoom tiene tope por arriba y por abajo', () => {
    const limits = scaleLimits(world, screen);
    const v = fitToView(world, screen);
    expect(zoomAt(v, { x: 0, y: 0 }, 1e6, limits).scale).toBe(MAX_SCALE);
    expect(zoomAt(v, { x: 0, y: 0 }, 1e-6, limits).scale).toBeCloseTo(limits.min);
  });

  it('no deja perder el mapa de vista', () => {
    const v = clampViewport({ x: 50000, y: -90000, scale: 0.5 }, world, screen, 120);
    expect(v.x).toBe(1200 - 120);
    expect(v.y).toBe(120 - world.height * 0.5);
  });
});

describe('teselas', () => {
  it('elige el nivel según el zoom y la densidad de la pantalla', () => {
    expect(pickDownsample(2, 1, manifest.downsamples)).toBe(1);
    expect(pickDownsample(0.5, 1, manifest.downsamples)).toBe(2);
    expect(pickDownsample(0.5, 2, manifest.downsamples)).toBe(1);
    expect(pickDownsample(0.1, 1, manifest.downsamples)).toBe(8);
    expect(pickDownsample(0.01, 1, manifest.downsamples)).toBe(16);
  });

  it('con el mapa entero a la vista basta con pocas teselas', () => {
    const v = fitToView(world, screen);
    const d = pickDownsample(v.scale, 1, manifest.downsamples);
    const tiles = visibleTiles(v, screen, manifest, d);
    expect(d).toBe(8);
    expect(tiles).toHaveLength(2 * 3);
  });

  it('cubre la pantalla y recorta las teselas del borde', () => {
    // Esquina inferior derecha del mapa a tamaño real.
    const v = { x: screen.width - world.width, y: screen.height - world.height, scale: 1 };
    const tiles = visibleTiles(v, screen, manifest, 1);
    const last = tiles.find((t) => t.col === 13 && t.row === 19);
    expect(last).toMatchObject({ width: 7016 - 13 * 512, height: 9921 - 19 * 512 });
    for (const t of tiles) {
      expect(t.left + t.width).toBeLessThanOrEqual(world.width);
      expect(t.top + t.height).toBeLessThanOrEqual(world.height);
    }
  });

  it('fuera del mapa no pide teselas', () => {
    expect(visibleTiles({ x: 5000, y: 0, scale: 1 }, screen, manifest, 1)).toEqual([]);
  });
});
