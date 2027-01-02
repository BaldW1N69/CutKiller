"""Faire bouger la caméra d'un plan fixe ou d'une photo : parallaxe, travelling, avancée, dolly zoom.

La profondeur de chaque point est estimée (Depth Anything V2 Small, Apache-2.0), puis
l'image est revue depuis une caméra qui se déplace : ce qui est près bouge plus que ce
qui est loin. Tous les mouvements sont un même calcul, avec un chemin différent.
"""

from __future__ import annotations

import subprocess
from functools import cache
from typing import Any

import numpy as np

from .audio import media_input
from .device import from_disk
from .joins import FPS, side

MODEL = "depth-anything/Depth-Anything-V2-Small-hf"
REVISION = "5426e4f0f36572d16453bbda7a8389317b1bef99"
# Side of what the model sees, a multiple of 14; pictures read each second.
SEEN = 392
READ_FPS = 8.0
MEAN = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)
# Nearness (1 / distance) of the farthest and of the nearest thing: the depth of the scene.
FAR, NEAR = 0.25, 1.0
# More would show what the lens never saw, or a picture enlarged past what it holds.
MOST_ZOOM = 1.16

# Where the camera goes, from the start to the end, in picture widths: sideways, up, forward.
# `hold`: what stays in place, "subject" or "far". `lens`: the zoom that keeps the subject its size.
MOVES: dict[str, dict[str, Any]] = {
    "parallax": {"from": (-0.035, 0, 0), "to": (0.035, 0, 0), "hold": "subject"},
    "travel-right": {"from": (-0.03, 0, 0), "to": (0.03, 0, 0), "hold": "far"},
    "travel-left": {"from": (0.03, 0, 0), "to": (-0.03, 0, 0), "hold": "far"},
    "crane-up": {"from": (0, 0.03, 0), "to": (0, -0.03, 0), "hold": "subject"},
    "push-in": {"from": (0, 0, 0), "to": (0, 0, 0.16), "hold": "far"},
    "pull-out": {"from": (0, 0, 0.16), "to": (0, 0, 0), "hold": "far"},
    "dolly-zoom": {"from": (0, 0, 0), "to": (0, 0, 0.3), "hold": "far", "lens": True},
}


@cache
def _model() -> Any:
    import torch
    from transformers import AutoModelForDepthEstimation

    def load(**where: Any) -> Any:
        return AutoModelForDepthEstimation.from_pretrained(MODEL, revision=REVISION, **where).eval()

    return torch, from_disk(load)


def nearness(rgb: np.ndarray) -> np.ndarray:
    """How near each point is, in the units of the model (above: nearer), small."""
    import cv2

    torch, model = _model()
    h, w = rgb.shape[:2]
    k = SEEN / min(h, w)
    size = (round(w * k / 14) * 14, round(h * k / 14) * 14)
    x = (cv2.resize(rgb, size, interpolation=cv2.INTER_AREA).astype(np.float32) / 255 - MEAN) / STD
    with torch.inference_mode():
        out = model(torch.from_numpy(x.transpose(2, 0, 1)[None])).predicted_depth[0]
    return out.numpy()


def aligned(maps: list[np.ndarray]) -> np.ndarray:
    """The same scale all along the shot, from FAR to NEAR: each picture is read on its own scale."""
    ref = np.median(np.stack(maps), 0)
    lo, hi = np.percentile(ref, [2, 98])
    out = []
    for m in maps:
        # Least squares on the half that agrees best: what moves does not set the scale, nor does
        # a sky, which is at nothing in every picture.
        x, y = m.ravel(), ref.ravel()
        solid = y > lo + 0.05 * (hi - lo)
        x, y = x[solid], y[solid]
        a, b = 1.0, 0.0
        keep = np.ones(x.size, bool)
        for _ in range(3):
            if keep.sum() < 50 or x[keep].std() < 1e-4:
                break
            a, b = np.polyfit(x[keep], y[keep], 1)
            off = np.abs(a * x + b - y)
            keep = off <= np.median(off)
        out.append(np.clip((a * m + b - lo) / max(hi - lo, 1e-6), 0, 1))
    return (FAR + (NEAR - FAR) * np.stack(out)).astype(np.float32)


def sloped(near: np.ndarray, reach: float) -> np.ndarray:
    """Around what is near, the depth goes down in a slope instead of a step.

    A step tears the picture: the same edge is read twice. In a slope gentle enough for a camera
    that goes this far (`reach`, in picture widths), what is near keeps its shape and the
    background beside it stretches."""
    import cv2

    fall = 0.5 / max(reach, 1e-6) / near.shape[1]
    cross, square = (cv2.getStructuringElement(k, (3, 3)) for k in (cv2.MORPH_CROSS, cv2.MORPH_RECT))
    out = near
    for i in range(int(np.ceil((NEAR - FAR) / fall))):
        out = np.maximum(out, cv2.dilate(out, square if i % 2 else cross) - fall * (1.2 if i % 2 else 1))
    return out


