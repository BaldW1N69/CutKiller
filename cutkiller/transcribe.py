"""Word-level transcription with faster-whisper (CUDA on NVIDIA, int8 on CPU).

Output keeps the claude-shorts format (segments[].words[] + Remotion captions[]) so the Remotion
caption renderer in third_party/claude-shorts/remotion can read it unchanged.
Adapted from third_party/claude-shorts/scripts/transcribe.py (MIT, Daniel Agrici).
"""
from __future__ import annotations

import json
import os
import sys
import tempfile
import time
from pathlib import Path

from . import media


def pick_device(device: str = "auto") -> tuple[str, str]:
    """(device, compute_type). Uses CTranslate2's own CUDA check: no PyTorch needed on Windows."""
    if device == "auto":
        _add_cuda_dlls()
        try:
            import ctranslate2
            device = "cuda" if ctranslate2.get_cuda_device_count() > 0 else "cpu"
        except Exception:
            device = "cpu"
    return device, ("float16" if device == "cuda" else "int8")


def read_wav(path: Path):
    """16 kHz mono PCM -> float32 array. Bypasses faster-whisper's PyAV decoder (version breakages, Windows DLLs):
    FFmpeg already decoded the audio."""
    import wave

    import numpy as np

    with wave.open(str(path), "rb") as f:
        pcm = f.readframes(f.getnframes())
    return np.frombuffer(pcm, dtype=np.int16).astype(np.float32) / 32768.0


def _add_cuda_dlls() -> None:
    """Windows: the pip wheels nvidia-cublas-cu12 / nvidia-cudnn-cu12 put their DLLs in site-packages/nvidia/*/bin,
    which is not on the DLL search path. Register them so CTranslate2 finds cuBLAS and cuDNN."""
    if os.name != "nt":
        return
    for base in map(Path, sys.path):
        nv = base / "nvidia"
        if nv.is_dir():
            for bin_dir in nv.glob("*/bin"):
                os.add_dll_directory(str(bin_dir))
                os.environ["PATH"] = str(bin_dir) + os.pathsep + os.environ.get("PATH", "")


def load_model(model_size: str, device: str):
    _add_cuda_dlls()
    from faster_whisper import WhisperModel

    device, compute = pick_device(device)
    try:
        return WhisperModel(model_size, device=device, compute_type=compute), device, compute
    except Exception as e:  # missing cuBLAS/cuDNN DLLs on Windows is the usual cause
        if device != "cuda":
            raise
        print(f"[cutkiller] CUDA indisponible ({e.__class__.__name__}: {e}); repli sur le CPU.")
        return WhisperModel(model_size, device="cpu", compute_type="int8"), "cpu", "int8"


def transcribe(src: str | Path, out: str | Path, model_size: str = "large-v3", device: str = "auto",
               language: str | None = None) -> dict:
    src = Path(src)
    t0 = time.time()
    duration = media.probe_duration(src)
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / "audio.wav"
        media.extract_audio(src, wav)
        audio = read_wav(wav)
        model, device, compute = load_model(model_size, device)
        seg_iter, info = model.transcribe(audio, beam_size=5, word_timestamps=True, language=language,
                                          vad_filter=True,
                                          vad_parameters={"min_silence_duration_ms": 500, "speech_pad_ms": 200})
        segments, captions = [], []
        for seg in seg_iter:
            words = []
            for w in seg.words or []:
                words.append({"word": w.word.strip(), "start": round(w.start, 3), "end": round(w.end, 3)})
                captions.append({"text": w.word, "startMs": int(w.start * 1000), "endMs": int(w.end * 1000)})
            segments.append({"start": round(seg.start, 3), "end": round(seg.end, 3),
                             "text": seg.text.strip(), "words": words})
    data = {
        "source": str(src),
        "language": info.language,
        "language_probability": round(info.language_probability, 3),
        "duration": round(duration, 3),
        "word_count": sum(len(s["words"]) for s in segments),
        "model": model_size,
        "device": device,
        "compute_type": compute,
        "transcription_time_sec": round(time.time() - t0, 1),
        "segments": segments,
        "captions": captions,
    }
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    return data
