"""Un objet du plan suivant posé seul sur le plan d'avant, puis le reste de son image autour de lui.

SAM 2.1 (Apache 2.0) détoure ce qu'on lui montre : le point le plus vif et le plus net de l'image,
sans la main qui le tient. L'objet bouge déjà comme dans son plan : quand le reste arrive, il ne saute pas.
"""

from __future__ import annotations

import os
import subprocess
from functools import cache
from pathlib import Path
from typing import Any

import numpy as np

from .matte import _even, _frames, on_edges
from .sky import _clean
from .subjects import _probe_size

REPO = "facebook/sam2.1-hiera-tiny"
REVISION = "de431c4043854a71d8101e17995dfe596bf101a5"
SIDE = 1024
MEAN = np.float32([0.485, 0.456, 0.406])
STD = np.float32([0.229, 0.224, 0.225])
# Share of the picture an object takes: a smaller one is not seen in a blink, a larger one hides what it is laid on.
SHARE = (0.012, 0.4)
# Its outline must hold when the threshold moves, and this much of the frame's edge may cut it.
FIRM, CUT = 0.65, 0.06
# Points tried in a picture, and how far apart (share of the picture).
TRIED, APART = 4, 0.09


@cache
def _model():
    from transformers import Sam2Model
    from transformers.utils import logging

    logging.set_verbosity_error()
    logging.disable_progress_bar()
    return Sam2Model.from_pretrained(REPO, revision=REVISION).eval()


def _masks(frame: np.ndarray, points: list[tuple[float, float]], box: tuple | None = None) -> np.ndarray:
    """Contours possibles (logits, à la taille du modèle) de ce qui est à chaque point (0 à 1), dans `box` si donnée."""
    import cv2
    import torch

    x = cv2.resize(frame, (SIDE, SIDE), interpolation=cv2.INTER_AREA)[:, :, ::-1].astype(np.float32) / 255
    x = np.ascontiguousarray(((x - MEAN) / STD).transpose(2, 0, 1)[None])
    more = {"input_boxes": torch.tensor([[[v * SIDE for v in box]]], dtype=torch.float32)} if box else {}
    with torch.inference_mode():
        out = _model()(
            pixel_values=torch.from_numpy(x),
            input_points=torch.tensor([[[[x * SIDE, y * SIDE]] for x, y in points]], dtype=torch.float32),
            input_labels=torch.ones(1, len(points), 1, dtype=torch.long),
            multimask_output=box is None,
            **more,
        )
    return out.pred_masks[0].flatten(0, 1).numpy()


def vivid(frame: np.ndarray, most: int = TRIED) -> list[tuple[float, float]]:
    """Les points (0 à 1) les plus nets et dont la couleur tranche le plus sur le reste, le meilleur d'abord."""
    import cv2

    h, w = frame.shape[:2]
    small = cv2.resize(frame, (480, max(1, round(480 * h / w))), interpolation=cv2.INTER_AREA)
    lab = cv2.cvtColor(small.astype(np.float32) / 255, cv2.COLOR_BGR2LAB)
    # A pale flower stands out by its light, half as much as by a colour.
    apart = np.linalg.norm((lab - np.median(lab, axis=(0, 1))) * np.float32([0.5, 1, 1]), axis=2)
    sharp = cv2.GaussianBlur(np.abs(cv2.Laplacian(lab[..., 0], cv2.CV_32F)), (0, 0), 6)
    seen = cv2.GaussianBlur(apart * np.minimum(sharp, np.percentile(sharp, 98)), (0, 0), 16)
    # The middle counts for more: an object shown is seldom on the edge.
    ys, xs = np.mgrid[0 : seen.shape[0], 0 : seen.shape[1]]
    away = np.hypot(xs / seen.shape[1] - 0.5, ys / seen.shape[0] - 0.5)
    seen = seen * (1 - away)
    out: list[tuple[float, float]] = []
    while len(out) < most and seen.max() > 0:
        y, x = np.unravel_index(seen.argmax(), seen.shape)
        out.append((float((x + 0.5) / seen.shape[1]), float((y + 0.5) / seen.shape[0])))
        seen[np.hypot((xs - x) / seen.shape[1], (ys - y) / seen.shape[0]) < APART] = 0
    return out


def worth(mask: np.ndarray) -> float:
    """Ce que vaut un contour (logits) comme objet à poser seul : 0 s'il est trop petit, trop grand ou coupé."""
    solid = mask > 0
    share = float(solid.mean())
    if not SHARE[0] <= share <= SHARE[1]:
        return 0.0
    edge = max(solid[0].mean(), solid[-1].mean(), solid[:, 0].mean(), solid[:, -1].mean())
    firm = float((mask > 2).sum() / max(1, (mask > -2).sum()))
    return firm if edge <= CUT and firm >= FIRM else 0.0


def _box(mask: np.ndarray, room: float = 0.03) -> tuple[float, float, float, float]:
    ys, xs = np.nonzero(mask > 0)
    h, w = mask.shape
    return (
        max(0.0, xs.min() / w - room),
        max(0.0, ys.min() / h - room),
        min(1.0, (xs.max() + 1) / w + room),
        min(1.0, (ys.max() + 1) / h + room),
    )


def find(frame: np.ndarray) -> tuple[float, np.ndarray | None]:
    """L'objet d'une image : ce que vaut son contour (0 à 1), et ce contour (logits)."""
    points = vivid(frame)
    if not points:
        return 0.0, None
    masks = _masks(frame, points)
    # The most vivid point first: another one only when nothing holds there.
    for k in range(0, len(masks), 3):
        best = max(masks[k : k + 3], key=worth)
        if worth(best) > 0:
            return worth(best), best
    return 0.0, None


