"""What is heard in a song, on sounds whose strokes and silences are known."""

from __future__ import annotations

import numpy as np

from cutkiller_workers.listen import FAINT_DB, RATE, hits, hushes, licks, strokes, sung


def _kick() -> np.ndarray:
    t = np.arange(int(0.18 * RATE)) / RATE
    return 0.8 * np.sin(2 * np.pi * (55 + 60 * np.exp(-t * 40)) * t) * np.exp(-t * 18)


def _snare() -> np.ndarray:
    t = np.arange(int(0.15 * RATE)) / RATE
    noise = np.random.default_rng(3).standard_normal(len(t))
    return (0.35 * noise + 0.15 * np.sin(2 * np.pi * 190 * t)) * np.exp(-t * 28)


def _place(strokes: list[tuple[float, np.ndarray, float]], seconds: float) -> np.ndarray:
    y = np.zeros(int(seconds * RATE), np.float32)
    for at, sound, gain in strokes:
        a = int(at * RATE)
        y[a : a + len(sound)] += (gain * sound[: len(y) - a]).astype(np.float32)
    return y


def test_kicks_and_snares_are_told_apart_and_timed():
    kicks, snares = [0.5, 1.5, 2.5, 3.5], [1.0, 2.0, 3.0, 4.0]
    y = _place([(t, _kick(), 1) for t in kicks] + [(t, _snare(), 1) for t in snares], 5)
    heard = hits(y)
    for kind, wanted in (("kick", kicks), ("snare", snares)):
        at = [h["t"] for h in heard if h["kind"] == kind]
        assert len(at) == len(wanted)
        assert np.max(np.abs(np.array(at) - wanted)) < 0.012


def test_a_ghost_note_is_no_hit_and_silence_has_none():
    y = _place([(0.5, _kick(), 1), (1.0, _kick(), 10 ** ((FAINT_DB - 6) / 20)), (1.5, _kick(), 1)], 2.5)
    assert [round(h["t"], 1) for h in hits(y)] == [0.5, 1.5]
    assert hits(np.zeros(RATE, np.float32)) == []


def test_the_song_stops_and_someone_sings():
    t = np.arange(6 * RATE) / RATE
    band = (0.3 * np.sin(2 * np.pi * 220 * t)).astype(np.float32)
    band[int(3 * RATE) : int(3.5 * RATE)] *= 0.02
    [[a, b]] = hushes(band)
    assert abs(a - 3) < 0.05 and abs(b - 3.5) < 0.05
    voice = np.zeros_like(band)
    voice[RATE : 2 * RATE] = 0.3
    [[a, b]] = sung(voice, band + voice)
    assert abs(a - 1) < 0.15 and abs(b - 2) < 0.15


def _note(freq: float, seconds: float) -> np.ndarray:
    t = np.arange(int(seconds * RATE)) / RATE
    return 0.4 * sum(np.sin(2 * np.pi * freq * k * t) / k for k in (1, 2, 3)) * np.exp(-t * 2 / seconds)


def test_a_quick_phrase_is_told_from_held_notes():
    quick = [(3 + 0.18 * i, _note(330 * 2 ** ((i % 5) / 12), 0.17), 1) for i in range(8)]
    held = [(t, _note(262, 0.9), 1) for t in (0.2, 1.2, 2.1, 4.6, 5.6)]
    phrases = licks(_place(quick + held, 7))
    assert len(phrases) == 1
    assert np.abs(np.array(phrases[0][:8]) - [t for t, _, _ in quick]).max() < 0.03
    assert licks(np.zeros(RATE, np.float32)) == []


def test_a_melody_that_never_rests_has_no_phrase():
    assert licks(_place([(0.18 * i, _note(330, 0.17), 1) for i in range(38)], 7)) == []


def test_every_note_struck_is_heard_drum_or_not():
    t = np.arange(int(0.4 * RATE)) / RATE
    note = 0.4 * np.sin(2 * np.pi * 440 * t) * np.exp(-t * 14)
    # A sound cut short clicks: this one dies out.
    kick = _kick() * np.linspace(1, 0, len(_kick()))
    wanted = [0.5, 0.86, 1.22, 1.9, 2.4]
    y = _place([(at, note, 1) for at in wanted[:-1]] + [(wanted[-1], kick, 1)], 3)
    found = strokes(y)
    assert len(found) == len(wanted)
    assert np.max(np.abs(np.array(found) - wanted)) < 0.03
    assert strokes(np.zeros(RATE, np.float32)) == []
