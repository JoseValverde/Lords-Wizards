"""Calibra la cuadrícula hexagonal sobre el escaneo del mapa.

Ajusta una transformación afín (origen + vector q + vector r) que lleva
coordenadas axiales de hex a píxeles del escaneo y decide qué hexes forman
parte del mapa. Después gira el mapa 90° en sentido horario, para que los
rótulos se lean en horizontal, y lo recorta a la zona de hexes, dejando fuera
las pistas impresas. Escribe la cuadrícula del mapa girado en
data/map/grid.json, junto con dos imágenes de comprobación en docs/calibracion/.

Uso (desde la raíz del proyecto):
    python3 tools/calibrate_grid.py

Requiere numpy, opencv-python y scipy (ver tools/requirements.txt).
"""

import argparse
import json
import math
from pathlib import Path

import cv2
import numpy as np
from scipy.optimize import minimize

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_MAP = ROOT / "documentacion" / "FGU0701-Lords-&-Wizards-[1977]-88.jpg"
DEFAULT_OUT = ROOT / "data" / "map" / "grid.json"
DEFAULT_PREVIEW_DIR = ROOT / "docs" / "calibracion"

SQ3 = math.sqrt(3)
# Hex de punta arriba, tamaño 1, r crece hacia abajo. Columnas: vector q, vector r.
M_IDEAL = np.array([[SQ3, SQ3 / 2], [0.0, 1.5]])
M_INV = np.linalg.inv(M_IDEAL)

# Estimación inicial medida a mano sobre el escaneo a resolución completa:
# centro del hex de Lavidian y separación entre lados verticales (~194.5 px).
INITIAL_GUESS = np.array([412.0, 8360.0, 194.5, 0.0, 97.25, 168.4])

# Un píxel es "línea" si sus tres canales son oscuros.
DARK_THRESHOLD = 110
# Un lado de hex está presente si la oscuridad media a lo largo de él la supera,
# contando como línea cualquier píxel a menos de EDGE_TOLERANCE_PX de una.
EDGE_PRESENT = 0.6
EDGE_TOLERANCE_PX = 14
# Un hex pertenece al mapa si tiene al menos estos lados presentes.
MIN_EDGES = 5
# Desvío local máximo tolerado antes de avisar de que una sola afín no basta.
# El escaneo se deforma algo hacia las esquinas (unos 10 px); sobre hexes de
# unos 112 px de radio no afecta a qué hex es cada punto.
MAX_DRIFT_WARN_PX = 15.0


def corner_fracs():
    """Esquinas del hex ideal (empezando arriba, sentido horario) en axial fraccional."""
    pts = [(math.cos(math.radians(-90 + 60 * k)), math.sin(math.radians(-90 + 60 * k))) for k in range(6)]
    return (M_INV @ np.array(pts).T).T


CORNERS = corner_fracs()


def edge_fracs(edges, n=12):
    """Puntos de muestreo a lo largo de los lados indicados (pares de esquinas)."""
    pts = []
    for a, b in edges:
        for t in np.linspace(0.15, 0.85, n):
            pts.append(CORNERS[a] * (1 - t) + CORNERS[b] * t)
    return np.array(pts)


# Tres lados consecutivos por hex cubren cada lado de la red una sola vez.
FIT_SAMPLES = edge_fracs([(0, 1), (1, 2), (5, 0)])
ALL_EDGES = [(k, (k + 1) % 6) for k in range(6)]


def to_pixels(params, fq, fr):
    ox, oy, qx, qy, rx, ry = params
    return ox + fq * qx + fr * rx, oy + fq * qy + fr * ry


def sample(field, xs, ys):
    h, w = field.shape
    ok = (xs >= 0) & (xs < w - 1) & (ys >= 0) & (ys < h - 1)
    v = cv2.remap(field, xs.astype(np.float32), ys.astype(np.float32), cv2.INTER_LINEAR)
    return v, ok


def fit_score(params, qr, field):
    xs, ys = to_pixels(params, qr[:, 0:1] + FIT_SAMPLES[None, :, 0], qr[:, 1:2] + FIT_SAMPLES[None, :, 1])
    v, ok = sample(field, xs, ys)
    return -float((v * ok).sum() / max(ok.sum(), 1))


