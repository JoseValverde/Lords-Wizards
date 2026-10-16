"""Saca del escaneo el terreno de cada hex y lo que hay en sus lados.

El mapa tiene colores planos: blanco (claro), verde con árboles (bosque),
marrón (montaña), rosado (desierto), verde pálido con rayas (pantano) y azul
(mar y lagos). Los ríos son trazos azules sobre los lados de los hexes, las
carreteras trazos negros gruesos de centro a centro, los caminos trazos negros
discontinuos (transcritos a mano) y los acantilados ("squiggly lines" de la regla 7b.4) zigzags
negros sobre los lados de la costa.

Para cada hex se cuentan los píxeles de cada color en un disco central. Para
cada lado entre dos hexes se mira una franja a lo largo del lado.

Lo automático no acierta siempre: las correcciones a mano van en
data/map/terrain-fixes.json y se aplican al final. Con --preview se dibuja el
resultado sobre el mapa para revisarlo.

Uso (desde la raíz del proyecto):
    python3 tools/extract_terrain.py [--preview carpeta]

Escribe data/map/terrain.json.
"""

import argparse
import json
import math
from pathlib import Path

import cv2
import numpy as np

from build_map_tiles import oriented_map

ROOT = Path(__file__).resolve().parent.parent
GRID = ROOT / "data" / "map" / "grid.json"
PLACES = ROOT / "data" / "map" / "places.json"
FIXES = ROOT / "data" / "map" / "terrain-fixes.json"
OUT = ROOT / "data" / "map" / "terrain.json"

# Letra de cada terreno en las filas del fichero.
LETTERS = {"clear": "c", "woods": "w", "desert": "d", "mountain": "m", "swamp": "s", "sea": "S", "lake": "L"}
COLORS_BGR = {
    "clear": (255, 255, 255),
    "woods": (40, 150, 30),
    "desert": (150, 190, 235),
    "mountain": (30, 60, 130),
    "swamp": (170, 210, 170),
    "sea": (170, 90, 30),
    "lake": (230, 160, 60),
}
DIRECTIONS = [(1, 0), (1, -1), (0, -1), (-1, 0), (-1, 1), (0, 1)]


def to_offset(q, r):
    return q, r + (q - (q & 1)) // 2


def from_offset(col, row):
    return col, row - (col - (col & 1)) // 2


def color_masks(img):
    """Una máscara booleana por color del mapa."""
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    h, s, v = (hsv[..., i].astype(np.int16) for i in range(3))
    reddish = (h <= 25) | (h >= 160)
    return {
        "blue": (h >= 95) & (h <= 125) & (s >= 100) & (v >= 90),
        "woods": (h >= 40) & (h <= 90) & (s >= 120) & (v >= 60),
        "swamp": (h >= 40) & (h <= 95) & (s >= 18) & (s < 110) & (v >= 150),
        "mountain": reddish & (s >= 110) & (v >= 60) & (v < 210),
        "desert": reddish & (s >= 15) & (s < 90) & (v >= 170),
        "white": (s < 15) & (v >= 200),
        "dark": v < 90,
    }


def stroke_masks(dark):
    """Trazos negros por grosor: las líneas de la cuadrícula miden unos 6 px,
    los acantilados unos 15 y las carreteras unos 30. Los caminos punteados no
    se separan bien de los árboles dibujados: van a mano en las correcciones."""
    d = dark.astype(np.uint8) * 255
    k = lambda n: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n))
    road = cv2.morphologyEx(d, cv2.MORPH_OPEN, k(15))
    thick = cv2.morphologyEx(d, cv2.MORPH_OPEN, k(11))
    cliff = cv2.subtract(thick, cv2.dilate(road, k(15)))
    return road > 0, cliff > 0


def disc_samples(center, radius, step=4):
    cx, cy = center
    pts = []
    for dy in range(-int(radius), int(radius) + 1, step):
        for dx in range(-int(radius), int(radius) + 1, step):
            if dx * dx + dy * dy <= radius * radius:
                pts.append((int(round(cx + dx)), int(round(cy + dy))))
    return pts


