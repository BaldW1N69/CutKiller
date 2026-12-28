"""Un autre ciel derrière un plan, et ses personnes qui arrivent l'une après l'autre.

Un petit U-2-Net (MIT) dit où est le ciel ; un filtre guidé cale son bord sur les crêtes. Le ciel
donné suit les mouvements de la caméra et prête sa lumière au sol. La personne la plus proche arrive
avec le sol ; les autres, debout devant le ciel, peuvent manquer : c'est le ciel qu'on voit à leur place.
"""

from __future__ import annotations

import hashlib
import os
import subprocess
from functools import cache
from pathlib import Path
from typing import Any

import numpy as np

from .matte import _even, _frames, on_edges, steadied
from .subjects import _probe_size

REPO = "JianyuanWang/skyseg"
REVISION = "3ba8c6df1d9ba9ff26f637c7ba9568ac11a9aa7f"
SHA256 = "ab9c34c64c3d821220a2886a4a06da4642ffa14d5b30e8d5339056a089aa1d39"
SIZE = 320
# What a shot shows: as filmed; everyone under the other sky; the nearest person alone; the other sky alone.
SHOWS = ("own", "all", "first", "sky")
# How much of the light of the other sky falls on the ground, and how far it may go.
LIGHT, LIT = 0.55, (0.3, 1.25)
# The other sky is a little larger than the picture: it follows the camera without showing its edge.
ROOM = 1.12
CLOSEST = 1.7
# People looked for this many times a second. Around a box: the bag, the stick, the hat.
LOOKS = 5
AROUND = 0.35
# Someone far away is looked for in parts of the picture, this share of it each.
CLOSER = 0.55
# Ground smaller than this share of the picture, alone in the sky, is a cloud.
SPECK = 0.002
# People this small (share of the picture) are cut out by their light.
FAR = 0.01


@cache
def _session():
    import onnxruntime
    from huggingface_hub import hf_hub_download

    path = hf_hub_download(REPO, "skyseg.onnx", revision=REVISION)
    digest = hashlib.sha256(Path(path).read_bytes()).hexdigest()
    if digest != SHA256:
        raise RuntimeError(f"modèle du ciel corrompu (sha256 {digest})")
    return onnxruntime.InferenceSession(path, providers=["CPUExecutionProvider"])


def sky_of(frame: np.ndarray) -> np.ndarray:
    """Le ciel vu par le modèle (0 à 1), à sa résolution."""
    import cv2

    x = cv2.resize(frame, (SIZE, SIZE), interpolation=cv2.INTER_AREA)[:, :, ::-1].astype(np.float32) / 255
    x = (x - np.float32([0.485, 0.456, 0.406])) / np.float32([0.229, 0.224, 0.225])
    session = _session()
    y = session.run(None, {session.get_inputs()[0].name: x.transpose(2, 0, 1)[None]})[0]
    return np.clip(y.reshape(SIZE, SIZE), 0, 1)


def people_of(frames: list[np.ndarray]) -> list[list[tuple[float, float, float, float]]]:
    """Les personnes de chaque image : gauche, haut, droite, bas (parts de l'image)."""
    import cv2

    from .follow import SIZE as SEEN
    from .follow import _detect

    fit = lambda f: cv2.resize(f, (SEEN, SEEN), interpolation=cv2.INTER_AREA)[:, :, ::-1]
    h, w = frames[0].shape[:2]
    places = [(0.0, 0.0, 1.0), *((x, y, CLOSER) for y in (0, 1 - CLOSER) for x in (0, 1 - CLOSER))]
    parts = [
        fit(f[round(y * h) : round((y + k) * h), round(x * w) : round((x + k) * w)])
        for f in frames
        for x, y, k in places
    ]
    _, found = _detect(np.stack(parts))
    out = []
    for n in range(len(frames)):
        here: list[tuple[float, float, float, float]] = []
        for (left, top, k), boxes in zip(places, found[n * len(places) :], strict=False):
            for _, x, y, bw, bh in sorted(boxes, reverse=True):
                box = (
                    left + k * (x - bw / 2),
                    top + k * (y - bh / 2),
                    left + k * (x + bw / 2),
                    top + k * (y + bh / 2),
                )
                # Seen closer, someone cut by the part looked at is known from the whole picture.
                cut = k < 1 and min(x - bw / 2, y - bh / 2, 1 - x - bw / 2, 1 - y - bh / 2) < 0.01
                if not cut and all(_shared(box, b) < 0.5 for b in here):
                    here.append(box)
        out.append(here)
    return out


