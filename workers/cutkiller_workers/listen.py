"""What is heard in a stretch of a song: its instruments one by one, its mood, its words.

The instruments are taken apart first (Hybrid Demucs, MIT, served by torchaudio): a snare is found on
the drums alone, a word on the voice alone. The mood is told by CLAP (Apache-2.0), which compares a
sound with sentences.
"""

from __future__ import annotations

import os
import subprocess
from functools import cache
from typing import Any

import numpy as np

from .audio import media_input
from .device import from_disk, torch_device

RATE = 44_100
#: Seconds taken apart at once, and how much two pieces share.
PIECE_S, SHARED_S = 10, 1
HOP = 256
#: A drum this much under the loudest ones of the stretch is not heard as a hit.
FAINT_DB = -18
#: The song stops: this much under its loud level, for this long.
HUSH_DB, HUSH_S = -14, 0.2

#: A quick phrase: this many notes, none waiting longer than `gap_s`, over this share of the time at most.
# Two notes closer than this are one stroke.
STROKES_APART_S = 0.14
LICK = {"notes": 4, "note_s": 0.08, "gap_s": 0.4, "quick_s": 0.3, "share": 0.65}

#: Asked of any song, the model leans to « happy » and « dark »: its mean answer over 37 songs edits are cut on.
USUAL = {
    "dark": 0.26,
    "sad": 0.08,
    "dreamy": 0.10,
    "calm": 0.08,
    "happy": 0.30,
    "epic": 0.12,
    "intense": 0.06,
}
MOODS = {
    "dark": "dark menacing music",
    "sad": "sad melancholic music",
    "dreamy": "romantic dreamy music",
    "calm": "calm peaceful music",
    "happy": "happy joyful music",
    "epic": "epic heroic music",
    "intense": "aggressive intense music",
}


@cache
def _separator():
    from torchaudio.pipelines import HDEMUCS_HIGH_MUSDB_PLUS

    model = HDEMUCS_HIGH_MUSDB_PLUS.get_model().eval().to(torch_device())
    return model, list(model.sources)


@cache
def _mood_model():
    from transformers import ClapModel, ClapProcessor

    name, revision = "laion/clap-htsat-unfused", "8fa0f1c6d0433df6e97c127f64b2a1d6c0dcda8a"
    model = from_disk(lambda **where: ClapModel.from_pretrained(name, revision=revision, **where))
    reader = from_disk(lambda **where: ClapProcessor.from_pretrained(name, revision=revision, **where))
    return model.eval(), reader


def _load(path: str, start: float, seconds: float) -> np.ndarray:
    """(2, samples)."""
    ffmpeg = os.environ.get("CUTKILLER_FFMPEG", "ffmpeg")
    cmd = [ffmpeg, "-v", "error", "-nostdin", "-ss", f"{start:.6f}", "-t", f"{seconds:.6f}"]
    cmd += [*media_input(path), "-map", "0:a:0", "-ac", "2", "-ar", str(RATE), "-f", "f32le", "-"]
    out = subprocess.run(cmd, capture_output=True, check=True).stdout
    return np.frombuffer(out, dtype=np.float32).reshape(-1, 2).T.copy()


def stems(y: np.ndarray) -> dict[str, np.ndarray]:
    """The instruments of a stereo sound, each in mono: drums, bass, other, vocals."""
    import torch

    model, names = _separator()
    x = torch.from_numpy(y)
    middle, spread = x.mean(0).mean(), x.mean(0).std()
    if not spread > 1e-6:
        return {n: np.zeros(y.shape[1], np.float32) for n in names}
    piece, shared, total = PIECE_S * RATE, SHARED_S * RATE, y.shape[1]
    out, weight = torch.zeros(len(names), 2, total), torch.zeros(total)
    with torch.inference_mode():
        for a in range(0, max(1, total - shared), piece - shared):
            part = (x[:, a : a + piece] - middle) / spread
            n = part.shape[1]
            padded = torch.nn.functional.pad(part, (0, piece - n))
            made = model(padded[None].to(torch_device()))[0].cpu()[..., :n]
            fade = torch.ones(n)
            ramp = torch.linspace(0.01, 1, min(shared, n))
            if a > 0:
                fade[: len(ramp)] *= ramp
            if a + n < total:
                fade[-len(ramp) :] *= ramp.flip(0)
            out[..., a : a + n] += made * fade
            weight[a : a + n] += fade
    mono = (out / weight * spread + middle).mean(1).numpy()
    return dict(zip(names, mono, strict=True))


