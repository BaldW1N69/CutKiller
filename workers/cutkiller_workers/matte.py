"""Détoure la personne à l'écran : une image en niveaux de gris par image du montage.

MODNet (Apache-2.0, 25 Mo) donne la silhouette à basse résolution ; un filtre guidé la
cale ensuite sur les bords de l'image, et chaque image s'appuie sur la précédente là où
rien n'a bougé, pour que le contour ne tremble pas.
"""

from __future__ import annotations

import hashlib
import os
import subprocess
from collections.abc import Iterator
from functools import cache
from pathlib import Path
from typing import Any

import numpy as np

from .audio import media_input
from .subjects import _probe_size

REPO = "Xenova/modnet"
REVISION = "fa2fa546052fba4c08921230a26cc69a333fca12"
SHA256 = "07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9"
# The model reads this many pixels on the shorter side, in multiples of 32.
SHORT = 512
# The matte is kept at the size of the source, up to this shorter side.
LARGEST = 1080
# Weight of the previous picture where nothing moved.
STEADY = 0.6
# Columns of the silhouette given back, and how many times a second.
COLUMNS = 96
PROFILES_PER_S = 6
# Parts smaller than this share of the person are specks.
SPECK = 0.1


@cache
def _session():
    import onnxruntime
    from huggingface_hub import hf_hub_download

    path = hf_hub_download(REPO, "onnx/model.onnx", revision=REVISION)
    digest = hashlib.sha256(Path(path).read_bytes()).hexdigest()
    if digest != SHA256:
        raise RuntimeError(f"modèle MODNet corrompu (sha256 {digest})")
    return onnxruntime.InferenceSession(path, providers=["CPUExecutionProvider"])


def _even(v: float) -> int:
    return max(2, round(v / 2) * 2)


def _frames(span: dict[str, Any], fps: float, w: int, h: int) -> Iterator[np.ndarray]:
    """Les images du rush telles que le rendu les décode : même filtre, mêmes instants."""
    count = int(span["frames"])
    held = bool(span.get("freeze"))
    seconds = (1 if held else count) / fps + 0.5 / fps
    # A still picture has nothing left after a seek, even to its start.
    seek = ["-ss", f"{start:.6f}"] if (start := float(span["start"])) > 0 else []
    command = [
        os.environ.get("CUTKILLER_FFMPEG", "ffmpeg"),
        *["-v", "error", "-nostdin", *seek],
        *media_input(span["path"]),
        *["-t", f"{seconds:.6f}", "-map", "0:v:0", "-vf"],
        f"fps={fps}:start_time=0:round=near,scale={w}:{h}:flags=area,format=bgr24",
        *["-f", "rawvideo", "-"],
    ]
    size = w * h * 3
    last = None
    sent = 0
    with subprocess.Popen(command, stdout=subprocess.PIPE) as process:
        while sent < count and len(raw := process.stdout.read(size)) == size:
            last = np.frombuffer(raw, np.uint8).reshape(h, w, 3)
            sent += 1
            yield last
        # One picture more may come out of the rounding: read, not refused.
        process.stdout.read()
    if last is None:
        raise RuntimeError(f"aucune image lue dans {span['path']} à {span['start']} s")
    for _ in range(count - sent):
        yield last


def silhouette(frame: np.ndarray) -> np.ndarray:
    """La personne vue par le modèle (0 à 1), à sa résolution."""
    import cv2

    h, w = frame.shape[:2]
    k = SHORT / min(h, w)
    size = (round(w * k / 32) * 32, round(h * k / 32) * 32)
    x = cv2.resize(frame, size, interpolation=cv2.INTER_AREA)[:, :, ::-1].astype(np.float32) / 127.5 - 1
    session = _session()
    return session.run(None, {session.get_inputs()[0].name: x.transpose(2, 0, 1)[None]})[0][0, 0]


def without_specks(alpha: np.ndarray) -> np.ndarray:
    """Garde la personne et ce qui la touche ; retire les taches isolées du décor."""
    import cv2

    count, labels, stats, _ = cv2.connectedComponentsWithStats((alpha > 0.2).astype(np.uint8), connectivity=8)
    if count <= 2:
        return alpha
    areas = stats[1:, cv2.CC_STAT_AREA]
    small = 1 + np.flatnonzero(areas < SPECK * areas.max())
    return np.where(np.isin(labels, small), 0, alpha)


def steadied(alpha: np.ndarray, before: np.ndarray, grey: np.ndarray, grey_before: np.ndarray) -> np.ndarray:
    """Mélange avec l'image précédente, sauf là où l'image a bougé."""
    import cv2

    moved = cv2.boxFilter(np.abs(grey - grey_before), -1, (7, 7))
    keep = STEADY * np.exp(-((moved / 0.03) ** 2))
    return keep * before + (1 - keep) * alpha


