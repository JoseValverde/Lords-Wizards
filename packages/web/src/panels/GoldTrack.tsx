import type { Player, PlayerId } from '@lw/engine';
import { useState } from 'react';
import { ALIGNMENT_COLORS } from '../Counter.tsx';

interface GoldTrackProps {
  readonly players: readonly Player[];
  readonly onAdjust: (playerId: PlayerId, amount: number) => void;
  readonly onTransfer: (from: PlayerId, to: PlayerId, amount: number) => void;
  /** Por qué el oro no se corrige a mano ahora (modo árbitro). */
  readonly adjustProblem?: string | null;
}

/** Lo que marca la pista del tablero: centenas, decenas y unidades, hasta 999. */
export function trackDigits(gold: number): [number, number, number] {
  const g = Math.max(0, Math.min(999, Math.floor(gold)));
  return [Math.floor(g / 100), Math.floor(g / 10) % 10, g % 10];
}

const ROWS = [
  { label: 'Centenas', unit: 100, cell: (d: number) => `${d}00` },
  { label: 'Decenas', unit: 10, cell: (d: number) => `${d}0` },
  { label: 'Unidades', unit: 1, cell: (d: number) => `${d}` },
] as const;

/**
 * Pista de Talentos de Oro como la del tablero: tres filas (centenas,
 * decenas y unidades) con un marcador por jugador en cada una.
 */
export function GoldTrack({ players, onAdjust, onTransfer, adjustProblem = null }: GoldTrackProps) {
  const [amount, setAmount] = useState(10);
  const [from, setFrom] = useState<PlayerId>(players[0]?.id ?? '');
  const [to, setTo] = useState<PlayerId>(players[1]?.id ?? '');
  const valid = Number.isInteger(amount) && amount > 0;

  return (
    <section className="panel" data-help="gold" aria-labelledby="gold-title">
      <h2 id="gold-title" className="panel__title">
        Talentos de Oro
      </h2>

      <div className="gt-track" role="img" aria-label={players.map((p) => `${p.name}: ${p.gold} GT`).join('; ')}>
        {ROWS.map((row, r) => (
          <div key={row.label} className="gt-track__row">
            {Array.from({ length: 10 }, (_, d) => (
              <span key={d} className="gt-track__cell">
                <span className="gt-track__value">{row.cell(d)}</span>
                <span className="gt-track__markers">
                  {players
                    .filter((p) => trackDigits(p.gold)[r] === d)
                    .map((p) => (
                      <span key={p.id} className="gt-track__marker" style={{ background: ALIGNMENT_COLORS[p.alignment] }} />
                    ))}
                </span>
              </span>
            ))}
          </div>
        ))}
      </div>

      <label className="field field--inline">
        Cantidad
        <input type="number" min={1} step={1} value={amount} onChange={(e) => setAmount(Math.floor(Number(e.target.value)))} />
      </label>

      <ul className="players">
        {players.map((p) => (
          <li key={p.id} className="players__row">
            <span className="players__chip" style={{ background: ALIGNMENT_COLORS[p.alignment] }} />
            <span className="players__name">{p.name}</span>
            <span className="players__gold">
              {p.gold} GT{p.gold > 999 && <small> (la pista llega a 999)</small>}
            </span>
            <button type="button" className="button button--small" disabled={!valid || adjustProblem !== null} title={adjustProblem ?? ''} onClick={() => onAdjust(p.id, amount)} aria-label={`Sumar ${amount} GT a ${p.name}`}>
              +{valid ? amount : ''}
            </button>
            <button
              type="button"
              className="button button--small"
              disabled={!valid || p.gold < amount || adjustProblem !== null}
              title={adjustProblem ?? ''}
              onClick={() => onAdjust(p.id, -amount)}
              aria-label={`Restar ${amount} GT a ${p.name}`}
            >
              −{valid ? amount : ''}
            </button>
          </li>
        ))}
      </ul>
      {adjustProblem && <p className="gate__why gate__why--inline">{adjustProblem}</p>}

      {players.length > 1 && (
        <div className="transfer">
          <span>Dar</span>
          <select value={from} onChange={(e) => setFrom(e.target.value)} aria-label="De">
            {players.map((p) => (
              <option key={p.id} value={p.id}>
                de {p.name}
              </option>
            ))}
          </select>
          <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="A">
            {players.map((p) => (
              <option key={p.id} value={p.id}>
                a {p.name}
              </option>
            ))}
          </select>
          <button type="button" className="button button--small" disabled={!valid || from === to} onClick={() => onTransfer(from, to, amount)}>
            Dar {valid ? amount : ''} GT
          </button>
        </div>
      )}
    </section>
  );
}
