"""The objects of a take lit, laid alone, shrunk or kept, and points followed."""

import cv2
import numpy as np
import pytest
from test_matte import film
from test_thing import H, W, take

from cutkiller_workers import parts as p
from cutkiller_workers import thing as t


@pytest.fixture(autouse=True)
def drawn(monkeypatch):
    """What is red is the object: no model to load."""

    def masks(frame, points, box=None):
        red = (frame[:, :, 2].astype(int) - frame[:, :, 0] > 60).astype(np.float32)
        return np.repeat((cv2.resize(red, (256, 256)) * 40 - 20)[None], 1 if box else 3 * len(points), axis=0)

    monkeypatch.setattr(t, "_masks", masks)
    monkeypatch.setattr(p, "_masks", masks)


def made(tmp_path, part, count=12, **more):
    path, out = str(tmp_path / "take.mkv"), str(tmp_path / "out.mp4")
    film(path, [take(100 + 4 * n) for n in range(20)])
    p.parts(
        {"path": path, "in": 0, "frames": count, "fps": 30, "size": [W, H], "out": out}
        | {"parts": [{"at": [0.4, 0.45], **part}]}
        | more
    )
    video = cv2.VideoCapture(out)
    return [video.read()[1].astype(int) for _ in range(count)]


def white(f, x):
    return f[85, x].min() > 200


def test_it_lights_up_on_its_pictures_only_and_moves_with_the_take(tmp_path):
    seen = made(tmp_path, {"from": 3, "to": 6, "white": 3})
    assert [white(f, 125 + 4 * n) for n, f in enumerate(seen)] == [n in (3, 4, 5) for n in range(12)]
    # What is around it keeps its light.
    assert abs(seen[4][20, 20].mean() - 128) < 6


def test_the_rest_goes_dark_when_asked(tmp_path):
    seen = made(tmp_path, {"from": 3, "to": 6, "white": 3}, dim=0.4)
    assert seen[4][20, 20].mean() < 70 and abs(seen[8][20, 20].mean() - 128) < 6


def test_it_comes_alone_on_the_shot_before(tmp_path):
    place = str(tmp_path / "place.mkv")
    film(place, [np.full((H, W, 3), (200, 60, 20), np.uint8)] * 20)
    seen = made(tmp_path, {"from": 4, "to": 8, "white": 2}, under={"path": place, "in": 0}, whole=8)
    assert [f[20, 20, 0] > 150 for f in seen] == [n < 8 for n in range(12)]
    assert white(seen[4], 125 + 16) and not white(seen[7], 125 + 28) and seen[7][85, 125 + 28, 2] > 150


def test_its_pose_stays(tmp_path):
    seen = made(tmp_path, {"from": 0, "to": 12, "keep": True})
    # Where it was, and where it has gone.
    assert seen[11][85, 105, 2] > 150 and seen[11][85, 185, 2] > 150


def test_its_pose_is_seen_later(tmp_path):
    seen = made(tmp_path, {"from": 0, "to": 12, "keep": True, "wait": 8, "white": 2, "near": 0.4})
    assert [f[85, 105].min() > 200 for f in seen] == [n in (8, 9) for n in range(12)]
    # What is not the object is left as it is, inside and outside of where it was looked for.
    assert abs(seen[8][140, 125].mean() - 128) < 6


def test_it_shrinks_to_its_place():
    big = {"scale": 5, "settle": 6}
    sizes = [p.size(big, n) for n in range(8)]
    assert sizes[0] == 5 and sizes[6] == sizes[7] == 1 and sizes == sorted(sizes, reverse=True)
    assert [p.whiteness({"white": 2, "fade": 1}, n) for n in range(4)] == [1, 1, 0.5, 0]


def test_points_are_followed(tmp_path):
    path = str(tmp_path / "moves.mkv")
    noise = np.random.default_rng(1).integers(0, 255, (H, W + 60, 3), np.uint8)
    noise = cv2.GaussianBlur(noise, (0, 0), 2)
    film(path, [noise[:, 40 - 2 * n : 40 - 2 * n + W] for n in range(15)])
    seen = p.points({"path": path, "in": 0, "frames": 15, "fps": 30, "at": [[0.3, 0.5]]})
    x, y = seen["paths"][0][-1]
    assert abs(x - (0.3 + 28 / W)) < 0.01 and abs(y - 0.5) < 0.01 and seen["held"][0] > 0.9


def test_points_are_found_and_what_goes_away_gets_smaller(tmp_path):
    path = str(tmp_path / "zooms.mkv")
    noise = np.random.default_rng(2).integers(0, 255, (H, W, 3), np.uint8)
    noise = cv2.GaussianBlur(noise, (0, 0), 2)
    away = [cv2.getRotationMatrix2D((W / 2, H / 2), 0, 1.6 - 0.04 * n) for n in range(12)]
    film(path, [cv2.warpAffine(noise, m, (W, H), borderMode=cv2.BORDER_REFLECT) for m in away])
    ask = {"path": path, "in": 0, "frames": 12, "fps": 30, "at": [[0.5, 0.5]], "reach": 0.1, "find": 8}
    seen = p.points(ask)
    assert abs(seen["sizes"][0][-1] - (1.6 - 0.44) / 1.6) < 0.05
    assert len(seen["paths"]) > 4 and all(len(x) >= 4 for x in seen["paths"][1:])
    assert all(n + len(x) <= 12 for n, x in zip(seen["from"], seen["paths"], strict=True))
