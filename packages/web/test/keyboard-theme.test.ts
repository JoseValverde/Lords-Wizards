import { describe, expect, it } from 'vitest';
import { centerHex, fromMapCoord, isMapHex, mapHexes, stepHex, toMapCoord } from '../src/mapData.ts';
import { ALIGNMENT_COLORS, alignmentOfColor, contrast, PAPER, UI_THEMES, UNOWNED_COLOR, luminance } from '../src/theme.ts';
import { keepVisible } from '../src/viewport.ts';

describe('cursor del teclado', () => {
  it('empieza en un hex del mapa', () => {
    expect(isMapHex(centerHex)).toBe(true);
  });

  it('las flechas cambian de columna y de fila', () => {
    const { col, row } = toMapCoord(centerHex);
    expect(toMapCoord(stepHex(centerHex, 'ArrowRight'))).toEqual({ col: col + 1, row });
    expect(toMapCoord(stepHex(centerHex, 'ArrowLeft'))).toEqual({ col: col - 1, row });
    expect(toMapCoord(stepHex(centerHex, 'ArrowUp'))).toEqual({ col, row: row - 1 });
    expect(toMapCoord(stepHex(centerHex, 'ArrowDown'))).toEqual({ col, row: row + 1 });
  });

  it('no sale del mapa', () => {
    const cols = mapHexes.map((h) => toMapCoord(h).col);
    const rows = mapHexes.map((h) => toMapCoord(h).row);
    const corner = fromMapCoord(Math.min(...cols), Math.min(...rows));
    expect(isMapHex(corner)).toBe(true);
    expect(stepHex(corner, 'ArrowLeft')).toEqual(corner);
    expect(stepHex(corner, 'ArrowUp')).toEqual(corner);
  });

  it('la vista se mueve solo si el hex queda fuera', () => {
    const v = { x: 0, y: 0, scale: 1 };
    const screen = { width: 800, height: 600 };
    expect(keepVisible(v, { x: 400, y: 300 }, screen, 50)).toBe(v);
    expect(keepVisible(v, { x: 900, y: 300 }, screen, 50)).toEqual({ x: -150, y: 0, scale: 1 });
    expect(keepVisible(v, { x: 10, y: 20 }, screen, 50)).toEqual({ x: 40, y: 30, scale: 1 });
  });
});

describe('tema', () => {
  it('el texto se lee con contraste AA en los dos temas', () => {
    for (const t of Object.values(UI_THEMES)) {
      for (const bg of [t.panel, t.field, t.raised, t.bar]) {
        expect(contrast(t.ink, bg)).toBeGreaterThanOrEqual(7);
        expect(contrast(t.muted, bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t.accent, t.panel)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t.bad, t.panel)).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(t.onAccent, t.accent)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('los bandos se distinguen también por luminosidad', () => {
    expect(Math.abs(luminance(ALIGNMENT_COLORS.order) - luminance(ALIGNMENT_COLORS.chaos))).toBeGreaterThan(0.1);
  });

  it('el bando se saca del color de la ficha', () => {
    expect(alignmentOfColor(ALIGNMENT_COLORS.chaos)).toBe('chaos');
    expect(alignmentOfColor(UNOWNED_COLOR)).toBeNull();
    expect(contrast(PAPER, '#000000')).toBeGreaterThan(15);
  });
});
