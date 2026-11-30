"""Frame-accurate cutting/concatenation and platform export with FFmpeg (NVENC when it works, else x264).

Each kept range is its own input (`-ss/-t` before `-i`: accurate when re-encoding, and no frame buffering
the way split+trim does on long sources). Short audio fades at every join remove clicks.
Platform presets from third_party/claude-shorts/references/platform-specs.md (MIT, Daniel Agrici).
"""
from __future__ import annotations

import tempfile
from pathlib import Path

from . import media
from .media import Range

FADE = 0.015
CHUNK = 80  # inputs per ffmpeg call: keeps the command line far below Windows' 32 767-char limit


def _quality_args(encoder: str) -> list[str]:
    """Near-transparent intermediate quality; final bitrate is set by export()."""
    if encoder == "h264_nvenc":
        return ["-c:v", "h264_nvenc", "-preset", "p5", "-tune", "hq", "-rc", "vbr", "-cq", "17", "-b:v", "0"]
    return ["-c:v", "libx264", "-preset", "fast", "-crf", "16"]


def _cut_chunk(src: Path, ranges: list[Range], out: Path, encoder: str, with_audio: bool, fps: float) -> None:
    args = [media.tool("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error"]
    for a, b in ranges:  # +0.1 s margin: the filters below trim each piece to its exact frame count
        args += ["-ss", f"{a:.3f}", "-t", f"{b - a + 0.1:.3f}", "-i", str(src)]
    parts, labels = [], []
    for i, (a, b) in enumerate(ranges):
        # Video and audio of every piece get the exact same length (whole frames), so A/V never drifts over joins.
        n = max(1, round((b - a) * fps))
        d = n / fps
        parts.append(f"[{i}:v:0]fps={fps:.6f},setpts=PTS-STARTPTS,trim=end_frame={n},tpad=stop_mode=clone:stop={n}"
                     f",trim=end_frame={n}[v{i}]")
        labels.append(f"[v{i}]")
        if with_audio:
            fade_out = max(0.0, d - FADE)
            parts.append(f"[{i}:a:0]aresample=48000,asetpts=PTS-STARTPTS,apad=whole_dur={d:.6f},"
                         f"atrim=duration={d:.6f},afade=t=in:d={FADE},afade=t=out:st={fade_out:.6f}:d={FADE}[a{i}]")
            labels.append(f"[a{i}]")
    parts.append("".join(labels) + f"concat=n={len(ranges)}:v=1:a={1 if with_audio else 0}"
                 + ("[v][a]" if with_audio else "[v]"))
    args += ["-filter_complex", ";".join(parts), "-map", "[v]"]
    if with_audio:
        args += ["-map", "[a]", "-c:a", "aac", "-b:a", "256k", "-ar", "48000"]
    args += _quality_args(encoder) + ["-pix_fmt", "yuv420p", str(out)]
    media.run(args)


def cut(src: str | Path, ranges: list[Range], out: str | Path, encoder: str | None = None) -> Path:
    """Keep only `ranges` of `src`, joined in order, into `out`."""
    src, out = Path(src), Path(out)
    if not ranges:
        raise media.MediaError("Aucune plage à garder.")
    info = media.probe_video(src)
    if info is None:
        raise media.MediaError(f"{src} n'a pas de piste vidéo.")
    encoder = encoder or media.video_encoder()
    with_audio = media.has_audio(src)
    out.parent.mkdir(parents=True, exist_ok=True)
    chunks = [ranges[i:i + CHUNK] for i in range(0, len(ranges), CHUNK)]
    if len(chunks) == 1:
        _cut_chunk(src, chunks[0], out, encoder, with_audio, info["fps"])
        return out
    with tempfile.TemporaryDirectory() as tmp:
        files = []
        for k, ch in enumerate(chunks):
            f = Path(tmp) / f"part_{k:03d}.mp4"
            _cut_chunk(src, ch, f, encoder, with_audio, info["fps"])
            files.append(f)
        lst = Path(tmp) / "list.txt"
        lst.write_text("".join(f"file '{f.as_posix()}'\n" for f in files), encoding="utf-8")
        media.run([media.tool("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0",
                   "-i", str(lst), "-c", "copy", str(out)])
    return out


PLATFORMS = {
    # video bitrate args, audio bitrate, audio rate
    "youtube": (["-b:v", "12M", "-maxrate", "14M", "-bufsize", "24M"], "192k", "48000"),
    "tiktok": (["-maxrate", "10M", "-bufsize", "20M"], "128k", "44100"),  # quality-based (crf/cq 18)
    "instagram": (["-b:v", "4500k", "-maxrate", "5000k", "-bufsize", "10M"], "128k", "44100"),
}


def frame_filter(info: dict, frame: str) -> str:
    """9:16 1080x1920. crop: centre crop (reframing on the face comes later); fit: letterbox."""
    if frame == "crop":
        return "crop='min(iw,ih*9/16)':'min(ih,iw*16/9)',scale=1080:1920,setsar=1"
    return "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1"


def export(src: str | Path, out: str | Path, platform: str = "youtube", frame: str = "crop",
           encoder: str | None = None) -> Path:
    src, out = Path(src), Path(out)
    if platform not in PLATFORMS:
        raise ValueError(f"Plateforme inconnue : {platform} ({', '.join(PLATFORMS)})")
    info = media.probe_video(src)
    if info is None:
        raise media.MediaError(f"{src} n'a pas de piste vidéo.")
    encoder = encoder or media.video_encoder()
    vargs, abr, ar = PLATFORMS[platform]
    if encoder == "h264_nvenc":
        venc = ["-c:v", "h264_nvenc", "-preset", "p5", "-tune", "hq"] + (["-cq", "18"] if platform == "tiktok" else [])
    else:
        venc = ["-c:v", "libx264", "-preset", "slow"] + (["-crf", "18"] if platform == "tiktok" else [])
    args = [media.tool("ffmpeg"), "-y", "-hide_banner", "-loglevel", "error", "-i", str(src),
            "-vf", frame_filter(info, frame)] + venc + vargs + ["-profile:v", "high", "-pix_fmt", "yuv420p"]
    if media.has_audio(src):
        args += ["-af", "loudnorm=I=-14:TP=-1:LRA=11", "-c:a", "aac", "-b:a", abr, "-ar", ar]
    out.parent.mkdir(parents=True, exist_ok=True)
    media.run(args + ["-movflags", "+faststart", str(out)])
    return out
