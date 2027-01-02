# Getting started

## 1. Install

=== "Docker (nothing else to install)"

    ```sh
    docker run --rm ghcr.io/baldw1n69/cutkiller doctor
    ```

    Mount your project folder on `/work` and a named volume on `/models` (speech models are downloaded once, on first use).

=== "From source"

    Requirements: Node 22+, pnpm 10 (`corepack enable`), FFmpeg 6+, [uv](https://docs.astral.sh/uv/).

    ```sh
    git clone https://github.com/BaldW1N69/CutKiller && cd CutKiller
    pnpm install && (cd workers && uv sync)
    pnpm cutkiller doctor
    ```

`doctor` checks FFmpeg, the Python workers, the compositor, the models, GPU and memory, and prints the command that fixes each problem.

## 2. First edit

```sh
cutkiller auto interview.mp4 music.mp3 -p short -o out --draft
```

| Profile | For |
|---|---|
| `short` | TikTok, Reels, Shorts (9:16, punchy) |
| `cinematic-short` | 9:16, calmer: longer shots, dissolves, film look |
| `long` | YouTube (16:9) |
| `cinematic` | 16:9 with letterbox and film look |
| `tutorial` | Screen recordings (16:9): zooms on the active area of the screen |

`out/` then holds `final.mp4`, `final.srt`, the editable `edit.edl.json` and the report `quality.md`. `--draft` encodes fast; drop it for the final render.

## 3. Read the report, fix, render again

Every failed rule lists timecodes. Most fixes are a small change in `edit.edl.json` (move a clip's `in`/`out` past a word that slipped through), then:

```sh
cutkiller render out/edit.edl.json -o out/final.mp4
cutkiller check out/final.mp4 --edl out/edit.edl.json -p short --md out/quality.md
```

Some failures describe the input, not the edit — e.g. `image.sharpness` on a 640×360 source: the report says so instead of hiding it.

## Edit by transcript (Studio)

```sh
cutkiller studio interview.mp4 music.mp3 -p short -o out
```

Open http://localhost:4317: every sentence of the rushes is listed with a checkbox. Untick what you don't want, click **Render draft**, and the edited video appears with its quality score and the rules it fails. **Render final** encodes at full quality. Your selection is saved in `out/studio.json`.

## One long video → many Shorts

```sh
cutkiller shorts podcast.mp4 music.mp3 -p short -o shorts --count 5 --min 15 --max 60
```

CutKiller splits the transcript into sentences, finds the passages that open on their strongest line (a question, a number, a bold claim) and hold one complete idea, then edits, renders and scores each clip. `shorts/shorts.md` ranks them by hook and quality score.

With `--ai`, Claude chooses the clips instead (it can move the hook to the front and drop digressions). It needs Anthropic credentials where CutKiller runs (`ANTHROPIC_API_KEY`); without them, or if the request fails, CutKiller uses the offline planner and says so.

## An edit cut on music

```sh
cutkiller montage beach.mp4 city.mp4 photo.jpg … --music song.mp3 --title "Lisbon | in june" -p cinematic -o lisbon.mp4
```

No speech needed: CutKiller finds the beats and the parts of the song, keeps the best moments of the shots (nothing blurred, dark or shaky, never the same instant twice) and follows the song: held shots when it is calm, mosaics that fill beat by beat as it builds, a burst when it hits. Ten shots or more give the best result.

The pace comes from the song too: its drums, its bass, how many notes are played and how fast the beat is. Strings or a slow piano give long shots that melt into each other, one mosaic at most and no burst; an acoustic guitar, a cell or a shot on each beat; drums and bass, cells on the half beat and bursts. CutKiller measures how a song sounds, it does not recognise its genre: `--pace` corrects it. No sound effect is added: the song does it all.

| Option | |
|---|---|
| `--music` | A file, or a search for a free song. Without it: held shots, in silence |
| `--title "A \| B"` | One or two lines, 40 characters each. Without it there is no text |
| `--open train.mp4` | This shot opens the edit in one take, and what it shows lands on the hit of the song: a door that opens, a train that comes in, a corner turned. CutKiller finds the instant; `train.mp4@4.8` gives it, in seconds. A picture per beat follows. The title may then have three parts, `"A \| B \| C"`, set around the frame while the song waits and gone when it hits |
| `--from-start` | With `--open`: cut from the first note, for a song that waits before it hits. The take opens and stops, every stroke of the intro brings a picture (a mosaic, pictures piled up, a person multiplied when a shot has someone alone before a steady camera), then the take goes on where it was and the song hits in it. After that the cuts follow the thuds, then all the drums, then race ahead: bars close down to black and the song hits again. About 15 s after the hit unless `--duration` says otherwise |
| `--postcards` | A model of its own, about 22 s, for a trip. With `--open person.mp4` (one person alone before the camera; `@2.5`: where the shot starts, 1.5 s of it are used) and `--title "moving postcards from \| Himachal"`. The person stays before columns that come up behind them, turns white and melts; bars close in jerks; on black the letters of the name roll until they are right; bars open on a rush of places under it; then a place a beat, faster and faster, until the song hits. Give it a dozen files of places at least, twenty for the full rush. **The rush shows up to 8 pictures a second: some viewers cannot watch flashes that fast, so say it before the video** |
| `--sky sunset.mp4` | With `--postcards`, once or twice (`@6`: the second it starts on). After the rush, a landscape changes sky on the beat, then people appear one by one before the second sky, then under their own. CutKiller picks the landscape whose skyline is the clearest, and the people among your shots: standing on a ridge, before the sky, with a steady camera. The new sky follows the camera and lights the ground. |
| `--object flower.mp4` | With `--postcards`: a small thing close to the camera, that stands out by its colour (`@2`: the second it starts on; left out, CutKiller looks for the best one). Just before the last place it comes alone over a landscape, already moving, then its own picture around it. Held in a hand is fine: the hand is left out |
| `--duration 20` | 8 to 60 s; the edit ends on a beat, so it may differ by a second or two |
| `--variant 1` | Another edit of the same files (0, 1, 2…) |
| `--pace soft` | `soft`, `moderate` or `driving`, instead of what the song calls for |
| `--keep-sound` | Keeps the sound of the shots, low, under the song |
| `--look modern` | Fonts of the title, or an image style: `night-blue` for a city at night, `cream` for a trip by day, `postcard` for mountains (cream clouds, teal blues, late light; the one `--postcards` takes by itself) |

`lisbon.storyboard.json` says what happens on which beats; `lisbon.edl.json` is the edit, ready for `render` and `export`.

## Motion design

The `short` and `long` profiles draw designed animations on the words they go with: key phrase, figure, ring, chart, checklist, quote… Every figure, name and quote shown is said in the video; faces and captions stay clear; two animations are never closer than 3 s (`short`) or 6 s (`long`).

| You want | Do |
|---|---|
| Animations placed by the rules | Nothing: `cutkiller auto interview.mp4 -p short -o out` |
| Claude to choose them, in a conversation | Connect the MCP server (see [agents](agents.md)) and ask: "add animations to this edit". No API key needed |
| Claude to choose them, from the command line | `--ai` (needs `ANTHROPIC_API_KEY`; anything going wrong keeps those of the rules) |
| None | `--no-motion` |
| To change one | Edit `graphics` in `edit.edl.json` ([fields](EDL.md)), then `cutkiller render` |
| To move them in DaVinci Resolve or Premiere | `cutkiller export`: each one is a transparent clip on its own track ([export](export.md)) |

## A short version of a long video

```sh
cutkiller auto talk.mp4 music.mp3 -p long -o recap --target 60
```

`--target` keeps the strongest sentences up to that many seconds of speech, opens on the strongest hook and keeps the rest in its original order. Add `--ai` to let Claude choose them.

## Options

| Option | |
|---|---|
| `--lang en` | Force the spoken language (default: detected per rush) |
| `--look neon-80s` | Image style; `cutkiller looks` lists them |
| `--broll street.mp4` | Cutaways (repeatable) |
| `--broll-search "harbor boats"` | Finds free cutaways: Pexels with `PEXELS_API_KEY`, else Wikimedia Commons (public domain, CC0, CC BY only); credits in `credits.txt` |
| `--min-score 65` | Exit code 1 below that score. It stops at 80: a clean file brings 20 points, what is seen 35, the editorial 25; the last 20 are a person's to give |
| `--min-technical 90` | The same on the technical rules alone, out of 100 (CI-friendly) |
| `CUTKILLER_LANG=fr` | Messages and reports in French |
| `CUTKILLER_WHISPER_MODEL=small` | Lighter, faster transcription model |
| `CUTKILLER_DEVICE=cuda` | Force the NVIDIA GPU (auto-detected by default; needs a CUDA build of PyTorch for the aligner) |
| `CUTKILLER_JOBS=2` | Processes that render at once, same as `--jobs 2` (default: half the processor threads, at most 8, or 4 with an NVIDIA card, as far as free memory goes) |
| `CUTKILLER_ENCODER=cpu` | Draw and encode without the graphics card (by default an NVIDIA card is used for H.264 when it works) |
| `CUTKILLER_BEAM=1` | Greedy transcription: faster, slightly less accurate |
| `CUTKILLER_TIMINGS=0` | Hide the per-stage timings |
| `CUTKILLER_WORKER_MODE=oneshot` | One Python process per analysis task instead of one persistent worker |

## Measure it yourself

```sh
pnpm bench            # edits the CC-licensed test rushes, records stage timings and quality scores
```

Results land in `bench/results/results.md`, one row per run and commit.
