import { controlledPlaces, type GameState } from '@lw/engine';
import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react';
import { ALIGNMENT_COLORS } from './theme.ts';
import { rule, rulebookPublished, rulebookUrl } from './rules.ts';
import { BargainTable, CrtTable, DuelTable, TaxTable, TecTable } from './Tables.tsx';

export interface OpenRule {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  /** Orden de apilado: la de z más alto va encima. */
  readonly z: number;
}

/** Pone una ventana encima de las demás sin cambiar el orden de la lista (que cortaría un arrastre). */
export function raiseWindow(open: readonly OpenRule[], id: string): OpenRule[] {
  const top = Math.max(0, ...open.map((w) => w.z));
  const target = open.find((w) => w.id === id);
  if (!target || (target.z === top && open.filter((w) => w.z === top).length === 1)) return [...open];
  return open.map((w) => (w.id === id ? { ...w, z: top + 1 } : w));
}

/** Abre una regla, o la sube si ya estaba abierta. */
export function openWindow(open: readonly OpenRule[], id: string, viewport: { width: number; height: number }): OpenRule[] {
  if (open.some((w) => w.id === id)) return raiseWindow(open, id);
  const top = Math.max(0, ...open.map((w) => w.z));
  return [...open, { id, ...nextWindowPosition(open, viewport), z: top + 1 }];
}

/** La ventana del primer turno: qué se permite antes de mover y qué es de cada jugador. No es una regla. */
export const FIRST_TURN_WINDOW = 'primer-turno';

interface RuleWindowsProps {
  readonly windows: readonly OpenRule[];
  readonly state: GameState;
  readonly onOpenRule: (id: string) => void;
  readonly onMove: (id: string, x: number, y: number) => void;
  readonly onFocus: (id: string) => void;
  readonly onClose: (id: string) => void;
}

const WIDTH = 340;

/** Siguiente posición libre: en cascada desde arriba a la izquierda del mapa. */
export function nextWindowPosition(open: readonly OpenRule[], viewport: { width: number; height: number }): { x: number; y: number } {
  const step = open.length % 8;
  const x = Math.min(320 + step * 28, Math.max(16, viewport.width - WIDTH - 16));
  const y = Math.min(72 + step * 28, Math.max(16, viewport.height - 260));
  return { x, y };
}

/** Ventanas flotantes con el resumen de una regla, que se arrastran por la cabecera. */
export function RuleWindows({ windows, state, onOpenRule, onMove, onFocus, onClose }: RuleWindowsProps) {
  return (
    <div className="rule-windows">
      {windows.map((w) =>
        w.id === FIRST_TURN_WINDOW ? (
          <FloatingWindow key={w.id} open={w} label="Turno 1" title="Lo que se permite en el primer turno" closeLabel="Cerrar el primer turno" onMove={onMove} onFocus={onFocus} onClose={onClose}>
            <FirstTurn state={state} onOpenRule={onOpenRule} />
          </FloatingWindow>
        ) : (
          <RuleWindow key={w.id} open={w} onMove={onMove} onFocus={onFocus} onClose={onClose} />
        ),
      )}
    </div>
  );
}

interface RuleWindowProps {
  readonly open: OpenRule;
  readonly onMove: (id: string, x: number, y: number) => void;
  readonly onFocus: (id: string) => void;
  readonly onClose: (id: string) => void;
}

function RuleWindow({ open, onMove, onFocus, onClose }: RuleWindowProps) {
  const r = rule(open.id);
  return (
    <FloatingWindow open={open} label={r.label} title={r.title} closeLabel={`Cerrar ${r.label}`} width={r.table === 'crt' ? 620 : WIDTH} onMove={onMove} onFocus={onFocus} onClose={onClose}>
      {r.summary.map((p, i) => (
        <p key={i}>{p}</p>
      ))}
      {r.table === 'crt' && <CrtTable />}
      {r.table === 'tec' && <TecTable />}
      {r.table === 'tax' && <TaxTable />}
      {r.table === 'bargain' && <BargainTable />}
      {(r.table === 'lvl' || r.table === 'wvw') && <DuelTable kind={r.table === 'lvl' ? 'lord' : 'wizard'} />}
      {r.note && (
        <p className="rule-window__note">
          <strong>Ojo:</strong> {r.note}
        </p>
      )}
      <a className="rule-window__link" href={rulebookUrl(r)} target="_blank" rel="noreferrer">
        {!rulebookPublished()
          ? 'Leer la guía de juego en castellano'
          : r.page !== null
            ? `Leer en el reglamento, página ${r.page}`
            : 'Ver la hoja en el reglamento'}{' '}
        ↗
      </a>
      <p className="rule-window__hint">Resumen propio; el texto completo está en el reglamento.</p>
    </FloatingWindow>
  );
}

