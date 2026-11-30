"""Environment check: what CutKiller needs on this machine, and what is missing."""
from __future__ import annotations

import importlib.util
import platform
import shutil
import subprocess
import sys

from . import media


def _cmd(args: list[str]) -> str | None:
    try:
        return subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace",
                              timeout=20).stdout.strip()
    except (OSError, subprocess.TimeoutExpired):
        return None


def checks() -> list[tuple[str, bool, str]]:
    rows: list[tuple[str, bool, str]] = []
    rows.append(("Python >= 3.10", sys.version_info >= (3, 10), platform.python_version()))
    for name in ("ffmpeg", "ffprobe"):
        try:
            path = media.tool(name)
            rows.append((name, True, path))
        except media.MediaError as e:
            rows.append((name, False, str(e)))
    if rows[-1][1]:
        nvenc = media.encoder_works("h264_nvenc")
        rows.append(("Encodage GPU (NVENC)", nvenc, "actif" if nvenc else "absent : encodage CPU (libx264), plus lent"))
    gpu = _cmd(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader"]) if shutil.which("nvidia-smi") else None
    rows.append(("GPU NVIDIA", bool(gpu), gpu or "aucun : transcription sur CPU (int8)"))
    fw = importlib.util.find_spec("faster_whisper") is not None
    rows.append(("faster-whisper", fw, "installé" if fw else "pip install faster-whisper"))
    if fw:
        try:
            import ctranslate2
            n = ctranslate2.get_cuda_device_count()
            rows.append(("CUDA pour Whisper", n > 0, f"{n} GPU" if n else
                         "non : sous Windows, pip install nvidia-cublas-cu12 nvidia-cudnn-cu12"))
        except Exception as e:  # noqa: BLE001
            rows.append(("CUDA pour Whisper", False, str(e)))
    node = _cmd(["node", "--version"]) if shutil.which("node") else None
    rows.append(("Node.js (sous-titres Remotion, plus tard)", bool(node), node or "optionnel pour l'instant"))
    return rows


def main() -> int:
    required = {"Python >= 3.10", "ffmpeg", "ffprobe", "faster-whisper"}
    ok_all = True
    for name, ok, detail in checks():
        mark = "OK " if ok else ("!! " if name in required else "-- ")
        print(f"{mark} {name:<42} {detail}")
        ok_all &= ok or name not in required
    print("\nPrêt." if ok_all else "\nIl manque des éléments obligatoires (!!).")
    return 0 if ok_all else 1
