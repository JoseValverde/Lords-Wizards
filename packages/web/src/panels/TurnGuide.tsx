import { LAST_TURN, turnInfo } from '@lw/engine';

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
export function phasesOf(turn: number): Phase[] {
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
      how: 'Si tienes fichas junto a una ciudad con leyenda, tócala y descúbrela en el inspector: monstruo, objeto o nada.',
      rules: ['11', '10'],
    },
    {
      id: 'combat',
      name: 'Combate',
      how: 'Toca el hex enemigo y pulsa "Atacar este hex": el panel de combate calcula la columna, tira y te dice las bajas. Una ciudad con leyenda se ataca con todas las fichas: primero declaras el ataque y salen sus defensas. Si hay líderes, antes de la primera ronda se tiran los duelos de Lord contra Lord y de Wizard contra Wizard, y un líder puede usar un objeto mágico antes de cada ronda. Tras cada ronda, el atacante dice primero si intenta retirarse; si se retiran los dos, se va antes el defensor.',
      rules: ['8', 'crt', '8c', '8f'],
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
export function nextTurnNote(turn: number): string {
  if (turn >= LAST_TURN) return 'Es el último turno: al acabarlo termina la partida.';
  const next = turnInfo(turn + 1);
  const events = [next.endsMonth && 'al acabarlo se cobran los ingresos', next.attrition && 'hay atrición'].filter(Boolean);
  const when = `${next.year !== turnInfo(turn).year ? `Empieza el año ${next.year}. ` : ''}Turno ${next.turnOfYear}, ${next.monthName}`;
  return events.length > 0 ? `${when}: ${events.join(' y ')}.` : `${when}: sin ingresos ni atrición.`;
}

interface TurnGuideProps {
  readonly turn: number;
  readonly phase: string | null;
  readonly onPhase: (id: string | null) => void;
  /** Pistas sobre lo seleccionado: alcance, enemigos o ciudades al lado. */
  readonly hints: readonly string[];
  readonly onOpenRule: (id: string) => void;
}

export function TurnGuide({ turn, phase, onPhase, hints, onOpenRule }: TurnGuideProps) {
  const phases = phasesOf(turn);
  return (
    <section className="panel guide" aria-labelledby="guide-title" data-help="guide">
      <h2 id="guide-title" className="panel__title">
        Qué puedes hacer
      </h2>
      <ol className="guide__phases">
        {phases.map((p) => {
          const current = p.id === phase;
          return (
            <li key={p.id} className={current ? 'guide__phase guide__phase--current' : 'guide__phase'}>
              <button type="button" className="guide__name" aria-pressed={current} onClick={() => onPhase(current ? null : p.id)}>
                {p.name}
              </button>
              <p className="guide__how">{p.how}</p>
              <div className="log__rules">
                {p.rules.map((id) => (
                  <button key={id} type="button" className="rule-chip" onClick={() => onOpenRule(id)}>
                    {id === 'crt' ? 'Tabla de combate' : id === 'tec' ? 'Tabla de terreno' : `Regla ${id}`}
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
        <strong>Siguiente turno.</strong> {nextTurnNote(turn)}
      </p>
      <a className="rule-window__link guide__manual" href={GUIDE_URL} target="_blank" rel="noreferrer">
        Guía de juego ↗
      </a>
    </section>
  );
}
