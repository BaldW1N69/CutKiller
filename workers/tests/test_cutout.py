import cv2
import numpy as np
import pytest

from cutkiller_workers.cutout import cutout, trimmed

PICTURE = np.full((200, 300, 3), 90, np.uint8)


def shape(x0: int, x1: int, y0: int = 50, y1: int = 150) -> np.ndarray:
    alpha = np.zeros((200, 300), np.float32)
    alpha[y0:y1, x0:x1] = 1
    return alpha


def test_the_thing_alone_without_specks():
    alpha = shape(100, 200)
    alpha[5:8, 5:8] = 1
    out, cut = trimmed(PICTURE, alpha)
    assert out.shape == (100, 100, 4)
    assert not cut


def test_a_thing_cut_by_its_photo_is_told():
    assert trimmed(PICTURE, shape(0, 120))[1]
    assert not trimmed(PICTURE, shape(100, 200, 80, 200))[1]


def test_nothing_clear_is_refused():
    with pytest.raises(ValueError):
        trimmed(PICTURE, np.zeros((200, 300), np.float32))


def test_a_transparent_picture_keeps_its_outline(tmp_path):
    raw = np.dstack([PICTURE, (shape(100, 200) * 255).astype(np.uint8)])
    cv2.imwrite(str(tmp_path / "a.png"), raw)
    made = cutout({"path": str(tmp_path / "a.png"), "out": str(tmp_path / "out" / "b.png")})
    assert made == {"width": 100, "height": 100, "cut": False}
    assert (tmp_path / "out" / "b.png").exists()
