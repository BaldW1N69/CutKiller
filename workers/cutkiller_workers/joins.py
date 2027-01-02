"""De chaque côté d'une coupe : où va l'image, et où va ce qui bouge dedans.

Une demi-seconde avant la coupe, une demi-seconde après. Le mouvement commun à
presque toute l'image est celui de la caméra ; ce qui s'en écarte d'un même élan
(un train, un passant) est le sujet. Un tremblement va dans tous les sens : il
ne compte pas comme un mouvement.
"""

from __future__ import annotations

import subprocess
from concurrent.futures import ThreadPoolExecutor
from itertools import pairwise
from typing import Any

import numpy as np

from .audio import media_input
from .subjects import _probe_size

FPS = 12.0
WIDTH = 320
SPAN_S = 0.5
STEP = 8
# Below, the picture is too smooth there for its move to be seen (mean gradient, 0-255).
TEXTURE = 6.0
# Share of the visible points a move must carry: the camera's, then a subject's.
CAMERA_SHARE = 0.5
SUBJECT_SHARE = 0.05
# 1: every step goes the same way; a shake stays under.
STEADY = 0.75


def _pictures(path: str, at: float, span: float) -> list[np.ndarray]:
    sw, sh = _probe_size(path)
    h = max(2, round(WIDTH * sh / sw / 2) * 2)
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-nostdin", "-ss", f"{max(0.0, at):.3f}", *media_input(path)]
        + ["-t", f"{span:.3f}", "-vf", f"fps={FPS},scale={WIDTH}:{h}:flags=area,format=gray"]
        + ["-an", "-f", "rawvideo", "-"],
        capture_output=True,
        check=True,
    ).stdout
    n = len(raw) // (WIDTH * h)
    return list(np.frombuffer(raw[: n * WIDTH * h], np.uint8).reshape(n, h, WIDTH))


def _steady(v: np.ndarray) -> bool:
    lengths = np.linalg.norm(v, axis=1)
    return bool(lengths.mean() > 0 and np.linalg.norm(v.mean(0)) >= STEADY * lengths.mean())


def side(pictures: list[np.ndarray]) -> dict[str, Any]:
    """Moves in picture widths per second, x to the right and y down; places from 0 to 1."""
    import cv2

    still: dict[str, Any] = {"camera": [0.0, 0.0], "zoom": 0.0, "subject": None}
    if len(pictures) < 3:
        return still
    h, w = pictures[0].shape
    ys, xs = np.mgrid[STEP // 2 : h : STEP, STEP // 2 : w : STEP]
    flow_of = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    camera, zoom, subject, place, shares = [], [], [], [], []
    for a, b in pairwise(pictures):
        gx, gy = cv2.Sobel(a, cv2.CV_32F, 1, 0) / 4, cv2.Sobel(a, cv2.CV_32F, 0, 1) / 4
        seen = cv2.blur(np.hypot(gx, gy), (STEP, STEP))[ys, xs] > TEXTURE
        if seen.sum() < 20:
            continue
        at = np.stack([xs[seen], ys[seen]], 1).astype(np.float32)
        to = at + flow_of.calc(a, b, None)[ys, xs][seen]
        m, held = cv2.estimateAffinePartial2D(at, to, method=cv2.RANSAC, ransacReprojThreshold=1.0)
        if m is None or held.mean() < CAMERA_SHARE:
            continue
        centre = np.array([w / 2, h / 2])
        camera.append((m[:, :2] @ centre + m[:, 2] - centre) * FPS / w)
        zoom.append((float(np.hypot(m[0, 0], m[1, 0])) - 1) * FPS)
        own = to - (at @ m[:, :2].T + m[:, 2])
        away = np.linalg.norm(own, axis=1) > 1.5
        shares.append(float(away.mean()))
        if away.mean() >= SUBJECT_SHARE and _steady(own[away]):
            # As it is seen: its own move and the camera's.
            subject.append(np.median((to - at)[away], 0) * FPS / w)
            place.append(np.median(at[away], 0) / (w, h))
    if len(camera) < 2:
        return still
    out = dict(still)
    if _steady(np.array(camera)):
        out["camera"] = [round(float(v), 3) for v in np.median(camera, 0)]
    if abs(np.mean(zoom)) >= STEADY * np.mean(np.abs(zoom)):
        out["zoom"] = round(float(np.median(zoom)), 3)
    if len(subject) >= max(2, len(camera) / 2) and _steady(np.array(subject)):
        out["subject"] = {
            "move": [round(float(v), 3) for v in np.median(subject, 0)],
            "at": [round(float(v), 3) for v in np.median(place, 0)],
            "share": round(float(np.median(shares)), 3),
        }
    return out


def joins(request: dict[str, Any]) -> dict[str, Any]:
    """`cuts`: [{before: {path, in, out}, after: {path, in, out}}], in seconds of each file."""

    def end(c: dict[str, Any]) -> dict[str, Any]:
        span = min(SPAN_S, c["out"] - c["in"])
        return side(_pictures(c["path"], c["out"] - span, span))

    def start(c: dict[str, Any]) -> dict[str, Any]:
        return side(_pictures(c["path"], c["in"], min(SPAN_S, c["out"] - c["in"])))

    with ThreadPoolExecutor(4) as pool:
        before = pool.map(end, [c["before"] for c in request["cuts"]])
        after = pool.map(start, [c["after"] for c in request["cuts"]])
        return {"cuts": [{"before": b, "after": a} for b, a in zip(before, after, strict=True)]}
