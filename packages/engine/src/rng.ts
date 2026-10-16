/**
 * Dado con semilla, puro y serializable.
 *
 * Generador sfc32 (128 bits de estado). Cada tirada recibe el estado y
 * devuelve el resultado junto al estado siguiente, sin mutar nada, así que
 * el estado puede vivir dentro del estado de partida y viajar en JSON.
 */

/** Cuatro enteros sin signo de 32 bits. */
export type RngState = readonly [number, number, number, number];

/** Deriva el estado inicial a partir de una semilla de texto (hash cyrb128). */
export function seedRng(seed: string): RngState {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < seed.length; i++) {
    const k = seed.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  let state: RngState = [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
  // Descarta las primeras salidas, como recomienda sfc32.
  for (let i = 0; i < 15; i++) state = nextUint32(state)[1];
  return state;
}

export function nextUint32(state: RngState): [number, RngState] {
  let [a, b, c, d] = state;
  const t = (((a + b) | 0) + d) | 0;
  d = (d + 1) | 0;
  a = b ^ (b >>> 9);
  b = (c + (c << 3)) | 0;
  c = (c << 21) | (c >>> 11);
  c = (c + t) | 0;
  return [t >>> 0, [a >>> 0, b >>> 0, c >>> 0, d >>> 0]];
}

/** Entero uniforme en [1, sides], sin sesgo (descarta los valores sobrantes). */
export function rollDie(state: RngState, sides = 6): [number, RngState] {
  if (!Number.isInteger(sides) || sides < 2) throw new Error(`Número de caras no válido: ${sides}`);
  const limit = 2 ** 32 - (2 ** 32 % sides);
  let next = state;
  for (;;) {
    const [value, after] = nextUint32(next);
    next = after;
    if (value < limit) return [(value % sides) + 1, next];
  }
}

export function rollDice(state: RngState, count: number, sides = 6): [number[], RngState] {
  if (!Number.isInteger(count) || count < 1) throw new Error(`Número de dados no válido: ${count}`);
  const values: number[] = [];
  let next = state;
  for (let i = 0; i < count; i++) {
    const [value, after] = rollDie(next, sides);
    values.push(value);
    next = after;
  }
  return [values, next];
}
