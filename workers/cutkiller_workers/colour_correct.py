"""La correction technique de chaque plan, tirée de son rapport : un réglage par plan, le même du début à la fin.

Rien d'artistique ici, et rien d'inventé : des opérations exactes, écrites avec leur unité et leurs limites, qu'on
peut relire, retoucher et rejouer. Un plan sain n'est pas touché. Ce que les chiffres ne savent pas juger (une
lumière chaude ou froide) n'est pas corrigé : c'est à l'agent ou à la personne de le décider dans le fichier.
"""

from __future__ import annotations

import os
import subprocess
import tempfile
from dataclasses import replace
from pathlib import Path
from typing import Any

import numpy as np

from .colour_in import _LUMA_709, _ffmpeg, _matrix, _stream
from .colour_report import Shot, each_shot, judge, scopes

LINEAR, SHOWN = "linear Rec.709", "Rec.709, gamma 2.4"
# In the order they are applied. `neutral` changes nothing.
OPERATIONS: dict[str, dict[str, Any]] = {
    "exposure": {"space": LINEAR, "unit": "stops", "limits": [-2.0, 3.0], "neutral": 0.0},
    "temperature": {
        "space": LINEAR,
        "unit": "stops, red against blue",
        "limits": [-3.0, 3.0],
        "neutral": 0.0,
    },
    "tint": {"space": LINEAR, "unit": "stops, magenta against green", "limits": [-1.5, 1.5], "neutral": 0.0},
    "black_point": {"space": SHOWN, "unit": "level brought to 0", "limits": [0.0, 0.15], "neutral": 0.0},
    "white_point": {"space": SHOWN, "unit": "level brought to 1", "limits": [0.7, 1.0], "neutral": 1.0},
    "shadows": {"space": SHOWN, "unit": "0 to 1", "limits": [0.0, 1.0], "neutral": 0.0},
    "contrast": {"space": SHOWN, "unit": "slope at 0.45", "limits": [0.7, 1.4], "neutral": 1.0},
    "saturation": {"space": SHOWN, "unit": "factor around the luma", "limits": [0.0, 1.5], "neutral": 1.0},
}
PIVOT = 0.45
SIZE = 33
FADE = 0.5  # seconds a dissolve is taken to last
STEPS = 12


def settled(asked: dict[str, float]) -> dict[str, float]:
    """Toutes les opérations, dans leurs limites. Un nom inconnu est refusé, pas ignoré."""
    unknown = set(asked) - set(OPERATIONS) - {"peak"}
    if unknown:
        raise ValueError(f"réglage inconnu : {', '.join(sorted(unknown))} (connus : {', '.join(OPERATIONS)})")
    out = {
        k: round(float(np.clip(asked.get(k, o["neutral"]), *o["limits"])), 3) for k, o in OPERATIONS.items()
    }
    # The brightest level of the shot: whites roll off from there, no more than needed.
    return {**out, "peak": round(float(np.clip(asked.get("peak", 1.0), 0.05, 1.0)), 3)}


def touches(c: dict[str, float]) -> bool:
    return any(abs(c[k] - o["neutral"]) > 1e-6 for k, o in OPERATIONS.items())


def gains_of(temperature: float, tint: float) -> np.ndarray:
    """Gains linéaires rouge, vert, bleu, à luminance de gris égale."""
    gains = 2.0 ** np.array([temperature / 2 + tint, 0.0, -temperature / 2 + tint])
    return gains / float(gains @ _LUMA_709)


def balance_of(gains: list[float]) -> tuple[float, float]:
    red, blue = np.log2(gains[0] / gains[1]), np.log2(gains[2] / gains[1])
    return float(red - blue), float(red + blue) / 2


def _toned(top: np.ndarray, gain: float, peak: float) -> np.ndarray:
    """L'exposition, sur le canal le plus clair (linéaire) : la teinte ne tourne pas.

    Vers le haut, ce qui dépasserait le blanc y arrive en douceur ; vers le bas, le blanc reste blanc : baisser
    un ciel brûlé en ferait un aplat gris.
    """
    if gain < 1:
        return top * gain / (1 - (1 - gain) * top)
    out = top * gain
    most = peak**2.4 * gain
    if most <= 1:
        return np.minimum(out, 1)
    knee = 0.55
    u = np.clip((out - knee) / (most - knee), 0, 1)
    return np.where(out <= knee, out, knee + (1 - knee) * (1 - (1 - u) ** ((most - knee) / (1 - knee))))


