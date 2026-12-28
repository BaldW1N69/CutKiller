"""Tests des workers d'analyse sur des signaux dont la vérité est connue."""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf

ROOT = Path(__file__).resolve().parents[2]
SPEECH = ROOT / ".cache" / "fixtures" / "speech-fr.wav"
TRUTH = ROOT / ".cache" / "fixtures" / "speech-fr.truth.json"


@pytest.fixture(scope="module")
def click_track(tmp_path_factory) -> tuple[Path, list[float]]:
    """120 BPM clicks over a quiet pad, first hit at 0.25 s."""
    rate = 44_100
    t = np.arange(int(rate * 12)) / rate
    y = 0.05 * np.sin(2 * np.pi * 110 * t)
    hits = [0.25 + 0.5 * k for k in range(23)]
    for h in hits:
        a = int(h * rate)
        n = int(0.03 * rate)
        y[a : a + n] += 0.8 * np.sin(2 * np.pi * 1000 * t[:n]) * np.exp(-np.arange(n) / (0.008 * rate))
    path = tmp_path_factory.mktemp("beats") / "clicks.wav"
    sf.write(path, y.astype(np.float32), rate)
    return path, hits


def test_beats_are_sample_accurate(click_track):
    from cutkiller_workers.beats import beats

    path, hits = click_track
    result = beats({"path": str(path)})
    assert abs(result["tempoBpm"] - 120) < 2
    errors = [min(abs(b - h) for h in hits) for b in result["beats"]]
    assert len(result["beats"]) >= 20
    assert max(errors) < 0.005  # 5 ms, well under a 30 fps frame


needs_speech = pytest.mark.skipif(
    not SPEECH.exists(), reason="fixture vocale absente : lancer `pnpm fixtures` (requiert espeak-ng)"
)


@needs_speech
def test_vad_covers_every_spoken_word():
    from cutkiller_workers.vad import vad

    result = vad({"path": str(SPEECH)})
    truth = json.loads(TRUTH.read_text())["words"]
    for w in truth:
        mid = (w["start"] + w["end"]) / 2
        assert any(s["start"] - 0.05 <= mid <= s["end"] + 0.05 for s in result["speech"]), w["text"]


def test_refine_boundaries_moves_ctc_edges_to_the_signal():
    from cutkiller_workers.align import refine_boundaries

    rate = 16_000
    audio = np.zeros(rate * 2, dtype=np.float32)
    rng = np.random.default_rng(0)
    audio[int(0.50 * rate) : int(0.90 * rate)] = 0.3 * rng.standard_normal(int(0.4 * rate))
    # CTC-like span: starts late, ends early.
    words = [{"text": "mot", "start": 0.56, "end": 0.80, "timing": "forced"}]
    out = refine_boundaries(audio, words, rate)
    assert abs(out[0]["start"] - 0.50) <= 0.01
    assert abs(out[0]["end"] - 0.90) <= 0.01


def test_refine_boundaries_pulls_whisper_edges_in_to_the_voice():
    from cutkiller_workers.align import refine_boundaries

    rate = 16_000
    audio = np.zeros(rate * 2, dtype=np.float32)
    rng = np.random.default_rng(0)
    audio[int(0.90 * rate) : int(1.30 * rate)] = 0.3 * rng.standard_normal(int(0.4 * rate))
    # Unaligned word (« 割 »): Whisper starts it 0.45 s before the voice.
    words = [{"text": "割", "start": 0.45, "end": 1.40, "timing": "whisper"}]
    out = refine_boundaries(audio, words, rate)
    assert abs(out[0]["start"] - 0.90) <= 0.01
    assert abs(out[0]["end"] - 1.30) <= 0.01
    assert out[0]["timing"] == "whisper"
    # Never pushed outwards, and a word over silence only is left alone.
    silent = [{"text": "x", "start": 0.1, "end": 0.3, "timing": "whisper"}]
    assert refine_boundaries(audio, silent, rate)[0]["start"] == 0.1


