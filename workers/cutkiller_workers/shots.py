"""Ce que vaut chaque instant d'un plan : netteté, lumière, mouvement, tremblement, coupes.

Échantillonne la vidéo (6 images/s, 320 px de large) et compare chaque image à la
précédente. Le déplacement global (corrélation de phase) donne le mouvement de
caméra ; ses à-coups d'une image à l'autre, le tremblement : un panoramique
régulier bouge sans trembler.
"""

from __future__ import annotations

import os
import subprocess
from collections.abc import Iterator
from itertools import pairwise
from typing import Any

import numpy as np

from .audio import media_input
from .subjects import _probe_size

FPS = 6.0
WIDTH = 320
# Two pictures of one shot line up once shifted (above), or still look alike as a
# 32 x 18 thumbnail: same layout (below), same tones (below, 0-255). Colours alone
# miss a cut between two orange spacesuits. Set on 24 known cuts of real footage.
CUT_MATCH = 0.25
CUT_LAYOUT = 0.25
CUT_TONES = 8.0
# Below this match, the measured displacement means nothing.
MIN_MATCH = 0.03
# A picture this near to a mix of its neighbours is the middle of a dissolve (0: the very mix).
BLEND = 0.2


def _frames(path: str, w: int, h: int, scaling: str = "flags=area") -> Iterator[np.ndarray]:
    """Decoded one by one: an hour of rushes would not fit in memory."""
    command = [
        os.environ.get("CUTKILLER_FFMPEG", "ffmpeg"),
        "-v",
        "error",
        "-nostdin",
        *media_input(path),
        "-map",
        "0:v:0",
        "-vf",
        f"fps={FPS}:start_time=0:round=up,scale={w}:{h}:{scaling},format=bgr24",
        "-f",
        "rawvideo",
        "-",
    ]
    size = w * h * 3
    with subprocess.Popen(command, stdout=subprocess.PIPE) as process:
        while len(raw := process.stdout.read(size)) == size:
            yield np.frombuffer(raw, np.uint8).reshape(h, w, 3)
    if process.returncode:
        raise subprocess.CalledProcessError(process.returncode, command)


def _thumbnail(frame: np.ndarray) -> np.ndarray:
    import cv2

    small = cv2.resize(frame, (32, 18), interpolation=cv2.INTER_AREA)
    return cv2.GaussianBlur(small, (3, 3), 0).astype(np.float32)


def _layout(thumb: np.ndarray) -> np.ndarray:
    return (thumb - thumb.mean()) / (thumb.std() + 4)


def _middle(weights: np.ndarray) -> float:
    """Where half of the weight lies on each side, 0 to 1."""
    total = np.cumsum(weights)
    return float((np.searchsorted(total, total[-1] / 2) + 0.5) / len(weights)) if total[-1] > 0 else 0.5


def _focus(frame: np.ndarray, gray: np.ndarray, prior: np.ndarray) -> tuple[float, float]:
    """What catches the eye when no face does: a detailed spot of unusual colour.

    A rocket on a plain sky, the sun behind a tower. `prior` favours the centre and
    leaves out the edges, where files often carry a black line.
    """
    import cv2

    lab = cv2.cvtColor(frame, cv2.COLOR_BGR2LAB).astype(np.float32)
    unusual = ((cv2.GaussianBlur(lab, (0, 0), 3) - lab.mean((0, 1))) ** 2).sum(2)
    soft = cv2.GaussianBlur(gray.astype(np.float32), (0, 0), 1)
    edges = np.hypot(cv2.Sobel(soft, cv2.CV_32F, 1, 0), cv2.Sobel(soft, cv2.CV_32F, 0, 1))
    weight = (unusual * cv2.GaussianBlur(edges, (0, 0), 6)) ** 1.5 * prior
    return _middle(weight.sum(0)), _middle(weight.sum(1))


def _blend(before: np.ndarray, now: np.ndarray, after: np.ndarray) -> float:
    """How far a picture is from any mix of the two around it: about 0 in the middle of a dissolve, 1 elsewhere."""
    step = after - before
    size = float((step**2).sum())
    if (
        float(np.abs(step).mean()) <= CUT_TONES
        or 1 - float((_layout(before) * _layout(after)).mean()) <= CUT_LAYOUT
    ):
        return 1.0
    part = float(((now - before) * step).sum()) / size
    if not 0.2 < part < 0.8:  # a plain cut: the picture is one or the other
        return 1.0
    return float(np.sqrt((((now - before) - part * step) ** 2).sum() / size))


