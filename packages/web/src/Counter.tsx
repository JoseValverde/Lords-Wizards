import { isLeaderUnit, levelOf, unitType, type Alignment, type Unit, type UnitSymbol } from '@lw/engine';
import type { PointerEvent, ReactNode } from 'react';

import { ALIGNMENT_COLORS, alignmentOfColor, FONTS, INK, PAPER, playerColor, UNOWNED_COLOR } from './theme.ts';

export { ALIGNMENT_COLORS, playerColor, UNOWNED_COLOR };

/** Letra de las cifras de las fichas. */
export const COUNTER_FONT = FONTS.ui;
const SERIF = FONTS.display;
/** Cifras alineadas y de ancho fijo, para que las columnas cuadren. */
const FIGURES = { fontVariantNumeric: 'lining-nums tabular-nums' } as const;

/**
 * Emblema de bando, centrado en (0, 0) y de radio `r`: sol para el Orden,
 * luna para la Neutralidad y la estrella de ocho puntas para el Caos. Así el
 * bando se reconoce sin ver el color.
 */
export function AlignmentEmblem({ alignment, r }: { alignment: Alignment; r: number }) {
  const k = r / 0.1;
  let sign: ReactNode;
  if (alignment === 'order') {
    const rays = Array.from({ length: 8 }, (_, i) => {
      const a = (i * Math.PI) / 4;
      return `M${(Math.cos(a) * 0.052).toFixed(3)} ${(Math.sin(a) * 0.052).toFixed(3)}L${(Math.cos(a) * 0.074).toFixed(3)} ${(Math.sin(a) * 0.074).toFixed(3)}`;
    }).join('');
    sign = (
      <>
        <circle r={0.034} fill={PAPER} />
        <path d={rays} stroke={PAPER} strokeWidth={0.016} strokeLinecap="round" />
      </>
    );
  } else if (alignment === 'neutral') {
    sign = (
      <>
        <circle r={0.068} fill={PAPER} />
        <circle cx={0.034} cy={-0.018} r={0.056} fill={INK} />
      </>
    );
  } else {
    const pts = Array.from({ length: 16 }, (_, i) => {
      const rr = i % 2 === 0 ? 0.075 : 0.026;
      const a = -Math.PI / 2 + (i * Math.PI) / 8;
      return `${(Math.cos(a) * rr).toFixed(3)},${(Math.sin(a) * rr).toFixed(3)}`;
    }).join(' ');
    sign = <polygon points={pts} fill={PAPER} />;
  }
  return (
    <g transform={`scale(${k})`}>
      <circle r={0.1} fill={INK} />
      {sign}
    </g>
  );
}

export const unitName = (kind: string): string => unitType(kind)?.name ?? kind;

/** Nivel que lleva la ficha de un líder; undefined en lo que no es un líder. */
export const levelBadge = (u: Pick<Unit, 'kind' | 'leaderKind' | 'level'>): number | undefined => (isLeaderUnit(u) ? levelOf(u) : undefined);

interface CounterFaceProps {
  readonly kind: string;
  readonly color: string;
  /** Lado de la ficha, en las unidades del SVG que la contiene. */
  readonly size: number;
  /** Nivel de un líder: se dibuja en la esquina de arriba a la izquierda. */
  readonly level?: number | undefined;
}

/**
 * Cara de una ficha, troquelada como las de cartón: el color del bando, una
 * ventana de papel con el símbolo y la letra de raza, y una banda de tinta
 * con ataque, defensa y movimiento. Se dibuja centrada en (0, 0).
 */
