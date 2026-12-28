"""Une personne multipliée dans son propre plan : un geste par clone, un clone par coup.

Chaque clone est un autre instant de la même prise, détouré puis posé à côté des autres. La personne
de départ reste devant, au centre ; les autres arrivent à gauche, à droite, puis plus loin.
"""

from __future__ import annotations

import os
import subprocess
from pathlib import Path
from typing import Any

import numpy as np

from .matte import _even, _frames, on_edges, silhouette, steadied, without_specks
from .subjects import _probe_size

# Share of the picture a person must take, and of its bottom edge their body must cross.
COVER = (0.05, 0.45)
FOOTING = 0.12
# Distance between two people, in widths of their body.
APART = 0.92
# How far the picture may slide to bring the person to the middle, when its edges are plain.
SLIDE = 0.1
PLAIN = 12.0
# Where each one stands, in steps from the first.
PLACES = (0, -1, 1, 2, -2)
# The middle of a person is at least this far inside the picture: further out, a body without a head.
INSIDE = 0.05
# Share of the height a body may touch on the side of the file that comes into the picture: more is a straight cut.
TOUCH = 0.02


def _extent(alpha: np.ndarray) -> tuple[float, float]:
    """Middle and width of the body (fractions of the picture)."""
    mass = np.cumsum((alpha > 0.5).sum(0).astype(np.float64))
    if mass[-1] <= 0:
        return 0.5, 0.0
    a, b = (int(np.searchsorted(mass, mass[-1] * q)) for q in (0.04, 0.96))
    return (a + b) / 2 / len(mass), (b - a) / len(mass)


def _stands(alpha: np.ndarray) -> bool:
    """Someone whole down to the edge of the picture: cut by a table or a car door, they would float."""
    solid = alpha > 0.5
    return COVER[0] <= float(solid.mean()) <= COVER[1] and float(solid[-3:].mean()) >= FOOTING


def _whole(alpha: np.ndarray, shift: float) -> bool:
    """Whether a body moved by `shift` shows no straight edge where the file cut it."""
    side = alpha[:, :3] if shift > 0 else alpha[:, -3:]
    return float((side > 0.5).any(1).mean()) <= TOUCH


def _first(path: str, at: float, fps: float, w: int, h: int) -> np.ndarray:
    return next(iter(list(_frames({"path": path, "start": at, "frames": 1}, fps, w, h))))


def spots(extents: list[tuple[float, float]], plain: bool) -> tuple[float, list[float]]:
    """How far the picture slides, and where the middle of each person goes; those out of it are left out."""
    centre = extents[0][0]
    slide = float(np.clip(0.5 - centre, -SLIDE, SLIDE)) if plain else 0.0
    step = APART * float(np.median([w for _, w in extents]))
    at = [centre + slide + k * step for k in PLACES[: len(extents)]]
    return slide, [x for x in at if INSIDE <= x <= 1 - INSIDE]


def clones(request: dict[str, Any]) -> dict[str, Any]:
    """`{path, shots: [{in, after}], frames, fps, out?}` -> how many people fit, and their film in `out`.

    `in`: second of the file each one starts at, on picture `after` of the film (0 for the first). Without `out`, only looks
    whether the shot is fit for it. `men` is 0 when it is not.
    """
    import cv2

    path, fps = request["path"], float(request["fps"])
    w, h = (_even(v) for v in _probe_size(path))
    shots = request["shots"][: len(PLACES)]
    starts = [_first(path, float(s["in"]), fps, w, h) for s in shots]
    small = [without_specks(silhouette(f)) for f in starts]
    if not all(_stands(a) for a in small):
        return {"men": 0}
    edge = max(2, int(SLIDE * w))
    grey = cv2.cvtColor(starts[0], cv2.COLOR_BGR2GRAY).astype(np.float32)
    top = grey[: int(0.8 * h)]
    plain = max(float(top[:, :edge].std(1).mean()), float(top[:, -edge:].std(1).mean())) < PLAIN
    slide, at = spots([_extent(a) for a in small], plain)
    # Those in the way of a straight cut, at their start or at their end, and all after them, are left out.
    last = [float(s["in"]) + (int(request["frames"]) - int(s["after"]) - 1) / fps for s in shots]
    men = len(at)
    for k in range(1, len(at)):
        end = without_specks(silhouette(_first(path, last[k], fps, w, h)))
        if not all(_whole(a, at[k] - _extent(small[k])[0]) for a in (small[k], end)):
            men = k
            break
    if men < 2 or "out" not in request:
        return {"men": men if men >= 2 else 0}

    out = Path(request["out"])
    out.parent.mkdir(parents=True, exist_ok=True)
    part = out.with_name(f"{out.stem}.part{out.suffix}")
    frames = int(request["frames"])
    move = lambda k: np.float32([[1, 0, round((at[k] - _extent(small[k])[0]) * w)], [0, 1, 0]])
    moves = [np.float32([[1, 0, round(slide * w)], [0, 1, 0]]), *(move(k) for k in range(1, men))]
    films = []
    for s in shots[:men]:
        after = int(s["after"])
        span = {"path": path, "start": float(s["in"]), "frames": frames - after}
        films.append((after, _frames(span, fps, w, h)))
    before: list[tuple[np.ndarray, np.ndarray] | None] = [None] * men
    # The furthest behind, the first one in front.
    order = sorted(range(1, men), key=lambda k: -abs(PLACES[k]))
    encoder = subprocess.Popen(
        [
            os.environ.get("CUTKILLER_FFMPEG", "ffmpeg"),
            *["-v", "error", "-nostdin", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}"],
            *["-framerate", str(fps), "-i", "-", "-c:v", "libx264", "-crf", "12", "-preset", "fast"],
            *["-pix_fmt", "yuv420p", "-y", str(part)],
        ],
        stdin=subprocess.PIPE,
    )

    def cut(k: int, frame: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """Person `k` where they stand: their picture and their silhouette."""
        alpha = without_specks(silhouette(frame))
        light = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255
        g = cv2.resize(light, alpha.shape[::-1], interpolation=cv2.INTER_AREA)
        if (last := before[k]) is not None:
            alpha = steadied(alpha, last[0], g, last[1])
        before[k] = (alpha, g)
        # The faint rim still holds some of the background: a little tighter.
        whole = np.clip((on_edges(alpha, light) - 0.08) / 0.84, 0, 1).astype(np.float32)
        return (
            cv2.warpAffine(frame, moves[k], (w, h)).astype(np.float32),
            cv2.warpAffine(whole, moves[k], (w, h))[..., None],
        )

    try:
        for n in range(frames):
            shown = {k: next(film) for k, (after, film) in enumerate(films) if n >= after}
            slid = cv2.warpAffine(shown[0], moves[0], (w, h), borderMode=cv2.BORDER_REFLECT)
            image = slid.astype(np.float32)
            for k in [*(k for k in order if k in shown), 0]:
                if len(shown) == 1:
                    break
                picture, alpha = cut(k, shown[k])
                image = image * (1 - alpha) + picture * alpha
            encoder.stdin.write(np.clip(image + 0.5, 0, 255).astype(np.uint8).tobytes())
        encoder.stdin.close()
        if encoder.wait() != 0:
            raise RuntimeError("écriture du clonage impossible")
    except BaseException:
        encoder.kill()
        encoder.wait()
        part.unlink(missing_ok=True)
        raise
    finally:
        for _, film in films:
            film.close()
    part.replace(out)
    return {"men": men, "width": w, "height": h}
