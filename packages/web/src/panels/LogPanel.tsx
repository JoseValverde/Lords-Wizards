import type { LogEntry } from '../log.ts';
import { findRule } from '../rules.ts';

interface LogPanelProps {
  readonly entries: readonly LogEntry[];
  /** Primera orden llegada en el último fichero importado; esas entradas se marcan como nuevas. */
  readonly newSince: number | null;
  readonly onOpenRule: (id: string) => void;
}

/** Si una entrada llegó en el último fichero importado (las claves son la posición en el historial). */
export const isNewEntry = (key: string, newSince: number | null): boolean =>
  newSince !== null && /^\d+$/.test(key) && Number(key) >= newSince;

/** Registro de la partida: qué ha pasado, explicado, con enlaces a las reglas. */
export function LogPanel({ entries, newSince, onOpenRule }: LogPanelProps) {
  return (
    <section className="log" data-help="log" aria-labelledby="log-title">
      <h2 id="log-title" className="panel__title log__title">
        Registro
      </h2>
      <ol className="log__list" aria-live="polite">
        {entries.map((entry) => (
          <li key={entry.key} className={isNewEntry(entry.key, newSince) ? 'log__entry log__entry--new' : 'log__entry'}>
            <span className="log__when">
              Año {entry.year} · turno {entry.turnOfYear} · {entry.monthName}
              {isNewEntry(entry.key, newSince) && <span className="log__badge">Nuevo</span>}
            </span>
            <p className="log__text">{entry.text}</p>
            {entry.details.length > 0 && (
              <ul className="log__details">
                {entry.details.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            )}
            {entry.rules.length > 0 && (
              <div className="log__rules">
                {entry.rules.map((id) => {
                  const r = findRule(id);
                  if (!r) return null;
                  return (
                    <button key={id} type="button" className="rule-chip" onClick={() => onOpenRule(id)} title={`Abrir ${r.label}: ${r.title}`}>
                      {r.label} · {r.title}
                    </button>
                  );
                })}
              </div>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
