"""Accorder les plans d'une même scène : lesquels vont ensemble, lequel sert de référence, et de combien rapprocher les autres.

Cohérents, pas identiques : chaque plan fait une partie du chemin, dans des limites, et garde ce qui lui est propre.
Un plan d'une autre lumière (la nuit, un couchant) n'est jamais ramené vers les autres.
"""

from __future__ import annotations

from typing import Any

import numpy as np

# How alike two shots are, their light and colours set aside. On 87 filmed shots, one picture each, the same
# place framed otherwise was over 0.80 three times in four, two places under 0.72 nineteen times in twenty.
# The nearest of three pictures each scores higher (0.82 became 0.89), hence higher bars; tried on 12 shots.
ALIKE, ALIKE_NEXT = 0.86, 0.83
# A scene is cut back to within so many shots.
APART = 6
# Of the way to the reference, and the most a shot is moved.
SHARE = 0.7
MOST = {"exposure": 1.0, "temperature": 1.2, "tint": 0.5}
RATIO = (0.85, 1.18)
# Under this, two shots already go together: nothing is touched for a figure nobody sees.
SEEN = {"exposure": 0.25, "colour": 3.0, "contrast": 0.12, "saturation": 0.25}
# Over this, it is another hour or another place, whatever is in the picture.
OTHER = {"exposure": 2.6, "colour": 34.0}
NIGHT = 0.12


def plain(frame: np.ndarray) -> np.ndarray:
    """L'image sans sa lumière ni ses couleurs (gris, même milieu) : ce qu'elle montre, pas comment c'est filmé."""
    import cv2

    grey = cv2.cvtColor(frame, cv2.COLOR_RGB2GRAY).astype(float)
    low, high = np.percentile(grey, [1, 99])
    grey = np.clip((grey - low) / max(high - low, 12), 0, 1)
    middle = float(np.clip(np.median(grey), 0.02, 0.98))
    grey = grey ** np.clip(np.log(0.45) / np.log(middle), 0.4, 2.5)
    return cv2.cvtColor((grey * 255).astype(np.uint8), cv2.COLOR_GRAY2BGR)


def alike(shots: list[np.ndarray]) -> np.ndarray:
    """La ressemblance de ce que montrent des plans, deux à deux : celle de leurs images les plus proches, trois chacun."""
    import torch

    from .look import _model, _unit, pixels

    model, _ = _model()
    frames = [shot[i] for shot in shots for i in np.linspace(0, len(shot) - 1, 3).round().astype(int)]
    out = []
    with torch.inference_mode():
        for i in range(0, len(frames), 16):
            batch = torch.from_numpy(np.stack([pixels(plain(f)) for f in frames[i : i + 16]]))
            seen = model.vision_model(pixel_values=batch).pooler_output
            out.append(_unit(model.visual_projection(seen)))
    known = np.concatenate(out)
    n = len(shots)
    return (known @ known.T).reshape(n, 3, n, 3).max(axis=(1, 3))


def _levels(seen: dict[str, Any]) -> np.ndarray:
    """Les niveaux d'un plan, en diaphragmes : ses gris sombres, moyens et clairs."""
    p, bars = seen["levels"], np.cumsum(seen["histogram"])
    low, high = np.interp([0.25, 0.75], bars / bars[-1], np.arange(1, len(bars) + 1) / len(bars))
    return np.log2(np.maximum([low, p["p50"], high, p["p95"]], 0.02)) * 2.4


def cast(a: dict[str, Any], b: dict[str, Any]) -> float:
    """L'écart de couleur entre deux lumières, lu sur les gris (Lab)."""
    wa, wb = a["white_balance"], b["white_balance"]
    return float(np.hypot(wa["temperature"] - wb["temperature"], wa["tint"] - wb["tint"]))


def apart(a: dict[str, Any], b: dict[str, Any]) -> dict[str, float]:
    """Ce qui sépare deux plans, chaque écart à part : lumière (diaph.), couleur de la lumière (Lab), contraste, saturation."""
    ratio = lambda x, y: abs(float(np.log2(max(x, 1e-3) / max(y, 1e-3))))
    return {
        "exposure": round(abs(float(np.median(_levels(a) - _levels(b)))), 2),
        "colour": round(cast(a, b), 1),
        "contrast": round(ratio(a["contrast"]["spread"], b["contrast"]["spread"]), 2),
        "saturation": round(ratio(a["saturation"]["mean_chroma"] + 4, b["saturation"]["mean_chroma"] + 4), 2),
    }


def _night(seen: dict[str, Any]) -> bool:
    return seen["levels"]["p50"] < NIGHT


