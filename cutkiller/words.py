"""Transcript model shared by every step: a flat, time-sorted list of words, and sentences built from it."""
from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path

SENTENCE_END = (".", "?", "!", "…")


@dataclass
class Word:
    text: str
    start: float
    end: float

    @property
    def ends_sentence(self) -> bool:
        return self.text.rstrip().rstrip('"»)').endswith(SENTENCE_END)


@dataclass
class Sentence:
    words: list[Word]

    @property
    def start(self) -> float:
        return self.words[0].start

    @property
    def end(self) -> float:
        return self.words[-1].end

    @property
    def text(self) -> str:
        return " ".join(w.text for w in self.words)

    @property
    def tokens(self) -> list[str]:
        return tokens(self.text)


def tokens(text: str) -> list[str]:
    return [t for t in (re.sub(r"[^\w'-]+", "", w.lower()) for w in text.split()) if t]


def load_words(transcript: str | Path | dict) -> list[Word]:
    """Words from a CutKiller / claude-shorts transcript (segments[].words[] with word|text, start, end)."""
    data = transcript if isinstance(transcript, dict) else json.loads(Path(transcript).read_text(encoding="utf-8"))
    raw = data.get("words")
    if raw is None:
        raw = [w for seg in data.get("segments", []) for w in seg.get("words", [])]
    words = [Word((w.get("word") or w.get("text") or "").strip(), float(w["start"]), float(w["end"])) for w in raw]
    words = [w for w in words if w.text]
    words.sort(key=lambda w: w.start)
    return words


def sentences(words: list[Word], max_gap: float = 0.7) -> list[Sentence]:
    """Split on sentence punctuation, or on a pause longer than max_gap (Whisper often drops punctuation in retakes)."""
    out: list[Sentence] = []
    cur: list[Word] = []
    for w in words:
        if cur and w.start - cur[-1].end > max_gap:
            out.append(Sentence(cur))
            cur = []
        cur.append(w)
        if w.ends_sentence:
            out.append(Sentence(cur))
            cur = []
    if cur:
        out.append(Sentence(cur))
    return out
