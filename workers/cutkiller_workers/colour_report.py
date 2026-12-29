"""Un rapport de couleur par plan : exposition, balance des blancs, saturation, contraste, peau, stabilité.

Des mesures séparées, chacune avec sa confiance ; jamais une note d'ensemble qui cacherait un défaut grave.
Rien n'est corrigé ici : le rapport dit ce qui est vu, et ce qu'une correction prudente ferait.
La vidéo doit être en Rec.709 (`colour_in.py`) : les seuils n'ont pas de sens sur une image log ou HDR.
"""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
from itertools import pairwise
from pathlib import Path
from typing import Any

import numpy as np

from .colour_in import _LUMA_709, _matrix, _stream
from .shots import FPS, _frames, shots
from .subjects import _detector, _skin

WIDTH = 640
PER_SHOT = 5
FLICKER = 0.015
BURNT, BLOCKED = 0.97, 0.012  # luma of a lost white; brightest channel of a lost black
# What a well-lit picture holds: something nearly white, and middle tones in the middle.
WHITE, MIDDLE = 0.80, 0.42
# How far the middle tones may be lifted. On 22 shots darkened by 2 stops, the worst comes back within 8 (Lab), not 22.
BRIGHT = 0.58
# Skin of every complexion has much the same hue (Lab, degrees); its lightness tells nothing of the exposure.
SKIN_HUE = (25.0, 75.0)
PERCENTILES = (1, 5, 25, 50, 75, 95, 99)


def _linear(v: Any) -> Any:
    return np.asarray(v, float) ** 2.4


def _part(v: float) -> float:
    return round(float(np.clip(v, 0, 1)), 3)


def _lab(rgb: np.ndarray) -> np.ndarray:
    import cv2

    flat = np.ascontiguousarray(rgb, np.float32).reshape(-1, 1, 3)
    return cv2.cvtColor(flat, cv2.COLOR_RGB2LAB).reshape(-1, 3)


def without_bars(frames: np.ndarray) -> np.ndarray:
    """Sans ses bandes noires : deux bords opposés, noirs sur toutes les images, de même épaisseur."""
    lit = frames.max((0, 3)) > 0.05
    for axis in (1, 0):
        some = np.flatnonzero(lit.any(axis))
        if len(some) == 0:
            return frames
        size = lit.shape[1 - axis]
        first, last = int(some[0]), int(some[-1]) + 1
        if first >= 0.02 * size and abs(first - (size - last)) <= max(2, 0.01 * size):
            frames = frames.take(range(first, last), axis=2 - axis)
            lit = lit.take(range(first, last), axis=1 - axis)
    return frames


def _largest(mask: np.ndarray) -> float:
    """Part de l'image prise par la plus grande tache : une fenêtre brûlée n'est pas mille reflets."""
    import cv2

    count, _, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=8)
    return float(stats[1:, cv2.CC_STAT_AREA].max() / mask.size) if count > 1 else 0.0


