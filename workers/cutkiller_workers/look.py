"""Ce que montre une image : ressemble-t-elle au mot dit, ou à autre chose ?

CLIP ViT-B/32 (LAION, MIT) compare chaque image à « a photo of <terme> » et à une
liste de sujets hors propos (une voiture, un portrait, un immeuble…). Un titre qui
contient « space shuttle » peut montrer une Tesla garée devant le hangar : le titre
ment, l'image non.

Trois autres questions lui sont posées : est-ce une prise de vue, ou un carton de texte,
un graphique, un écran partagé ? Va-t-elle avec les phrases où le mot est dit (« Tesla »
la voiture, pas Nikola Tesla) ? Est-elle belle, ou sombre et floue ?
"""

from __future__ import annotations

from functools import cache
from typing import Any

import numpy as np

from .device import from_disk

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
# What was drawn, written or laid out, against what was filmed.
FLAT = (
    "a title card with text",
    "a NASA logo with text",
    "a screen with lines of text",
    "a dark blue slide with yellow text over a faded NASA logo",
    "a broadcast graphic with a headline",
    "a chart",
    "an old postcard",
    "a painting in a frame",
    "a poster",
    "a split screen of two pictures",
    "a collage of photos",
    "an advertisement with text",
    "a technical drawing",
    "a page of a book",
)
SHOT = (
    "a photo of a place",
    "a photo of a person",
    "a photo of an object",
    "a photo of a vehicle",
    "a photo of nature",
    "a photo of a room",
)
PLACE = ("a city", "a landscape", "a building", "a bridge", "a road")
NO_PLACE = (
    "a photo of an object",
    "a photo of a person",
    "a photo of a vehicle",
    "food",
    "a painting",
    "an animal",
)
# Two pairs: what is wanted, then what is not.
LOOKS = (
    "a beautiful professional photograph",
    "a sharp bright photo",
    "an ugly blurry amateur snapshot",
    "a dark blurry photo",
)
AGE = ("an old black and white photograph", "a color photograph")
# Under this strength of colour (Lab, 95th percentile) a picture is grey.
GREY = 3.0
# A subject this close to the term is the term (« a car » for « vehicle »), not a wrong picture.
SAME = 0.8


@cache
def _model():
    from transformers import AutoTokenizer, CLIPModel

    def load(**where):
        model = CLIPModel.from_pretrained(MODEL, revision=REVISION, use_safetensors=True, **where).eval()
        return model, AutoTokenizer.from_pretrained(MODEL, revision=REVISION, **where)

    return from_disk(load)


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
def _known(texts: tuple[str, ...]) -> np.ndarray:
    return _texts(list(texts))


def _others() -> np.ndarray:
    return _known(OTHERS)


def _best(images: np.ndarray, texts: tuple[str, ...]) -> np.ndarray:
    return (images @ _known(texts).T).max(axis=1)


