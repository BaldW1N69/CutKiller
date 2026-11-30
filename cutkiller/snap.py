"""Shorts mode: snap proposed clip boundaries to natural cut points.

Never cut mid-word, prefer sentence starts/ends, settle in a nearby silence.
Adapted from third_party/claude-shorts/scripts/snap_boundaries.py (MIT, Daniel Agrici).
"""
from __future__ import annotations

from .media import Range
from .words import Word


def _prev_ends_sentence(words: list[Word], i: int, gap: float = 0.7) -> bool:
    """Sentence start: after final punctuation, or after a clear pause (Whisper often drops the punctuation)."""
    return i == 0 or words[i - 1].ends_sentence or words[i].start - words[i - 1].end > gap


def snap_start(words: list[Word], proposed: float, window: float = 1.5) -> float:
    cands = [(i, w) for i, w in enumerate(words) if abs(w.start - proposed) <= window]
    if not cands:
        return proposed
    starts = [c for c in cands if _prev_ends_sentence(words, c[0])] or cands
    return min(starts, key=lambda c: abs(c[1].start - proposed))[1].start


def snap_end(words: list[Word], proposed: float, window: float = 3.0, pad: float = 0.3) -> float:
    last = None
    for i, w in enumerate(words):
        if w.end <= proposed + 0.2:
            last = i
    if last is None:
        return proposed
    if words[last].ends_sentence:
        return words[last].end + pad
    for w in words[last + 1:]:
        if w.start > proposed + window:
            break
        if w.ends_sentence:
            return w.end + pad
    near = [w for w in words if abs(w.end - proposed) <= 1.0]
    return (min(near, key=lambda w: abs(w.end - proposed)).end + pad) if near else proposed


def _nearest_silence_mid(silences: list[Range], t: float, window: float) -> float | None:
    best, dist = None, window
    for s, e in silences:
        mid = (s + e) / 2
        if abs(mid - t) < dist:
            best, dist = mid, abs(mid - t)
    return best


def snap_segment(words: list[Word], silences: list[Range], start: float, end: float, duration: float,
                 min_len: float = 5.0, max_len: float = 60.0) -> Range:
    new_start, new_end = snap_start(words, start), snap_end(words, end)
    if silences:
        s = _nearest_silence_mid(silences, new_start, 1.5)
        # settle inside the pause, but never keep more than a breath of it (a long pause's midpoint can be 1 s away)
        if s is not None and s <= new_start:
            new_start = max(s, new_start - 0.25)
        e = _nearest_silence_mid(silences, new_end, 2.0)
        if e is not None and e >= new_end - 0.5:
            new_end = min(e, new_end + 0.2)
    new_start, new_end = max(0.0, new_start), min(duration, new_end)
    if new_end - new_start < min_len:
        new_end = min(new_start + min_len, duration)
    if new_end - new_start > max_len:
        new_end = new_start + max_len
    return round(new_start, 3), round(new_end, 3)