def _dissolves(thumbs: list[np.ndarray]) -> list[int]:
    """The middle picture of each dissolve. Set on 11 of half a second (9 seen) and 29 plain shots (none seen)."""
    found: dict[int, float] = {}
    for i in range(3, len(thumbs) - 3):
        before, after = thumbs[i - 2], thumbs[i + 2]
        off = _blend(before, thumbs[i], after)
        if off > BLEND:
            continue
        # Both sides hold still, next to the step between them: a fast move does not.
        around = max(np.abs(thumbs[i - 3] - before).mean(), np.abs(thumbs[i + 3] - after).mean())
        if around <= 0.4 * np.abs(after - before).mean():
            found[i] = off
    kept: list[int] = []
    for i in sorted(found, key=found.__getitem__):
        if all(abs(i - k) > FPS / 2 for k in kept):
            kept.append(i)
    return sorted(kept)


def shots(request: dict[str, Any]) -> dict[str, Any]:
    import cv2

    path = request["path"]
    sw, sh = _probe_size(path)
    w, h = WIDTH, max(2, round(WIDTH * sh / sw / 2) * 2)
    window = cv2.createHanningWindow((w, h), cv2.CV_32F)
    prior = np.sqrt(np.outer(np.hanning(h), np.hanning(w)))
    prior[: h // 25] = prior[-(h // 25) :] = 0

    def apart(a: tuple[np.ndarray, np.ndarray], b: tuple[np.ndarray, np.ndarray]) -> bool:
        """Two pictures too different to belong to one shot."""
        return (
            float(np.abs(a[1] - b[1]).mean()) > CUT_TONES
            and 1 - float((_layout(a[1]) * _layout(b[1])).mean()) > CUT_LAYOUT
            and cv2.phaseCorrelate(a[0], b[0], window)[1] < CUT_MATCH
        )

    sharp: list[float] = []
    luma: list[float] = []
    tint: list[list[float]] = []  # mean red, green, blue
    focus: list[tuple[float, float]] = []
    speed: list[tuple[float, float]] = []  # frame widths per second
    recent: list[tuple[np.ndarray, np.ndarray]] = []  # the last four pictures
    cuts: list[int] = []
    thumbs: list[np.ndarray] = []
    for i, frame in enumerate(_frames(path, w, h)):
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        sharp.append(float(cv2.Laplacian(gray, cv2.CV_32F).var()))
        luma.append(float(gray.mean()) / 255)
        tint.append([round(float(c) / 255, 3) for c in frame.mean((0, 1))[::-1]])
        focus.append(_focus(frame, gray, prior))
        picture = (gray.astype(np.float32), _thumbnail(frame))
        if recent:
            (dx, dy), match = cv2.phaseCorrelate(recent[-1][0], picture[0], window)
            speed.append((dx * FPS / w, dy * FPS / w) if match >= MIN_MATCH else speed[-1])
        else:
            speed.append((0.0, 0.0))
        recent = [*recent[-3:], picture]
        thumbs.append(picture[1])
        # A cut before picture i-1 holds on both sides; a flash comes back to what was there.
        if i >= 2:
            before, first, after = recent[-3], recent[-2], recent[-1]
            held = apart(before, first) and apart(before, after)
            if held and (len(recent) < 4 or apart(recent[-4], first)):
                cuts.append(i - 1)
    if not sharp:
        raise ValueError("aucune image lisible")

    samples = []
    reach = round(FPS / 2)
    # Shot by shot: the step across a cut is not a move, and a soft close-up is not
    # out of focus because the next shot of the file is full of detail.
    for start, end in pairwise([0, *cuts, len(sharp)]):
        v = np.array(speed[start:end])
        v[0] = v[1] if len(v) > 1 else (0.0, 0.0)
        jolts = np.diff(v, axis=0, prepend=v[:1])
        typical = float(np.median(sharp[start:end])) or 1.0
        for i in range(end - start):
            near = jolts[max(0, i - reach) : i + reach + 1]
            samples.append(
                {
                    "t": round((start + i) / FPS, 3),
                    "sharp": round(sharp[start + i] / typical, 3),
                    "luma": round(luma[start + i], 3),
                    "rgb": tint[start + i],
                    "motion": round(float(np.hypot(*v[i])), 4),
                    "focus": [round(focus[start + i][0], 3), round(focus[start + i][1], 3)],
                    "shake": round(float(np.sqrt(near.var(axis=0).sum())), 4),
                }
            )
    return {
        "fps": FPS,
        "samples": samples,
        "cuts": [round((c - 0.5) / FPS, 3) for c in cuts],
        "dissolves": [round(d / FPS, 3) for d in _dissolves(thumbs)],
    }
