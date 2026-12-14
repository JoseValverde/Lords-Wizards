import { describe, expect, it } from 'vitest';
import { legendMarks } from '../src/indicators.ts';
import type { GameState } from '../src/state.ts';

const unit = (id: string, owner: string | null, q: number, r: number) => ({ id, kind: 'light-infantry', owner, hex: { q, r }, mpSpent: 0, z: 0 });

describe('legendMarks', () => {
  it('distingue explorable, explorada y por explorar', () => {
    const state = {
      units: { a: unit('a', 'p1', 1, 0) },
      legends: {
        l1: { id: 'l1', revealed: false, place: { at: 'hex', hex: { q: 2, r: 0 } } },
        l2: { id: 'l2', revealed: true, place: { at: 'hex', hex: { q: 9, r: 9 } } },
        l3: { id: 'l3', revealed: false, place: { at: 'hex', hex: { q: 7, r: 7 } } },
        l4: { id: 'l4', revealed: false, place: { at: 'player', playerId: 'p1' } },
      },
    } as unknown as GameState;
    const status = Object.fromEntries(legendMarks(state, 'p1').map((m) => [m.legendId, m.status]));
    expect(status).toEqual({ l1: 'explorable', l2: 'explored', l3: 'unexplored' });
  });
});
