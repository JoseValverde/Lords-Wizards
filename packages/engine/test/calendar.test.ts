import { describe, expect, it } from 'vitest';
import { LAST_TURN, turnInfo } from '../src/calendar.ts';

describe('calendario', () => {
  it('la partida dura 3 años de 18 turnos', () => {
    expect(LAST_TURN).toBe(54);
  });

  it('el turno 1 es el primero de Bluebird del año 1', () => {
    expect(turnInfo(1)).toMatchObject({ year: 1, turnOfYear: 1, month: 1, monthName: 'Bluebird', endsMonth: false });
  });

  it('cada mes tiene dos turnos y cobra al acabar', () => {
    expect(turnInfo(2)).toMatchObject({ month: 1, endsMonth: true });
    expect(turnInfo(3)).toMatchObject({ month: 2, monthName: 'Cardinal', endsMonth: false });
  });

  it('hay atrición al final de los turnos 6, 12 y 18 de cada año (regla 15)', () => {
    const attritionTurns = Array.from({ length: LAST_TURN }, (_, i) => i + 1).filter((t) => turnInfo(t).attrition);
    expect(attritionTurns).toEqual([6, 12, 18, 24, 30, 36, 42, 48, 54]);
    expect(turnInfo(6).monthName).toBe('Dove');
    expect(turnInfo(18).monthName).toBe('Robin');
  });

  it('el turno 19 abre el año 2 y el 54 cierra la partida en Robin', () => {
    expect(turnInfo(19)).toMatchObject({ year: 2, turnOfYear: 1, monthName: 'Bluebird' });
    expect(turnInfo(54)).toMatchObject({ year: 3, turnOfYear: 18, monthName: 'Robin' });
  });

  it('rechaza turnos fuera de partida', () => {
    expect(() => turnInfo(0)).toThrow();
    expect(() => turnInfo(55)).toThrow();
    expect(() => turnInfo(1.5)).toThrow();
  });
});
