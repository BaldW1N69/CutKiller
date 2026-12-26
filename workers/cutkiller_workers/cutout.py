"""Découpe l'objet principal d'une photo : un PNG transparent, rogné sur l'objet.

BiRefNet lite (MIT, 224 Mo) voit le contour ; la photo garde sa taille d'origine.
"""

from __future__ import annotations

import hashlib
from functools import cache
from pathlib import Path
from typing import Any

import numpy as np

REPO = "onnx-community/BiRefNet_lite-ONNX"
REVISION = "de15b22ba131738a16dff04aab8bdf8dc32e3ac1"
SHA256 = "5600024376f572a557870a5eb0afb1e5961636bef4e1e22132025467d0f03333"
SIDE = 1024
# Longest side of the picture written: an object never fills more than the frame.
LARGEST = 1600
MEAN = np.float32([0.485, 0.456, 0.406])
STD = np.float32([0.229, 0.224, 0.225])
# Parts smaller than this share of the object are specks.
SPECK = 0.03


@cache
def _session():
    import onnxruntime
    from huggingface_hub import hf_hub_download

    path = hf_hub_download(REPO, "onnx/model.onnx", revision=REVISION)
    digest = hashlib.sha256(Path(path).read_bytes()).hexdigest()
    if digest != SHA256:
        raise RuntimeError(f"modèle BiRefNet corrompu (sha256 {digest})")
    # Keeping the memory of one picture for the next doubles what it takes (13 GB) and wins no time.
    options = onnxruntime.SessionOptions()
    options.enable_cpu_mem_arena = False
    options.enable_mem_pattern = False
    return onnxruntime.InferenceSession(path, options, providers=["CPUExecutionProvider"])


def object_alpha(picture: np.ndarray) -> np.ndarray:
    """Ce qui est au premier plan d'une image BGR (0 à 1), à sa taille."""
    import cv2

    x = cv2.resize(picture, (SIDE, SIDE), interpolation=cv2.INTER_AREA)[:, :, ::-1].astype(np.float32) / 255
    x = ((x - MEAN) / STD).transpose(2, 0, 1)[None]
    session = _session()
    out = session.run(None, {session.get_inputs()[0].name: x})[-1][0, 0].astype(np.float32)
    if out.min() < 0 or out.max() > 1:
        out = 1 / (1 + np.exp(-out))
    h, w = picture.shape[:2]
    return cv2.resize(out, (w, h), interpolation=cv2.INTER_LINEAR).clip(0, 1)


def trimmed(picture: np.ndarray, alpha: np.ndarray) -> tuple[np.ndarray, bool]:
    """L'objet seul, sans taches, rogné ; et s'il touche un bord de la photo (il y est alors coupé)."""
    import cv2

    count, labels, stats, _ = cv2.connectedComponentsWithStats((alpha > 0.5).astype(np.uint8))
    if count < 2:
        raise ValueError("aucun objet net dans cette image")
    areas = stats[1:, cv2.CC_STAT_AREA]
    small = 1 + np.flatnonzero(areas < SPECK * areas.max())
    alpha = np.where(np.isin(labels, small), 0, alpha)
    ys, xs = np.nonzero(alpha > 0.1)
    h, w = alpha.shape
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    # Standing on the lower edge is no harm: it can come from the bottom of the frame.
    solid = alpha > 0.5
    cut = bool(
        max(solid[:, :2].any(axis=1).mean(), solid[:, -2:].any(axis=1).mean(), solid[:2].any(axis=0).mean())
        > 0.04
    )
    out = np.dstack([picture, (alpha * 255 + 0.5).astype(np.uint8)])[y0:y1, x0:x1]
    if (x1 - x0) * (y1 - y0) < 0.01 * w * h:
        raise ValueError("objet trop petit dans cette image")
    return out, cut


def cutout(request: dict[str, Any]) -> dict[str, Any]:
    """`{path, out}` -> `{width, height, cut}` ; une image déjà transparente garde son contour."""
    import cv2

    raw = cv2.imdecode(np.fromfile(request["path"], np.uint8), cv2.IMREAD_UNCHANGED)
    if raw is None:
        raise ValueError("image illisible")
    if raw.dtype != np.uint8:
        raw = (raw / 257).astype(np.uint8)
    if raw.ndim == 2:
        raw = cv2.cvtColor(raw, cv2.COLOR_GRAY2BGR)
    k = min(1.0, LARGEST / max(raw.shape[:2]))
    if k < 1:
        raw = cv2.resize(raw, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    picture = raw[:, :, :3]
    given = raw[:, :, 3].astype(np.float32) / 255 if raw.shape[2] == 4 else None
    seen = given if given is not None and (given < 0.5).mean() > 0.02 else object_alpha(picture)
    made, cut = trimmed(picture, seen)
    out = Path(request["out"])
    out.parent.mkdir(parents=True, exist_ok=True)
    ok, data = cv2.imencode(".png", made)
    if not ok:
        raise RuntimeError("écriture de l'objet impossible")
    data.tofile(str(out))
    return {"width": made.shape[1], "height": made.shape[0], "cut": cut}
