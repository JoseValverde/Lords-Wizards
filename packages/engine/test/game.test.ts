import { describe, expect, it } from 'vitest';
import type { Command, GameEvent } from '../src/events.ts';
import { applyEvent, createGame, dispatch, loadGame, replay, undo, undoableSteps, type Game } from '../src/game.ts';
import { stacksByHex, unitsAt } from '../src/stacks.ts';

function run(game: Game, ...commands: Command[]): Game {
  return commands.reduce((g, command) => {
    const result = dispatch(g, command);
    if (!result.ok) throw new Error(`${command.type}: ${result.error}`);
    return result.game;
  }, game);
}

function rejection(game: Game, command: Command): string {
  const result = dispatch(game, command);
  if (result.ok) throw new Error(`Se esperaba un rechazo de ${command.type}`);
  return result.error;
}

/** Montaje de la partida de estreno: Delvor (Orden) contra Lavidian (Caos). */
const estreno = (): Game =>
  run(
    createGame('estreno'),
    { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' },
    { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
    { type: 'adjustGold', playerId: 'orden', amount: 195, reason: 'Tesoro inicial de Lord y Wizard' },
    { type: 'adjustGold', playerId: 'caos', amount: 195, reason: 'Tesoro inicial de Lord y Wizard' },
  );

describe('partida', () => {
  it('empieza en el turno 1 sin jugadores ni fichas', () => {
    const { state, history } = createGame('semilla');
    expect(state).toMatchObject({ turn: 1, playerOrder: [], units: {}, lastRoll: null });
    expect(history).toEqual([[{ type: 'GameCreated', seed: 'semilla' }]]);
  });

  it('no admite una semilla vacía', () => {
    expect(() => createGame('  ')).toThrow();
  });

  it('une jugadores en orden y con oro', () => {
    const { state } = estreno();
    expect(state.playerOrder).toEqual(['orden', 'caos']);
    expect(state.players.orden).toMatchObject({ alignment: 'order', gold: 195 });
  });

  it('rechaza jugadores repetidos o mal formados', () => {
    const game = estreno();
    expect(rejection(game, { type: 'joinPlayer', playerId: 'orden', name: 'Otro', alignment: 'order' })).toMatch(/Ya hay/);
    expect(rejection(game, { type: 'joinPlayer', playerId: 'x', name: ' ', alignment: 'order' })).toMatch(/nombre/);
  });

  it('coloca, mueve y retira fichas con identificadores estables', () => {
    let game = run(
      estreno(),
      { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: { q: -20, r: 42 } },
      { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: { q: -20, r: 42 } },
    );
    expect(Object.keys(game.state.units)).toEqual(['u1', 'u2']);
    game = run(game, { type: 'moveUnit', unitId: 'u1', to: { q: -19, r: 42 } }, { type: 'removeUnit', unitId: 'u2' });
    expect(game.state.units.u1?.hex).toEqual({ q: -19, r: 42 });
    expect(game.state.units.u2).toBeUndefined();
    // Un identificador retirado no se reutiliza.
    game = run(game, { type: 'placeUnit', owner: null, kind: 'city-defense-4', hex: { q: 0, r: 0 } });
    expect(Object.keys(game.state.units)).toEqual(['u1', 'u3']);
  });

  it('rechaza mover una ficha que no existe o al mismo hex', () => {
    const game = run(estreno(), { type: 'placeUnit', owner: 'orden', kind: 'elf-infantry', hex: { q: 5, r: 44 } });
    expect(rejection(game, { type: 'moveUnit', unitId: 'u9', to: { q: 0, r: 0 } })).toMatch(/ninguna ficha/);
    expect(rejection(game, { type: 'moveUnit', unitId: 'u1', to: { q: 5, r: 44 } })).toMatch(/ya está/);
    expect(rejection(game, { type: 'placeUnit', owner: 'orden', kind: 'elf-bow', hex: { q: 0.5, r: 0 } })).toMatch(/Hex/);
    expect(rejection(game, { type: 'placeUnit', owner: 'orden', kind: 'hobbit', hex: { q: 0, r: 0 } })).toMatch(/desconocido/);
  });

  it('cada ficha que llega a un hex se pone encima de la pila', () => {
    const game = run(
      estreno(),
      { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: { q: -20, r: 42 } },
      { type: 'placeUnit', owner: 'caos', kind: 'man-crossbow', hex: { q: -19, r: 42 } },
      { type: 'moveUnit', unitId: 'u2', to: { q: -20, r: 42 } },
    );
    expect(unitsAt(game.state, { q: -20, r: 42 }).map((u) => u.id)).toEqual(['u1', 'u2']);
    const back = run(game, { type: 'moveUnit', unitId: 'u1', to: { q: -21, r: 42 } }, { type: 'moveUnit', unitId: 'u1', to: { q: -20, r: 42 } });
    expect(unitsAt(back.state, { q: -20, r: 42 }).map((u) => u.id)).toEqual(['u2', 'u1']);
  });

  it('mueve una pila entera conservando su orden y se deshace de una vez', () => {
    const from = { q: -20, r: 42 };
    const to = { q: -18, r: 41 };
    const game = run(
      estreno(),
      { type: 'placeUnit', owner: 'caos', kind: 'lord', hex: from },
      { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: from },
      { type: 'placeUnit', owner: 'caos', kind: 'man-crossbow', hex: from },
    );
    const moved = run(game, { type: 'moveUnits', unitIds: ['u3', 'u1'], to });
    expect(unitsAt(moved.state, to).map((u) => u.id)).toEqual(['u1', 'u3']);
    expect(unitsAt(moved.state, from).map((u) => u.id)).toEqual(['u2']);
    expect(stacksByHex(moved.state).size).toBe(2);
    expect(undo(moved).state).toEqual(game.state);
  });

  it('no mueve fichas de hexes distintos ni repetidas', () => {
    const game = run(
      estreno(),
      { type: 'placeUnit', owner: 'caos', kind: 'lord', hex: { q: 0, r: 0 } },
      { type: 'placeUnit', owner: 'caos', kind: 'wizard', hex: { q: 1, r: 0 } },
    );
    expect(rejection(game, { type: 'moveUnits', unitIds: ['u1', 'u2'], to: { q: 2, r: 0 } })).toMatch(/mismo hex/);
    expect(rejection(game, { type: 'moveUnits', unitIds: ['u1', 'u1'], to: { q: 2, r: 0 } })).toMatch(/dos veces/);
    expect(rejection(game, { type: 'moveUnits', unitIds: [], to: { q: 2, r: 0 } })).toMatch(/No hay fichas/);
  });

  it('transfiere oro entre jugadores sin dejar a nadie en negativo', () => {
    const game = run(estreno(), { type: 'transferGold', from: 'orden', to: 'caos', amount: 45 });
    expect(game.state.players.orden?.gold).toBe(150);
    expect(game.state.players.caos?.gold).toBe(240);
    expect(rejection(game, { type: 'transferGold', from: 'orden', to: 'caos', amount: 151 })).toMatch(/solo tiene 150/);
    expect(rejection(game, { type: 'adjustGold', playerId: 'orden', amount: -151 })).toMatch(/solo tiene 150/);
    expect(rejection(game, { type: 'transferGold', from: 'orden', to: 'orden', amount: 1 })).toMatch(/uno mismo/);
  });

  it('avanza turnos hasta el 54 y no más', () => {
    let game = estreno();
    for (let i = 1; i < 54; i++) game = run(game, { type: 'advanceTurn' });
    expect(game.state.turn).toBe(54);
    expect(rejection(game, { type: 'advanceTurn' })).toMatch(/54/);
  });
});

describe('registro de eventos', () => {
  it('reproducir el historial da el mismo estado', () => {
    const game = run(
      estreno(),
      { type: 'placeUnit', owner: 'orden', kind: 'elf-infantry', hex: { q: 5, r: 44 } },
      { type: 'rollDice', count: 2, purpose: 'prueba' },
      { type: 'advanceTurn' },
    );
    expect(replay(game.history)).toEqual(game.state);
  });

  it('el historial sobrevive a JSON', () => {
    const game = run(estreno(), { type: 'rollDice', count: 3 }, { type: 'transferGold', from: 'caos', to: 'orden', amount: 10 });
    const restored = loadGame(JSON.parse(JSON.stringify(game.history)) as GameEvent[][]);
    expect(restored.state).toEqual(game.state);
    expect(dispatch(restored, { type: 'rollDice', count: 5 })).toEqual(dispatch(game, { type: 'rollDice', count: 5 }));
  });

  it('las tiradas dependen de la semilla y quedan apuntadas en el evento', () => {
    const roll = (seed: string) => {
      const result = dispatch(createGame(seed), { type: 'rollDice', count: 10 });
      if (!result.ok) throw new Error(result.error);
      return result.game.state.lastRoll?.values;
    };
    expect(roll('a')).toEqual(roll('a'));
    expect(roll('a')).not.toEqual(roll('b'));
  });

  it('aplicar eventos imposibles falla en lugar de corromper el estado', () => {
    const { state } = estreno();
    expect(() => applyEvent(state, { type: 'UnitMoved', unitId: 'u1', to: { q: 0, r: 0 } })).toThrow();
    expect(() => applyEvent(state, { type: 'GoldAdjusted', playerId: 'orden', amount: -1000, reason: '' })).toThrow();
    expect(() => replay([[{ type: 'TurnAdvanced', turn: 2 }]])).toThrow();
  });
});

describe('deshacer', () => {
  it('deshace órdenes enteras', () => {
    const before = estreno();
    const after = run(before, { type: 'placeUnit', owner: 'orden', kind: 'elf-bow', hex: { q: 5, r: 44 } }, { type: 'advanceTurn' });
    expect(undo(after, 2).state).toEqual(before.state);
    expect(undo(after).state.turn).toBe(1);
  });

  it('una tirada deshecha sale igual al repetirla', () => {
    const game = run(estreno(), { type: 'rollDice', count: 4, purpose: 'combate' });
    const first = game.state.lastRoll;
    const again = run(undo(game), { type: 'rollDice', count: 4, purpose: 'combate' });
    expect(again.state.lastRoll).toEqual(first);
  });

  it('no deshace la creación de la partida', () => {
    const game = estreno();
    expect(undoableSteps(game)).toBe(4);
    expect(() => undo(game, 5)).toThrow();
    expect(undo(game, 4).history).toHaveLength(1);
  });
});