export function CounterFace({ kind, color, size: s, level }: CounterFaceProps) {
  const type = unitType(kind);
  const alignment = alignmentOfColor(color);
  // Con cifras de dos dígitos (dragones, rocs) la banda va más apretada.
  const wide = type ? Math.max(type.attack, type.defense, type.move) >= 10 : false;
  const statSize = s * (wide ? 0.2 : 0.25);
  return (
    <g>
      <rect x={-s / 2} y={-s / 2} width={s} height={s} rx={s * 0.08} fill={color} stroke={INK} strokeWidth={s * 0.03} />
      <rect
        x={-s * 0.44}
        y={-s * 0.44}
        width={s * 0.88}
        height={s * 0.88}
        rx={s * 0.05}
        fill="none"
        stroke="#fff"
        strokeOpacity={0.28}
        strokeWidth={s * 0.02}
      />
      {type ? (
        <>
          <rect x={-s * 0.24} y={-s * 0.4} width={s * 0.48} height={s * 0.42} rx={s * 0.04} fill={PAPER} stroke={INK} strokeWidth={s * 0.022} />
          <g transform={`translate(0 ${-s * 0.19}) scale(${s})`}>{symbolGlyph(type.symbol)}</g>
          {level !== undefined && (
            <g>
              <circle cx={-s * 0.355} cy={-s * 0.27} r={s * 0.12} fill={INK} stroke={PAPER} strokeWidth={s * 0.02} />
              <text
                x={-s * 0.355}
                y={-s * 0.27 + s * 0.075}
                fontSize={s * 0.2}
                fontWeight={700}
                textAnchor="middle"
                fill={PAPER}
                fontFamily={COUNTER_FONT}
                style={FIGURES}
              >
                {level}
              </text>
            </g>
          )}
          {alignment && (
            <g transform={`translate(${s * 0.36} ${-s * 0.3})`}>
              <AlignmentEmblem alignment={alignment} r={s * 0.11} />
            </g>
          )}
          {type.mark && (
            <text
              x={s * 0.37}
              y={-s * 0.02}
              fontSize={s * 0.22}
              fontWeight={700}
              textAnchor="middle"
              fill={PAPER}
              stroke={INK}
              strokeWidth={s * 0.05}
              strokeLinejoin="round"
              paintOrder="stroke"
              fontFamily={SERIF}
            >
              {type.mark}
            </text>
          )}
          <rect x={-s * 0.42} y={s * 0.1} width={s * 0.84} height={s * 0.31} rx={s * 0.04} fill={INK} />
          <g
            fill={PAPER}
            fontSize={statSize}
            fontWeight={700}
            textAnchor="middle"
            fontFamily={COUNTER_FONT}
            style={FIGURES}
            letterSpacing={wide ? -s * 0.012 : 0}
          >
            <text x={-s * 0.27} y={s * 0.255 + statSize * 0.36}>
              {type.attack}
            </text>
            <text x={0} y={s * 0.255 + statSize * 0.36}>
              {type.defense}
            </text>
            <text x={s * 0.27} y={s * 0.255 + statSize * 0.36}>
              {type.move}
            </text>
          </g>
          {!wide && (
            <path
              d={`M${-s * 0.135} ${s * 0.16}V${s * 0.35}M${s * 0.135} ${s * 0.16}V${s * 0.35}`}
              stroke={PAPER}
              strokeOpacity={0.3}
              strokeWidth={s * 0.012}
            />
          )}
        </>
      ) : (
        <text y={s * 0.08} fontSize={s * 0.3} textAnchor="middle" fill={INK} fontFamily={SERIF}>
          ?
        </text>
      )}
    </g>
  );
}

/**
 * Símbolo de cada tipo, en coordenadas de una ficha de lado 1, centrado en la
 * ventana de papel (que mide 0,48 por 0,42). Trazos de tinta del mismo grueso
 * que los del mapa, en la tradición de los signos militares.
 */