def candidates(params, width, height, margin=0.0):
    qr = np.array([(q, r) for q in range(-80, 80) for r in range(-80, 80)], dtype=np.float64)
    cx, cy = to_pixels(params, qr[:, 0], qr[:, 1])
    keep = (cx > -margin) & (cx < width + margin) & (cy > -margin) & (cy < height + margin)
    return qr[keep]


def fit_lattice(dark, params):
    h, w = dark.shape
    qr = candidates(params, w, h)
    for sigma in (16, 8, 4, 2):
        field = cv2.GaussianBlur(dark, (0, 0), sigma)
        res = minimize(fit_score, params, args=(qr, field), method="Nelder-Mead",
                       options={"maxiter": 6000, "xatol": 0.005, "fatol": 1e-7, "adaptive": True})
        params = res.x
    return params, -res.fun


def local_drift(dark, params, tiles=(7, 10)):
    """Desplazamiento que mejor encaja cada zona del mapa; mide si una sola afín basta."""
    h, w = dark.shape
    field = cv2.GaussianBlur(dark, (0, 0), 2)
    qr = candidates(params, w, h)
    cx, cy = to_pixels(params, qr[:, 0], qr[:, 1])
    tx, ty = tiles
    drifts = []
    for j in range(ty):
        for i in range(tx):
            m = (cx >= i * w / tx) & (cx < (i + 1) * w / tx) & (cy >= j * h / ty) & (cy < (j + 1) * h / ty)
            sub = qr[m]
            if len(sub) < 6:
                continue

            def f(d):
                return fit_score(np.array([params[0] + d[0], params[1] + d[1], *params[2:]]), sub, field)

            # Búsqueda acotada: más allá de unos 20 px saltaría a un hex vecino.
            best = min((minimize(f, [gx, gy], method="Powell", bounds=[(-20, 20), (-20, 20)])
                        for gx in (-8, 0, 8) for gy in (-8, 0, 8)), key=lambda r: r.fun)
            # Solo cuenta si la zona tiene cuadrícula de verdad (no las pistas impresas ni el margen).
            if -best.fun > 0.3:
                drifts.append(float(math.hypot(*best.x)))
    return drifts


def map_hexes(dark, params):
    """Hexes cuyo contorno está dibujado en el escaneo."""
    h, w = dark.shape
    # Se engrosan las líneas para tolerar el desvío local de unos pocos píxeles.
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * EDGE_TOLERANCE_PX + 1,) * 2)
    field = cv2.GaussianBlur(cv2.dilate(dark, kernel), (0, 0), 1)
    qr = candidates(params, w, h, margin=-60)
    per_edge = []
    for a, b in ALL_EDGES:
        s = edge_fracs([(a, b)], n=10)
        xs, ys = to_pixels(params, qr[:, 0:1] + s[None, :, 0], qr[:, 1:2] + s[None, :, 1])
        v, ok = sample(field, xs, ys)
        per_edge.append(np.where(ok.all(axis=1), v.mean(axis=1), 0.0))
    per_edge = np.stack(per_edge, axis=1)
    present = (per_edge > EDGE_PRESENT).sum(axis=1)
    return qr[present >= MIN_EDGES].astype(int), per_edge




