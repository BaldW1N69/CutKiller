"""Détection des beats d'une musique (librosa, ISC), raffinés sur les onsets."""

from __future__ import annotations

from typing import Any

import numpy as np

from .audio import load_mono
from .music import (
    add_traits,
    border_on_drops,
    downbeats,
    drops,
    lead_in,
    mark_repeats,
    on_beats,
    sections,
    through_drops,
)

RATE = 22_050
HOP = 256  # 11.6 ms


def beats(request: dict[str, Any]) -> dict[str, Any]:
    import librosa

    y = load_mono(request["path"], RATE)
    onset_env = librosa.onset.onset_strength(y=y, sr=RATE, hop_length=HOP)
    tempo, frames = librosa.beat.beat_track(onset_envelope=onset_env, sr=RATE, hop_length=HOP, units="frames")
    onsets = librosa.onset.onset_detect(onset_envelope=onset_env, sr=RATE, hop_length=HOP, units="frames")
    # Snap each tracked beat to the strongest onset within ±60 ms: the tracker
    # smooths the tempo, the onset marks the actual hit.
    radius = round(0.06 * RATE / HOP)

    def on_hits(tracked: np.ndarray) -> list[float]:
        refined = []
        for f in tracked:
            near = onsets[np.abs(onsets - f) <= radius]
            refined.append(int(near[np.argmax(onset_env[near])]) if len(near) else int(f))
        times = librosa.frames_to_time(np.array(refined, dtype=int), sr=RATE, hop_length=HOP)
        return [round(float(_attack(y, t)), 3) for t in times]

    grid = on_hits(frames)
    # The tracker drops the weak beats at both ends: a quiet intro or outro would
    # vanish. The parts are read on the untrimmed grid; `beats` stays as before.
    _, untrimmed = librosa.beat.beat_track(
        onset_envelope=onset_env, sr=RATE, hop_length=HOP, units="frames", trim=False
    )
    every = on_hits(untrimmed)
    parts = sections(y, every, RATE)
    heard = [{**d, "t": round(_attack(y, d["t"] + 0.025, 0.06), 3)} for d in drops(y, RATE)]

    def strength(t: float) -> float:
        k = round(t * RATE / HOP)
        return float(onset_env[max(0, k - 2) : k + 3].max(initial=0.0))

    grid = through_drops(heard, grid, strength)
    found, lead = on_beats(heard, lead_in(y, every, grid, RATE), grid)
    border_on_drops(parts, found)
    add_traits(y, parts, RATE)
    mark_repeats(y, every, parts, RATE)
    return {
        "tempoBpm": round(float(np.atleast_1d(tempo)[0]), 2),
        "beats": grid,
        "lead": lead,
        "drops": found,
        "durationS": round(len(y) / RATE, 3),
        "downbeats": downbeats(y, grid, RATE),
        "sections": parts,
        # No contrast to edit against: the whole song sits at one level.
        "steady": len({p["level"] for p in parts}) == 1,
    }


def _attack(y: np.ndarray, t: float, radius_s: float = 0.04) -> float:
    """Sample-accurate hit: where the 1 ms envelope first crosses half of the
    local rise, around the onset frame (the onset function peaks up to one hop late)."""
    a = max(0, int((t - radius_s) * RATE))
    b = min(len(y), int((t + radius_s) * RATE))
    hop = max(1, RATE // 1000)
    seg = np.abs(y[a:b])
    if len(seg) < hop * 4:
        return t
    env = np.array([seg[i : i + hop].max() for i in range(0, len(seg) - hop, hop)])
    lo, hi = float(np.percentile(env, 10)), float(env.max())
    if hi <= lo * 2:
        return t
    rise = np.argmax(env >= lo + 0.5 * (hi - lo))
    return (a + rise * hop) / RATE
