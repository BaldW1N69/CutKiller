import pytest

from cutkiller_workers.device import from_disk


@pytest.mark.parametrize("missing", [OSError, ValueError, TypeError, AssertionError])
def test_a_model_that_is_not_here_is_downloaded(missing):
    asked = []

    def load(**where):
        asked.append(where)
        if where:
            raise missing("not on this disk")
        return "model"

    assert from_disk(load) == "model"
    assert asked == [{"local_files_only": True}, {}]


def test_a_model_that_is_here_asks_nothing_of_the_network():
    asked = []
    assert from_disk(lambda **where: asked.append(where) or "model") == "model"
    assert asked == [{"local_files_only": True}]


def test_a_download_that_fails_says_so():
    def load(**_):
        raise OSError("no network")

    with pytest.raises(OSError, match="no network"):
        from_disk(load)
