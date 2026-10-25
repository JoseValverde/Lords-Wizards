import { isLeaderUnit, levelOf, unitType, type Alignment, type Unit, type UnitSymbol } from '@lw/engine';
import type { PointerEvent, ReactNode } from 'react';

/** Colores de las fichas del juego: Orden verde, Neutralidad azul, Caos rojo. */
export const ALIGNMENT_COLORS: Record<Alignment, string> = {
  order: '#3f9a4a',
  neutral: '#3b6fc4',
  chaos: '#d0342c',
};

/** Fichas sin dueño: defensas de ciudad, monstruos, rebeldes. */
export const UNOWNED_COLOR = '#d9d2c3';

const INK = '#1c1a17';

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
 * Cara de una ficha al estilo de las originales: símbolo en un recuadro
 * arriba, letra de raza o color al lado, y ataque-defensa-movimiento abajo.
 * Se dibuja centrada en (0, 0).
 */
export function CounterFace({ kind, color, size: s, level }: CounterFaceProps) {
  const type = unitType(kind);
  return (
    <g>
      <rect x={-s / 2} y={-s / 2} width={s} height={s} rx={s * 0.05} fill={color} stroke={INK} strokeWidth={s * 0.025} />
      {type ? (
        <>
          <rect x={-s * 0.2} y={-s * 0.42} width={s * 0.4} height={s * 0.4} fill="none" stroke={INK} strokeWidth={s * 0.02} />
          <g transform={`translate(0 ${-s * 0.22}) scale(${s})`}>{symbolGlyph(type.symbol)}</g>
          {level !== undefined && (
            <g>
              <circle cx={-s * 0.34} cy={-s * 0.22} r={s * 0.13} fill={INK} />
              <text x={-s * 0.34} y={-s * 0.22 + s * 0.085} fontSize={s * 0.22} fontWeight={700} textAnchor="middle" fill="#ece8df" fontFamily="Helvetica, Arial, sans-serif">
                {level}
              </text>
            </g>
          )}
          {type.mark && (
            <text x={s * 0.33} y={-s * 0.12} fontSize={s * 0.26} fontWeight={700} textAnchor="middle" fill={INK} fontFamily="Georgia, serif">
              {type.mark}
            </text>
          )}
          <g fill={INK} fontSize={s * 0.25} fontWeight={700} textAnchor="middle" fontFamily="Helvetica, Arial, sans-serif">
            <text x={-s * 0.3} y={s * 0.39}>
              {type.attack}
            </text>
            <text x={0} y={s * 0.39}>
              {type.defense}
            </text>
            <text x={s * 0.3} y={s * 0.39}>
              {type.move}
            </text>
          </g>
        </>
      ) : (
        <text y={s * 0.08} fontSize={s * 0.2} textAnchor="middle" fill={INK}>
          ?
        </text>
      )}
    </g>
  );
}

/**
 * Símbolo de cada tipo, en coordenadas de una ficha de lado 1, centrado en el
 * recuadro (que mide 0,4). Son versiones sencillas de los dibujos originales.
 */
function symbolGlyph(symbol: UnitSymbol): ReactNode {
  const line = { stroke: INK, strokeWidth: 0.035, strokeLinecap: 'round' as const, fill: 'none' };
  const text = (t: string, size = 0.28) => (
    <text y={size * 0.36} fontSize={size} textAnchor="middle" fill={INK} fontFamily="Georgia, serif" fontWeight={700}>
      {t}
    </text>
  );
  switch (symbol) {
    case 'light-infantry':
      return <path d="M0 -0.15 V0.15 M-0.08 -0.05 H0.08" {...line} />;
    case 'heavy-infantry':
      return <path d="M-0.12 -0.14 L0.12 0.14 M0.12 -0.14 L-0.12 0.14" {...line} />;
    case 'bow':
      return <path d="M-0.06 -0.16 Q0.16 0 -0.06 0.16 M-0.06 -0.16 V0.16" {...line} />;
    case 'crossbow':
      return <path d="M-0.15 -0.02 Q0 -0.16 0.15 -0.02 M0 -0.1 V0.15 M-0.15 -0.02 H0.15" {...line} />;
    case 'light-horse':
    case 'medium-horse':
    case 'heavy-horse':
      return text('♞', 0.34);
    case 'lord':
      return <path d="M-0.14 0.1 L-0.14 -0.08 L-0.07 0 L0 -0.12 L0.07 0 L0.14 -0.08 L0.14 0.1 Z" {...line} strokeWidth={0.025} />;
    case 'wizard':
      return text('✶', 0.32);
    case 'fleet':
      return <path d="M-0.15 0.06 H0.15 L0.1 0.13 H-0.1 Z M0 0.06 V-0.15 L0.11 0.02 H0" {...line} strokeWidth={0.025} />;
    case 'dragon':
      return <path d="M-0.15 0.08 Q-0.1 -0.14 0 -0.02 Q0.1 -0.14 0.15 0.08 M0 -0.02 V0.14" {...line} />;
    case 'ent':
      return (
        <g>
          <circle cy={-0.05} r={0.09} fill="none" stroke={INK} strokeWidth={0.03} />
          <path d="M0 0.04 V0.16" {...line} />
        </g>
      );
    case 'troll':
      return text('T');
    case 'giant':
      return text('G');
    case 'flyer':
      return <path d="M-0.15 -0.04 Q-0.07 -0.1 0 0.06 Q0.07 -0.1 0.15 -0.04" {...line} />;
    case 'city-defense':
      return <path d="M-0.12 0.14 V-0.06 H-0.06 V-0.12 H0.06 V-0.06 H0.12 V0.14 Z" {...line} strokeWidth={0.025} />;
    case 'monster':
      return <path d="M-0.14 0.1 L-0.1 -0.12 L-0.03 0.02 L0.03 0.02 L0.1 -0.12 L0.14 0.1" {...line} />;
  }
}

interface StackProps {
  readonly units: readonly { readonly id: string; readonly kind: string; readonly color: string; readonly level?: number | undefined }[];
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly dragging: boolean;
  readonly onPointerDown: (event: PointerEvent<SVGGElement>) => void;
}

/** Fichas que se ven por debajo de la de arriba. */
const VISIBLE_BELOW = 3;

/**
 * Una pila de fichas: la de arriba centrada en el hex y las de debajo
 * asomando hacia abajo a la derecha. Si hay más de una, un círculo dice cuántas.
 */
export function Stack({ units, x, y, size, dragging, onPointerDown }: StackProps) {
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
      {shown.map((u, i) => {
        const depth = shown.length - 1 - i;
        return (
          <g key={u.id} transform={`translate(${depth * step} ${depth * step})`}>
            <CounterFace kind={u.kind} color={u.color} size={size} level={u.level} />
          </g>
        );
      })}
      {units.length > 1 && (
        <g transform={`translate(${size * 0.5} ${-size * 0.5})`}>
          <circle r={size * 0.17} fill="#16181b" stroke="#ece8df" strokeWidth={size * 0.02} />
          <text y={size * 0.075} fontSize={size * 0.2} fontWeight={700} textAnchor="middle" fill="#ece8df" fontFamily="Helvetica, Arial, sans-serif">
            {units.length}
          </text>
        </g>
      )}
    </g>
  );
}