def apply(c: dict[str, float], rgb: np.ndarray) -> np.ndarray:
    """La correction sur des valeurs d'écran (…, 3), de 0 à 1."""
    rgb = np.asarray(rgb, float)
    # A burnt white holds no colour to correct: balanced, a window would turn pink.
    burnt = np.clip((rgb.min(-1, keepdims=True) - 0.86) / 0.12, 0, 1)
    burnt = burnt * burnt * (3 - 2 * burnt)
    light = rgb**2.4 * (gains_of(c["temperature"], c["tint"]) * (1 - burnt) + burnt)
    top = np.maximum(light.max(-1, keepdims=True), 1e-9)
    # A channel pushed over white by the balance alone is brought back with the others.
    toned = _toned(np.minimum(top, 1), 2.0 ** c["exposure"], c["peak"])
    v = np.clip(light / top * toned, 0, 1) ** (1 / 2.4)
    v = np.clip((v - c["black_point"]) / (c["white_point"] - c["black_point"]), 0, 1)
    v = v + 1.2 * c["shadows"] * v * (1 - v) ** 4
    v = np.clip(v + (c["contrast"] - 1) * (v - PIVOT) * 4 * v * (1 - v), 0, 1)
    luma = (v @ _LUMA_709)[..., None]
    return np.clip(luma + (v - luma) * c["saturation"], 0, 1).astype(np.float32)


def advised(seen: dict[str, Any]) -> dict[str, float]:
    """Ce que le rapport d'un plan demande de sûr, avec prudence ; rien, le plus souvent."""
    light, balance, levels = seen["exposure"], seen["white_balance"], seen["levels"]
    out: dict[str, float] = {}
    if light["status"] in ("underexposed", "overexposed"):
        out["exposure"] = light["recommendation"]["exposure_compensation"]
    if light["status"] == "high_contrast":
        out["shadows"] = 0.6 * light["recommendation"]["shadow_recovery"]
    if balance["kind"] == "accidental":
        out["temperature"], out["tint"] = balance_of(balance["recommendation"]["gains"])
    if levels["p1"] > 0.1 and levels["p99"] < 0.88 and light["status"] != "underexposed":
        # Neither black nor white: a veil. Not all of it, mist has one of its own.
        out["black_point"] = 0.75 * (levels["p1"] - 0.03)
        out["white_point"] = 1 - 0.75 * (0.95 - levels["p99"])
    return out


def suggested(seen: dict[str, Any]) -> dict[str, float]:
    """Ce qui se discute : jamais appliqué d'office, proposé à qui regarde le plan."""
    out = {}
    if seen["white_balance"]["kind"] == "uncertain":
        temperature, tint = balance_of(seen["white_balance"]["recommendation"]["gains_to_neutral"])
        out = {"temperature": round(temperature, 2), "tint": round(tint, 2)}
    if seen["saturation"]["status"] == "excessive":
        out["saturation"] = round(1 + seen["saturation"]["recommendation"]["saturation"], 2)
    return out


def _worse(before: dict[str, Any], after: dict[str, Any]) -> bool:
    keys = ("highlight_clipping", "shadow_clipping")
    return any(after["exposure"][k] - before["exposure"][k] > 0.01 for k in keys)


def decide(frames: np.ndarray, before: dict[str, Any]) -> tuple[dict[str, float], dict[str, Any]]:
    """Corrige, remesure, reprend : trois essais au plus. Une correction qui abîme autre chose est réduite."""
    peak = float(np.percentile(frames.max(-1), 99.9))
    c = settled({**advised(before), "peak": peak})
    after = before
    for _ in range(3):
        if not touches(c):
            return c, before
        after = judge(apply(c, frames))
        if _worse(before, after):
            c = settled({**c, "exposure": c["exposure"] * 0.7, "shadows": c["shadows"] * 0.7})
            continue
        more = advised(after)
        rest = {k: more[k] for k in ("exposure", "temperature", "tint") if abs(more.get(k, 0)) > 0.25}
        if rest.get("exposure", 0) < 0 or c["exposure"] < 0:
            rest.pop("exposure", None)  # past the mark, or burnt: darker would bring nothing back
        if not rest:
            break
        c = settled({**c, **{k: c[k] + v for k, v in rest.items()}})
    return c, judge(apply(c, frames))


