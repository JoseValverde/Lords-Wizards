import type { Alignment } from '@lw/engine';
import { useState } from 'react';
import { EMPIRES, ESTRENO_SEATS, capitalOf, seatsProblem, type Seat } from '../scenario.ts';
import { playerColor } from '../theme.ts';

const ALIGNMENT_NAMES: Readonly<Record<Alignment, string>> = { order: 'Orden', neutral: 'Neutralidad', chaos: 'Caos' };
const ALIGNMENT_CYCLE: readonly Alignment[] = ['order', 'chaos', 'neutral', 'order', 'chaos', 'neutral'];
const DEFAULT_EMPIRES: readonly number[] = [2, 1, 3, 4, 5, 6];

interface NewGameFormProps {
  readonly onStart: (seats: readonly Seat[]) => void;
  readonly onCancel: () => void;
}

/** Asientos de partida: los nombres, los alineamientos y los imperios que se ofrecen al empezar con tantos jugadores. */
const freshSeats = (count: number): Seat[] =>
  Array.from({ length: count }, (_, i) => ({ id: `j${i + 1}`, name: `Jugador ${i + 1}`, alignment: ALIGNMENT_CYCLE[i]!, empire: DEFAULT_EMPIRES[i]! }));

/** Cuál de los dos juegos de fichas le toca a cada asiento, para pintarle su color (regla 20). */
const setOf = (seats: readonly Seat[], index: number): 1 | 2 =>
  seats.slice(0, index).some((s) => s.alignment === seats[index]!.alignment) ? 2 : 1;

/** Un número al azar de 0 a n − 1, con el generador del navegador. */
function randomBelow(n: number): number {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0]! % n;
}

/** Baraja una lista con el generador del navegador. */
function shuffled<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomBelow(i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * Formulario de partida nueva: de dos a seis jugadores, cada uno con su nombre, su alineamiento y su imperio
 * (reglas 20 y 23a). El orden de las filas es el orden de juego (regla 15a).
 */
export function NewGameForm({ onStart, onCancel }: NewGameFormProps) {
  const [seats, setSeats] = useState<Seat[]>(() => freshSeats(3));
  const problem = seatsProblem(seats);

  const setCount = (count: number) =>
    setSeats((old) => {
      const next = old.slice(0, count);
      while (next.length < count) {
        const n = next.length;
        next.push({ ...freshSeats(6)[n]!, empire: EMPIRES.find((e) => !next.some((s) => s.empire === e))! });
      }
      return next;
    });
  const change = (index: number, patch: Partial<Seat>) => setSeats((old) => old.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  const rollEmpires = () => {
    const empires = shuffled(EMPIRES).slice(0, seats.length);
    setSeats((old) => old.map((s, i) => ({ ...s, empire: empires[i]! })));
  };
  const rollOrder = () => setSeats((old) => shuffled(old));

  return (
    <div className="newgame" data-help="game">
      <h3 className="newgame__title">Partida nueva</h3>
      <div className="newgame__count" role="group" aria-label="Número de jugadores">
        {[2, 3, 4, 5, 6].map((n) => (
          <button key={n} type="button" className={`button button--small${seats.length === n ? ' button--primary' : ''}`} aria-pressed={seats.length === n} onClick={() => setCount(n)}>
            {n}
          </button>
        ))}
        <span className="panel__hint newgame__count-label">jugadores</span>
      </div>

      <ol className="newgame__seats">
        {seats.map((seat, i) => (
          <li key={seat.id} className="newgame__seat">
            <span className="newgame__chip" style={{ background: playerColor({ alignment: seat.alignment, set: setOf(seats, i) }) }} aria-hidden="true" />
            <label className="newgame__name">
              <span className="visually-hidden">Nombre del jugador {i + 1}</span>
              <input type="text" value={seat.name} maxLength={24} onChange={(e) => change(i, { name: e.target.value })} />
            </label>
            <label className="newgame__pick newgame__align">
              <span className="visually-hidden">Alineamiento del jugador {i + 1}</span>
              <select value={seat.alignment} onChange={(e) => change(i, { alignment: e.target.value as Alignment })}>
                {(Object.keys(ALIGNMENT_NAMES) as Alignment[]).map((a) => (
                  <option key={a} value={a}>
                    {ALIGNMENT_NAMES[a]}
                  </option>
                ))}
              </select>
            </label>
            <label className="newgame__pick newgame__empire">
              <span className="visually-hidden">Imperio del jugador {i + 1}</span>
              <select value={seat.empire} onChange={(e) => change(i, { empire: Number(e.target.value) })}>
                {EMPIRES.map((e) => (
                  <option key={e} value={e} disabled={seats.some((s, j) => j !== i && s.empire === e)}>
                    {capitalOf(e).name}
                  </option>
                ))}
              </select>
            </label>
          </li>
        ))}
      </ol>

      <div className="newgame__dice">
        <button type="button" className="button button--small" onClick={rollEmpires}>
          Sortear imperios
        </button>
        <button type="button" className="button button--small" onClick={rollOrder}>
          Sortear orden de juego
        </button>
      </div>
      <p className="panel__hint">
        Las filas van en el orden de juego. Cada jugador recibe un Lord y un Wizard, 195 GT y un castillo en la capital del imperio que elige; con seis jugadores, solo la capital (reglas 23a y 23b). Hay dos juegos de fichas por alineamiento: el segundo jugador del mismo lleva el color pálido.
      </p>
      {problem && (
        <p className="panel__hint newgame__problem" role="alert">
          {problem}
        </p>
      )}
      <div className="game__actions">
        <button type="button" className="button button--primary" disabled={problem !== null} onClick={() => onStart(seats)}>
          Empezar
        </button>
        <button type="button" className="button" onClick={() => onStart(ESTRENO_SEATS)}>
          Estreno de dos
        </button>
        <button type="button" className="button button--ghost" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
