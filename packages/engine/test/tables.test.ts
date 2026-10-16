import { describe, expect, it } from 'vitest';
import { CRT, CRT_COLUMNS, crtColumnIndex, crtResult, shiftColumn } from '../src/combat.ts';
import { canStep, defenseColumnShift, defenseStrength, stepCost, TERRAIN, type MoveStep } from '../src/terrain.ts';
import { unitType } from '../src/units.ts';

const label = (index: number) => CRT_COLUMNS[index]!.label;
const column = (difference: number, shiftLeft = 0) => label(shiftColumn(crtColumnIndex(difference), -shiftLeft));
const defense = (...ids: string[]) => ids.map((id) => unitType(id)!.defense);
const attack = (...ids: string[]) => ids.reduce((sum, id) => sum + unitType(id)!.attack, 0);
const times = <T>(n: number, x: T): T[] => Array(n).fill(x);

describe('tabla de combate', () => {
  it('tiene once columnas de seis resultados', () => {
    expect(CRT_COLUMNS).toHaveLength(11);
    expect(CRT.every((c) => c.length === 6)).toBe(true);
  });

  it('cada diferencia cae en una sola columna, sin huecos', () => {
    expect(column(-100)).toBe('−25 o menos');
    expect(column(-25)).toBe('−25 o menos');
    expect(column(-24)).toBe('−24 a −16');
    expect(column(-8)).toBe('−15 a −8');
    expect(column(-1)).toBe('−7 a −1');
    expect(column(0)).toBe('0');
    expect(column(7)).toBe('1 a 7');
    expect(column(8)).toBe('8 a 15');
    expect(column(42)).toBe('34 a 42');
    expect(column(43)).toBe('43 o más');
    for (let d = -60; d <= 60; d++) expect(crtColumnIndex(d)).toBeGreaterThanOrEqual(0);
  });

  it('desplazar no se sale de la tabla', () => {
    expect(shiftColumn(0, -3)).toBe(0);
    expect(shiftColumn(10, 2)).toBe(10);
  });

  it('coincide con la hoja en las esquinas y en algunas casillas sueltas', () => {
    expect(crtResult(0, 1)).toEqual({ attacker: 6, defender: 0 });
    expect(crtResult(0, 6)).toEqual({ attacker: 2, defender: 1 });
    expect(crtResult(4, 6)).toEqual({ attacker: 0, defender: 2 });
    expect(crtResult(5, 4)).toEqual({ attacker: 1, defender: 2 });
    expect(crtResult(10, 1)).toEqual({ attacker: 1, defender: 4 });
    expect(crtResult(10, 6)).toEqual({ attacker: 0, defender: 10 });
  });

  it('cuanto más a la derecha, menos pierde el atacante y más el defensor', () => {
    for (let die = 1; die <= 6; die++) {
      for (let c = 1; c < CRT.length; c++) {
        expect(crtResult(c, die).attacker).toBeLessThanOrEqual(crtResult(c - 1, die).attacker);
        expect(crtResult(c, die).defender).toBeGreaterThanOrEqual(crtResult(c - 1, die).defender);
      }
    }
  });
});

describe('ejemplos de combate del reglamento', () => {
  it('8c: 18 contra 13 es la columna "1 a 7"', () => {
    expect(column(18 - 13)).toBe('1 a 7');
  });

  it('8c.2: 33 contra 24, dado 3; luego 29 contra 15, dado 5', () => {
    expect(column(33 - 24)).toBe('8 a 15');
    expect(crtResult(crtColumnIndex(33 - 24), 3)).toEqual({ attacker: 1, defender: 3 });
    expect(column(29 - 15)).toBe('8 a 15');
    expect(crtResult(crtColumnIndex(29 - 15), 5)).toEqual({ attacker: 0, defender: 3 });
  });

  it('8e: una 5-4-3 contra una 4-3-3 en montaña pasa a la columna "0"', () => {
    const shift = defenseColumnShift({ terrain: 'mountain', position: 'open' });
    expect(column(attack('man-heavy-infantry') - defenseStrength(defense('man-light-infantry'), { position: 'open' }), shift)).toBe('0');
  });

  it('8e.2: sin ventaja de río si un atacante no lo cruza, pero con la del bosque', () => {
    // Dos 5-4-8 en bosque; dos 5-4-3 atacan cruzando el río y una 2-2-4 por un lado sin río.
    const def = defenseStrength(defense('man-medium-horse', 'man-medium-horse'), { position: 'open' });
    const att = attack('man-heavy-infantry', 'man-heavy-infantry', 'man-bow');
    expect(def).toBe(8);
    expect(defenseColumnShift({ terrain: 'woods', position: 'open', river: 'some' })).toBe(1);
    expect(column(att - def, defenseColumnShift({ terrain: 'woods', position: 'open', river: 'some' }))).toBe('0');
    // Si todos cruzaran el río, serían dos columnas.
    expect(defenseColumnShift({ terrain: 'woods', position: 'open', river: 'all' })).toBe(2);
  });

  it('9f: cinco 4-5-2 dentro de un castillo defienden con 30', () => {
    expect(defenseStrength(defense(...times(5, 'dwarf-light-infantry')), { position: 'castle' })).toBe(30);
  });

  it('9f: las fichas de la ciudad defienden con 29', () => {
    const units = [...times(3, 'man-light-infantry'), ...times(2, 'troll'), 'man-crossbow'];
    expect(defenseStrength(defense(...units), { position: 'city' })).toBe(29);
  });

  it('9i: en el ataque "en rosquilla" la ciudad pierde el +1, pero no la columna', () => {
    const units = defense('man-light-infantry', 'man-light-infantry');
    expect(defenseStrength(units, { position: 'city', doughnut: true })).toBe(6);
    expect(defenseColumnShift({ terrain: 'city', position: 'city', doughnut: true })).toBe(1);
  });

  it('9k: cinco 4-3-3 contra tres 4-5-2 en un castillo usan la columna "−7 a −1"', () => {
    const def = defenseStrength(defense(...times(3, 'dwarf-light-infantry')), { position: 'castle' });
    const att = attack(...times(5, 'man-light-infantry'));
    expect([att, def]).toEqual([20, 18]);
    expect(column(att - def, defenseColumnShift({ terrain: 'city', position: 'castle' }))).toBe('−7 a −1');
  });
});

