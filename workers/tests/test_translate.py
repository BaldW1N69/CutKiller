import pytest

from cutkiller_workers.translate import clean, distinct, translate


def test_no_article_no_full_stop():
    assert clean("The vessels.") == "vessels"
    assert clean(" a satellite phone ") == "satellite phone"
    assert clean("Theatre") == "Theatre"
    assert clean("Beirut (United States of America)") == "Beirut"


def test_different_words_only():
    assert distinct(["ships", "vessels", "ship", "and boats", "- boat", "boats", "craft"]) == [
        "ships",
        "vessels",
        "boats",
    ]


def test_a_language_without_a_model_is_left_as_is():
    assert translate({"texts": ["boat"], "language": "en"}) == [["boat"]]
    assert translate({"texts": [], "language": "fr"}) == []


@pytest.mark.models
def test_french_words():
    phone, beirut, boats = translate(
        {"texts": ["téléphone satellite", "Beyrouth", "bateaux"], "language": "fr"}
    )
    assert phone[0] == "satellite phone"
    assert beirut[0] == "Beirut"
    assert {"ships", "boats"} <= set(boats)
