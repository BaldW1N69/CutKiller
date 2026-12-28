# CutKiller

**You talk to the camera. CutKiller does the edit, then tells you what is still wrong with it.**

![Left: a raw interview, dark against a window. Right: the vertical edit, brighter, with animated titles and captions](media/demo.webp)

<small>A real one-minute interview (Global Lives Project, CC BY 3.0) and the Short made from it by `cutkiller auto interview.mp4 -p short`. Nothing retouched by hand.</small>

```sh
docker run --rm -v "${PWD}:/work" -v cutkiller-models:/models ghcr.io/baldw1n69/cutkiller auto myvideo.mp4 -p short -o out
```

## What it does

- **Cuts like an editor**: silences, hesitations (« um », « euh », « äh »…), false starts, at word accuracy, in 16 languages detected automatically.
- **Finishes for the platform**: 9:16 face tracking, karaoke captions in the safe zones, -14 LUFS voice with ducked music, beat-synced cuts and punch-ins, looks.
- **Marks its own work**: every render comes with `quality.md` — threshold, measurement and timecoded problems for each of the [53 rules](rules.md).
- **Works with your tools**: an editable JSON EDL, an [MCP server](agents.md) for Claude, Cursor or Codex, and [timelines](export.md) for Premiere Pro, DaVinci Resolve and Final Cut.

Next: [Getting started](getting-started.md).