/** Recorre los pasos y devuelve los MP que quedan, o null si un paso no se puede dar. */
function walk(mp: number, steps: MoveStep[]): number | null {
  let left = mp;
  for (const [i, s] of steps.entries()) {
    const cost = stepCost(s);
    if (!canStep(left, cost, i === 0 && steps.length === 1)) return null;
    left = Math.max(0, left - cost!);
  }
  return left;
}

describe('tabla de terreno', () => {
  it('coincide con la hoja', () => {
    expect(TERRAIN.clear.moveCost).toBe(1);
    expect(TERRAIN.woods).toMatchObject({ moveCost: 2, columnShift: 1 });
    expect(TERRAIN.desert).toMatchObject({ moveCost: 2, columnShift: 0 });
    expect(TERRAIN.mountain).toMatchObject({ moveCost: 3, columnShift: 1 });
    expect(TERRAIN.swamp).toMatchObject({ moveCost: 3, columnShift: 1 });
    expect(TERRAIN.city).toMatchObject({ moveCost: 0.5, columnShift: 1, defensePerUnit: 1 });
    expect(TERRAIN.sea.moveCost).toBeNull();
  });
});

describe('ejemplos de movimiento del reglamento', () => {
  it('7b: la caballería ligera llega con medio MP y no puede entrar en el bosque', () => {
    const steps: MoveStep[] = [
      { terrain: 'clear' },
      { terrain: 'clear' },
      { terrain: 'mountain' },
      { terrain: 'desert' },
      // Primer hex de carretera: se entra desde fuera, así que se paga el terreno.
      { terrain: 'clear' },
      { terrain: 'clear', alongRoad: true },
      { terrain: 'clear', alongRoad: true },
      { terrain: 'clear', alongRoad: true },
    ];
    expect(walk(unitType('man-light-horse')!.move, steps)).toBe(0.5);
    expect(walk(unitType('man-light-horse')!.move, [...steps, { terrain: 'woods' }])).toBeNull();
  });

  it('7b.2: el camino solo vale si se viene por él', () => {
    const elf = unitType('elf-infantry')!.move;
    expect(walk(elf, [{ terrain: 'woods' }, { terrain: 'woods' }])).toBe(0);
    expect(stepCost({ terrain: 'mountain', alongTrail: true })).toBe(1);
  });

  it('7b.3: la 5-4-8 no puede cruzar el río al bosque con 3 MP', () => {
    const steps: MoveStep[] = [
      { terrain: 'woods' },
      { terrain: 'woods', alongTrail: true },
      { terrain: 'woods', alongTrail: true },
      { terrain: 'clear' },
    ];
    expect(walk(8, steps)).toBe(3);
    expect(stepCost({ terrain: 'woods', river: 'river' })).toBe(4);
    expect(walk(8, [...steps, { terrain: 'woods', river: 'river' }])).toBeNull();
  });

  it('7b.31: por un puente el río no cuesta de más', () => {
    const steps: MoveStep[] = [
      { terrain: 'clear' },
      { terrain: 'clear', alongRoad: true },
      { terrain: 'clear', alongRoad: true },
      { terrain: 'clear', alongRoad: true, river: 'bridge' },
      { terrain: 'clear', alongRoad: true },
    ];
    expect(walk(3, steps)).toBe(0);
  });

  it('7b.5: una ficha siempre puede mover un hex si es lo único que mueve', () => {
    expect(stepCost({ terrain: 'mountain', river: 'river' })).toBe(5);
    expect(walk(unitType('man-bow')!.move, [{ terrain: 'mountain', river: 'river' }])).toBe(0);
  });

  it('7b.6: entrar en una ciudad cuesta medio MP venga de donde venga', () => {
    expect(stepCost({ terrain: 'city' })).toBe(0.5);
    expect(stepCost({ terrain: 'city', alongTrail: true })).toBe(0.5);
  });
});
