import { createGame, dispatch, type Command, type Game } from '@lw/engine';
import { describe, expect, it } from 'vitest';
import { rollHistory } from '../src/panels/DicePanel.tsx';
import { trackDigits } from '../src/panels/GoldTrack.tsx';
import { phasesOf } from '../src/panels/TurnGuide.tsx';

function run(game: Game, ...commands: Command[]): Game {
  return commands.reduce((g, c) => {
    const r = dispatch(g, c);
    if (!r.ok) throw new Error(r.error);
    return r.game;
  }, game);
}

describe('pista de Talentos de Oro', () => {
  it('marca centenas, decenas y unidades como en el tablero', () => {
    // Ejemplo de la regla 6a: 142 GT son 100 + 40 + 2.
    expect(trackDigits(142)).toEqual([1, 4, 2]);
    expect(trackDigits(0)).toEqual([0, 0, 0]);
    expect(trackDigits(195)).toEqual([1, 9, 5]);
  });

  it('se queda en 999 si hay más de lo que cabe', () => {
    expect(trackDigits(1250)).toEqual([9, 9, 9]);
  });
});

describe('historial de tiradas', () => {
  it('lista las tiradas de la más reciente a la más antigua, con su turno', () => {
    const game = run(
      createGame('dados'),
      { type: 'rollDice', count: 1, purpose: 'primera' },
      { type: 'advanceTurn' },
      { type: 'advanceTurn' },
      { type: 'rollDice', count: 2, purpose: 'combate' },
    );
    const rolls = rollHistory(game.history);
    expect(rolls.map((r) => [r.turn, r.purpose, r.values.length])).toEqual([
      [3, 'combate', 2],
      [1, 'primera', 1],
    ]);
  });
});

describe('fases del turno', () => {
  it('la atrición va después del combate y antes de cobrar y contratar', () => {
    expect(phasesOf(6).map((p) => p.id)).toEqual(['move', 'legends', 'combat', 'attrition', 'hire']);
    expect(phasesOf(5).map((p) => p.id)).toEqual(['move', 'legends', 'combat', 'hire']);
  });
});
