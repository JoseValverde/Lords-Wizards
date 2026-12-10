/**
 * Vista del mapa: cálculo puro de zoom y desplazamiento.
 *
 * El "mundo" son las coordenadas de la cuadrícula (data/map/grid.json), en
 * las que un hex mide unos 112 de radio. Un punto del mundo se ve en pantalla
 * en `mundo · scale + (x, y)`.
 */

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Viewport {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

export interface ScaleLimits {
  readonly min: number;
  readonly max: number;
}

/** Zoom máximo: un hex ocupa unos 450 píxeles de pantalla de ancho. */
export const MAX_SCALE = 2;

export const screenToWorld = (v: Viewport, p: Point): Point => ({ x: (p.x - v.x) / v.scale, y: (p.y - v.y) / v.scale });

export const worldToScreen = (v: Viewport, p: Point): Point => ({ x: p.x * v.scale + v.x, y: p.y * v.scale + v.y });

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** Encaja el mundo entero en la pantalla, centrado y con margen. */
export function fitToView(world: Size, screen: Size, padding = 16): Viewport {
  const scale = Math.min((screen.width - 2 * padding) / world.width, (screen.height - 2 * padding) / world.height);
  return {
    scale,
    x: (screen.width - world.width * scale) / 2,
    y: (screen.height - world.height * scale) / 2,
  };
}

/** Límites de zoom: desde ver el mapa entero (y algo menos) hasta MAX_SCALE. */
export function scaleLimits(world: Size, screen: Size): ScaleLimits {
  const fit = fitToView(world, screen).scale;
  return { min: Math.min(fit * 0.8, MAX_SCALE), max: MAX_SCALE };
}

/** Acerca o aleja manteniendo fijo el punto del mundo que está bajo `anchor`. */
export function zoomAt(v: Viewport, anchor: Point, factor: number, limits: ScaleLimits): Viewport {
  const scale = clamp(v.scale * factor, limits.min, limits.max);
  const world = screenToWorld(v, anchor);
  return { scale, x: anchor.x - world.x * scale, y: anchor.y - world.y * scale };
}

export const panBy = (v: Viewport, dx: number, dy: number): Viewport => ({ ...v, x: v.x + dx, y: v.y + dy });

/**
 * Impide perder el mapa de vista: siempre queda al menos `keep` píxeles de
 * pantalla del mapa dentro de la ventana, en cada eje.
 */
export function clampViewport(v: Viewport, world: Size, screen: Size, keep = 120): Viewport {
  const w = world.width * v.scale;
  const h = world.height * v.scale;
  const keepX = Math.min(keep, w);
  const keepY = Math.min(keep, h);
  return {
    ...v,
    x: clamp(v.x, keepX - w, screen.width - keepX),
    y: clamp(v.y, keepY - h, screen.height - keepY),
  };
}

/**
 * Desplaza la vista lo justo para que un punto del mapa quede dentro de la
 * pantalla con un margen; si ya se ve, la deja igual.
 */
export function keepVisible(v: Viewport, p: Point, screen: Size, margin: number): Viewport {
  const s = worldToScreen(v, p);
  const m = Math.min(margin, screen.width / 2, screen.height / 2);
  const dx = s.x < m ? m - s.x : s.x > screen.width - m ? screen.width - m - s.x : 0;
  const dy = s.y < m ? m - s.y : s.y > screen.height - m ? screen.height - m - s.y : 0;
  return dx === 0 && dy === 0 ? v : panBy(v, dx, dy);
}

export interface Insets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/** Como fitToView, pero dentro del hueco que dejan libre las cartelas que flotan sobre el mapa. */
export function fitInside(world: Size, screen: Size, insets: Insets): Viewport {
  const inner = { width: screen.width - insets.left - insets.right, height: screen.height - insets.top - insets.bottom };
  if (inner.width < 200 || inner.height < 200) return fitToView(world, screen);
  const v = fitToView(world, inner);
  return { ...v, x: v.x + insets.left, y: v.y + insets.top };
}
