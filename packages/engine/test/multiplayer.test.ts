import { describe, expect, it } from 'vitest';
import { parseGameFile, toGameFile } from '../src/file.ts';
import { activePlayer, endCondition, isOut, standings, survivors } from '../src/flow.ts';
import { createGame, MAX_PLAYERS, replay, type Game } from '../src/game.ts';
import type { Alignment } from '../src/state.ts';
import { DELVOR, NEAR, rejection, run } from './helpers.ts';

/** Tres jugadores con Lord y Wizard cada uno, en el orden dado. */
function three(): Game {
  const seats: [string, Alignment][] = [['a', 'order'], ['b', 'chaos'], ['c', 'neutral']];
  let game = createGame('tres');
  for (const [id, alignment] of seats) game = run(game, { type: 'joinPlayer', playerId: id, name: id.toUpperCase(), alignment });
  seats.forEach(([id], i) => {
    const hex = { q: DELVOR.q + i * 2, r: DELVOR.r };
    game = run(game, { type: 'placeUnit', owner: id, kind: 'lord', hex }, { type: 'placeUnit', owner: id, kind: 'wizard', hex });
  });
  return game;
}

describe('más de dos jugadores', () => {
  it('admite hasta seis, con dos jugadores como mucho de cada alineamiento (regla 20)', () => {
    expect(MAX_PLAYERS).toBe(6);
    let game = createGame('seis');
    const alignments: Alignment[] = ['order', 'order', 'neutral', 'neutral', 'chaos', 'chaos'];
    alignments.forEach((alignment, i) => {
      game = run(game, { type: 'joinPlayer', playerId: `p${i}`, name: `P${i}`, alignment });
    });
    expect(game.state.playerOrder).toHaveLength(6);
    expect(rejection(game, { type: 'joinPlayer', playerId: 'p6', name: 'Otro', alignment: 'chaos' })).toMatch(/como mucho 6/);
  });

  it('da a cada jugador del mismo alineamiento un juego de fichas distinto', () => {
    const game = run(
      createGame('juegos'),
      { type: 'joinPlayer', playerId: 'a', name: 'A', alignment: 'order' },
      { type: 'joinPlayer', playerId: 'b', name: 'B', alignment: 'order' },
      { type: 'joinPlayer', playerId: 'c', name: 'C', alignment: 'chaos' },
    );
    expect(game.state.players.a!.set ?? 1).toBe(1);
    expect(game.state.players.b!.set).toBe(2);
    expect(game.state.players.c!.set ?? 1).toBe(1);
    const third = { type: 'joinPlayer', playerId: 'd', name: 'D', alignment: 'order' } as const;
    expect(rejection(game, third)).toMatch(/dos/);
    expect(rejection(game, { ...third, playerId: 'e', alignment: 'chaos', set: 1 })).toMatch(/juego de fichas/);
  });

  it('el juego de fichas viaja en el fichero y se recupera al repetir la partida', () => {
    const game = run(
      createGame('fichero'),
      { type: 'joinPlayer', playerId: 'a', name: 'A', alignment: 'order' },
      { type: 'joinPlayer', playerId: 'b', name: 'B', alignment: 'order' },
    );
    const parsed = parseGameFile(JSON.stringify(toGameFile(game, { name: 'prueba', setupSteps: 0 })));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(replay(parsed.file.history).players.b!.set).toBe(2);
  });

  it('los turnos pasan por los tres jugadores y luego se espera al turno siguiente', () => {
    let game = run(three(), { type: 'setMode', mode: 'referee' });
    const seen: (string | null)[] = [];
    for (let i = 0; i < 3; i++) {
      seen.push(activePlayer(game.state));
      game = run(game, { type: 'endTurn' });
    }
    expect(seen).toEqual(['a', 'b', 'c']);
    expect(game.state.phase).toBe('done');
    game = run(game, { type: 'advanceTurn' });
    expect(activePlayer(game.state)).toBe('a');
  });

  it('en el Básico, quien pierde todos sus líderes sale de la partida y no tiene turno', () => {
    let game = three();
    const bLeaders = Object.values(game.state.units).filter((u) => u.owner === 'b');
    game = run(game, ...bLeaders.map((u) => ({ type: 'removeUnit', unitId: u.id }) as const), { type: 'setMode', mode: 'referee' });
    expect(isOut(game.state, 'b')).toBe(true);
    expect(survivors(game.state)).toEqual(['a', 'c']);
    expect(endCondition(game.state)).toBeNull();
    game = run(game, { type: 'endTurn' });
    expect(activePlayer(game.state)).toBe('c');
    game = run(game, { type: 'endTurn' });
    expect(game.state.phase).toBe('done');
    game = run(game, { type: 'advanceTurn' });
    expect(activePlayer(game.state)).toBe('a');
  });

  it('el primer jugador del turno nuevo es el primero que sigue en la partida', () => {
    let game = run(three(), { type: 'setMode', mode: 'referee' });
    const aLeaders = Object.values(game.state.units).filter((u) => u.owner === 'a');
    game = run(game, { type: 'endTurn' }, { type: 'endTurn' }, { type: 'endTurn' });
    game = run(game, { type: 'setMode', mode: 'council' }, ...aLeaders.map((u) => ({ type: 'removeUnit', unitId: u.id }) as const), { type: 'setMode', mode: 'referee' }, { type: 'advanceTurn' });
    expect(activePlayer(game.state)).toBe('b');
  });

  it('con tres jugadores, la clasificación ordena por niveles y gana quien empata mejor (regla 16)', () => {
    const game = run(three(), { type: 'adjustGold', playerId: 'c', amount: 10, reason: 'prueba' });
    const table = standings(game.state);
    expect(table.map((s) => s.playerId)).toEqual(['c', 'a', 'b']);
  });

  it('con tres jugadores, la partida acaba si solo quedan líderes de uno', () => {
    let game = three();
    const others = Object.values(game.state.units).filter((u) => u.owner !== 'a');
    game = run(game, ...others.map((u) => ({ type: 'removeUnit', unitId: u.id }) as const));
    expect(endCondition(game.state)).toMatchObject({ reason: 'one-player', winners: ['a'] });
    void NEAR;
  });
});