interface FloatingWindowProps extends RuleWindowProps {
  readonly label: string;
  readonly title: string;
  readonly closeLabel: string;
  readonly width?: number;
  readonly children: ReactNode;
}

/** Ventana flotante que se arrastra por la cabecera y se cierra con Escape. */
function FloatingWindow({ open, label, title, closeLabel, width = WIDTH, children, onMove, onFocus, onClose }: FloatingWindowProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const stopDrag = useRef<(() => void) | null>(null);

  // Al abrirse, el foco va a la ventana para que Escape y el lector de pantalla la encuentren.
  useEffect(() => {
    closeRef.current?.focus();
    return () => stopDrag.current?.();
  }, []);

  // El arrastre escucha en window: sigue al puntero aunque salga de la cabecera.
  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button, a')) return;
    e.preventDefault();
    const { pointerId } = e;
    const dx = e.clientX - open.x;
    const dy = e.clientY - open.y;
    const move = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const x = Math.min(Math.max(ev.clientX - dx, 80 - WIDTH), window.innerWidth - 80);
      const y = Math.min(Math.max(ev.clientY - dy, 8), window.innerHeight - 48);
      onMove(open.id, x, y);
    };
    const end = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId === pointerId) stopDrag.current?.();
    };
    stopDrag.current?.();
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    stopDrag.current = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      stopDrag.current = null;
    };
  };

  return (
    <section
      className="rule-window"
      style={{ left: open.x, top: open.y, zIndex: 100 + open.z, width }}
      role="dialog"
      aria-labelledby={`rule-${open.id}`}
      onPointerDown={() => onFocus(open.id)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose(open.id);
        }
      }}
    >
      <header className="rule-window__head" onPointerDown={onPointerDown}>
        <div>
          <span className="rule-window__label">{label}</span>
          <h2 id={`rule-${open.id}`} className="rule-window__title">
            {title}
          </h2>
        </div>
        <button ref={closeRef} type="button" className="button button--ghost" onClick={() => onClose(open.id)} aria-label={closeLabel}>
          ✕
        </button>
      </header>
      <div className="rule-window__body">{children}
      </div>
    </section>
  );
}

/** Lo que controla cada jugador: sus ciudades (donde contrata) y sus pueblos (reglas 9d y 23a). */
export function domainsOf(state: GameState) {
  return Object.values(state.players).map((player) => {
    const places = controlledPlaces(state, player.id);
    return { player, cities: places.filter((p) => p.kind === 'city'), villages: places.filter((p) => p.kind === 'village') };
  });
}

/**
 * El primer turno: se contrata antes de mover, con el tesoro inicial, en cualquier ciudad del propio imperio
 * (reglas 18 y 23a); y los dominios de cada jugador, que en el mapa llevan un cerco de su color.
 */
function FirstTurn({ state, onOpenRule }: { readonly state: GameState; readonly onOpenRule: (id: string) => void }) {
  const players = Object.values(state.players);
  return (
    <>
      <p>
        <strong>Se contrata antes de mover.</strong> Es la única vez: cada jugador paga con su tesoro inicial, 120 GT del Lord y 75 del Wizard (regla 18). Desde el turno 2 se contrata al final, en la fase de contratación.
      </p>
      <p>
        <strong>En cualquier ciudad de tu imperio,</strong> aunque no tengas tropas en ella: al empezar controlas todas las ciudades y pueblos de tu imperio, y en cada una de tus ciudades se contrata (reglas 23a y 13b). En las ciudades de otro jugador y en las libres, no.
      </p>
      <p>Solo tropas de tu alineamiento (regla 13c). Las unidades especiales no se compran en una ciudad: las busca un Lord o un Wizard en su hex (regla 13a.1).</p>
      <h3 className="first-turn__title">Dominios de cada jugador</h3>
      {players.length === 0 ? (
        <p>Todavía no hay jugadores.</p>
      ) : (
        <ul className="first-turn__domains">
          {domainsOf(state).map(({ player, cities, villages }) => {
            return (
              <li key={player.id}>
                <span className="first-turn__swatch" style={{ background: ALIGNMENT_COLORS[player.alignment] }} aria-hidden="true" />
                <span>
                  <strong>{player.name}.</strong>{' '}
                  {cities.length === 0 ? 'Sin ciudades' : `Ciudades: ${cities.map((c) => (c.capital ? `${c.name} (capital)` : c.name)).join(', ')}`}
                  {villages.length > 0 && `. Pueblos: ${villages.map((v) => v.name).join(', ')}`}.
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <p className="rule-window__hint">En el mapa, lo de cada jugador lleva un cerco de su color: continuo en las ciudades y a trazos en los pueblos.</p>
      <div className="log__rules">
        {['18', '23', '13'].map((id) => (
          <button key={id} type="button" className="rule-chip" onClick={() => onOpenRule(id)}>
            {rule(id).label}
          </button>
        ))}
      </div>
    </>
  );
}