def is_grey(img: np.ndarray) -> bool:
    """Sans couleur : un film d'archives, une vieille photo (une capsule dans la nuit en garde un peu)."""
    import cv2

    small = cv2.resize(img, (128, 128), interpolation=cv2.INTER_AREA)
    lab = cv2.cvtColor(small, cv2.COLOR_BGR2LAB).astype(np.float32)
    return float(np.percentile(np.hypot(lab[..., 1] - 128, lab[..., 2] - 128), 95)) < GREY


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
    """`{images, terms, context?}` -> par image `{matches, other, otherLabel, bars, flat, archive,
    place, beauty, context?}` (None si illisible).

    `matches` : ressemblance avec chaque terme ; `other` : avec le meilleur des sujets
    hors propos ; `bars` : bandes noires sur un côté ; `flat` : de combien elle ressemble plus à
    un carton, un graphique ou un collage qu'à une prise de vue ; `archive` : noir et blanc ;
    `place` : de combien elle montre un lieu plutôt qu'une chose ; `beauty` : belle et nette
    plutôt que sombre et floue ; `context` : ressemblance avec les phrases où le mot est dit.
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
    flat = _best(images, FLAT) - _best(images, SHOT)
    place = _best(images, PLACE) - _best(images, NO_PLACE)
    looks = images @ _known(LOOKS).T
    beauty = looks[:, 0] + looks[:, 1] - looks[:, 2] - looks[:, 3]
    age = images @ _known(AGE).T
    said = request.get("context") or []
    fits = (images @ _texts(said).T).max(axis=1) if said else None
    results = iter(
        {
            "matches": [float(m) for m in row],
            "other": float(o.max()),
            "otherLabel": OTHERS[int(o.argmax())],
            "bars": has_bars(p),
            "flat": float(flat[k]),
            "archive": bool(is_grey(p) and age[k, 0] > age[k, 1] - 0.03),
            "place": float(place[k]),
            "beauty": float(beauty[k]),
            **({"context": float(fits[k])} if fits is not None else {}),
        }
        for k, (row, o, p) in enumerate(zip(images @ terms.T, away, ok, strict=True))
    )
    return [None if p is None else next(results) for p in pictures]


#: Words for a picture of each mood of `listen.MOODS`, then the usual likeness of a picture to them and its
#: spread, over 160 pictures of every kind.
FEEL = {
    "dark": (("a dark menacing picture", "a gloomy picture at night"), 0.130, 0.040),
    "sad": (("a sad melancholic picture", "a lonely grey picture in the rain"), 0.127, 0.040),
    "dreamy": (("a dreamy romantic picture", "a soft picture at sunset"), 0.122, 0.038),
    "calm": (("a calm peaceful picture", "a quiet still landscape"), 0.140, 0.040),
    "happy": (("a happy joyful picture", "a bright colourful picture in the sun"), 0.139, 0.030),
    "epic": (("an epic grandiose picture", "a huge spectacular view"), 0.184, 0.035),
    "intense": (("an intense violent picture", "an explosion with fire and smoke"), 0.122, 0.027),
}


def _frame(path: str, t: float) -> np.ndarray | None:
    import os
    import subprocess

    import cv2

    from .audio import media_input

    ffmpeg = os.environ.get("CUTKILLER_FFMPEG", "ffmpeg")
    cmd = [ffmpeg, "-v", "error", "-nostdin", "-ss", f"{t:.3f}", *media_input(path)]
    cmd += ["-frames:v", "1", "-vf", f"scale=-2:{SIZE}", "-f", "image2pipe", "-c:v", "png", "-"]
    out = subprocess.run(cmd, capture_output=True, check=False).stdout
    return cv2.imdecode(np.frombuffer(out, np.uint8), cv2.IMREAD_COLOR) if out else None


def feel(request: dict[str, Any]) -> list[list[dict[str, Any]]]:
    """`{shots: [{path, at: [seconds]}], words?}` -> for each shot, for each of its instants that can
    be read, `{t, mood: {dark, sad…}, words?}`: how far each mood is from what pictures usually show
    (0: as any, 1: clearly), and how much it looks like each word."""
    from concurrent.futures import ThreadPoolExecutor

    import torch

    wanted = [(i, shot["path"], float(t)) for i, shot in enumerate(request["shots"]) for t in shot["at"]]
    with ThreadPoolExecutor(4) as pool:
        frames = list(pool.map(lambda w: _frame(w[1], w[2]), wanted))
    seen = [(i, t, f) for (i, _, t), f in zip(wanted, frames, strict=True) if f is not None]
    out: list[list[dict[str, Any]]] = [[] for _ in request["shots"]]
    if not seen:
        return out
    model, _ = _model()
    with torch.inference_mode():
        batch = torch.from_numpy(np.stack([pixels(f) for _, _, f in seen]))
        images = _unit(model.visual_projection(model.vision_model(pixel_values=batch).pooler_output))
    moods = {}
    for name, (texts, usual, spread) in FEEL.items():
        middle = _known(texts).mean(axis=0)
        moods[name] = (images @ (middle / np.linalg.norm(middle)) - usual) / spread
    words = request.get("words") or []
    likes = images @ _texts([f"a photo of {w}" for w in words]).T if words else None
    for k, (i, t, _) in enumerate(seen):
        one = {"t": round(t, 3), "mood": {n: round(float(v[k]), 2) for n, v in moods.items()}}
        if likes is not None:
            one["words"] = {w: round(float(v), 3) for w, v in zip(words, likes[k], strict=True)}
        out[i].append(one)
    return out
