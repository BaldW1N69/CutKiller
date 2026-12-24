import numpy as np
import pytest

from cutkiller_workers.look import has_bars, is_grey, look


def picture(h=180, w=320):
    return np.random.default_rng(1).integers(60, 200, (h, w, 3), dtype=np.uint8)


def test_black_bars_are_seen_on_any_side():
    assert not has_bars(picture())
    for box in (np.s_[:, :44], np.s_[:, -44:], np.s_[:20], np.s_[-20:]):
        for dark in (0, 14):
            img = picture()
            img[box] = dark
            assert has_bars(img)


def test_a_subject_on_black_has_no_bars():
    img = np.zeros((180, 320, 3), dtype=np.uint8)
    y, x = np.ogrid[:180, :320]
    img[(y - 90) ** 2 + (x - 160) ** 2 < 70**2] = 200
    assert not has_bars(img)
    assert not has_bars(np.zeros((180, 320, 3), dtype=np.uint8))


def test_unreadable_pictures_are_none(tmp_path):
    (tmp_path / "x.jpg").write_bytes(b"not a picture")
    images = [str(tmp_path / "x.jpg"), str(tmp_path / "missing.jpg")]
    assert look({"images": images, "terms": ["dog"]}) == [None, None]


@pytest.mark.models
def test_a_plain_picture_shows_no_dog(tmp_path):
    import cv2

    path = str(tmp_path / "grey.png")
    cv2.imwrite(path, np.full((300, 400, 3), 128, dtype=np.uint8))
    [r] = look({"images": [path], "terms": ["dog", "brown dog"]})
    assert len(r["matches"]) == 2
    assert max(r["matches"]) < 0.25
    assert r["bars"] is False


def test_a_night_shot_is_not_a_black_and_white_one():
    grey = np.repeat(picture()[..., :1], 3, axis=2)
    assert is_grey(grey)
    assert not is_grey(picture())
    night = np.zeros((180, 320, 3), dtype=np.uint8)
    night[60:120, 100:200] = (90, 60, 30)
    assert not is_grey(night)


@pytest.mark.models
def test_a_slate_is_not_a_shot(tmp_path):
    import cv2

    card = np.full((360, 640, 3), (90, 40, 10), dtype=np.uint8)
    for i, line in enumerate(
        ("CREW DRAGON GOES VERTICAL", "Date 02/25/2019", "Contact: J. Smith", "www.example.org")
    ):
        cv2.putText(card, line, (60, 90 + 60 * i), cv2.FONT_HERSHEY_SIMPLEX, 1, (80, 220, 250), 2)
    path = str(tmp_path / "card.png")
    cv2.imwrite(path, card)
    [r] = look({"images": [path], "terms": ["spacecraft"], "context": ["we flew the spacecraft"]})
    assert r["flat"] > 0.025
    assert "context" in r
    assert "context" not in look({"images": [path], "terms": ["spacecraft"]})[0]
