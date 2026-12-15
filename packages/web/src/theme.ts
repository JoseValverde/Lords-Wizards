/**
 * El tema de la mesa: tinta, papel, colores de bando y letras. Es la única
 * fuente de estos valores: el mapa y las fichas los leen de aquí, y la
 * interfaz los recibe como variables CSS (`applyTheme`).
 *
 * Hay dos temas de interfaz: papel (por defecto) y noche, con la misma tinta
 * y el mismo papel invertidos. El mapa y las fichas no cambian: son el mapa
 * de papel que está sobre la mesa.
 */

import type { Alignment } from '@lw/engine';

/** Tinta de dibujo: la de los trazos del mapa, las fichas y el texto en papel. */
export const INK = '#2b2219';

/** Papel del mapa. */
export const MAP_PAPER = '#efe6cf';

/** Papel claro: ventanas de las fichas, cartelas y paneles. */
export const PAPER = '#f6f0e1';

/** Bermellón de los rótulos: capitales y valores del mapa. */
export const VERMILION = '#b4432c';

/**
 * Colores de bando: Orden verde, Neutralidad azul, Caos rojo. Con la
 * luminosidad separada (el verde es claro, el rojo oscuro) para que no se
 * confundan sin ver bien el color; además cada ficha lleva el emblema.
 */
export const ALIGNMENT_COLORS: Readonly<Record<Alignment, string>> = {
  order: '#4f9e57',
  neutral: '#3a69b2',
  chaos: '#b0332a',
};

/**
 * El segundo juego de fichas de cada alineamiento (regla 20): Verde pálido, Azul pálido y Rojo pálido. Lo usa el
 * segundo jugador de un mismo alineamiento; más claro que el fuerte y con el mismo emblema.
 */
export const PALE_ALIGNMENT_COLORS: Readonly<Record<Alignment, string>> = {
  order: '#a9d7a6',
  neutral: '#8fb3e3',
  chaos: '#e08f86',
};

/** Color de las fichas de un jugador: el fuerte de su alineamiento, o el pálido si usa el segundo juego. */
export const playerColor = (player: { readonly alignment: Alignment; readonly set?: 1 | 2 }): string =>
  player.set === 2 ? PALE_ALIGNMENT_COLORS[player.alignment] : ALIGNMENT_COLORS[player.alignment];

/** Fichas sin dueño: defensas de ciudad, monstruos, rebeldes. */
export const UNOWNED_COLOR = '#d6ccb6';

/** Bando de una ficha a partir de su color, o null si no tiene dueño. */
export function alignmentOfColor(color: string): Alignment | null {
  const found = (Object.keys(ALIGNMENT_COLORS) as Alignment[]).find((a) => ALIGNMENT_COLORS[a] === color || PALE_ALIGNMENT_COLORS[a] === color);
  return found ?? null;
}

/**
 * Letras: Alegreya, de Juan Pablo del Peral (Huerta Tipográfica), una
 * familia de trazo caligráfico con versalitas para rotular el mapa y una sans
 * hermana para las cifras y la interfaz. Se sirven con la web (fontsource),
 * así que funcionan sin conexión.
 */
export const FONTS = {
  /** Títulos y textos con voz de libro. */
  display: "'Alegreya', 'Iowan Old Style', Palatino, Georgia, serif",
  /** Rótulos del mapa: versalitas de cartografía. */
  labels: "'Alegreya SC', 'Alegreya', 'Iowan Old Style', Palatino, Georgia, serif",
  /** Interfaz y cifras. */
  ui: "'Alegreya Sans', 'Avenir Next', 'Helvetica Neue', sans-serif",
} as const;

export type ThemeName = 'papel' | 'noche';

export interface UiTheme {
  /** La mesa, detrás del mapa. */
  readonly table: string;
  readonly bar: string;
  readonly panel: string;
  /** Ventanas flotantes y fichas de ayuda. */
  readonly raised: string;
  readonly field: string;
  readonly fieldHover: string;
  readonly ink: string;
  readonly muted: string;
  readonly line: string;
  /** Texto y marcas destacadas de la interfaz (ocre). */
  readonly accent: string;
  /** Texto sobre un fondo de acento. */
  readonly onAccent: string;
  readonly ok: string;
  readonly bad: string;
  readonly shadow: string;
  readonly colorScheme: 'light' | 'dark';
}

export const UI_THEMES: Readonly<Record<ThemeName, UiTheme>> = {
  papel: {
    table: '#d8ccb2',
    bar: '#ece3cd',
    panel: PAPER,
    raised: '#fbf7ec',
    field: '#ebe3cf',
    fieldHover: '#e1d6bc',
    ink: INK,
    muted: '#6b5d4b',
    line: '#cfc3a8',
    accent: '#8a5a12',
    onAccent: PAPER,
    ok: '#2f6f3a',
    bad: '#a8322a',
    shadow: 'rgb(43 34 25 / 0.22)',
    colorScheme: 'light',
  },
  noche: {
    table: '#171512',
    bar: '#1d1a16',
    panel: '#2a2621',
    raised: '#332e28',
    field: '#38322b',
    fieldHover: '#443d34',
    ink: '#ece4d2',
    muted: '#a89c88',
    line: '#4a4238',
    accent: '#e0b05a',
    onAccent: INK,
    ok: '#6cc47f',
    bad: '#ef7163',
    shadow: 'rgb(0 0 0 / 0.5)',
    colorScheme: 'dark',
  },
};

/** Variables CSS de un tema, con el nombre que usa styles.css. */
export function themeVariables(name: ThemeName): Record<string, string> {
  const t = UI_THEMES[name];
  return {
    '--bg': t.table,
    '--bar': t.bar,
    '--panel': t.panel,
    '--raised': t.raised,
    '--field': t.field,
    '--field-hover': t.fieldHover,
    '--ink': t.ink,
    '--muted': t.muted,
    '--line': t.line,
    '--accent': t.accent,
    '--on-accent': t.onAccent,
    '--ok': t.ok,
    '--bad': t.bad,
    '--shadow': t.shadow,
    '--frame': name === 'papel' ? INK : '#6b5f4f',
    '--paper': PAPER,
    '--map-ink': INK,
    '--vermilion': VERMILION,
    '--legend': '#5b4a8a',
    '--font-display': FONTS.display,
    '--font-labels': FONTS.labels,
    '--font-ui': FONTS.ui,
  };
}

/** Pone un tema en la página. */
export function applyTheme(name: ThemeName, root: HTMLElement = document.documentElement): void {
  for (const [key, value] of Object.entries(themeVariables(name))) root.style.setProperty(key, value);
  root.style.colorScheme = UI_THEMES[name].colorScheme;
  root.dataset.theme = name;
}

const THEME_KEY = 'lw.tema';

/** Tema guardado en este navegador; papel si no hay ninguno. */
export function readThemeSetting(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): ThemeName {
  try {
    return storage?.getItem(THEME_KEY) === 'noche' ? 'noche' : 'papel';
  } catch {
    return 'papel';
  }
}

export function writeThemeSetting(name: ThemeName, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(THEME_KEY, name);
  } catch {
    // Sin almacenamiento (modo privado): el tema dura lo que la página.
  }
}

// --- Contraste (WCAG) ------------------------------------------------------

const channel = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

/** Luminancia relativa de un color #rrggbb. */
export function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => channel(parseInt(h.slice(i, i + 2), 16) / 255));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** Contraste entre dos colores, de 1 a 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}
