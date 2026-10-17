import { createGame, dispatch, undoableSteps, type Command, type Game } from '@lw/engine';
import { describe, expect, it } from 'vitest';
import { buildLog, listUnits, rulesForRoll } from '../src/log.ts';
import { fromMapCoord } from '../src/mapData.ts';
import { openWindow, raiseWindow } from '../src/RuleWindows.tsx';
import { ALL_RULES, rule } from '../src/rules.ts';

function run(game: Game, ...commands: Command[]): Game {
  return commands.reduce((g, c) => {
    const r = dispatch(g, c);
    if (!r.ok) throw new Error(r.error);
    return r.game;
  }, game);
}

const LAVIDIAN = fromMapCoord(8, 1);
const nameOf = (h: { q: number; r: number }) => (h.q === LAVIDIAN.q && h.r === LAVIDIAN.r ? 'Lavidian' : undefined);

const setup = (): Game =>
  run(
    createGame('registro'),
    { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
    { type: 'adjustGold', playerId: 'caos', amount: 195, reason: 'Tesoro inicial' },
    { type: 'placeUnit', owner: 'caos', kind: 'man-crossbow', hex: LAVIDIAN },
    { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: LAVIDIAN },
    { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: LAVIDIAN },
    { type: 'placeUnit', owner: 'caos', kind: 'lord', hex: LAVIDIAN },
  );

describe('registro', () => {
  it('resume la preparación en una sola entrada', () => {
    const game = setup();
    const log = buildLog(game.history, undoableSteps(game), nameOf);
    expect(log).toHaveLength(1);
    expect(log[0]!.text).toMatch(/Se prepara la mesa/);
    expect(log[0]!.details[0]).toBe('Caos, 195 GT de tesoro; en Lavidian (8, 1): Lord, infantería ligera ×2 y ballesteros.');
    expect(log[0]!.rules).toContain('23');
  });

  it('explica cada orden, de la más reciente a la más antigua, con sus reglas', () => {
    const start = setup();
    const game = run(
      start,
      { type: 'moveUnits', unitIds: ['u2', 'u3'], to: fromMapCoord(9, 1) },
      { type: 'rollDice', count: 2, purpose: 'combate' },
      { type: 'advanceTurn' },
      { type: 'advanceTurn' },
    );
    const log = buildLog(game.history, undoableSteps(start), nameOf);
    expect(log.map((e) => e.text)).toEqual([
      'Empieza el turno 3 del año 1, en Cardinal.',
      'Empieza el turno 2 del año 1, en Bluebird.',
      expect.stringMatching(/^Tirada para combate: \d \+ \d = \d+\.$/),
      'Caos mueve 2 fichas de Lavidian (8, 1) al hex 9, 1.',
      'Se prepara la mesa de la partida de estreno.',
    ]);
    // Al pasar del turno 2 al 3 terminó Bluebird: tocaba cobrar ingresos.
    expect(log[0]!.rules).toEqual(['15', '17']);
    expect(log[0]!.details[0]).toMatch(/terminó Bluebird/);
    expect(log[1]!.rules).toEqual(['15']);
    expect(log[2]!.rules).toEqual(['8', 'crt']);
    expect(log[3]!.rules).toEqual(['7', '7a.2']);
    expect(log[3]!.details).toEqual(['Se mueven: infantería ligera ×2.', 'Se quedan en Lavidian (8, 1): Lord y ballesteros.']);
  });

  it('avisa de la atrición al cerrar el turno 6', () => {
    const start = setup();
    let game = start;
    for (let i = 0; i < 6; i++) game = run(game, { type: 'advanceTurn' });
    const [last] = buildLog(game.history, undoableSteps(start), nameOf);
    expect(last!.text).toBe('Empieza el turno 7 del año 1, en Albatross.');
    expect(last!.rules).toEqual(['15', '17', '14']);
  });

  it('lista unidades agrupadas', () => {
    expect(listUnits(['lord', 'man-light-infantry', 'man-light-infantry', 'man-crossbow'])).toBe('Lord, infantería ligera ×2 y ballesteros');
    expect(listUnits(['wizard'])).toBe('Wizard');
  });

  it('cuenta las bajas de una ronda y la retirada', () => {
    const game = setup();
    const ids = Object.keys(game.state.units);
    const after = run(
      game,
      { type: 'removeUnits', unitIds: ids.slice(1, 3) },
      { type: 'moveUnits', unitIds: [ids[0]!], to: fromMapCoord(8, 3), reason: 'retreat' },
    );
    const log = buildLog(after.history, undoableSteps(game), nameOf);
    expect(log[0]!.text).toBe('Ballesteros de Caos se retira de Lavidian (8, 1) al hex 8, 3.');
    expect(log[0]!.rules).toEqual(['8c']);
    expect(log[1]!.text).toBe('Caen 2 fichas: infantería ligera ×2 de Caos.');
  });

  it('elige las reglas de una tirada por su motivo', () => {
    expect(rulesForRoll('Combate en Gelken')).toEqual(['8', 'crt']);
    expect(rulesForRoll('retirada')).toEqual(['8c']);
    expect(rulesForRoll('contratar un dragón rojo')).toEqual(['13']);
    expect(rulesForRoll('')).toEqual([]);
  });
});

describe('referencias de reglas', () => {
  it('todas tienen resumen y página dentro del PDF', () => {
    for (const r of ALL_RULES) {
      expect(r.summary.length).toBeGreaterThan(0);
      expect(r.pdfPage).toBeGreaterThanOrEqual(19);
      expect(r.pdfPage).toBeLessThanOrEqual(95);
      // Las reglas del libro empiezan en la página 19 del PDF, que es la 1 impresa.
      if (r.page !== null) expect(r.pdfPage).toBe(r.page + 18);
    }
  });

  it('una regla desconocida es un error', () => {
    expect(() => rule('99')).toThrow();
  });
});

describe('ventanas de reglas', () => {
  const viewport = { width: 1400, height: 900 };

  it('abrir dos veces la misma regla no la duplica, la sube', () => {
    let open = openWindow([], '7', viewport);
    open = openWindow(open, '8', viewport);
    open = openWindow(open, '7', viewport);
    expect(open.map((w) => w.id)).toEqual(['7', '8']);
    expect(open[0]!.z).toBeGreaterThan(open[1]!.z);
  });

  it('subir una ventana no cambia el orden de la lista', () => {
    const open = openWindow(openWindow([], '7', viewport), '8', viewport);
    const raised = raiseWindow(open, '7');
    expect(raised.map((w) => w.id)).toEqual(['7', '8']);
    expect(raised[0]!.z).toBeGreaterThan(raised[1]!.z);
  });
});