def exposure(frames: np.ndarray) -> dict[str, Any]:
    luma = frames @ _LUMA_709
    each = np.percentile(luma.reshape(len(luma), -1), PERCENTILES, axis=1)
    p = dict(zip(PERCENTILES, np.median(each, axis=1).tolist(), strict=True))
    burnt = float((luma >= BURNT).mean())
    blocked = float((frames.max(-1) <= BLOCKED).mean())
    patch = float(np.median([_largest(one >= BURNT) for one in luma]))
    # Room above and below, in stops, before the picture has its white, or its middle tones, in place.
    to_white = float(np.log2(_linear(WHITE) / max(_linear(p[99]), 1e-5)))
    to_middle = float(np.log2(_linear(MIDDLE) / max(_linear(p[50]), 1e-5)))
    status, severity, stops, sure = "balanced", 0.0, 0.0, 0.8
    # A lamp, a sign, a rear light: small, but as bright as the picture goes.
    lamps = float((frames.max(-1) >= 0.9).mean()) > 0.001
    if to_white > 0.5 and to_middle > 0.5 and not lamps:
        # Dark, and nothing bright in it. A night with its lamps is dark on purpose.
        status, stops = "underexposed", min(to_white, to_middle + 2.4 * np.log2(BRIGHT / MIDDLE), 2.5)
        severity, sure = stops / 2.5, 0.6 + 0.3 * min(1, to_white / 1.5)
    elif patch > 0.02 and p[50] > 0.55:
        status, stops = "overexposed", max(to_middle, -1.5)
        severity, sure = max(burnt / 0.3, -stops / 1.5), 0.6 + 0.3 * min(1, patch / 0.1)
    elif patch > 0.02 and blocked + float((luma < 0.05).mean()) > 0.2:
        status, severity, sure = "high_contrast", patch / 0.2, 0.6
    elif p[50] < 0.25:
        status, sure = "low_key", 0.85 - 0.35 * min(1, max(0.0, to_white) / 2)
    elif p[50] > 0.7:
        status, stops, severity, sure = "high_key", 0.0, burnt / 0.4, 0.5
    if status in ("balanced", "low_key"):
        severity = patch / 0.2
    # The shade can be lifted where it still holds something, white eased where it is not lost yet.
    deep = float(((luma < 0.12) & (frames.max(-1) > BLOCKED)).mean())
    bright = float(((luma > 0.88) & (luma < BURNT)).mean())
    spread = float(np.std(each[3])) if len(each[3]) > 1 else 0.0
    return {
        "status": status,
        "severity": _part(severity),
        "shadow_clipping": round(blocked, 4),
        "highlight_clipping": round(burnt, 4),
        "largest_highlight_clipping": round(patch, 4),
        "recommendation": {
            "exposure_compensation": round(stops, 2),
            "shadow_recovery": 0.0 if status == "low_key" else _part((deep - 0.15) / 0.6),
            "highlight_recovery": _part((bright + burnt - 0.03) / 0.3),
        },
        "confidence": _part(sure - 2 * spread),
        "percentiles": {f"p{k}": round(v, 3) for k, v in p.items()},
    }


def _shown(ratio: np.ndarray) -> np.ndarray:
    """La lumière donnée par ses rapports rouge/vert et bleu/vert (log2), en a, b de Lab sur un gris moyen."""
    light = 2.0 ** np.array([ratio[0], 0.0, ratio[1]])
    light *= _linear(0.65) / (light @ _LUMA_709)
    return _lab(np.clip(light, 0, 1)[None] ** (1 / 2.4))[0, 1:]


def _cast(rgb: np.ndarray) -> tuple[np.ndarray, float]:
    """La couleur de la lumière, lue sur les gris (rapports log2 au vert), et la part de l'image qui est grise sous elle.

    En rapports, une même lumière donne la même valeur sur un gris clair et sur un gris sombre.
    """
    if len(rgb) < 200:
        return np.zeros(2), 0.0
    light = np.maximum(_linear(rgb), 1e-5)
    ratios = np.log2(light[:, [0, 2]] / light[:, 1:2])
    # A first guess on the brightest things (shades of grey), then on what stays near it.
    at = (light**6).mean(0) ** (1 / 6)
    centre = np.log2(at[[0, 2]] / at[1])
    near = np.ones(len(rgb), bool)
    for reach in (1.2, 0.8, 0.5):
        near = np.hypot(*(ratios - centre).T) < reach
        if near.sum() < 50:
            return centre, 0.0
        centre = np.median(ratios[near], axis=0)
    return centre, float(near.mean())