def hits(drums: np.ndarray) -> list[dict[str, Any]]:
    """Every kick and snare, on its attack, with how hard it is struck (1: the hardest)."""
    import librosa

    if not np.any(np.abs(drums) > 1e-4):
        return []
    n_fft = 1024
    power = np.abs(librosa.stft(drums, n_fft=n_fft, hop_length=HOP)) ** 2
    freqs = np.fft.rfftfreq(n_fft, 1 / RATE)
    env = librosa.onset.onset_strength(y=drums, sr=RATE, hop_length=HOP)
    frames = librosa.onset.onset_detect(onset_envelope=env, sr=RATE, hop_length=HOP, delta=0.05)
    band = lambda lo, hi: power[(freqs >= lo) & (freqs < hi)].sum(0)
    low, crack, all_of_it = band(30, 130), band(1500, 7000), power.sum(0)
    after = [slice(f, f + max(1, round(0.06 * RATE / HOP))) for f in frames]
    if not after:
        return []
    peak = lambda of: np.array([float(of[a].max(initial=0)) for a in after])
    level, kick, snare = peak(all_of_it), peak(low), peak(crack)
    # Each against its own loudest: a snare is always far weaker than a kick in raw power.
    usual = lambda v: v / max(1e-12, float(np.percentile(v, 90)))
    strike = 10 * np.log10(usual(level) + 1e-12)
    kinds = np.where(usual(snare) > usual(kick), "snare", "kick")
    kept = [(int(f), str(kind), float(db)) for f, kind, db in zip(frames, kinds, strike, strict=True)]
    return [
        {
            "t": round(_attack(drums, f * HOP / RATE), 3),
            "kind": kind,
            "force": round(float(np.clip(1 + db / -FAINT_DB, 0, 1)), 2),
        }
        for f, kind, db in kept
        if db > FAINT_DB
    ]


def strokes(instruments: np.ndarray) -> list[float]:
    """Every note struck, whatever strikes it: an intro of marimba or claps has no kick and no snare."""
    import librosa

    if not np.any(np.abs(instruments) > 1e-4):
        return []
    # The median over the bands: a note rings in many of them, what leaks from the voice in few.
    env = librosa.onset.onset_strength(y=instruments, sr=RATE, hop_length=HOP, fmax=2500, aggregate=np.median)
    wait = round(STROKES_APART_S * RATE / HOP)
    found = librosa.onset.onset_detect(onset_envelope=env, sr=RATE, hop_length=HOP, delta=0.1, wait=wait)
    return [round(float(f) * HOP / RATE, 3) for f in found]


def licks(melody: np.ndarray) -> list[list[float]]:
    """The notes of each quick phrase of a guitar, a keyboard, a synth, between two held notes or rests.

    Empty when the melody never rests: a phrase that never stops is no event.
    """
    import librosa

    if not np.any(np.abs(melody) > 1e-4):
        return []
    env = librosa.onset.onset_strength(y=melody, sr=RATE, hop_length=HOP)
    found = librosa.onset.onset_detect(onset_envelope=env, sr=RATE, hop_length=HOP, delta=0.05)
    step = round(0.06 * RATE)
    level = lambda t: float(10 * np.log10((melody[int(t * RATE) :][:step] ** 2).mean() + 1e-10))
    loud = float(np.percentile(_levels(melody, step), 90))
    notes: list[float] = []
    for t in (f * HOP / RATE for f in found):
        # Closer than this it is a string that buzzes, not another note.
        apart = not notes or t - notes[-1] >= LICK["note_s"]
        if apart and t * RATE + step < len(melody) and level(t) > loud + FAINT_DB:
            notes.append(t)
    phrases: list[list[float]] = []
    for t in notes:
        if phrases and t - phrases[-1][-1] <= LICK["gap_s"]:
            phrases[-1].append(t)
        else:
            phrases.append([t])
    kept = [p for p in phrases if len(p) >= LICK["notes"] and float(np.median(np.diff(p))) <= LICK["quick_s"]]
    played = sum(p[-1] - p[0] for p in kept)
    if played > LICK["share"] * len(melody) / RATE:
        return []
    return [[round(_attack(melody, t), 3) for t in p] for p in kept]