def checked(before: dict[str, Any], after: dict[str, Any], stable: dict[str, Any]) -> dict[str, str]:
    """Chaque mesure à part, après correction : `pass`, `warning` (à regarder) ou `fail`."""
    light, balance, skin = after["exposure"], after["white_balance"], after["skin"]
    grown = {k: light[k] - before["exposure"][k] for k in ("highlight_clipping", "shadow_clipping")}
    dark = light["status"] == "low_key" and after["levels"]["p95"] < 0.25
    return {
        "exposure": "fail"
        if light["status"] == "underexposed"
        else "warning"
        if light["status"] in ("overexposed", "high_contrast") or dark
        else "pass",
        "highlight_clipping": "fail"
        if grown["highlight_clipping"] > 0.01
        else "warning"
        if light["largest_highlight_clipping"] > 0.02
        else "pass",
        "shadow_clipping": "fail" if grown["shadow_clipping"] > 0.01 else "pass",
        "white_balance": {"accidental": "fail", "uncertain": "warning"}.get(balance["kind"], "pass"),
        "saturation": "warning" if after["saturation"]["status"] == "excessive" else "pass",
        "skin_tones": "pass"
        if skin is None or (skin["natural_hue"] and skin["clipping"] <= 0.05)
        else "warning",
        "temporal_stability": "warning" if stable["status"] in ("flicker", "light_change") else "pass",
    }


def cube(c: dict[str, float], out: Path) -> Path:
    axis = np.linspace(0, 1, SIZE)
    b, g, r = np.meshgrid(axis, axis, axis, indexing="ij")
    lines = "\n".join(
        f"{x:.6f} {y:.6f} {z:.6f}" for x, y, z in apply(c, np.stack([r, g, b], -1).reshape(-1, 3))
    )
    out.write_text(f'TITLE "{out.stem}"\nLUT_3D_SIZE {SIZE}\n{lines}\n', encoding="ascii")
    return out


def _read_cube(path: str) -> np.ndarray:
    """Une LUT `.cube` de 33 points, rangée bleu, vert, rouge."""
    rows = [line.split() for line in Path(path).read_text(encoding="ascii").splitlines()]
    values = np.array([row for row in rows if len(row) == 3 and row[0][0] in "-0123456789"], np.float64)
    n = round(len(values) ** (1 / 3))
    if n**3 != len(values):
        raise ValueError(f"LUT illisible : {path}")
    return values.reshape(n, n, n, 3)


def looked(lut: np.ndarray, rgb: np.ndarray) -> np.ndarray:
    """Le look sur des valeurs d'écran, entre les points de la LUT."""
    n = len(lut) - 1
    at = np.clip(np.asarray(rgb, float), 0, 1)[..., ::-1] * n
    low = np.minimum(at.astype(int), n - 1)
    part = at - low
    out = np.zeros(at.shape)
    for corner in np.ndindex(2, 2, 2):
        w = np.prod(np.where(corner, part, 1 - part), axis=-1, keepdims=True)
        b, g, r = (low[..., k] + corner[k] for k in range(3))
        out += w * lut[b, g, r]
    return np.clip(out, 0, 1).astype(np.float32)


def kept(before: dict[str, Any], after: dict[str, Any]) -> dict[str, str]:
    """Ce qu'un look n'a pas le droit d'abîmer : la peau, les noirs, les blancs, la lisibilité d'une nuit."""
    grown = {
        k: after["exposure"][k] - before["exposure"][k] for k in ("highlight_clipping", "shadow_clipping")
    }
    was, skin = before["skin"], after["skin"]
    moved = (
        was is not None
        and skin is not None
        and (
            (was["natural_hue"] and not skin["natural_hue"]) or abs(skin["lightness"] - was["lightness"]) > 15
        )
    )
    dark = after["levels"]["p95"] < 0.25 <= before["levels"]["p95"] or (
        before["levels"]["p50"] < 0.2 and after["levels"]["p50"] < 0.6 * before["levels"]["p50"]
    )
    return {
        "skin_tones": "warning" if moved else "pass",
        "highlights": "warning" if grown["highlight_clipping"] > 0.01 else "pass",
        "shadows": "warning" if grown["shadow_clipping"] > 0.03 else "pass",
        "legibility": "warning" if dark else "pass",
    }


def _looks(shots: list[dict[str, Any]], luts: dict[str, np.ndarray]) -> list[tuple[float, float, np.ndarray]]:
    """Le look de chaque plan ; dans un fondu, l'un glisse vers l'autre."""
    axis = np.linspace(0, 1, SIZE)
    b, g, r = np.meshgrid(axis, axis, axis, indexing="ij")
    none = np.stack([r, g, b], -1)
    of = [luts.get(s["shot_id"], none) for s in shots]
    out = []
    for k, shot in enumerate(shots):
        start, end = shot["from"], shot["to"]
        if shot["fades"][0] and k > 0:
            start = min(end, start + FADE / 2)
        if shot["fades"][1] and k + 1 < len(shots):
            end = max(start, end - FADE / 2)
            for i in range(STEPS):
                part = (i + 0.5) / STEPS
                at = shot["to"] - FADE / 2 + FADE * i / STEPS
                out.append((at, at + FADE / STEPS, of[k] * (1 - part) + of[k + 1] * part))
        out.append((start, end, of[k]))
    return sorted((s for s in out if s[1] > s[0] and np.abs(s[2] - none).max() > 1e-4), key=lambda s: s[0])


