"""Pose des défauts connus sur de vrais plans, puis compte ce que `colour-check` trouve, manque ou voit à tort.

    workers/.venv/bin/python fixtures/colour-faults.py travail plan1.mp4 plan2.mp4 ... [--turn 0..2] [--only voile,...]

Un film par défaut : un plan sur trois est abîmé, les autres doivent rester sans reproche (`fail`). Les plans ne sont pas
dans le dépôt : n'importe lesquels conviennent, sains au départ.
"""

import argparse
import json
import subprocess
from pathlib import Path

from cutkiller_workers.colour_check import check

MIX = "colorchannelmixer=rr={}:gg={}:bb={}"
# The filter, the quality of the file, and the measures that answer for it.
FAULTS = {
    "aucun": ("null", 15, set()),
    "trop sombre": ("exposure=exposure=-2.2", 15, {"exposure", "contrast", "shadow_clipping"}),
    "brule": ("exposure=exposure=1.6", 15, {"exposure", "highlight_clipping"}),
    "vert": (MIX.format(0.8, 1.05, 0.8), 15, {"white_balance", "skin_tones", "consistency"}),
    "froid": (MIX.format(0.75, 0.97, 1.25), 15, {"white_balance", "skin_tones", "consistency"}),
    "couleurs criardes": ("hue=s=2.6", 15, {"saturation"}),
    "voile": ("colorlevels=romin=0.2:gomin=0.2:bomin=0.2:romax=0.75:gomax=0.75:bomax=0.75", 15, {"contrast"}),
    "noirs bouches": ("colorlevels=rimin=0.32:gimin=0.32:bimin=0.32", 15, {"shadow_clipping"}),
    "scintille": ("eq=brightness='0.02*(mod(n,2)*2-1)':eval=frame", 15, {"temporal_stability"}),
    "trop compresse": ("null", 40, {"detail"}),
    "marches": ("lutyuv=y='bitand(val,240)'", 15, {"banding"}),
}


def run(command: list[str]) -> None:
    subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-y", *command], check=True)


def coded(quality: int) -> list[str]:
    tags = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"]
    return [
        "-an",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        str(quality),
        "-pix_fmt",
        "yuv420p",
        *tags,
    ]


def film(work: Path, name: str, plans: list[Path], bad: set[int]) -> Path:
    asked, quality, _ = FAULTS[name]
    parts = []
    for i, plan in enumerate(plans):
        part = work / f"{plan.stem}-{name if i in bad else 'aucun'}.mp4".replace(" ", "_")
        if not part.exists():
            chain = (
                "format=gbrp," + asked
                if i in bad and asked.startswith(("exp", "colorc", "colorl"))
                else asked
            )
            run(
                [
                    "-i",
                    str(plan),
                    "-vf",
                    f"{chain if i in bad else 'null'}",
                    *coded(quality if i in bad else 15),
                    str(part),
                ]
            )
        parts.append(part)
    listed = work / f"{name}-{min(bad, default=9)}.txt".replace(" ", "_")
    out = listed.with_suffix(".mp4")
    if out.exists():
        return out
    listed.write_text("".join(f"file '{p.resolve()}'\n" for p in parts))
    run(["-f", "concat", "-safe", "0", "-i", str(listed), *coded(13), str(out)])
    return out


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("work", type=Path)
    parser.add_argument("plans", type=Path, nargs="+")
    parser.add_argument("--turn", type=int, default=0)
    parser.add_argument("--only")
    ask = parser.parse_args()
    ask.work.mkdir(parents=True, exist_ok=True)
    short = []
    for plan in ask.plans:
        cut = ask.work / f"{plan.stem}.mp4"
        if not cut.exists():
            size = "scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,fps=24,setsar=1"
            run(["-ss", "0.5", "-t", "2", "-i", str(plan), "-vf", size, *coded(10), str(cut)])
        short.append(cut)
    source = film(ask.work, "aucun", short, set())
    for name in ask.only.split(",") if ask.only else FAULTS:
        bad = {i for i in range(len(short)) if i % 3 == ask.turn} if name != "aucun" else set()
        seen = check({"path": str(film(ask.work, name, short, bad)), "source": str(source)})
        if len(seen["shots"]) != len(short):
            print(json.dumps({"defaut": name, "coupes": len(seen["shots"]), "plans": len(short)}), flush=True)
        (ask.work / f"{name}-{ask.turn}.json".replace(" ", "_")).write_text(json.dumps(seen))
        found, wrong = 0, []
        missed = []
        for i, shot in enumerate(seen["shots"]):
            marks = {k: m for k, m in shot["quality_report"].items() if m["status"] == "fail"}
            if i in bad:
                found += bool(marks.keys() & FAULTS[name][2])
                if not marks.keys() & FAULTS[name][2]:
                    near = {k: shot["quality_report"].get(k) for k in FAULTS[name][2]}
                    missed.append([short[i].stem, near, list(marks)])
            elif marks:
                wrong.append([short[i].stem, {k: (m["value"], m["limit"]) for k, m in marks.items()}])
        print(
            json.dumps(
                {"defaut": name, "trouve": f"{found}/{len(bad)}", "manque": missed, "a_tort": wrong},
                ensure_ascii=False,
            ),
            flush=True,
        )


if __name__ == "__main__":
    main()
