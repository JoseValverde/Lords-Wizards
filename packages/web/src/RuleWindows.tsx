import { useEffect, useRef, type PointerEvent } from 'react';
import { rule, rulebookUrl } from './rules.ts';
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

interface RuleWindowsProps {
  readonly windows: readonly OpenRule[];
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
export function RuleWindows({ windows, onMove, onFocus, onClose }: RuleWindowsProps) {
  return (
    <div className="rule-windows">
      {windows.map((w) => (
        <RuleWindow key={w.id} open={w} onMove={onMove} onFocus={onFocus} onClose={onClose} />
      ))}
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
      style={{ left: open.x, top: open.y, zIndex: 100 + open.z, width: r.table === 'crt' ? 620 : WIDTH }}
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
          <span className="rule-window__label">{r.label}</span>
          <h2 id={`rule-${open.id}`} className="rule-window__title">
            {r.title}
          </h2>
        </div>
        <button ref={closeRef} type="button" className="button button--ghost" onClick={() => onClose(open.id)} aria-label={`Cerrar ${r.label}`}>
          ✕
        </button>
      </header>
      <div className="rule-window__body">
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
          {r.page !== null ? `Leer en el reglamento, página ${r.page}` : 'Ver la hoja en el reglamento'} ↗
        </a>
        <p className="rule-window__hint">Resumen propio; el texto completo está en el reglamento.</p>
      </div>
    </section>
  );
}