def _stretches(shots: list[dict[str, Any]]) -> list[tuple[float, float, dict[str, float]]]:
    """Qui s'applique quand. Dans un fondu, un réglage glisse vers l'autre au lieu de sauter."""
    out = []
    for k, shot in enumerate(shots):
        start, end = shot["from"], shot["to"]
        if shot["fades"][0] and k > 0:
            start = min(end, start + FADE / 2)
        if shot["fades"][1] and k + 1 < len(shots):
            after = shots[k + 1]
            end = max(start, end - FADE / 2)
            a, b = shot["corrections"], after["corrections"]
            if a != b:
                for i in range(STEPS):
                    part = (i + 0.5) / STEPS
                    mix = {name: a[name] * (1 - part) + b[name] * part for name in a}
                    at = shot["to"] - FADE / 2 + FADE * i / STEPS
                    out.append((at, at + FADE / STEPS, mix))
        out.append((start, end, shot["corrections"]))
    return sorted((s for s in out if s[1] > s[0] and touches(s[2])), key=lambda s: s[0])


def _write(path: Path, out: Path, shots: list[dict[str, Any]], luts: dict[str, np.ndarray]) -> None:
    matrix = _matrix(_stream(str(path)))
    out.parent.mkdir(parents=True, exist_ok=True)
    part = out.with_name(f"{out.stem}.part{out.suffix}")
    # To be edited again: 10 bits. To be watched: 8, which every player reads.
    kept = out.suffix.lower() == ".mov"
    with tempfile.TemporaryDirectory(prefix="cutkiller-luts-") as tmp:
        made: dict[tuple[float, ...], str] = {}
        steps = []
        for start, end, c in _stretches(shots):
            key = tuple(c.values())
            if key not in made:
                made[key] = cube(c, Path(tmp) / f"{len(made):04d}.cube").name
            # Half a millisecond early: a time is never written exactly.
            when = f"gte(t\\,{start - 5e-4:.4f})*lt(t\\,{end - 5e-4:.4f})"
            steps.append(f"lut3d=file={made[key]}:interp=tetrahedral:enable='{when}'")
        # The look comes after the correction, on the corrected picture.
        drawn: dict[bytes, str] = {}
        for start, end, lut in _looks(shots, luts) if luts else []:
            key = lut.tobytes()
            if key not in drawn:
                drawn[key] = f"look{len(drawn):04d}.cube"
                body = "\n".join(f"{x:.6f} {y:.6f} {z:.6f}" for x, y, z in lut.reshape(-1, 3))
                (Path(tmp) / drawn[key]).write_text(f"LUT_3D_SIZE {len(lut)}\n{body}\n", encoding="ascii")
            when = f"gte(t\\,{start - 5e-4:.4f})*lt(t\\,{end - 5e-4:.4f})"
            steps.append(f"lut3d=file={drawn[key]}:interp=tetrahedral:enable='{when}'")
        chain = [
            f"scale=in_color_matrix={matrix},format=gbrp16le",
            *steps,
            f"scale=out_color_matrix=bt709:out_range=tv:sws_dither=ed,format=yuv420p{'10le' if kept else ''}",
        ]
        script = Path(tmp) / "chain.txt"
        script.write_text(",".join(chain), encoding="utf-8")
        subprocess.run(
            [
                *[_ffmpeg(), "-v", "error", "-nostdin", "-y", "-i", str(path.resolve())],
                *["-map", "0:v:0", "-map", "0:a:0?", "-c:a", "copy", "-filter_script:v", script.name],
                *["-c:v", "libx264", "-crf", "12" if kept else "15", "-preset", "fast"],
                *["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"],
                *["-color_range", "tv", "-movflags", "+faststart", str(part.resolve())],
            ],
            cwd=tmp,
            check=True,
        )
    os.replace(part, out)


