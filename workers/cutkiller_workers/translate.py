"""Quelques mots traduits en anglais, sur la machine (opus-mt, Apache 2.0, sans clé).

Les bibliothèques d'images libres sont titrées en anglais et CLIP a appris l'anglais :
« bateau » n'y trouve rien, « vessel » si. Le montage, lui, reste dans sa langue.
"""

from __future__ import annotations

import warnings
from functools import cache
from typing import Any

from .device import from_disk

# Language spoken -> pinned model.
MODELS = {"fr": ("Helsinki-NLP/opus-mt-fr-en", "c4aed37b318c763fd177aa449b44e3b783cc6c02")}

# Translations kept for a word, among those the model hesitates between.
WORDS = 3
BEAMS = 6


@cache
def _model(language: str):
    from transformers import MarianMTModel, MarianTokenizer

    name, revision = MODELS[language]

    def load(**where):
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")  # « Recommended: pip install sacremoses »: not needed here
            tokenizer = MarianTokenizer.from_pretrained(name, revision=revision, **where)
        model = MarianMTModel.from_pretrained(name, revision=revision, use_safetensors=True, **where).eval()
        return model, tokenizer

    return from_disk(load)


def clean(text: str) -> str:
    """« The vessels. » -> « vessels » : ni article ni point, un mot commun sans majuscule initiale."""
    # « Beirut (United States of America) »: an aside the model adds.
    text = text.split("(")[0].strip().strip(".!?;:,\"'«» ").strip()
    for article in ("the ", "a ", "an "):
        if text.lower().startswith(article):
            text = text[len(article) :]
    return text


def distinct(options: list[str]) -> list[str]:
    """Au plus `WORDS` traductions différentes, la meilleure d'abord (« ship » et « ships » n'en font qu'une)."""
    out: dict[str, str] = {}
    for o in options:
        # « - home », « and children »: a scrap of the sentences the model learnt.
        if o and o[0].isalnum() and not o.lower().startswith("and "):
            out.setdefault(o.lower().rstrip("s"), o)
    return list(out.values())[:WORDS]


def translate(request: dict[str, Any]) -> list[list[str]]:
    """`{texts, language}` -> pour chaque texte, ses traductions en anglais, la meilleure d'abord.

    Plusieurs, parce que les titres choisissent : « bateaux » est « vessels » pour le modèle,
    « ships » ou « boats » pour les photographes. Langue sans modèle : le texte lui-même.
    """
    texts = [str(t) for t in request["texts"]]
    language = str(request.get("language") or "")[:2].lower()
    if not texts or language not in MODELS:
        return [[t] for t in texts]
    import torch

    model, tokenizer = _model(language)
    batch = tokenizer(texts, return_tensors="pt", padding=True, truncation=True, max_length=64)
    with torch.inference_mode():
        out = model.generate(**batch, num_beams=8, num_return_sequences=BEAMS, max_length=32)
    done = [clean(t) for t in tokenizer.batch_decode(out, skip_special_tokens=True)]
    result = []
    for i, t in enumerate(texts):
        options = done[i * BEAMS : (i + 1) * BEAMS]
        # A common word stays one: « journaux » gives « Newspapers ».
        if t == t.lower():
            options = [o.lower() for o in options]
        result.append(distinct(options) or [t])
    return result
