import { ITEM_CATEGORY_NAMES, MONSTERS, type LegendCounter } from '@lw/engine';
import { AlignmentEmblem } from './Counter.tsx';
import { alignmentOfColor, FONTS, INK, PAPER } from './theme.ts';

const SERIF = FONTS.display;

/** Insignia de castillo en la esquina del hex, con el color y el emblema de su dueño. */
export function CastleBadge({ x, y, size, color, helpId }: { x: number; y: number; size: number; color: string; helpId?: string }) {
  const s = size;
  const alignment = alignmentOfColor(color);
  return (
    <g
      transform={`translate(${x} ${y})`}
      aria-label="Castillo"
      role="img"
      data-help={helpId ? 'castle' : undefined}
      data-help-arg={helpId}
      pointerEvents={helpId ? undefined : 'none'}
    >
      <circle r={s * 0.5} fill={color} stroke={INK} strokeWidth={s * 0.05} />
      <path
        d={`M${-s * 0.26} ${s * 0.24} V${-s * 0.06} H${-s * 0.15} V${-s * 0.2} H${-s * 0.05} V${-s * 0.06} H${s * 0.05} V${-s * 0.2} H${s * 0.15} V${-s * 0.06} H${s * 0.26} V${s * 0.24} Z`}
        fill={PAPER}
        stroke={INK}
        strokeWidth={s * 0.04}
        strokeLinejoin="round"
      />
      {alignment && (
        <g transform={`translate(${s * 0.36} ${s * 0.36})`}>
          <AlignmentEmblem alignment={alignment} r={s * 0.2} />
        </g>
      )}
    </g>
  );
}

const ALIGN_LETTER = { order: 'O', neutral: 'N', chaos: 'C' } as const;

/**
 * Ficha de leyenda. Boca abajo muestra un "?"; boca arriba, la letra del
 * monstruo con su fuerza, la categoría del objeto con su alineamiento, o nada.
 */
export function LegendToken({ x, y, size, counter, revealed }: { x: number; y: number; size: number; counter: LegendCounter; revealed: boolean }) {
  const s = size;
  const text = (t: string, dy: number, fs: number, weight = 700) => (
    <text y={dy} fontSize={fs} fontWeight={weight} textAnchor="middle" fill={revealed ? INK : PAPER} fontFamily={SERIF}>
      {t}
    </text>
  );
  let face;
  if (!revealed) {
    face = text('?', s * 0.2, s * 0.6);
  } else if (counter.kind === 'monster') {
    const m = MONSTERS[counter.monster];
    face = (
      <>
        {text(counter.monster, s * 0.08, s * 0.48)}
        {text(`${m.attack}-${m.defense}`, s * 0.4, s * 0.22, 600)}
      </>
    );
  } else if (counter.kind === 'item') {
    const name = counter.category === 'ring-of-power' ? 'Poder' : ITEM_CATEGORY_NAMES[counter.category].split(' ')[0]!;
    face = (
      <>
        {text(name, s * 0.02, s * 0.2, 600)}
        {counter.alignment && text(ALIGN_LETTER[counter.alignment], s * 0.38, s * 0.3)}
      </>
    );
  } else {
    face = text('—', s * 0.12, s * 0.4);
  }
  return (
    <g transform={`translate(${x} ${y})`} role="img" aria-label={revealed ? 'Leyenda descubierta' : 'Leyenda boca abajo'}>
      <rect x={-s / 2} y={-s / 2} width={s} height={s} rx={s * 0.06} fill={revealed ? PAPER : '#3d2f55'} stroke={INK} strokeWidth={s * 0.04} />
      {!revealed && <rect x={-s * 0.4} y={-s * 0.4} width={s * 0.8} height={s * 0.8} rx={s * 0.04} fill="none" stroke="#8d7bb0" strokeWidth={s * 0.03} />}
      {face}
    </g>
  );
}
