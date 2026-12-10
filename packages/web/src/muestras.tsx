/**
 * Hoja de muestras del estilo gráfico (solo en desarrollo: /muestras.html).
 * Enseña juntos los terrenos, los lugares, las fichas y los marcadores para
 * revisar el estilo sin montar una partida.
 */

import { MONSTERS, UNIT_TYPES, type LegendCounter, type MonsterId } from '@lw/engine';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ALIGNMENT_COLORS, CounterFace, Stack, UNOWNED_COLOR } from './Counter.tsx';
import { buildMapArt, MAP_PALETTE } from './mapArt.ts';
import { CastleBadge, LegendToken } from './Markers.tsx';
import './fonts.ts';
import './styles.css';
import { applyTheme, readThemeSetting } from './theme.ts';

applyTheme(readThemeSetting());

const ART = buildMapArt().svg;

/** Trozos del mapa: el lago central con montañas, la costa noroeste y el sur. */
const WINDOWS = [
  { title: 'Montañas y lago central', box: '3100 2050 2000 1500' },
  { title: 'Costa y ciudades del noroeste', box: '0 0 2400 1800' },
  { title: 'Desierto, pantano y bosque', box: '3000 4900 2400 1800' },
];

const TERRAINS = [
  ['clear', 'Claro'],
  ['woods', 'Bosque'],
  ['desert', 'Desierto'],
  ['mountain', 'Montaña'],
  ['swamp', 'Pantano'],
  ['sea', 'Mar'],
  ['lake', 'Lago'],
] as const;

const colorOf = (alignments: readonly string[]): string =>
  alignments.length === 0 ? ALIGNMENT_COLORS.neutral : ALIGNMENT_COLORS[alignments[0] as keyof typeof ALIGNMENT_COLORS] ?? UNOWNED_COLOR;

const legends: { counter: LegendCounter; revealed: boolean }[] = [
  { counter: { kind: 'blank' }, revealed: false },
  { counter: { kind: 'monster', monster: Object.keys(MONSTERS)[0] as MonsterId }, revealed: true },
  { counter: { kind: 'item', category: 'sword', alignment: 'order' }, revealed: true },
  { counter: { kind: 'blank' }, revealed: true },
];

function Sheet() {
  return (
    <div className="muestras">
      <h1>Lords &amp; Wizards · hoja de muestras</h1>
      <p>Mapa en vector generado desde data/map, hex plano con trama. Las fichas usan la misma tinta y el mismo papel.</p>

      <h2>Paleta</h2>
      <div className="muestras__row">
        {TERRAINS.map(([t, name]) => (
          <figure key={t}>
            <div className="muestras__swatch" style={{ background: MAP_PALETTE.terrain[t] }} />
            <figcaption>
              {name}
              <br />
              <code>{MAP_PALETTE.terrain[t]}</code>
            </figcaption>
          </figure>
        ))}
      </div>

      <h2>Mapa</h2>
      <div className="muestras__row">
        {WINDOWS.map((w) => (
          <figure key={w.title}>
            <svg className="muestras__map" viewBox={w.box} dangerouslySetInnerHTML={{ __html: ART }} />
            <figcaption>{w.title}</figcaption>
          </figure>
        ))}
      </div>

      <h2>Fichas</h2>
      <div className="muestras__row">
        {UNIT_TYPES.filter((t) => !t.id.startsWith('monster-') || t.id === 'monster-A').map((t) => (
          <figure key={t.id}>
            <svg width={84} height={84} viewBox="-42 -42 84 84">
              <CounterFace kind={t.id} color={t.alignments.length || t.race === 'leader' ? colorOf(t.alignments) : UNOWNED_COLOR} size={76} level={t.race === 'leader' ? 3 : undefined} />
            </svg>
            <figcaption>{t.name}</figcaption>
          </figure>
        ))}
      </div>

      <h2>Pilas y marcadores</h2>
      <div className="muestras__row">
        {(['order', 'neutral', 'chaos'] as const).map((a) => (
          <figure key={a}>
            <svg width={120} height={120} viewBox="-60 -60 120 120">
              <Stack
                units={['man-heavy-infantry', 'man-light-horse', 'lord'].map((kind, i) => ({ id: `${a}${i}`, kind, color: ALIGNMENT_COLORS[a], level: kind === 'lord' ? 2 : undefined }))}
                x={-6}
                y={-6}
                size={80}
                dragging={false}
                onPointerDown={() => {}}
              />
            </svg>
            <figcaption>{a}</figcaption>
          </figure>
        ))}
        {legends.map((l, i) => (
          <figure key={i}>
            <svg width={90} height={90} viewBox="-45 -45 90 90">
              <LegendToken x={0} y={0} size={70} counter={l.counter} revealed={l.revealed} />
            </svg>
            <figcaption>Leyenda</figcaption>
          </figure>
        ))}
        <figure>
          <svg width={90} height={90} viewBox="-45 -45 90 90">
            <CastleBadge x={0} y={0} size={60} color={ALIGNMENT_COLORS.chaos} />
          </svg>
          <figcaption>Castillo</figcaption>
        </figure>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Sheet />
  </StrictMode>,
);
