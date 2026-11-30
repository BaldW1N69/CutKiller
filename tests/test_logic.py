from cutkiller import reel, snap
from cutkiller.words import Word, load_words, sentences


def W(spec):
    """'Bonjour@0.0-0.4 tout@0.5-0.8 ...' -> [Word]"""
    out = []
    for tok in spec.split():
        text, _, t = tok.rpartition("@")
        a, b = t.split("-")
        out.append(Word(text, float(a), float(b)))
    return out


def test_load_words_reads_segments_format():
    data = {"segments": [{"words": [{"word": " b", "start": 1, "end": 2}, {"word": "a", "start": 0, "end": 0.5}]}]}
    assert [w.text for w in load_words(data)] == ["a", "b"]


def test_sentences_split_on_punctuation_and_long_gap():
    ws = W("Salut.@0-0.4 Ça@0.5-0.7 va@0.8-1.0 bien@2.5-2.8 merci.@2.9-3.2")
    assert [s.text for s in sentences(ws, max_gap=1.0)] == ["Salut.", "Ça va", "bien merci."]


def test_false_start_is_dropped_and_last_attempt_kept():
    ws = W("Le@0-0.2 secret@0.3-0.7 c'est@2.0-2.2 "
           "Le@3.0-3.2 secret@3.3-3.6 c'est@3.7-3.9 la@4.0-4.1 régularité.@4.2-4.9 "
           "Ensuite@5.5-6.0 on@6.1-6.2 passe@6.3-6.6 à@6.7-6.8 la@6.9-7.0 suite.@7.1-7.5")
    plan = reel.drop_retakes(sentences(ws))
    kept = [s.text for s in plan.kept]
    assert kept[-2:] == ["Le secret c'est la régularité.", "Ensuite on passe à la suite."]
    assert "Le secret" in [d.text for d, _ in plan.dropped]


def test_full_retake_keeps_the_last_one():
    ws = W("Voici@0-0.3 mes@0.4-0.6 trois@0.7-0.9 conseils.@1.0-1.4 "
           "Voici@3-3.3 mes@3.4-3.6 trois@3.7-3.9 meilleurs@4.0-4.4 conseils.@4.5-5.0")
    plan = reel.drop_retakes(sentences(ws))
    assert [s.text for s in plan.kept] == ["Voici mes trois meilleurs conseils."]


def test_different_sentences_are_both_kept():
    ws = W("J'aime@0-0.4 les@0.5-0.6 chats.@0.7-1.0 J'aime@1.5-1.9 aussi@2.0-2.3 la@2.4-2.5 montagne.@2.6-3.0")
    plan = reel.drop_retakes(sentences(ws))
    assert len(plan.kept) == 2 and not plan.dropped


def test_filler_only_sentence_is_dropped():
    ws = W("Euh.@0-0.5 On@1-1.2 commence.@1.3-1.8")
    plan = reel.drop_retakes(sentences(ws))
    assert [s.text for s in plan.kept] == ["On commence."]


def test_speech_ranges_keep_breath_and_drop_edges():
    r = reel.speech_ranges([(0.0, 1.0), (3.0, 4.0), (9.5, 10.0)], duration=10.0, keep=0.1)
    assert r == [(0.9, 3.1), (3.9, 9.6)]


def test_intersect_and_merge():
    assert reel.merge([(0, 1), (0.5, 2), (3, 4)]) == [(0, 2), (3, 4)]
    assert reel.intersect([(0, 5)], [(1, 2), (4, 6)]) == [(1, 2), (4, 5)]


def test_plan_reel_removes_retake_audio():
    ws = W("Premier@0.2-0.6 essai@0.7-1.0 raté@1.1-1.4 "
           "Premier@2.5-2.9 essai@3.0-3.3 réussi.@3.4-3.9")
    plan = reel.plan_reel(ws, silences=[(1.5, 2.4)], duration=4.5)
    assert plan["ranges"][0][0] >= 2.3  # the failed attempt is gone
    assert plan["dropped_retakes"][0]["text"] == "Premier essai raté"


def test_snap_moves_start_to_sentence_and_end_after_sentence():
    ws = W("fin.@0-0.5 Nouvelle@1.0-1.4 idée@1.5-1.8 importante@1.9-2.4 ici.@2.5-2.9 Après@3.5-3.9")
    s, e = snap.snap_segment(ws, [], start=1.3, end=2.0, duration=10, min_len=0.5)
    assert s == 1.0
    assert e == round(2.9 + 0.3, 3)


def test_snap_enforces_min_and_max_length():
    ws = W("a.@0-0.5 b.@1-1.5 z.@89-90")
    assert snap.snap_segment(ws, [], 0, 0.5, duration=100, min_len=5)[1] == 5.0
    assert snap.snap_segment(ws, [], 0, 90, duration=100, max_len=60)[1] == 60.0


def test_snap_keeps_only_a_breath_of_a_long_pause():
    ws = W("avant.@0-1.0 Après@3.0-3.4 la@3.5-3.6 pause.@3.7-4.2")
    s, e = snap.snap_segment(ws, [(1.0, 3.0), (4.2, 7.0)], start=3.2, end=4.0, duration=10, min_len=0.5)
    assert s == 2.75  # word start minus 0.25, not the pause midpoint (2.0)
    assert e == 4.7   # end pad 0.3 + 0.2, not the pause midpoint (5.6)
