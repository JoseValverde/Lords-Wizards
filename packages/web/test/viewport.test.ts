import { describe, expect, it } from 'vitest';
import {
  clampViewport,
  fitToView,
  MAX_SCALE,
  scaleLimits,
  screenToWorld,
  worldToScreen,
  zoomAt,
} from '../src/viewport.ts';

const world = { width: 7016, height: 9921 };
const screen = { width: 1200, height: 800 };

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
