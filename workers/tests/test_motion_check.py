"""Le mouvement mesuré sur un film : un saut posé est trouvé, une image répétée aussi, un panoramique régulier non."""

import subprocess
from pathlib import Path

import cv2
import numpy as np

from cutkiller_workers.motion_check import check


def film(path: Path, places: list[int]) -> str:
    """A grainy picture panned to these places, one per frame."""
    rng = np.random.default_rng(3)
    wide = cv2.GaussianBlur(rng.integers(0, 255, (240, 800), np.uint8), (0, 0), 3)
    wide = cv2.normalize(wide, None, 0, 255, cv2.NORM_MINMAX)
    command = [
        "ffmpeg",
        "-v",
        "error",
        "-nostdin",
        "-y",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "gray",
        "-s",
        "320x240",
    ]
    subprocess.run(
        [*command, "-r", "24", "-i", "-", "-c:v", "libx264", "-crf", "12", "-pix_fmt", "yuv420p", str(path)],
        input=b"".join(wide[:, x : x + 320].tobytes() for x in places),
        check=True,
    )
    return str(path)


def found(path: str, **more: object) -> list[dict]:
    return check({"video": path, "fps": 24, "spans": [{"id": "c1", "from": 0, "to": 40, **more}]})["jolts"]


def test_a_steady_pan_is_left_alone(tmp_path: Path) -> None:
    assert found(film(tmp_path / "a.mp4", [3 * i for i in range(40)])) == []


def test_a_jump_is_found_at_its_frame(tmp_path: Path) -> None:
    places = [3 * i + (24 if i >= 20 else 0) for i in range(40)]
    assert [(j["kind"], j["frame"]) for j in found(film(tmp_path / "b.mp4", places))] == [("jump", 20)]


def test_a_picture_written_twice_in_a_pan_is_found(tmp_path: Path) -> None:
    places = [3 * (i - 1 if i == 20 else i) for i in range(40)]
    assert ("stutter", 20) in [(j["kind"], j["frame"]) for j in found(film(tmp_path / "c.mp4", places))]


def test_what_the_rush_does_is_said_to_be_there_already(tmp_path: Path) -> None:
    path = film(tmp_path / "d.mp4", [3 * i + (24 if i >= 20 else 0) for i in range(40)])
    assert found(path, source={"path": path, "at": 0.0})[0]["already_there"] is True
