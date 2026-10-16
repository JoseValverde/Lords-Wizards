import { describe, expect, it } from 'vitest';
import { nextUint32, rollDice, rollDie, seedRng, type RngState } from '../src/rng.ts';

function sequence(state: RngState, n: number): number[] {
  const out: number[] = [];
  let s = state;
  for (let i = 0; i < n; i++) {
    const [v, next] = nextUint32(s);
    out.push(v);
    s = next;
  }
  return out;
}

describe('dado con semilla', () => {
  it('la misma semilla da la misma secuencia', () => {
    expect(sequence(seedRng('estreno'), 50)).toEqual(sequence(seedRng('estreno'), 50));
  });

  it('semillas distintas dan secuencias distintas', () => {
    expect(sequence(seedRng('estreno'), 10)).not.toEqual(sequence(seedRng('estreno2'), 10));
  });

  it('no muta el estado que recibe', () => {
    const state = seedRng('x');
    const copy = [...state];
    rollDie(state);
    expect([...state]).toEqual(copy);
  });

  it('el estado sobrevive a JSON y sigue igual', () => {
    const [, state] = rollDice(seedRng('json'), 7);
    const restored = JSON.parse(JSON.stringify(state)) as RngState;
    expect(rollDice(restored, 20)[0]).toEqual(rollDice(state, 20)[0]);
  });

  it('el d6 da valores de 1 a 6 con frecuencias razonables', () => {
    const [values] = rollDice(seedRng('frecuencias'), 20, 6);
    let state = seedRng('frecuencias');
    const counts = [0, 0, 0, 0, 0, 0];
    const n = 60000;
    for (let i = 0; i < n; i++) {
      const [v, next] = rollDie(state);
      counts[v - 1]! += 1;
      state = next;
    }
    expect(values.every((v) => v >= 1 && v <= 6)).toBe(true);
    // Chi cuadrado con 5 grados de libertad: 20,5 deja fuera el 0,1 % de los casos.
    const expected = n / 6;
    const chi2 = counts.reduce((sum, c) => sum + (c - expected) ** 2 / expected, 0);
    expect(chi2).toBeLessThan(20.5);
  });

  it('acepta otros dados', () => {
    const [values] = rollDice(seedRng('d2'), 200, 2);
    expect(new Set(values)).toEqual(new Set([1, 2]));
  });

  it('rechaza dados imposibles', () => {
    expect(() => rollDie(seedRng('x'), 1)).toThrow();
    expect(() => rollDice(seedRng('x'), 0)).toThrow();
  });
});
