import { describe, expect, it } from 'vitest';
import { createGame, dispatch, type Game, type GameEvent } from '@lw/engine';
import { historyProblems, simulate } from './simulation.ts';

/**
 * Partidas enteras de la partida de estreno en modo árbitro con dos jugadores sencillos: sirven de
 * red contra los atascos del flujo (órdenes rechazadas sin razón, turnos que no se pueden acabar,
 * ficheros que no se rehacen) cuando se toca cualquier bloque.
 */
describe('partida simulada en modo árbitro', () => {
  for (const bot of ['march', 'explore'] as const) {
    for (const seed of ['estreno-1', 'estreno-2', 'estreno-3']) {
      it(`${bot}, ${seed}: se juega hasta el final sin atascos y el fichero se rehace`, () => {
        const sim = simulate(seed, 54, bot);
        expect(sim.issues).toEqual([]);
        expect(sim.turns).toBeGreaterThan(1);
      });
    }
  }

  it('acaba cuando se cumple una condición de fin, y el árbitro deja la mesa quieta', () => {
    const sim = simulate('estreno-1', 54, 'march');
    expect(sim.ended).not.toBeNull();
    expect(sim.game.state.ended?.reason).toBe(sim.ended);
  });

  it('con objetos: invocan, se mueven, leen pergaminos, usan el Anillo y los objetos de combate sin atascos', () => {
    const total = new Map<string, number>();
    const games: [string, 'march' | 'explore'][] = [
      ['items-15', 'explore'], ['items-51', 'explore'], ['items-86', 'explore'], ['items-17', 'explore'], ['items-8', 'explore'],
      ['items-36', 'march'], ['items-117', 'march'], ['items-76', 'march'], ['items-3', 'explore'],
    ];
    for (const [seed, bot] of games) {
      const sim = simulate(seed, 54, bot, true);
      expect(sim.issues, `${seed} ${bot}`).toEqual([]);
      expect(historyProblems(sim.game), `${seed} ${bot}`).toEqual([]);
      for (const e of sim.game.history.flat()) {
        const key =
          e.type === 'ItemActed'
            ? `acted-${e.action}`
            : e.type === 'ItemUsed' && e.panic !== undefined
              ? 'panic'
              : e.type === 'LeadersEngaged' && e.power
                ? 'ring'
                : e.type === 'UnitRemoved' && e.reason === 'control'
                  ? 'released'
                  : e.type === 'UnitPlaced' && e.immune
                    ? 'elementals'
                    : e.type === 'MoveItemSet' && e.guard
                      ? 'guard'
                      : e.type;
        total.set(key, (total.get(key) ?? 0) + 1);
      }
    }
    for (const key of ['acted-summon', 'acted-control', 'MoveItemSet', 'ItemUsed', 'panic', 'ring', 'UnitControlled', 'released', 'elementals', 'guard']) {
      expect(total.get(key) ?? 0, key).toBeGreaterThan(0);
    }
  });

  it('Avanzado: cobran impuestos, hay rebeliones y se combaten sin atascos', () => {
    const total = new Map<string, number>();
    for (const [seed, bot] of [['tax-1', 'march'], ['tax-2', 'explore'], ['tax-3', 'march'], ['tax-4', 'explore'], ['tax-5', 'march'], ['tax-6', 'explore']] as const) {
      const sim = simulate(seed, 54, bot, false, true);
      expect(sim.issues, `${seed} ${bot}`).toEqual([]);
      expect(historyProblems(sim.game), `${seed} ${bot}`).toEqual([]);
      for (const e of sim.game.history.flat()) {
        const key = e.type === 'CityTaxed' && e.rebellion ? 'rebellion' : e.type === 'DiceRolled' && e.round?.attacker === null ? 'rebel-round' : e.type;
        total.set(key, (total.get(key) ?? 0) + 1);
      }
    }
    for (const key of ['AdvancedSet', 'CityTaxed', 'rebellion']) expect(total.get(key) ?? 0, key).toBeGreaterThan(0);
  });

  it('Avanzado: exploran y regatean con las ciudades con leyenda y contratan por territorios sin atascos', () => {
    const total = new Map<string, number>();
    for (const [seed, bot] of [['scr-1', 'explore'], ['scr-2', 'explore'], ['scr-3', 'march'], ['scr-4', 'explore'], ['scr-6', 'explore'], ['scr-8', 'march'], ['scr-9', 'explore'], ['scr-10', 'explore']] as const) {
      const sim = simulate(seed, 54, bot, false, true);
      expect(sim.issues, `${seed} ${bot}`).toEqual([]);
      expect(historyProblems(sim.game), `${seed} ${bot}`).toEqual([]);
      for (const e of sim.game.history.flat()) {
        const key = e.type === 'CityBargained' ? `bargain-${e.outcome}` : e.type === 'CityScouted' ? (e.found ? 'scout-found' : 'scout-miss') : e.type;
        total.set(key, (total.get(key) ?? 0) + 1);
      }
    }
    const bargains = [...total].filter(([key]) => key.startsWith('bargain')).reduce((n, [, count]) => n + count, 0);
    expect(total.get('scout-found') ?? 0, 'scout-found').toBeGreaterThan(0);
    expect(total.get('scout-miss') ?? 0, 'scout-miss').toBeGreaterThan(0);
    expect(bargains, 'regateos').toBeGreaterThan(0);
  });

  it('las comprobaciones del historial detectan una retirada de más de tres hexes y un movimiento de más', () => {
    let game: Game = createGame('comprobaciones');
    for (const c of [
      { type: 'joinPlayer', playerId: 'a', name: 'A', alignment: 'order' },
      { type: 'placeUnit', owner: 'a', kind: 'man-light-infantry', hex: { q: 0, r: 0 } },
    ] as const) {
      const r = dispatch(game, c);
      if (!r.ok) throw new Error(r.error);
      game = r.game;
    }
    expect(historyProblems(game)).toEqual([]);
    const forged: (readonly GameEvent[])[] = [
      ...game.history,
      [{ type: 'UnitMoved', unitId: 'u1', to: { q: 5, r: 0 }, reason: 'retreat' }],
      [{ type: 'UnitMoved', unitId: 'u1', to: { q: 6, r: 0 }, mp: 2 }],
    ];
    const problems = historyProblems({ ...game, history: forged });
    expect(problems.some((p) => /más de tres hexes/.test(p))).toBe(true);
  });
});