def _shared(a: tuple[float, float, float, float], b: tuple[float, float, float, float]) -> float:
    """Part of the smaller of two boxes that the other covers."""
    w, h = min(a[2], b[2]) - max(a[0], b[0]), min(a[3], b[3]) - max(a[1], b[1])
    return max(0.0, w) * max(0.0, h) / max(1e-9, min(_area(a), _area(b)))


def _area(b: tuple[float, float, float, float]) -> float:
    return (b[2] - b[0]) * (b[3] - b[1])


def ridge(sky: np.ndarray, box: tuple[int, int, int, int]) -> np.ndarray | None:
    """La ligne du sol sous quelqu'un, d'après ce qu'elle est à sa gauche et à sa droite ; None : pas devant le ciel."""
    w = sky.shape[1]
    left, top, right, _ = box
    clear = sky > 0.5

    def ground(column: int) -> int | None:
        rows = np.flatnonzero(clear[:, column])
        return int(rows[-1]) + 1 if len(rows) else None

    a, b = ground(max(0, left)), ground(min(w - 1, right - 1))
    if a is None or b is None or left < 0 or right > w or min(a, b) <= top:
        return None
    return np.linspace(a, b, right - left)


def without(sky: np.ndarray, boxes: list[tuple[float, float, float, float]]) -> tuple[np.ndarray, int]:
    """Le ciel comme si ces personnes n'étaient pas là, et combien ont pu être ôtées."""
    h, w = sky.shape
    out, gone = sky.copy(), 0
    for x0, y0, x1, y1 in boxes:
        pad = AROUND * (x1 - x0)
        box = (round((x0 - pad) * w), round((y0 - 0.1 * (y1 - y0)) * h), round((x1 + pad) * w), round(y1 * h))
        line = ridge(sky, box)
        # Their feet may be under the line, not their body: there, nothing is known of what they hide.
        if line is None or box[3] - line.mean() > 0.4 * (box[3] - box[1]):
            continue
        rows = np.arange(h)[:, None]
        above = np.clip(line[None] - rows, 0, 1) * (rows >= max(0, box[1]))
        out[:, box[0] : box[2]] = np.maximum(out[:, box[0] : box[2]], above)
        gone += 1
    return out, gone


def whole(sky: np.ndarray) -> np.ndarray:
    """Sans les bouts de nuage pris pour du sol : ce qui flotte dans le ciel est du ciel."""
    import cv2

    count, labels, stats, _ = cv2.connectedComponentsWithStats((sky < 0.7).astype(np.uint8), connectivity=8)
    small = 1 + np.flatnonzero(stats[1:, cv2.CC_STAT_AREA] < SPECK * sky.size) if count > 2 else []
    return np.where(np.isin(labels, small), 1, sky).astype(np.float32) if len(small) else sky


def firm(sky: np.ndarray, grey: np.ndarray, boxes: list[tuple[float, float, float, float]]) -> np.ndarray:
    """Quelqu'un au loin est trop fin pour le modèle : plus sombre que le ciel autour, il est là pour de bon."""
    h, w = sky.shape
    out = sky.copy()
    for x0, y0, x1, y1 in boxes:
        pad = AROUND * (x1 - x0)
        box = (round((x0 - pad) * w), round((y0 - 0.1 * (y1 - y0)) * h), round((x1 + pad) * w), round(y1 * h))
        line = ridge(sky, box)
        if line is None:
            continue
        top = max(0, box[1])
        part = (slice(top, max(top + 1, int(line.max()))), slice(box[0], box[2]))
        light = float(np.percentile(grey[part], 80))
        out[part] = np.minimum(
            out[part], 1 - np.clip((light - grey[part]) / max(0.3 * light, 0.05) - 0.2, 0, 1)
        )
    return out


def split(boxes: list[tuple[float, float, float, float]]) -> list[tuple[float, float, float, float]]:
    """Tous sauf la personne la plus proche : elle arrive avec le sol."""
    return sorted(boxes, key=_area)[:-1]