def white_balance(frames: np.ndarray, light: str, skin: dict[str, Any] | None) -> dict[str, Any]:
    luma = frames @ _LUMA_709
    seen = (luma > 0.1) & (luma < 0.93) & (frames.max(-1) < 0.985)
    # Where there is detail: a plain sky is blue, which says nothing of the light.
    down, across = np.gradient(luma, axis=(1, 2))
    detailed = seen & (np.hypot(down, across) > 0.015)
    enough = detailed.mean() > 0.04
    seen = detailed if enough else seen
    rgb, luma = frames[seen], luma[seen]
    ratio, grey = _cast(rgb)
    whole = _shown(ratio)
    edges = np.percentile(luma, [35, 70]) if len(luma) else (0, 0)
    ends = [_cast(rgb[luma < edges[0]]), _cast(rgb[luma > edges[1]])]
    dark, bright = ((_shown(at), share) for at, share in ends)
    size, split = float(np.hypot(*whole)), float(np.hypot(*(bright[0] - dark[0])))
    split = split if min(dark[1], bright[1]) > 0.08 else 0.0
    sure = (0.35 if enough else 0.15) + 0.5 * min(1, grey / 0.4)
    names = {(0, 1): "magenta", (0, -1): "green", (1, 1): "warm", (1, -1): "cool"}
    axis = int(abs(whole[1]) >= abs(whole[0]))
    hue = names[(axis, 1 if whole[axis] > 0 else -1)]
    # A face half seen, or in the dark, proves nothing.
    if skin is not None and (skin["seen_in"] < 0.6 or skin["lightness"] < 25):
        skin = None
    off_skin = skin is not None and not SKIN_HUE[0] <= skin["hue"] <= SKIN_HUE[1]
    if size < 5:
        kind, hue = "none", "neutral"
    elif grey < 0.12:
        # A forest, a neon street: colour everywhere, no grey to tell the light from the things.
        kind, sure = "uncertain", 0.2
    elif split > 14 and float(np.dot(bright[0], dark[0])) < 0:
        kind = "artistic"
    elif off_skin:
        # Skin has one hue whatever its complexion: this one is not of this world.
        kind = "accidental"
    elif light in ("low_key", "underexposed"):
        # By night, every lamp has its colour.
        kind, sure = "natural", sure * 0.6
    elif skin is not None:
        kind, sure = "natural", sure * 0.8
    elif axis == 0 and size > 8 and sure >= 0.7:
        # Neither the sun, nor the sky, nor a bulb is green or pink.
        kind = "accidental"
    else:
        # Warm or cool by day: the camera, or the hour? Figures cannot tell a sunset; someone looks.
        kind, sure = "uncertain", sure * 0.6
    # What brings the greys back to grey, at the same brightness.
    gains = 2.0 ** -np.array([ratio[0], 0.0, ratio[1]])
    gains *= (1 / gains) @ _LUMA_709
    return {
        "status": hue,
        "kind": kind,
        "severity": _part((size - 5) / 25) if kind == "accidental" else 0.0,
        "temperature": round(float(whole[1]), 1),
        "tint": round(float(whole[0]), 1),
        "shadows": [round(float(v), 1) for v in dark[0]],
        "highlights": [round(float(v), 1) for v in bright[0]],
        "neutral_share": round(grey, 3),
        "recommendation": {
            "gains": [round(float(g), 3) for g in gains] if kind == "accidental" else [1.0, 1.0, 1.0],
            "gains_to_neutral": [round(float(g), 3) for g in gains],
        },
        "confidence": _part(sure),
    }


HUES = ("red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink")
_HUE_FROM = (15, 50, 80, 110, 175, 230, 290, 330)  # Lab degrees where each begins; red from 15


def saturation(frames: np.ndarray) -> dict[str, Any]:
    lab = _lab(frames.reshape(-1, 3))
    chroma = np.hypot(lab[:, 1], lab[:, 2])
    usual, vivid = float(chroma.mean()), float(np.percentile(chroma, 95))
    rgb = frames.reshape(-1, 3)
    cut = float((((rgb.max(-1) >= 0.99) | (rgb.min(-1) <= 0.004)) & (chroma > 60)).mean())
    status = (
        "black_and_white"
        if vivid < 4
        else "excessive"
        if cut > 0.08 or usual > 48
        else "vivid"
        if usual > 28
        else "muted"
        if vivid < 16
        else "natural"
    )
    hue = np.degrees(np.arctan2(lab[:, 2], lab[:, 1])) % 360
    strong = chroma > 12
    bins = np.searchsorted(_HUE_FROM, hue[strong], side="right") - 1
    weights = np.bincount(bins % 8, chroma[strong], 8) / max(chroma.sum(), 1e-6)
    # Under 15 degrees, a hue belongs to pink (the last one).
    top = [i for i in np.argsort(-weights)[:3] if weights[i] > 0.05]
    return {
        "status": status,
        "severity": _part(max(cut / 0.25, (usual - 40) / 30)) if status == "excessive" else 0.0,
        "mean_chroma": round(usual, 1),
        "vivid_chroma": round(vivid, 1),
        "colour_clipping": round(cut, 4),
        "dominant": [{"hue": HUES[i], "share": round(float(weights[i]), 2)} for i in top],
        "recommendation": {"saturation": round(max(-0.4, 40 / max(usual, 1) - 1), 2) if usual > 48 else 0.0},
        "confidence": 0.8,
    }


