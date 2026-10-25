import { LAST_TURN, MONTH_NAMES, TURNS_PER_MONTH, turnInfo, YEARS } from '@lw/engine';

interface TurnTrackProps {
  readonly turn: number;
  readonly onAdvance: () => void;
  /** Por qué no se puede pasar de turno todavía (modo árbitro), o null. */
  readonly locked: string | null;
}

/**
 * Pista de turnos como la del tablero: año 1-3 y turno 1-18. Aquí los 18
 * turnos van en columnas por mes (dos turnos cada uno) para ver el calendario.
 */
export function TurnTrack({ turn, onAdvance, locked }: TurnTrackProps) {
  const info = turnInfo(turn);
  return (
    <section className="panel" data-help="turn-track" aria-labelledby="turn-title">
      <h2 id="turn-title" className="panel__title">
        Turno
      </h2>
      <p className="panel__lead">
        Año {info.year} · turno {info.turnOfYear} de 18 · {info.monthName}
      </p>

      <div className="years" role="list" aria-label="Año">
        {Array.from({ length: YEARS }, (_, i) => i + 1).map((y) => (
          <span key={y} role="listitem" className={y === info.year ? 'years__cell years__cell--current' : 'years__cell'}>
            {y}
          </span>
        ))}
      </div>

      <div className="months" role="table" aria-label={`Turnos del año ${info.year}`}>
        {MONTH_NAMES.map((name, m) => (
          <div key={name} className="months__col" role="row">
            <span className="months__name" role="rowheader" title={name}>
              {name.slice(0, 3)}
            </span>
            {Array.from({ length: TURNS_PER_MONTH }, (_, k) => {
              const t = m * TURNS_PER_MONTH + k + 1;
              const attrition = t % 6 === 0;
              const classes = ['months__cell'];
              if (t === info.turnOfYear) classes.push('months__cell--current');
              else if (t < info.turnOfYear) classes.push('months__cell--past');
              if (attrition) classes.push('months__cell--attrition');
              return (
                <span key={t} role="cell" className={classes.join(' ')} title={attrition ? `Turno ${t}: atrición tras el combate` : `Turno ${t}`}>
                  {t}
                </span>
              );
            })}
          </div>
        ))}
      </div>

      <ul className="panel__notes">
        {info.endsMonth && <li>Al acabar este turno termina {info.monthName}: se cobran los ingresos.</li>}
        {info.attrition && <li>Este turno hay atrición, después del combate y antes de cobrar y contratar.</li>}
        {!info.endsMonth && !info.attrition && <li>Primer turno de {info.monthName}.</li>}
      </ul>

      {locked && <p className="panel__hint">{locked}</p>}
      <button type="button" className="button button--primary" onClick={onAdvance} disabled={turn >= LAST_TURN || locked !== null}>
        {turn >= LAST_TURN ? 'Fin de la partida' : `Pasar al turno ${turnInfo(turn + 1).turnOfYear}${turnInfo(turn + 1).year !== info.year ? ` del año ${turnInfo(turn + 1).year}` : ''}`}
      </button>
    </section>
  );
}
