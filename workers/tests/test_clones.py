"""Someone multiplied in their own shot, on drawings whose people are known."""

import numpy as np
import pytest
from test_matte import film, person, picture

from cutkiller_workers import clones as c
from cutkiller_workers import matte as m


@pytest.fixture
def drawn(monkeypatch):
    """The silhouette is what is bright: no model to load."""
    monkeypatch.setattr(c, "silhouette", lambda f: (f[:, :, 0] > 120).astype(np.float32))
    monkeypatch.setattr(c, "on_edges", lambda alpha, _: alpha)


def test_people_stand_apart_the_first_in_the_middle():
    slide, at = c.spots([(0.45, 0.2)] * 5, plain=True)
    assert slide == pytest.approx(0.05)
    assert at[0] == pytest.approx(0.5)
    assert at[1] < at[0] < at[2]
    assert min(abs(a - b) for i, a in enumerate(at) for b in at[:i]) >= 0.18
    # A wide body leaves room for fewer; a busy background never slides.
    assert len(c.spots([(0.5, 0.45)] * 5, plain=True)[1]) == 3
    assert c.spots([(0.3, 0.2)] * 3, plain=False)[0] == 0


def test_one_more_person_on_each_stroke(tmp_path, drawn):
    path = tmp_path / "one.mkv"
    film(path, [picture(person(x=160 + (n // 30) * 2)) for n in range(120)])
    shots = [{"in": 0.0, "after": 0}, {"in": 1.0, "after": 6}, {"in": 2.0, "after": 12}]
    request = {"path": str(path), "shots": shots, "frames": 20, "fps": 30}
    assert c.clones(request) == {"men": 3}
    assert not list(tmp_path.glob("*.mp4"))
    made = c.clones({**request, "out": str(tmp_path / "three.mp4")})
    assert made["men"] == 3
    span = {"path": str(tmp_path / "three.mp4"), "start": 0.0, "frames": 20}
    heads = [
        int(np.sum(np.diff((f[80, :, 0] > 120).astype(int)) == 1)) for f in m._frames(span, 30, 320, 180)
    ]
    assert [heads[0], heads[8], heads[19]] == [1, 2, 3]
    assert not list(tmp_path.glob("*.part*"))


def test_someone_cut_by_a_table_is_not_multiplied(tmp_path, drawn):
    alpha = person()
    alpha[150:] = 0
    path = tmp_path / "table.mkv"
    film(path, [picture(alpha)] * 60)
    shots = [{"in": 0.0, "after": 0}, {"in": 1.0, "after": 5}]
    assert c.clones({"path": str(path), "shots": shots, "frames": 10, "fps": 30}) == {"men": 0}


def test_someone_the_file_cuts_is_left_out(tmp_path, drawn):
    # The third gesture is against the left edge of the file: brought to the right, it would end in a straight line.
    path = tmp_path / "edge.mkv"
    film(path, [picture(person(x=160 if n < 60 else 20)) for n in range(120)])
    shots = [{"in": float(s), "after": 0} for s in range(3)]
    assert c.clones({"path": str(path), "shots": shots, "frames": 20, "fps": 30}) == {"men": 2}
