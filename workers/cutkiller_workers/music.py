"""Parties et premiers temps d'une musique, lus sur la grille des temps."""

from __future__ import annotations

from itertools import pairwise
from typing import Any

import numpy as np

BASS_HZ = 150
# A rise this far under the loud parts cannot be heard once the edit is mixed.
LEAD_DB = 22
FRAME = 2048
FLOOR_DB = -60.0
#: Mean likeness of the notes of two parts, beat for beat, from which one is the other coming back.
SAME_NOTES = 0.6
ATTACK = 1.5  # onset strength of a note one hears struck
# Smallest spread of each series (dB, bass share, Hz, onsets/s) worth calling a
# change: below it, the z-score would only magnify the measuring noise.
SPREAD_FLOOR = (1.5, 0.08, 300.0, 1.0)


def _edges(y: np.ndarray, beats: list[float], rate: int) -> np.ndarray:
    """One segment per beat; what comes before the first beat belongs to it.

    A stub of a beat at the very end joins the one before: half a beat is quieter
    than a whole one and would read as a new part.
    """
    starts = [int(t * rate) for t in beats[1:]]
    if starts and len(y) - starts[-1] < 0.75 * np.median(np.diff(beats)) * rate:
        starts.pop()
    return np.array([0, *starts, len(y)])