def contrast(p: dict[str, float]) -> dict[str, Any]:
    spread = p["p95"] - p["p5"]
    status = "flat" if spread < 0.35 else "strong" if spread > 0.8 else "normal"
    stops = float(np.log2(max(_linear(p["p99"]), 1e-5) / max(_linear(p["p1"]), 2e-4)))
    return {
        "status": status,
        "spread": round(spread, 3),
        "dynamic_range_stops": round(stops, 1),
        "black_level": p["p1"],
        "white_level": p["p99"],
    }


def skin_of(frames: np.ndarray) -> dict[str, Any] | None:
    """La peau des visages vus : sa teinte, ce qu'elle a de brûlé, et si le jour est derrière."""
    h, w = frames.shape[1:3]
    found, lost, behind = [], [], []
    for frame in frames:
        bgr = np.ascontiguousarray((frame[..., ::-1] * 255).round().astype(np.uint8))
        faces = _detector(w, h).detect(bgr)[1]
        if faces is None:
            continue
        face = max(faces, key=lambda f: f[2] * f[3])
        if face[2] < 0.03 * w or face[14] < 0.85:
            continue
        found.append(_skin(bgr, face))
        x, y, fw, fh = (int(max(0, v)) for v in face[:4])
        inside = frame[y : y + fh, x : x + fw]
        lost.append(float((inside.max(-1) >= 0.985).mean()))
        behind.append(float(np.median(frame @ _LUMA_709) - np.median(inside @ _LUMA_709)))
    if len(found) < max(1, len(frames) // 3):
        return None
    lightness, a, b = _lab(np.median(found, axis=0)[None])[0]
    hue = float(np.degrees(np.arctan2(b, a)))
    return {
        "seen_in": round(len(found) / len(frames), 2),
        "lightness": round(float(lightness), 1),
        "hue": round(hue, 1),
        "natural_hue": SKIN_HUE[0] <= hue <= SKIN_HUE[1],
        "clipping": round(float(np.median(lost)), 3),
        "backlit": bool(np.median(behind) > 0.2),
    }


def stability(luma: list[float], motion: list[float]) -> dict[str, Any]:
    """La lumière change-t-elle dans le plan ? À 6 images par seconde : un scintillement plus rapide se devine seulement."""
    if len(luma) < 6:
        return {"status": "too_short", "drift": 0.0, "flicker": 0.0}
    v = np.array(luma)
    third = max(1, len(v) // 3)
    drift = float(np.median(v[-third:]) - np.median(v[:third]))
    jitter = float(np.median(np.abs(v[1:-1] - (v[:-2] + v[2:]) / 2)))
    still = float(np.median(motion)) < 0.05
    status = "flicker" if jitter > FLICKER and still else "light_change" if abs(drift) > 0.08 else "steady"
    return {"status": status, "drift": round(drift, 3), "flicker": round(jitter, 4)}


def scopes(frame: np.ndarray, out: Path) -> str:
    """L'image, ses zones perdues (rouge : blanc brûlé, bleu : noir bouché), sa parade RVB et son vectorscope."""
    import cv2

    h = 270
    w = round(frame.shape[1] * h / frame.shape[0])
    small = cv2.resize(frame.astype(np.float32), (w, h), interpolation=cv2.INTER_AREA)
    marked = np.repeat((small @ _LUMA_709.astype(np.float32))[..., None], 3, -1) * 0.6
    lost = cv2.resize(((frame @ _LUMA_709) >= BURNT).astype(np.float32), (w, h), interpolation=cv2.INTER_AREA)
    dead = cv2.resize((frame.max(-1) <= BLOCKED).astype(np.float32), (w, h), interpolation=cv2.INTER_AREA)
    marked[lost > 0.4], marked[dead > 0.4] = (1, 0.15, 0.1), (0.15, 0.4, 1)
    parade = np.zeros((h, 3 * 130 + 20, 3), np.float32)
    for c in range(3):
        column = np.broadcast_to(np.arange(frame.shape[1]) * 130 // frame.shape[1], frame.shape[:2])
        level = ((1 - frame[..., c]) * (h - 1)).round().astype(int)
        count = np.zeros((h, 130))
        np.add.at(count, (level.ravel(), column.ravel()), 1)
        shade = np.sqrt(np.minimum(count / (frame.shape[0] * 0.04), 1))[..., None]
        parade[:, c * 140 : c * 140 + 130] = shade * [(1, 0.35, 0.3), (0.35, 1, 0.45), (0.4, 0.6, 1)][c]
    for level in (0, 0.25, 0.5, 0.75, 1):
        parade[round((1 - level) * (h - 1))] += 0.18
    wheel = np.zeros((h, h, 3), np.float32)
    rgb = frame.reshape(-1, 3)
    lab = _lab(rgb)
    x = np.clip(h / 2 + lab[:, 1] * h / 220, 0, h - 1).astype(int)
    y = np.clip(h / 2 - lab[:, 2] * h / 220, 0, h - 1).astype(int)
    count, total = np.zeros((h, h)), np.zeros((h, h, 3))
    np.add.at(count, (y, x), 1)
    np.add.at(total, (y, x), rgb)
    shown = count > 0
    wheel[shown] = (total[shown] / count[shown][:, None]) * 0.5 + 0.5 * np.minimum(count[shown] / 12, 1)[
        :, None
    ]
    grey = (0.35, 0.35, 0.35)
    for r in (20, 60, 100):
        cv2.circle(wheel, (h // 2, h // 2), round(r * h / 220), grey, 1, cv2.LINE_AA)
    # Where skin of every complexion falls.
    for deg in SKIN_HUE:
        end = (h / 2 + np.cos(np.radians(deg)) * h * 0.4, h / 2 - np.sin(np.radians(deg)) * h * 0.4)
        cv2.line(wheel, (h // 2, h // 2), tuple(int(v) for v in end), (0.8, 0.6, 0.45), 1, cv2.LINE_AA)
    gap = np.full((h, 10, 3), 0.13, np.float32)
    sheet = np.hstack([small, gap, marked, gap, parade.clip(0, 1), gap, wheel.clip(0, 1)]).astype(np.float32)
    out.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(out), (sheet[..., ::-1] * 255).round().astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 88])
    return str(out)


def judge(frames: np.ndarray) -> dict[str, Any]:
    """Les mesures de quelques images d'un même plan (n, h, l, 3), de 0 à 1."""
    frames = without_bars(frames)
    light = exposure(frames)
    skin = skin_of(frames)
    levels = light.pop("percentiles")
    luma = (frames @ _LUMA_709).ravel()
    bars = np.histogram(luma, 32, (0, 1))[0] / luma.size
    colour = saturation(frames)
    balance = white_balance(frames, light["status"], skin)
    if colour["status"] == "black_and_white":
        balance = {**balance, "status": "neutral", "kind": "none", "severity": 0.0}
    return {
        "exposure": light,
        "white_balance": balance,
        "saturation": colour,
        "contrast": contrast(levels),
        "skin": skin,
        "levels": levels,
        "histogram": [round(float(v), 4) for v in bars],
    }


def _cuts(path: str) -> list[float]:
    """Les coupes franches. PySceneDetect : 24 sur 24 comme `shots`, mais 5 fausses au lieu de 43 sur 29 plans, la nuit surtout."""
    from scenedetect import AdaptiveDetector, detect

    return [start.seconds for start, _ in detect(path, AdaptiveDetector(min_scene_len=6))[1:]]


@dataclass
class Shot:
    """Un plan d'une vidéo : ses bornes exactes, et quelques images prises loin des coupes (n, h, l, 3 ; 0 à 1)."""

    name: str
    start: float
    end: float
    fades: tuple[bool, bool]
    frames: np.ndarray
    stability: dict[str, Any]
    # The same pictures of the other film, when there is one.
    beside: np.ndarray | None = None


def each_shot(path: str, beside: str | None = None) -> Iterator[Shot]:
    """Les plans d'une vidéo ; `beside` : une autre version du même montage, dont les mêmes images sont prises."""
    info = _stream(path)
    watched = shots({"path": path})
    samples = watched["samples"]
    cuts = _cuts(path)
    fades = {round(d * FPS): d for d in watched["dissolves"] if all(abs(d - c) > 0.3 for c in cuts)}
    # Counted in pictures looked at, kept in seconds: a correction starts on the very picture of the cut.
    at = {k: t for k, t in ({round(c * FPS): c for c in cuts} | fades).items() if 0 < k < len(samples)}
    spans = list(pairwise([0, *sorted(at), len(samples)]))
    # Away from the cuts: the pictures of a dissolve belong to two shots.
    wanted: dict[int, int] = {}
    for k, (start, end) in enumerate(spans):
        room = (end - start - 1) // 2
        first, last = (min(3 if edge in fades else 1, room) for edge in (start, end))
        for i in np.linspace(start + first, end - 1 - last, PER_SHOT).round():
            wanted[int(i)] = k
    w, h = WIDTH, max(2, round(WIDTH * info["height"] / info["width"] / 2) * 2)
    # Pixels as they are, not averaged: a mean of white and grey would hide what is lost.
    scaling = f"flags=neighbor:in_color_matrix={_matrix(info)}"

    def shot(k: int, held: list[np.ndarray], other: list[np.ndarray]) -> Shot:
        start, end = spans[k]
        part = samples[start:end]
        return Shot(
            f"shot_{k + 1:03d}",
            at.get(start, 0.0),
            at.get(end, info["duration"]),
            (start in fades, end in fades),
            np.stack(held),
            stability([s["luma"] for s in part], [s["motion"] for s in part]),
            np.stack(other) if other else None,
        )

    held: list[np.ndarray] = []
    other: list[np.ndarray] = []
    now = 0
    second = f"flags=neighbor:in_color_matrix={_matrix(_stream(beside))}" if beside else ""
    pairs = (
        zip(_frames(path, w, h, scaling), _frames(beside, w, h, second), strict=False)
        if beside
        else ((frame, None) for frame in _frames(path, w, h, scaling))
    )
    for i, (frame, theirs) in enumerate(pairs):
        k = wanted.get(i)
        if k is None:
            continue
        if k != now and held:
            yield shot(now, held, other)
            held, other = [], []
        now = k
        held.append(frame[..., ::-1].astype(np.float32) / 255)
        if theirs is not None:
            other.append(theirs[..., ::-1].astype(np.float32) / 255)
    if held:
        yield shot(now, held, other)


def report(request: dict[str, Any]) -> dict[str, Any]:
    """`{path, scopes?}` -> `{shots: [{shot_id, from, to, exposure, white_balance, ...}]}` ; `scopes` : dossier des planches."""
    out = []
    for shot in each_shot(request["path"]):
        one = {
            "shot_id": shot.name,
            "from": round(shot.start, 3),
            "to": round(shot.end, 3),
            **judge(shot.frames),
            "stability": shot.stability,
        }
        if request.get("scopes"):
            middle = shot.frames[len(shot.frames) // 2]
            one["scopes"] = scopes(middle, Path(request["scopes"]) / f"{shot.name}.jpg")
        out.append(one)
    return {"shots": out}
