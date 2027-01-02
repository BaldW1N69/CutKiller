"""Le contrôle du film étalonné, sur le fichier rendu et non sur ce qui était prévu.

Chaque mesure est à part, avec sa valeur et sa limite ; jamais de note d'ensemble, qui cacherait une grosse erreur.
Avec l'original à côté, ce que l'étalonnage a abîmé (`fail`) se distingue de ce que le plan avait déjà (`warning`).
Un film sans défaut mesuré n'est pas pour autant réussi : quelqu'un le regarde avant qu'il soit accepté.
"""

from __future__ import annotations

import os
import subprocess
from pathlib import Path
from typing import Any

import numpy as np

from .colour_correct import _read_cube, advised, apply, looked, settled, suggested
from .colour_in import _ffmpeg, _stream
from .colour_match import SEEN, _levels, alike, apart, cast, reference, scenes
from .colour_report import SKIN_HUE, _lab, each_shot, judge, scopes

# Two shots of a scene are seen to differ from about three times what is just visible.
APART = {k: 3 * v for k, v in SEEN.items()}
# On 12 filmed shots graded and written, light beat by 0.0009 at most, the picture was within 0.7 of what was
# decided and kept 96 % of its detail: the limits below are far enough from that.
# Quick changes of light the original does not have: share of the picture's own light.
FLICKER = (0.004, 0.008)
# Middle tones of a shot that was filmed right, moved by the grade (stops).
MOVED = (0.7, 1.0)
# What is on the file against what was decided, in Lab.
UNLIKE = (2.0, 4.0)
# What is left of the finest detail, and the height of the steps of a sky (levels out of 255).
DETAIL = (0.9, 0.8)
STEP = (3.5, 4.5)


def _mark(value: float | None, look: float, bad: float) -> dict[str, Any]:
    """Une mesure et ses deux limites ; `bad` sous `look` : c'est le trop peu qui est un défaut."""
    if value is None:
        return {"status": "not_seen", "value": None, "limit": look}
    sign = 1 if bad >= look else -1
    status = "fail" if sign * (value - bad) > 0 else "warning" if sign * (value - look) > 0 else "pass"
    return {"status": status, "value": round(value, 4), "limit": look}


def _light(path: str) -> np.ndarray:
    """La lumière moyenne de chaque image, à la cadence de la vidéo."""
    command = [
        *[_ffmpeg(), "-v", "error", "-nostdin", "-i", path, "-map", "0:v:0", "-fps_mode", "passthrough"],
        *["-vf", "scale=32:18:flags=area,format=gray", "-f", "rawvideo", "-"],
    ]
    raw = subprocess.run(command, capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, 32 * 18).mean(axis=1) + 1.0


def flicker(theirs: np.ndarray, ours: np.ndarray) -> float:
    """Ce qui bat dans le film et pas dans l'original : leur rapport, sans ses changements lents."""
    n = min(len(theirs), len(ours))
    if n < 9:
        return 0.0
    ratio = ours[:n] / theirs[:n]
    around = np.lib.stride_tricks.sliding_window_view(np.pad(ratio, 4, mode="edge"), 9)
    return float(np.std(ratio - np.median(around, axis=1)) / np.median(ratio))


def _luma(path: str, at: float) -> np.ndarray:
    """Une image à sa vraie taille : sa luminance telle qu'elle est dans le fichier."""
    info = _stream(path)
    w, h = info["width"], info["height"]
    command = [
        *[_ffmpeg(), "-v", "error", "-nostdin", "-ss", f"{at:.4f}", "-i", path, "-map", "0:v:0"],
        *["-frames:v", "1", "-vf", "format=yuv420p,extractplanes=y", "-f", "rawvideo", "-"],
    ]
    raw = subprocess.run(command, capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8)[: w * h].reshape(h, w).astype(np.float32)


