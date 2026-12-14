import {
  activePlayer,
  hexEquals,
  hexKey,
  hexToPixel,
  movePoints,
  parseHexKey,
  pixelToHex,
  stacksByHex,
  type AttackMark,
  type GameState,
  type Hex,
  type LegendMark,
  type StackReach,
  type Unit,
  type UnitId,
} from '@lw/engine';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent } from 'react';
import { ALIGNMENT_COLORS, levelBadge, Stack, unitName, UNOWNED_COLOR } from './Counter.tsx';
import { CastleBadge, LegendToken } from './Markers.tsx';
import { buildMapArt } from './mapArt.ts';
import {
  centerHex,
  describeHex,
  gridPath,
  hexPath,
  hexPoints,
  hexRadius,
  isMapHex,
  layout,
  mapHexes,
  nameOf,
  PLACES,
  stepHex,
  terrainName,
  toMapCoord,
  worldSize,
  type StepKey,
} from './mapData.ts';
import { INK } from './theme.ts';
import {
  clampViewport,
  fitInside,
  fitToView,
  keepVisible,
  panBy,
  scaleLimits,
  screenToWorld,
  zoomAt,
  type Point,
  type Size,
  type Viewport,
} from './viewport.ts';

/** El mapa en vector: se dibuja una vez, a partir de data/map. */
const MAP_ART = buildMapArt().svg;
const COUNTER_SIZE = hexRadius * 1.15;
const LEGEND_SIZE = hexRadius * 0.95;
const CASTLE_SIZE = hexRadius * 0.6;
const BUTTON_ZOOM = 1.6;
/** Píxeles de pantalla que hay que mover el puntero para que un toque sea arrastre y no clic. */
const DRAG_THRESHOLD = 5;

interface Drag {
  readonly unitIds: readonly UnitId[];
  readonly from: Hex;
  readonly pointerId: number;
  readonly start: Point;
  /** Desde el puntero hasta el centro de la pila, en píxeles del mapa. */
  readonly offset: Point;
  readonly at: Point;
  /** Si ya pasó el umbral; si no, al soltar cuenta como clic. */
  readonly moving: boolean;
}

interface Press {
  readonly start: Point;
  readonly moved: boolean;
}

interface MapViewProps {
  /** Cambia cuando cambia el hueco libre entre cartelas: el mapa entero se reencuadra. */
  readonly layoutKey?: string;
  readonly state: GameState;
  readonly showGrid: boolean;
  readonly selectedHex: Hex | null;
  /** Fichas marcadas en el inspector: si se arrastra su hex, se mueven solo ellas. */
  readonly selectedUnitIds: readonly UnitId[];
  readonly onHoverHex: (hex: Hex | null) => void;
  readonly onSelectHex: (hex: Hex | null) => void;
  readonly onMoveUnits: (unitIds: readonly UnitId[], to: Hex) => void;
  /** Hasta dónde llegan unas fichas este turno; null si no se puede saber. */
  readonly reachOf: (unitIds: readonly UnitId[]) => StackReach | null;
  /** Indicadores de la fase en curso: estado de las leyendas (fase de leyendas) o hexes atacables (fase de combate). */
  readonly marks?: { readonly legends: readonly LegendMark[]; readonly attacks: readonly AttackMark[] };
}

const mpText = (n: number): string => (n === 0.5 ? 'medio MP' : `${String(n).replace('.5', ' y medio')} MP`);