def test_refine_boundaries_keeps_a_word_spoken_over_music():
    from cutkiller_workers.align import refine_boundaries

    rate = 16_000
    rng = np.random.default_rng(0)
    # Music all along; « microgravity » starts softly, its stressed syllable comes 0.4 s later.
    level = np.full(rate * 2, 0.05)
    level[int(0.50 * rate) : int(0.90 * rate)] = 0.09
    level[int(0.90 * rate) : int(1.00 * rate)] = 0.30
    level[int(1.00 * rate) : int(1.10 * rate)] = 0.09
    audio = (level * rng.standard_normal(rate * 2)).astype(np.float32)
    words = [{"text": "microgravity", "start": 0.50, "end": 1.10, "timing": "forced"}]
    out = refine_boundaries(audio, words, rate)
    assert abs(out[0]["start"] - 0.50) <= 0.01
    assert abs(out[0]["end"] - 1.10) <= 0.02


def test_merge_apostrophes():
    from cutkiller_workers.align import merge_apostrophes

    words = [{"text": "aujourd", "start": 0.0, "end": 0.3}, {"text": "'hui", "start": 0.3, "end": 0.5}]
    assert merge_apostrophes(words) == [{"text": "aujourd'hui", "start": 0.0, "end": 0.5, "prob": 1.0}]


def test_merge_split_words_and_punctuation():
    from cutkiller_workers.align import merge_apostrophes

    words = [
        {"text": "que", "start": 7.92, "end": 8.0, "prob": 0.9},
        {"text": "pensez", "start": 8.04, "end": 8.3, "prob": 0.9},
        {"text": "-vous", "start": 8.34, "end": 8.7, "prob": 0.8},
        {"text": "du", "start": 9.59, "end": 9.68, "prob": 0.9},
        {"text": "projet", "start": 9.7, "end": 9.9, "prob": 0.9},
        # Detached « ? », timestamped inside the next word.
        {"text": "?", "start": 9.94, "end": 10.2, "prob": 0.5},
        {"text": "Alors,", "start": 10.92, "end": 11.2, "prob": 0.9},
        {"text": "...", "start": 11.2, "end": 11.4, "prob": 0.3},
    ]
    out = merge_apostrophes(words)
    assert [w["text"] for w in out] == ["que", "pensez-vous", "du", "projet?", "Alors,..."]
    assert out[1]["end"] == 8.7
    # The mark adds no duration to the word it joins.
    assert out[3]["end"] == 9.9


@pytest.mark.models
@needs_speech
def test_transcription_is_word_accurate_on_french_speech():
    """Whisper + alignement forcé : erreur de frontière ≤ 1 frame à 30 fps au p95."""
    import difflib
    import re

    from cutkiller_workers.transcribe import transcribe

    result = transcribe({"path": str(SPEECH), "model": "large-v3-turbo"})
    truth = json.loads(TRUTH.read_text())["words"]
    norm = lambda s: re.sub(r"[^\w']", "", s.lower())
    got = result["words"]
    sm = difflib.SequenceMatcher(
        a=[norm(w["text"]) for w in truth], b=[norm(w["text"]) for w in got], autojunk=False
    )
    errors = []
    for a, b, n in sm.get_matching_blocks():
        for k in range(n):
            errors += [
                abs(got[b + k]["start"] - truth[a + k]["start"]),
                abs(got[b + k]["end"] - truth[a + k]["end"]),
            ]
    assert len(errors) >= 0.7 * 2 * len(truth)
    errors.sort()
    assert errors[int(0.95 * len(errors)) - 1] <= 1 / 30
    assert sum(norm(w["text"]) == "euh" for w in got) >= 2, "les hésitations doivent être transcrites"


def test_espeak_available_for_fixtures():
    if shutil.which("espeak-ng") is None:
        pytest.skip("espeak-ng absent")
    out = subprocess.run(["espeak-ng", "--version"], capture_output=True, text=True, check=False)
    assert out.returncode == 0


def test_prosody_finds_the_loud_high_word(tmp_path):
    """Three tones as « words »: the middle one louder and higher must stand out."""
    from cutkiller_workers.prosody import prosody

    rate = 16_000
    t = np.arange(int(rate * 0.4)) / rate
    quiet = 0.05 * np.sin(2 * np.pi * 120 * t)
    loud = 0.4 * np.sin(2 * np.pi * 220 * t)
    gap = np.zeros(int(rate * 0.2))
    y = np.concatenate([gap, quiet, gap, loud, gap, quiet, gap]).astype(np.float32)
    path = tmp_path / "words.wav"
    sf.write(path, y, rate)
    words = [{"start": 0.2, "end": 0.6}, {"start": 0.8, "end": 1.2}, {"start": 1.4, "end": 1.8}]
    out = prosody({"path": str(path), "words": words})["words"]
    assert out[1]["rmsDb"] > out[0]["rmsDb"] + 15
    assert abs(out[0]["pitchSt"] - 12 * np.log2(1.2)) < 0.5
    assert abs(out[1]["pitchSt"] - 12 * np.log2(2.2)) < 0.5


