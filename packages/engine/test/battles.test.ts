import { describe, expect, it } from 'vitest';
import type { Command, GameEvent } from '../src/events.ts';
import { parseGameFile, toGameFile } from '../src/file.ts';
import { createGame, dispatch, type Game } from '../src/game.ts';
import { hexKey } from '../src/hex.ts';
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

const DELVOR = placeById('delvor').hex;
const NEAR = { q: DELVOR.q, r: DELVOR.r + 1 };

const unitsOf = (game: Game, owner: string, kind?: string): Unit[] => Object.values(game.state.units).filter((u) => u.owner === owner && (kind === undefined || u.kind === kind));
const ids = (units: readonly Unit[]) => units.map((u) => u.id);

/** Orden (Lord, Wizard e infantería) junto a la ciudad contra Caos (Lord, Wizard y dos fichas) en Delvor. */
function battle(mode: 'council' | 'referee'): Game {
  const game = run(
    createGame('batalla'),
    { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' },
    { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
    { type: 'placeUnit', owner: 'orden', kind: 'lord', hex: NEAR },
    { type: 'placeUnit', owner: 'orden', kind: 'wizard', hex: NEAR },
    { type: 'placeUnit', owner: 'orden', kind: 'man-heavy-infantry', hex: NEAR },
    { type: 'placeUnit', owner: 'caos', kind: 'lord', hex: DELVOR },
    { type: 'placeUnit', owner: 'caos', kind: 'wizard', hex: DELVOR },
    { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: DELVOR },
    { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: DELVOR },
  );
  // En árbitro, al combate de Orden (la segunda fase tras el movimiento: leyendas y combate).
  return mode === 'referee' ? run(game, { type: 'setMode', mode }, { type: 'nextPhase' }, { type: 'nextPhase' }) : game;
}

const sides = (game: Game) => ({ attacker: 'orden', attackerIds: ids(unitsOf(game, 'orden')), defenderIds: ids(unitsOf(game, 'caos')) });
const round = (game: Game, number: number): Extract<Command, { type: 'rollRound' }> => ({ type: 'rollRound', ...sides(game), round: number, purpose: `ronda ${number}` });
const duel = (game: Game, kind: 'lord' | 'wizard', at = 0): Extract<Command, { type: 'fightLeaders' }> => ({ type: 'fightLeaders', kind, ...sides(game), round: at });
const lastEvent = (game: Game): GameEvent => game.history.at(-1)![0]!;

describe('rollRound: una ronda de combate', () => {
  it('tira un dado y apunta la ronda en el registro de la batalla', () => {
    const game = run(battle('council'), round(battle('council'), 1));
    const e = lastEvent(game);
    expect(e.type).toBe('DiceRolled');
    if (e.type !== 'DiceRolled') return;
    expect(e.values).toHaveLength(1);
    expect(e.round).toEqual({ hex: DELVOR, attacker: 'orden', number: 1 });
    expect(game.state.battles[hexKey(DELVOR)]).toEqual({ turn: 1, attacker: 'orden', rounds: 1, duels: [], asLord: [] });
    expect(game.state.lastRoll?.purpose).toBe('ronda 1');
  });

  it('cuenta las rondas siguientes sobre la misma batalla', () => {
    const start = battle('council');
    const game = run(start, round(start, 1), round(start, 2), round(start, 3));
    expect(game.state.battles[hexKey(DELVOR)]?.rounds).toBe(3);
  });

  it('exige fichas en los dos bandos y una ronda desde 1', () => {
    const game = battle('council');
    expect(rejection(game, { ...round(game, 1), defenderIds: [] })).toMatch(/dos bandos/);
    expect(rejection(game, round(game, 0))).toMatch(/empieza en 1/);
    expect(rejection(game, { ...round(game, 1), attacker: 'caos' })).toMatch(/atacante|propias/);
  });

  it('un fichero con una ronda se lee y se rehace, y una ronda mal formada se rechaza', () => {
    const start = battle('council');
    const game = run(start, round(start, 1));
    const file = toGameFile(game, { name: 'prueba', setupSteps: 0 });
    const read = parseGameFile(JSON.stringify(file));
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.game.state.battles).toEqual(game.state.battles);
    const broken = JSON.parse(JSON.stringify(file)) as { history: { round?: unknown }[][] };
    broken.history.at(-1)![0]!.round = { hex: DELVOR, attacker: 'orden', number: 0 };
    expect(parseGameFile(JSON.stringify(broken))).toMatchObject({ ok: false });
  });
});

describe('duelos antes de la primera ronda en árbitro (reglas 8f y 8g)', () => {
  it('en consejo la mesa deja tirar la primera ronda sin duelos', () => {
    const game = battle('council');
    expect(run(game, round(game, 1)).state.battles[hexKey(DELVOR)]?.rounds).toBe(1);
  });

  it('en árbitro no se tira la primera ronda con un duelo por hacer', () => {
    const game = battle('referee');
    expect(rejection(game, round(game, 1))).toMatch(/Antes de la primera ronda.*Lord contra Lord y el de Wizard contra Wizard/);
  });

  it('Lord contra Lord va antes que Wizard contra Wizard', () => {
    const game = battle('referee');
    expect(rejection(game, duel(game, 'wizard'))).toMatch(/Primero el duelo de Lord contra Lord/);
    const after = run(game, duel(game, 'lord'));
    expect(after.state.battles[hexKey(DELVOR)]?.duels).toEqual(['lord']);
    expect(rejection(after, round(after, 1))).toMatch(/Wizard contra Wizard/);
  });

  it('cada duelo se hace una sola vez, y con los dos hechos ya se tira la primera ronda', () => {
    const game = battle('referee');
    const lord = run(game, duel(game, 'lord'));
    expect(rejection(lord, duel(lord, 'lord'))).toMatch(/ya se ha hecho/);
    const both = run(lord, duel(lord, 'wizard'));
    expect(both.state.battles[hexKey(DELVOR)]?.duels).toEqual(['lord', 'wizard']);
    const rolled = run(both, round(both, 1));
    expect(rolled.state.battles[hexKey(DELVOR)]).toMatchObject({ rounds: 1 });
  });

  it('un duelo no se hace una vez empezado el combate', () => {
    const game = battle('referee');
    const ready = run(game, duel(game, 'lord'), duel(game, 'wizard'), round(game, 1));
    expect(rejection(ready, duel(ready, 'lord', 1))).toMatch(/antes de la primera ronda/);
  });

  it('las rondas siguientes no piden duelos', () => {
    const game = battle('referee');
    const ready = run(game, duel(game, 'lord'), duel(game, 'wizard'), round(game, 1));
    expect(run(ready, round(ready, 2)).state.battles[hexKey(DELVOR)]?.rounds).toBe(2);
  });

  it('sin líderes de un tipo en la batalla, ese duelo no se pide', () => {
    const start = battle('referee');
    const noWizards = Object.values(start.state.units).filter((u) => u.kind === 'wizard');
    const game = run(start, { type: 'removeUnits', unitIds: ids(noWizards) });
    const ready = run(game, duel(game, 'lord'));
    expect(run(ready, round(ready, 1)).state.battles[hexKey(DELVOR)]?.rounds).toBe(1);
  });

  it('si no hay ningún líder, la primera ronda se tira sin duelos', () => {
    const start = battle('referee');
    const leaders = Object.values(start.state.units).filter((u) => u.kind === 'lord' || u.kind === 'wizard');
    const game = run(start, { type: 'removeUnits', unitIds: ids(leaders) });
    expect(run(game, round(game, 1)).state.battles[hexKey(DELVOR)]?.rounds).toBe(1);
  });

  it('una batalla nueva contra el mismo hex vuelve a pedir los duelos', () => {
    const start = battle('referee');
    const first = run(start, duel(start, 'lord'), duel(start, 'wizard'), round(start, 1));
    // Otra batalla en el mismo hex y el mismo turno: los duelos vuelven a tocar.
    expect(rejection(first, round(first, 1))).toMatch(/Antes de la primera ronda/);
    const again = run(first, duel(first, 'lord'));
    expect(again.state.battles[hexKey(DELVOR)]).toEqual({ turn: 1, attacker: 'orden', rounds: 0, duels: ['lord'], asLord: [] });
  });

  it('las rondas son de la fase de combate y del jugador al que le toca', () => {
    const moving = run(
      createGame('batalla'),
      { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' },
      { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' },
      { type: 'placeUnit', owner: 'orden', kind: 'man-heavy-infantry', hex: NEAR },
      { type: 'placeUnit', owner: 'caos', kind: 'man-light-infantry', hex: DELVOR },
      { type: 'setMode', mode: 'referee' },
    );
    expect(rejection(moving, round(moving, 1))).toMatch(/fase de combate/);
    const combat = run(moving, { type: 'nextPhase' }, { type: 'nextPhase' });
    expect(rejection(combat, { ...round(combat, 1), attacker: 'caos', attackerIds: ids(unitsOf(combat, 'caos')), defenderIds: ids(unitsOf(combat, 'orden')) })).toMatch(/Es el turno de Orden/);
    expect(run(combat, round(combat, 1)).state.battles[hexKey(DELVOR)]?.rounds).toBe(1);
  });
});

describe('poner fichas a mano', () => {
  const setup = (mode: 'council' | 'referee') =>
    run(createGame('mano'), { type: 'joinPlayer', playerId: 'orden', name: 'Orden', alignment: 'order' }, { type: 'joinPlayer', playerId: 'caos', name: 'Caos', alignment: 'chaos' }, ...(mode === 'referee' ? [{ type: 'setMode', mode } as Command] : []));

  it('en árbitro no se ponen: ni un Wizard gratis ni tropas sin pagar (regla 5)', () => {
    const game = setup('referee');
    expect(rejection(game, { type: 'placeUnit', owner: 'orden', kind: 'wizard', hex: NEAR })).toMatch(/no se ponen fichas a mano/);
    expect(rejection(game, { type: 'placeUnit', owner: 'orden', kind: 'man-light-infantry', hex: NEAR })).toMatch(/fase de contratación/);
  });

  it('en consejo se pueden poner para preparar o corregir la mesa', () => {
    const game = run(setup('council'), { type: 'placeUnit', owner: 'orden', kind: 'wizard', hex: NEAR });
    expect(Object.values(game.state.units).some((u) => u.kind === 'wizard' && u.owner === 'orden')).toBe(true);
  });
});
