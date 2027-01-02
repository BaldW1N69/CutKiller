<div align="center">

# CutKiller

**You talk to the camera. CutKiller does the edit, then tells you what is still wrong with it.**

Cuts, vertical framing, captions, titles, pictures and sound, on your own computer, for free.

[![CI](https://github.com/BaldW1N69/CutKiller/actions/workflows/ci.yml/badge.svg)](https://github.com/BaldW1N69/CutKiller/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

[Try it](#try-it) · [What it does](#what-it-does) · [Limits](#what-it-does-not-do-yet) · [Documentation](docs/getting-started.md) · [Français](README.fr.md)

<img src="docs/media/demo.webp" alt="Left: a raw interview, dark against a window. Right: the vertical edit, brighter, with animated titles and captions" width="100%">

<sub>A real one-minute interview and the Short made from it by <code>cutkiller auto interview.mp4 -p short</code>. Nothing retouched by hand.</sub>

</div>

## Try it

With [Docker](https://docs.docker.com/get-docker/), from the folder of your video. The same line works in PowerShell, on macOS and on Linux:

```sh
docker run --rm -v "${PWD}:/work" -v cutkiller-models:/models ghcr.io/baldw1n69/cutkiller auto myvideo.mp4 -p short -o out
```

You get `out/final.mp4`, its subtitles, and `out/quality.md`, the report.

**Be patient the first time**: 3 GB or more of speech models to download. After that, the minute of video above took 18 minutes on 4 processor cores without a graphics card.

For a horizontal video, write `-p long`. To add music, put a second file after the first. To install without Docker, and use an NVIDIA card: [getting started](docs/getting-started.md).

## What it does

- **Cuts** silences, "um", false starts and repeated takes, without clipping a word.
- **Reframes** to vertical by following the face, and evens out the light from shot to shot.
- **Writes** captions word by word, away from the mouth and from the buttons of TikTok, Reels and Shorts.
- **Shows** what you say: titles, figures, and free pictures found for your keywords, credited in `credits.txt`.
- **Mixes** your voice at the level YouTube expects, with the music lowered under it.

It understands 16 languages, detected by itself. Animated titles are chosen in English and French only.

<img src="docs/media/animations.webp" alt="Six animations beside a drawn speaker: key phrase, chart, checklist, ring, annotated word, quote" width="100%">
<sub>Six of the twelve animations. They only show what was said, and never cover a face.</sub>

### It marks its own work

Each edit comes with a report: 58 measurable rules, each with the exact moment to look at. An interview filmed against a window, for instance:

```
Quality check: 37.2/100      Clean file 15.6/20 · On screen 5.9/35 · Editorial 15.7/25

❌ Lit face: backlit for 13.4 s, dark before a background nearly white
❌ Room around the face: cramped for 7.2 s (84 % of the width)
❌ A new picture at regular intervals: 10.8 s without one (limit 4.5 s)
```

The score stops at 80: whether the pictures are the right ones, the taste and the emotion are not measured, and that part stays yours. Change anything and render again, only what changed is redrawn.

### Also, when you ask for it

| | |
|---|---|
| Several Shorts from a long video, ranked | `cutkiller shorts podcast.mp4 -p short -o shorts --count 5` |
| Shots cut on a song, without speech | `cutkiller montage beach.mp4 city.mp4 --music song.mp3 -p cinematic -o edit.mp4` |
| Edit by unticking sentences, in your browser | `cutkiller studio interview.mp4 -p short -o out` |
| 31 filters for a picture, a video or only the person | `cutkiller filter video.mp4 --with comic` |

<img src="docs/media/filters.webp" alt="The same night view of Quebec City with eleven filters: comic, paint, sketch, print, pixel, vhs, neon, duotone, thermal, prism, dream" width="100%">

## What it does not do yet

- **Several cameras**: it edits one camera at a time.
- **More than 1080p**, and HDR or "log" footage, which comes out washed out.
- **Go fast**: 11 frames per second in the cinematic look on a laptop RTX 4060, about 3 minutes of rendering per minute of video. Slower without a card.
- **Always pick the right picture**: in the interview above, a ship's pilot got an aeroplane cockpit. Look before you publish, or add `--no-images`.
- **Replace your eye**: it has been tested on free interviews, not yet on a creator's full video. [Tell us](https://github.com/BaldW1N69/CutKiller/issues) what it gets wrong on yours.

**Your footage stays on your computer.** Only keywords go online, to look for pictures (`--no-images` stops it). The optional `--ai` sends the transcript to Claude and needs a paid key.

## For editors, developers and AI agents

- **Finish it elsewhere**: `cutkiller export` opens the edit in DaVinci Resolve, Premiere Pro or Final Cut, animations on their own layers. [Export](docs/export.md)
- **Let an agent drive**: a built-in MCP server for Claude, Cursor or Codex. [AI agents](docs/agents.md)
- **Every decision is in one JSON file** you can read, change and render again. [Format, in French](docs/EDL.md)
- [The 58 rules](docs/rules.md) · [Measurements](docs/BENCHMARK.md) · [Contributing](CONTRIBUTING.md) · [Roadmap, in French](ROADMAP.md)

## Licence and credits

[Apache-2.0](LICENSE). Models, fonts and sounds used: [LICENSES.md](LICENSES.md).

Interview: Global Lives Project, « [Pierre Vallee, Trois-Rivières](https://archive.org/details/globallivesproject_Pierre_Vallee_2013_fra_Trois_Rivieres_CA-QC-010004-013005_life_story_interview) », CC BY 3.0, edited by CutKiller. Photo of the filters: « Chateau Frontenac illuminated at night in Quebec City », Wilfredo Rodríguez, CC0.
