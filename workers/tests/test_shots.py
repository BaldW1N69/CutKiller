"""Qualité des plans, sur des vidéos fabriquées dont on connaît la réponse."""

import shutil
import subprocess

import numpy as np
import pytest

from cutkiller_workers.shots import shots

pytestmark = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="FFmpeg absent")
W, H, FPS = 320, 180, 30


def scene(seed: int) -> np.ndarray:
    """A detailed picture twice as wide as the frame, as a street would be."""
    import cv2

    rng = np.random.default_rng(seed)
    big = cv2.resize(
        rng.integers(0, 256, (12, 40, 3), np.uint8), (W * 2, H * 2), interpolation=cv2.INTER_CUBIC
    )
    fine = rng.integers(-40, 40, (H * 2, W * 2, 1))
    return np.clip(big.astype(int) + fine, 0, 255).astype(np.uint8)


def view(picture: np.ndarray, x: float = 0, y: float = 0) -> np.ndarray:
    x, y = round(x), round(y)
    return picture[y : y + H, x : x + W]


def write(path, frames) -> str:
    raw = b"".join(np.ascontiguousarray(f).tobytes() for f in frames)
    subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(FPS)]
        + [
            "-i",
            "-",
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-crf",
            "12",
            "-pix_fmt",
            "yuv420p",
            str(path),
        ],
        input=raw,
        check=True,
    )
    return str(path)


def values(result, key: str, start: float, end: float) -> np.ndarray:
    return np.array([s[key] for s in result["samples"] if start <= s["t"] < end])


def test_a_blurred_stretch_falls_below_half_the_usual_detail(tmp_path):
    import cv2

    sharp = view(scene(1))
    soft = cv2.GaussianBlur(sharp, (0, 0), 4)
    r = shots({"path": write(tmp_path / "a.mp4", [sharp] * 60 + [soft] * 30 + [sharp] * 60)})
    assert values(r, "sharp", 2.2, 2.8).max() < 0.5
    assert values(r, "sharp", 0, 1.8).min() > 0.8
    assert r["cuts"] == []


def test_a_pan_moves_without_shaking_and_a_jolted_shot_shakes(tmp_path):
    picture = scene(2)
    pan = shots({"path": write(tmp_path / "pan.mp4", [view(picture, 2 * i) for i in range(120)])})
    assert values(pan, "motion", 0.5, 3.5) == pytest.approx(0.1875, abs=0.03)
    assert values(pan, "shake", 0.5, 3.5).max() < 0.05
    rng = np.random.default_rng(3)
    jolts = np.repeat(rng.uniform(0, 30, (24, 2)), 5, axis=0)
    shaky = shots({"path": write(tmp_path / "shaky.mp4", [view(picture, 40 + x, 40 + y) for x, y in jolts])})
    assert np.median(values(shaky, "shake", 0.5, 3.5)) > 0.15
    assert pan["cuts"] == shaky["cuts"] == []


def test_a_cut_is_found_and_a_flash_is_not_one(tmp_path):
    a, b = view(scene(4)), view(scene(5))
    white = np.full_like(a, 255)
    cut = shots({"path": write(tmp_path / "cut.mp4", [a] * 60 + [b] * 60)})
    assert cut["cuts"] == [pytest.approx(2.0, abs=0.15)]
    assert values(cut, "motion", 0, 4).max() < 0.02
    flash = shots({"path": write(tmp_path / "flash.mp4", [a] * 60 + [white] * 4 + [a] * 56)})
    assert flash["cuts"] == []


def test_detail_is_judged_shot_by_shot(tmp_path):
    import cv2

    detailed, close = view(scene(6)), cv2.GaussianBlur(view(scene(7)), (0, 0), 3)
    r = shots({"path": write(tmp_path / "two.mp4", [detailed] * 90 + [close] * 45)})
    assert values(r, "sharp", 3.2, 4.5).min() > 0.8


def test_a_photo_and_a_very_short_file(tmp_path):
    photo = tmp_path / "photo.png"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=640x360", "-frames:v", "1", str(photo)],
        check=True,
    )
    assert len(shots({"path": str(photo)})["samples"]) == 1
    short = shots({"path": write(tmp_path / "short.mp4", [view(scene(8))] * 9)})
    assert len(short["samples"]) in (2, 3)
    assert short["cuts"] == []


def test_the_eye_goes_to_the_odd_spot_not_to_the_centre(tmp_path):
    import cv2

    sky = np.full((H, W, 3), (150, 120, 90), np.uint8)
    cv2.rectangle(sky, (70, 60), (86, 120), (40, 140, 255), -1)
    r = shots({"path": write(tmp_path / "rocket.mp4", [sky] * 12)})
    x, y = r["samples"][1]["focus"]
    assert x == pytest.approx(78 / W, abs=0.05)
    assert y == pytest.approx(0.5, abs=0.1)
    plain = shots({"path": write(tmp_path / "plain.mp4", [np.full_like(sky, 90)] * 12)})
    assert plain["samples"][1]["focus"] == [pytest.approx(0.5, abs=0.02)] * 2