def _spectrum(seg: np.ndarray, rate: int) -> tuple[np.ndarray, np.ndarray]:
    if len(seg) < FRAME:
        seg = np.pad(seg, (0, FRAME - len(seg)))
    frames = np.lib.stride_tricks.sliding_window_view(seg, FRAME)[:: FRAME // 2]
    power = (np.abs(np.fft.rfft(frames * np.hanning(FRAME), axis=1)) ** 2).mean(0)
    return np.fft.rfftfreq(FRAME, 1 / rate), power


def _db(seg: np.ndarray) -> float:
    power = float(np.mean(np.square(seg, dtype=np.float64))) if len(seg) else 0.0
    return max(FLOOR_DB, 10 * np.log10(power + 1e-12))


def _series(y: np.ndarray, edges: np.ndarray, rate: int) -> np.ndarray:
    """(4, beats): loudness, bass share, spectral centroid, onset density."""
    import librosa

    onsets = librosa.onset.onset_detect(y=y, sr=rate, units="samples") if np.any(y) else np.array([])
    lead = int(0.03 * rate)  # a hit on the beat may be marked just before it
    rows = []
    for a, b in pairwise(edges):
        freqs, power = _spectrum(y[a:b], rate)
        total = float(power.sum())
        loud = total > 1e-9
        hits = int(np.sum((onsets >= a - lead) & (onsets < b - lead)))
        rows.append(
            (
                _db(y[a:b]),
                float(power[freqs < BASS_HZ].sum()) / total if loud else 0.0,
                float((freqs * power).sum()) / total if loud else 0.0,
                hits * rate / max(1, b - a),
            )
        )
    return np.array(rows).T


def _borders(series: np.ndarray) -> list[int]:
    """Beats where the next 8 differ most from the 8 before, sharpest first."""
    med = np.median(series, axis=1, keepdims=True)
    iqr = np.subtract(*np.percentile(series, [75, 25], axis=1))
    z = (series - med) / np.maximum(iqr, SPREAD_FLOOR)[:, None]
    n = z.shape[1]
    novelty = np.zeros(n + 1)
    for k in range(4, n - 3):
        w = min(8, k, n - k)
        novelty[k] = np.linalg.norm(z[:, k : k + w].mean(1) - z[:, k - w : k].mean(1))
    peaks = [k for k in range(4, n - 3) if novelty[k] >= max(1.0, novelty[k - 1], novelty[k + 1])]
    kept: list[int] = []
    for k in sorted(peaks, key=lambda k: -novelty[k]):
        if all(abs(k - other) >= 8 for other in kept):
            kept.append(k)
    return sorted(kept)


def sections(y: np.ndarray, beats: list[float], rate: int) -> list[dict[str, Any]]:
    """Parts of the song, borders on beats, covering it from 0 to its end."""
    duration = round(len(y) / rate, 3)
    if len(beats) < 2:
        return [_section(0.0, duration, "medium", "flat", _db(y))]
    series = _series(y, _edges(y, beats, rate), rate)
    loud = series[0]
    low, high = np.percentile(loud, [33, 66])
    cuts = [0, *_borders(series), len(loud)]
    parts = []
    for a, b in pairwise(cuts):
        part = loud[a:b]
        # Medians: a beat straddling a border must not tip the level or the slope.
        typical = float(np.median(part))
        level = "medium"
        if len(cuts) > 2 and high - low >= 2:
            level = "calm" if typical <= low + 0.5 else "strong" if typical >= high - 0.5 else "medium"
        rise = _slope(part) * (len(part) - 1)
        trend = "up" if rise >= 3 else "down" if rise <= -3 else "flat"
        start = beats[a] if a else 0.0
        end = beats[b] if b < len(loud) else duration
        parts.append(_section(start, end, level, trend, typical))
    return parts


def add_traits(y: np.ndarray, parts: list[dict[str, Any]], rate: int) -> None:
    """What plays in each part: how much of it is drums, how heavy the bass, how many attacks a second.

    Unlike the level, these do not depend on the rest of the song: two songs compare.
    """
    import librosa

    hop = FRAME // 4
    power = np.abs(librosa.stft(y, n_fft=FRAME, hop_length=hop)) ** 2
    freqs = np.fft.rfftfreq(FRAME, 1 / rate)
    highs = power[freqs > 2000]
    # A hit fills a column of the spectrogram, a held note a line.
    _, hits = librosa.decompose.hpss(np.sqrt(highs))
    drums, treble = (hits**2).sum(0), highs.sum(0)
    bass, total = power[(freqs > 30) & (freqs < BASS_HZ)].sum(0), power.sum(0)
    # The detector scales to the song: on a held chord it would count the noise as notes.
    env = librosa.onset.onset_strength(y=y, sr=rate)
    found = librosa.onset.onset_detect(onset_envelope=env, sr=rate) if np.any(y) else np.array([], int)
    onsets = librosa.frames_to_time(found[env[found] > ATTACK], sr=rate)
    for part in parts:
        a = int(part["start"] * rate / hop)
        b = max(a + 1, int(part["end"] * rate / hop))
        count = int(np.sum((onsets >= part["start"]) & (onsets < part["end"])))
        part["drums"] = _share(drums[a:b], treble[a:b])
        part["bass"] = _share(bass[a:b], total[a:b])
        part["attacks"] = round(count / max(0.1, part["end"] - part["start"]), 2)


def mark_repeats(y: np.ndarray, beats: list[float], parts: list[dict[str, Any]], rate: int) -> None:
    """`like` on a part: the index of the first one before it that plays the same notes, beat for
    beat, at the same level. A chorus that comes back."""
    import librosa

    if len(beats) < 2 or len(parts) < 3 or not np.any(y):
        return
    chroma = librosa.feature.chroma_cqt(y=y, sr=rate, hop_length=FRAME // 2)
    edges = _edges(y, beats, rate) // (FRAME // 2)
    notes = np.array([chroma[:, a : max(a + 1, b)].mean(1) for a, b in pairwise(edges)])
    notes = notes - notes.mean(0)
    notes /= np.maximum(1e-9, np.linalg.norm(notes, axis=1, keepdims=True))
    at = [int(np.argmin(np.abs(np.array(beats) - p["start"]))) for p in parts]
    spans = [notes[a:b] for a, b in pairwise([*at, len(notes)])]
    for j, later in enumerate(spans):
        for i in range(j - 1):  # the part just before is not a return
            n = min(len(spans[i]), len(later), 32)
            if n < 8 or parts[i]["level"] != parts[j]["level"] or "like" in parts[i]:
                continue
            if float((spans[i][:n] * later[:n]).sum(1).mean()) >= SAME_NOTES:
                parts[j]["like"] = i
                break


def _share(some: np.ndarray, whole: np.ndarray) -> float:
    all_of_it = float(whole.sum())
    return round(float(some.sum()) / all_of_it, 3) if all_of_it > 1e-9 else 0.0


def _slope(values: np.ndarray) -> float:
    """Median of the slopes between every pair of beats (Theil-Sen)."""
    i, j = np.triu_indices(len(values), 1)
    return float(np.median((values[j] - values[i]) / (j - i))) if len(i) else 0.0


def _section(start: float, end: float, level: str, trend: str, db: float) -> dict[str, Any]:
    return {"start": start, "end": end, "level": level, "trend": trend, "loudnessDb": round(float(db), 2)}


def downbeats(y: np.ndarray, beats: list[float], rate: int) -> list[float]:
    """First beat of each bar: of the 4 phases, the one with the most bass.

    Bars are taken to have four beats. In three time the phase is wrong, but the
    cuts still fall on beats.
    """
    if not beats:
        return []
    bass = []
    for t in beats:
        a = max(0, int((t - 0.02) * rate))
        freqs, power = _spectrum(y[a : a + int(0.2 * rate)], rate)
        bass.append(float(power[freqs < BASS_HZ].sum()))
    phase = max(range(min(4, len(beats))), key=lambda p: float(np.mean(bass[p::4])))
    return beats[phase::4]


def lead_in(y: np.ndarray, every: list[float], grid: list[float], rate: int) -> list[float]:
    """Beats of the rise before the first tracked one, back to where the song is too quiet to be heard.

    The tracker drops them, and a short sound made for edits is a rise and its hit.
    """
    if len(grid) < 2:
        return []
    half = (grid[-1] - grid[0]) / (len(grid) - 1) / 2
    seconds = [_db(y[i : i + rate]) for i in range(0, max(1, len(y) - rate // 2), rate)]
    floor = float(np.percentile(seconds, 90)) - LEAD_DB
    lead: list[float] = []
    for t in reversed([t for t in every if t < grid[0] - half]):
        a = int(t * rate)
        if _db(y[a : a + int(2 * half * rate)]) < floor:
            break
        lead.insert(0, t)
    return lead
