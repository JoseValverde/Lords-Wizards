import { createGame, dispatch, type Command, type Game } from '@lw/engine';
import { describe, expect, it } from 'vitest';
import { rollHistory } from '../src/panels/DicePanel.tsx';
import { trackDigits } from '../src/panels/GoldTrack.tsx';
import { pendingEconomy } from '../src/economyFlow.ts';
import { phasesOf } from '../src/panels/TurnGuide.tsx';
import { rule } from '../src/rules.ts';
import { setupEstreno } from '../src/scenario.ts';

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
  it('todas las reglas que enlaza cada fase existen, en el Básico y en el Avanzado', () => {
    for (const turn of [1, 2, 6]) {
      for (const advanced of [false, true]) {
        for (const phase of phasesOf(turn, advanced)) for (const id of phase.rules) expect(() => rule(id), `${phase.id} ${id}`).not.toThrow();
      }
    }
  });

  it('la atrición va después del combate y antes de cobrar y contratar', () => {
    expect(phasesOf(6).map((p) => p.id)).toEqual(['move', 'legends', 'combat', 'attrition', 'hire']);
    expect(phasesOf(5).map((p) => p.id)).toEqual(['move', 'legends', 'combat', 'hire']);
  });
});

describe('lo que falta de la economía', () => {
  const advance = (game: Game, turns: number) => run(game, ...Array.from({ length: turns }, (): Command => ({ type: 'advanceTurn' })));

  it('no avisa de nada fuera de los turnos de ingresos y atrición', () => {
    expect(pendingEconomy(setupEstreno('pendiente').state)).toEqual([]);
  });

  it('avisa de los ingresos al cerrar el mes, hasta que se cobran', () => {
    let game = advance(setupEstreno('pendiente'), 1);
    expect(pendingEconomy(game.state)).toEqual(['Orden puede cobrar 20 GT de ingresos.', 'Caos puede cobrar 20 GT de ingresos.']);
    game = run(game, { type: 'collectIncome', playerId: 'orden' });
    expect(pendingEconomy(game.state)).toEqual(['Caos puede cobrar 20 GT de ingresos.']);
  });

  it('avisa de la atrición, de la tirada y de las bajas', () => {
    let game = advance(setupEstreno('pendiente'), 5);
    expect(pendingEconomy(game.state).filter((t) => /atrición/.test(t))).toEqual([
      'Orden tiene que tirar la atrición (5 fichas cuentan).',
      'Caos tiene que tirar la atrición (5 fichas cuentan).',
    ]);
    game = run(game, { type: 'rollAttrition', playerId: 'orden' });
    const loss = game.state.attrition.orden!.loss;
    const left = pendingEconomy(game.state).filter((t) => /^Orden .*atrición/.test(t));
    expect(left).toEqual(loss === 0 ? [] : [`Orden tiene que perder ${loss} ${loss === 1 ? 'ficha' : 'fichas'} por la atrición.`]);
  });
});