def eased(t: float, ramp: float = 0.25) -> float:
    """From 0 to 1 at a steady pace, with a soft start and a soft stop."""
    top = 1 / (1 - ramp)
    if t < ramp:
        return top * t * t / (2 * ramp)
    if t > 1 - ramp:
        return 1 - eased(1 - t, ramp)
    return top * (t - ramp / 2)


def view(
    near: np.ndarray, cam: tuple[float, float, float], held: float, lens: bool
) -> tuple[np.ndarray, np.ndarray]:
    """Where each point of the new picture is read in the old one, in picture widths from its centre."""
    h, w = near.shape
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    x, y = (x + 0.5) / w - 0.5, (y + 0.5 - h / 2) / w
    tx, ty, tz = cam
    focal = 1 - tz * held if lens else 1.0
    import cv2

    sx, sy = x.copy(), y.copy()
    for _ in range(6):
        # What is read there says how near it is, which says where to read: a few rounds settle it.
        n = cv2.remap(
            near,
            (sx + 0.5) * w - 0.5,
            sy * w + h / 2 - 0.5,
            cv2.INTER_LINEAR,
            borderMode=cv2.BORDER_REPLICATE,
        )
        grown = (1 - tz * n) / focal
        sx = x * grown + tx * (n - held)
        sy = y * grown + ty * (n - held)
    return sx, sy


def _path(move: str, t: float, amount: float) -> tuple[float, float, float]:
    a, b = np.array(MOVES[move]["from"], float), np.array(MOVES[move]["to"], float)
    return tuple(float(v) * amount for v in a + (b - a) * eased(t))  # type: ignore[return-value]


def _zoom(near: np.ndarray, move: str, held: float, amount: float) -> float:
    """How much closer to stay so that no edge of the picture is ever shown."""
    h, w = near.shape
    need = 1.0
    for t in (0, 0.5, 1):
        sx, sy = view(near, _path(move, t, amount), held, MOVES[move].get("lens", False))
        need = max(need, float(np.abs(sx).max() * 2), float(np.abs(sy).max() * 2 * w / h))
    return need


def _as_shown(path: str) -> tuple[int, int]:
    """Its size once turned upright: a phone writes its vertical films lying down."""
    import cv2

    one = subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-nostdin",
            *media_input(path),
            "-frames:v",
            "1",
            "-c:v",
            "bmp",
            "-f",
            "image2pipe",
            "-",
        ],
        capture_output=True,
        check=True,
    ).stdout
    h, w = cv2.imdecode(np.frombuffer(one, np.uint8), cv2.IMREAD_COLOR).shape[:2]
    return w, h