def _next(frame: np.ndarray, before: np.ndarray) -> np.ndarray:
    """Le même objet sur l'image d'après."""
    import cv2

    deep = cv2.distanceTransform((before > 0).astype(np.uint8), cv2.DIST_L2, 5)
    y, x = np.unravel_index(deep.argmax(), deep.shape)
    h, w = before.shape
    mask = _masks(frame, [((x + 0.5) / w, (y + 0.5) / h)], _box(before))[0]
    both = np.logical_and(mask > 0, before > 0).sum() / max(1, np.logical_or(mask > 0, before > 0).sum())
    if both < 0.5:
        raise ValueError("l'objet se perd d'une image à l'autre")
    return mask


def _alpha(mask: np.ndarray, frame: np.ndarray) -> np.ndarray:
    """Le contour à la taille de l'image, son bord sur celui de l'image, sans taches autour."""
    import cv2

    # Only the largest piece: the others are specks the model was not sure of.
    count, labels, stats, _ = cv2.connectedComponentsWithStats((mask > -1).astype(np.uint8))
    if count > 2:
        largest = 1 + int(stats[1:, cv2.CC_STAT_AREA].argmax())
        mask = np.where((labels == largest) | (labels == 0), mask, -20)
    soft = 1 / (1 + np.exp(-np.clip(mask, -20, 20)))
    grey = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255
    near = cv2.dilate(cv2.resize(soft, grey.shape[::-1]), np.ones((9, 9), np.uint8)) > 0.05
    return on_edges(soft.astype(np.float32), grey) * near


def _cover(path: str, start: float, frames: int, fps: float, w: int, h: int, centre: float = 0.5):
    """Les images d'un passage, agrandies pour remplir `w` x `h`, `centre` disant où regarder en largeur."""
    pw, ph = _probe_size(path)
    k = max(w / pw, h / ph)
    sw, sh = max(w, _even(pw * k)), max(h, _even(ph * k))
    x, y = round(float(np.clip(centre * sw - w / 2, 0, sw - w))), (sh - h) // 2
    for f in _frames({"path": path, "start": start, "frames": frames}, fps, sw, sh):
        yield f[y : y + h, x : x + w]


def look(request: dict[str, Any]) -> dict[str, Any]:
    """`{path, at: [s, ...]}` -> `{in, worth}` : l'instant où un objet se détoure le mieux, 0 s'il n'y en a pas."""
    path = request["path"]
    w, h = (_even(v) for v in _probe_size(path))
    seen = []
    for at in request["at"]:
        frame = next(iter(list(_frames({"path": path, "start": float(at), "frames": 1}, 25, w, h))), None)
        seen.append((0.0 if frame is None else find(frame)[0], -float(at)))
    value, at = max(seen)
    return {"in": -at, "worth": round(value, 3)}


def thing(request: dict[str, Any]) -> dict[str, Any]:
    """`{path, in, under: {path, in}, frames, fps, size: [w, h], alone, whole, out?}` -> le film dans `out`.

    `alone` : l'image où l'objet arrive seul sur le plan `under` ; `whole` : celle où son image entière arrive.
    Sans `out` : cherche l'objet (voir `look`).
    """
    if "out" not in request:
        return look(request)
    fps, count = float(request["fps"]), int(request["frames"])
    alone, full = int(request["alone"]), int(request["whole"])
    w, h = (_even(v) for v in request["size"])
    if not 0 < alone < full < count:
        raise ValueError("« alone » puis « whole », à l'intérieur du passage")
    path, start = request["path"], float(request["in"])

    # Where the object stands in its file: a narrower frame keeps it in the middle.
    pw, ph = (_even(v) for v in _probe_size(path))
    first = next(iter(list(_frames({"path": path, "start": start, "frames": 1}, fps, pw, ph))))
    _, mask = find(first)
    if mask is None:
        raise ValueError("aucun objet net ne se détoure dans ce plan")
    x0, _, x1, _ = _box(mask, 0)
    takes = _cover(path, start, count - alone, fps, w, h, (x0 + x1) / 2)
    under = _cover(request["under"]["path"], float(request["under"]["in"]), full, fps, w, h)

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
    before = None
    try:
        for n in range(count):
            image = next(under) if n < full else None
            if n >= alone:
                take = np.ascontiguousarray(next(takes))
                if image is None:
                    image = take
                else:
                    before = find(take)[1] if before is None else _next(take, before)
                    if before is None:
                        raise ValueError("aucun objet net ne se détoure dans ce plan")
                    a = _alpha(before, take)
                    # Its edge without the colour of what was behind it.
                    own = _clean(take.astype(np.float32), 1 - a, max(2, h // 270))
                    image = own * a[..., None] + image * (1 - a[..., None])
            encoder.stdin.write(np.clip(image + 0.5, 0, 255).astype(np.uint8).tobytes())
        # Read to their end, or their readers complain.
        next(takes, None), next(under, None)
        encoder.stdin.close()
        if encoder.wait() != 0:
            raise RuntimeError("écriture de l'objet impossible")
    except BaseException:
        encoder.kill()
        encoder.wait()
        part.unlink(missing_ok=True)
        raise
    finally:
        takes.close()
        under.close()
    part.replace(out)
    return {"width": w, "height": h, "share": round(float((before > 0).mean()), 3)}