def look(request: dict[str, Any]) -> dict[str, Any]:
    """Ce que vaut un plan : part de ciel, part de bord incertain, personnes qui peuvent arriver l'une après l'autre."""
    w, h = (_even(v) for v in _probe_size(request["path"]))
    lasts = int(request["frames"]) / float(request["fps"])
    covers, doubts, people = [], [], []
    for k in range(3):
        at = float(request["in"]) + k * lasts / 2.2
        span = {"path": request["path"], "start": at, "frames": 1}
        frame = next(iter(list(_frames(span, float(request["fps"]), w, h))))
        sky = sky_of(frame)
        covers.append(float((sky > 0.5).mean()))
        doubts.append(float(((sky > 0.1) & (sky < 0.9)).mean()))
        boxes = people_of([frame])[0]
        people.append(without(sky, split(boxes))[1] + 1 if boxes else 0)
    return {
        "cover": round(min(covers), 4),
        "most": round(max(covers), 4),
        "doubt": round(max(doubts), 4),
        "people": int(np.median(people)),
    }


def _shift(before: np.ndarray, now: np.ndarray) -> np.ndarray:
    """De combien la caméra a fait glisser l'image, en pixels de l'image donnée."""
    import cv2

    points = cv2.goodFeaturesToTrack(before, 200, 0.01, 8)
    if points is None or len(points) < 12:
        return np.zeros(2)
    moved, ok, _ = cv2.calcOpticalFlowPyrLK(before, now, points, None)
    good = ok.ravel() == 1
    return np.median((moved - points).reshape(-1, 2)[good], axis=0) if good.sum() >= 12 else np.zeros(2)


def _clean(frame: np.ndarray, sky: np.ndarray, r: int) -> np.ndarray:
    """Le sol sans l'ancien ciel dans ses bords : leur couleur est celle du sol juste à côté."""
    import cv2

    solid = (sky < 0.04).astype(np.float32)
    blur = lambda z: cv2.GaussianBlur(z, (0, 0), r)
    near = blur(solid)
    spread = blur(frame * solid[..., None]) / np.maximum(near, 1e-3)[..., None]
    edge = (np.clip(sky / 0.25, 0, 1) * (near > 0.02))[..., None]
    return frame * (1 - edge) + spread * edge


