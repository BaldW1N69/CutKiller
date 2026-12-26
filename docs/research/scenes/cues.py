"""Sets a scene on the words of a voice: `python3 cues.py words.json land=calendrier close=dans open=jupiter ... end=+1.0`.

`words.json`: [[word, start, end, ...], ...] in seconds, in the order they are said. Each cue takes the next word that begins with
the given letters, so cues are given in the order of the sentence. `all=tout-2`: two frames before the word. `end=+1.0`: that long after the last one.
`lead=0.1`: silence before the voice. Prints the arguments of the scene (frames, 30 a second, the first is 1).
"""
import json, re, sys, unicodedata

def plain(w): return "".join(c for c in unicodedata.normalize("NFD", w.lower()) if c.isalnum())

def cues(words, asked, lead=0.0, fps=30):
    out, i = {}, 0
    for name, v in asked:
        if v.startswith("+"):
            out[name] = round((words[-1][2] + lead + float(v[1:])) * fps) + 1; continue
        word, shift = re.fullmatch(r"(.+?)([+-]\d+)?", v).groups()
        k = next((j for j in range(i, len(words)) if plain(words[j][0]).startswith(plain(word))), None)
        if k is None: sys.exit(f"{name}: \"{word}\" is not said after \"{words[i - 1][0] if i else ''}\"")
        out[name] = round((words[k][1] + lead) * fps) + 1 + int(shift or 0); i = k
    return out

if __name__ == "__main__":
    a = [x.split("=", 1) for x in sys.argv[2:]]; lead = float(dict(a).get("lead", 0))
    print(" ".join(f"{k}={v}" for k, v in cues(json.load(open(sys.argv[1], encoding="utf-8")), [x for x in a if x[0] != "lead"], lead).items()))
