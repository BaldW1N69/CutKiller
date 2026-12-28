"""Another sky behind a drawn ridge, and people before it who may be missing."""

import cv2
import numpy as np
import pytest
from test_matte import film

from cutkiller_workers import matte as m
from cutkiller_workers import sky as s

W, H, LINE = 320, 180, 100
NEAR, FAR = (0.1, 0.2, 0.3, 1.0), (0.7, 0.45, 0.74, 0.56)


def take(people=True):
    """A bright sky, a dark ground from row 100, someone close on the left, someone small on the ridge."""
    f = np.full((H, W, 3), 220, np.uint8)
    f[LINE:] = 60
    if people:
        for x0, y0, x1, y1 in (NEAR, FAR):
            f[int(y0 * H) : int(y1 * H), int(x0 * W) : int(x1 * W)] = 20
    return f


@pytest.fixture
def drawn(monkeypatch):
    """The sky is what is bright: no model to load."""
    bright = lambda f: (cv2.resize(f, (s.SIZE, s.SIZE))[:, :, 2] > 120).astype(np.float32)
    monkeypatch.setattr(s, "sky_of", bright)
    monkeypatch.setattr(
        s, "on_edges", lambda a, g: cv2.resize(a, g.shape[::-1], interpolation=cv2.INTER_NEAREST)
    )
    monkeypatch.setattr(s, "people_of", lambda frames: [[FAR, NEAR] for _ in frames])


def test_someone_before_the_sky_leaves_the_ridge_whole():
    sky = np.zeros((H, W), np.float32)
    sky[:LINE] = 1
    sky[81:LINE, 224:236] = 0
    out, gone = s.without(sky, [FAR])
    assert gone == 1
    assert out[:LINE].min() == 1 and out[LINE:].max() == 0
    # Someone whose body is before the ground hides what nobody knows: they stay.
    assert s.without(sky, [(0.4, 0.5, 0.5, 0.95)])[1] == 0
    assert s.split([FAR, NEAR]) == [FAR]


def test_a_scrap_of_cloud_is_sky():
    sky = np.ones((H, W), np.float32)
    sky[LINE:] = 0
    sky[20:24, 50:56] = 0
    assert s.whole(sky)[:LINE].min() == 1
    assert s.whole(sky)[LINE:].max() == 0


def test_each_state_shows_what_it_says(tmp_path, drawn):
    path, other = tmp_path / "take.mkv", tmp_path / "sunset.mkv"
    film(path, [take()] * 24)
    red = np.zeros((H, W, 3), np.uint8)
    red[:] = (30, 60, 200)
    film(other, [red] * 24)
    states = [{"after": 6 * k, "show": x} for k, x in enumerate(["sky", "first", "all", "own"])]
    request = {"path": str(path), "in": 0, "frames": 24, "fps": 30}
    seen = s.sky(request)
    assert seen["people"] == 2 and 0.4 < seen["cover"] < 0.6
    out = tmp_path / "out.mp4"
    s.sky({**request, "sky": {"path": str(other), "in": 0}, "states": states, "out": str(out)})
    frames = [f.copy() for f in m._frames({"path": str(out), "start": 0.0, "frames": 24}, 30, W, H)]
    alone, first, everyone, own = (frames[k].astype(int) for k in (3, 9, 15, 21))
    is_red = lambda f, y, x: f[y, x, 2] > f[y, x, 0] + 100
    far, near = (90, 230), (60, 64)
    assert is_red(alone, *far) and is_red(alone, *near) and is_red(alone, 150, 160)
    assert is_red(first, *far) and not is_red(first, *near) and not is_red(first, 150, 160)
    assert not is_red(everyone, *far) and is_red(everyone, 30, 160)
    assert own[30, 160].min() > 200
    assert not list(tmp_path.glob("*.part*"))


def test_an_unknown_state_is_refused(tmp_path):
    with pytest.raises(ValueError, match="show"):
        s.sky(
            {"path": "x", "in": 0, "frames": 1, "fps": 30, "states": [{"after": 0, "show": "x"}], "out": "y"}
        )


def test_someone_far_is_found_from_closer(monkeypatch):
    from cutkiller_workers import follow

    # Whole picture: only the near one. In the quarter on the top right: someone small, and the near one cut.
    whole, quarter = [(0.9, 0.2, 0.6, 0.2, 0.8)], [(0.6, 0.5, 0.4, 0.04, 0.1), (0.8, 0.0, 0.9, 0.1, 0.2)]
    monkeypatch.setattr(follow, "_detect", lambda parts: ([], [whole, [], quarter, [], []]))
    boxes = s.people_of([take()])[0]
    assert len(boxes) == 2
    assert boxes[1] == pytest.approx((0.45 + 0.55 * 0.48, 0.55 * 0.35, 0.45 + 0.55 * 0.52, 0.55 * 0.45))
