"""D'où vient la couleur d'une vidéo (Rec.709, HDR ou log), et la même vidéo ramenée en Rec.709, une seule fois."""

import json
import os
import subprocess
from pathlib import Path
from typing import Any

import numpy as np

CONFIG = "studio-config-v5.0.0_aces-v2.1_ocio-v2.6"
DISPLAY, VIEW = "Rec.1886 Rec.709 - Display", "ACES 2.0 - SDR 100 nits (Rec.709)"
# Our name, then the one of the OpenColorIO configuration.
LOGS = {
    "slog3": "S-Log3 S-Gamut3.Cine",
    "slog3-sgamut3": "S-Log3 S-Gamut3",
    "clog2": "CanonLog2 CinemaGamut D55",
    "clog3": "CanonLog3 CinemaGamut D55",
    "vlog": "V-Log V-Gamut",
    "logc3": "ARRI LogC3 (EI800)",
    "logc4": "ARRI LogC4",
    "applelog": "Apple Log",
    "dlog": "D-Log D-Gamut",
}
HDR = {"arib-std-b67": "hlg", "smpte2084": "pq"}
SPACES = ("rec709", "hlg", "pq", *LOGS)
# White of a page, in cd/m2, in HDR (ITU-R BT.2408), and the peak the pictures are taken to be made for.
PAPER, PEAK = 203.0, 1000.0
SIZE = 65
# Written in what is converted here: it never is a second time.
MARK = "cutkiller-rec709-from-"
_LUMA_2020 = np.array([0.2627, 0.6780, 0.0593])
_LUMA_709 = np.array([0.2126, 0.7152, 0.0722])
_TO_709 = np.array(
    [[1.660491, -0.587641, -0.072850], [-0.124550, 1.132900, -0.008349], [-0.018151, -0.100579, 1.118730]]
)


def _ffmpeg() -> str:
    return os.environ.get("CUTKILLER_FFMPEG", "ffmpeg")


