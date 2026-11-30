"""CutKiller command line.

    cutkiller doctor
    cutkiller transcribe VIDEO -o work/transcript.json [--model large-v3] [--language fr]
    cutkiller snap --segments segments.json --transcript transcript.json --video VIDEO -o snapped.json
    cutkiller shorts --segments snapped.json --video VIDEO --out-dir shorts/ [--platform youtube] [--frame crop]
    cutkiller reel VIDEO --transcript transcript.json -o reel.mp4 [--plan-only] [--no-retakes] [--platform ...]
    cutkiller export IN.mp4 -o OUT.mp4 [--platform youtube|tiktok|instagram] [--frame crop|fit]

segments.json: {"segments": [{"id": 1, "start": 12.3, "end": 48.0, "title": "..."}]}
"""
from __future__ import annotations

import argparse
import json
import sys
import tempfile
from pathlib import Path

from . import __version__, media, reel, render, snap
from .words import load_words


def _print(obj) -> None:
    print(json.dumps(obj, ensure_ascii=False, indent=2))


def cmd_doctor(_a) -> int:
    from . import doctor
    return doctor.main()


def cmd_transcribe(a) -> int:
    from .transcribe import transcribe
    data = transcribe(a.video, a.output, model_size=a.model, device=a.device, language=a.language)
    _print({k: data[k] for k in ("language", "duration", "word_count", "device", "transcription_time_sec")}
           | {"output": str(a.output)})
    return 0


def cmd_snap(a) -> int:
    words = load_words(a.transcript)
    if not words:
        raise SystemExit("Transcription sans horodatage mot à mot.")
    duration = media.probe_duration(a.video)
    silences = [] if a.no_silence else media.detect_silences(a.video, duration=duration)
    data = json.loads(Path(a.segments).read_text(encoding="utf-8"))
    changes = []
    for seg in data["segments"]:
        old = (seg["start"], seg["end"])
        seg["start"], seg["end"] = snap.snap_segment(words, silences, seg["start"], seg["end"], duration,
                                                     min_len=a.min_len, max_len=a.max_len)
        seg["duration"] = round(seg["end"] - seg["start"], 3)
        changes.append({"id": seg.get("id"), "avant": list(old), "après": [seg["start"], seg["end"]]})
    Path(a.output).parent.mkdir(parents=True, exist_ok=True)
    Path(a.output).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    _print({"output": str(a.output), "silences": len(silences), "segments": changes})
    return 0


def cmd_shorts(a) -> int:
    data = json.loads(Path(a.segments).read_text(encoding="utf-8"))
    out_dir = Path(a.out_dir)
    done = []
    with tempfile.TemporaryDirectory() as tmp:
        for k, seg in enumerate(data["segments"], 1):
            sid = seg.get("id", k)
            raw = render.cut(a.video, [(seg["start"], seg["end"])], Path(tmp) / f"raw_{sid}.mp4")
            for plat in a.platform:
                out = out_dir / f"short_{sid}_{plat}.mp4"
                render.export(raw, out, plat, frame=a.frame)
                done.append(str(out))
    _print({"shorts": done})
    return 0


def cmd_reel(a) -> int:
    duration = media.probe_duration(a.video)
    silences = media.detect_silences(a.video, noise_db=a.noise, min_duration=a.min_pause, duration=duration)
    words = load_words(a.transcript) if a.transcript else []
    plan = reel.plan_reel(words, silences, duration, retakes=not a.no_retakes and bool(words), keep=a.keep)
    plan_path = Path(a.output).with_suffix(".plan.json")
    plan_path.parent.mkdir(parents=True, exist_ok=True)
    plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2), encoding="utf-8")
    summary = {"plan": str(plan_path), "pieces": len(plan["ranges"]), "source_s": plan["source_duration"],
               "kept_s": plan["kept_duration"], "retakes_removed": len(plan["dropped_retakes"])}
    if not a.plan_only:
        ranges = [tuple(r) for r in plan["ranges"]]
        if a.platform:
            with tempfile.TemporaryDirectory() as tmp:
                raw = render.cut(a.video, ranges, Path(tmp) / "cut.mp4")
                render.export(raw, a.output, a.platform, frame=a.frame)
        else:
            render.cut(a.video, ranges, a.output)
        summary["output"] = str(a.output)
    _print(summary)
    return 0


