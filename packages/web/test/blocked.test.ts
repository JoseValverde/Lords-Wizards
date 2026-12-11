import { describe, expect, it } from 'vitest';
import { blockedRule } from '../src/blocked.ts';

describe('la regla de un aviso de bloqueo', () => {
  it('toma la regla más precisa que tenga ventana', () => {
    expect(blockedRule('Solo se retira después de un combate de este turno (regla 8c.2.1).')).toBe('8c');
    expect(blockedRule('No se puede avanzar a un hex con fichas enemigas (regla 7a.1).')).toBe('7');
    expect(blockedRule('Las defensas siguen en pie (regla 10f).')).toBe('10');
  });

  it('los mensajes de fase o de turno remiten a la regla 15, y los del Avanzado no enlazan', () => {
    expect(blockedRule('Ahora es la fase de combate de Orden: mover es de la fase de movimiento.')).toBe('15');
    expect(blockedRule('Es el turno de Orden: mover fichas solo lo hace el jugador al que le toca.')).toBe('15');
    expect(blockedRule('Las ciudades se exploran al acabar el movimiento (Avanzado, regla 5).')).toBeNull();
    expect(blockedRule('Algo sin regla.')).toBeNull();
  });
});
