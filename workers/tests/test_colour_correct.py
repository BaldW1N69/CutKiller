"""Une correction ramène un plan abîmé vers l'original, ne touche pas un plan sain, et commence à l'image de la coupe."""

import functools
import itertools
import operator
import subprocess

import numpy as np
import pytest
from test_colour_report import scene

from cutkiller_workers import colour_correct as k
from cutkiller_workers import colour_report as r

GREY = np.repeat(np.linspace(0, 1, 101)[:, None], 3, 1)


def off(a, b):
    return float(np.linalg.norm(r._lab(a) - r._lab(b), axis=1).mean())


def decided(frames):
    return k.decide(frames, r.judge(frames))


def test_a_sound_shot_is_not_touched():
    assert not k.touches(decided(scene())[0])
    assert np.abs(k.apply(k.settled({}), GREY) - GREY).max() < 1e-6


@pytest.mark.parametrize(
    ("light", "stops", "gain"), [((1, 1, 1), -2.5, 3), ((0.7, 1.1, 0.7), 0, 4), ((0.7, 1.1, 0.7), -2.5, 2.5)]
)
def test_a_spoilt_shot_comes_back(light, stops, gain):
    sound, spoilt = scene(), scene(light, stops)
    # The same scene, so the same noise: `scene` draws anew each time.
    spoilt = (np.clip(sound**2.4 * np.array(light) * 2.0**stops, 0, 1) ** (1 / 2.4)).astype(np.float32)
    c, after = decided(spoilt)
    assert off(sound, k.apply(c, spoilt)) < off(sound, spoilt) / gain
    assert "fail" not in k.checked(r.judge(spoilt), after, {"status": "steady"}).values()


def test_a_warm_light_is_offered_never_imposed():
    warm = (np.clip(scene() ** 2.4 * np.array((1.3, 1, 0.55)), 0, 1) ** (1 / 2.4)).astype(np.float32)
    c, after = decided(warm)
    assert not k.touches(c)
    assert k.suggested(after)["temperature"] < -0.5


@pytest.mark.parametrize("name", list(k.OPERATIONS))
def test_every_operation_keeps_the_order_of_greys(name):
    for value in k.OPERATIONS[name]["limits"]:
        c = k.settled({name: value})
        out = k.apply(c, GREY)
        assert (np.diff(out @ r._LUMA_709) >= -1e-6).all(), (name, value)
        assert out[-1] == pytest.approx(1, abs=1e-3), "white stays white"


def test_burnt_white_takes_no_colour():
    out = k.apply(k.settled({"tint": 0.5, "temperature": -1}), np.ones((1, 3)))
    assert np.ptp(out) < 1e-3


def test_settings_out_of_bounds_are_held_and_unknown_ones_refused():
    assert k.settled({"exposure": 9})["exposure"] == 3
    with pytest.raises(ValueError, match="expo"):
        k.settled({"expo": 1})


def test_temperature_and_tint_say_the_same_as_gains():
    gains = [1.2, 0.9, 1.4]
    back = k.gains_of(*k.balance_of(gains))
    assert back / back[1] == pytest.approx(np.array(gains) / gains[1])


def levels(path):
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-f", "rawvideo", "-pix_fmt", "gray", "-"],
        capture_output=True,
        check=True,
    ).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, 180 * 320).mean(1)


def test_a_film_is_corrected_on_the_very_picture_of_its_cuts(tmp_path):
    src, out = tmp_path / "film.mp4", tmp_path / "out.mp4"
    looks = [
        "testsrc2=s=320x180:r=25:d=1.4",
        "smptehdbars=s=320x180:r=25:d=1.4",
        "testsrc=s=320x180:r=25:d=1.4",
    ]
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            *functools.reduce(operator.iadd, (["-f", "lavfi", "-i", x] for x in looks), []),
        ]
        + ["-f", "lavfi", "-i", "sine=d=4.2", "-filter_complex", "[0][1][2]concat=n=3:v=1", "-pix_fmt"]
        + ["yuv420p", "-c:v", "libx264", "-crf", "10", "-colorspace", "bt709", "-shortest", str(src)],
        check=True,
    )
    given = {"shot_001": {}, "shot_002": {"exposure": -1.5}, "shot_003": {}}
    done = k.correct({"path": str(src), "out": str(out), "given": given})
    assert [s["corrected"] for s in done["shots"]] == [False, True, False]
    change = levels(out) - levels(src)
    assert len(change) == 105
    assert np.flatnonzero(np.abs(change) > 5).tolist() == list(range(35, 70))
    # What is not corrected goes through as it was.
    assert np.abs(np.delete(change, range(35, 70))).max() < 0.6
    with pytest.raises(ValueError, match="shot_009"):
        k.correct({"path": str(src), "given": {"shot_009": {}}})


def test_a_dissolve_slides_from_one_setting_to_the_next():
    shots = [
        {"from": 0.0, "to": 2.0, "fades": [False, True], "corrections": k.settled({"exposure": 2})},
        {"from": 2.0, "to": 4.0, "fades": [True, False], "corrections": k.settled({})},
    ]
    parts = k._stretches(shots)
    assert parts[0][:2] == (0.0, 1.75) and parts[-1][1] == pytest.approx(2.25)
    assert all(a[1] == pytest.approx(b[0]) for a, b in itertools.pairwise(parts))
    exposures = [p[2]["exposure"] for p in parts]
    assert exposures == sorted(exposures, reverse=True) and exposures[-1] < 0.2


def lut_of(change):
    axis = np.linspace(0, 1, k.SIZE)
    b, g, r_ = np.meshgrid(axis, axis, axis, indexing="ij")
    return change(np.stack([r_, g, b], -1))


def test_a_look_is_read_between_the_points_of_its_lut(tmp_path):
    rgb = np.random.default_rng(3).random((50, 3))
    assert np.abs(k.looked(lut_of(lambda v: v), rgb) - rgb).max() < 1e-6
    swapped = k.looked(lut_of(lambda v: v[..., ::-1]), rgb)
    assert np.abs(swapped - rgb[:, ::-1]).max() < 1e-6, "red varies fastest"
    path = k.cube(k.settled({"exposure": 0.5}), tmp_path / "a.cube")
    assert (
        np.abs(k.looked(k._read_cube(str(path)), GREY) - k.apply(k.settled({"exposure": 0.5}), GREY)).max()
        < 0.02
    )


def test_a_look_that_buries_a_night_is_told():
    night = (scene() * 0.45).astype(np.float32)
    seen = r.judge(night)
    assert set(k.kept(seen, seen).values()) == {"pass"}
    assert k.kept(seen, r.judge(night * 0.4))["legibility"] == "warning"


def test_in_a_fade_one_look_slides_into_the_next():
    base = {"from": 0.0, "to": 2.0, "fades": (False, True), "shot_id": "a"}
    after = {"from": 2.0, "to": 4.0, "fades": (True, False), "shot_id": "b"}
    laid = k._looks([base, after], {"a": lut_of(lambda v: v * 0.5)})
    assert len(laid) == 1 + k.STEPS, "the second shot has none"
    assert (np.diff([lut.mean() for _, _, lut in laid]) > 0).all()
