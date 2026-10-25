import { describe, expect, it } from 'vitest';
import { simulate } from './simulation.ts';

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
});
