"""Workers d'analyse CutKiller : une tâche = une fonction pure JSON -> JSON."""

from __future__ import annotations

import os
import platform
from collections.abc import Callable
from pathlib import Path
from typing import Any

# One model cache, fixed before anything imports huggingface_hub (which reads
# HF_HOME once, at import): otherwise the aligner landed in ~/.cache/huggingface
# or in ~/.cache/cutkiller/hf depending on which task ran first, and was
# downloaded twice.
os.environ.setdefault("HF_HOME", str(Path.home() / ".cache" / "cutkiller" / "hf"))

Task = Callable[[dict[str, Any]], Any]


def ping(request: dict[str, Any]) -> dict[str, Any]:
    """Vérifie la chaîne Node -> Python et renvoie la requête reçue."""
    return {"echo": request, "python": platform.python_version()}


def _transcribe(request: dict[str, Any]) -> Any:
    from .transcribe import transcribe

    return transcribe(request)


def _vad(request: dict[str, Any]) -> Any:
    from .vad import vad

    return vad(request)


def _beats(request: dict[str, Any]) -> Any:
    from .beats import beats

    return beats(request)


def _prosody(request: dict[str, Any]) -> Any:
    from .prosody import prosody

    return prosody(request)


def _align(request: dict[str, Any]) -> Any:
    """Alignement forcé d'un texte connu (mots avec position approximative) sur un audio."""
    from .align import RATE, align_words, noise_floor_db
    from .audio import load_mono

    words = [
        {"text": w["text"], "start": float(w["start"]), "end": float(w["end"])} for w in request["words"]
    ]
    floor = noise_floor_db(load_mono(request["floorPath"], RATE)) if request.get("floorPath") else None
    return {
        "words": align_words(request["path"], words, floor_db=floor, language=request.get("language", "fr"))
        if words
        else [],
        "floorDb": floor,
    }


def _subjects(request: dict[str, Any]) -> Any:
    from .subjects import subjects

    return subjects(request)


def _activity(request: dict[str, Any]) -> Any:
    from .activity import activity

    return activity(request)


def _shots(request: dict[str, Any]) -> Any:
    from .shots import shots

    return shots(request)


def _joins(request: dict[str, Any]) -> Any:
    from .joins import joins

    return joins(request)


def _look(request: dict[str, Any]) -> Any:
    from .look import look

    return look(request)


def _feel(request: dict[str, Any]) -> Any:
    from .look import feel

    return feel(request)


def _listen(request: dict[str, Any]) -> Any:
    from .listen import listen

    return listen(request)


def _translate(request: dict[str, Any]) -> Any:
    from .translate import translate

    return translate(request)


def _follow(request: dict[str, Any]) -> Any:
    from .follow import follow

    return follow(request)


def _matte(request: dict[str, Any]) -> Any:
    from .matte import matte

    return matte(request)


def _sky(request: dict[str, Any]) -> Any:
    from .sky import sky

    return sky(request)


def _thing(request: dict[str, Any]) -> Any:
    from .thing import thing

    return thing(request)


def _parts(request: dict[str, Any]) -> Any:
    from .parts import parts

    return parts(request)


def _points(request: dict[str, Any]) -> Any:
    from .parts import points

    return points(request)


def _clones(request: dict[str, Any]) -> Any:
    from .clones import clones

    return clones(request)


def _cutout(request: dict[str, Any]) -> Any:
    from .cutout import cutout

    return cutout(request)


def _colour_of(request: dict[str, Any]) -> Any:
    from .colour_in import identify

    return identify(request)


def _to_rec709(request: dict[str, Any]) -> Any:
    from .colour_in import convert

    return convert(request)


def _colour_report(request: dict[str, Any]) -> Any:
    from .colour_report import report

    return report(request)


def _camera(request: dict[str, Any]) -> Any:
    from .camera import camera

    return camera(request)


def _motion_check(request: dict[str, Any]) -> Any:
    from .motion_check import check

    return check(request)


def _colour_check(request: dict[str, Any]) -> Any:
    from .colour_check import check

    return check(request)


def _colour_correct(request: dict[str, Any]) -> Any:
    from .colour_correct import correct

    return correct(request)


def _camera_path(request: dict[str, Any]) -> Any:
    from .camera_path import camera_path

    return camera_path(request)


TASKS: dict[str, Task] = {
    "ping": ping,
    "transcribe": _transcribe,
    "vad": _vad,
    "beats": _beats,
    "prosody": _prosody,
    "align": _align,
    "subjects": _subjects,
    "activity": _activity,
    "shots": _shots,
    "joins": _joins,
    "look": _look,
    "feel": _feel,
    "listen": _listen,
    "follow": _follow,
    "matte": _matte,
    "clones": _clones,
    "sky": _sky,
    "thing": _thing,
    "parts": _parts,
    "points": _points,
    "colour-of": _colour_of,
    "to-rec709": _to_rec709,
    "colour-report": _colour_report,
    "camera": _camera,
    "camera-path": _camera_path,
    "colour-check": _colour_check,
    "motion-check": _motion_check,
    "colour-correct": _colour_correct,
    "cutout": _cutout,
    "translate": _translate,
}
