/**
 * Vista del mapa: cálculo puro de zoom, desplazamiento y teselas visibles.
 *
 * El "mundo" son píxeles del escaneo original. Un punto del mundo se ve en
 * pantalla en `mundo · scale + (x, y)`.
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

/** Descripción de las teselas que genera tools/build_map_tiles.py. */
export interface TileManifest {
  readonly width: number;
  readonly height: number;
  readonly tileSize: number;
  /** Reducciones disponibles, de la más fina a la más gruesa: 1, 2, 4... */
  readonly downsamples: readonly number[];
  readonly baseDownsample: number;
}

export interface Tile {
  readonly key: string;
  readonly downsample: number;
  readonly col: number;
  readonly row: number;
  /** Rectángulo que cubre la tesela, en píxeles del mundo. */
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Zoom máximo: un píxel del escaneo ocupa dos de pantalla. */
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
 * Nivel de teselas para un zoom: la reducción más gruesa que todavía da al
 * menos un píxel de imagen por píxel físico de pantalla.
 */
export function pickDownsample(scale: number, pixelRatio: number, downsamples: readonly number[]): number {
  const wanted = 1 / (scale * pixelRatio);
  let best = Math.min(...downsamples);
  for (const d of downsamples) if (d <= wanted && d > best) best = d;
  return best;
}

/** Teselas del nivel `downsample` que tocan la pantalla. */
export function visibleTiles(v: Viewport, screen: Size, manifest: TileManifest, downsample: number): Tile[] {
  const span = manifest.tileSize * downsample;
  const topLeft = screenToWorld(v, { x: 0, y: 0 });
  const bottomRight = screenToWorld(v, { x: screen.width, y: screen.height });
  const cols = Math.ceil(manifest.width / span);
  const rows = Math.ceil(manifest.height / span);
  const c0 = clamp(Math.floor(topLeft.x / span), 0, cols - 1);
  const c1 = clamp(Math.floor(bottomRight.x / span), 0, cols - 1);
  const r0 = clamp(Math.floor(topLeft.y / span), 0, rows - 1);
  const r1 = clamp(Math.floor(bottomRight.y / span), 0, rows - 1);
  if (bottomRight.x < 0 || bottomRight.y < 0 || topLeft.x > manifest.width || topLeft.y > manifest.height) return [];

  const tiles: Tile[] = [];
  for (let row = r0; row <= r1; row++) {
    for (let col = c0; col <= c1; col++) {
      const left = col * span;
      const top = row * span;
      tiles.push({
        key: `${downsample}/${col}_${row}`,
        downsample,
        col,
        row,
        left,
        top,
        width: Math.min(span, manifest.width - left),
        height: Math.min(span, manifest.height - top),
      });
    }
  }
  return tiles;
}
