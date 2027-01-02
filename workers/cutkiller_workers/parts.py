"""Les objets d'un plan, un par un : ils s'allument en blanc, arrivent seuls, rétrécissent à leur place, ou laissent leur pose.

Chaque objet est montré par un point, et SAM 2.1 (celui de `thing.py`) le détoure et le suit.
`points` suit seulement des points, pour accrocher quelque chose dessus.
"""

from __future__ import annotations

import os
import subprocess
from pathlib import Path
from typing import Any

import numpy as np

from .matte import _even, _frames
from .sky import _clean
from .subjects import _probe_size
from .thing import _alpha, _box, _cover, _masks

# White taken by the light, and how much of the object's own relief stays seen in it.
WHITE, RELIEF = np.float32([255, 253, 250]), 0.12
# What an outline shares with the one before it, at least; and for how many pictures an old one may serve.
HELD, STALE = 0.4, 3


def _near(frame: np.ndarray, crop: tuple[int, int, int, int], point, box=None) -> np.ndarray:
    """Les contours lus dans un morceau de l'image, où un petit objet est vu en grand, remis à leur place."""
    import cv2

    x0, y0, x1, y1 = crop
    h, w = frame.shape[:2]
    cw, ch = x1 - x0, y1 - y0
    into = lambda x, y: ((x * w - x0) / cw, (y * h - y0) / ch)
    inner = (*into(*box[:2]), *into(*box[2:])) if box is not None else None
    masks = _masks(np.ascontiguousarray(frame[y0:y1, x0:x1]), [into(*point)], inner)
    out = np.full((len(masks), h // 2, w // 2), -20, np.float32)
    hx0, hy0, hx1, hy1 = x0 // 2, y0 // 2, x1 // 2, y1 // 2
    for k, m in enumerate(masks):
        out[k, hy0:hy1, hx0:hx1] = cv2.resize(m, (hx1 - hx0, hy1 - hy0), interpolation=cv2.INTER_CUBIC)
    return out


def _around(cx: float, cy: float, side: float, w: int, h: int) -> tuple[int, int, int, int]:
    """Un carré autour d'un endroit (pixels), gardé dans l'image."""
    side = int(min(max(side, 64), w, h))
    x0, y0 = (int(np.clip(c - side / 2, 0, v - side)) // 2 * 2 for c, v in ((cx, w), (cy, h)))
    return x0, y0, x0 + side // 2 * 2, y0 + side // 2 * 2


def outline(frame: np.ndarray, part: dict[str, Any]) -> np.ndarray:
    """Le contour (logits) de ce qui est au point `at` : la plus nette des lectures, ou la `pick`-ième (0 petite, 2 grande)."""
    h, w = frame.shape[:2]
    x, y = part["at"]
    near = float(part.get("near", 1))
    crop = _around(x * w, y * h, near * w, w, h) if near < 1 else (0, 0, w, h)
    masks = sorted(_near(frame, crop, (x, y), part.get("box")), key=lambda m: (m > 0).sum())
    if len(masks) > 1 and part.get("pick") is not None:
        return masks[int(part["pick"])]
    firm = [(m > 2).sum() / max(1, (m > -2).sum()) for m in masks]
    return masks[int(np.argmax(firm))]


def following(frame: np.ndarray, before: np.ndarray) -> np.ndarray | None:
    """Le même objet sur l'image d'après, regardé de près ; rien s'il ne s'y retrouve pas."""
    import cv2

    h, w = frame.shape[:2]
    deep = cv2.distanceTransform((before > 0).astype(np.uint8), cv2.DIST_L2, 5)
    y, x = np.unravel_index(deep.argmax(), deep.shape)
    box = _box(before)
    side = 1.8 * max((box[2] - box[0]) * w, (box[3] - box[1]) * h)
    crop = _around((box[0] + box[2]) / 2 * w, (box[1] + box[3]) / 2 * h, side, w, h)
    # Too large to be seen from closer: the whole picture.
    if side > min(w, h):
        crop = (0, 0, w, h)
    point = ((x + 0.5) / before.shape[1], (y + 0.5) / before.shape[0])
    same = lambda m: np.logical_and(m > 0, before > 0).sum() / max(1, np.logical_or(m > 0, before > 0).sum())
    mask = _near(frame, crop, point, box)[0]
    if same(mask) < HELD:
        # A thin thing is read better without the box it is in.
        mask = max(_near(frame, crop, point), key=same)
    return mask if same(mask) >= HELD else None


def lit(own: np.ndarray, white: float) -> np.ndarray:
    """L'objet plus ou moins blanc, son relief à peine visible dans le blanc."""
    if white <= 0:
        return own
    grey = own.mean(axis=2, keepdims=True) / 255
    return own * (1 - white) + white * WHITE * (1 - RELIEF + RELIEF * grey)


def whiteness(part: dict[str, Any], since: int) -> float:
    """1 pendant `white` images, puis retombe en `fade` images."""
    white, fade = int(part.get("white", 0)), int(part.get("fade", 0))
    if since < white:
        return 1.0
    return max(0.0, 1 - (since - white + 1) / (fade + 1)) if fade else 0.0


def size(part: dict[str, Any], since: int) -> float:
    """De `scale` fois sa taille à la sienne en `settle` images, vite puis doucement."""
    big, settle = float(part.get("scale", 1)), int(part.get("settle", 0))
    if big == 1 or since >= settle:
        return 1.0
    return 1 + (big - 1) * (1 - since / settle) ** 3


def cut(take: np.ndarray, mask: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """L'objet sans la couleur de ce qui était derrière lui, et sa découpe : seul son coin d'image est travaillé."""
    h, w = take.shape[:2]
    if not (mask > -1).any():
        return take.astype(np.float32), np.zeros((h, w), np.float32)
    x0, y0, x1, y1 = _box(mask, 0.02)
    # On whole pixels of the outline, so that both are cut at the same place.
    sy, sx = h / mask.shape[0], w / mask.shape[1]
    mx0, my0, mx1, my1 = (
        int(v) for v in (x0 * w / sx, y0 * h / sy, np.ceil(x1 * w / sx), np.ceil(y1 * h / sy))
    )
    px0, py0, px1, py1 = round(mx0 * sx), round(my0 * sy), round(mx1 * sx), round(my1 * sy)
    piece = np.ascontiguousarray(take[py0:py1, px0:px1])
    a = np.zeros((h, w), np.float32)
    a[py0:py1, px0:px1] = _alpha(mask[my0:my1, mx0:mx1], piece)
    own = take.astype(np.float32)
    own[py0:py1, px0:px1] = _clean(piece.astype(np.float32), 1 - a[py0:py1, px0:px1], max(2, h // 270))
    return own, a


def _grown(image: np.ndarray, k: float, cx: float, cy: float) -> np.ndarray:
    import cv2

    h, w = image.shape[:2]
    # Towards the middle of the frame while it is large, on its own place at the end.
    m = np.float32(
        [[k, 0, cx - k * cx + (1 - 1 / k) * (w / 2 - cx)], [0, k, cy - k * cy + (1 - 1 / k) * (h / 2 - cy)]]
    )
    return cv2.warpAffine(image, m, (w, h), flags=cv2.INTER_CUBIC)


def _writer(out: Path, fps: float, w: int, h: int) -> subprocess.Popen:
    return subprocess.Popen(
        [
            os.environ.get("CUTKILLER_FFMPEG", "ffmpeg"),
            *["-v", "error", "-nostdin", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}"],
            *["-framerate", str(fps), "-i", "-", "-c:v", "libx264", "-crf", "12", "-preset", "fast"],
            *["-pix_fmt", "yuv420p", "-y", str(out)],
        ],
        stdin=subprocess.PIPE,
    )


def parts(request: dict[str, Any]) -> dict[str, Any]:
    """`{path, in, frames, fps, size: [w, h], parts, under?: {path, in}, whole?, dim?, out}` -> le film dans `out`.

    `under` : le plan d'avant, vu jusqu'à l'image `whole`, les objets posés dessus. Sans lui, ils restent dans leur plan.
    Chaque objet : `{at: [x, y], from, to, near?, box?, pick?, white?, fade?, scale?, settle?, keep?, wait?}`, où `at` est
    sa place à l'image `from` et `near` la part de l'image à regarder autour (un petit objet s'y lit mieux).
    `keep` : la pose de l'image `from` reste, immobile, jusqu'à `to` ; `wait` : elle ne se voit qu'après tant d'images.
    `dim` : ce qui reste de lumière autour des objets tant qu'il y en a un d'allumé (1 : rien ne change).
    """
    fps, count = float(request["fps"]), int(request["frames"])
    w, h = (_even(v) for v in request["size"])
    asked = request["parts"]
    under, whole = request.get("under"), int(request.get("whole", 0))
    dim = float(request.get("dim", 1))
    if under and not 0 < whole <= count:
        raise ValueError("« whole » dit à quelle image le plan entier arrive")
    for p in asked:
        if not 0 <= int(p["from"]) < int(p["to"]) <= count:
            raise ValueError("chaque objet a son « from » puis son « to », dans le passage")
    takes = _cover(request["path"], float(request["in"]), count, fps, w, h, float(request.get("centre", 0.5)))
    below = _cover(under["path"], float(under["in"]), whole, fps, w, h) if under else None

    out = Path(request["out"])
    out.parent.mkdir(parents=True, exist_ok=True)
    part = out.with_name(f"{out.stem}.part{out.suffix}")
    encoder = _writer(part, fps, w, h)
    held: dict[int, np.ndarray] = {}
    lost: dict[int, int] = {}
    kept: dict[int, tuple[np.ndarray, np.ndarray]] = {}
    seen = []
    try:
        for n in range(count):
            take = np.ascontiguousarray(next(takes))
            image = (next(below) if below and n < whole else take).astype(np.float32)
            now = [(k, p) for k, p in enumerate(asked) if int(p["from"]) <= n < int(p["to"])]
            layers = []
            for k, p in now:
                since = n - int(p["from"])
                if k in kept:
                    own, a = kept[k]
                else:
                    fresh = outline(take, p) if k not in held else following(take, held[k])
                    lost[k] = 0 if fresh is not None else lost.get(k, 0) + 1
                    if lost[k] > STALE:
                        raise ValueError(
                            f"l'objet {k + 1} se perd à l'image {n} : le montrer sur moins d'images"
                        )
                    held[k] = held[k] if fresh is None else fresh
                    own, a = cut(take, held[k])
                    if since == 0:
                        seen.append(round(float((held[k] > 0).mean()), 4))
                    if p.get("keep"):
                        kept[k] = own, a
                # Its pose is taken now, and seen later.
                since -= int(p.get("wait", 0))
                if since < 0:
                    continue
                shade = whiteness(p, since)
                grown = size(p, since)
                if grown != 1:
                    ys, xs = np.nonzero(a > 0.5)
                    cx, cy = float(xs.mean()), float(ys.mean())
                    own, a = _grown(own, grown, cx, cy), np.clip(_grown(a, grown, cx, cy), 0, 1)
                layers.append((lit(own, shade), a, shade))
            light = max((s for *_, s in layers), default=0)
            if dim < 1 and light > 0:
                image = image * (1 - light * (1 - dim))
            for own, a, _ in layers:
                image = own * a[..., None] + image * (1 - a[..., None])
            encoder.stdin.write(np.clip(image + 0.5, 0, 255).astype(np.uint8).tobytes())
        next(takes, None)
        if below:
            next(below, None)
        encoder.stdin.close()
        if encoder.wait() != 0:
            raise RuntimeError("écriture du plan impossible")
    except BaseException:
        encoder.kill()
        encoder.wait()
        part.unlink(missing_ok=True)
        raise
    finally:
        takes.close()
        if below:
            below.close()
    part.replace(out)
    return {"width": w, "height": h, "shares": seen}


def _spread(before: np.ndarray, after: np.ndarray) -> float:
    """De combien ces points se sont écartés les uns des autres : ce qui s'éloigne rapetisse."""
    gap = lambda q: np.linalg.norm(q[:, None] - q[None], axis=2)[np.triu_indices(len(q), 1)]
    was, now = gap(before.reshape(-1, 2)), gap(after.reshape(-1, 2))
    far = was > 3
    return float(np.clip(np.median(now[far] / was[far]), 0.9, 1.1)) if far.sum() >= 3 else 1.0


def points(request: dict[str, Any]) -> dict[str, Any]:
    """`{path, in, frames, fps, at?: [[x, y], ...], find?, reach?}` -> `{paths, sizes, from, held}`.

    Un point est suivi avec ce qui l'entoure (`reach`, part de l'image) ; `sizes` : sa taille à chaque image (1 au
    départ) ; `held` : la part des images où il est resté tenu (0 à 1). `find` : autant de points trouvés tout seuls,
    remplacés par d'autres quand ils se perdent ; `from` : l'image où chacun commence.
    """
    import cv2

    fps, count = float(request["fps"]), int(request["frames"])
    pw, ph = _probe_size(request["path"])
    w, h = 960, _even(960 * ph / pw)
    reach = float(request.get("reach", 0.035)) * w
    find = int(request.get("find", 0))

    def born(x: float, y: float, n: int, found: bool) -> dict[str, Any]:
        at = np.float32([x, y])
        return {"at": at, "path": [at], "size": 1.0, "sizes": [1.0], "from": n, "held": 0, "found": found}

    all_ = [born(x * w, y * h, 0, False) for x, y in request.get("at", [])]
    live = list(all_)
    before = None
    lk = {"winSize": (25, 25), "maxLevel": 4}

    def step(grey: np.ndarray, feats: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        there, ok, _ = cv2.calcOpticalFlowPyrLK(before, grey, feats, None, **lk)
        back, ok2, _ = cv2.calcOpticalFlowPyrLK(grey, before, there, None, **lk)
        return there, (ok & ok2).ravel().astype(bool) & (np.linalg.norm(back - feats, axis=2).ravel() < 1)

    for n, f in enumerate(
        _frames({"path": request["path"], "start": float(request["in"]), "frames": count}, fps, w, h)
    ):
        grey = cv2.cvtColor(f, cv2.COLOR_BGR2GRAY)
        for one in list(live) if before is not None else []:
            p = one["at"]
            if one["found"]:
                there, fine = step(grey, p.reshape(1, 1, 2))
                q = there.ravel()
                if not fine[0] or not (0 < q[0] < w and 0 < q[1] < h):
                    live = [o for o in live if o is not one]
                    continue
                one["at"] = q
            else:
                mask = np.zeros_like(before)
                cv2.circle(mask, (int(p[0]), int(p[1])), max(6, int(reach * one["size"])), 255, -1)
                feats = cv2.goodFeaturesToTrack(before, 40, 0.01, 4, mask=mask)
                if feats is not None:
                    there, fine = step(grey, feats)
                    if fine.sum() >= 3:
                        one["at"] = p + np.median((there - feats)[fine], axis=0).ravel()
                        one["size"] *= _spread(feats[fine], there[fine])
                        one["held"] += 1
            one["path"].append(one["at"])
            one["sizes"].append(one["size"])
        # As many as asked, never two on the same thing.
        if find and n % 3 == 0 and (free := find - sum(o["found"] for o in live)) > 0:
            mask = np.full_like(grey, 255)
            for one in live:
                cv2.circle(mask, tuple(int(v) for v in one["at"]), int(0.07 * w), 0, -1)
            new = cv2.goodFeaturesToTrack(grey, free, 0.02, int(0.07 * w), mask=mask)
            for x, y in [] if new is None else new.reshape(-1, 2):
                one = born(x, y, n, True)
                all_.append(one)
                live.append(one)
        before = grey
    # A point lost at once is noise.
    kept = [o for o in all_ if not o["found"] or len(o["path"]) >= 4]
    share = lambda o: 1.0 if o["found"] else o["held"] / max(1, len(o["path"]) - 1)
    return {
        "paths": [[[round(float(x / w), 5), round(float(y / h), 5)] for x, y in o["path"]] for o in kept],
        "sizes": [[round(v, 4) for v in o["sizes"]] for o in kept],
        "from": [o["from"] for o in kept],
        "held": [round(share(o), 3) for o in kept],
    }
