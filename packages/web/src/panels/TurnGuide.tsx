import { LAST_TURN, MODE_NAMES, MODE_SUMMARIES, PHASE_NAMES, turnInfo, type GameMode, type PhaseId } from '@lw/engine';
import { rule } from '../rules.ts';

/** La guía para jugadores, en el repositorio. */
const GUIDE_URL = 'https://github.com/JoseValverde/App-Wargame-Lords---Wizards--1977-/blob/main/docs/guia-de-juego.md';

export interface Phase {
  readonly id: string;
  readonly name: string;
  readonly how: string;
  readonly rules: readonly string[];
}

/**
 * Fases del turno, con cómo se hace cada una en esta mesa. La atrición va
 * después del combate y antes de cobrar y contratar (reglas 14 y 18), no al
 * final como en la hoja de fases.
 */
export function phasesOf(turn: number, advanced = false): Phase[] {
  const info = turnInfo(turn);
  const phases: Phase[] = [
    {
      id: 'move',
      name: 'Movimiento',
      how: 'Arrastra tus pilas. Al tocar una, la zona marcada es hasta dónde llega con los MP que le quedan; cada paso los gasta y al pasar el turno vuelven. Para dividir una pila, marca en el inspector las fichas que mueves. Las flotas embarcan y desembarcan en los puertos desde el inspector; un roc, un narque o un skorre lleva a una ficha hasta siete hexes si los arrastras juntos.',
      rules: ['7', 'tec', '7c', '7d'],
    },
    {
      id: 'legends',
      name: 'Leyendas',
      how: advanced
        ? 'Si tienes fichas junto a una ciudad con leyenda, en el panel Ciudades con leyenda puedes explorarla (un 1 descubre sus defensas y la leyenda) o regatear con un líder en vez de atacarla (tabla de regateo). También puedes tocarla y descubrirla en el inspector.'
        : 'Si tienes fichas junto a una ciudad con leyenda, tócala y descúbrela en el inspector: monstruo, objeto o nada.',
      rules: advanced ? ['bar', 'sc', 'bt', '11', '10'] : ['11', '10'],
    },
    {
      id: 'combat',
      name: 'Combate',
      how: 'Toca el hex enemigo y pulsa "Atacar este hex": el panel de combate calcula la columna, tira y te dice las bajas. Una ciudad con leyenda se ataca con todas las fichas: primero declaras el ataque y salen sus defensas. Si hay líderes, antes de la primera ronda se tiran los duelos de Lord contra Lord y de Wizard contra Wizard, y un líder puede usar un objeto mágico antes de cada ronda. Tras cada ronda, el atacante dice primero si intenta retirarse; si se retiran los dos, se va antes el defensor.' + (advanced ? ' Con el Avanzado, tus flotas de guerra atacan a las flotas enemigas de su hex desde el panel Flotas de guerra.' : '') + '',
      rules: advanced ? ['8', 'crt', '8c', '8f', 'nav'] : ['8', 'crt', '8c', '8f'],
    },
  ];
  if (info.attrition) {
    phases.push({
      id: 'attrition',
      name: 'Atrición',
      how: 'Antes de cobrar y contratar: en el panel Economía, cada jugador tira el dado y elige qué tropas pierde. No cuentan líderes, unidades especiales ni lo recién contratado.',
      rules: ['14'],
    });
  }
  // En el Avanzado, al acabar el mes, se cobran impuestos extra a las ciudades antes de contratar (Avanzado, regla 1).
  if (advanced && info.endsMonth) {
    phases.push({
      id: 'tax',
      name: 'Impuestos',
      how: 'Después de la atrición y antes de cobrar los ingresos: en el panel Economía, declaras el doble o el triple en las ciudades que quieras y tiras. Con un asterisco, la ciudad se rebela: salen rebeldes (el dado por el valor de la ciudad) y hay que combatirlos con la guarnición.',
      rules: ['tax', 'reb'],
    });
  }
  phases.push({
    id: 'hire',
    name: 'Contratación',
    how: info.endsMonth
      ? 'Acaba el mes: cobra los ingresos de tus ciudades y pueblos en el panel Economía. Después contrata tropas en tus ciudades y busca unidades especiales con un líder.'
      : 'En el panel Economía, contrata tropas en tus ciudades y busca unidades especiales con un líder. Los ingresos se cobran al acabar el mes.',
    rules: info.endsMonth ? ['17', '13', '13a'] : ['13', '13a'],
  });
  return phases;
}

/** Lo que trae el turno siguiente, en una frase. */
export function nextTurnNote(turn: number, advanced = false): string {
  if (turn >= LAST_TURN) return 'Es el último turno: al acabarlo termina la partida.';
  const next = turnInfo(turn + 1);
  const events = [next.endsMonth && (advanced ? 'al acabarlo se cobran los ingresos, con impuestos extra si quieres' : 'al acabarlo se cobran los ingresos'), next.attrition && 'hay atrición'].filter(Boolean);
  const when = `${next.year !== turnInfo(turn).year ? `Empieza el año ${next.year}. ` : ''}Turno ${next.turnOfYear}, ${next.monthName}`;
  return events.length > 0 ? `${when}: ${events.join(' y ')}.` : `${when}: sin ingresos ni atrición.`;
}

