"""When each beat of a 3D scene falls, from the words it goes with.

A blow keeps its speed: the fall starts before the word and lands on it. Only the waits between two beats stretch.
A sentence that leaves no room for a beat is refused with the reason, never squeezed.
Nothing here needs Blender. `picks`: beat -> number of its word, from 0.
"""

import json
import math
import sys
from pathlib import Path

FPS = 30
# For each scene, its beats in order: name, frames before it (from the start or the beat before), what it is.
# Then the frames the last one needs to be seen, and the longest wait that still lives.
SCENES = {
    "cadeau": {
        "beats": [
            ("hit", 14, "la boîte touche le sol"),
            ("shake", 7, "elle tremble"),
            ("open", 10, "elle s'ouvre"),
            ("word", 30, "le mot sort"),
        ],
        "tail": 40,
        # The person: pictures from this many frames before this beat, up to the end, in one take
        "person": ("open", 3),
        "wait": 120,
    },
    "voiture": {
        "beats": [
            ("right", 15, "l'objet cogne le bord droit"),
            ("left", 22, "il cogne le bord gauche"),
            ("top", 18, "il cogne le haut"),
            ("land", 18, "il retombe"),
        ],
        "tail": 26,
        "person": ("right", 15),
        "wait": 90,
    },
    "calendrier": {
        "beats": [
            ("land", 19, "le calendrier touche le sol"),
            ("door", 30, "une case s'ouvre en gros plan"),
            ("all", 26, "toutes les cases s'ouvrent"),
        ],
        "tail": 32,
        "person": ("land", 19),
        "wait": 100,
    },
    "imprimante": {
        "beats": [
            ("land", 11, "l'imprimante tombe et s'arrête net"),
            ("fire", 10, "elle crache des tickets"),
            ("roll", 16, "le long ticket sort"),
            ("total", 45, "le total est imprimé"),
            ("jam", 15, "elle se bloque"),
        ],
        "tail": 40,
        "person": ("land", 11),
        "wait": 100,
    },
    "anneau": {
        "beats": [
            ("open", 24, "la vue s'ouvre d'un coup"),
            ("draw", 14, "le trait de lumière part"),
            ("all", 9, "le dernier objet est là"),
        ],
        "tail": 35,
        "person": ("open", 24),
        "wait": 90,
    },
}


class NoRoom(ValueError):
    """The sentence does not leave a beat the time it takes."""


def place(scene: str, words: list[dict], picks: dict[str, int], until: int | None = None) -> dict:
    """The second the scene starts at in the clip, the frame of each beat (from 1), the last frame,
    and the pictures of the person to cut out: from which second of the clip, how many.

    `until`: number of the last word heard in the scene; left out, the word of the last beat.
    """
    plan = SCENES[scene]
    names = [name for name, _, _ in plan["beats"]]
    if set(picks) != set(names):
        raise NoRoom(f"il faut un mot pour chaque temps : {', '.join(names)}")
    for i in [*picks.values(), *([] if until is None else [until])]:
        if not 0 <= i < len(words):
            raise NoRoom(f"pas de mot n° {i} : la phrase en a {len(words)}")
    for i in picks.values():
        # a word badly heard takes the time of its neighbour: seen once, the blow fell 5 frames early
        for w in words[max(0, i - 1) : i + 1]:
            if w.get("prob", 1) < 0.2:
                raise NoRoom(f"« {w['text']} » est mal entendu : transcrire de nouveau, en coupant ailleurs")
    at = {n: words[picks[n]]["start"] for n in names}
    lead = plan["beats"][0][1]
    start = at[names[0]] - lead / FPS
    if start < 0:
        raise NoRoom(
            f"« {words[picks[names[0]]]['text']} » est dit trop tôt : il faut {lead / FPS:.1f} s d'image avant"
        )
    frames = {n: 1 + round((at[n] - start) * FPS) for n in names}
    for (a, _, _), (b, room, what) in zip(plan["beats"], plan["beats"][1:], strict=False):
        gap = frames[b] - frames[a]
        said = f"« {words[picks[a]]['text']} » et « {words[picks[b]]['text']} »"
        if gap < room:
            raise NoRoom(f"{what} : {max(gap, 0) / FPS:.1f} s entre {said}, il en faut {room / FPS:.1f}")
        if gap > plan["wait"]:
            raise NoRoom(
                f"{what} : {gap / FPS:.1f} s d'attente entre {said}, {plan['wait'] / FPS:.0f} au plus"
            )
    last = picks[names[-1]] if until is None else until
    heard = math.ceil((words[last]["end"] - start) * FPS) + 5
    end = max(frames[names[-1]] + plan["tail"], heard)
    beat, before = plan["person"]
    first = frames[beat] - before
    return {
        "start": round(start, 4),
        "beats": frames,
        "end": end,
        "person": {"start": round(start + (first - 1) / FPS, 4), "count": end - first + 1},
    }


if __name__ == "__main__":
    # python3 beats.py cadeau words.json hit=3 shake=5 open=8 word=11 [until=12]
    scene, path, *rest = sys.argv[1:]
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    asked = {k: int(v) for k, v in (a.split("=", 1) for a in rest)}
    last_word = asked.pop("until", None)
    try:
        print(json.dumps(place(scene, data.get("result", data)["words"], asked, last_word)))
    except NoRoom as why:
        sys.exit(str(why))
