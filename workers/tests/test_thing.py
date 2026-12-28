"""An object laid alone over the place before, then its own picture around it."""

import cv2
import numpy as np
import pytest
from test_matte import film

from cutkiller_workers import thing as t

W, H = 320, 180


def take(x=140):
    """A red square on grey."""
    f = np.full((H, W, 3), 128, np.uint8)
    f[60:110, x : x + 50] = (30, 30, 220)
    return f


@pytest.fixture
def drawn(monkeypatch):
    """What is red is the object: no model to load."""

    def masks(frame, points, box=None):
        red = (frame[:, :, 2].astype(int) - frame[:, :, 0] > 60).astype(np.float32)
        return np.repeat((cv2.resize(red, (256, 256)) * 40 - 20)[None], 1 if box else 3 * len(points), axis=0)

    monkeypatch.setattr(t, "_masks", masks)


def test_the_most_vivid_point_is_in_the_object():
    x, y = t.vivid(take())[0]
    assert 140 / W < x < 190 / W and 60 / H < y < 110 / H


def test_nothing_is_worth_when_too_small_too_large_or_cut():
    mask = np.full((100, 100), -9.0)
    assert t.worth(mask) == 0
    mask[40:60, 40:60] = 9
    assert t.worth(mask) == 1
    cut = np.full((100, 100), -9.0)
    cut[40:60, 0:20] = 9
    assert t.worth(cut) == 0
    assert t.worth(np.full((100, 100), 9.0)) == 0


def test_the_object_comes_alone_then_its_picture(drawn, tmp_path):
    flower, place, out = (str(tmp_path / n) for n in ("flower.mkv", "place.mkv", "out.mp4"))
    film(flower, [take(140 + n) for n in range(20)])
    film(place, [np.full((H, W, 3), (200, 60, 20), np.uint8)] * 20)
    request = {"path": flower, "in": 0, "under": {"path": place, "in": 0}, "out": out, "size": [W, H]}
    t.thing(request | {"frames": 12, "fps": 30, "alone": 4, "whole": 8})
    video = cv2.VideoCapture(out)
    seen = [video.read()[1].astype(int) for _ in range(12)]
    red = lambda f: f[85, 168, 2] > 150
    blue = lambda f: f[20, 20, 0] > 150
    assert [red(f) for f in seen] == [False] * 4 + [True] * 8
    assert [blue(f) for f in seen] == [True] * 8 + [False] * 4


def test_the_instant_where_it_stands_out(drawn, tmp_path):
    flower = str(tmp_path / "flower.mkv")
    film(flower, [np.full((H, W, 3), 128, np.uint8)] * 30 + [take()] * 30)
    best = t.thing({"path": flower, "at": [0.2, 1.5]})
    assert best["in"] == 1.5 and best["worth"] > 0.8