def harmonised(
    found: list[tuple[Shot, dict[str, Any], dict[str, float], dict[str, Any]]],
    asked: dict[str, Any],
    only: set[str] | None = None,
) -> dict[str, tuple[dict[str, float], dict[str, Any], dict[str, Any]]]:
    """Les plans de chaque scène rapprochés de leur référence : réglages, mesures, et ce qui a été décidé.

    `only` : les seuls plans qui bougent ; la référence est alors prise parmi les autres, tant qu'il y en a.
    """
    from .colour_match import alike, apart, matched, reference, scenes

    names = [shot.name for shot, *_ in found]
    lost = set(asked) - set(names)
    if lost:
        raise ValueError(f"plan inconnu : {', '.join(sorted(lost))}")
    seen = [after for *_, after in found]
    own = scenes(alike([shot.frames for shot, *_ in found]), seen)
    called = [
        str((asked.get(n) or {}).get("scene") or f"scene_{k + 1:02d}")
        for n, k in zip(names, own, strict=True)
    ]
    out = {}
    for scene in dict.fromkeys(called):
        inside = [i for i, name in enumerate(called) if name == scene]
        chosen = [i for i in inside if (asked.get(names[i]) or {}).get("reference")]
        if len(chosen) > 1:
            raise ValueError(f"deux plans de référence pour {scene}")
        sound = [i for i in inside if only is not None and names[i] not in only] or inside
        lengths = [found[i][0].end - found[i][0].start for i in sound]
        to = (
            chosen[0]
            if chosen
            else sound[reference([seen[i] for i in sound], lengths, [found[i][2] for i in sound])]
        )
        for i in inside:
            shot, _, c, after = found[i]
            match: dict[str, Any] = {"scene": scene, "reference": names[to], "base": c}
            if i != to and (only is None or names[i] in only):
                match["apart"] = apart(after, seen[to])
                made = matched(shot.frames.astype(np.float32) / 255, c, after, seen[to], found[to][2])
                if made:
                    c, after = made
                match["left"] = apart(after, seen[to])
                match["moved"] = made is not None
            out[names[i]] = (c, after, match)
    return out


def correct(request: dict[str, Any]) -> dict[str, Any]:
    """`{path, out?, scopes?, given?, looks?, match?}` -> `{operations, shots}`, et le film corrigé dans `out`.

    `given` : des réglages par plan (`{shot_001: {...}}`), retouchés à la main ou par l'agent, qui passent avant ceux d'ici.
    `match` : accorde les plans d'une même scène. `{shot_001: {scene?, reference?}}`, vide pour tout laisser choisir.
    `only` : les plans à reprendre ; les autres gardent leurs réglages au chiffre près.
    """
    given = request.get("given") or {}
    only = set(request["only"]) if request.get("only") is not None else None
    luts = {name: _read_cube(path) for name, path in (request.get("looks") or {}).items()}
    found = []
    for shot in each_shot(request["path"]):
        before = judge(shot.frames)
        if shot.name in given:
            c = settled(given[shot.name])
            after = judge(apply(c, shot.frames)) if touches(c) else before
        elif only is not None and shot.name not in only:
            c, after = settled({}), before
        else:
            c, after = decide(shot.frames, before)
        # Kept as they were read, in a byte: a long film holds hundreds of shots.
        found.append((replace(shot, frames=(shot.frames * 255).round().astype(np.uint8)), before, c, after))
    said = harmonised(found, request["match"], only) if request.get("match") is not None else {}
    shots = []
    for shot, before, own, seen in found:
        shot = replace(shot, frames=shot.frames.astype(np.float32) / 255)
        c, after, match = said.get(shot.name, (own, seen, None))
        one = {
            "shot_id": shot.name,
            "from": round(shot.start, 4),
            "to": round(shot.end, 4),
            "fades": list(shot.fades),
            "corrected": touches(c),
            "given": shot.name in given,
            "corrections": c,
            "before": {**before, "stability": shot.stability},
            "after": {**after, "stability": shot.stability},
            "suggested": {} if shot.name in given else suggested(after),
            "quality_report": checked(before, after, shot.stability),
        }
        if match:
            one["match"] = match
        lut = luts.get(shot.name)
        if lut is not None:
            one["look_report"] = kept(after, judge(looked(lut, apply(c, shot.frames))))
        if request.get("scopes"):
            middle = shot.frames[len(shot.frames) // 2]
            made = apply(c, middle) if touches(c) else middle
            seen = [("before", middle)]
            if touches(c) or lut is not None:
                seen.append(("after", made if lut is None else looked(lut, made)))
            one["scopes"] = {k: scopes(v, Path(request["scopes"]) / f"{shot.name}-{k}.jpg") for k, v in seen}
        shots.append(one)
    lost = (set(given) | set(luts)) - {s["shot_id"] for s in shots}
    if lost:
        raise ValueError(f"plan inconnu : {', '.join(sorted(lost))}")
    if request.get("out"):
        _write(Path(request["path"]), Path(request["out"]), shots, luts)
    return {"operations": OPERATIONS, "shots": shots}