function symbolGlyph(symbol: UnitSymbol): ReactNode {
  const line = { stroke: INK, strokeWidth: 0.035, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  const text = (t: string, size = 0.26) => (
    <text y={size * 0.36} fontSize={size} textAnchor="middle" fill={INK} fontFamily={SERIF} fontWeight={700}>
      {t}
    </text>
  );
  switch (symbol) {
    case 'light-infantry':
      return <path d="M0 -0.14 V0.14 M-0.09 -0.04 H0.09" {...line} />;
    case 'heavy-infantry':
      return <path d="M-0.15 -0.12 L0.15 0.12 M0.15 -0.12 L-0.15 0.12" {...line} />;
    case 'bow':
      return <path d="M-0.06 -0.15 Q0.16 0 -0.06 0.15 M-0.06 -0.15 V0.15 M-0.14 0 H0.12 M0.07 -0.04 L0.12 0 L0.07 0.04" {...line} />;
    case 'crossbow':
      return <path d="M-0.15 -0.03 Q0 -0.15 0.15 -0.03 M0 -0.11 V0.14 M-0.15 -0.03 H0.15" {...line} />;
    case 'light-horse':
    case 'medium-horse':
    case 'heavy-horse':
      // La diagonal de caballería de los signos militares.
      return <path d="M-0.17 0.14 L0.17 -0.14" {...line} />;
    case 'lord':
      return <path d="M-0.15 0.11 L-0.15 -0.08 L-0.075 0 L0 -0.13 L0.075 0 L0.15 -0.08 L0.15 0.11 Z" {...line} strokeWidth={0.028} />;
    case 'wizard':
      return (
        <g>
          <path d="M0 -0.16 L0.04 -0.04 L0.16 0 L0.04 0.04 L0 0.16 L-0.04 0.04 L-0.16 0 L-0.04 -0.04 Z" fill={INK} />
          <path d="M-0.1 -0.1 L0.1 0.1 M0.1 -0.1 L-0.1 0.1" {...line} strokeWidth={0.022} />
        </g>
      );
    case 'fleet':
      return <path d="M-0.16 0.05 H0.16 L0.1 0.13 H-0.1 Z M0 0.05 V-0.15 L0.12 0.02 H0" {...line} strokeWidth={0.026} />;
    case 'dragon':
      return <path d="M-0.16 0.08 Q-0.1 -0.14 0 -0.02 Q0.1 -0.14 0.16 0.08 M0 -0.02 V0.14" {...line} />;
    case 'ent':
      return (
        <g>
          <circle cy={-0.05} r={0.09} fill="none" stroke={INK} strokeWidth={0.032} />
          <path d="M0 0.04 V0.15 M-0.06 0.15 H0.06" {...line} />
        </g>
      );
    case 'troll':
      return text('T');
    case 'giant':
      return text('G');
    case 'flyer':
      return <path d="M-0.16 -0.04 Q-0.07 -0.11 0 0.06 Q0.07 -0.11 0.16 -0.04" {...line} />;
    case 'city-defense':
      return <path d="M-0.13 0.14 V-0.06 H-0.065 V-0.13 H0.065 V-0.06 H0.13 V0.14 Z M-0.03 0.14 V0.06 H0.03 V0.14" {...line} strokeWidth={0.026} />;
    case 'monster':
      return <path d="M-0.15 0.11 L-0.1 -0.12 L-0.03 0.02 L0.03 0.02 L0.1 -0.12 L0.15 0.11" {...line} />;
  }
}

interface StackProps {
  readonly units: readonly { readonly id: string; readonly kind: string; readonly color: string; readonly level?: number | undefined }[];
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly dragging: boolean;
  readonly onPointerDown: (event: PointerEvent<SVGGElement>) => void;
  /** MP de la ficha más justa de la pila (fase de movimiento); sin barra si es null. */
  readonly mp?: { readonly total: number; readonly left: number } | null;
}

/** Fichas que se ven por debajo de la de arriba. */
const VISIBLE_BELOW = 3;

/**
 * Una pila de fichas: la de arriba centrada en el hex y las de debajo
 * asomando hacia abajo a la derecha. Si hay más de una, un círculo dice cuántas.
 */
export function Stack({ units, x, y, size, dragging, onPointerDown, mp }: StackProps) {
  const step = size * 0.07;
  const shown = units.slice(-1 - VISIBLE_BELOW);
  const top = units[units.length - 1];
  if (!top) return null;
  const label = units.length === 1 ? unitName(top.kind) : `Pila de ${units.length} fichas; arriba, ${unitName(top.kind)}`;
  return (
    <g
      className={dragging ? 'stack stack--dragging' : 'stack'}
      transform={`translate(${x} ${y})`}
      onPointerDown={onPointerDown}
      role="img"
      aria-label={label}
    >
      <rect
        x={-size / 2 + size * 0.05}
        y={-size / 2 + size * 0.07}
        width={size + (shown.length - 1) * step}
        height={size + (shown.length - 1) * step}
        rx={size * 0.1}
        fill={INK}
        opacity={0.28}
      />
      {shown.map((u, i) => {
        const depth = shown.length - 1 - i;
        return (
          <g key={u.id} transform={`translate(${depth * step} ${depth * step})`}>
            <CounterFace kind={u.kind} color={u.color} size={size} level={u.level} />
          </g>
        );
      })}
      {mp && mp.total > 0 && !dragging && <MpBar total={mp.total} left={mp.left} size={size} offset={(shown.length - 1) * step} />}
      {units.length > 1 && (
        <g transform={`translate(${size * 0.5} ${-size * 0.5})`}>
          <circle r={size * 0.17} fill={INK} stroke={PAPER} strokeWidth={size * 0.03} />
          <text y={size * 0.072} fontSize={size * 0.2} fontWeight={700} textAnchor="middle" fill={PAPER} fontFamily={COUNTER_FONT} style={FIGURES}>
            {units.length}
          </text>
        </g>
      )}
    </g>
  );
}

/** Estado de la barra de MP: verde si queda más de la mitad, ocre si queda menos, vacía si no queda nada. */
export const mpBarState = (total: number, left: number): 'full' | 'low' | 'empty' => (left <= 0 ? 'empty' : left / total > 0.5 ? 'full' : 'low');

/** Barrita bajo la pila: un trozo por MP, para ver sin seleccionar quién aún puede moverse. */
function MpBar({ total, left, size, offset }: { readonly total: number; readonly left: number; readonly size: number; readonly offset: number }) {
  const state = mpBarState(total, left);
  const w = size;
  const h = size * 0.1;
  const x0 = -w / 2;
  const y0 = size / 2 + offset + size * 0.05;
  const cuts = Math.min(Math.floor(total) - 1, 11);
  return (
    <g className={`mp-bar mp-bar--${state}`} pointerEvents="none" role="img" aria-label={`Movimiento: ${left} de ${total} MP`}>
      <rect x={x0 - 1} y={y0 - 1} width={w + 2} height={h + 2} rx={h * 0.4} fill={PAPER} stroke={INK} strokeWidth={size * 0.025} />
      {left > 0 && <rect className="mp-bar__fill" x={x0} y={y0} width={w * Math.min(1, left / total)} height={h} rx={h * 0.3} />}
      {Array.from({ length: Math.max(0, cuts) }, (_, i) => (
        <line key={i} x1={x0 + (w * (i + 1)) / total} x2={x0 + (w * (i + 1)) / total} y1={y0} y2={y0 + h} stroke={PAPER} strokeWidth={size * 0.02} />
      ))}
    </g>
  );
}
