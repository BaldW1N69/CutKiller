import subprocess

import numpy as np
import pytest

from cutkiller_workers import matte as m


def person(h=180, w=320, x=160, top=60):
    """Une silhouette : une tête ronde sur des épaules, plus claire que le décor."""
    yy, xx = np.ogrid[:h, :w]
    head = (yy - top - 20) ** 2 + (xx - x) ** 2 < 20**2
    body = (yy > top + 38) & (abs(xx - x) < 50)
    return (head | body).astype(np.float32)


def film(path, frames):
    h, w = frames[0].shape[:2]
    subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}", "-r", "30"]
        + ["-i", "-", "-c:v", "ffv1", "-y", str(path)],
        input=b"".join(f.tobytes() for f in frames),
        check=True,
    )


def picture(alpha):
    return np.repeat((40 + 170 * alpha).astype(np.uint8)[:, :, None], 3, axis=2)


def grey_film(path, w, h):
    out = ["ffmpeg", "-v", "error", "-i", str(path), "-f", "rawvideo", "-pix_fmt", "gray", "-"]
    return np.frombuffer(subprocess.run(out, capture_output=True, check=True).stdout, np.uint8).reshape(
        -1, h, w
    )


@pytest.fixture
def seen(monkeypatch):
    """Le modèle, remplacé par ce qu'il verrait : le clair est la personne."""
    import cv2

    def look(frame):
        small = cv2.resize(frame, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA)
        return ((small[:, :, 0].astype(np.float32) - 40) / 170).clip(0, 1)

    monkeypatch.setattr(m, "silhouette", look)


def test_specks_go_and_the_person_stays():
    alpha = person()
    dirty = alpha.copy()
    dirty[5:15, 5:15] = 1
    assert np.array_equal(m.without_specks(dirty), alpha)
    # Two people of a size are both kept.
    two = np.maximum(person(x=80), person(x=240))
    assert np.array_equal(m.without_specks(two), two)


def test_an_outline_is_steady_where_nothing_moves_and_free_where_it_does():
    before, now = person(), person() * 0.8
    grey = person() * 0.5
    still = m.steadied(now, before, grey, grey)
    assert abs(still[120, 160] - (m.STEADY + (1 - m.STEADY) * 0.8)) < 1e-3
    moved = m.steadied(now, before, grey + 0.4, grey)
    assert abs(moved[120, 160] - 0.8) < 1e-3


def test_tops_follow_the_head_and_the_shoulders():
    tops = m.tops(person())
    assert len(tops) == m.COLUMNS
    assert tops[0] == 1.0
    assert abs(tops[m.COLUMNS // 2] - 60 / 180) < 0.03
    assert abs(tops[round(m.COLUMNS * 120 / 320)] - 99 / 180) < 0.03


def test_one_picture_per_frame_of_the_edit_across_its_shots(tmp_path, seen):
    film(tmp_path / "a b.mkv", [picture(person(x=100 + 2 * i)) for i in range(30)])
    out = tmp_path / "x" / "cut.mkv"
    spans = [
        {"path": str(tmp_path / "a b.mkv"), "start": 0.0, "frames": 7},
        {"path": str(tmp_path / "a b.mkv"), "start": 20 / 30, "frames": 5},
        # Held on one picture, then past the end of the rush.
        {"path": str(tmp_path / "a b.mkv"), "start": 0.5, "frames": 3, "freeze": True},
        {"path": str(tmp_path / "a b.mkv"), "start": 28 / 30, "frames": 4},
    ]
    made = m.matte({"spans": spans, "fps": 30, "out": str(out)})
    films = grey_film(out, made["width"], made["height"])
    assert made["frames"] == len(films) == 19
    middle = [np.flatnonzero(f[150] > 128).mean() for f in films]
    wanted = [100 + 2 * i for i in [*range(7), *range(20, 25), 15, 15, 15, 28, 29, 29, 29]]
    assert np.allclose(middle, wanted, atol=2)
    assert made["doubt"] < 0.15
    assert [p["frame"] for p in made["profiles"]] == [0, 5, 10, 15]
    assert not list(out.parent.glob("*.part*"))


def test_nothing_is_left_behind_when_it_fails(tmp_path, seen):
    out = tmp_path / "cut.mkv"
    with pytest.raises((RuntimeError, subprocess.CalledProcessError)):
        m.matte(
            {
                "spans": [{"path": str(tmp_path / "no.mkv"), "start": 0, "frames": 3}],
                "fps": 30,
                "out": str(out),
            }
        )
    film(tmp_path / "a.mkv", [picture(person())])
    with pytest.raises(RuntimeError):
        m.matte(
            {
                "spans": [{"path": str(tmp_path / "a.mkv"), "start": 9, "frames": 3}],
                "fps": 30,
                "out": str(out),
            }
        )
    assert [p.name for p in tmp_path.iterdir()] == ["a.mkv"]