def camera(request: dict[str, Any]) -> dict[str, Any]:
    """`path` (film or photo), `move`, `amount` (1: as designed), `in`, `seconds`, `out`, `fps`, `size` (its own by default)."""
    import cv2

    path, out, move = request["path"], request["out"], request["move"]
    if move not in MOVES:
        raise ValueError(f"mouvement inconnu : {move} ({', '.join(MOVES)})")
    fps = float(request["fps"])
    n = max(2, round(request["seconds"] * fps))
    photo = bool(request.get("photo"))
    sw, sh = _as_shown(path)
    w, h = request.get("size") or (
        ((1920, 1080) if sw >= sh else (1080, 1920)) if photo else (sw // 2 * 2, sh // 2 * 2)
    )
    # Read at the size of the source, up to twice the picture: the zoom takes from what is there.
    k = min(max(w / sw, h / sh) * 2, 1.0) if min(sw / w, sh / h) > 1 else max(w / sw, h / sh)
    rw, rh = round(w * k / max(w / sw, h / sh) / 2) * 2, round(h * k / max(w / sw, h / sh) / 2) * 2
    fit = f"scale={rw}:{rh}:force_original_aspect_ratio=increase:flags=lanczos,crop={rw}:{rh}"
    where = [] if photo else ["-ss", f"{request.get('in', 0):.3f}"]
    source = ["ffmpeg", "-v", "error", "-nostdin", *where, *media_input(path)]
    size = rw * rh * 3

    def pictures(rate: float, count: int) -> Any:
        chain = fit if photo else f"fps={rate:g},{fit}"
        colour = "" if photo else ",scale=in_color_matrix=bt709"
        proc = subprocess.Popen(
            [*source, "-vf", f"{chain}{colour},format=rgb24", "-frames:v", str(1 if photo else count)]
            + ["-an", "-f", "rawvideo", "-"],
            stdout=subprocess.PIPE,
        )
        assert proc.stdout
        try:
            for _ in range(count):
                raw = proc.stdout.read(size)
                if len(raw) < size:
                    return
                yield np.frombuffer(raw, np.uint8).reshape(rh, rw, 3)
        finally:
            proc.stdout.close()
            proc.wait()

    rate = min(READ_FPS, fps)
    maps, seen = [], []
    for p in pictures(rate, 1 if photo else int(np.ceil(n / fps * rate)) + 1):
        maps.append(nearness(p))
        grey = cv2.resize(cv2.cvtColor(p, cv2.COLOR_RGB2GRAY), (320, round(320 * rh / rw / 2) * 2))
        seen.append(cv2.GaussianBlur(grey, (3, 3), 0))
    # `side` speaks in widths per second, at its own pace.
    own = side(seen)
    moving = float(np.hypot(*own["camera"])) * rate / FPS if len(seen) > 2 else 0.0
    if not maps:
        raise ValueError("aucune image lisible")
    depth = aligned(maps)
    small = (min(640, rw), round(min(640, rw) * rh / rw))
    widen = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
    # The rim of what is near goes with it: stretched, it is the background that gives.
    depth = np.stack([cv2.dilate(cv2.resize(d, small, interpolation=cv2.INTER_LINEAR), widen) for d in depth])
    middle = depth[:, small[1] // 4 : -small[1] // 4, small[0] // 4 : -small[0] // 4]
    subject = float(np.percentile(middle, 85))
    held = subject if MOVES[move]["hold"] == "subject" or MOVES[move].get("lens") else FAR
    ends = np.abs([MOVES[move]["from"], MOVES[move]["to"]]).max(0)
    reach = max(float(np.hypot(ends[0], ends[1])), float(ends[2]) / 2)

    def laid(maps: np.ndarray, amount: float) -> np.ndarray:
        return np.stack([cv2.GaussianBlur(sloped(d, reach * amount), (0, 0), 2) for d in maps])

    amount = asked = float(request.get("amount", 1))
    # A source larger than the picture has room for more.
    most = max(MOST_ZOOM, min(1.35, rw / w))
    some = depth[:: max(1, len(depth) // 4)]
    while (zoom := max(_zoom(d, move, held, amount) for d in laid(some, amount))) > most:
        amount *= 0.9
    depth = laid(depth, amount)
    # Stillness first: a picture's depth is that of the pictures around it.
    if len(depth) > 2:
        padded = np.concatenate([depth[:1], depth, depth[-1:]])
        depth = 0.25 * padded[:-2] + 0.5 * padded[1:-1] + 0.25 * padded[2:]
    zoom *= 1.004
    enc = subprocess.Popen(
        ["ffmpeg", "-v", "error", "-nostdin", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}"]
        + ["-r", f"{fps:g}", "-i", "-", *([] if photo else [*where, *media_input(path)])]
        + ["-map", "0:v", *([] if photo else ["-map", "1:a?"]), "-t", f"{n / fps:.4f}"]
        + ["-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264", "-crf", "14"]
        + ["-preset", "fast", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"]
        + ["-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", out],
        stdin=subprocess.PIPE,
    )
    assert enc.stdin
    done, still = 0, None
    frames = pictures(fps, n)
    for i in range(n):
        if not photo or still is None:
            still = next(frames, None) if not photo else next(frames)
            if still is None:
                break
        at = min(i / fps * rate, len(depth) - 1)
        a = int(at)
        near = (
            depth[a]
            if a + 1 >= len(depth)
            else cv2.addWeighted(depth[a], a + 1 - at, depth[a + 1], at - a, 0)
        )
        sx, sy = view(near, _path(move, i / (n - 1), amount), held, MOVES[move].get("lens", False))
        mx = cv2.resize(sx / zoom, (w, h), interpolation=cv2.INTER_LINEAR)
        my = cv2.resize(sy / zoom, (w, h), interpolation=cv2.INTER_LINEAR)
        shown = cv2.remap(
            still,
            (mx + 0.5) * rw - 0.5,
            my * rw + rh / 2 - 0.5,
            cv2.INTER_LANCZOS4,
            borderMode=cv2.BORDER_REPLICATE,
        )
        enc.stdin.write(shown.tobytes())
        done += 1
    enc.stdin.close()
    if enc.wait() != 0:
        raise RuntimeError("ffmpeg n'a pas pu écrire la vidéo")
    return {
        "frames": done,
        "amount": round(amount, 3),
        "asked": asked,
        "zoom": round(zoom, 3),
        # Above 1: pixels are made larger than the source gives.
        "enlarged": round(zoom * w / rw, 3),
        # Of the shot itself, in widths per second: a camera that moves already needs no other.
        "moving": round(moving, 3),
        "relief": round(float(np.percentile(depth, 95) - np.percentile(depth, 5)) / (NEAR - FAR), 3),
    }
