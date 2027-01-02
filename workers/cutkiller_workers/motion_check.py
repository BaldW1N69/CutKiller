"""Le mouvement d'un film monté, mesuré image par image : saut d'un coup, image répétée en plein mouvement.

Chaque plan est mesuré sur le film tel qu'il est écrit, puis le même instant de son rush : ce qui s'y trouve déjà
n'est pas un défaut du montage.
"""

from __future__ import annotations

import subprocess
from itertools import pairwise
from typing import Any

import numpy as np

from .audio import media_input
from .subjects import _probe_size

WIDTH = 320
# A move of one step that stands this far from its neighbours': frame widths, then size.
JUMP = 0.012
ZOOM_JUMP = 0.025
# Mean difference (0-255) under which two pictures are the same one, written twice.
SAME = 0.35
# The pictures around it were changing that much: a stop is then seen.
CHANGING = 1.2
AROUND = 3


def pictures(path: str, at: float, frames: int, fps: float) -> np.ndarray:
    sw, sh = _probe_size(path)
    h = max(2, round(WIDTH * sh / sw / 2) * 2)
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-nostdin", "-ss", f"{max(0.0, at - 0.5 / fps):.4f}", *media_input(path)]
        + [
            "-vf",
            f"setpts=PTS-STARTPTS,fps={fps},scale={WIDTH}:{h}:flags=area,format=gray",
            "-frames:v",
            str(frames),
        ]
        + ["-an", "-f", "rawvideo", "-"],
        capture_output=True,
        check=True,
    ).stdout
    n = len(raw) // (WIDTH * h)
    return np.frombuffer(raw[: n * WIDTH * h], np.uint8).reshape(n, h, WIDTH)


def move(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """The common move from one picture to another: x, y in frame widths, then size; NaN when unseen."""
    import cv2

    unseen = np.full(3, np.nan)
    # Corners followed down a pyramid: a large step is found, where a dense flow gives up.
    at = cv2.goodFeaturesToTrack(a, 400, 0.01, 6)
    if at is None or len(at) < 20:
        return unseen
    to, ok, _ = cv2.calcOpticalFlowPyrLK(a, b, at, None, winSize=(21, 21), maxLevel=3)
    kept = ok.ravel() == 1
    if kept.sum() < 20:
        return unseen
    m, held = cv2.estimateAffinePartial2D(at[kept], to[kept], method=cv2.RANSAC, ransacReprojThreshold=1.0)
    if m is None or held.mean() < 0.35:
        return unseen
    h, w = a.shape
    centre = np.array([w / 2, h / 2])
    shift = (m[:, :2] @ centre + m[:, 2] - centre) / w
    return np.array([*shift, float(np.hypot(m[0, 0], m[1, 0])) - 1])


def steps(seen: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """From each picture to the next: the common move and the difference; then the move over two steps."""
    import cv2

    n = max(0, len(seen) - 1)
    moves = np.array([move(a, b) for a, b in pairwise(seen)]).reshape(n, 3)
    change = np.array([float(cv2.absdiff(a, b).mean()) for a, b in pairwise(seen)])
    over = np.array([move(seen[i], seen[i + 2]) for i in range(n - 1)]).reshape(max(0, n - 1), 3)
    return moves, change, over


def jolts(moves: np.ndarray, change: np.ndarray, over: np.ndarray) -> list[dict[str, Any]]:
    """`step`: index of the picture that arrives wrong (1 = the second one)."""
    found: list[dict[str, Any]] = []
    n = len(change)

    def around(i: int, width: int) -> list[int]:
        return [j for j in range(max(0, i - AROUND), min(n, i + width + AROUND)) if not i <= j < i + width]

    for i in range(n):
        near = around(i, 1)
        if len(near) >= 3 and change[i] < SAME and float(np.median(change[near])) > CHANGING:
            found.append({"step": i + 1, "kind": "stutter", "size": round(float(change[i]), 2)})
    # A jump may be smeared over one picture by the motion blur of the render: measured across it.
    taken: set[int] = set()
    for width in (1, 2):
        for i in range(n - width + 1):
            block = list(range(i, i + width))
            near = around(i, width)
            across = over[i] if width == 2 else moves[i]
            if taken & set(block) or len(near) < 3 or np.isnan(across[0]):
                continue
            seen = moves[near][~np.isnan(moves[near, 0])]
            # Where most steps cannot be followed, one that can says nothing.
            if len(seen) < max(3, 0.75 * len(near)):
                continue
            usual = np.median(seen, 0)
            spread = np.median(np.abs(seen - usual), 0)
            away = across - width * usual
            shift, size = float(np.hypot(away[0], away[1])), abs(float(away[2]))
            alone = shift > max(JUMP, 4 * width * float(np.hypot(*spread[:2]))) or size > max(
                ZOOM_JUMP, 4 * width * float(spread[2])
            )
            # A move that starts or stops shows on its neighbours too.
            sides = [moves[j] for j in (i - 1, i + width) if 0 <= j < n and not np.isnan(moves[j, 0])]
            lone = all(
                float(np.hypot(*(s - usual)[:2])) < shift / 3 + 0.002
                and abs(float((s - usual)[2])) < size / 3 + 0.005
                for s in sides
            )
            if alone and lone:
                taken |= set(block)
                found.append({"step": i + 1, "kind": "jump", "size": round(max(shift, size), 4)})
    return sorted(found, key=lambda one: one["step"])


def check(request: dict[str, Any]) -> dict[str, Any]:
    """`spans`: [{id, from, to, source?: {path, at}}], frames of the film; `source.at` in seconds, same instant."""
    video, fps = request["video"], float(request["fps"])
    out = []
    for span in request["spans"]:
        first, n = int(span["from"]), int(span["to"]) - int(span["from"])
        here = jolts(*steps(pictures(video, first / fps, n, fps)))
        source = span.get("source")
        if here and source:
            there = jolts(*steps(pictures(source["path"], float(source["at"]), n, fps)))
            for one in here:
                one["already_there"] = any(abs(one["step"] - two["step"]) <= 2 for two in there)
        out += [{"span": span["id"], "frame": first + one.pop("step"), **one} for one in here]
    return {"jolts": out}