def sky(request: dict[str, Any]) -> dict[str, Any]:
    """`{path, in, frames, fps, sky: {path, in}, states: [{after, show}], out?}` -> le film du passage dans `out`.

    `states` : ce qu'on voit à partir de l'image `after`. Sans `out` : ce que vaut le plan (voir `look`).
    """
    import cv2

    if "out" not in request:
        return look(request)
    fps, count = float(request["fps"]), int(request["frames"])
    states = request["states"]
    if any(s["show"] not in SHOWS for s in states):
        raise ValueError(f"« show » : {', '.join(SHOWS)}")
    w, h = (_even(v) for v in _probe_size(request["path"]))
    span = {"path": request["path"], "start": float(request["in"]), "frames": count}
    own = [f.copy() for f in _frames(span, fps, w, h)] if count * w * h * 3 < 2.5e9 else None
    if own is None:
        raise ValueError("passage trop long")

    # The sky of the take, picture by picture, and where the camera went.
    mattes, lows, at = [], [], [np.zeros(2)]
    before = None
    small = (w // 3, h // 3)
    for frame in own:
        grey = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        g = cv2.resize(grey, (SIZE, SIZE), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
        track = cv2.resize(grey, small, interpolation=cv2.INTER_AREA)
        low = sky_of(frame)
        if before is not None:
            low = steadied(low, before[0], g, before[1])
            at.append(at[-1] + 3 * _shift(before[2], track))
        before = (low, g, track)
        lows.append(low)
        mattes.append(whole(on_edges(low, grey.astype(np.float32) / 255).astype(np.float32)))
    path = np.array(at) - np.mean(at, axis=0)

    # Everyone but the nearest, where they stand while they are missing: seen best there, then carried by the camera.
    ends = [*(int(s["after"]) for s in states[1:]), count]
    missing = [(int(s["after"]), e) for s, e in zip(states, ends, strict=True) if s["show"] == "first"]
    apart, seen = [], 0
    if missing:
        middle = sum(missing[0]) / 2
        looks = list(range(0, count, max(1, round(fps / LOOKS))))
        found = [split(b) for b in people_of([own[n] for n in looks])]
        best = max(range(len(found)), key=lambda k: (len(found[k]), -abs(looks[k] - middle)))
        apart, seen = found[best], looks[best]

    def others(n: int) -> list[tuple[float, float, float, float]]:
        dx, dy = (at[n] - at[seen]) / (w, h)
        return [(a + dx, b + dy, c + dx, d + dy) for a, b, c, d in apart]

    # The other sky covers the picture down to the lowest point where the take shows some.
    other = request["sky"]
    ow, oh = _probe_size(other["path"])
    scale = max(w / ow, h / oh) * ROOM
    probe = next(
        iter(
            list(
                _frames(
                    {"path": other["path"], "start": float(other["in"]), "frames": 1},
                    fps,
                    _even(ow),
                    _even(oh),
                )
            )
        )
    )
    rows = (sky_of(probe) > 0.5).mean(1) > 0.9
    horizon = (np.argmin(rows) if not rows.all() else SIZE) / SIZE
    need = max(
        float(np.percentile(np.flatnonzero((m > 0.5).any(1)), 99)) if (m > 0.5).any() else 0 for m in mattes
    )
    if horizon > 0.2:
        scale = min(scale * CLOSEST, max(scale, 1.03 * need / (horizon * oh)))
    sw, sh = _even(ow * scale), _even(oh * scale)
    spare = np.array([sw - w, sh - h], dtype=np.float64)
    # High enough to hide its own ground, and no higher.
    top = float(np.clip(horizon * sh - 1.03 * need, 0, spare[1] / 2)) if horizon > 0.2 else spare[1] / 2
    base = np.array([spare[0] / 2, top])
    skies = _frames({"path": other["path"], "start": float(other["in"]), "frames": count}, fps, sw, sh)

    out = Path(request["out"])
    out.parent.mkdir(parents=True, exist_ok=True)
    part = out.with_name(f"{out.stem}.part{out.suffix}")
    encoder = subprocess.Popen(
        [
            os.environ.get("CUTKILLER_FFMPEG", "ffmpeg"),
            *["-v", "error", "-nostdin", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}"],
            *["-framerate", str(fps), "-i", "-", "-c:v", "libx264", "-crf", "12", "-preset", "fast"],
            *["-pix_fmt", "yuv420p", "-y", str(part)],
        ],
        stdin=subprocess.PIPE,
    )
    gain = None
    try:
        for n, back in enumerate(skies):
            show = [s["show"] for s in states if int(s["after"]) <= n][-1]
            x, y = np.clip(base - path[n], 0, spare).round().astype(int)
            behind = back[y : y + h, x : x + w].astype(np.float32)
            if gain is None:
                old, new = mattes[0] > 0.9, behind[mattes[0] > 0.5]
                ratio = new.mean(0) / np.maximum(own[0][old].mean(0), 1) if old.any() else np.ones(3)
                gain = np.clip(ratio**LIGHT, *LIT).astype(np.float32)
            if show == "own":
                image = own[n].astype(np.float32)
            elif show == "sky":
                image = behind
            else:
                alpha = mattes[n]
                ground = _clean(own[n].astype(np.float32), alpha, max(2, h // 270)) * gain
                if show == "first":
                    alpha, _ = without(alpha, others(n))
                elif far := [b for b in others(n) if _area(b) < FAR]:
                    grey = cv2.cvtColor(own[n], cv2.COLOR_BGR2GRAY).astype(np.float32) / 255
                    alpha = firm(alpha, grey, far)
                a = np.clip((alpha - 0.05) / 0.8, 0, 1)[..., None]
                image = ground * (1 - a) + behind * a
            encoder.stdin.write(np.clip(image + 0.5, 0, 255).astype(np.uint8).tobytes())
        encoder.stdin.close()
        if encoder.wait() != 0:
            raise RuntimeError("écriture du ciel impossible")
    except BaseException:
        encoder.kill()
        encoder.wait()
        part.unlink(missing_ok=True)
        raise
    finally:
        skies.close()
    part.replace(out)
    return {
        "width": w,
        "height": h,
        "horizon": round(float(horizon), 3),
        "scale": round(float(scale * oh / h), 3),
    }
