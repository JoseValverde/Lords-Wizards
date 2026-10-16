"""Corta el escaneo del mapa en teselas por niveles para la web.

El escaneo original pesa 35 MB y tiene 70 megapíxeles: el navegador no puede
cargarlo entero. Primero se gira y se recorta como dice data/map/grid.json
(para leer los rótulos y quitar las pistas impresas). Después se generan
varios niveles, cada uno a la mitad de resolución que el anterior, cortados en
teselas de 512 px. La vista carga solo las teselas que se ven, del nivel que
corresponde al zoom.

Uso (desde la raíz del proyecto):
    python3 tools/build_map_tiles.py

Escribe en packages/web/public/map/:
    manifest.json        tamaño del escaneo, tamaño de tesela y niveles
    base.jpg             el mapa entero a la resolución más baja
    tiles/<d>/<x>_<y>.jpg  teselas del nivel con reducción d (1, 2, 4...)
"""

import argparse
import json
import shutil
from pathlib import Path

import cv2

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_GRID = ROOT / "data" / "map" / "grid.json"
DEFAULT_OUT = ROOT / "packages" / "web" / "public" / "map"


def oriented_map(grid_path):
    """El escaneo girado y recortado según la transformación de la cuadrícula."""
    grid = json.loads(grid_path.read_text(encoding="utf-8"))
    scan_path = ROOT / grid["source"]["file"]
    scan = cv2.imread(str(scan_path), cv2.IMREAD_COLOR)
    if scan is None:
        raise SystemExit(f"No se puede leer el mapa: {scan_path}")
    transform = grid.get("transform", {})
    if transform.get("rotate") == "cw90":
        scan = cv2.rotate(scan, cv2.ROTATE_90_CLOCKWISE)
    crop = transform.get("crop")
    if crop:
        scan = scan[crop["y"]:crop["y"] + crop["height"], crop["x"]:crop["x"] + crop["width"]]
    expected = grid["image"]
    if scan.shape[1] != expected["width"] or scan.shape[0] != expected["height"]:
        raise SystemExit("El mapa girado no mide lo que dice grid.json: vuelve a calibrar.")
    return scan

TILE = 512
DOWNSAMPLES = (1, 2, 4, 8, 16)
QUALITY = 84


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--grid", type=Path, default=DEFAULT_GRID)
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = ap.parse_args()

    img = oriented_map(args.grid)
    h, w = img.shape[:2]

    tiles_dir = args.out / "tiles"
    if tiles_dir.exists():
        shutil.rmtree(tiles_dir)
    args.out.mkdir(parents=True, exist_ok=True)

    count = 0
    level = img
    for d in DOWNSAMPLES:
        if d > 1:
            level = cv2.resize(img, ((w + d - 1) // d, (h + d - 1) // d), interpolation=cv2.INTER_AREA)
        lh, lw = level.shape[:2]
        out = tiles_dir / str(d)
        out.mkdir(parents=True)
        for ty in range(0, lh, TILE):
            for tx in range(0, lw, TILE):
                tile = level[ty:ty + TILE, tx:tx + TILE]
                cv2.imwrite(str(out / f"{tx // TILE}_{ty // TILE}.jpg"), tile,
                            [cv2.IMWRITE_JPEG_QUALITY, QUALITY, cv2.IMWRITE_JPEG_PROGRESSIVE, 1])
                count += 1

    cv2.imwrite(str(args.out / "base.jpg"), level, [cv2.IMWRITE_JPEG_QUALITY, QUALITY])
    manifest = {"width": w, "height": h, "tileSize": TILE, "downsamples": list(DOWNSAMPLES),
                "baseDownsample": DOWNSAMPLES[-1]}
    (args.out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    size = sum(p.stat().st_size for p in args.out.rglob("*") if p.is_file())
    print(f"{count} teselas en {len(DOWNSAMPLES)} niveles, {size / 1e6:.1f} MB en {args.out.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
