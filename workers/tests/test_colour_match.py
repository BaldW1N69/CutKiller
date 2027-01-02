"""L'accord des plans d'une scène : qui va avec qui, vers qui, jusqu'où, et ce qui ne bouge pas."""

import numpy as np
import pytest
from test_colour_correct import scene

from cutkiller_workers import colour_correct as k
from cutkiller_workers import colour_match as m
from cutkiller_workers import colour_report as r


def lit(sound, stops=0.0, light=(1, 1, 1)):
    return (np.clip(sound**2.4 * np.array(light) * 2.0**stops, 0, 1) ** (1 / 2.4)).astype(np.float32)


NONE = k.settled({})


def test_a_shot_goes_part_of_the_way_and_stops():
    sound = scene()
    cool = lit(sound, -0.6, (0.85, 1, 1.25))
    seen, to = r.judge(cool), r.judge(sound)
    c, after = m.matched(cool, NONE, seen, to, NONE)
    before, left = m.apart(seen, to), m.apart(after, to)
    assert left["colour"] < before["colour"] * 0.6
    assert left["exposure"] < before["exposure"] * 0.7
    assert c["temperature"] > 0 and c["exposure"] > 0
    assert all(abs(c[name]) <= most for name, most in m.MOST.items())


def test_shots_that_already_go_together_are_not_touched():
    sound = scene()
    assert m.matched(sound, NONE, r.judge(sound), r.judge(lit(sound, 0.08)), NONE) is None


def test_a_night_is_never_brought_to_a_day():
    day = r.judge(scene())
    night = r.judge(lit(scene(), -5))
    assert m.other_light(day, night)
    assert m.scenes(np.ones((2, 2)), [day, night]) == [0, 1]


def test_a_scene_holds_what_looks_alike_and_not_far_away():
    seen = [r.judge(scene())] * 3
    likeness = np.array([[1, 0.5, 0.9], [0.5, 1, 0.5], [0.9, 0.5, 1]])
    assert m.scenes(likeness, seen) == [0, 1, 0]
    far = np.full((9, 9), 0.5)
    far[0, 8] = far[8, 0] = 0.95
    np.fill_diagonal(far, 1)
    assert len(set(m.scenes(far, [seen[0]] * 9))) == 9


def test_the_reference_is_the_sound_shot_not_the_odd_one():
    sound = scene()
    shots = [r.judge(lit(sound, 0, (0.7, 1, 1.5))), r.judge(sound), r.judge(lit(sound, 0.2))]
    assert m.reference(shots, [2, 2, 2], [NONE] * 3) in (1, 2)
    pushed = k.settled({"exposure": 1.5})
    assert m.reference(shots, [2, 2, 2], [NONE, pushed, NONE]) == 2


def test_what_is_asked_goes_first(monkeypatch):
    sound = scene()
    found = []
    for i, light in enumerate([(1, 1, 1), (0.8, 1, 1.3)]):
        frames = lit(sound, 0, light)
        shot = r.Shot(
            f"shot_{i + 1:03d}", i, i + 1, (False, False), (frames * 255).round().astype(np.uint8), {}
        )
        found.append((shot, r.judge(frames), NONE, r.judge(frames)))
    monkeypatch.setattr(m, "alike", lambda frames: np.ones((2, 2)))
    out = k.harmonised(found, {"shot_002": {"reference": True}})
    assert out["shot_001"][2]["reference"] == "shot_002" and out["shot_001"][2]["moved"]
    assert out["shot_002"][0] == NONE
    assert out["shot_001"][2]["base"] == NONE, "matched again, it starts from its own settings"
    apart = k.harmonised(found, {"shot_002": {"scene": "ailleurs"}})
    assert all(c == NONE for c, *_ in apart.values())
    with pytest.raises(ValueError, match="plan inconnu"):
        k.harmonised(found, {"shot_009": {}})
    with pytest.raises(ValueError, match="deux plans"):
        k.harmonised(found, {n: {"reference": True} for n in ("shot_001", "shot_002")})


def test_skin_guards_each_step():
    sound = scene()
    seen, to = r.judge(sound), r.judge(sound)
    face = {"hue": 60.0, "lightness": 60.0, "natural_hue": True, "seen_in": 1.0}
    seen["skin"], to["skin"] = face, {**face, "hue": 46.0, "lightness": 40.0}
    assert m._spoilt(seen, {**seen, "skin": {**face, "hue": 66.0}}, to), "further from the other face"
    assert m._spoilt(seen, {**seen, "skin": None}, to), "no longer a face"
    assert not m._spoilt(seen, {**seen, "skin": {**face, "hue": 52.0}}, to)
    # The same picture, with a darker complexion in it: its light is not touched for that.
    assert m._sure(seen, to)["exposure"] == 0
