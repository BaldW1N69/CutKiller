import pytest

from cutkiller_workers.translate import clean, translate


def test_no_article_no_full_stop():
    assert clean("The vessels.") == "vessels"
    assert clean(" a satellite phone ") == "satellite phone"
    assert clean("Theatre") == "Theatre"


def test_a_language_without_a_model_is_left_as_is():
    assert translate({"texts": ["boat"], "language": "en"}) == ["boat"]
    assert translate({"texts": [], "language": "fr"}) == []


@pytest.mark.models
def test_french_words():
    out = translate({"texts": ["téléphone satellite", "Beyrouth", "matelas"], "language": "fr"})
    assert out == ["satellite phone", "Beirut", "mattress"]
