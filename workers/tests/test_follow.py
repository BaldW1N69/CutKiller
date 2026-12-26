"""Suivi du sujet : une seule voiture d'un bout à l'autre, même croisée ou perdue un instant."""

from __future__ import annotations

from cutkiller_workers.follow import MISSING, chain, is_band


def _car(x: float, width: float = 0.4, score: float = 0.9):
    return (score, x, 0.5, width, 0.3)


def test_follows_the_biggest_through_a_crossing_and_a_gap():
    ours = [_car(0.2 + 0.05 * k) for k in range(12)]
    seen = [[_car(0.9 - 0.05 * k, 0.15), car] for k, car in enumerate(ours)]
    seen[5] = []
    kept = chain(seen)
    assert set(kept) == set(range(12)) - {5}
    assert all(kept[k] == ours[k] for k in kept)


def test_stops_when_the_subject_is_gone():
    seen = [[_car(0.5)]] * 4 + [[]] * (MISSING + 1) + [[_car(0.5, 0.2)]] * 3
    assert set(chain(seen)) == {0, 1, 2, 3}
    assert chain([[], []]) == {}


def test_neither_a_stand_nor_a_far_car_takes_the_place_of_the_subject():
    assert is_band((0.9, 0.5, 0.18, 1.0, 0.35))
    assert not is_band((0.9, 0.5, 0.5, 1.0, 0.9))
    seen = [[_car(0.5)]] * 4 + [[_car(0.5, 0.12)]] * 4
    assert set(chain(seen)) == {0, 1, 2, 3}
