"""Le contrôle du film rendu : chaque défaut posé est nommé, un étalonnage normal n'est pas blâmé."""

import subprocess

import numpy as np
import pytest
from test_colour_report import scene

from cutkiller_workers import colour_check as k
from cutkiller_workers import colour_correct
from cutkiller_workers import colour_report as r


def shown(light, frames):
    return (np.clip(frames**2.4 * np.array(light), 0, 1) ** (1 / 2.4)).astype(np.float32)


SOUND = scene()
# What is done to the picture, and the measure that must say so.
SPOILT = {
    "exposure": lambda f: shown((0.12, 0.12, 0.12), f),
    "highlight_clipping": lambda f: shown((3.5, 3.5, 3.5), f),
    "white_balance": lambda f: shown((0.6, 1.1, 0.6), f),
    "contrast": lambda f: 0.35 + 0.4 * f,
    "shadow_clipping": lambda f: np.clip((f - 0.35) / 0.65, 0, 1),
}


@pytest.mark.parametrize("name", list(SPOILT))
def test_what_the_grade_spoilt_is_named(name):
    marks = k.measured(r.judge(SOUND), r.judge(SPOILT[name](SOUND).astype(np.float32)))
    assert marks[name]["status"] == "fail", marks


def test_a_sound_picture_is_not_blamed_and_a_fault_it_was_filmed_with_is_only_said():
    was = r.judge(SOUND)
    assert {m["status"] for m in k.measured(was, was).values()} <= {"pass", "not_seen"}
    burnt = r.judge(SPOILT["highlight_clipping"](SOUND))
    marks = k.measured(burnt, burnt)
    assert "fail" not in {m["status"] for m in marks.values()}
    assert marks["highlight_clipping"]["status"] == "warning"


def test_a_look_tints_without_being_called_a_fault():
    was, now = r.judge(SOUND), r.judge(SPOILT["white_balance"](SOUND))
    assert k.measured(was, now, creative=True)["white_balance"]["status"] == "warning"


def test_a_flicker_is_told_from_a_scene_that_moves():
    rng = np.random.default_rng(3)
    light = 90 + 25 * np.sin(np.arange(96) / 9) + rng.normal(0, 4, 96)
    assert k.flicker(light, 1.2 * light) < k.FLICKER[0]
    assert k.flicker(light, light * np.linspace(1, 1.3, 96)) < k.FLICKER[0]
    assert k.flicker(light, light * np.where(np.arange(96) % 2, 1.03, 0.97)) > k.FLICKER[1]


def test_lost_detail_and_steps_are_measured_whatever_the_contrast():
    import cv2

    rng = np.random.default_rng(1)
    slope = np.repeat(np.linspace(60, 200, 640)[None], 180, 0)
    rough = cv2.GaussianBlur(rng.normal(120, 60, (180, 640)), (0, 0), 0.8) + rng.normal(0, 6, (180, 640))
    picture = np.vstack([slope, rough]).astype(np.float32)
    whole = k.texture(picture.round(), (0.8 * picture + 20).round())
    assert whole["detail"] > k.DETAIL[0]
    assert whole["step"] < k.STEP[0]
    soft = np.vstack([slope, cv2.GaussianBlur(rough, (0, 0), 1.5)])
    assert k.texture(picture.round(), soft.round())["detail"] < k.DETAIL[1]
    assert k.texture(picture.round(), (picture / 12).round() * 12)["step"] > k.STEP[1]


def film(path, frames, *more):
    """Deux plans : le même décor, puis son miroir."""
    h, w = frames.shape[1:3]
    raw = b"".join((f * 255).round().astype(np.uint8).tobytes() for f in frames)
    subprocess.run(
        [
            *[
                "ffmpeg",
                "-v",
                "error",
                "-y",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgb24",
                "-s",
                f"{w}x{h}",
                "-r",
                "24",
            ],
            *[
                "-i",
                "-",
                "-vf",
                "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
                "-crf",
                "8",
                *more,
            ],
            str(path),
        ],
        input=raw,
        check=True,
    )
    return str(path)


TAGS = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"]


def test_the_file_is_read_as_it_was_written(tmp_path, monkeypatch):
    # Two shots, told apart without the model that says what they show.
    monkeypatch.setattr(k, "alike", lambda frames: np.eye(len(frames)))
    one = np.repeat(SOUND[:1], 30, 0)
    frames = np.concatenate([one, 1 - one[:, :, ::-1]])
    source = film(tmp_path / "source.mp4", frames, *TAGS)
    graded = str(tmp_path / "graded.mp4")
    wanted = {"shot_001": {"exposure": 0.3}, "shot_002": {"saturation": 0.9}}
    colour_correct.correct({"path": source, "out": graded, "given": wanted})
    seen = k.check({"path": graded, "source": source, "given": wanted})
    assert [s["quality_report"]["fidelity"]["status"] for s in seen["shots"]] == ["pass", "pass"]
    assert seen["output"]["colour_tags"]["status"] == "pass"
    assert not [i for i in seen["issues"] if i["severity"] == "high"], seen["issues"]
    # The same file against another decision: it is the file that is wrong, and only for that shot.
    other = k.check({"path": graded, "source": source, "given": {**wanted, "shot_001": {"exposure": -1.0}}})
    assert [(i["shot_id"], i["type"]) for i in other["issues"] if i["severity"] == "high"] == [
        ("shot_001", "fidelity")
    ]
    short = film(tmp_path / "short.mp4", frames[:40], *TAGS)
    with pytest.raises(ValueError, match="pas le même montage"):
        k.check({"path": short, "source": source})
    assert k.delivered(film(tmp_path / "bare.mp4", frames[:4]), None)["colour_tags"]["status"] == "warning"


def test_only_the_faulty_shot_is_redone(monkeypatch):
    from cutkiller_workers import colour_match

    monkeypatch.setattr(colour_match, "alike", lambda frames: np.ones((len(frames), len(frames))))
    dark = SPOILT["exposure"](SOUND)
    shots = [
        r.Shot(f"shot_{i + 1:03d}", float(i), i + 1.0, (False, False), f, {"status": "steady"})
        for i, f in enumerate((SOUND, dark, SOUND))
    ]
    monkeypatch.setattr(colour_correct, "each_shot", lambda path: iter(shots))
    kept = {"shot_001": {"contrast": 1.1}, "shot_003": {"contrast": 1.05}}
    done = colour_correct.correct({"path": "x", "given": kept, "only": ["shot_002"], "match": {}})["shots"]
    assert [s["corrections"]["contrast"] for s in (done[0], done[2])] == [1.1, 1.05]
    assert not any(done[i]["corrections"]["exposure"] for i in (0, 2))
    assert done[1]["corrections"]["exposure"] > 1
    assert done[1]["match"]["reference"] != "shot_002"
