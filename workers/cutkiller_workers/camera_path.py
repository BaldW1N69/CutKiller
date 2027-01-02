"""The way the camera moved in a shot, picture after picture, read on the set and not on the person.

What is laid on the shot (particles) moves by it, so that it stays in the place and not on the glass.
"""

from __future__ import annotations

from typing import Any

import numpy as np

from .matte import _frames
from .subjects import _probe_size

WIDE = 640  # the pictures are followed at this width
LEAST = 12  # points that agree, or nothing is said of this step
AGREE = 0.35  # part of the points that must agree: under it, a cut or a crowd
STILL = 0.12  # pixels at WIDE: under it, the noise of the measure


def step(before: np.ndarray, now: np.ndarray, aside: np.ndarray | None) -> list[float] | None:
    """How the set moved between two grey pictures: right, down (parts of the width), size, turn (radians)."""
    import cv2

    h, w = now.shape
    mask = None if aside is None else np.where(aside, 0, 255).astype(np.uint8)
    at = cv2.goodFeaturesToTrack(before, 400, 0.01, 9, mask=mask)
    if at is None or len(at) < LEAST:
        return None
    to, ok, _ = cv2.calcOpticalFlowPyrLK(before, now, at, None, winSize=(21, 21), maxLevel=4)
    back, ok2, _ = cv2.calcOpticalFlowPyrLK(now, before, to, None, winSize=(21, 21), maxLevel=4)
    kept = (ok[:, 0] == 1) & (ok2[:, 0] == 1) & (np.abs(back - at).max(axis=(1, 2)) < 0.7)
    if kept.sum() < LEAST:
        return None
    centre = np.array([w / 2, h / 2], np.float32)
    m, held = cv2.estimateAffinePartial2D(
        at[kept] - centre, to[kept] - centre, method=cv2.RANSAC, ransacReprojThreshold=1.0
    )
    if m is None or held.sum() < max(LEAST, AGREE * kept.sum()):
        return None
    size, turn = float(np.hypot(m[0, 0], m[1, 0])), float(np.arctan2(m[1, 0], m[0, 0]))
    corner = float(np.hypot(w, h)) / 2
    if max(np.hypot(m[0, 2], m[1, 2]), abs(size - 1) * corner, abs(turn) * corner) < STILL:
        return [0.0, 0.0, 1.0, 0.0]
    return [float(m[0, 2]) / w, float(m[1, 2]) / w, size, turn]


def camera_path(request: dict[str, Any]) -> dict[str, Any]:
    """`{path, start, frames, fps, matte?}` -> `moves`, one per picture (the first is still).

    `matte`: the film of the person cut out, left out of the measure. `lost`: part of the steps
    where nothing could be said (a cut, a blank wall): the camera is held there.
    """
    import cv2

    fps = float(request["fps"])
    sw, sh = _probe_size(request["path"])
    w, h = WIDE, max(2, round(WIDE * sh / sw / 2) * 2)
    shot = {"path": request["path"], "start": request["start"], "frames": request["frames"]}
    film = request.get("matte")
    people = _frames({"path": film, "start": 0, "frames": request["frames"]}, fps, w, h) if film else None
    moves: list[list[float]] = []
    lost = 0
    before = aside = None
    for frame in _frames(shot, fps, w, h):
        grey = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        move = None if before is None else step(before, grey, aside)
        if before is not None and move is None:
            lost += 1
        moves.append([round(v, 6) for v in (move or [0.0, 0.0, 1.0, 0.0])])
        before = grey
        if people is not None:
            person = next(people)[:, :, 0] > 60
            aside = cv2.dilate(person.astype(np.uint8), np.ones((15, 15), np.uint8)) > 0
    steps = np.array(moves)
    return {
        "moves": moves,
        "lost": round(lost / max(1, len(moves) - 1), 3),
        # How far the set went in all, in widths of the picture: 0 for a camera on its feet.
        "travel": round(
            float(np.hypot(steps[:, 0], steps[:, 1]).sum() + np.abs(steps[:, 2] - 1).sum() / 2), 4
        ),
    }
