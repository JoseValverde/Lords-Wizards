import type { ReactNode } from 'react';

export type TabIcon = 'turn' | 'combat' | 'economy' | 'legends' | 'fleet' | 'rules' | 'game' | 'settings' | 'hex' | 'log';

/** Iconos de trazo de las solapas, a 24 px, con el color del texto. */
const ICONS: Readonly<Record<TabIcon, ReactNode>> = {
  // Reloj de arena
  turn: <path d="M7 3h10M7 21h10M8 3c0 5 8 6 8 9s-8 4-8 9M16 3c0 5-8 6-8 9s8 4 8 9" />,
  // Espadas cruzadas
  combat: (
    <>
      <path d="M4 4l11 11M20 4L9 15" />
      <path d="M13 17l4-4M11 17l-4-4M15 19l2 2M9 19l-2 2" />
    </>
  ),
  // Montón de monedas
  economy: (
    <>
      <ellipse cx="12" cy="6" rx="7" ry="3" />
      <path d="M5 6v4c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 10v4c0 1.7 3.1 3 7 3s7-1.3 7-3v-4M5 14v4c0 1.7 3.1 3 7 3s7-1.3 7-3v-4" />
    </>
  ),
  // Pergamino
  legends: (
    <>
      <path d="M7 4h11a2 2 0 0 1 0 4h-1v10a2 2 0 0 1-2 2H6a2 2 0 0 1 0-4h1V4z" />
      <path d="M7 16h8M10 8h4M10 12h4" />
    </>
  ),
  // Barco de vela
  fleet: (
    <>
      <path d="M3 17h18l-3 4H6l-3-4z" />
      <path d="M12 3v14M12 4l6 10h-6M12 6l-5 8h5" />
    </>
  ),
  // Libro abierto
  rules: (
    <>
      <path d="M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2z" />
      <path d="M12 6v14" />
    </>
  ),
  // Brújula de rosa de los vientos, para los ajustes
  settings: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 5l2 7-2 7-2-7z" />
      <path d="M5 12h2M17 12h2" />
    </>
  ),
  // Hexágono
  hex: <path d="M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z" />,
  // Pluma sobre renglones
  log: (
    <>
      <path d="M4 20h9M4 16h6M20 4c-5 1-9 5-10 10l2 1c3-2 6-6 8-11z" />
    </>
  ),
  // Sello de lacre
  game: (
    <>
      <circle cx="12" cy="10" r="6" />
      <path d="M9 15l-2 6 5-2 5 2-2-6M12 7v6M9 10h6" />
    </>
  ),
};

export interface SideTab {
  readonly id: string;
  readonly label: string;
  readonly icon: TabIcon;
  /** Algo pide atención en la solapa (un combate abierto). */
  readonly alert?: boolean;
  readonly content: ReactNode;
}

interface SideTabsProps {
  readonly tabs: readonly SideTab[];
  readonly active: string;
  /** Si la hoja está abierta; cerrada, solo se ven las solapas. */
  readonly open?: boolean;
  readonly onChange: (id: string) => void;
  /** De qué lado de la mesa está: a la izquierda las solapas van a la derecha de la hoja. */
  readonly side?: 'left' | 'right';
  readonly label?: string;
}

/**
 * Archivador de la columna derecha: solapas verticales con icono y, al lado,
 * la hoja de la solapa abierta. Solo se ve una hoja a la vez.
 */
export function SideTabs({ tabs, active, open = true, onChange, side = 'right', label = 'Paneles de la mesa' }: SideTabsProps) {
  const current = tabs.find((t) => t.id === active) ?? tabs[0];
  const move = (delta: number) => {
    const i = tabs.findIndex((t) => t.id === current?.id);
    const next = tabs[(i + delta + tabs.length) % tabs.length];
    if (next) {
      onChange(next.id);
      document.getElementById(`solapa-${next.id}`)?.focus();
    }
  };
  return (
    <div className={['drawer', `drawer--${side}`, open ? '' : 'drawer--closed'].filter(Boolean).join(' ')}>
      <div className="drawer__tabs" role="tablist" aria-orientation="vertical" aria-label={label}>
        {tabs.map((t) => {
          const on = open && t.id === current?.id;
          return (
            <button
              key={t.id}
              id={`solapa-${t.id}`}
              type="button"
              role="tab"
              aria-selected={on}
              aria-expanded={t.id === current?.id ? open : undefined}
              title={on ? `${t.label}: toca otra vez para plegar` : t.label}
              aria-controls={`hoja-${t.id}`}
              tabIndex={t.id === current?.id ? 0 : -1}
              className={on ? 'drawer__tab drawer__tab--on' : 'drawer__tab'}
              onClick={() => onChange(t.id)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  move(1);
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  move(-1);
                }
              }}
            >
              <svg className="drawer__icon" viewBox="0 0 24 24" aria-hidden="true">
                {ICONS[t.icon]}
              </svg>
              <span className="drawer__label">{t.label}</span>
              {t.alert && <span className="drawer__alert" aria-label="(pide atención)" />}
            </button>
          );
        })}
      </div>
      {current && open && (
        <div id={`hoja-${current.id}`} className="drawer__page carta" role="tabpanel" aria-labelledby={`solapa-${current.id}`}>
          {current.content}
        </div>
      )}
    </div>
  );
}
