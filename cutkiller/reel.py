"""Reel mode: turn a raw talking-head take into a tight cut.

1. Retakes: when a sentence is restarted, keep only the last attempt (no script needed).
2. Pauses: remove silences from the audio, keeping a short breath on each side.
The kept ranges are the intersection of both.

Pause logic adapted from third_party/ghost-editor/scripts/autocut.py (MIT, kurbaitaev). Whisper stretches
words across pauses, so pauses come from the audio, not from word timestamps.
"""
from __future__ import annotations

import difflib
from dataclasses import dataclass, field

from .media import Range
from .words import Sentence, Word, sentences

FILLERS = {"euh", "heu", "bah", "ben", "hum", "um", "uh", "uhm", "erm", "hmm", "mmh"}


def speech_ranges(silences: list[Range], duration: float, keep: float = 0.10, t0: float = 0.0,
                  t1: float | None = None, min_piece: float = 0.15) -> list[Range]:
    """Complement of the silences in [t0, t1], each piece padded by `keep` seconds of breath."""
    t1 = duration if t1 is None else t1
    out: list[Range] = []
    cur = t0
    for s, e in sorted(silences):
        if e <= t0 or s >= t1:
            continue
        if s <= t0:  # leading silence
            cur = max(cur, e - keep)
            continue
        out.append((round(cur, 3), round(min(s + keep, t1), 3)))
        cur = e - keep
    if cur < t1 - 0.05:
        out.append((round(cur, 3), round(t1, 3)))
    return [(a, b) for a, b in out if b - a > min_piece]


def _content(tokens: list[str]) -> list[str]:
    return [t for t in tokens if t not in FILLERS]


def is_retake_of(first: Sentence, later: Sentence, min_ratio: float = 0.75) -> bool:
    """`first` is an abandoned attempt of `later`: similar wording, or a false start that `later` begins with."""
    a, b = _content(first.tokens), _content(later.tokens)
    if not a or not b:
        return not a  # a filler-only "sentence" is dropped as soon as speech follows
    # false start: "So the main— So the main thing is...", also when the restart begins 1-2 words later
    # ("so the main— well, so the main thing"); a single word only counts at the very start (too common otherwise)
    for off in range(0, 3 if len(a) >= 2 else 1):
        window = b[off:off + len(a)]
        if len(window) == len(a) and difflib.SequenceMatcher(None, a, window).ratio() >= 0.8:
            return True
    # an unfinished attempt (no final punctuation: Whisper rarely punctuates a line it hears abandoned)
    # that starts like the next one: "Premier essai raté— Premier essai réussi."
    if not first.words[-1].ends_sentence and len(a) >= 2 and a[:2] == b[:2]:
        return True
    n = min(len(a), len(b))
    return difflib.SequenceMatcher(None, a[:max(n, 3)], b[:max(n, 3)]).ratio() >= min_ratio


@dataclass
class RetakePlan:
    kept: list[Sentence] = field(default_factory=list)
    dropped: list[tuple[Sentence, Sentence]] = field(default_factory=list)  # (dropped, replaced_by)


def drop_retakes(sents: list[Sentence], lookahead: int = 3, min_ratio: float = 0.75) -> RetakePlan:
    plan = RetakePlan()
    for i, s in enumerate(sents):
        later = next((t for t in sents[i + 1:i + 1 + lookahead] if is_retake_of(s, t, min_ratio)), None)
        if later is not None:
            plan.dropped.append((s, later))
        else:
            plan.kept.append(s)
    return plan


def sentence_ranges(kept: list[Sentence], lead: float = 0.15, tail: float = 0.25) -> list[Range]:
    return merge([(max(0.0, s.start - lead), s.end + tail) for s in kept])


def merge(ranges: list[Range], gap: float = 0.0) -> list[Range]:
    out: list[Range] = []
    for a, b in sorted(ranges):
        if out and a <= out[-1][1] + gap:
            out[-1] = (out[-1][0], max(out[-1][1], b))
        else:
            out.append((a, b))
    return out


def intersect(xs: list[Range], ys: list[Range], min_piece: float = 0.15) -> list[Range]:
    out: list[Range] = []
    i = j = 0
    xs, ys = merge(xs), merge(ys)
    while i < len(xs) and j < len(ys):
        a, b = max(xs[i][0], ys[j][0]), min(xs[i][1], ys[j][1])
        if b - a > min_piece:
            out.append((round(a, 3), round(b, 3)))
        if xs[i][1] < ys[j][1]:
            i += 1
        else:
            j += 1
    return out


def plan_reel(words: list[Word], silences: list[Range], duration: float, retakes: bool = True,
              keep: float = 0.10, max_gap: float = 0.7) -> dict:
    """Ranges to keep + a human-readable report of what was removed."""
    audio = speech_ranges(silences, duration, keep=keep)
    report = {"dropped_retakes": []}
    if retakes and words:
        plan = drop_retakes(sentences(words, max_gap=max_gap))
        ranges = intersect(audio, sentence_ranges(plan.kept))
        report["dropped_retakes"] = [{"start": d.start, "end": d.end, "text": d.text, "kept_instead": k.text}
                                     for d, k in plan.dropped]
    else:
        ranges = audio
    kept = sum(b - a for a, b in ranges)
    report.update({"ranges": [list(r) for r in ranges], "source_duration": round(duration, 3),
                   "kept_duration": round(kept, 3), "removed_duration": round(duration - kept, 3)})
    return report
