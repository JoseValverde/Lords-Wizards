import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { HelpContent } from './help.ts';
import { findRule } from './rules.ts';

interface HelpLayerProps {
  readonly enabled: boolean;
  /** Contenido de un elemento con `data-help`; null si no hay nada que contar. */
  readonly resolve: (id: string, arg: string | null) => HelpContent | null;
  readonly onOpenRule: (id: string) => void;
}

interface Tip {
  readonly content: HelpContent;
  readonly x: number;
  readonly y: number;
}

/** Lo que tarda en salir la ficha con el puntero quieto. */
const DELAY_MS = 350;
const GAP = 14;

/**
 * Ficha de ayuda: con el modo ayuda activado, al dejar el puntero quieto
 * sobre algo con `data-help` aparece qué es y las reglas que lo cubren. La
 * ficha se queda donde salió para poder llegar a sus enlaces.
 */
export function HelpLayer({ enabled, resolve, onOpenRule }: HelpLayerProps) {
  const [tip, setTip] = useState<Tip | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const resolveRef = useRef(resolve);
  /** La ficha que se cerró a mano: no vuelve a salir hasta pasar a otra cosa. */
  const dismissed = useRef<string | null>(null);
  resolveRef.current = resolve;

  useEffect(() => {
    if (!enabled) {
      setTip(null);
      return;
    }
    let timer: number | undefined;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      window.clearTimeout(timer);
      const target = e.target as Element | null;
      if (target && tipRef.current?.contains(target)) return;
      // Arrastrando no estorba.
      if (e.buttons) {
        setTip(null);
        return;
      }
      const el = target?.closest?.('[data-help]') ?? null;
      const { clientX: x, clientY: y } = e;
      timer = window.setTimeout(() => {
        let content = el ? resolveRef.current(el.getAttribute('data-help')!, el.getAttribute('data-help-arg')) : null;
        if (content?.title !== dismissed.current) dismissed.current = null;
        else content = null;
        setTip((current) => (content && current?.content.title === content.title ? current : content ? { content, x, y } : null));
      }, DELAY_MS);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setTip((current) => {
          if (current) dismissed.current = current.content.title;
          return null;
        });
      }
    };
    const onLeave = () => {
      window.clearTimeout(timer);
      setTip(null);
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('keydown', onKey);
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('keydown', onKey);
      document.documentElement.removeEventListener('pointerleave', onLeave);
    };
  }, [enabled]);

  // Junto al puntero, sin salirse de la ventana.
  useLayoutEffect(() => {
    const el = tipRef.current;
    if (!tip || !el) {
      setPlace(null);
      return;
    }
    const { width, height } = el.getBoundingClientRect();
    const left = tip.x + GAP + width > window.innerWidth - 8 ? Math.max(8, tip.x - GAP - width) : tip.x + GAP;
    const top = tip.y + GAP + height > window.innerHeight - 8 ? Math.max(8, tip.y - GAP - height) : tip.y + GAP;
    setPlace({ left, top });
  }, [tip]);

  if (!enabled || !tip) return null;
  const rules = tip.content.rules.map(findRule).filter((r) => r !== undefined);
  return (
    <div
      ref={tipRef}
      className="help-tip"
      role="dialog"
      aria-label={tip.content.title}
      style={place ? { left: place.left, top: place.top } : { left: -9999, top: 0 }}
    >
      <div className="help-tip__head">
        <p className="help-tip__title">{tip.content.title}</p>
        <button
          type="button"
          className="help-tip__close"
          aria-label="Cerrar la ayuda"
          title="Cerrar (Escape)"
          onClick={() => {
            dismissed.current = tip.content.title;
            setTip(null);
          }}
        >
          ✕
        </button>
      </div>
      {tip.content.body.map((p, i) => (
        <p key={i} className="help-tip__text">
          {p}
        </p>
      ))}
      {rules.length > 0 && (
        <div className="log__rules help-tip__rules">
          {rules.map((r) => (
            <button key={r.id} type="button" className="rule-chip" onClick={() => onOpenRule(r.id)}>
              {r.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
