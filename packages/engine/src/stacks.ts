import { hexEquals, hexKey, type Hex } from './hex.ts';
import type { GameState, Unit } from './state.ts';

/** Fichas de un hex, de abajo arriba. */
export function unitsAt(state: GameState, hex: Hex): Unit[] {
  return Object.values(state.units)
    .filter((u) => hexEquals(u.hex, hex))
    .sort((a, b) => a.z - b.z);
}

/** Todas las pilas del mapa por clave de hex, cada una de abajo arriba. */
export function stacksByHex(state: GameState): Map<string, Unit[]> {
  const stacks = new Map<string, Unit[]>();
  for (const unit of Object.values(state.units)) {
    const key = hexKey(unit.hex);
    const stack = stacks.get(key);
    if (stack) stack.push(unit);
    else stacks.set(key, [unit]);
  }
  for (const stack of stacks.values()) stack.sort((a, b) => a.z - b.z);
  return stacks;
}
