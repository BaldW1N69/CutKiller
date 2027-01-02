"""D'où vient la couleur, et ce qu'elle devient : gris, blanc et noir de référence des normes."""

import subprocess

import numpy as np
import pytest

from cutkiller_workers import colour_in as c

GREY = lambda v: np.full((1, 3), v)


def film(path, tags=(), picture="testsrc2=s=320x180:r=10:d=1", pix="yuv420p10le", filters="null"):
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", picture, "-vf", filters, "-pix_fmt", pix]
        + ["-c:v", "libx264", "-crf", "8", *tags, str(path)],
        check=True,
    )
    return str(path)


HLG = ("-color_trc", "arib-std-b67", "-color_primaries", "bt2020", "-colorspace", "bt2020nc")
SDR = ("-color_trc", "bt709", "-color_primaries", "bt709", "-colorspace", "bt709")


@pytest.mark.parametrize(("space", "grey"), [("hlg", 0.38), ("pq", 0.38)])
def test_hdr_grey_card_and_paper_white(space, grey):
    # BT.2408: a grey card is 38 % of the signal, white paper 75 % in HLG and 58 % in PQ.
    card = c.to_rec709(space, GREY(grey))[0]
    assert np.ptp(card) < 0.005 and 0.38 < card[0] < 0.47
    white = c.to_rec709(space, GREY(0.75 if space == "hlg" else 0.58))[0]
    assert np.ptp(white) < 0.005 and 0.8 < white[0] < 1
    assert c.to_rec709(space, GREY(0.0))[0][0] < 0.01
    ramp = c.to_rec709(space, np.repeat(np.linspace(0, 1, 200)[:, None], 3, 1))[:, 0]
    assert (np.diff(ramp) >= -1e-6).all()


@pytest.mark.parametrize(
    ("space", "grey"), [("slog3", 0.410), ("vlog", 0.423), ("clog3", 0.343), ("logc3", 0.391)]
)
def test_log_grey_card_is_grey_again(space, grey):
    # Each maker gives the value an 18 % grey card is recorded at.
    card = c.to_rec709(space, GREY(grey))[0]
    assert np.ptp(card) < 0.02 and 0.3 < card[0] < 0.47


def test_every_space_is_known_by_opencolorio():
    for space in c.LOGS:
        assert c.to_rec709(space, GREY(0.4)).shape == (1, 3)
    with pytest.raises(ValueError, match="inconnu"):
        c.to_rec709("slog9", GREY(0.4))


def test_a_vivid_hdr_colour_keeps_its_hue():
    red = c.to_rec709("pq", np.array([[0.7, 0.2, 0.2]]))[0]
    assert red[0] > red[1] and red[0] > red[2] and abs(red[1] - red[2]) < 0.25


def test_the_source_is_identified_before_anything(tmp_path):
    hdr = c.identify({"path": film(tmp_path / "hdr.mp4", HLG)})
    assert (hdr["space"], hdr["sure"], hdr["bits"], hdr["matrix"]) == ("hlg", True, 10, "bt2020")
    sdr = c.identify({"path": film(tmp_path / "sdr.mp4", SDR, pix="yuv420p")})
    assert (sdr["space"], sdr["sure"], sdr["flat"], sdr["bits"]) == ("rec709", True, False, 8)
    # A log profile says it is Rec.709 like any other film: only the picture tells.
    grey = "scale=out_range=pc,format=gbrp,lutrgb=r=30+val*0.4:g=30+val*0.4:b=30+val*0.4,eq=saturation=0.4"
    log = c.identify({"path": film(tmp_path / "log.mp4", SDR, filters=grey)})
    assert log["flat"] and not log["sure"] and log["space"] == "rec709"


def test_a_film_is_converted_once_and_says_so(tmp_path):
    src = film(tmp_path / "hdr.mp4", HLG, "color=c=0x616161:s=320x180:r=10:d=1")
    done = c.convert({"path": src, "out": str(tmp_path / "out" / "sdr.mp4"), "space": "hlg"})
    seen = c.identify({"path": done["out"]})
    assert (seen["space"], seen["transfer"], seen["bits"], seen["range"]) == ("rec709", "bt709", 10, "tv")
    shown = c._samples(done["out"], c._stream(done["out"]), 1).mean()
    assert abs(shown - c.to_rec709("hlg", GREY(0x61 / 255))[0][0]) < 0.02
    assert (tmp_path / "out" / "sdr.cube").read_text().count("\n") == c.SIZE**3 + 2
    with pytest.raises(ValueError, match="rien à convertir"):
        c.convert({"path": done["out"], "out": str(tmp_path / "again.mp4"), "space": "rec709"})
    # Its own work, told to be log by mistake: refused all the same.
    assert seen["made"] and not seen["flat"]
    with pytest.raises(ValueError, match="déjà"):
        c.convert({"path": done["out"], "out": str(tmp_path / "again.mp4"), "space": "slog3"})