def _blocks(a: np.ndarray, size: int = 32) -> np.ndarray:
    h, w = (v // size * size for v in a.shape)
    cut = a[:h, :w].reshape(h // size, size, w // size, size)
    return cut.transpose(0, 2, 1, 3).reshape(-1, size * size)


def texture(theirs: np.ndarray, ours: np.ndarray) -> dict[str, float | None]:
    """Ce que l'export a coûté : la part de détail fin restée, et la hauteur des marches dans les dégradés.

    `None` : rien dans l'image ne permet de le dire (aucun détail net, aucun dégradé).
    """
    import cv2

    def bands(a: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        soft = cv2.GaussianBlur(a, (0, 0), 1.0)
        wide = cv2.GaussianBlur(a, (0, 0), 2.0) - cv2.GaussianBlur(a, (0, 0), 6.0)
        return _blocks(a - soft).std(axis=1), _blocks(wide).std(axis=1)

    (fine, wide), (fine_now, wide_now) = bands(theirs), bands(ours)
    # Against the larger shapes, which survive: a change of contrast is not a loss.
    seen = (fine > 1.0) & (wide > 2.0) & (wide_now > 0.5)
    left = None
    if seen.sum() > 20:
        left = min(1.0, float(np.median(fine_now[seen] / fine[seen] * wide[seen] / wide_now[seen])))
    even, now = _blocks(theirs), _blocks(ours)
    slope = np.ptp(np.percentile(even, [2, 98], axis=1), axis=0)
    smooth = (fine < 1.0) & (slope >= 2) & (slope < 24)
    steps = []
    for block in now[smooth]:
        levels = np.unique(block)
        steps.append(float(np.max(np.diff(levels))) if len(levels) > 1 else 0.0)
    enough = len(steps) > 0.03 * len(now)
    return {"detail": left, "step": float(np.percentile(steps, 85)) if enough else None}


def measured(
    was: dict[str, Any] | None, now: dict[str, Any], creative: bool = False
) -> dict[str, dict[str, Any]]:
    """Les mesures d'un plan du film, chacune à part. `was` : l'original ; `creative` : un look est posé."""
    light, balance, colour, skin = now["exposure"], now["white_balance"], now["saturation"], now["skin"]
    levels = now["levels"]
    stops = abs(light["recommendation"]["exposure_compensation"])
    old = was and was["exposure"]

    def new(bad: bool) -> str:
        """Un défaut que l'original n'avait pas, ou dont on ne sait pas s'il l'avait."""
        return "fail" if bad else "warning"

    dark = levels["p95"] < 0.25
    lit = was is not None and was["levels"]["p95"] >= 0.25
    status = "pass"
    if light["status"] == "underexposed":
        # As dark as it was filmed: nothing was spoilt, and it may be wanted.
        as_filmed = old is not None and old["status"] == "underexposed"
        status = (
            "warning"
            if as_filmed and stops <= old["recommendation"]["exposure_compensation"] + 0.3
            else "fail"
        )
    elif light["status"] == "overexposed":
        status = new(old is not None and old["status"] != "overexposed")
    elif light["status"] == "high_contrast" or dark:
        status = new(dark and lit)
    out: dict[str, dict[str, Any]] = {"exposure": {"status": status, "value": round(stops, 2), "limit": 0.5}}
    if was and old["status"] in ("balanced", "high_key", "low_key") and status == "pass":
        # Filmed right, and far from it since, even with its white still in place.
        moved = float(np.median(_levels(now) - _levels(was)))
        mark = _mark(abs(moved), *MOVED)
        if creative and mark["status"] == "fail":
            mark["status"] = "warning"
        out["exposure"] = {**mark, "value": round(moved, 2), "what": "moved"}

    for name, most, big in (("highlight_clipping", 0.01, 0.02), ("shadow_clipping", 0.03, 0.15)):
        lost = light["largest_highlight_clipping"] if name == "highlight_clipping" else light[name]
        grown = old is not None and light[name] - old[name] > most
        out[name] = {
            "status": "fail" if grown else "warning" if lost > big else "pass",
            "value": round(light[name], 4),
            "limit": round(old[name] + most, 4) if old else big,
        }

    size = float(np.hypot(balance["temperature"], balance["tint"]))
    wrong = {"accidental": "fail", "uncertain": "warning"}.get(balance["kind"], "pass")
    if was:
        # Grey enough as filmed, coloured since: the grade did it, whatever the figures say of the light.
        filmed = float(np.hypot(was["white_balance"]["temperature"], was["white_balance"]["tint"]))
        greener = abs(balance["tint"]) - abs(was["white_balance"]["tint"])
        if (size > 12 and size - filmed > 10) or greener > 8:
            wrong = "fail"
        elif wrong != "fail":
            # A sunset brought back to grey: right or wrong, it is no longer the same light.
            wrong = "warning" if size - filmed > 5 or cast(was, now) > 14 else "pass"
    # A look tints on purpose: whether it is the right one is for the eye.
    out["white_balance"] = {
        "status": "warning" if creative and wrong == "fail" else wrong,
        "value": round(size, 1),
        "limit": 5.0,
    }

    theirs = was and was["skin"]
    if skin is None:
        out["skin_tones"] = {"status": "not_seen", "value": None, "limit": None}
    else:
        off = max(SKIN_HUE[0] - skin["hue"], skin["hue"] - SKIN_HUE[1], 0.0)
        burnt = skin["clipping"] > 0.05
        moved = theirs and (
            abs(skin["hue"] - theirs["hue"]) > 12 or abs(skin["lightness"] - theirs["lightness"]) > 18
        )
        worse = bool(theirs) and (
            (off > 0 and theirs["natural_hue"]) or (burnt and skin["clipping"] - theirs["clipping"] > 0.03)
        )
        bad = off > 0 or burnt or bool(moved)
        out["skin_tones"] = {"status": new(worse) if bad else "pass", "value": round(off, 1), "limit": 0.0}

    more = (colour["mean_chroma"] + 4) / (was["saturation"]["mean_chroma"] + 4) if was else 1.0
    out["saturation"] = {
        "status": "fail"
        if more > 1.8
        else new(bool(was) and was["saturation"]["status"] != "excessive")
        if colour["status"] == "excessive"
        else "warning"
        if more > 1.5 or (was and colour["status"] == "black_and_white" != was["saturation"]["status"])
        else "pass",
        "value": colour["mean_chroma"],
        "limit": round(min(48.0, 1.5 * (was["saturation"]["mean_chroma"] + 4) - 4), 1) if was else 48.0,
    }
    spread = now["contrast"]["spread"]
    left = spread / max(was["contrast"]["spread"], 0.05) if was else 1.0
    veiled = levels["p1"] > 0.1 and levels["p99"] < 0.88
    out["contrast"] = {
        "status": "fail" if left < 0.65 else "warning" if left < 0.8 or (veiled and not was) else "pass",
        "value": round(spread, 3),
        "limit": round(0.8 * was["contrast"]["spread"], 3) if was else 0.35,
    }
    return out


def gathered(
    frames: list[np.ndarray],
    was: list[dict[str, Any] | None],
    now: list[dict[str, Any]],
    lengths: list[float],
) -> list[tuple[str, int, dict[str, Any]]]:
    """La scène de chaque plan, sa référence, et s'il va avec elle."""
    first = [a or b for a, b in zip(was, now, strict=True)]
    own = scenes(alike(frames), first)
    out: list[Any] = [None] * len(now)
    for k in dict.fromkeys(own):
        inside = [i for i, scene in enumerate(own) if scene == k]
        # The one the grade moved the most is not the one the others should follow.
        shift = [
            {
                "exposure": float(np.median(_levels(now[i]) - _levels(first[i]))),
                "temperature": cast(now[i], first[i]) / 6,
            }
            for i in inside
        ]
        to = inside[reference([now[i] for i in inside], [lengths[i] for i in inside], shift)]
        for i in inside:
            far = apart(now[i], now[to])
            before = apart(first[i], first[to]) if was[i] else far
            over = {name: v / APART[name] for name, v in far.items()}
            worst = max(over, key=lambda name: over[name])
            worse = far[worst] > before[worst] + SEEN[worst] if was[i] else over[worst] > 2
            status = "pass" if over[worst] <= 1 else "fail" if worse else "warning"
            seen = {"status": status, "value": far[worst], "limit": APART[worst], "what": worst, "apart": far}
            out[i] = (f"scene_{k + 1:02d}", to, seen)
    return out


def _audio(path: str) -> str:
    done = subprocess.run(
        [
            _ffmpeg(),
            "-v",
            "error",
            "-nostdin",
            "-i",
            path,
            "-map",
            "0:a:0?",
            "-vn",
            "-c",
            "copy",
            "-f",
            "md5",
            "-",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    return done.stdout.strip() if done.returncode == 0 else ""


def _sizes(path: str) -> dict[str, Any]:
    done = subprocess.run(
        [
            os.environ.get("CUTKILLER_FFPROBE", "ffprobe"),
            *[
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=avg_frame_rate",
                "-of",
                "csv=p=0",
            ],
            path,
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    over, under = (float(v) for v in done.stdout.strip().strip(",").split("/"))
    return {"fps": over / max(under, 1e-9)}


def delivered(path: str, source: str | None) -> dict[str, dict[str, Any]]:
    """Le fichier lui-même : ses étiquettes de couleur, son format, et ce qui ne devait pas changer."""
    info = _stream(path)
    out = {}
    tags = [info.get(f"color_{k}") or "unknown" for k in ("space", "primaries", "transfer")]
    out["colour_tags"] = {
        "status": "pass"
        if set(tags) == {"bt709"}
        else "warning"
        if set(tags) <= {"bt709", "unknown"}
        else "fail",
        "value": "/".join(tags),
        "limit": "bt709",
    }
    full = info.get("color_range") == "pc" or info["pix_fmt"].startswith("yuvj")
    out["range"] = {"status": "fail" if full else "pass", "value": "full" if full else "tv", "limit": "tv"}
    common = info["pix_fmt"] in ("yuv420p", "yuv420p10le")
    out["pixels"] = {
        "status": "pass" if common else "warning",
        "value": info["pix_fmt"],
        "limit": "yuv420p",
    }
    if source:
        theirs = _stream(source)
        fps, was = _sizes(path)["fps"], _sizes(source)["fps"]
        said = {
            "size": (f"{info['width']}x{info['height']}", f"{theirs['width']}x{theirs['height']}"),
            "fps": (round(fps, 2), round(was, 2)),
            "sound": (_audio(path), _audio(source)),
        }
        for name, (ours, wanted) in said.items():
            same = ours == wanted
            shown = ("same" if same else "changed", "same") if name == "sound" else (ours, wanted)
            out[name] = {
                # Compressed anew, a sound is not lost: to be listened to.
                "status": "pass" if same else "warning" if name == "sound" and ours else "fail",
                "value": shown[0],
                "limit": shown[1],
            }
        late = abs(info["duration"] - theirs["duration"])
        out["duration"] = {
            "status": "pass" if late <= 0.1 else "fail",
            "value": round(info["duration"], 2),
            "limit": round(theirs["duration"], 2),
        }
    return out


def _remedy(name: str, mark: dict[str, Any], now: dict[str, Any], to: dict[str, Any]) -> dict[str, float]:
    """Le réglage chiffré qui répondrait à un défaut, quand il y en a un."""
    could = {**suggested(now), **advised(now)}
    wanted = {
        "exposure": ("exposure", "shadows"),
        "white_balance": ("temperature", "tint"),
        "skin_tones": ("temperature", "tint"),
        "saturation": ("saturation",),
        "contrast": ("black_point", "white_point"),
    }
    if mark.get("what") == "moved":
        return {"exposure": -mark["value"]}
    if name == "consistency":
        if mark["what"] != "exposure":
            return {}
        return {"exposure": round(float(np.median(_levels(to) - _levels(now))), 2)}
    return {k: round(could[k], 2) for k in wanted.get(name, ()) if k in could}


def check(request: dict[str, Any]) -> dict[str, Any]:
    """`{path, source?, given?, looks?, scopes?}` -> `{shots, output, issues}`.

    `source` : le film avant étalonnage, même montage. `given`, `looks` : les réglages et les LUT décidés pour chaque
    plan ; l'image du fichier est alors comparée à celle qui était voulue.
    """
    path, source = request["path"], request.get("source")
    given = request.get("given") or {}
    luts = {name: _read_cube(file) for name, file in (request.get("looks") or {}).items()}
    output = delivered(path, source)
    if source and output["duration"]["status"] == "fail":
        raise ValueError(
            f"pas le même montage : {output['duration']['value']} s contre {output['duration']['limit']} s"
        )
    fps = _sizes(path)["fps"]
    ours, theirs = _light(path), _light(source) if source else None
    kept, was, now, shots = [], [], [], []
    for shot in each_shot(source or path, path if source else None):
        final = shot.beside if shot.beside is not None else shot.frames
        first = judge(shot.frames) if source else None
        seen = judge(final)
        marks = measured(first, seen, shot.name in luts)
        if source and shot.name in given:
            wanted = apply(settled(given[shot.name]), shot.frames)
            wanted = looked(luts[shot.name], wanted) if shot.name in luts else wanted
            marks["fidelity"] = _mark(unlike(wanted, final), *UNLIKE)
        if theirs is not None:
            # In a dissolve two settings follow each other: that is not a flicker.
            a, b = (shot.start + 0.6 * shot.fades[0], shot.end - 0.6 * shot.fades[1])
            part = slice(round(a * fps) + 1, max(round(a * fps) + 1, round(b * fps) - 1))
            beat = flicker(theirs[part], ours[part])
            marks["temporal_stability"] = _mark(beat, *FLICKER)
            middle = (shot.start + shot.end) / 2
            left = texture(_luma(str(source), middle), _luma(path, middle))
            marks["detail"] = _mark(left["detail"], *DETAIL)
            marks["banding"] = _mark(left["step"], *STEP)
        else:
            steady = shot.stability["status"] in ("steady", "too_short")
            marks["temporal_stability"] = {
                "status": "pass" if steady else "warning",
                "value": shot.stability["flicker"],
                "limit": 0.015,
            }
        one: dict[str, Any] = {
            "shot_id": shot.name,
            "from": round(shot.start, 4),
            "to": round(shot.end, 4),
            "seen": {**seen, "stability": shot.stability},
            "quality_report": marks,
        }
        if request.get("scopes"):
            middle_one = len(final) // 2
            pictures = {"after": final[middle_one]}
            if source:
                pictures = {"before": shot.frames[middle_one], **pictures}
            one["scopes"] = {
                k: scopes(v, Path(request["scopes"]) / f"{shot.name}-{k}.jpg") for k, v in pictures.items()
            }
        shots.append(one)
        kept.append((shot.frames * 255).round().astype(np.uint8))
        was.append(first)
        now.append(seen)
    lost = (set(given) | set(luts)) - {s["shot_id"] for s in shots}
    if lost:
        raise ValueError(f"plan inconnu : {', '.join(sorted(lost))}")
    issues = [
        {"shot_id": None, "type": name, "severity": "high" if m["status"] == "fail" else "medium", **m}
        for name, m in output.items()
        if m["status"] in ("warning", "fail")
    ]
    lengths = [s["to"] - s["from"] for s in shots]
    for i, (scene, to, mark) in enumerate(gathered(kept, was, now, lengths) if shots else []):
        shots[i]["scene"], shots[i]["reference"] = scene, shots[to]["shot_id"]
        mark["reference"] = shots[to]["shot_id"]
        shots[i]["quality_report"]["consistency"] = mark
        for name, m in shots[i]["quality_report"].items():
            if m["status"] not in ("warning", "fail"):
                continue
            severity = "high" if m["status"] == "fail" else "medium"
            remedy = _remedy(name, m, now[i], now[to])
            issues.append(
                {
                    "shot_id": shots[i]["shot_id"],
                    "type": name,
                    "severity": severity,
                    "correction": remedy,
                    **m,
                }
            )
    issues.sort(key=lambda one: one["severity"] != "high")
    return {"shots": shots, "output": output, "issues": issues}


def unlike(wanted: np.ndarray, got: np.ndarray) -> float:
    """L'écart moyen (Lab) entre l'image voulue et celle du fichier, sans le grain de la compression."""
    import cv2

    far = [
        np.linalg.norm(
            _lab(cv2.blur(np.asarray(a, np.float32), (9, 9)).reshape(-1, 3))
            - _lab(cv2.blur(np.asarray(b, np.float32), (9, 9)).reshape(-1, 3)),
            axis=1,
        ).mean()
        for a, b in zip(wanted, got, strict=True)
    ]
    return float(np.median(far))
