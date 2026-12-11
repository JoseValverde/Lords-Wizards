import { describe, expect, it } from 'vitest';
import type { Command } from '../src/events.ts';
import { parseGameFile, toGameFile } from '../src/file.ts';
import { turnInfo } from '../src/calendar.ts';
import { endCondition, phaseProblem, phasesFor, standings, survivors, winnersOf } from '../src/flow.ts';
import { applyEvent, createGame, dispatch, replay, type Game } from '../src/game.ts';
import { placeById } from '../src/places.ts';
import type { Unit } from '../src/state.ts';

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

const advance = (game: Game, turns: number): Game => run(game, ...Array.from({ length: turns }, (): Command => ({ type: 'advanceTurn' })));

const DELVOR = placeById('delvor').hex;
const LAVIDIAN = placeById('lavidian').hex;
const NEAR = { q: DELVOR.q, r: DELVOR.r + 1 };
const FAR = { q: LAVIDIAN.q, r: LAVIDIAN.r + 1 };

/** Orden en Delvor y Caos en Lavidian, con un Lord, un Wizard y dos de infantería cada uno. */
function table(mode: 'council' | 'referee' = 'council'): Game {
  const game = run(
    createGame('flujo'),
    { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' },
    { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
    { type: 'adjustGold', playerId: 'orden', amount: 100, reason: 'prueba' },
    { type: 'adjustGold', playerId: 'caos', amount: 100, reason: 'prueba' },
    ...(['orden', 'caos'] as const).flatMap((owner): Command[] =>
      ['lord', 'wizard', 'man-light-infantry', 'man-light-infantry'].map((kind) => ({ type: 'placeUnit', owner, kind, hex: owner === 'orden' ? DELVOR : LAVIDIAN })),
    ),
    { type: 'setControl', places: [{ hex: DELVOR, owner: 'orden' }, { hex: LAVIDIAN, owner: 'caos' }] },
  );
  return mode === 'referee' ? run(game, { type: 'setMode', mode }) : game;
}

const toReferee = (game: Game): Game => run(game, { type: 'setMode', mode: 'referee' });

/** El jugador al que le toca juega su turno entero con lo justo que pide el árbitro y lo acaba. */
function finishTurn(game: Game): Game {
  const id = game.state.playerOrder[game.state.turnPlayer]!;
  let g = game;
  if (turnInfo(g.state.turn).attrition) {
    while (g.state.phase !== 'attrition') g = run(g, { type: 'nextPhase' });
    g = run(g, { type: 'rollAttrition', playerId: id });
    const loss = g.state.attrition[id]!.loss;
    if (loss > 0) g = run(g, { type: 'applyAttrition', playerId: id, unitIds: Object.values(g.state.units).filter((u) => u.owner === id && u.kind === 'man-light-infantry').slice(0, loss).map((u) => u.id) });
  }
  while (g.state.phase !== 'hire') g = run(g, { type: 'nextPhase' });
  if (turnInfo(g.state.turn).endsMonth) g = run(g, { type: 'collectIncome', playerId: id });
  return run(g, { type: 'endTurn' });
}

const unitsOf = (game: Game, owner: string, kind?: string): Unit[] => Object.values(game.state.units).filter((u) => u.owner === owner && (kind === undefined || u.kind === kind));
const moveOrden = (game: Game): Command => ({ type: 'moveUnits', unitIds: [unitsOf(game, 'orden', 'man-light-infantry')[0]!.id], to: NEAR, mp: [1] });
const moveCaos = (game: Game): Command => ({ type: 'moveUnits', unitIds: [unitsOf(game, 'caos', 'man-light-infantry')[0]!.id], to: FAR, mp: [1] });

describe('el modo de la mesa', () => {
  it('empieza en consejo, en el movimiento del primer jugador', () => {
    const game = table();
    expect([game.state.mode, game.state.turnPlayer, game.state.phase]).toEqual(['council', 0, 'move']);
  });

  it('se cambia con setMode, y no a lo que ya es', () => {
    const game = table();
    const referee = run(game, { type: 'setMode', mode: 'referee' });
    expect(referee.state.mode).toBe('referee');
    expect(rejection(referee, { type: 'setMode', mode: 'referee' })).toMatch(/ya está en modo árbitro/);
    expect(run(referee, { type: 'setMode', mode: 'council' }).state.mode).toBe('council');
    expect(rejection(game, { type: 'setMode', mode: 'dios' as never })).toMatch(/consejo o árbitro/);
    expect(replay(referee.history)).toEqual(referee.state);
  });

  it('en consejo no rechaza nada por la fase, pero la mesa puede avisar', () => {
    const game = run(table(), { type: 'setPhase', phase: 'hire' });
    expect(phaseProblem(game.state, moveOrden(game))).toMatch(/mover es de la fase de movimiento/);
    expect(run(game, moveOrden(game)).state.units[unitsOf(game, 'orden', 'man-light-infantry')[0]!.id]!.hex).toEqual(NEAR);
  });
});

describe('las fases de un jugador en modo árbitro (reglas 15a y 15b)', () => {
  it('cada turno trae movimiento, leyendas, combate y contratación; la atrición, solo en los turnos 6, 12 y 18', () => {
    expect(phasesFor(2)).toEqual(['move', 'legends', 'combat', 'hire']);
    expect(phasesFor(6)).toEqual(['move', 'legends', 'combat', 'attrition', 'hire']);
    expect(phasesFor(12)).toContain('attrition');
  });

  it('solo se mueve en el movimiento, y solo el jugador al que le toca', () => {
    const game = table('referee');
    expect(rejection(game, moveCaos(game))).toMatch(/Es el turno de Orden/);
    const moved = run(game, moveOrden(game));
    expect(moved.state.units[unitsOf(game, 'orden', 'man-light-infantry')[0]!.id]!.hex).toEqual(NEAR);
    const combat = run(game, { type: 'nextPhase' }, { type: 'nextPhase' });
    expect(combat.state.phase).toBe('combat');
    expect(rejection(combat, moveOrden(combat))).toMatch(/fase de combate de Orden: mover es de la fase de movimiento/);
  });

  it('la retirada y el avance son del combate; el combate, de la fase de combate', () => {
    const game = table('referee');
    const retreat: Command = { type: 'moveUnits', unitIds: [unitsOf(game, 'caos', 'man-light-infantry')[0]!.id], to: FAR, reason: 'retreat' };
    expect(rejection(game, retreat)).toMatch(/la retirada y el avance son del combate/);
    expect(rejection(game, { type: 'fightLeaders', kind: 'lord', attacker: 'orden', attackerIds: [unitsOf(game, 'orden', 'lord')[0]!.id], defenderIds: [unitsOf(game, 'caos', 'lord')[0]!.id] })).toMatch(/combate/);
    const combat = run(game, { type: 'nextPhase' }, { type: 'nextPhase' });
    expect(dispatch(combat, retreat).ok).toBe(true);
    expect(dispatch(combat, { type: 'fightLeaders', kind: 'lord', attacker: 'orden', attackerIds: [unitsOf(combat, 'orden', 'lord')[0]!.id], defenderIds: [unitsOf(combat, 'caos', 'lord')[0]!.id] }).ok).toBe(true);
    // El atacante tiene que ser a quien le toca.
    expect(rejection(combat, { type: 'fightLeaders', kind: 'lord', attacker: 'caos', attackerIds: [unitsOf(combat, 'caos', 'lord')[0]!.id], defenderIds: [unitsOf(combat, 'orden', 'lord')[0]!.id] })).toMatch(/Es el turno de Orden/);
  });

  it('contratar es de la contratación, salvo el primer turno, que se contrata antes de mover (regla 18)', () => {
    const hire: Command = { type: 'hireUnits', playerId: 'orden', kind: 'man-light-infantry', hex: DELVOR, count: 1 };
    // Turno 1, en el movimiento: vale.
    expect(dispatch(table('referee'), hire).ok).toBe(true);
    // Turno 2, en el movimiento: no.
    const second = toReferee(advance(table(), 1));
    expect(rejection(second, hire)).toMatch(/contratar es de la fase de contratación/);
    // En la contratación, sí.
    const phase = run(second, { type: 'nextPhase' }, { type: 'nextPhase' }, { type: 'nextPhase' });
    expect(phase.state.phase).toBe('hire');
    expect(dispatch(phase, hire).ok).toBe(true);
    expect(rejection(phase, { ...hire, playerId: 'caos', hex: LAVIDIAN })).toMatch(/Es el turno de Orden/);
  });

  it('en árbitro también se contrata solo en ciudades propias (regla 13b)', () => {
    const phase = run(toReferee(advance(table(), 1)), { type: 'nextPhase' }, { type: 'nextPhase' }, { type: 'nextPhase' });
    expect(phase.state.phase).toBe('hire');
    const hire: Command = { type: 'hireUnits', playerId: 'orden', kind: 'man-light-infantry', hex: LAVIDIAN, count: 1 };
    expect(rejection(phase, hire)).toMatch(/solo se contrata en ciudades que controlas/);
    // Tampoco en el primer turno, cuando se contrata antes de mover.
    expect(rejection(table('referee'), hire)).toMatch(/solo se contrata en ciudades que controlas/);
  });

  it('la atrición tiene su fase y no se sale de ella sin hacerla', () => {
    let game = advance(table(), 5);
    game = run(game, { type: 'setMode', mode: 'referee' });
    expect(game.state.turn).toBe(6);
    expect(rejection(game, { type: 'rollAttrition', playerId: 'orden' })).toMatch(/la atrición tiene su fase/);
    game = run(game, { type: 'nextPhase' }, { type: 'nextPhase' }, { type: 'nextPhase' });
    expect(game.state.phase).toBe('attrition');
    expect(rejection(game, { type: 'nextPhase' })).toMatch(/pendiente la atrición/);
    expect(rejection(game, { type: 'endTurn' })).toMatch(/pendiente la atrición/);
    game = run(game, { type: 'rollAttrition', playerId: 'orden' });
    const loss = game.state.attrition.orden!.loss;
    if (loss > 0) {
      expect(rejection(game, { type: 'nextPhase' })).toMatch(/pendiente la atrición/);
      game = run(game, { type: 'applyAttrition', playerId: 'orden', unitIds: unitsOf(game, 'orden', 'man-light-infantry').slice(0, loss).map((u) => u.id) });
    }
    expect(run(game, { type: 'nextPhase' }).state.phase).toBe('hire');
    // Y la de Caos le toca en su turno, no en el de Orden.
    expect(rejection(game, { type: 'rollAttrition', playerId: 'caos' })).toMatch(/Es el turno de Orden/);
  });

  it('los ingresos del mes se cobran antes de acabar el turno', () => {
    let game = toReferee(advance(table(), 1));
    expect(game.state.turn).toBe(2);
    game = run(game, { type: 'nextPhase' }, { type: 'nextPhase' }, { type: 'nextPhase' });
    expect(rejection(game, { type: 'nextPhase' })).toMatch(/no ha cobrado los ingresos/);
    expect(rejection(game, { type: 'endTurn' })).toMatch(/no ha cobrado los ingresos/);
    game = run(game, { type: 'collectIncome', playerId: 'orden' }, { type: 'nextPhase' });
    expect([game.state.turnPlayer, game.state.phase]).toEqual([1, 'move']);
  });
});

describe('los turnos de los jugadores y el paso de turno', () => {
  it('cada jugador acaba su turno y empieza el siguiente; hasta que acaban todos no se pasa de turno', () => {
    let game = table('referee');
    expect(rejection(game, { type: 'advanceTurn' })).toMatch(/Aún no han acabado todos/);
    game = run(game, { type: 'endTurn' });
    expect([game.state.turnPlayer, game.state.phase]).toEqual([1, 'move']);
    expect(dispatch(game, moveCaos(game)).ok).toBe(true);
    expect(rejection(game, moveOrden(game))).toMatch(/Es el turno de Caos/);
    expect(rejection(game, { type: 'advanceTurn' })).toMatch(/de Caos/);
    game = run(game, { type: 'endTurn' });
    expect([game.state.turnPlayer, game.state.phase]).toEqual([1, 'done']);
    expect(rejection(game, moveCaos(game))).toMatch(/Todos han acabado su turno/);
    expect(rejection(game, { type: 'nextPhase' })).toMatch(/turno siguiente/);
    game = run(game, { type: 'advanceTurn' });
    expect([game.state.turn, game.state.turnPlayer, game.state.phase]).toEqual([2, 0, 'move']);
  });

  it('en consejo se marca la fase a mano, y en árbitro no', () => {
    const game = table();
    expect(run(game, { type: 'setPhase', phase: 'combat' }).state.phase).toBe('combat');
    expect(rejection(game, { type: 'setPhase', phase: 'attrition' })).toMatch(/no hay fase de atrición/);
    expect(rejection(game, { type: 'setPhase', phase: 'move' })).toMatch(/Ya está/);
    expect(rejection(run(game, { type: 'setMode', mode: 'referee' }), { type: 'setPhase', phase: 'combat' })).toMatch(/Siguiente fase/);
    // En consejo se puede pasar de turno sin que acaben todos.
    expect(dispatch(game, { type: 'advanceTurn' }).ok).toBe(true);
  });

  it('en árbitro el turno no vuelve atrás, tampoco en un fichero', () => {
    const game = run(table('referee'), { type: 'nextPhase' }, { type: 'nextPhase' });
    expect(() => applyEvent(game.state, { type: 'PhaseSet', turnPlayer: 0, phase: 'move' })).toThrow(/no vuelve atrás/);
    expect(() => applyEvent(game.state, { type: 'PhaseSet', turnPlayer: 0, phase: 'attrition' })).toThrow(/no hay en este turno/);
    expect(() => applyEvent(game.state, { type: 'PhaseSet', turnPlayer: 5, phase: 'move' })).toThrow(/fuera de la partida/);
    // En consejo sí, y se rehace igual.
    expect(applyEvent(table().state, { type: 'PhaseSet', turnPlayer: 1, phase: 'combat' }).phase).toBe('combat');
  });

  it('el fichero guarda el modo, las fases y el fin de partida', () => {
    let game = run(table('referee'), { type: 'nextPhase' }, { type: 'endTurn' }, { type: 'endGame', reason: 'vote' });
    const read = parseGameFile(JSON.stringify(toGameFile(game, { name: 'flujo', setupSteps: 0 })));
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.game.state).toEqual(game.state);
    game = run(table(), { type: 'setPhase', phase: 'combat' });
    expect(parseGameFile(JSON.stringify(toGameFile(game, { name: 'flujo', setupSteps: 0 })))).toMatchObject({ ok: true });
    const file = JSON.parse(JSON.stringify(toGameFile(game, { name: 'flujo', setupSteps: 0 })));
    file.history.push([{ type: 'PhaseSet', turnPlayer: 0, phase: 'siesta' }]);
    expect(parseGameFile(JSON.stringify(file))).toMatchObject({ ok: false });
  });
});

describe('cómo se gana (regla 16)', () => {
  const removeAll = (game: Game, ...ids: string[]) => run(game, { type: 'removeUnits', unitIds: ids });

  it('con dos jugadores con líderes no hay fin', () => {
    const game = table();
    expect(endCondition(game.state)).toBeNull();
    expect(survivors(game.state)).toEqual(['orden', 'caos']);
  });

  it('si todos los líderes que quedan son de un jugador, acaba, y gana ese jugador', () => {
    let game = table();
    game = removeAll(game, ...[...unitsOf(game, 'caos', 'lord'), ...unitsOf(game, 'caos', 'wizard')].map((u) => u.id));
    expect(endCondition(game.state)).toEqual({ reason: 'one-player', winners: ['orden'] });
    expect(survivors(game.state)).toEqual(['orden']);
    game = run(game, { type: 'endGame', reason: 'one-player' });
    expect(game.state.ended).toEqual({ reason: 'one-player', winners: ['orden'] });
    expect(rejection(game, { type: 'endGame', reason: 'vote' })).toMatch(/ya ha terminado/);
  });

  it('si solo queda un líder en el mapa, acaba', () => {
    let game = table();
    const caos = [...unitsOf(game, 'caos', 'lord'), ...unitsOf(game, 'caos', 'wizard')].map((u) => u.id);
    game = removeAll(game, ...caos, unitsOf(game, 'orden', 'wizard')[0]!.id);
    expect(endCondition(game.state)?.reason).toBe('last-leader');
    expect(rejection(table(), { type: 'endGame', reason: 'last-leader' })).toMatch(/no se cumple/);
  });

  it('por tiempo solo al final del turno 54, y en árbitro cuando han acabado todos', () => {
    let game = table();
    expect(rejection(game, { type: 'endGame', reason: 'time' })).toMatch(/turno 54/);
    game = advance(game, 53);
    expect(game.state.turn).toBe(54);
    expect(endCondition(game.state)?.reason).toBe('time');
    const referee = toReferee(game);
    expect(endCondition(referee.state)).toBeNull();
    const done = finishTurn(finishTurn(referee));
    expect(done.state.phase).toBe('done');
    expect(endCondition(done.state)?.reason).toBe('time');
  });

  it('por voto unánime se acaba en cualquier momento, y los ganadores salen de los criterios', () => {
    const game = run(table(), { type: 'endGame', reason: 'vote' });
    expect(game.state.ended!.reason).toBe('vote');
    expect(game.state.ended!.winners.length).toBeGreaterThan(0);
  });

  it('gana quien tiene más niveles; si empatan, más ingresos, más objetos de su alineamiento y por último más oro', () => {
    let game = table();
    expect(winnersOf(game.state)).toEqual(['orden', 'caos']);
    game = run(game, { type: 'adjustGold', playerId: 'caos', amount: 5, reason: 'prueba' });
    expect(winnersOf(game.state)).toEqual(['caos']);
    game = run(game, { type: 'setControl', places: [{ hex: placeById('neurg').hex, owner: 'orden' }] });
    expect(winnersOf(game.state)).toEqual(['orden']);
    game = run(game, { type: 'setLevel', unitId: unitsOf(game, 'caos', 'lord')[0]!.id, level: 3 });
    expect(winnersOf(game.state)).toEqual(['caos']);
    const [first, second] = standings(game.state);
    expect([first!.levels, second!.levels]).toEqual([4, 2]);
  });

  it('en árbitro, con la partida acabada, no se toca nada más', () => {
    const game = run(table('referee'), { type: 'endGame', reason: 'vote' });
    expect(rejection(game, moveOrden(game))).toMatch(/ha terminado/);
    expect(run(game, { type: 'setMode', mode: 'council' }).state.mode).toBe('council');
  });
});
