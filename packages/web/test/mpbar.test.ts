import { describe, expect, it } from 'vitest';
import { mpBarState } from '../src/Counter.tsx';

describe('mpBarState', () => {
  it('verde con más de la mitad, ocre con menos, vacía sin MP', () => {
    expect(mpBarState(6, 6)).toBe('full');
    expect(mpBarState(6, 4)).toBe('full');
    expect(mpBarState(6, 3)).toBe('low');
    expect(mpBarState(6, 0.5)).toBe('low');
    expect(mpBarState(6, 0)).toBe('empty');
  });
});
