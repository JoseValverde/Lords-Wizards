import { describe, expect, it } from 'vitest';
import type { BattleOdds, Unit } from '@lw/engine';
import { strengthPartsText, summarize } from '../src/combatSummary.ts';

const unit = (id: string, kind: string): Unit => ({ id, kind, owner: 'orden', hex: { q: 0, r: 0 }, z: 0 }) as unknown as Unit;

const odds = {
  attackers: [unit('a1', 'man-light-infantry'), unit('a2', 'man-heavy-infantry'), unit('l1', 'lord')],
  defenders: [unit('d1', 'troll'), unit('d2', 'man-crossbow')],
  perUnit: { attack: { a1: 4, a2: 5, l1: 0 }, defense: { d1: 7, d2: 4 } },
} as unknown as BattleOdds;

describe('resumen de combate', () => {
  it('fuerza y fichas antes y después de marcar bajas', () => {
    const none = summarize(odds, 'attacker', []);
    expect([none.unitsBefore, none.unitsAfter, none.strengthBefore, none.strengthAfter]).toEqual([3, 3, 9, 9]);
    const some = summarize(odds, 'attacker', ['a2']);
    expect([some.unitsAfter, some.strengthAfter, some.strengthBefore]).toEqual([2, 4, 9]);
    expect(some.leaders).toHaveLength(1);
    expect(some.leaders[0]!.stays).toBe(true);
    const def = summarize(odds, 'defender', ['d1', 'd2']);
    expect([def.unitsAfter, def.strengthAfter, def.remaining]).toEqual([0, 0, []]);
  });

  it('el desglose solo aparece si hay algo más que lo impreso', () => {
    expect(strengthPartsText({ printed: 8, items: 0, terrain: 0 })).toBeNull();
    expect(strengthPartsText({ printed: 8, items: -2, terrain: 3 })).toBe('8 impresa − 2 de objetos + 3 de terreno');
  });
});
