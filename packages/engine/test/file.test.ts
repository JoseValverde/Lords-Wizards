import { describe, expect, it } from 'vitest';
import type { Command } from '../src/events.ts';
import { continuation, GAME_FILE_FORMAT, parseGameFile, readGameFile, toGameFile } from '../src/file.ts';
import { createGame, dispatch, undo, type Game } from '../src/game.ts';

function run(game: Game, ...commands: Command[]): Game {
  return commands.reduce((g, c) => {
    const r = dispatch(g, c);
    if (!r.ok) throw new Error(r.error);
    return r.game;
  }, game);
}

const setup = (): Game =>
  run(
    createGame('fichero'),
    { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' },
    { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
    { type: 'adjustGold', playerId: 'orden', amount: 195, reason: 'Tesoro inicial' },
    { type: 'placeUnit', owner: 'caos', kind: 'lord', hex: { q: 8, r: -3 } },
  );

const played = (): Game =>
  run(
    setup(),
    { type: 'moveUnit', unitId: 'u1', to: { q: 9, r: -3 } },
    { type: 'rollDice', count: 2, purpose: 'combate' },
    { type: 'transferGold', from: 'orden', to: 'caos', amount: 20 },
    { type: 'advanceTurn' },
  );

/** Ida y vuelta por JSON, como al guardar y abrir un fichero. */
const viaJson = (game: Game) => JSON.parse(JSON.stringify(toGameFile(game, { name: 'Prueba', setupSteps: 4 }))) as Record<string, unknown>;

describe('fichero de partida', () => {
  it('guarda y vuelve a abrir la misma partida', () => {
    const game = played();
    const result = parseGameFile(JSON.stringify(toGameFile(game, { name: 'Estreno', setupSteps: 4, savedAt: new Date('2026-10-16T12:00:00Z') })));
    if (!result.ok) throw new Error(result.error);
    expect(result.file).toMatchObject({ format: GAME_FILE_FORMAT, name: 'Estreno', setupSteps: 4, savedAt: '2026-10-16T12:00:00.000Z' });
    expect(result.game.state).toEqual(game.state);
    // La partida abierta sigue igual: la siguiente tirada sale lo mismo en las dos.
    expect(dispatch(result.game, { type: 'rollDice', count: 3 })).toEqual(dispatch(game, { type: 'rollDice', count: 3 }));
  });

  it('rechaza un fichero con una tirada retocada', () => {
    const data = viaJson(played());
    const history = data.history as { type: string; values?: number[] }[][];
    const roll = history.flat().find((e) => e.type === 'DiceRolled')!;
    roll.values = roll.values!.map((v) => (v === 6 ? 5 : 6));
    const result = readGameFile(data);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/se ha modificado/);
  });

  it('rechaza ficheros que no son partidas o están rotos', () => {
    expect(parseGameFile('no es json')).toMatchObject({ ok: false, error: expect.stringMatching(/JSON/) });
    expect(readGameFile({ format: 'otra-cosa' })).toMatchObject({ ok: false });
    expect(readGameFile({ ...viaJson(played()), version: 99 })).toMatchObject({ ok: false, error: expect.stringMatching(/Versión/) });
    expect(readGameFile({ ...viaJson(played()), setupSteps: 50 })).toMatchObject({ ok: false, error: expect.stringMatching(/preparación/) });
  });

  it('rechaza eventos mal formados o imposibles', () => {
    const withEvent = (event: unknown) => {
      const data = viaJson(played());
      (data.history as unknown[][]).push([event]);
      return readGameFile(data);
    };
    expect(withEvent({ type: 'Teletransporte' })).toMatchObject({ ok: false, error: expect.stringMatching(/desconocido/) });
    expect(withEvent({ type: 'GoldTransferred', from: 'orden', to: 'caos', amount: -50 })).toMatchObject({ ok: false });
    expect(withEvent({ type: 'UnitPlaced', unitId: 'u9', owner: 'caos', kind: 'hobbit', hex: { q: 0, r: 0 } })).toMatchObject({ ok: false });
    // Bien formado pero imposible: mover una ficha que no existe, o saltarse turnos.
    expect(withEvent({ type: 'UnitMoved', unitId: 'u99', to: { q: 0, r: 0 } })).toMatchObject({ ok: false, error: expect.stringMatching(/rehacer/) });
    expect(withEvent({ type: 'TurnAdvanced', turn: 9 })).toMatchObject({ ok: false, error: expect.stringMatching(/Salto de turno/) });
  });
});

describe('continuar una partida a distancia', () => {
  it('cuenta las órdenes nuevas cuando el fichero continúa la partida', () => {
    const mine = setup();
    const theirs = played();
    expect(continuation(mine, theirs)).toBe(4);
    expect(continuation(theirs, theirs)).toBe(0);
  });

  it('detecta una partida distinta o una que ha deshecho algo', () => {
    const mine = played();
    expect(continuation(mine, undo(mine, 2))).toBeNull();
    expect(continuation(mine, run(undo(mine), { type: 'rollDice', count: 1 }))).toBeNull();
    expect(continuation(mine, createGame('otra'))).toBeNull();
  });
});
