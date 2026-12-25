"""Parts and downbeats of a song, on signals built at 120 BPM."""

from __future__ import annotations

from itertools import pairwise
from pathlib import Path

import numpy as np
import soundfile as sf

RATE = 22_050
BEAT = 0.5  # 120 BPM


def _tone(freq: float, decay: float) -> np.ndarray:
    t = np.arange(int(BEAT * RATE)) / RATE
    return np.sin(2 * np.pi * freq * t) * np.exp(-t * decay)


def _calm(n: int, gain: float = 0.15) -> np.ndarray:
    return np.tile(gain * _tone(440, 25), n)


def _strong(n: int) -> np.ndarray:
    # The click gives the kick its attack: without it the tracker locks on the off-beat hats.
    beat = 0.6 * _tone(60, 14) + 0.3 * _tone(1500, 90) + 0.2 * _tone(110, 2)
    hat = np.random.default_rng(1).standard_normal(int(0.04 * RATE))
    half = len(beat) // 2
    beat[half : half + len(hat)] += 0.08 * hat * np.linspace(1, 0, len(hat))
    return np.tile(beat, n)


def _analyze(tmp_path: Path, y: np.ndarray) -> dict:
    from cutkiller_workers.beats import beats

    path = tmp_path / "song.wav"
    sf.write(path, y.astype(np.float32), RATE, subtype="FLOAT")
    return beats({"path": str(path)})


def _assert_covers(result: dict) -> None:
    parts = result["sections"]
    assert parts[0]["start"] == 0 and parts[-1]["end"] == result["durationS"]
    for before, after in pairwise(parts):
        assert before["end"] == after["start"]
        if result["beats"][0] <= after["start"] <= result["beats"][-1]:
            assert after["start"] in result["beats"]


def test_parts_of_a_calm_strong_calm_song(tmp_path):
    result = _analyze(tmp_path, np.concatenate([_calm(16), _strong(16), _calm(8)]))
    _assert_covers(result)
    parts = result["sections"]
    assert [p["level"] for p in parts] == ["calm", "strong", "calm"]
    assert abs(parts[1]["start"] - 8.0) <= BEAT and abs(parts[2]["start"] - 16.0) <= BEAT
    assert result["steady"] is False


def test_a_rising_part_is_told_as_up(tmp_path):
    ramp = np.concatenate([_calm(1, g) for g in np.geomspace(0.03, 0.3, 16)])
    result = _analyze(tmp_path, np.concatenate([ramp, _strong(16)]))
    _assert_covers(result)
    assert result["sections"][0]["trend"] == "up"


def test_an_even_song_is_one_medium_part(tmp_path):
    result = _analyze(tmp_path, _strong(32))
    _assert_covers(result)
    assert [(p["level"], p["trend"]) for p in result["sections"]] == [("medium", "flat")]
    assert result["steady"] is True


def test_noise_and_silence_stay_one_part(tmp_path):
    noise = 0.1 * np.random.default_rng(2).standard_normal(12 * RATE)
    for y in (noise, np.zeros(12 * RATE)):
        result = _analyze(tmp_path, y)
        _assert_covers(result)
        assert len(result["sections"]) == 1 and result["steady"] is True


def test_downbeats_follow_the_kick():
    from cutkiller_workers.music import downbeats

    tick = 0.3 * _tone(1500, 60)
    song = np.concatenate([tick + 0.6 * _tone(60, 14) if i % 4 == 2 else tick for i in range(32)])
    grid = [i * BEAT for i in range(32)]
    assert downbeats(song.astype(np.float32), grid, RATE) == grid[2::4]


def test_beats_tempo_and_duration_are_unchanged(tmp_path):
    # The click track of test_analyzers: values read before the parts were added.
    hits = [0.25 + i * 0.5 for i in range(24)]
    y = np.zeros(int(12.5 * RATE))
    for h in hits:
        n = int(0.03 * RATE)
        y[int(h * RATE) : int(h * RATE) + n] += 0.8 * np.sin(2 * np.pi * 1000 * np.arange(n) / RATE)
    result = _analyze(tmp_path, y)
    assert (result["tempoBpm"], result["durationS"]) == (120.19, 12.5)
    assert len(result["beats"]) >= 20
    assert all(min(abs(b - h) for h in hits) < 0.005 for b in result["beats"])


