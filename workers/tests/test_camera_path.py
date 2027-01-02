import cv2
import numpy as np
import pytest

from cutkiller_workers.camera_path import step


def _set(seed: int = 3) -> np.ndarray:
    rng = np.random.default_rng(seed)
    return cv2.GaussianBlur((rng.random((460, 740)) * 255).astype(np.uint8), (0, 0), 3) * 1


def _seen(picture: np.ndarray, dx: float, dy: float, size: float, turn: float) -> np.ndarray:
    c, s = size * np.cos(turn), size * np.sin(turn)
    x, y = 370.0, 230.0
    m = np.array([[c, -s, x - c * x + s * y + dx], [s, c, y - s * x - c * y + dy]])
    return cv2.normalize(
        cv2.warpAffine(picture, m, (740, 460))[50:410, 50:690], None, 0, 255, cv2.NORM_MINMAX
    )


def test_reads_shift_size_and_turn():
    a = _set()
    got = step(_seen(a, 0, 0, 1, 0), _seen(a, 6, -4, 1.02, 0.01), None)
    assert got == pytest.approx([6 / 640, -4 / 640, 1.02, 0.01], abs=1e-3)


def test_a_still_camera_is_still():
    a = _seen(_set(), 0, 0, 1, 0)
    assert step(a, a.copy(), None) == [0.0, 0.0, 1.0, 0.0]


def test_the_person_is_left_out():
    """Someone who fills most of the picture walks left; the set does not move."""
    a = _seen(_set(), 0, 0, 1, 0)
    b = a.copy()
    b[:, 150:560] = np.roll(a, -9, axis=1)[:, 150:560]
    person = np.zeros(a.shape, bool)
    person[:, 130:580] = True
    assert step(a, b, None)[0] < -0.01
    assert step(a, b, person)[:2] == pytest.approx([0, 0], abs=5e-4)


def test_says_nothing_across_a_cut():
    assert step(_seen(_set(1), 0, 0, 1, 0), _seen(_set(2), 0, 0, 1, 0), None) is None