def _attack(y: np.ndarray, t: float) -> float:
    """Where the sound first crosses half of its rise around `t`, to the millisecond."""
    step = RATE // 1000
    a = max(0, int((t - 0.03) * RATE))
    piece = np.abs(y[a : a + int(0.08 * RATE)])
    if len(piece) < 4 * step:
        return t
    env = piece[: len(piece) // step * step].reshape(-1, step).max(1)
    low, high = float(np.percentile(env, 10)), float(env.max())
    return (a + int(np.argmax(env >= low + (high - low) / 2)) * step) / RATE


def _spans(on: np.ndarray, least_s: float, gap_s: float, hop_s: float) -> list[list[float]]:
    """Stretches where `on` holds, short gaps closed, short stretches dropped."""
    out: list[list[float]] = []
    edges = np.flatnonzero(np.diff(np.concatenate([[0], on.astype(int), [0]])))
    for a, b in edges.reshape(-1, 2):
        start, end = a * hop_s, b * hop_s
        if out and start - out[-1][1] < gap_s:
            out[-1][1] = end
        else:
            out.append([start, end])
    return [[round(float(a), 3), round(float(b), 3)] for a, b in out if b - a >= least_s]


def _levels(y: np.ndarray, step: int) -> np.ndarray:
    whole = y[: len(y) // step * step].reshape(-1, step)
    return 10 * np.log10((whole**2).mean(1) + 1e-10)


def hushes(y: np.ndarray) -> list[list[float]]:
    """Where the song stops for an instant."""
    step = RATE // 50
    db = _levels(y, step)
    return _spans(db < np.percentile(db, 75) + HUSH_DB, HUSH_S, 0.0, 0.02) if len(db) else []


def sung(vocals: np.ndarray, y: np.ndarray) -> list[list[float]]:
    """Where someone sings or raps: the voice stands out of the rest."""
    step = RATE // 10
    voice, whole = _levels(vocals, step), _levels(y, step)
    return _spans((voice > whole - 9) & (voice > -45), 0.4, 0.5, 0.1)


def mood(y: np.ndarray) -> dict[str, float]:
    """How much the music is like each mood, as shares that add up to 1."""
    import librosa
    import torch

    model, reader = _mood_model()
    at = 48_000
    sound = librosa.resample(y, orig_sr=RATE, target_sr=at)
    size = 10 * at
    pieces = [sound[a : a + size] for a in range(0, max(1, len(sound) - size // 2), size)]
    unit = lambda v: torch.nn.functional.normalize(getattr(v, "pooler_output", v), dim=-1)
    with torch.inference_mode():
        heard = reader(audio=pieces, sampling_rate=at, return_tensors="pt", padding=True)
        said = reader(text=list(MOODS.values()), return_tensors="pt", padding=True)
        close = (unit(model.get_audio_features(**heard)) @ unit(model.get_text_features(**said)).T).mean(0)
        shares = torch.softmax(close * 12, 0)
    lift = {k: (float(v) / USUAL[k]) ** 2 for k, v in zip(MOODS, shares, strict=True)}
    return {k: round(v / sum(lift.values()), 3) for k, v in lift.items()}


def listen(request: dict[str, Any]) -> dict[str, Any]:
    """{path, start, end, words?} -> times in seconds of the file."""
    start, end = float(request["start"]), float(request["end"])
    y = _load(request["path"], start, end - start)
    whole = y.mean(0)
    parts = stems(y)
    shift = lambda spans: [[round(a + start, 3), round(b + start, 3)] for a, b in spans]
    result = {
        "in": start,
        "out": round(start + y.shape[1] / RATE, 3),
        "hits": [{**h, "t": round(h["t"] + start, 3)} for h in hits(parts["drums"])],
        "licks": [[round(t + start, 3) for t in p] for p in licks(parts["other"])],
        "strokes": [round(t + start, 3) for t in strokes(parts["drums"] + parts["bass"] + parts["other"])],
        "hushes": shift(hushes(whole)),
        "sung": shift(sung(parts["vocals"], whole)),
        "mood": mood(whole),
    }
    if request.get("words", True) and result["sung"]:
        result["words"] = _words(parts["vocals"], start, request.get("model", "small"))
    return result


def _words(vocals: np.ndarray, start: float, model_name: str) -> dict[str, Any]:
    """The words sung, with how sure each is."""
    import librosa

    from .device import whisper_compute_type
    from .transcribe import _model, detect_language

    model = _model(model_name, whisper_compute_type(None))
    voice = librosa.resample(vocals, orig_sr=RATE, target_sr=16_000)
    language = detect_language(model, voice)
    segments, _ = model.transcribe(
        voice, language=language, word_timestamps=True, vad_filter=False, condition_on_previous_text=False
    )
    words = [
        {
            "text": w.word.strip(),
            "start": round(w.start + start, 3),
            "end": round(w.end + start, 3),
            "sure": round(w.probability, 2),
        }
        for s in segments
        if s.no_speech_prob < 0.6
        for w in s.words or []
    ]
    return {"language": language, "words": words}
