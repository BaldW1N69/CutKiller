"""The beats of a 3D scene fall on the words they were given."""

import importlib.util
from pathlib import Path

import pytest

PATH = Path(__file__).parents[2] / "docs/research/scenes/beats.py"
spec = importlib.util.spec_from_file_location("beats", PATH)
beats = importlib.util.module_from_spec(spec)
spec.loader.exec_module(beats)


def said(*starts):
    return [{"text": f"m{i}", "start": s, "end": s + 0.3} for i, s in enumerate(starts)]


PICKS = {"hit": 0, "shake": 1, "open": 2, "word": 3}


def test_each_beat_is_on_its_word():
    words = said(3.0, 4.1, 5.35, 6.9)
    r = beats.place("cadeau", words, PICKS)
    for name, i in PICKS.items():
        shown = r["start"] + (r["beats"][name] - 1) / beats.FPS
        assert shown == pytest.approx(words[i]["start"], abs=0.5 / beats.FPS + 1e-3)


def test_the_fall_keeps_its_speed_whatever_the_waits():
    for words in (said(3, 4, 5, 6), said(9, 9.5, 12, 14)):
        assert beats.place("cadeau", words, PICKS)["beats"]["hit"] == 15


def test_a_word_badly_heard_beside_a_blow_is_refused():
    words = [{"text": "A", "start": 1.7, "end": 1.8, "prob": 0.006}, *said(3, 4, 5, 6)]
    with pytest.raises(beats.NoRoom, match="mal entendu"):
        beats.place("cadeau", words, {k: i + 1 for k, i in PICKS.items()})


def test_the_last_word_stays_to_be_read():
    r = beats.place("cadeau", said(3, 4, 5, 6), PICKS)
    assert r["end"] - r["beats"]["word"] >= 0.7 * beats.FPS


def test_the_scene_waits_for_the_end_of_the_sentence():
    words = said(3, 4, 5, 6, 8.5)
    r = beats.place("cadeau", words, PICKS, until=4)
    assert r["start"] + r["end"] / beats.FPS > words[4]["end"]


def test_the_person_is_one_take_in_step_with_the_voice():
    r = beats.place("cadeau", said(3, 4, 5, 6), PICKS)
    # cadeau.py shows picture n on frame n + open - 4
    n = r["beats"]["word"] - r["beats"]["open"] + 4
    assert r["person"]["start"] + (n - 1) / beats.FPS == pytest.approx(6, abs=0.5 / beats.FPS + 1e-3)
    assert r["person"]["count"] == r["end"] - r["beats"]["open"] + 4


@pytest.mark.parametrize("scene", beats.SCENES)
def test_every_scene_strikes_on_its_words_and_refuses_a_short_sentence(scene):
    plan = beats.SCENES[scene]
    names = [name for name, _, _ in plan["beats"]]
    at = [2.0]
    for _, room, _ in plan["beats"][1:]:
        at.append(at[-1] + (room + 3) / beats.FPS)
    picks = {name: i for i, name in enumerate(names)}
    r = beats.place(scene, said(*at), picks)
    for name, t in zip(names, at, strict=True):
        shown = r["start"] + (r["beats"][name] - 1) / beats.FPS
        assert shown == pytest.approx(t, abs=0.5 / beats.FPS + 1e-3)
    beat, before = plan["person"]
    assert r["person"]["count"] == r["end"] - r["beats"][beat] + before + 1
    for i, (_, room, what) in enumerate(plan["beats"][1:], 1):
        tight = [*at[:i], at[i - 1] + (room - 2) / beats.FPS, *[t + 1 for t in at[i + 1 :]]]
        with pytest.raises(beats.NoRoom, match=what):
            beats.place(scene, said(*tight), picks)


@pytest.mark.parametrize(
    ("words", "picks", "why"),
    [
        (said(0.2, 1, 2, 3), PICKS, "trop tôt"),
        (said(3, 4, 4.1, 6), PICKS, "elle s'ouvre"),
        (said(3, 4, 5, 5.9), PICKS, "le mot sort"),
        (said(3, 4, 3.5, 6), PICKS, "elle s'ouvre"),
        (said(3, 4, 5, 12), PICKS, "attente"),
        (said(3, 4, 5, 6), {"hit": 0, "open": 2}, "chaque temps"),
        (said(3, 4, 5), PICKS, "pas de mot n° 3"),
    ],
)
def test_no_room_is_said_not_squeezed(words, picks, why):
    with pytest.raises(beats.NoRoom, match=why):
        beats.place("cadeau", words, picks)