def _stream(path: str) -> dict[str, Any]:
    fields = "width,height,pix_fmt,color_transfer,color_primaries,color_space,color_range,codec_name"
    done = subprocess.run(
        [
            os.environ.get("CUTKILLER_FFPROBE", "ffprobe"),
            *[
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                f"stream={fields}:format=duration:format_tags=comment",
            ],
            *["-of", "json", path],
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    seen = json.loads(done.stdout)
    if not seen.get("streams"):
        raise ValueError(f"pas d'image dans {path}")
    whole = seen.get("format", {})
    comment = whole.get("tags", {}).get("comment", "")
    return {**seen["streams"][0], "duration": float(whole.get("duration", 0) or 0), "made": MARK in comment}


def _matrix(info: dict[str, Any]) -> str:
    """Comment ses couleurs sont codées ; sans étiquette, comme toute vidéo d'aujourd'hui."""
    space = info.get("color_space")
    if space in ("bt2020nc", "bt2020c"):
        return "bt2020"
    if space in ("smpte170m", "bt470bg"):
        return "bt601"
    return "bt709"


def _samples(path: str, info: dict[str, Any], count: int = 9) -> np.ndarray:
    """Quelques images réparties sur la vidéo, telles que codées (0 à 1)."""
    w, h = 160, max(2, round(160 * info["height"] / info["width"]))
    out = []
    for k in range(count):
        at = info["duration"] * (k + 0.5) / count
        done = subprocess.run(
            [
                *[_ffmpeg(), "-v", "error", "-nostdin", "-ss", f"{at:.3f}", "-i", path, "-frames:v", "1"],
                *["-vf", f"scale={w}:{h}:flags=area:in_color_matrix={_matrix(info)},format=rgb48le"],
                *["-f", "rawvideo", "-"],
            ],
            capture_output=True,
            check=True,
        )
        if len(done.stdout) == w * h * 6:
            out.append(np.frombuffer(done.stdout, "<u2").reshape(-1, 3) / 65535)
    if not out:
        raise ValueError(f"aucune image lisible dans {path}")
    return np.stack(out)


def looks_flat(pictures: np.ndarray) -> bool:
    """Ni noir, ni blanc, peu de couleur sur presque toutes les images : la marque d'un profil log.

    Mesuré sur 31 plans, tels quels puis recodés en S-Log3 : 30 reconnus, 2 pris à tort. Un avertissement, jamais une preuve.
    """
    flat = 0
    for p in pictures:
        luma = p @ _LUMA_709
        low, high = np.percentile(luma, [1, 99])
        colour = np.median(p.max(1) - p.min(1))
        flat += bool(low > 0.085 and high < 0.85 and colour < 0.24)
    return flat >= 0.8 * len(pictures)


def identify(request: dict[str, Any]) -> dict[str, Any]:
    """`{path}` -> `{space, sure, flat, made, ...}`. `sure` : c'est écrit dans le fichier ; un log ne l'est presque jamais."""
    info = _stream(request["path"])
    pix = info.get("pix_fmt", "")
    bits = next((n for n in (16, 12, 10) if f"p{n}" in pix or f"{n}le" in pix), 8)
    transfer = info.get("color_transfer", "unknown")
    flat = not info["made"] and looks_flat(_samples(request["path"], info))
    space = HDR.get(transfer, "rec709")
    sure = transfer in HDR or (transfer not in ("unknown", "unspecified", "reserved") and not flat)
    return {
        "space": space,
        "sure": sure,
        "flat": flat,
        "made": info["made"],
        "bits": bits,
        "transfer": transfer,
        "primaries": info.get("color_primaries", "unknown"),
        "matrix": _matrix(info),
        "range": info.get("color_range", "unknown"),
    }


def _pq(nits: np.ndarray | float) -> np.ndarray:
    y = np.clip(np.asarray(nits, float) / 10000, 0, None) ** 0.1593017578125
    return ((0.8359375 + 18.8515625 * y) / (1 + 18.6875 * y)) ** 78.84375


def _nits(code: np.ndarray) -> np.ndarray:
    e = np.clip(code, 0, None) ** (1 / 78.84375)
    return 10000 * (np.maximum(e - 0.8359375, 0) / (18.8515625 - 18.6875 * e)) ** (1 / 0.1593017578125)


def _light(space: str, code: np.ndarray) -> np.ndarray:
    """Lumière de l'écran (cd/m2, primaires Rec.2020) pour des valeurs HDR codées."""
    if space == "pq":
        return _nits(code)
    # ITU-R BT.2100, on a screen of 1000 cd/m2.
    scene = np.where(code <= 0.5, code**2 / 3, (np.exp((code - 0.55991073) / 0.17883277) + 0.28466892) / 12)
    return PEAK * scene * np.maximum(scene @ _LUMA_2020, 1e-9)[..., None] ** 0.2


def _rolled(nits: np.ndarray) -> np.ndarray:
    """Ce qui dépasse le blanc de la page y revient en douceur (ITU-R BT.2390) ; le reste ne bouge pas."""
    top, white = float(_pq(PEAK)), float(_pq(PAPER))
    e = np.minimum(_pq(nits) / top, 1)
    most = white / top
    knee = 1.5 * most - 0.5
    t = np.clip((e - knee) / (1 - knee), 0, 1)
    soft = (
        (2 * t**3 - 3 * t**2 + 1) * knee + (t**3 - 2 * t**2 + t) * (1 - knee) + (-2 * t**3 + 3 * t**2) * most
    )
    return _nits(np.where(e < knee, e, soft) * top)


def to_rec709(space: str, code: np.ndarray) -> np.ndarray:
    """Des valeurs codées dans `space` (n, 3) aux valeurs Rec.709 d'un écran SDR (gamma 2,4)."""
    if space in LOGS:
        import PyOpenColorIO as ocio

        config = ocio.Config.CreateFromBuiltinConfig(CONFIG)
        way = ocio.DisplayViewTransform(src=LOGS[space], display=DISPLAY, view=VIEW)
        out = np.ascontiguousarray(code, np.float32).copy()
        config.getProcessor(way).getDefaultCPUProcessor().applyRGB(out)
        return np.clip(out, 0, 1)
    if space not in ("hlg", "pq"):
        raise ValueError(f"espace inconnu : {space} ({', '.join(SPACES)})")
    light = _light(space, code)
    # The brightest of the three leads: a hue stays itself as it is brought down.
    peak = np.maximum(light.max(-1, keepdims=True), 1e-6)
    rgb = light * (_rolled(peak) / peak) / PAPER @ _TO_709.T
    # Out of what a Rec.709 screen shows: nearer to its own grey, not cut channel by channel.
    grey = np.clip(rgb @ _LUMA_709, 0, 1)[..., None]
    low, high = rgb.min(-1, keepdims=True), rgb.max(-1, keepdims=True)
    keep = np.ones_like(grey)
    keep = np.where(low < 0, np.minimum(keep, grey / np.maximum(grey - low, 1e-9)), keep)
    keep = np.where(high > 1, np.minimum(keep, (1 - grey) / np.maximum(high - grey, 1e-9)), keep)
    return np.clip(grey + (rgb - grey) * keep, 0, 1) ** (1 / 2.4)


def cube(space: str, out: Path) -> Path:
    """La conversion en un fichier `.cube`, lu aussi par DaVinci Resolve."""
    axis = np.linspace(0, 1, SIZE)
    b, g, r = np.meshgrid(axis, axis, axis, indexing="ij")
    seen = to_rec709(space, np.stack([r, g, b], -1).reshape(-1, 3))
    lines = "\n".join(f"{x:.6f} {y:.6f} {z:.6f}" for x, y, z in seen)
    out.write_text(f'TITLE "{space} to Rec.709"\nLUT_3D_SIZE {SIZE}\n{lines}\n', encoding="ascii")
    return out


def convert(request: dict[str, Any]) -> dict[str, str]:
    """`{path, out, space}` -> `{out, lut}` : le film en Rec.709 10 bits, son compris, et sa LUT à côté."""
    space = request["space"]
    if space == "rec709" or space not in SPACES:
        raise ValueError(f"rien à convertir depuis « {space} » ({', '.join(SPACES[1:])})")
    info = _stream(request["path"])
    if info["made"]:
        raise ValueError("vidéo déjà ramenée en Rec.709 par CutKiller")
    matrix = _matrix(info)
    out = Path(request["out"])
    out.parent.mkdir(parents=True, exist_ok=True)
    lut = cube(space, out.with_suffix(".cube"))
    part = out.with_name(f"{out.stem}.part{out.suffix}")
    subprocess.run(
        [
            *[_ffmpeg(), "-v", "error", "-nostdin", "-y", "-i", str(Path(request["path"]).resolve())],
            # The first sound alone: the second one of phones (spatial) cannot be copied.
            *["-map", "0:v:0", "-map", "0:a:0?", "-c:a", "copy"],
            "-vf",
            (
                f"scale=in_color_matrix={matrix},format=gbrp16le,lut3d=file={lut.name}:interp=tetrahedral,"
                "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p10le"
            ),
            *["-c:v", "libx264", "-crf", "12", "-preset", "fast", "-colorspace", "bt709"],
            *["-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"],
            *["-metadata", f"comment={MARK}{space}", str(part.resolve())],
        ],
        cwd=out.parent,
        check=True,
    )
    os.replace(part, out)
    return {"out": str(out), "lut": str(lut)}