def band_samples(a, b, half_length, half_width, step=2, at=0.5):
    """Puntos de una franja sobre el lado común de dos hexes de centros a y b
    (o, con at, a esa fracción del camino de a hacia b)."""
    mx, my = a[0] + (b[0] - a[0]) * at, a[1] + (b[1] - a[1]) * at
    nx, ny = b[0] - a[0], b[1] - a[1]
    n = math.hypot(nx, ny)
    nx, ny = nx / n, ny / n
    ux, uy = -ny, nx
    pts = []
    t = -half_length
    while t <= half_length:
        w = -half_width
        while w <= half_width:
            pts.append((int(round(mx + ux * t + nx * w)), int(round(my + uy * t + ny * w))))
            w += step
        t += step
    return pts


def line_samples(a, b, start, end, half_width, step=2):
    """Puntos de una franja estrecha sobre el segmento que une los centros a y b."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    n = math.hypot(dx, dy)
    px, py = -dy / n, dx / n
    pts = []
    steps = int(n * (end - start) / step)
    for i in range(steps + 1):
        t = start + (end - start) * i / steps
        for w in range(-half_width, half_width + 1, step):
            pts.append((int(round(a[0] + dx * t + px * w)), int(round(a[1] + dy * t + py * w))))
    return pts


def fraction(mask, pts):
    hgt, wid = mask.shape
    inside = [(x, y) for x, y in pts if 0 <= x < wid and 0 <= y < hgt]
    if not inside:
        return 0.0
    xs = np.array([p[0] for p in inside])
    ys = np.array([p[1] for p in inside])
    return float(mask[ys, xs].mean())


def count(mask, pts):
    return fraction(mask, pts) * len(pts)


def classify(grid, img, sites):
    layout = grid["layout"]
    radius = grid["fit"]["hexRadiusPx"]
    hexes = [tuple(h) for h in grid["hexes"]]
    on_map = set(hexes)

    def center(q, r):
        return (
            layout["origin"]["x"] + q * layout["q"]["x"] + r * layout["r"]["x"],
            layout["origin"]["y"] + q * layout["q"]["y"] + r * layout["r"]["y"],
        )

    masks = color_masks(img)
    road, cliff = stroke_masks(masks["dark"])

    terrain, water_share = {}, {}
    for q, r in hexes:
        pts = disc_samples(center(q, r), radius * 0.68)
        share = {k: fraction(masks[k], pts) for k in ("blue", "woods", "swamp", "mountain", "desert", "white")}
        water_share[(q, r)] = share["blue"]
        land = 1 - share["blue"]
        if share["blue"] >= 0.55:
            terrain[(q, r)] = "water"
            continue
        kinds = {k: share[k] / max(land, 1e-6) for k in ("woods", "swamp", "mountain", "desert")}
        best = max(kinds, key=kinds.get)
        terrain[(q, r)] = best if kinds[best] >= 0.3 else "clear"

    # Mar si el agua toca el borde del mapa; si no, lago.
    water = {h for h, t in terrain.items() if t == "water"}
    border = {h for h in water if any((h[0] + dq, h[1] + dr) not in on_map for dq, dr in DIRECTIONS)}
    sea, frontier = set(border), list(border)
    while frontier:
        q, r = frontier.pop()
        for dq, dr in DIRECTIONS:
            n = (q + dq, r + dr)
            if n in water and n not in sea:
                sea.add(n)
                frontier.append(n)
    for h in water:
        terrain[h] = "sea" if h in sea else "lake"

    coast = sorted(h for h, t in terrain.items() if t not in ("sea", "lake") and water_share[h] >= 0.06)

    rivers, roads, trails, cliffs = [], [], [], []  # caminos: a mano
    for q, r in hexes:
        for dq, dr in DIRECTIONS[:3]:  # cada lado una sola vez
            n = (q + dq, r + dr)
            if n not in on_map:
                continue
            a, b = center(q, r), center(*n)
            land_a = terrain[(q, r)] not in ("sea", "lake")
            land_b = terrain[n] not in ("sea", "lake")
            pair = [*to_offset(q, r), *to_offset(*n)]
            if not (land_a and land_b):
                continue
            edge = band_samples(a, b, radius * 0.38, 20)
            mid = band_samples(a, b, radius * 0.45, 9)
            both_coast = water_share[(q, r)] >= 0.06 and water_share[n] >= 0.06
            if fraction(masks["blue"], edge) >= 0.18 and not both_coast:
                rivers.append(pair)
            # Los dibujos de ciudades y pueblos tapan la carretera junto al lado:
            # se mira dentro del otro hex, a medio camino entre su centro y el lado.
            ends = [to_offset(q, r) in sites, to_offset(*n) in sites]
            if ends[0] != ends[1]:
                inner = band_samples(b, a, radius * 0.45, 9, at=0.3) if ends[0] else band_samples(a, b, radius * 0.45, 9, at=0.3)
                is_road = count(road, inner) >= 40
            else:
                # Además del lado, la carretera tiene que verse dentro de los dos
                # hexes: los bordes gruesos de montañas y ríos solo están en el lado.
                inside = min(
                    count(road, band_samples(a, b, radius * 0.45, 9, at=0.25)),
                    count(road, band_samples(b, a, radius * 0.45, 9, at=0.25)),
                )
                is_road = count(road, mid) >= 40 and inside >= 20
            if is_road:
                roads.append(pair)
            # Acantilado (regla 7b.4): un zigzag negro cruza el agua entre dos
            # hexes de costa. Se mira sobre la línea que une sus centros.
            across = line_samples(a, b, 0.15, 0.85, 8)
            if both_coast and fraction(masks["blue"], across) >= 0.1 and count(cliff, across) >= 8:
                cliffs.append(pair)
    return terrain, coast, rivers, roads, trails, cliffs, center


def prune_roads(roads, trails, sites):
    """Quita los ramales sueltos: un tramo de carretera que acaba en un hex sin
    más carretera ni camino, y que no es una ciudad, un pueblo o unas ruinas, es
    casi siempre la sombra de una montaña o un acantilado. Solo se podan dos
    tramos desde la punta: si una carretera de verdad tiene un hueco, que no
    se deshaga entera."""
    roads = [tuple(x) for x in roads]
    for _ in range(2):
        degree = {}
        for c1, r1, c2, r2 in roads + [tuple(x) for x in trails]:
            degree[(c1, r1)] = degree.get((c1, r1), 0) + 1
            degree[(c2, r2)] = degree.get((c2, r2), 0) + 1
        loose = [e for e in roads if any(degree[h] == 1 and h not in sites for h in ((e[0], e[1]), (e[2], e[3])))]
        roads = [e for e in roads if e not in loose]
    return [list(e) for e in roads]


def apply_fixes(terrain_by_offset, sets):
    if not FIXES.exists():
        return
    fixes = json.loads(FIXES.read_text(encoding="utf-8"))
    for key, letter in fixes.get("terrain", {}).items():
        col, row = map(int, key.split(","))
        name = next(k for k, v in LETTERS.items() if v == letter)
        terrain_by_offset[(col, row)] = name
    for kind in ("coast", "rivers", "roads", "trails", "cliffs"):
        current = {tuple(x) for x in sets[kind]}
        for item in fixes.get("add", {}).get(kind, []):
            current.add(tuple(item))
        for item in fixes.get("remove", {}).get(kind, []):
            current.discard(tuple(item))
            if len(item) == 4:
                current.discard((item[2], item[3], item[0], item[1]))
        sets[kind] = sorted(current)


def draw_preview(img, grid, terrain_by_offset, sets, center, folder):
    radius = grid["fit"]["hexRadiusPx"]
    overlay = img.copy()
    for (col, row), t in terrain_by_offset.items():
        q, r = from_offset(col, row)
        cx, cy = center(q, r)
        cv2.circle(overlay, (int(cx), int(cy)), int(radius * 0.35), COLORS_BGR[t], -1)
        cv2.circle(overlay, (int(cx), int(cy)), int(radius * 0.35), (0, 0, 0), 3)
        cv2.putText(overlay, f"{col},{row}", (int(cx - 40), int(cy + radius * 0.62)), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (0, 0, 200), 2)
    for col, row in sets["coast"]:
        q, r = from_offset(col, row)
        cx, cy = center(q, r)
        cv2.circle(overlay, (int(cx), int(cy)), int(radius * 0.42), (255, 200, 0), 6)

    def seg(pair, color, width):
        a = center(*from_offset(pair[0], pair[1]))
        b = center(*from_offset(pair[2], pair[3]))
        return a, b

    for pair in sets["roads"]:
        a, b = seg(pair, None, None)
        cv2.line(overlay, (int(a[0]), int(a[1])), (int(b[0]), int(b[1])), (0, 0, 255), 10)
    for pair in sets["trails"]:
        a, b = seg(pair, None, None)
        cv2.line(overlay, (int(a[0]), int(a[1])), (int(b[0]), int(b[1])), (0, 200, 255), 10)
    for kind, color in (("rivers", (255, 0, 255)), ("cliffs", (0, 0, 0))):
        for pair in sets[kind]:
            a, b = seg(pair, None, None)
            mx, my = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
            dx, dy = b[0] - a[0], b[1] - a[1]
            n = math.hypot(dx, dy)
            ux, uy = -dy / n * radius * 0.5, dx / n * radius * 0.5
            cv2.line(overlay, (int(mx - ux), int(my - uy)), (int(mx + ux), int(my + uy)), color, 14)
    out = cv2.addWeighted(overlay, 0.85, img, 0.15, 0)
    folder.mkdir(parents=True, exist_ok=True)
    h, w = out.shape[:2]
    # Cuatro cuartos a media resolución para revisarlos de cerca.
    for i, (y0, x0) in enumerate([(0, 0), (0, w // 2), (h // 2, 0), (h // 2, w // 2)]):
        part = out[max(0, y0 - 150) : y0 + h // 2 + 150, max(0, x0 - 150) : x0 + w // 2 + 150]
        cv2.imwrite(str(folder / f"terreno-{i}.jpg"), cv2.resize(part, None, fx=0.45, fy=0.45, interpolation=cv2.INTER_AREA))
    cv2.imwrite(str(folder / "terreno.jpg"), cv2.resize(out, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--preview", type=Path, help="carpeta donde dibujar el resultado sobre el mapa")
    args = parser.parse_args()

    grid = json.loads(GRID.read_text(encoding="utf-8"))
    img = oriented_map(GRID)
    places = json.loads(PLACES.read_text(encoding="utf-8"))
    sites = {(p["col"], p["row"]) for kind in ("cities", "villages", "ruins") for p in places[kind]}
    terrain, coast, rivers, roads, trails, cliffs, center = classify(grid, img, sites)

    terrain_by_offset = {to_offset(*h): t for h, t in terrain.items()}
    sets = {
        "coast": [list(to_offset(*h)) for h in coast],
        "rivers": rivers,
        "roads": roads,
        "trails": trails,
        "cliffs": cliffs,
    }
    found = len(sets["roads"])
    sets["roads"] = prune_roads(sets["roads"], sets["trails"] + json.loads(FIXES.read_text(encoding="utf-8")).get("add", {}).get("trails", []), sites)
    print(f"carreteras: {found} tramos detectados, {found - len(sets['roads'])} podados")
    apply_fixes(terrain_by_offset, sets)

    # Las ciudades son terreno de ciudad (regla 7b.6); los pueblos conservan el suyo.
    cities = [[c["col"], c["row"]] for c in places["cities"]]

    cols, rows = grid["size"]["cols"], grid["size"]["rows"]
    lines = []
    for row in range(rows):
        lines.append("".join(LETTERS[terrain_by_offset[(col, row)]] if (col, row) in terrain_by_offset else "." for col in range(cols)))

    data = {
        "version": 1,
        "note": "Generado por tools/extract_terrain.py a partir del escaneo y de data/map/terrain-fixes.json. No editar a mano.",
        "legend": {v: k for k, v in LETTERS.items()},
        "rows": lines,
        "cities": cities,
        "coast": [list(x) for x in sets["coast"]],
        "rivers": [list(x) for x in sets["rivers"]],
        "roads": [list(x) for x in sets["roads"]],
        "trails": [list(x) for x in sets["trails"]],
        "cliffs": [list(x) for x in sets["cliffs"]],
    }
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace('],[', '],\n[') + "\n", encoding="utf-8")
    counts = {t: sum(1 for v in terrain_by_offset.values() if v == t) for t in LETTERS}
    print("hexes:", counts)
    print({k: len(v) for k, v in sets.items()})
    if args.preview:
        draw_preview(img, grid, terrain_by_offset, sets, center, args.preview)


if __name__ == "__main__":
    main()