def cmd_export(a) -> int:
    _print({"output": str(render.export(a.input, a.output, a.platform, frame=a.frame))})
    return 0


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="cutkiller", description="Montage automatique : vidéo longue -> shorts, rush -> reel.")
    p.add_argument("--version", action="version", version=__version__)
    sub = p.add_subparsers(dest="cmd", required=True)

    sub.add_parser("doctor", help="vérifie l'installation").set_defaults(func=cmd_doctor)

    t = sub.add_parser("transcribe", help="transcription mot à mot (faster-whisper)")
    t.add_argument("video")
    t.add_argument("-o", "--output", required=True)
    t.add_argument("--model", default="large-v3", help="large-v3 (défaut), medium, small (peu de VRAM)")
    t.add_argument("--device", default="auto", choices=["auto", "cuda", "cpu"])
    t.add_argument("--language", default=None, help="ex. fr, en (défaut : détection auto)")
    t.set_defaults(func=cmd_transcribe)

    s = sub.add_parser("snap", help="shorts : cale les bornes des segments sur les mots et les silences")
    s.add_argument("--segments", required=True)
    s.add_argument("--transcript", required=True)
    s.add_argument("--video", required=True)
    s.add_argument("-o", "--output", required=True)
    s.add_argument("--no-silence", action="store_true")
    s.add_argument("--min-len", type=float, default=5.0)
    s.add_argument("--max-len", type=float, default=60.0)
    s.set_defaults(func=cmd_snap)

    sh = sub.add_parser("shorts", help="shorts : découpe et exporte chaque segment")
    sh.add_argument("--segments", required=True)
    sh.add_argument("--video", required=True)
    sh.add_argument("--out-dir", required=True)
    sh.add_argument("--platform", nargs="+", default=["youtube"], choices=list(render.PLATFORMS))
    sh.add_argument("--frame", default="crop", choices=["crop", "fit"])
    sh.set_defaults(func=cmd_shorts)

    r = sub.add_parser("reel", help="reel : retire les retakes et les pauses d'un rush")
    r.add_argument("video")
    r.add_argument("--transcript", help="sans transcription : pauses seulement")
    r.add_argument("-o", "--output", required=True)
    r.add_argument("--plan-only", action="store_true", help="écrit seulement le plan (.plan.json) à relire")
    r.add_argument("--no-retakes", action="store_true")
    r.add_argument("--noise", type=float, default=-35.0, help="seuil de silence en dB (défaut -35)")
    r.add_argument("--min-pause", type=float, default=0.28, help="pause minimale coupée, en s")
    r.add_argument("--keep", type=float, default=0.10, help="souffle gardé de chaque côté, en s")
    r.add_argument("--platform", choices=list(render.PLATFORMS), help="exporte directement en 9:16 pour cette plateforme")
    r.add_argument("--frame", default="crop", choices=["crop", "fit"])
    r.set_defaults(func=cmd_reel)

    e = sub.add_parser("export", help="encode en 1080x1920 pour une plateforme")
    e.add_argument("input")
    e.add_argument("-o", "--output", required=True)
    e.add_argument("--platform", default="youtube", choices=list(render.PLATFORMS))
    e.add_argument("--frame", default="crop", choices=["crop", "fit"])
    e.set_defaults(func=cmd_export)
    return p


def main(argv: list[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):  # accents in a Windows console
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    a = build_parser().parse_args(argv)
    try:
        return a.func(a)
    except media.MediaError as e:
        print(f"Erreur : {e}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
