"""Refait l'atlas des cartes (`effects/motion/map/atlas.json.gz`) depuis Natural Earth (domaine public).

    pip install pyshp
    python fixtures/atlas.py <dossier des .zip de naciscdn.org/naturalearth> effects/motion/map/atlas.json.gz

Fichiers lus : `10m/cultural/ne_10m_admin_0_countries`, `10m/cultural/ne_10m_populated_places`, `50m/physical/ne_50m_lakes`.
Les points sont rangés sur une grille : deux pays voisins gardent exactement la même frontière.
"""

import gzip
import json
import sys
from pathlib import Path

import shapefile

GRID = 0.02
NAMES = ("NAME_FR", "NAME_EN", "NAME", "NAME_ES", "NAME_DE", "NAME_IT", "NAME_PT")


def read(folder: Path, name: str) -> shapefile.Reader:
    return shapefile.Reader(str(folder / f"{name}.zip"), encoding="utf-8")


def rings(shape: shapefile.Shape) -> list[list[int]]:
    out = []
    for start, end in zip(shape.parts, [*shape.parts[1:], len(shape.points)], strict=True):
        last, ring = (0, 0), []
        for x, y in shape.points[start:end]:
            at = (round(x / GRID), round(y / GRID))
            if at != last or not ring:
                ring += [at[0] - last[0], at[1] - last[1]]
                last = at
        if len(ring) >= 8:
            out.append(ring)
    return out


def names(record: dict, *more: str) -> str:
    said = [str(record.get(k) or "").replace("\x00", "").strip() for k in (*NAMES, *more)]
    return "|".join(dict.fromkeys(n for n in said if n and "|" not in n))


def main(folder: Path, out: Path) -> None:
    countries = []
    for s in read(folder, "ne_10m_admin_0_countries").iterShapeRecords():
        r = s.record.as_dict()
        middle = [round(r["LABEL_X"], 2), round(r["LABEL_Y"], 2)]
        countries.append([names(r, "NAME_LONG"), r["ISO_A2_EH"], middle, rings(s.shape)])
    lakes = [
        ring
        for s in read(folder, "ne_50m_lakes").iterShapeRecords()
        if s.record.as_dict()["scalerank"] <= 3
        for ring in rings(s.shape)
    ]
    cities = []
    for record in read(folder, "ne_10m_populated_places").iterRecords():
        r = record.as_dict()
        at = [round(r["LONGITUDE"], 3), round(r["LATITUDE"], 3)]
        cities.append([names(r, "NAMEASCII"), r["ISO_A2"], at, max(0, int(r["POP_MAX"]))])
    cities.sort(key=lambda c: -c[3])
    atlas = {"grid": GRID, "countries": countries, "lakes": lakes, "cities": cities}
    body = json.dumps(atlas, ensure_ascii=False, separators=(",", ":")).encode()
    out.write_bytes(gzip.compress(body, 9, mtime=0))
    print(f"{len(countries)} pays, {len(lakes)} lacs, {len(cities)} villes, {out.stat().st_size // 1024} Ko")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
