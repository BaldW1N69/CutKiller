"""Quelques mots traduits en anglais, sur la machine (opus-mt, Apache 2.0, sans clé).

Les bibliothèques d'images libres sont titrées en anglais et CLIP a appris l'anglais :
« bateau » n'y trouve rien, « vessel » si. Le montage, lui, reste dans sa langue.
"""

from __future__ import annotations

import warnings
from functools import cache
from typing import Any

# Language spoken -> pinned model.
MODELS = {"fr": ("Helsinki-NLP/opus-mt-fr-en", "c4aed37b318c763fd177aa449b44e3b783cc6c02")}


@cache
def _model(language: str):
    from transformers import MarianMTModel, MarianTokenizer

    name, revision = MODELS[language]
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")  # « Recommended: pip install sacremoses »: not needed here
        tokenizer = MarianTokenizer.from_pretrained(name, revision=revision)
    model = MarianMTModel.from_pretrained(name, revision=revision, use_safetensors=True).eval()
    return model, tokenizer


def clean(text: str) -> str:
    """« The vessels. » -> « vessels » : ni article ni point, un mot commun sans majuscule initiale."""
    text = text.strip().strip(".!?;:,\"'«» ").strip()
    for article in ("the ", "a ", "an "):
        if text.lower().startswith(article):
            text = text[len(article) :]
    return text


def translate(request: dict[str, Any]) -> list[str]:
    """`{texts, language}` -> les textes en anglais, dans l'ordre (inchangés si la langue n'est pas prévue)."""
    texts = [str(t) for t in request["texts"]]
    language = str(request.get("language") or "")[:2].lower()
    if not texts or language not in MODELS:
        return texts
    import torch

    model, tokenizer = _model(language)
    batch = tokenizer(texts, return_tensors="pt", padding=True, truncation=True, max_length=64)
    with torch.inference_mode():
        out = model.generate(**batch, num_beams=4, max_length=32)
    done = [clean(t) for t in tokenizer.batch_decode(out, skip_special_tokens=True)]
    # A common word stays one: « journaux » gives « Newspapers ».
    return [(d.lower() if t == t.lower() else d) if d else t for t, d in zip(texts, done, strict=True)]