def test_subjects_measure_the_tonal_range(tmp_path):
    """Each sample carries the picture's luma p5 / p50 / p95 (scene-adaptive look)."""
    from cutkiller_workers.subjects import subjects

    video = tmp_path / "split.mp4"
    # Left 40 % black, right 60 % white: p5 ≈ 0, p50 and p95 ≈ 1.
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=white:s=320x180:d=1:r=25",
            "-vf",
            "drawbox=x=0:y=0:w=128:h=180:color=black:t=fill,format=yuv420p",
            "-y",
            str(video),
        ],
        check=True,
    )
    out = subjects({"path": str(video), "fps": 5})
    assert len(out["samples"]) == 5
    for s in out["samples"]:
        p5, p50, p95 = s["luma"]
        assert p5 < 0.1
        assert p50 > 0.9
        assert p95 > 0.9


def test_activity_follows_a_small_moving_square(tmp_path):
    import subprocess

    from cutkiller_workers.activity import activity

    video = tmp_path / "screen.mp4"
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=c=0x1e1e1e:s=640x360:r=30:d=4",
            "-f",
            "lavfi",
            "-i",
            "color=c=white:s=12x12:r=30:d=4",
            "-filter_complex",
            "[0:v][1:v]overlay=x='if(lt(t,2),60+mod(t*60,60),500+mod(t*60,60))':y='if(lt(t,2),60,280)',format=yuv420p",
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-y",
            str(video),
        ],
        check=True,
    )
    samples = activity({"path": str(video)})["samples"]
    early = [s for s in samples if 0.4 < s["t"] < 1.8 and s["fraction"] > 0]
    late = [s for s in samples if 2.4 < s["t"] < 3.8 and s["fraction"] > 0]
    assert early and late
    assert all(s["cx"] < 0.3 and s["cy"] < 0.3 for s in early)
    assert all(s["cx"] > 0.7 and s["cy"] > 0.7 for s in late)
    assert all(s["fraction"] < 0.01 for s in early + late)


def test_aligner_windows_end_in_a_pause():
    from cutkiller_workers.align import MAX_WINDOW_S, _windows

    # One word every 0.5 s, and a 1 s pause after the word ending at 20.0 s.
    starts = [k * 0.5 for k in range(40)] + [21.0 + k * 0.5 for k in range(60)]
    words = [{"start": s, "end": s + 0.4} for s in starts]  # 19.5–19.9, then 21.0
    windows = _windows(words, 60.0)
    _, first_b, _, first_end = windows[0]
    assert words[first_b - 1]["end"] == pytest.approx(19.9)
    assert words[first_b]["start"] == pytest.approx(21.0)
    assert all(we - ws <= MAX_WINDOW_S + 1e-9 for _, _, ws, we in windows)
    assert [a for a, _, _, _ in windows][1:] == [b for _, b, _, _ in windows][:-1]
    assert windows[-1][1] == len(words)
    # Padding stops short of the neighbouring words (20.0 s → 21.0 s pause).
    assert first_end == pytest.approx(19.9 + 0.4)
    assert windows[1][2] == pytest.approx(21.0 - 0.4)
    tight = _windows([{"start": 0.0, "end": 0.4}, {"start": 0.45, "end": 0.8}], 2.0)
    assert len(tight) == 1


def test_aligner_windows_do_not_pad_into_the_next_word():
    from cutkiller_workers.align import MIN_PAD_S, NEIGHBOUR_S, _windows

    # A render: no pause anywhere, 40 s of words 0.3 s apart.
    words = [{"start": k * 0.3, "end": k * 0.3 + 0.28} for k in range(134)]
    windows = _windows(words, 40.3)
    _, b, _, end = windows[0]
    assert end <= max(words[b]["start"] + NEIGHBOUR_S, words[b - 1]["end"] + MIN_PAD_S) + 1e-9
    assert windows[1][2] >= min(words[b - 1]["end"] - NEIGHBOUR_S, words[b]["start"] - MIN_PAD_S) - 1e-9
    # Still some padding for Whisper's drift.
    assert end >= words[b - 1]["end"] + MIN_PAD_S - 1e-9
    assert windows[1][2] <= words[b]["start"] - MIN_PAD_S + 1e-9