interface TurnGuideProps {
  readonly turn: number;
  readonly mode: GameMode;
  readonly onMode: (mode: GameMode) => void;
  /** Si se juega el Avanzado (Fase 4): añade los impuestos y lo que sigue. */
  readonly advanced: boolean;
  readonly onAdvanced: (on: boolean) => void;
  /** A quién le toca y en qué fase está; null si todavía no hay jugadores. */
  readonly flow: { readonly player: string; readonly phase: PhaseId } | null;
  /** Marca la fase a mano (solo en consejo). */
  readonly onPhase: (id: PhaseId) => void;
  readonly onNextPhase: () => void;
  readonly onEndTurn: () => void;
  /** Pistas sobre lo seleccionado: alcance, enemigos o ciudades al lado. */
  readonly hints: readonly string[];
  readonly onOpenRule: (id: string) => void;
}

export function TurnGuide({ turn, mode, onMode, advanced, onAdvanced, flow, onPhase, onNextPhase, onEndTurn, hints, onOpenRule }: TurnGuideProps) {
  const phases = phasesOf(turn, advanced);
  const phase = flow?.phase ?? null;
  const order = phases.map((p) => p.id);
  return (
    <section className="panel guide" aria-labelledby="guide-title" data-help="guide">
      <h2 id="guide-title" className="panel__title">
        Qué puedes hacer
      </h2>
      <div className="mode" role="radiogroup" aria-label="Modo de la mesa">
        {(['council', 'referee'] as const).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} className={mode === m ? 'mode__option mode__option--on' : 'mode__option'} onClick={() => mode !== m && onMode(m)} title={MODE_SUMMARIES[m]}>
            {MODE_NAMES[m]}
          </button>
        ))}
      </div>
      <p className="panel__hint guide__mode">{MODE_SUMMARIES[mode]}</p>
      <div className="mode" role="radiogroup" aria-label="Reglas de la partida">
        {([false, true] as const).map((on) => (
          <button
            key={String(on)}
            type="button"
            role="radio"
            aria-checked={advanced === on}
            className={advanced === on ? 'mode__option mode__option--on' : 'mode__option'}
            onClick={() => advanced !== on && onAdvanced(on)}
            title={on ? 'El Avanzado añade impuestos y rebeliones, y lo que vendrá en la Fase 4, sobre el Básico.' : 'Solo las reglas del Básico.'}
          >
            {on ? 'Avanzado' : 'Básico'}
          </button>
        ))}
      </div>
      {flow && (
        <div className="guide__turn">
          <p className="guide__now">
            {flow.phase === 'done' ? (
              <strong>Todos han acabado el turno</strong>
            ) : (
              <>
                Turno de <strong>{flow.player}</strong> · fase de <strong>{PHASE_NAMES[flow.phase].toLowerCase()}</strong>
              </>
            )}
          </p>
          <div className="combat__choice">
            <button type="button" className="button button--small" disabled={flow.phase === 'done'} onClick={onNextPhase}>
              Siguiente fase
            </button>
            <button type="button" className="button button--small" disabled={flow.phase === 'done'} onClick={onEndTurn}>
              Acabo mi turno
            </button>
          </div>
        </div>
      )}
      <ol className="guide__phases">
        {phases.map((p) => {
          const current = p.id === phase;
          const past = phase !== null && (phase === 'done' || order.indexOf(p.id as never) < order.indexOf(phase as never));
          return (
            <li key={p.id} className={current ? 'guide__phase guide__phase--current' : past && mode === 'referee' ? 'guide__phase guide__phase--past' : 'guide__phase'}>
              <button type="button" className="guide__name" aria-pressed={current} disabled={mode === 'referee'} title={mode === 'referee' ? 'En modo árbitro se pasa con "Siguiente fase"' : 'Marcar esta fase'} onClick={() => !current && onPhase(p.id as PhaseId)}>
                {p.name}
              </button>
              <p className="guide__how">{p.how}</p>
              <div className="log__rules">
                {p.rules.map((id) => (
                  <button key={id} type="button" className="rule-chip" onClick={() => onOpenRule(id)}>
                    {id === 'crt' ? 'Tabla de combate' : id === 'tec' ? 'Tabla de terreno' : rule(id).label}
                  </button>
                ))}
              </div>
            </li>
          );
        })}
      </ol>
      {hints.length > 0 && (
        <ul className="panel__notes guide__hints" aria-label="Lo seleccionado">
          {hints.map((h, i) => (
            <li key={i}>{h}</li>
          ))}
        </ul>
      )}
      <p className="guide__next">
        <strong>Siguiente turno.</strong> {nextTurnNote(turn, advanced)}
      </p>
      <a className="rule-window__link guide__manual" href={GUIDE_URL} target="_blank" rel="noreferrer">
        Guía de juego ↗
      </a>
    </section>
  );
}
