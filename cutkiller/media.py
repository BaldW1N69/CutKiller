"""FFmpeg / ffprobe helpers. Cross-platform (Windows first): no shell, list args, UTF-8 output."""
from __future__ import annotations

import functools
import os
import re
import shutil
import subprocess
from pathlib import Path

Range = tuple[float, float]


class MediaError(RuntimeError):
    pass


def tool(name: str) -> str:
    """Path of ffmpeg/ffprobe: $CUTKILLER_FFMPEG_DIR first, then PATH."""
    custom = os.environ.get("CUTKILLER_FFMPEG_DIR")
    if custom:
        for cand in (Path(custom) / f"{name}.exe", Path(custom) / name):
            if cand.is_file():
                return str(cand)
    found = shutil.which(name)
    if not found:
        raise MediaError(f"{name} introuvable. Installe FFmpeg (Windows : winget install Gyan.FFmpeg) "
                         f"ou définis CUTKILLER_FFMPEG_DIR.")
    return found


def run(args: list[str], check: bool = True) -> subprocess.CompletedProcess:
    res = subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if check and res.returncode != 0:
        raise MediaError(f"{Path(args[0]).name} a échoué ({res.returncode}) :\n{res.stderr[-1500:]}")
    return res


def probe_duration(path: str | Path) -> float:
    out = run([tool("ffprobe"), "-v", "error", "-show_entries", "format=duration",
               "-of", "csv=p=0", str(path)]).stdout.strip()
    try:
        return float(out)
    except ValueError as e:
        raise MediaError(f"Durée illisible pour {path}: {out!r}") from e


def probe_video(path: str | Path) -> dict | None:
    """{width, height, fps} of the first video stream, or None for audio-only files."""
    out = run([tool("ffprobe"), "-v", "error", "-select_streams", "v:0",
               "-show_entries", "stream=width,height,r_frame_rate", "-of", "csv=p=0", str(path)]).stdout.strip()
    if not out:
        return None
    w, h, rate = out.split(",")[:3]
    num, _, den = rate.partition("/")
    fps = float(num) / float(den or 1) if float(den or 1) else 30.0
    return {"width": int(w), "height": int(h), "fps": fps}


def has_audio(path: str | Path) -> bool:
    out = run([tool("ffprobe"), "-v", "error", "-select_streams", "a:0",
               "-show_entries", "stream=codec_type", "-of", "csv=p=0", str(path)]).stdout
    return "audio" in out


def extract_audio(src: str | Path, dst: str | Path, sample_rate: int = 16000) -> None:
    run([tool("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error", "-i", str(src),
         "-vn", "-acodec", "pcm_s16le", "-ar", str(sample_rate), "-ac", "1", str(dst)])


def detect_silences(src: str | Path, noise_db: float = -35.0, min_duration: float = 0.3,
                    duration: float | None = None) -> list[Range]:
    """Silence regions from ffmpeg silencedetect. A trailing silence with no end closes at the file end."""
    err = run([tool("ffmpeg"), "-hide_banner", "-nostats", "-i", str(src), "-vn",
               "-af", f"silencedetect=noise={noise_db}dB:d={min_duration}", "-f", "null", "-"]).stderr
    starts = [float(x) for x in re.findall(r"silence_start: (-?[\d.]+)", err)]
    ends = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", err)]
    if len(ends) < len(starts):
        ends += [duration if duration is not None else probe_duration(src)] * (len(starts) - len(ends))
    return [(max(0.0, s), e) for s, e in zip(starts, ends)]


@functools.lru_cache(maxsize=None)
def ffmpeg_major() -> int:
    m = re.search(r"ffmpeg version n?(\d+)", run([tool("ffmpeg"), "-version"]).stdout)
    return int(m.group(1)) if m else 6


@functools.lru_cache(maxsize=None)
def encoder_works(name: str) -> bool:
    """True if the encoder is compiled in AND usable here (NVENC is listed even without an NVIDIA GPU)."""
    res = run([tool("ffmpeg"), "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i",
               "color=c=black:s=256x256:d=0.2", "-frames:v", "3", "-c:v", name, "-f", "null", "-"], check=False)
    return res.returncode == 0


def video_encoder(prefer_gpu: bool = True) -> str:
    if prefer_gpu and os.environ.get("CUTKILLER_NO_GPU") != "1" and encoder_works("h264_nvenc"):
        return "h264_nvenc"
    return "libx264"