def other_light(a: dict[str, Any], b: dict[str, Any]) -> bool:
    """Deux moments, pas deux réglages : la nuit et le jour, le couchant et midi, le noir et blanc et la couleur."""
    far = apart(a, b)
    grey = [s["saturation"]["status"] == "black_and_white" for s in (a, b)]
    nights = _night(a) != _night(b) and far["exposure"] > 1.6
    return nights or grey[0] != grey[1] or any(far[k] > most for k, most in OTHER.items())


def scenes(likeness: np.ndarray, seen: list[dict[str, Any]]) -> list[int]:
    """Le numéro de scène de chaque plan : il rejoint une scène proche s'il ressemble à tous ses plans, sous la même lumière."""
    found: list[list[int]] = []
    for i in range(len(seen)):
        best, most = None, 0.0
        for scene in found:
            if i - scene[-1] > APART or any(other_light(seen[i], seen[j]) for j in scene):
                continue
            near = float(np.mean([likeness[i, j] for j in scene]))
            if near >= (ALIKE_NEXT if scene[-1] == i - 1 else ALIKE) and near > most:
                best, most = scene, near
        if best is None:
            found.append([i])
        else:
            best.append(i)
    return [next(k for k, scene in enumerate(found) if i in scene) for i in range(len(seen))]


def reference(shots: list[dict[str, Any]], lengths: list[float], done: list[dict[str, float]]) -> int:
    """Le plan le plus sain et le plus proche des autres : celui vers qui il y a le moins de chemin à faire."""

    def cost(i: int) -> float:
        s = shots[i]
        away = [apart(s, o) for k, o in enumerate(shots) if k != i]
        far = np.mean([sum(min(a[k] / SEEN[k], 6) for k in SEEN) for a in away]) if away else 0.0
        light, balance = s["exposure"], s["white_balance"]
        ill = 40 * light["largest_highlight_clipping"] + 40 * light["shadow_clipping"]
        ill += 6 * (light["status"] in ("overexposed", "underexposed")) + 4 * (
            balance["kind"] == "accidental"
        )
        # The colour of the light is read off the greys: without any, it is a poor guide for the others.
        ill += 4 * (balance["neutral_share"] < 0.12)
        # Pushed the least: what was filmed right needed nothing.
        ill += 3 * abs(done[i]["exposure"]) + 2 * abs(done[i]["temperature"])
        # Between shots as far from each other, the one whose greys are grey.
        ill += float(np.hypot(balance["temperature"], balance["tint"])) / 5
        skin = s["skin"]
        ill += 0 if skin is None else -1 if skin["natural_hue"] else 6
        return float(far + ill - 0.3 * min(lengths[i], 5))

    return min(range(len(shots)), key=cost)


# The settings that act on each gap.
ACTS = {
    "exposure": ("exposure",),
    "colour": ("temperature", "tint"),
    "contrast": ("contrast",),
    "saturation": ("saturation",),
}
FACTORS = ("contrast", "saturation")


def _sure(seen: dict[str, Any], to: dict[str, Any]) -> dict[str, float]:
    """À quel point chaque écart vient de la lumière, et pas de ce qui est dans l'image."""
    gaps = _levels(to) - _levels(seen)
    greys = min(s["white_balance"]["neutral_share"] for s in (seen, to))
    skins = seen["skin"] and to["skin"] and (seen["skin"], to["skin"])
    # With a face in both, each step is checked on skin: it can go all the way.
    colour = 1.0 if skins else float(np.clip(greys / 0.25, 0.3, 1))
    # Two lights of their own in a picture is a choice: its colours are left alone.
    if seen["white_balance"]["kind"] == "artistic":
        colour = 0.0
    # Brighter in the lights and darker in the shades is contrast, or another framing.
    light = abs(float(np.sign(gaps).mean()))
    # The picture says darker and the face says lighter: nothing is sure enough to be moved.
    if skins and np.sign(skins[1]["lightness"] - skins[0]["lightness"]) != np.sign(np.median(gaps)):
        light = 0.0
    return {
        "exposure": light,
        "colour": colour,
        "contrast": 0.5,
        "saturation": 0.5,
    }