def test_drums_and_bass_stand_out_from_a_held_chord(tmp_path):
    drums = _analyze(tmp_path, _strong(32))["sections"][0]
    t = np.arange(16 * RATE) / RATE
    chord = sum(0.05 * np.sin(2 * np.pi * f * t) for f in (440, 554, 659, 2637, 3322))
    held = _analyze(tmp_path, chord)["sections"][0]
    assert drums["bass"] > 0.6
    assert held["bass"] < 0.1
    assert drums["drums"] > held["drums"] + 0.3
    assert drums["attacks"] > 1.5
    assert held["attacks"] < 0.5


def test_lead_in_goes_back_to_where_the_song_is_heard():
    from cutkiller_workers.music import lead_in

    every = [i * BEAT for i in range(40)]
    y = np.concatenate([_calm(8, 0.002), _calm(8, 0.15), _strong(24)]).astype(np.float32)
    assert lead_in(y, every, every[18:], RATE) == every[8:18]
    assert lead_in(y, every, every, RATE) == []
    assert lead_in(y, every, [], RATE) == []


def _tune(notes: list[float], bars: int) -> np.ndarray:
    return np.tile(np.concatenate([0.3 * _tone(f, 3) for f in notes]), bars)


def test_a_chorus_that_comes_back_is_known():
    from cutkiller_workers.music import mark_repeats

    chorus, verse = [262, 330, 392, 523], [294, 370, 440, 587]
    bridge = [277, 311, 415, 466]
    y = np.concatenate([_tune(chorus, 4), _tune(verse, 4), _tune(chorus, 4), _tune(bridge, 4)])
    beats = [i * BEAT for i in range(64)]
    parts = [{"start": 8.0 * i, "end": 8.0 * (i + 1), "level": "medium"} for i in range(4)]
    mark_repeats(y.astype(np.float32), beats, parts, RATE)
    assert [p.get("like") for p in parts] == [None, None, 0, None]


def test_a_drop_is_found_on_its_beat_with_the_wait_before_it(tmp_path):
    # Six seconds of near silence no tracker finds a beat in, three strokes, then everything at once.
    quiet = 0.004 * np.random.default_rng(2).standard_normal(12 * int(BEAT * RATE))
    announce = _calm(3, 0.05)
    result = _analyze(tmp_path, np.concatenate([quiet, announce, _strong(32), _calm(8, 0.1)]))
    (drop,) = result["drops"]
    assert abs(drop["t"] - 7.5) <= 0.1 and drop["db"] >= 6
    beats = [*result["lead"], *result["beats"]]
    assert drop["t"] in beats and drop["t"] - beats[0] >= 3
    assert next(p["start"] for p in result["sections"] if p["level"] == "strong") == drop["t"]


def test_an_even_song_and_a_slow_rise_have_no_drop(tmp_path):
    from cutkiller_workers.music import drops

    assert drops(_strong(40), RATE) == []
    assert drops(np.concatenate([_strong(1) * g for g in np.geomspace(0.1, 1, 40)]), RATE) == []


def test_beats_leave_again_from_a_drop_they_walk_past():
    from cutkiller_workers.music import through_drops

    # The tracker follows the snares of the intro, half a beat off, and falls in step at 9 s.
    late = [round(0.25 + k * BEAT, 3) for k in range(17)]
    right = [round(9 + k * BEAT, 3) for k in range(20)]
    beats = through_drops([{"t": 6.0, "db": 10.0}], [*late, *right], lambda t: 1.0)
    assert [b for b in beats if b >= 6] == [round(6 + k * BEAT, 3) for k in range(26)]
    assert [b for b in beats if b < 5.8] == [b for b in late if b < 5.8]


def test_beats_that_are_struck_are_not_moved_for_a_drop():
    from cutkiller_workers.music import through_drops

    grid = [round(k * BEAT, 3) for k in range(40)]
    struck = lambda t: 1.0 if min(abs(t - b) for b in grid) < 0.03 else 0.2
    assert through_drops([{"t": 6.25, "db": 10.0}], grid, struck) == grid
    assert through_drops([{"t": 6.02, "db": 10.0}], grid, struck) == grid
