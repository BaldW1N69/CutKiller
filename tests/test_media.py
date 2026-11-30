"""End-to-end FFmpeg tests on synthetic media (skipped if ffmpeg is not installed)."""
import shutil

import pytest

from cutkiller import media, reel, render

pytestmark = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg absent")


@pytest.fixture(scope="module")
def talk(tmp_path_factory):
    """6 s landscape clip, 30 fps, tone with silences at 1.5-2.5 s and 4-5 s."""
    out = tmp_path_factory.mktemp("media") / "talk.mp4"
    media.run([media.tool("ffmpeg"), "-y", "-loglevel", "error",
               "-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=6",
               "-f", "lavfi", "-i", "sine=f=440:sample_rate=48000:d=6",
               "-af", "volume=enable='between(t,1.5,2.5)+between(t,4,5)':volume=0",
               "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-shortest", str(out)])
    return out


def test_probe(talk):
    assert abs(media.probe_duration(talk) - 6.0) < 0.1
    assert media.probe_video(talk) == {"width": 640, "height": 360, "fps": 30.0}
    assert media.has_audio(talk)


def test_detect_silences(talk):
    sil = media.detect_silences(talk, min_duration=0.5)
    assert len(sil) == 2
    assert abs(sil[0][0] - 1.5) < 0.05 and abs(sil[1][1] - 5.0) < 0.05


def test_cut_removes_pauses_and_keeps_av_in_sync(talk, tmp_path):
    sil = media.detect_silences(talk, min_duration=0.5)
    ranges = reel.speech_ranges(sil, media.probe_duration(talk), keep=0.1)
    out = render.cut(talk, ranges, tmp_path / "cut.mp4", encoder="libx264")
    expected = sum(round((b - a) * 30) / 30 for a, b in ranges)
    assert abs(media.probe_duration(out) - expected) < 0.06
    # no long silence left
    assert all(e - s < 0.3 for s, e in media.detect_silences(out, min_duration=0.25))


def test_cut_many_pieces_uses_chunks(talk, tmp_path, monkeypatch):
    monkeypatch.setattr(render, "CHUNK", 3)
    ranges = [(i * 0.5, i * 0.5 + 0.4) for i in range(8)]
    out = render.cut(talk, ranges, tmp_path / "chunks.mp4", encoder="libx264")
    assert abs(media.probe_duration(out) - 8 * 0.4) < 0.1


@pytest.mark.parametrize("frame", ["crop", "fit"])
def test_export_vertical(talk, tmp_path, frame):
    out = render.export(talk, tmp_path / f"v_{frame}.mp4", "tiktok", frame=frame, encoder="libx264")
    info = media.probe_video(out)
    assert (info["width"], info["height"]) == (1080, 1920)