# Coordenadas de desplazamiento (columna, fila). Las "-r" son para hexes de punta
# arriba (filas desplazadas); las "-q", para hexes de punta lateral (columnas desplazadas).
OFFSETS = {
    "odd-r": lambda q, r: (q + (r - (r & 1)) // 2, r),
    "even-r": lambda q, r: (q + (r + (r & 1)) // 2, r),
    "odd-q": lambda q, r: (q, r + (q - (q & 1)) // 2),
    "even-q": lambda q, r: (q, r + (q + (q & 1)) // 2),
}


def normalize(params, hexes, orientation):
    """Lleva el origen axial al hex de arriba a la izquierda y deduce la convención de desplazamiento."""
    if orientation == "pointy":
        first, second, kinds = 1, 0, ("odd-r", "even-r")
    else:
        first, second, kinds = 0, 1, ("odd-q", "even-q")
    edge = hexes[hexes[:, first] == hexes[:, first].min()]
    corner = edge[edge[:, second].argmin()]
    q0, r0 = int(corner[0]), int(corner[1])
    ox, oy = to_pixels(params, q0, r0)
    new_params = np.array([ox, oy, *params[2:]])
    rel = hexes - np.array([q0, r0])

    best = None
    for kind in kinds:
        cols, rows = OFFSETS[kind](rel[:, 0], rel[:, 1])
        if cols.min() == 0 and rows.min() == 0 and (best is None or cols.max() + rows.max() < best[1] + best[2]):
            best = (kind, int(cols.max()), int(rows.max()))
    kind, max_col, max_row = best
    return new_params, rel, kind, max_col + 1, max_row + 1


def orient(params, hexes, scan_w, scan_h, margin=16):
    """
    Gira el mapa 90° en sentido horario para que los rótulos se lean en
    horizontal, y lo recorta a la zona de hexes: fuera quedan las pistas
    impresas (GT track, año y turno), que ya están en los paneles.

    Devuelve la afín en el mapa girado y recortado, los hexes en axiales de
    punta lateral (q hacia la derecha, r hacia abajo) y el recorte aplicado.
    """
    ox, oy, qx, qy, rx, ry = params
    # El giro lleva (x, y) a (alto - 1 - y, x).
    q_rot = (-qy, qx)
    r_rot = (-ry, rx)
    origin = (scan_h - 1 - oy, ox)
    # Nuevas axiales: q' = -r, r' = q + r. Es un giro de la red, así que las distancias no cambian.
    new_q = (q_rot[0] - r_rot[0], q_rot[1] - r_rot[1])
    new_r = q_rot
    rotated = np.stack([-hexes[:, 1], hexes[:, 0] + hexes[:, 1]], axis=1)
    p = np.array([origin[0], origin[1], new_q[0], new_q[1], new_r[0], new_r[1]])

    xs, ys = to_pixels(p, rotated[:, 0:1] + CORNERS[None, :, 0], rotated[:, 1:2] + CORNERS[None, :, 1])
    x0 = max(0, int(math.floor(xs.min())) - margin)
    y0 = max(0, int(math.floor(ys.min())) - margin)
    x1 = min(scan_h, int(math.ceil(xs.max())) + margin)
    y1 = min(scan_w, int(math.ceil(ys.max())) + margin)
    p[0] -= x0
    p[1] -= y0
    return p, rotated, {"x": x0, "y": y0, "width": x1 - x0, "height": y1 - y0}


def oriented_image(scan, crop):
    """El escaneo girado y recortado como en orient()."""
    rotated = cv2.rotate(scan, cv2.ROTATE_90_CLOCKWISE)
    return rotated[crop["y"]:crop["y"] + crop["height"], crop["x"]:crop["x"] + crop["width"]]


def draw_preview(img, params, hexes, kind, detail_center, out_dir):
    out_dir.mkdir(parents=True, exist_ok=True)
    h, w = img.shape[:2]

    def poly(q, r):
        xs, ys = to_pixels(params, q + CORNERS[:, 0], r + CORNERS[:, 1])
        return np.stack([xs, ys], axis=1)

    # Vista completa reducida, con coordenadas cada cinco hexes.
    scale = 2000 / w
    small = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
    for q, r in hexes:
        p = (poly(q, r) * scale).round().astype(np.int32)
        cv2.polylines(small, [p], True, (0, 0, 230), 1, cv2.LINE_AA)
    for q, r in hexes:
        col, row = OFFSETS[kind](q, r)
        if col % 5 == 0 and row % 5 == 0:
            cx, cy = to_pixels(params, q, r)
            cv2.putText(small, f"{col},{row}", (int(cx * scale) - 12, int(cy * scale) + 4),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.32, (160, 0, 160), 1, cv2.LINE_AA)
    cv2.imwrite(str(out_dir / "cuadricula-completa.jpg"), small, [cv2.IMWRITE_JPEG_QUALITY, 85])

    # Detalle a resolución completa alrededor de un punto, para ver el encaje de las líneas.
    cw, ch = 1400, 900
    x0 = int(min(max(detail_center[0] - cw / 2, 0), w - cw))
    y0 = int(min(max(detail_center[1] - ch / 2, 0), h - ch))
    crop = img[y0:y0 + ch, x0:x0 + cw].copy()
    for q, r in hexes:
        p = poly(q, r) - np.array([x0, y0])
        if (p[:, 0].max() < 0) or (p[:, 0].min() > cw) or (p[:, 1].max() < 0) or (p[:, 1].min() > ch):
            continue
        cv2.polylines(crop, [p.round().astype(np.int32)], True, (0, 0, 230), 2, cv2.LINE_AA)
        cx, cy = to_pixels(params, q, r)
        cv2.circle(crop, (int(cx - x0), int(cy - y0)), 5, (0, 0, 230), -1, cv2.LINE_AA)
    cv2.imwrite(str(out_dir / "cuadricula-detalle-lavidian.jpg"), crop, [cv2.IMWRITE_JPEG_QUALITY, 88])


def dump_grid(grid):
    """JSON legible: todo indentado salvo la lista de hexes, que va una columna del mapa por línea."""
    columns = {}
    for q, r in grid["hexes"]:
        columns.setdefault(q, []).append([q, r])
    lines = ",\n".join("    " + json.dumps(c, separators=(",", ":"))[1:-1] for _, c in sorted(columns.items()))
    head = json.dumps({**grid, "hexes": "@HEXES@"}, indent=2, ensure_ascii=False)
    return head.replace('"@HEXES@"', "[\n" + lines + "\n  ]") + "\n"


# Centro de Lavidian en el escaneo original, medido a mano: punto de la imagen de detalle.
LAVIDIAN_SCAN = (412.0, 8360.0)


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--map", type=Path, default=DEFAULT_MAP)
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    ap.add_argument("--preview-dir", type=Path, default=DEFAULT_PREVIEW_DIR)
    args = ap.parse_args()

    scan = cv2.imread(str(args.map), cv2.IMREAD_COLOR)
    if scan is None:
        raise SystemExit(f"No se puede leer el mapa: {args.map}")
    h, w = scan.shape[:2]
    dark = (scan.max(axis=2) < DARK_THRESHOLD).astype(np.float32)

    # El ajuste se hace sobre el escaneo tal cual, con hexes de punta arriba.
    params, edge_darkness = fit_lattice(dark, INITIAL_GUESS.copy())
    drifts = local_drift(dark, params)
    hexes, _ = map_hexes(dark, params)
    max_drift = max(drifts) if drifts else 0.0
    if max_drift > MAX_DRIFT_WARN_PX:
        print(f"AVISO: desvío local de {max_drift:.1f} px; una sola afín puede no bastar.")

    # Después se gira, se recorta y se renumera.
    params, rotated, crop = orient(params, hexes, w, h)
    params, rel, kind, cols, rows = normalize(params, rotated, "flat")
    image = oriented_image(scan, crop)
    lavidian = (h - 1 - LAVIDIAN_SCAN[1] - crop["x"], LAVIDIAN_SCAN[0] - crop["y"])

    ox, oy, qx, qy, rx, ry = (float(v) for v in params)
    try:
        source = str(args.map.resolve().relative_to(ROOT))
    except ValueError:
        source = str(args.map)
    grid = {
        "version": 2,
        "source": {"file": source, "width": w, "height": h},
        "transform": {"rotate": "cw90", "crop": crop},
        "image": {"width": crop["width"], "height": crop["height"]},
        "orientation": "flat",
        "layout": {
            "origin": {"x": round(ox, 3), "y": round(oy, 3)},
            "q": {"x": round(qx, 4), "y": round(qy, 4)},
            "r": {"x": round(rx, 4), "y": round(ry, 4)},
        },
        "offset": kind,
        "size": {"cols": cols, "rows": rows},
        "fit": {
            "edgeDarkness": round(edge_darkness, 4),
            "maxLocalDriftPx": round(max_drift, 2),
            "hexRadiusPx": round(math.hypot(rx, ry) / SQ3, 2),
        },
        "hexes": sorted([[int(q), int(r)] for q, r in rel], key=lambda c: (c[0], c[1])),
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(dump_grid(grid), encoding="utf-8")
    draw_preview(image, params, rel, kind, lavidian, args.preview_dir)

    print(f"Hexes en el mapa: {len(rel)} ({cols} columnas x {rows} filas, {kind})")
    print(f"Mapa girado y recortado: {crop['width']} x {crop['height']} px")
    print(f"Radio de hex: {grid['fit']['hexRadiusPx']} px; desvío local máximo: {max_drift:.1f} px")
    print(f"Lavidian en el mapa girado: ({lavidian[0]:.0f}, {lavidian[1]:.0f}) px")
    print(f"Escrito {args.out.relative_to(ROOT) if args.out.is_relative_to(ROOT) else args.out}")


if __name__ == "__main__":
    main()
