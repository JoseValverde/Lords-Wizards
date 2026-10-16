import type { GameEvent } from '@lw/engine';
import { useState } from 'react';

export interface RollRecord {
  readonly turn: number;
  readonly purpose: string;
  readonly values: readonly number[];
}

/** Tiradas del historial, la más reciente primero, con el turno en que se hicieron. */
export function rollHistory(history: readonly (readonly GameEvent[])[]): RollRecord[] {
  const rolls: RollRecord[] = [];
  let turn = 1;
  for (const event of history.flat()) {
    if (event.type === 'TurnAdvanced') turn = event.turn;
    else if (event.type === 'DiceRolled') rolls.push({ turn, purpose: event.purpose, values: event.values });
  }
  return rolls.reverse();
}

// Posición de los puntos de cada cara, en una cuadrícula de 3 × 3.
const PIPS: Record<number, readonly [number, number][]> = {
  1: [[1, 1]],
  2: [[0, 0], [2, 2]],
  3: [[0, 0], [1, 1], [2, 2]],
  4: [[0, 0], [2, 0], [0, 2], [2, 2]],
  5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]],
  6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]],
};

export function DieFace({ value, size = 44 }: { readonly value: number; readonly size?: number }) {
  return (
    <svg className="die" width={size} height={size} viewBox="0 0 30 30" role="img" aria-label={`${value}`}>
      <rect x={1} y={1} width={28} height={28} rx={5} />
      {(PIPS[value] ?? []).map(([cx, cy]) => (
        <circle key={`${cx}${cy}`} cx={8 + cx * 7} cy={8 + cy * 7} r={2.6} />
      ))}
    </svg>
  );
}

interface DicePanelProps {
  readonly history: readonly (readonly GameEvent[])[];
  readonly onRoll: (count: number, purpose: string) => void;
  readonly onOpenRule: (id: string) => void;
}

export function DicePanel({ history, onRoll, onOpenRule }: DicePanelProps) {
  const [purpose, setPurpose] = useState('');
  const rolls = rollHistory(history);
  const [last, ...earlier] = rolls;

  return (
    <section className="panel" data-help="dice" aria-labelledby="dice-title">
      <h2 id="dice-title" className="panel__title">
        Dados
      </h2>
      <label className="field">
        Para qué (opcional)
        <input type="text" value={purpose} placeholder="combate, retirada, contratar un dragón…" onChange={(e) => setPurpose(e.target.value)} />
      </label>
      <div className="log__rules dice__tables">
        <button type="button" className="rule-chip" onClick={() => onOpenRule('crt')}>
          Tabla de combate
        </button>
        <button type="button" className="rule-chip" onClick={() => onOpenRule('tec')}>
          Tabla de terreno
        </button>
      </div>
      <div className="dice__buttons">
        <button type="button" className="button" onClick={() => onRoll(1, purpose)}>
          Tirar 1d6
        </button>
        <button type="button" className="button" onClick={() => onRoll(2, purpose)}>
          Tirar 2d6
        </button>
      </div>

      <div className="dice__last" aria-live="polite">
        {last ? (
          <>
            <div className="dice__faces">
              {last.values.map((v, i) => (
                <DieFace key={i} value={v} />
              ))}
              {last.values.length > 1 && <span className="dice__total">= {last.values.reduce((a, b) => a + b, 0)}</span>}
            </div>
            <span className="dice__meta">{last.purpose || 'Sin motivo'}</span>
          </>
        ) : (
          <span className="dice__meta">Todavía no se ha tirado.</span>
        )}
      </div>

      {earlier.length > 0 && (
        <ol className="dice__history" aria-label="Tiradas anteriores">
          {earlier.slice(0, 5).map((r, i) => (
            <li key={i}>
              <span className="dice__values">{r.values.join(' + ')}</span>
              <span className="dice__meta">
                turno {r.turn}
                {r.purpose ? ` · ${r.purpose}` : ''}
              </span>
            </li>
          ))}
        </ol>
      )}
      <p className="panel__hint">Las tiradas quedan en el registro de la partida. Si deshaces una y vuelves a tirar, sale lo mismo.</p>
    </section>
  );
}
