"""La caméra d'un plan fixe bouge en profondeur, sans dédoubler un bord, montrer le hors-champ ni déformer le sujet."""

import subprocess

import numpy as np
import pytest

from cutkiller_workers import camera as k

W, H = 640, 360


def in_depth():
    near = np.full((H, W), k.FAR, np.float32)
    near[120:300, 260:380] = k.NEAR
    return near


def test_a_step_in_depth_tears_and_a_slope_does_not():
    end = (0.05, 0.0, 0.0)
    torn, _ = k.view(in_depth(), end, k.FAR, False)
    whole, _ = k.view(k.sloped(in_depth(), 0.05), end, k.FAR, False)
    assert (np.diff(torn, axis=1) < 0).any(), "the same edge is read twice"
    assert (np.diff(whole, axis=1) > 0).all()


def test_the_subject_keeps_its_depth_in_the_slope():
    near = in_depth()
    out = k.sloped(near, 0.05)
    assert (out[near == k.NEAR] == k.NEAR).all()
    assert out.min() == pytest.approx(k.FAR)


@pytest.mark.parametrize("move", list(k.MOVES))
def test_the_camera_starts_and_stops_softly_where_it_is_told(move):
    assert k._path(move, 0, 1) == pytest.approx(k.MOVES[move]["from"])
    assert k._path(move, 1, 1) == pytest.approx(k.MOVES[move]["to"])
    ways = np.array([k.eased(t) for t in np.linspace(0, 1, 50)])
    assert (np.diff(ways) > 0).all()
    assert ways[1] < 0.01


def test_a_dolly_zoom_keeps_the_subject_its_size_and_opens_the_background():
    flat = np.full((H, W), 0.8, np.float32)
    sx, _ = k.view(flat, (0, 0, 0.3), 0.8, True)
    assert np.ptp(sx) == pytest.approx(1, abs=0.01)
    far, _ = k.view(np.full((H, W), k.FAR, np.float32), (0, 0, 0.3), 0.8, True)
    assert np.ptp(far) > 1.1


def test_pictures_read_on_different_scales_are_brought_to_one():
    m = np.linspace(0, 5, 3000, dtype=np.float32).reshape(50, 60)
    sky = np.zeros((50, 60), np.float32)
    sky[25:] = m[25:]
    for one in (m, sky):
        out = k.aligned([one, one * 2 + 1, one * 0.5])
        assert np.abs(out[0] - out[1]).max() < 0.02
        assert k.FAR <= out.min() <= out.max() <= k.NEAR


@pytest.fixture
def film(tmp_path):
    rng = np.random.default_rng(1)
    noise = np.repeat(np.repeat(rng.integers(40, 120, (H // 8, W // 8, 3), np.uint8), 8, 0), 8, 1)
    noise[120:300, 260:380] = (230, 60, 40)
    path = tmp_path / "plan.mp4"
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-y",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "-s",
            f"{W}x{H}",
            "-r",
            "25",
            "-i",
            "-",
        ]
        + [
            "-f",
            "lavfi",
            "-i",
            "sine=duration=1",
            "-shortest",
            "-pix_fmt",
            "yuv420p",
            "-crf",
            "8",
            str(path),
        ],
        input=noise.tobytes() * 25,
        check=True,
    )
    return path


def pictures(path):
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
        capture_output=True,
        check=True,
    ).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, H, W, 3).astype(int)


def width_of(picture):
    row = picture[210]
    return np.flatnonzero((row[:, 0] > 180) & (row[:, 1] < 110))


def test_the_background_goes_by_behind_a_subject_that_stays(film, tmp_path, monkeypatch):
    monkeypatch.setattr(k, "nearness", lambda _: in_depth())
    out = tmp_path / "x.mp4"
    made = k.camera(
        {"path": str(film), "out": str(out), "move": "parallax", "seconds": 1, "fps": 25, "in": 0}
    )
    seen = pictures(out)
    assert made["frames"] == len(seen) == 25
    assert made["amount"] == 1
    assert made["moving"] < 0.02
    first, last = width_of(seen[0]), width_of(seen[-1])
    assert abs(first.mean() - last.mean()) < 6
    assert abs(len(first) - len(last)) < 6
    assert len(first) == np.ptp(first) + 1, "one subject, whole"
    assert np.abs(seen[0][40, 60:200] - seen[-1][40, 60:200]).mean() > 10
    streams = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "stream=codec_type", str(out)],
        capture_output=True,
        check=True,
    )
    assert b"audio" in streams.stdout


def test_a_move_too_strong_for_the_picture_is_brought_down(film, tmp_path, monkeypatch):
    near = in_depth()
    near[:, :200] = k.NEAR
    monkeypatch.setattr(k, "nearness", lambda _: near)
    ask = {"path": str(film), "out": str(tmp_path / "x.mp4"), "seconds": 0.4, "fps": 25}
    made = k.camera({**ask, "move": "travel-right", "amount": 6})
    assert made["amount"] < 6
    assert made["zoom"] <= k.MOST_ZOOM * 1.01
    with pytest.raises(ValueError, match="mouvement inconnu"):
        k.camera({**ask, "move": "loop"})
