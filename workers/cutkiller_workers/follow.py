"""Où est ce qui bouge : la voiture, le cheval, l'avion, la personne que le cadre doit suivre.

RT-DETR (Apache-2.0) repère les sujets connus, 6 fois par seconde, sur les seuls passages
demandés. Le sujet retenu est le plus grand et le plus sûr du passage ; il est suivi en
avant et en arrière d'après sa position et sa vitesse. Un véhicule ou un animal passe
avant une personne : dans un plan de course, c'est la voiture qu'on regarde.
"""

from __future__ import annotations

import os
import subprocess
from functools import cache
from typing import Any

import numpy as np

from .audio import media_input
from .device import from_disk

MODEL = "PekingU/rtdetr_r18vd"
REVISION = "ac77a11ff0170a41b771c03264987f8ce2b0d753"
FPS = 6.0
SIZE = 640
SURE = 0.35
FIRST = frozenset(
    [
        "bicycle",
        "car",
        "motorcycle",
        "motorbike",
        "airplane",
        "aeroplane",
        "bus",
        "train",
        "truck",
        "boat",
        "bird",
        "cat",
        "dog",
        "horse",
        "sheep",
        "cow",
        "elephant",
        "bear",
        "zebra",
        "giraffe",
        "skateboard",
        "surfboard",
    ]
)
# The subject is lost when it jumps this far (frame widths), or is missing this long (samples).
JUMP = 0.22
MISSING = 3
# Another thing: its size is not the one it had a sample ago.
GROWTH = 2.0
# A band across the whole picture is a wall or a stand, not what races before it.
BAND = (0.95, 0.45)

Box = tuple[float, float, float, float, float]  # score, centre x, centre y, width, height


@cache
def _model() -> tuple[Any, frozenset[int], frozenset[int]]:
    from transformers import AutoModelForObjectDetection

    model = from_disk(
        lambda **k: AutoModelForObjectDetection.from_pretrained(MODEL, revision=REVISION, **k)
    ).eval()
    names = {int(i): n for i, n in model.config.id2label.items()}
    return (
        model,
        frozenset(i for i, n in names.items() if n in FIRST),
        frozenset(i for i, n in names.items() if n == "person"),
    )


def _pictures(path: str, start: float, end: float, fps: float) -> np.ndarray:
    raw = subprocess.run(
        [
            os.environ.get("CUTKILLER_FFMPEG", "ffmpeg"),
            *("-v", "error", "-nostdin", "-ss", f"{start:.3f}"),
            *media_input(path),
            *("-t", f"{end - start:.3f}", "-map", "0:v:0"),
            *("-vf", f"fps={fps}:start_time=0,scale={SIZE}:{SIZE}:flags=area,format=rgb24"),
            *("-f", "rawvideo", "-"),
        ],
        check=True,
        capture_output=True,
    ).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, SIZE, SIZE, 3)


def _detect(pictures: np.ndarray) -> tuple[list[list[Box]], list[list[Box]]]:
    """The moving things, then the people, picture by picture."""
    import torch

    model, first, people = _model()
    things: list[list[Box]] = []
    persons: list[list[Box]] = []
    for k in range(0, len(pictures), 8):
        x = torch.from_numpy(pictures[k : k + 8].copy()).permute(0, 3, 1, 2).float() / 255
        with torch.no_grad():
            out = model(pixel_values=x)
        for scores, boxes in zip(out.logits.sigmoid(), out.pred_boxes, strict=True):
            best, label = scores.max(-1)
            sure = torch.nonzero(best > SURE)[:, 0].tolist()
            found = [(int(label[q]), (float(best[q]), *boxes[q].tolist())) for q in sure]
            things.append([b for n, b in found if n in first and not is_band(b)])
            persons.append([b for n, b in found if n in people])
    return things, persons


def is_band(box: Box) -> bool:
    return box[3] > BAND[0] and box[4] < BAND[1]


def chain(seen: list[list[Box]], jump: float = JUMP, missing: int = MISSING) -> dict[int, Box]:
    """The most visible subject of the passage, picture by picture, while it can be told apart."""
    every = [(b[0] * b[3] * b[4], k, b) for k, boxes in enumerate(seen) for b in boxes]
    if not every:
        return {}
    _, start, anchor = max(every, key=lambda e: e[0])
    kept = {start: anchor}
    for step in (1, -1):
        last, speed, missed = anchor, 0.0, 0
        k = start + step
        while 0 <= k < len(seen) and missed <= missing:
            due = last[1] + speed * (missed + 1)
            near = min(seen[k], key=lambda b: abs(b[1] - due) + abs(b[3] - last[3]), default=None)
            grown = max(near[3], last[3]) / max(1e-6, min(near[3], last[3])) if near is not None else 0.0
            if near is not None and abs(near[1] - due) < jump and grown < GROWTH:
                speed = 0.5 * speed + 0.5 * (near[1] - last[1]) / (missed + 1)
                kept[k] = last = near
                missed = 0
            else:
                missed += 1
            k += step
    return kept


def follow(request: dict[str, Any]) -> list[dict[str, float]]:
    # Fewer pictures a second only tell where there is a subject at all, and how big.
    fps = float(request.get("fps") or FPS)
    samples: list[dict[str, float]] = []
    for start, end in request["spans"]:
        things, persons = _detect(_pictures(request["path"], start, end, fps))
        jump = JUMP * max(1.0, FPS / fps)
        missing = max(1, round(MISSING * fps / FPS))
        kept = chain(things, jump, missing) or chain(persons, jump, missing)
        samples += [
            {
                "t": round(start + k / fps, 3),
                **{n: round(v, 4) for n, v in zip("xywh", kept[k][1:], strict=True)},
            }
            for k in sorted(kept)
        ]
    return samples