const STEP_KEYS: readonly string[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

/** Lo que se lee en voz alta del hex del cursor: posición, lugar, terreno y fichas. */
function announceHex(state: GameState, h: Hex, stack: readonly Unit[] | undefined): string {
  const place = nameOf(h);
  const parts = [`Hex ${describeHex(h)}`, place, terrainName(h)].filter(Boolean);
  if (stack && stack.length > 0) {
    const top = stack[stack.length - 1]!;
    const owner = top.owner ? state.players[top.owner]?.name : undefined;
    parts.push(stack.length === 1 ? `una ficha: ${unitName(top.kind)}` : `${stack.length} fichas, arriba ${unitName(top.kind)}`);
    if (owner) parts.push(`de ${owner}`);
  }
  return parts.join(', ') + '.';
}

const unitColor = (state: GameState, unit: Unit): string => {
  const owner = unit.owner ? state.players[unit.owner] : undefined;
  return owner ? ALIGNMENT_COLORS[owner.alignment] : UNOWNED_COLOR;
};

/** ¿El foco llegó por teclado (Tab) y no por un clic o un toque? Sin soporte de :focus-visible, se asume que sí. */
function focusFromKeyboard(el: HTMLElement): boolean {
  try {
    return el.matches(':focus-visible');
  } catch {
    return true;
  }
}

export function MapView({ layoutKey, state, showGrid, selectedHex, selectedUnitIds, onHoverHex, onSelectHex, onMoveUnits, reachOf, marks }: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [screen, setScreen] = useState<Size>({ width: 0, height: 0 });
  const [view, setView] = useState<Viewport | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [hover, setHover] = useState<Hex | null>(null);
  /** Cursor del teclado: solo se ve mientras el mapa tiene el foco. */
  const [cursor, setCursor] = useState<Hex | null>(null);
  const [focused, setFocused] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const pointers = useRef(new Map<number, Point>());
  const press = useRef<Press | null>(null);
  const viewRef = useRef<Viewport | null>(null);
  viewRef.current = view;

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setScreen({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  /** El mapa entero en el hueco libre entre las cartelas (variables --fit-* de la mesa). */
  const fitView = useCallback((): Viewport => {
    const el = containerRef.current;
    if (!el) return fitToView(worldSize, screen);
    const css = getComputedStyle(el);
    const px = (name: string) => parseFloat(css.getPropertyValue(name)) || 0;
    return fitInside(worldSize, screen, { top: px('--fit-top'), right: px('--fit-right'), bottom: px('--fit-bottom'), left: px('--fit-left') });
  }, [screen]);

  /** Si la vista es la del mapa entero: entonces se reencuadra al cambiar el tamaño de la ventana. */
  const fitted = useRef(true);

  // Primera vista, y cada cambio de tamaño mientras nadie haya movido el mapa: el mapa entero.
  useEffect(() => {
    if (screen.width > 0 && (!viewRef.current || fitted.current)) setView(fitView());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, fitView, layoutKey]);

  const limits = useMemo(() => scaleLimits(worldSize, screen), [screen]);

  const update = useCallback(
    (change: (v: Viewport) => Viewport) => {
      fitted.current = false;
      setView((v) => (v ? clampViewport(change(v), worldSize, screen) : v));
    },
    [screen],
  );

  const zoomCentered = useCallback(
    (factor: number) => update((v) => zoomAt(v, { x: screen.width / 2, y: screen.height / 2 }, factor, limits)),
    [update, screen, limits],
  );

  const fit = useCallback(() => {
    fitted.current = true;
    setView(fitView());
  }, [fitView]);

  // La rueda va en un oyente nativo para poder cancelar el zoom de la página
  // (el gesto de pellizco del trackpad llega como rueda con ctrlKey).
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      const factor = Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0015));
      const rect = el.getBoundingClientRect();
      update((v) => zoomAt(v, { x: e.clientX - rect.left, y: e.clientY - rect.top }, factor, limits));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [update, limits]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || (e.target instanceof HTMLElement && e.target.closest('input, select, textarea'))) return;
      if (e.key === '+' || e.key === '=') zoomCentered(BUTTON_ZOOM);
      else if (e.key === '-') zoomCentered(1 / BUTTON_ZOOM);
      else if (e.key === '0') fit();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomCentered, fit]);

  const stacks = useMemo(() => stacksByHex(state), [state]);

  const localPoint = (e: { clientX: number; clientY: number }): Point => {
    const rect = containerRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const hoverRef = useRef<Hex | null>(null);
  const setHoverHex = (h: Hex | null) => {
    const prev = hoverRef.current;
    if (prev === h || (prev && h && hexEquals(prev, h))) return;
    hoverRef.current = h;
    setHover(h);
    onHoverHex(h);
  };

  const clickAt = (p: Point) => {
    const v = viewRef.current;
    if (!v) return;
    const h = pixelToHex(layout, screenToWorld(v, p));
    onSelectHex(isMapHex(h) ? h : null);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (drag) return;
    containerRef.current!.setPointerCapture(e.pointerId);
    const p = localPoint(e);
    pointers.current.set(e.pointerId, p);
    press.current = pointers.current.size === 1 ? { start: p, moved: false } : null;
  };

  const onStackPointerDown = (hex: Hex, stack: readonly Unit[]) => (e: PointerEvent<SVGGElement>) => {
    const v = viewRef.current;
    if (!v || e.button !== 0 || pointers.current.size > 0) return;
    e.stopPropagation();
    containerRef.current!.setPointerCapture(e.pointerId);
    // En el hex del inspector se mueven las fichas marcadas; en cualquier otro, la pila entera.
    const inspected = selectedHex && hexEquals(selectedHex, hex);
    const marked = inspected ? stack.filter((u) => selectedUnitIds.includes(u.id)) : [];
    // En una ciudad compartida (regla 9d) hay fichas de dos jugadores: se mueven las del jugador de la ficha de arriba.
    const chosen = marked.length > 0 ? marked : stack;
    const mover = chosen[chosen.length - 1]?.owner;
    const unitIds = chosen.filter((u) => u.owner === mover).map((u) => u.id);
    const p = localPoint(e);
    const pointer = screenToWorld(v, p);
    const center = hexToPixel(layout, hex);
    setDrag({
      unitIds,
      from: hex,
      pointerId: e.pointerId,
      start: p,
      offset: { x: center.x - pointer.x, y: center.y - pointer.y },
      at: center,
      moving: false,
    });
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const v = viewRef.current;
    if (!v) return;
    const p = localPoint(e);

    if (drag && e.pointerId === drag.pointerId) {
      const moving = drag.moving || Math.hypot(p.x - drag.start.x, p.y - drag.start.y) > DRAG_THRESHOLD;
      if (!moving) return;
      const w = screenToWorld(v, p);
      const at = { x: w.x + drag.offset.x, y: w.y + drag.offset.y };
      setDrag({ ...drag, at, moving });
      setHoverHex(pixelToHex(layout, at));
      return;
    }

    const previous = pointers.current.get(e.pointerId);
    if (previous) {
      if (press.current && Math.hypot(p.x - press.current.start.x, p.y - press.current.start.y) > DRAG_THRESHOLD) {
        press.current = { ...press.current, moved: true };
      }
      const others = [...pointers.current.entries()].filter(([id]) => id !== e.pointerId);
      pointers.current.set(e.pointerId, p);
      if (others.length === 0) {
        if (press.current?.moved) update((cur) => panBy(cur, p.x - previous.x, p.y - previous.y));
      } else {
        // Pellizco con dos dedos: zoom según la distancia y desplazamiento según el punto medio.
        const other = others[0]![1];
        const before = Math.hypot(previous.x - other.x, previous.y - other.y);
        const after = Math.hypot(p.x - other.x, p.y - other.y);
        const midBefore = { x: (previous.x + other.x) / 2, y: (previous.y + other.y) / 2 };
        const midAfter = { x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 };
        if (before > 0) {
          update((cur) =>
            panBy(zoomAt(cur, midBefore, after / before, limits), midAfter.x - midBefore.x, midAfter.y - midBefore.y),
          );
        }
      }
    }

    if (e.pointerType === 'mouse') setHoverHex(pixelToHex(layout, screenToWorld(v, p)));
  };

  const onPointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    const wasPress = pointers.current.has(e.pointerId) && pointers.current.size === 1 ? press.current : null;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) press.current = null;

    if (drag && e.pointerId === drag.pointerId) {
      if (!drag.moving) {
        onSelectHex(drag.from);
      } else {
        const target = pixelToHex(layout, drag.at);
        if (!hexEquals(drag.from, target)) onMoveUnits(drag.unitIds, target);
      }
      setDrag(null);
      return;
    }
    if (wasPress && !wasPress.moved && e.type === 'pointerup') clickAt(localPoint(e));
  };

  /** Las fichas que se moverían desde un hex: las marcadas o la pila, del jugador de arriba. */
  const moversFrom = (hex: Hex): UnitId[] => {
    const stack = stacks.get(hexKey(hex)) ?? [];
    const marked = selectedHex && hexEquals(selectedHex, hex) ? stack.filter((u) => selectedUnitIds.includes(u.id)) : [];
    const chosen = marked.length > 0 ? marked : stack;
    const mover = chosen[chosen.length - 1]?.owner;
    return chosen.filter((u) => u.owner === mover).map((u) => u.id);
  };

  const moveCursor = (h: Hex) => {
    setCursor(h);
    setHoverHex(h);
    setAnnouncement(announceHex(state, h, stacks.get(hexKey(h))));
    update((v) => keepVisible(v, hexToPixel(layout, h), screen, hexRadius * 1.5 * v.scale + 24));
  };

  // Teclado sobre el mapa: flechas para el cursor, Intro para elegir el hex,
  // M para mover ahí las fichas del hex elegido, Escape para soltar.
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey) return;
    const at = cursor ?? selectedHex ?? centerHex;
    if (STEP_KEYS.includes(e.key)) {
      e.preventDefault();
      moveCursor(cursor ? stepHex(at, e.key as StepKey) : at);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelectHex(at);
      if (!cursor) moveCursor(at);
    } else if (e.key === 'm' || e.key === 'M') {
      if (!selectedHex || !cursor || hexEquals(selectedHex, cursor)) {
        setAnnouncement('Para mover: elige con Intro el hex de las fichas, lleva el cursor al destino y pulsa M.');
        return;
      }
      const ids = moversFrom(selectedHex);
      if (ids.length === 0) {
        setAnnouncement('En el hex elegido no hay fichas que mover.');
        return;
      }
      onMoveUnits(ids, cursor);
    } else if (e.key === 'Escape') {
      onSelectHex(null);
      setAnnouncement('Nada elegido.');
    }
  };

  const onPointerLeave = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && !drag) setHoverHex(null);
  };

  const stroke = view ? 1 / view.scale : 1;
  const dragging = drag?.moving ? drag : null;
  const dropHex = dragging ? pixelToHex(layout, dragging.at) : null;

  // Alcance de lo que se arrastra o, si no, de las fichas marcadas en el inspector.
  const reachIds = dragging ? dragging.unitIds : selectedHex ? selectedUnitIds : [];
  const reachKey = reachIds.join(',');
  const reach = useMemo(() => (reachIds.length > 0 ? reachOf(reachIds) : null), [reachKey, reachOf]);
  const reachPaths = useMemo(() => {
    if (!reach) return null;
    let normal = '';
    let onlyHex = '';
    for (const [key, r] of reach.hexes) {
      if (r.onlyHex) onlyHex += hexPath(parseHexKey(key));
      else normal += hexPath(parseHexKey(key));
    }
    return { normal, onlyHex };
  }, [reach]);
  const dropReach = dropHex && reach ? (reach.hexes.get(hexKey(dropHex)) ?? null) : null;
  const dropValid = dropHex ? isMapHex(dropHex) && (!reach || dropReach !== null) : false;
  const hoverHex = !dragging && hover && isMapHex(hover) ? hover : null;

  // Las pilas, con las fichas que se arrastran separadas de las que se quedan.
  const placed: { key: string; hex: Hex; units: Unit[] }[] = [];
  for (const [key, stack] of stacks) {
    const staying = dragging ? stack.filter((u) => !dragging.unitIds.includes(u.id)) : stack;
    if (staying.length > 0) placed.push({ key, hex: staying[0]!.hex, units: staying });
  }
  const carried = dragging ? (stacks.get(hexKey(dragging.from)) ?? []).filter((u) => dragging.unitIds.includes(u.id)) : [];

  /** Barra de MP: solo en la fase de movimiento y solo de las pilas del jugador al que le toca. */
  const mover = state.phase === 'move' ? activePlayer(state) : null;
  const mpOf = (units: readonly Unit[]): { total: number; left: number } | null => {
    if (!mover || units.some((u) => u.owner !== mover)) return null;
    const points = units.map((u) => movePoints(u));
    const tightest = points.reduce((a, b) => (b.left / (b.move || 1) < a.left / (a.move || 1) ? b : a));
    return tightest.move > 0 ? { total: tightest.move, left: tightest.left } : null;
  };

  const stackElement = (hex: Hex, units: readonly Unit[], at: Point, isDragged: boolean, key: string) => (
    <Stack
      key={key}
      units={units.map((u) => ({ id: u.id, kind: u.kind, color: unitColor(state, u), level: levelBadge(u) }))}
      x={at.x}
      y={at.y}
      size={COUNTER_SIZE}
      dragging={isDragged}
      onPointerDown={onStackPointerDown(hex, units)}
      mp={mpOf(units)}
    />
  );

  return (
    <div
      ref={containerRef}
      data-help="hex"
      className={dragging ? 'map map--dragging' : 'map'}
      tabIndex={0}
      role="application"
      aria-roledescription="mapa"
      aria-label="Mapa"
      aria-describedby="map-keys"
      onKeyDown={onKeyDown}
      onFocus={(e) => {
        if (e.target !== e.currentTarget) return;
        // Un clic también da el foco: ahí no hay que mover la vista hacia el cursor (saltaba con zoom).
        if (!focusFromKeyboard(e.currentTarget)) return;
        setFocused(true);
        moveCursor(cursor ?? selectedHex ?? centerHex);
      }}
      onBlur={(e) => {
        if (e.target === e.currentTarget) setFocused(false);
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onPointerLeave={onPointerLeave}
    >
      {view && (
        <div
          className="map__world"
          style={{
            width: worldSize.width,
            height: worldSize.height,
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
          }}
        >
          <MapArt />
          <svg className="map__overlay" width={worldSize.width} height={worldSize.height} viewBox={`0 0 ${worldSize.width} ${worldSize.height}`}>
            {showGrid && <GridNumbers stroke={stroke} />}
            <Domains state={state} stroke={stroke} />
            {reachPaths && (
              <g className="reach">
                <path d={reachPaths.normal} className="reach__hexes" strokeWidth={stroke * 1.5} />
                <path d={reachPaths.onlyHex} className="reach__hexes reach__hexes--one" strokeWidth={stroke * 1.5} />
              </g>
            )}
            {selectedHex && <polygon points={hexPoints(selectedHex)} className="hex-selected" strokeWidth={stroke * 4} />}
            {hoverHex && !(selectedHex && hexEquals(hoverHex, selectedHex)) && (
              <polygon points={hexPoints(hoverHex)} className="hex-hover" strokeWidth={stroke * 3} />
            )}
            {focused && cursor && !dragging && (
              <polygon points={hexPoints(cursor)} className="hex-cursor" strokeWidth={stroke * 4} />
            )}
            {dropHex && (
              <polygon
                points={hexPoints(dropHex)}
                className={dropValid ? 'hex-target' : 'hex-target hex-target--invalid'}
                strokeWidth={stroke * 3}
              />
            )}
            {marks && (
              <g className="phase-marks" pointerEvents="none">
                {marks.attacks.flatMap((a) =>
                  a.from.map((f) => {
                    const p = hexToPixel(layout, f);
                    const q = hexToPixel(layout, a.hex);
                    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
                    const ux = (q.x - p.x) / len;
                    const uy = (q.y - p.y) / len;
                    const pad = LEGEND_SIZE * 0.9;
                    return <line key={`${hexKey(f)}>${hexKey(a.hex)}`} className="mark-arrow" x1={p.x + ux * pad} y1={p.y + uy * pad} x2={q.x - ux * pad} y2={q.y - uy * pad} strokeWidth={stroke * 3} />;
                  }),
                )}
                {marks.attacks.map((a) => {
                  const p = hexToPixel(layout, a.hex);
                  const r = LEGEND_SIZE * 0.3;
                  const c = { x: p.x + LEGEND_SIZE * 0.7, y: p.y - LEGEND_SIZE * 0.7 };
                  return (
                    <g key={`atk-${hexKey(a.hex)}`}>
                      <polygon points={hexPoints(a.hex)} className="mark-hex mark-hex--attack" strokeWidth={stroke * 4} />
                      <circle cx={c.x} cy={c.y} r={r} className="mark-badge mark-badge--attack" strokeWidth={stroke * 1.5} />
                      <path d={`M${c.x - r * 0.5} ${c.y - r * 0.5} L${c.x + r * 0.5} ${c.y + r * 0.5} M${c.x + r * 0.5} ${c.y - r * 0.5} L${c.x - r * 0.5} ${c.y + r * 0.5}`} className="mark-glyph" strokeWidth={stroke * 3} />
                    </g>
                  );
                })}
                {marks.legends.map((l) => {
                  const p = hexToPixel(layout, l.hex);
                  const r = LEGEND_SIZE * 0.3;
                  const c = { x: p.x + LEGEND_SIZE * 0.7, y: p.y + LEGEND_SIZE * 0.7 };
                  return (
                    <g key={`leg-${l.legendId}`}>
                      <rect x={p.x - LEGEND_SIZE * 0.62} y={p.y - LEGEND_SIZE * 0.62} width={LEGEND_SIZE * 1.24} height={LEGEND_SIZE * 1.24} rx={LEGEND_SIZE * 0.12} className={`mark-hex mark-hex--${l.status}`} strokeWidth={stroke * 4} />
                      {l.status !== 'unexplored' && (
                        <>
                          <circle cx={c.x} cy={c.y} r={r} className={`mark-badge mark-badge--${l.status}`} strokeWidth={stroke * 1.5} />
                          {l.status === 'explored' ? (
                            <path d={`M${c.x - r * 0.5} ${c.y} L${c.x - r * 0.1} ${c.y + r * 0.4} L${c.x + r * 0.55} ${c.y - r * 0.4}`} className="mark-glyph" strokeWidth={stroke * 3} fill="none" />
                          ) : (
                            <text x={c.x} y={c.y + r * 0.35} fontSize={r * 1.1} fontWeight={700} textAnchor="middle" className="mark-text">
                              1
                            </text>
                          )}
                        </>
                      )}
                    </g>
                  );
                })}
              </g>
            )}
            {Object.values(state.legends).map((legend) => {
              if (legend.place.at !== 'hex') return null;
              const at = hexToPixel(layout, legend.place.hex);
              return (
                <g key={legend.id} data-help="legend" data-help-arg={legend.id}>
                  <LegendToken x={at.x} y={at.y} size={LEGEND_SIZE} counter={legend.counter} revealed={legend.revealed} />
                </g>
              );
            })}
            {placed.map(({ key, hex, units }) => (
              <g key={key} data-help="stack" data-help-arg={key}>
                {stackElement(hex, units, hexToPixel(layout, hex), false, key)}
              </g>
            ))}
            {Object.values(state.castles).map((castle) => {
              const at = hexToPixel(layout, castle.hex);
              const owner = castle.owner ? state.players[castle.owner] : undefined;
              return (
                <CastleBadge
                  key={castle.id}
                  helpId={castle.id}
                  x={at.x - hexRadius * 0.62}
                  y={at.y - hexRadius * 0.55}
                  size={CASTLE_SIZE}
                  color={owner ? ALIGNMENT_COLORS[owner.alignment] : UNOWNED_COLOR}
                />
              );
            })}
            {dragging && carried.length > 0 && stackElement(dragging.from, carried, dragging.at, true, 'arrastre')}
            {dragging && dropHex && isMapHex(dropHex) && reach && (
              <text
                className={dropReach ? 'drop-label' : 'drop-label drop-label--out'}
                x={hexToPixel(layout, dropHex).x}
                y={hexToPixel(layout, dropHex).y - hexRadius * 0.95}
                fontSize={Math.max(hexRadius * 0.3, 13 / (view?.scale ?? 1))}
                strokeWidth={Math.max(hexRadius * 0.06, 3 / (view?.scale ?? 1))}
              >
                {reach.purpose === 'retreat'
                  ? dropReach
                    ? 'Retirada aquí'
                    : 'No se retira ahí'
                  : dropReach
                  ? dropReach.onlyHex
                    ? 'Solo este hex (regla 7b.5)'
                    : dropReach.left > 0
                      ? `Quedan ${mpText(dropReach.left)}`
                      : 'Sin MP de sobra'
                  : 'No llega'}
              </text>
            )}
          </svg>
        </div>
      )}
      <p id="map-keys" className="visually-hidden">
        Flechas para moverte por los hexes, Intro para elegir un hex, M para mover las fichas del hex elegido al del cursor,
        Escape para soltar, más y menos para el zoom.
      </p>
      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>
      <div className="map__controls" data-help="zoom" onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" onClick={() => zoomCentered(BUTTON_ZOOM)} aria-label="Acercar" title="Acercar (+)">
          +
        </button>
        <button type="button" onClick={() => zoomCentered(1 / BUTTON_ZOOM)} aria-label="Alejar" title="Alejar (−)">
          −
        </button>
        <button type="button" onClick={fit} aria-label="Ver el mapa entero" title="Ver el mapa entero (0)">
          ⤢
        </button>
      </div>
    </div>
  );
}

/** El dibujo del mapa. No depende de nada, así que React no lo vuelve a tocar. */
const MapArt = memo(function MapArt() {
  return (
    <svg
      className="map__art"
      width={worldSize.width}
      height={worldSize.height}
      viewBox={`0 0 ${worldSize.width} ${worldSize.height}`}
      role="img"
      aria-label="Mapa de Lords & Wizards"
      dangerouslySetInnerHTML={{ __html: MAP_ART }}
    />
  );
});

/** Cuadrícula marcada y la columna y fila de cada hex, para hablar de posiciones. */
const GridNumbers = memo(function GridNumbers({ stroke }: { stroke: number }) {
  return (
    <g className="grid-numbers" pointerEvents="none">
      <path d={gridPath} fill="none" stroke={INK} strokeOpacity={0.55} strokeWidth={Math.max(stroke * 1.2, hexRadius * 0.02)} />
      {mapHexes.map((h) => {
        const { x, y } = hexToPixel(layout, h);
        const { col, row } = toMapCoord(h);
        return (
          <text key={`${h.q},${h.r}`} x={x} y={y - hexRadius * 0.62} fontSize={hexRadius * 0.2}>
            {col}, {row}
          </text>
        );
      })}
    </g>
  );
});

/**
 * Dominios: cada ciudad y pueblo controlado lleva un cerco del color de su dueño, para ver de un vistazo
 * qué es de quién (reglas 9d y 23a). Ahí cobra ingresos y, si es ciudad, contrata.
 */
function Domains({ state, stroke }: { readonly state: GameState; readonly stroke: number }) {
  return (
    <g className="domains" aria-hidden="true">
      {PLACES.map((place) => {
        if (place.kind === 'ruins') return null;
        const ownerId = state.control[hexKey(place.hex)];
        const owner = ownerId ? state.players[ownerId] : undefined;
        if (!owner) return null;
        const c = hexToPixel(layout, place.hex);
        const color = ALIGNMENT_COLORS[owner.alignment];
        return (
          <polygon
            key={place.id}
            points={hexPoints(place.hex)}
            className="hex-domain"
            transform={`translate(${c.x} ${c.y}) scale(0.84) translate(${-c.x} ${-c.y})`}
            style={{ stroke: color, fill: `color-mix(in oklab, ${color} 12%, transparent)` }}
            strokeWidth={stroke * (place.kind === 'city' ? 4 : 3)}
            strokeDasharray={place.kind === 'city' ? undefined : `${stroke * 8} ${stroke * 5}`}
          />
        );
      })}
    </g>
  );
}
