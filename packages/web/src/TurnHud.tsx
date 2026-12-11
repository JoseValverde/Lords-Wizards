import {
  incomeOf,
  LAST_TURN,
  MONTH_NAMES,
  PHASE_NAMES,
  phasesFor,
  TURNS_PER_MONTH,
  turnInfo,
  type GameMode,
  type GameState,
  type PhaseId,
  type PlayerId,
} from '@lw/engine';
import { AlignmentEmblem } from './Counter.tsx';
import { ALIGNMENT_COLORS } from './theme.ts';

interface TurnHudProps {
  readonly state: GameState;
  readonly activeId: PlayerId | null;
  readonly mode: GameMode;
  readonly onPhase: (id: PhaseId) => void;
  readonly onNextPhase: () => void;
  readonly onEndTurn: () => void;
  readonly onAdvance: () => void;
  /** Por qué no se puede pasar de turno todavía (modo árbitro), o null. */
  readonly locked: string | null;
}

/**
 * La cartela del turno, siempre a la vista: quién juega, con qué tesoro, en
 * qué fase está y en qué punto del año. Es lo primero que hay que saber en
 * cada momento de la partida; el resto de paneles lo amplían.
 */
export function TurnHud({ state, activeId, mode, onPhase, onNextPhase, onEndTurn, onAdvance, locked }: TurnHudProps) {
  const info = turnInfo(state.turn);
  const player = activeId ? state.players[activeId] : undefined;
  const phases = phasesFor(state.turn, state.advanced);
  const done = state.phase === 'done';
  const currentIndex = done ? phases.length : phases.indexOf(state.phase as Exclude<PhaseId, 'done'>);
  const income = activeId ? incomeOf(state, activeId).total : 0;
  const others = state.playerOrder.filter((id) => id !== activeId).map((id) => state.players[id]!).filter(Boolean);
  const next = state.turn < LAST_TURN ? turnInfo(state.turn + 1) : null;

  return (
    <section className="hud carta" aria-label="Turno en juego" data-help="hud">
      <div className="hud__who">
        {player ? (
          <>
            <svg className="hud__emblem" viewBox="-12 -12 24 24" aria-hidden="true">
              <circle r={12} fill={ALIGNMENT_COLORS[player.alignment]} />
              <AlignmentEmblem alignment={player.alignment} r={8.5} />
            </svg>
            <div>
              <p className="hud__label">{done ? 'Han jugado todos' : 'Juega'}</p>
              <p className="hud__player">{player.name}</p>
            </div>
          </>
        ) : (
          <p className="hud__player">Sin jugadores</p>
        )}
      </div>

      {player && (
        <div className="hud__gold" title="Tesoro en caja e ingresos de sus ciudades y pueblos">
          <p className="hud__label">Tesoro</p>
          <p className="hud__value">
            {player.gold} <small>GT</small>
          </p>
          <p className="hud__sub">+{income} GT al mes</p>
        </div>
      )}

      <div className="hud__phases">
        <p className="hud__label">Fase del turno</p>
        <ol className="phase-steps">
          {phases.map((id, i) => {
            const state_ = i < currentIndex ? 'past' : i === currentIndex ? 'now' : 'next';
            return (
              <li key={id} className={`phase-steps__step phase-steps__step--${state_}`} aria-current={state_ === 'now' ? 'step' : undefined}>
                <button
                  type="button"
                  className="phase-steps__button"
                  disabled={mode === 'referee'}
                  title={mode === 'referee' ? 'En modo árbitro se pasa con "Siguiente fase"' : `Marcar ${PHASE_NAMES[id].toLowerCase()}`}
                  onClick={() => state_ !== 'now' && onPhase(id)}
                >
                  <span className="phase-steps__num">{i + 1}</span>
                  {PHASE_NAMES[id]}
                </button>
              </li>
            );
          })}
        </ol>
        <div className="hud__actions">
          <button type="button" className="button button--accent" disabled={done || !player} onClick={onNextPhase}>
            Siguiente fase
          </button>
          <button type="button" className="button" disabled={done || !player} onClick={onEndTurn}>
            Acabo mi turno
          </button>
        </div>
      </div>

      <div className="hud__when">
        <p className="hud__label">
          Año {info.year} · {info.monthName}
        </p>
        <p className="hud__value hud__value--small">
          Turno {info.turnOfYear} <small>de 18</small>
        </p>
        <ol className="year-track" aria-label={`Turnos del año ${info.year}`}>
          {MONTH_NAMES.map((name, m) => (
            <li key={name} className="year-track__month" title={name}>
              {Array.from({ length: TURNS_PER_MONTH }, (_, k) => {
                const t = m * TURNS_PER_MONTH + k + 1;
                const cls = t === info.turnOfYear ? 'now' : t < info.turnOfYear ? 'past' : 'next';
                return <span key={t} className={`year-track__turn year-track__turn--${cls}${t % 6 === 0 ? ' year-track__turn--attrition' : ''}`} />;
              })}
            </li>
          ))}
        </ol>
        <button type="button" className="button" onClick={onAdvance} disabled={!next || locked !== null} title={locked ?? undefined} data-help="turn-track">
          {next ? `Pasar al turno ${next.turnOfYear}` : 'Fin de la partida'}
        </button>
      </div>

      {others.length > 0 && (
        <ul className="hud__others" aria-label="Los demás bandos">
          {others.map((p) => (
            <li key={p.id}>
              <span className="hud__chip" style={{ background: ALIGNMENT_COLORS[p.alignment] }} aria-hidden="true" />
              {p.name} · {p.gold} GT
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