def _step(seen: dict[str, Any], to: dict[str, Any], part: dict[str, float]) -> dict[str, float]:
    """Les réglages qui font cette part du chemin vers la référence, pour chaque écart."""
    from .colour_correct import balance_of

    out: dict[str, float] = {}
    if "exposure" in part:
        out["exposure"] = part["exposure"] * float(np.median(_levels(to) - _levels(seen)))
    if "colour" in part:
        mine, theirs = (
            balance_of(s["white_balance"]["recommendation"]["gains_to_neutral"]) for s in (seen, to)
        )
        out["temperature"], out["tint"] = (
            part["colour"] * (m - t) for m, t in zip(mine, theirs, strict=True)
        )
    for k, value in (("contrast", "spread"), ("saturation", "mean_chroma")):
        if k in part:
            out[k] = float(((to[k][value] + 1e-3) / (seen[k][value] + 1e-3)) ** part[k])
    return out


def _held(c: dict[str, float], base: dict[str, float], more: dict[str, float]) -> dict[str, float]:
    """Ces réglages ajoutés, sans que le plan s'éloigne des siens de plus que permis."""
    from .colour_correct import settled

    out = dict(c)
    for k, v in more.items():
        if k in FACTORS:
            out[k] = base[k] * float(np.clip(c[k] * v / base[k], *RATIO))
        else:
            out[k] = base[k] + float(np.clip(c[k] + v - base[k], -MOST[k], MOST[k]))
    return settled(out)


def _spoilt(seen: dict[str, Any], after: dict[str, Any], to: dict[str, Any]) -> bool:
    from .colour_correct import _worse

    skin, made, other = seen["skin"], after["skin"], to["skin"]
    if _worse(seen, after):
        return True
    if skin is None:
        return False
    if made is None:
        return True
    # Skin that was right stays right: neither another hue, nor another complexion.
    if skin["natural_hue"] and not made["natural_hue"]:
        return True
    away = 0 if other is None else abs(made["hue"] - other["hue"]) - abs(skin["hue"] - other["hue"])
    return away > 2 or abs(made["lightness"] - skin["lightness"]) > 9


def _as_exposed(
    frames: np.ndarray,
    c: dict[str, float],
    seen: dict[str, Any],
    to: dict[str, Any],
    theirs: dict[str, float],
) -> tuple[dict[str, float], dict[str, Any]]:
    """Deux visages sous la même lumière reçoivent à peu près la même exposition, même si l'un remplit moins l'image."""
    from .colour_correct import apply
    from .colour_report import judge

    more = theirs["exposure"] - c["exposure"]
    if not (seen["skin"] and to["skin"]) or abs(more) < SEEN["exposure"]:
        return c, seen
    tried = _held(c, c, {"exposure": SHARE * more})
    now = judge(apply(tried, frames))
    gap = [abs(s["skin"]["lightness"] - to["skin"]["lightness"]) if s["skin"] else 100 for s in (seen, now)]
    return (tried, now) if gap[1] < gap[0] - 2 else (c, seen)


def matched(
    frames: np.ndarray,
    base: dict[str, float],
    seen: dict[str, Any],
    to: dict[str, Any],
    theirs: dict[str, float],
) -> tuple[dict[str, float], dict[str, Any]] | None:
    """Rapproche un plan (images telles que filmées, réglages, mesures corrigées) de sa référence, pas à pas.

    Chaque pas est remesuré : ce qui n'a pas rapproché le plan est défait et laissé. `None` si rien n'a servi.
    """
    from .colour_correct import apply
    from .colour_report import judge

    c, after = _as_exposed(frames, base, seen, to, theirs)
    seen = after
    start, sure = apart(seen, to), _sure(seen, to)
    # Where to stop: part of the way, or as soon as nobody would see the rest.
    until = {k: max(SEEN[k], (1 - SHARE * sure[k]) * start[k]) for k in SEEN}
    given_up, tries = set(), dict.fromkeys(SEEN, 0)
    for _ in range(10):
        far = apart(after, to)
        part = {k: 1 - until[k] / far[k] for k in SEEN if k not in given_up and far[k] > 1.1 * until[k]}
        if not part:
            break
        # The light first, then its colour: the others are read on what these leave.
        first = next(k for k in SEEN if k in part)
        tried = _held(c, base, _step(after, to, {first: part[first] / 2 ** tries[first]}))
        now = judge(apply(tried, frames))
        reached = apart(now, to)
        closer = reached[first] < far[first] - 0.3 * SEEN[first]
        # Lifted, a shot shows more of its colour, which comes next: it may drift by what is hardly seen.
        aside = all(reached[k] <= max(far[k], start[k]) + SEEN[k] for k in SEEN if k != first)
        if tried == c or not closer or not aside or _spoilt(seen, now, to):
            # Too far for this picture: half of it, a quarter, then as it was.
            tries[first] += 1
            if tries[first] > 2:
                given_up.add(first)
        else:
            c, after = tried, now
            if tries[first]:
                given_up.add(first)
    return None if c == base else (c, after)
