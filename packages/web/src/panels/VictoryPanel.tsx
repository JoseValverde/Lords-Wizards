import { END_REASON_NAMES, endCondition, LAST_TURN, standings, survivors, type EndReason, type GameState, type Player } from '@lw/engine';
import { ALIGNMENT_COLORS } from '../Counter.tsx';

interface VictoryPanelProps {
  readonly state: GameState;
  readonly players: readonly Player[];
  readonly onEnd: (reason: EndReason) => void;
  readonly onOpenRule: (id: string) => void;
}

/** Cómo va la partida para ganar (regla 16): quién sigue, cómo van de niveles, ingresos, objetos y oro, y cómo acabarla. */
export function VictoryPanel({ state, players, onEnd, onOpenRule }: VictoryPanelProps) {
  const name = (id: string) => players.find((p) => p.id === id)?.name ?? id;
  const table = standings(state);
  const condition = endCondition(state);
  const out = state.playerOrder.filter((id) => !survivors(state).includes(id));
  const top = table[0];
  const tied = (s: (typeof table)[number]) => top !== undefined && s.levels === top.levels && s.income === top.income && s.items === top.items && s.gold === top.gold;
  const ended = state.ended;
  return (
    <section className="panel victory" data-help="victory" aria-labelledby="victory-title">
      <div className="panel__head">
        <h2 id="victory-title" className="panel__title">
          Victoria
        </h2>
        <button type="button" className="rule-chip" onClick={() => onOpenRule('16')}>
          Regla 16
        </button>
      </div>
      {ended && (
        <p className="victory__ended">
          <strong>Fin de la partida:</strong> {END_REASON_NAMES[ended.reason]}. {ended.winners.length === 1 ? 'Gana' : 'Victoria compartida:'} <strong>{ended.winners.map(name).join(' y ')}</strong>.
        </p>
      )}
      {table.length === 0 ? (
        <p className="panel__hint">Todavía no hay líderes en el mapa.</p>
      ) : (
        <table className="standings">
          <caption className="visually-hidden">Niveles, ingresos, objetos y oro de cada jugador</caption>
          <thead>
            <tr>
              <th scope="col">Jugador</th>
              <th scope="col" title="Niveles de todos sus líderes">
                Niv.
              </th>
              <th scope="col" title="GT al mes">
                Ingr.
              </th>
              <th scope="col" title="Objetos mágicos de su alineamiento">
                Obj.
              </th>
              <th scope="col">GT</th>
            </tr>
          </thead>
          <tbody>
            {table.map((s) => (
              <tr key={s.playerId} className={tied(s) ? 'standings__winner' : undefined}>
                <th scope="row">
                  <span className="players__chip" style={{ background: ALIGNMENT_COLORS[state.players[s.playerId]!.alignment] }} /> {name(s.playerId)} <span title="Líderes que le quedan">({s.leaders})</span>
                </th>
                <td>{s.levels}</td>
                <td>{s.income}</td>
                <td>{s.items}</td>
                <td>{s.gold}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {out.length > 0 && <p className="panel__hint">Fuera de la partida, sin líderes: {out.map(name).join(', ')}.</p>}
      <p className="panel__hint">Si se llega al final, gana quien tiene más niveles; con empate, más ingresos, después más objetos de su alineamiento y por último más oro. La fila destacada es quien ganaría ahora.</p>
      {!ended && (
        <div className="combat__choice">
          {condition && (
            <button type="button" className="button button--primary" onClick={() => onEnd(condition.reason)}>
              Acabar: {END_REASON_NAMES[condition.reason]}
            </button>
          )}
          <button type="button" className="button button--small" onClick={() => onEnd('vote')} title="Si todos los jugadores están de acuerdo, la partida acaba en cualquier momento">
            Acabar por voto unánime
          </button>
        </div>
      )}
      {!ended && !condition && state.turn < LAST_TURN && <p className="panel__hint">La partida acaba antes si solo queda un líder en el mapa o si los líderes que quedan son de un solo jugador.</p>}
    </section>
  );
}
