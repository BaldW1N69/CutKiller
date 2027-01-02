"""Des défauts posés exprès sur une scène saine doivent être retrouvés ; une nuit ou un couchant, laissés tranquilles."""

import functools
import operator
import subprocess

import numpy as np
import pytest

from cutkiller_workers import colour_report as c

rng = np.random.default_rng(3)


def scene(light=(1, 1, 1), stops=0.0):
    """Des dalles grises de toutes clartés, un peu de couleur, un blanc de papier : une scène de jour."""
    tiles = np.repeat(rng.uniform(0.03, 0.75, (18, 32, 1)), 3, -1)
    coloured = rng.random((18, 32)) < 0.25
    tiles[coloured] *= rng.uniform(0.3, 1, (int(coloured.sum()), 3))
    tiles[8:10, 14:17] = 0.85
    picture = np.kron(tiles, np.ones((10, 10, 1))) * rng.normal(1, 0.05, (180, 320, 1))
    lit = np.clip(picture * np.array(light) * 2.0**stops, 0, 1) ** (1 / 2.4)
    return np.repeat(lit[None].astype(np.float32), 3, 0)


def test_a_sound_scene_is_left_alone():
    seen = c.judge(scene())
    assert seen["exposure"]["status"] == "balanced" and seen["exposure"]["severity"] < 0.1
    assert seen["exposure"]["recommendation"]["exposure_compensation"] == 0
    assert seen["white_balance"]["kind"] == "none"
    assert seen["white_balance"]["recommendation"]["gains"] == [1, 1, 1]
    assert abs(sum(seen["histogram"]) - 1) < 0.01


def test_what_is_dark_is_measured_in_stops():
    seen = c.judge(scene(stops=-2.5))["exposure"]
    # Cautious: never more than what puts the middle tones in place.
    assert seen["status"] == "underexposed" and seen["severity"] > 0.4
    assert 1 < seen["recommendation"]["exposure_compensation"] <= 2.5


def test_what_is_burnt_is_measured_and_not_said_recoverable():
    seen = c.judge(scene(stops=2.5))["exposure"]
    assert seen["status"] == "overexposed" and seen["highlight_clipping"] > 0.2
    assert seen["recommendation"]["exposure_compensation"] < 0


def test_a_night_with_its_lamps_is_dark_on_purpose():
    night = scene(stops=-5)
    night[:, 40:52, 60:72] = (1, 0.9, 0.7)
    seen = c.judge(night)
    assert seen["exposure"]["status"] == "low_key"
    assert seen["exposure"]["recommendation"]["exposure_compensation"] == 0
    assert seen["white_balance"]["kind"] != "accidental"


def test_a_green_cast_is_a_fault_and_its_cure_is_exact():
    light = np.array([0.7, 1.1, 0.7])
    seen = c.judge(scene(light))["white_balance"]
    assert (seen["status"], seen["kind"]) == ("green", "accidental")
    cured = light * seen["recommendation"]["gains"]
    assert cured.max() / cured.min() < 1.05


def test_a_warm_light_is_never_corrected_on_its_own():
    seen = c.judge(scene((1.3, 1, 0.55)))["white_balance"]
    assert (seen["status"], seen["kind"]) == ("warm", "uncertain")
    assert seen["recommendation"]["gains"] == [1, 1, 1]
    assert seen["recommendation"]["gains_to_neutral"][2] > 1.3


def test_black_bars_are_not_lost_blacks():
    film = np.zeros((3, 240, 320, 3), np.float32)
    film[:, 30:210] = scene()
    assert c.without_bars(film).shape[1:3] == (180, 320)
    assert c.judge(film)["exposure"]["shadow_clipping"] < 0.01


def test_black_and_white_has_no_cast():
    grey = scene().mean(-1, keepdims=True).repeat(3, -1)
    seen = c.judge(grey)
    assert seen["saturation"]["status"] == "black_and_white" and seen["white_balance"]["kind"] == "none"


@pytest.mark.parametrize(
    ("luma", "status"),
    [
        ([0.5] * 12, "steady"),
        ([0.5, 0.56] * 6, "flicker"),
        (list(np.linspace(0.3, 0.6, 12)), "light_change"),
        ([0.5, 0.5], "too_short"),
    ],
)
def test_light_within_a_shot(luma, status):
    assert c.stability(luma, [0.0] * len(luma))["status"] == status


def test_a_film_is_reported_shot_by_shot(tmp_path):
    path = tmp_path / "film.mp4"
    looks = ["testsrc2=s=320x180:r=25:d=2", "smptehdbars=s=320x180:r=25:d=2", "mandelbrot=s=320x180:r=25"]
    # A cut, then a dissolve of half a second.
    mix = "[0][1]concat=n=2:v=1,fps=25,settb=1/25[a];[2]trim=duration=2,settb=1/25[b];[a][b]xfade=duration=0.5:offset=3.5"
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            *functools.reduce(operator.iadd, (["-f", "lavfi", "-i", x] for x in looks), []),
        ]
        + ["-filter_complex", mix, "-pix_fmt", "yuv420p", "-c:v", "libx264", str(path)],
        check=True,
    )
    seen = c.report({"path": str(path), "scopes": str(tmp_path / "s")})["shots"]
    assert [s["shot_id"] for s in seen] == ["shot_001", "shot_002", "shot_003"]
    assert seen[0]["to"] == pytest.approx(2, abs=0.2) and seen[1]["to"] == pytest.approx(3.75, abs=0.35)
    assert seen[-1]["to"] == pytest.approx(5.5, abs=0.1)
    assert all((tmp_path / "s" / f"{s['shot_id']}.jpg").stat().st_size > 5000 for s in seen)