def on_edges(alpha: np.ndarray, grey: np.ndarray) -> np.ndarray:
    """Agrandit la silhouette à la taille de l'image et cale son bord sur celui de l'image (filtre guidé)."""
    import cv2

    h, w = grey.shape
    a = cv2.resize(alpha.astype(np.float32), (w, h), interpolation=cv2.INTER_CUBIC).clip(0, 1)
    r = 2 * max(2, round(min(h, w) / 140)) + 1

    def mean(z: np.ndarray) -> np.ndarray:
        return cv2.boxFilter(z, -1, (r, r))

    mg, ma = mean(grey), mean(a)
    slope = (mean(grey * a) - mg * ma) / (mean(grey * grey) - mg * mg + 1e-4)
    a = mean(slope) * grey + mean(ma - slope * mg)
    return ((a - 0.08) / 0.84).clip(0, 1)


def tops(alpha: np.ndarray) -> list[float]:
    """Pour chaque colonne, la hauteur où commence la personne (0 en haut, 1 si absente)."""
    import cv2

    h = alpha.shape[0]
    solid = cv2.resize(alpha.astype(np.float32), (COLUMNS, h), interpolation=cv2.INTER_AREA) > 0.5
    return [round(float(v), 4) for v in np.where(solid.any(axis=0), solid.argmax(axis=0) / h, 1.0)]


def matte(request: dict[str, Any]) -> dict[str, Any]:
    """`{spans: [{path, start, frames, freeze?}], fps, out}` -> le film du détourage et ses mesures.

    `doubt` : part de la personne au contour incertain ; `flicker` : changement moyen du
    contour d'une image à la suivante, au-delà de ce que l'image a changé.
    """
    import cv2

    spans = request["spans"]
    fps = float(request["fps"])
    sizes = [_probe_size(s["path"]) for s in spans]
    if len(set(sizes)) != 1:
        raise ValueError("les plans d'un même détourage n'ont pas la même taille")
    (sw, sh) = sizes[0]
    k = min(1.0, LARGEST / min(sw, sh))
    w, h = _even(sw * k), _even(sh * k)
    out = Path(request["out"])
    out.parent.mkdir(parents=True, exist_ok=True)
    part = out.with_name(f"{out.stem}.part{out.suffix}")
    encoder = subprocess.Popen(
        [
            os.environ.get("CUTKILLER_FFMPEG", "ffmpeg"),
            *["-v", "error", "-nostdin", "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{w}x{h}"],
            *["-framerate", str(fps), "-i", "-", "-c:v", "ffv1", "-level", "3", "-pix_fmt", "gray"],
            *["-y", str(part)],
        ],
        stdin=subprocess.PIPE,
    )
    every = max(1, round(fps / PROFILES_PER_S))
    profiles: list[dict[str, Any]] = []
    doubts: list[float] = []
    flickers: list[float] = []
    covers: list[float] = []
    n = 0
    try:
        for span in spans:
            before = grey_before = None
            for frame in _frames(span, fps, w, h):
                small = without_specks(silhouette(frame))
                grey = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255
                g = cv2.resize(grey, small.shape[::-1], interpolation=cv2.INTER_AREA)
                if before is not None:
                    small = steadied(small, before, g, grey_before)
                    still = cv2.boxFilter(np.abs(g - grey_before), -1, (7, 7)) < 0.02
                    solid = max(1.0, float((small > 0.5).sum()))
                    flickers.append(float((np.abs(small - before) * still).sum()) / solid)
                before, grey_before = small, g
                alpha = on_edges(small, grey)
                encoder.stdin.write((alpha * 255 + 0.5).astype(np.uint8).tobytes())
                solid = float((alpha > 0.5).sum())
                covers.append(solid / alpha.size)
                doubts.append(float(((alpha > 0.15) & (alpha < 0.85)).sum()) / max(1.0, solid))
                if n % every == 0:
                    profiles.append({"frame": n, "top": tops(alpha)})
                n += 1
        encoder.stdin.close()
        if encoder.wait() != 0:
            raise RuntimeError("écriture du détourage impossible")
    except BaseException:
        encoder.kill()
        encoder.wait()
        part.unlink(missing_ok=True)
        raise
    part.replace(out)
    return {
        "width": w,
        "height": h,
        "frames": n,
        "profiles": profiles,
        "cover": round(float(np.median(covers)), 4),
        "coverMin": round(float(np.min(covers)), 4),
        "doubt": round(float(np.percentile(doubts, 90)), 4),
        "flicker": round(float(np.mean(flickers)) if flickers else 0.0, 5),
    }
