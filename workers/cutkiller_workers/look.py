"""Ce que montre une image : ressemble-t-elle au mot dit, ou à autre chose ?

CLIP ViT-B/32 (LAION, MIT) compare chaque image à « a photo of <terme> » et à une
liste de sujets hors propos (une voiture, un portrait, un immeuble…). Un titre qui
contient « space shuttle » peut montrer une Tesla garée devant le hangar : le titre
ment, l'image non.
"""

from __future__ import annotations

from functools import cache
from typing import Any

import numpy as np

MODEL = "laion/CLIP-ViT-B-32-laion2B-s34B-b79K"
REVISION = "1a25a446712ba5ee05982a381eed697ef9b435cf"
SIZE = 224
MEAN = np.array([0.48145466, 0.4578275, 0.40821073], dtype=np.float32)
STD = np.array([0.26862954, 0.26130258, 0.27577711], dtype=np.float32)

# What a wrong picture usually shows instead of the thing.
OTHERS = (
    "a portrait of a person",
    "a person talking to the camera",
    "a person wearing a face mask",
    "a group of people",
    "an office meeting",
    "a car",
    "a road",
    "a building",
    "a bridge",
    "a city",
    "a landscape",
    "an animal",
    "food",
    "a document",
    "a logo",
    "text on a slide",
    "a cartoon",
    "an infographic",
    "smoke and fire",
    "a thermal camera image",
    "a storefront with a shop sign",
)
# A subject this close to the term is the term (« a car » for « vehicle »), not a wrong picture.
SAME = 0.8


@cache
def _model():
    from transformers import AutoTokenizer, CLIPModel

    model = CLIPModel.from_pretrained(MODEL, revision=REVISION, use_safetensors=True).eval()
    return model, AutoTokenizer.from_pretrained(MODEL, revision=REVISION)


def _unit(features) -> np.ndarray:
    v = features.numpy()
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


def _texts(texts: list[str]) -> np.ndarray:
    import torch

    model, tokenizer = _model()
    with torch.inference_mode():
        out = model.text_model(**tokenizer(texts, return_tensors="pt", padding=True, truncation=True))
        return _unit(model.text_projection(out.pooler_output))


@cache
def _others() -> np.ndarray:
    return _texts(list(OTHERS))


def has_bars(img: np.ndarray) -> bool:
    """Bandes noires (vieux 4:3 dans du 16:9, marge de numérisation) sur un des côtés.

    Une bande finit d'un coup, à la même colonne sur presque toute la hauteur ; un
    sujet sur fond noir (une capsule dans l'espace) n'a pas ce bord droit.
    """
    grey = img.mean(axis=2)
    for side in (grey, grey[:, ::-1], grey.T, grey.T[:, ::-1]):
        lit = np.flatnonzero(side.mean(axis=0) > 40)
        if lit.size == 0:
            continue
        x, width = int(lit[0]), side.shape[1]
        # A scan's margin is not quite black, but it is plain.
        if x < 0.04 * width or side[:, : x - 3].mean() > 24 or side[:, : x - 3].std() > 10:
            continue
        if ((side[:, min(x + 3, width - 1)] - side[:, x - 3]) > 24).mean() > 0.7:
            return True
    return False


def _read(path: str) -> np.ndarray | None:
    import cv2

    # imdecode, not imread: imread cannot open a path with accents on Windows.
    try:
        data = np.fromfile(path, dtype=np.uint8)
    except OSError:
        return None
    img = cv2.imdecode(data, cv2.IMREAD_COLOR) if data.size else None
    return img


def pixels(img: np.ndarray) -> np.ndarray:
    """Image BGR normalisée pour CLIP (carré central)."""
    import cv2

    h, w = img.shape[:2]
    k = SIZE / min(h, w)
    w, h = max(SIZE, round(w * k)), max(SIZE, round(h * k))
    img = cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA)
    y, x = (h - SIZE) // 2, (w - SIZE) // 2
    rgb = img[y : y + SIZE, x : x + SIZE, ::-1].astype(np.float32) / 255
    return ((rgb - MEAN) / STD).transpose(2, 0, 1)


def look(request: dict[str, Any]) -> list[dict[str, Any] | None]:
    """`{images, terms}` -> par image `{matches, other, otherLabel, bars}` (None si illisible).

    `matches` : ressemblance avec chaque terme ; `other` : avec le meilleur des sujets
    hors propos ; `bars` : bandes noires sur un côté.
    """
    import torch

    pictures = [_read(p) for p in request["images"]]
    ok = [p for p in pictures if p is not None]
    if not ok:
        return [None] * len(pictures)
    terms = _texts([f"a photo of {t}" for t in request["terms"]])
    others = _others()
    model, _ = _model()
    with torch.inference_mode():
        out = model.vision_model(pixel_values=torch.from_numpy(np.stack([pixels(p) for p in ok])))
        images = _unit(model.visual_projection(out.pooler_output))
    away = np.where((terms @ others.T).max(axis=0) >= SAME, -1.0, images @ others.T)
    results = iter(
        {
            "matches": [float(m) for m in row],
            "other": float(o.max()),
            "otherLabel": OTHERS[int(o.argmax())],
            "bars": has_bars(p),
        }
        for row, o, p in zip(images @ terms.T, away, ok, strict=True)
    )
    return [None if p is None else next(results) for p in pictures]
