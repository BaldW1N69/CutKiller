"""De chaque côté d'une coupe : la caméra, ce qui bouge dans l'image, et le tremblement qui n'est ni l'un ni l'autre."""

import cv2
import numpy as np
import pytest

from cutkiller_workers.joins import FPS, WIDTH, side

H = 180
rng = np.random.default_rng(4)
WORLD = cv2.GaussianBlur(rng.integers(0, 256, (600, 900), np.uint8), (0, 0), 2.5)
WORLD = cv2.normalize(WORLD, None, 0, 255, cv2.NORM_MINMAX)


def seen(places):
    """What a camera shows whose top left corner goes through these places of the world."""
    return [cv2.getRectSubPix(WORLD, (WIDTH, H), (x + WIDTH / 2 + 200, y + H / 2 + 200)) for x, y in places]


@pytest.mark.parametrize(("vx", "vy"), [(6, 0), (-6, 0), (0, 5), (0, -5), (2, 0)])
def test_the_picture_goes_against_the_camera(vx, vy):
    got = side(seen([(vx * k, vy * k) for k in range(6)]))
    assert got["camera"] == pytest.approx([-vx * FPS / WIDTH, -vy * FPS / WIDTH], abs=0.02)
    assert got["subject"] is None


def test_a_still_shot_a_shake_and_a_single_picture_do_not_move():
    for places in ([(0, 0)] * 6, [(4 * (-1) ** k, 0) for k in range(6)], [(0, 0)]):
        assert side(seen(places))["camera"] == [0, 0]


def test_what_crosses_a_still_picture_is_its_subject():
    frames = [f.copy() for f in seen([(0, 0)] * 6)]
    for k, f in enumerate(frames):
        f[60:130, 150 + 7 * k : 240 + 7 * k] = WORLD[10:80, 10:100]
    got = side(frames)
    assert got["camera"] == pytest.approx([0, 0], abs=0.01)
    assert got["subject"]["move"][0] == pytest.approx(7 * FPS / WIDTH, abs=0.05)
    assert 0.5 < got["subject"]["at"][0] < 0.8


def test_a_push_in_grows():
    frames = []
    for k in range(6):
        m = cv2.getRotationMatrix2D((WIDTH / 2, H / 2), 0, 1.02**k)
        frames.append(cv2.warpAffine(seen([(0, 0)])[0], m, (WIDTH, H), borderMode=cv2.BORDER_REFLECT))
    got = side(frames)
    assert got["zoom"] == pytest.approx(0.02 * FPS, abs=0.06)
    assert got["camera"] == pytest.approx([0, 0], abs=0.02)
