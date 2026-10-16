import { describe, expect, it } from 'vitest';
import { strengthLabel, UNIT_TYPES, unitType, type UnitType } from '../src/units.ts';

const get = (id: string): UnitType => {
  const t = unitType(id);
  if (!t) throw new Error(`Falta ${id}`);
  return t;
};

const sum = (ids: string[], field: 'cost' | 'upkeep' | 'missile'): number => ids.reduce((s, id) => s + (get(id)[field] ?? 0), 0);

describe('catálogo de unidades', () => {
  it('no repite identificadores', () => {
    expect(new Set(UNIT_TYPES.map((t) => t.id)).size).toBe(UNIT_TYPES.length);
  });

  it('cuadra con los ejemplos de coste del reglamento (regla 13)', () => {
    expect(get('man-light-infantry').cost).toBe(4);
    expect(get('man-heavy-horse').cost).toBe(10);
    // "Two Heavy Horse units and an Orcish Light Infantry ... 10+10+3=23".
    expect(sum(['man-heavy-horse', 'man-heavy-horse', 'orc-light-infantry'], 'cost')).toBe(23);
  });

  it('cuadra con el ejemplo de mantenimiento (Opcional 2a)', () => {
    // Cuatro 4-3-3, dos 5-4-3, tres 4-2-4 y un 7-8-2: 8 + 6 + 9 + 0 = 23.
    const army = [
      ...Array(4).fill('man-light-infantry'),
      ...Array(2).fill('man-heavy-infantry'),
      ...Array(3).fill('man-crossbow'),
      'ent',
    ];
    expect(army.map((id) => strengthLabel(get(id)))).toContain('7-8-2');
    expect(sum(army, 'upkeep')).toBe(23);
  });

  it('cuadra con el ejemplo de misiles (Avanzado 7b.1)', () => {
    // 3 arqueros orcos, 2 arqueros hombres, 1 ballestero y 1 gigante: 9 1/2.
    const missiles = [...Array(3).fill('orc-bow'), 'man-bow', 'man-bow', 'man-crossbow', 'giant'];
    expect(sum(missiles, 'missile')).toBe(9.5);
  });

  it('respeta las restricciones de alineamiento (regla 13c)', () => {
    const hireable = (alignment: 'order' | 'neutral' | 'chaos') =>
      UNIT_TYPES.filter((t) => t.alignments.includes(alignment)).map((t) => t.id);
    expect(hireable('order')).not.toContain('orc-bow');
    expect(hireable('chaos')).not.toContain('elf-infantry');
    expect(hireable('chaos')).toContain('troll');
    // Solo los líderes neutrales contratan enanos, narques y gigantes.
    for (const id of ['dwarf-light-infantry', 'narque', 'giant']) {
      expect(get(id).alignments).toEqual(['neutral']);
    }
    for (const a of ['order', 'neutral', 'chaos'] as const) expect(hireable(a)).toContain('man-light-infantry');
  });

  it('los líderes son 0-0-10 y las fichas de dragón vuelan', () => {
    expect(strengthLabel(get('lord'))).toBe('0-0-10');
    expect(strengthLabel(get('wizard'))).toBe('0-0-10');
    expect(strengthLabel(get('dragon-gold'))).toBe('15-15-8');
    expect(UNIT_TYPES.filter((t) => t.race === 'dragon').every((t) => t.air)).toBe(true);
  });
});
