# Benchmark: CutKiller vs auto-editor

Same input, same machine, measured on 2026-11-19. Reproduce with the commands below.

- **Input**: 60 s of a French interview, 640×360 at 23.98 fps, -20.1 LUFS (Global Lives Project, CC BY 3.0: `pnpm rushes`, file `gl-vallee-360-60.mp4`), music Cely Grande « Thunder » (CC0).
- **Machine**: 4 CPU threads, 16 GB RAM, no GPU; speech models already downloaded.

| | auto-editor 29.3.1 | CutKiller (`-p short`) |
|---|---|---|
| Command | `auto-editor in.mp4` | `cutkiller auto in.mp4 music.mp3 -p short -o out` |
| Wall time | **6.6 s** | 9 min 45 s (analysis, render, 96 s of QA; the analysis is cached on re-runs) |
| Output length | 57.1 s (2.9 s removed) | 53.8 s (6.3 s removed) |
| What is cut | Low-volume audio | Silences > 350 ms with 80–120 ms margins, hesitations (« euh »), false starts |
| Cut accuracy | Audio threshold | Word boundaries (forced alignment, ~20 ms) |
| Format | 640×360 (unchanged) | 1080×1920, face-tracked 9:16 |
| Loudness | -20.1 LUFS (unchanged) | **-14.2 LUFS**, true peak ≤ -1 dBTP |
| Captions | — | 145 words, karaoke, safe zones, `.srt` |
| Music | — | Ducked under speech (-15 dB), cuts on beats |
| Rhythm | — | 23 shots, zoom cuts, 4 punch-ins on emphasis |
| Quality report | — | **97.8/100** on 26 rules (fails: ×5 upscale of a 640×360 source; 2 caption words 4 frames off) |

## Reading it honestly

- **auto-editor is ~90× faster** and is the right tool when all you need is dead air removed from a long recording. CutKiller is not trying to beat it on speed.
- **CutKiller does the rest of the edit** (format, captions, sound, rhythm) and tells you what is still wrong, with timecodes. On a 640×360 source it refuses to call the result sharp: the score reflects the input, not marketing.
- Speed is CutKiller's main weakness today: Whisper `large-v3-turbo` and the aligner on CPU. Planned: smaller model by default on CPU, GPU path, parallel analysis ([roadmap](https://github.com/BaldW1N69/CutKiller/blob/main/ROADMAP.md)).

## Reproduce

```sh
pnpm rushes                                   # downloads the CC-licensed rushes
uvx auto-editor .cache/rushes/gl-vallee-360-60.mp4 -o ae.mp4 --no-open
pnpm cutkiller auto .cache/rushes/gl-vallee-360-60.mp4 .cache/rushes/cely-grande-thunder.mp3 -p short -o out
ffmpeg -i ae.mp4 -af ebur128 -f null -       # loudness
```

## Where the time goes (A2, measured 2026-11-20)

Same machine (4 CPU threads, no GPU), 60 s French interview.

**Transcription** (Whisper + forced alignment + filler rescan), models already loaded:

| Model | Beam | Time | Words on the real rush | Ground truth found | Onset error p95 |
|---|---|---|---|---|---|
| large-v3-turbo (default) | 5 | 73 s | 146 | 23/28 | 9 ms |
| large-v3-turbo | 1 | 86 s | **125** (22 words lost) | 23/28 | 9 ms |
| small | 5 | 106 s | 146 | 22/28 | 9 ms |
| small | 1 | 72 s | 148 | 21/28 | 9 ms |

Decision: keep `large-v3-turbo` with beam 5. Greedy decoding drops words on real speech, and the small model is not faster once the alignment it shares with the large one is counted. Speed has to come from elsewhere.

**Per stage** (same rush, warm models, idle machine, two runs): Whisper 16–19 s, forced alignment 7 s, **filler rescan 40–56 s**. The rescan re-transcribes a window around every word that lasts longer than its letters explain (36 windows on this rush, 102 on the 180 s one), hoping Whisper writes a hidden « euh » in a short context. On 240 s of real interviews and the synthetic fixture it found **no** hesitation the first pass had missed: the disfluent prompt already makes Whisper write them. It is now opt-in (`CUTKILLER_FILLER_RESCAN=1`). Transcription of the 60 s rush: **73 s → 24–26 s**, same 146 words. Caveat: one French speaker; a speaker whose hesitations Whisper smooths over may still benefit from it.

**Whole Short from the 60 s rush** (`cutkiller auto`, short profile, cold cache, models loaded once): 321 s = analysis 51 s (transcription 43 s with model loading and language detection) + render 160 s (1,613 frames at 10.8 fps) + quality check 109 s. Score 97.8/100, unchanged.

**Render** (same machine, 54 s Short, 1,613 frames): CPU split while rendering — x264 encoder 2.3 cores, FFmpeg decoder 1.1, Node compositing 0.4. Encoder presets at the delivery bitrate (20 Mbps CBR, 1080×1920), quality against the uncompressed frames:

| Content | Preset | Encode time | PSNR | SSIM |
|---|---|---|---|---|
| Soft interview (×5.7 upscale), 600 frames | medium | 29.8 s | 54.6 dB | 0.9973 |
| | faster | 19.4 s | 53.7 dB | 0.9968 |
| | veryfast | 10.9 s | 52.9 dB | 0.9964 |
| Dense temporal film grain, 240 frames | medium | 13.5 s | 37.01 dB | 0.893 |
| | faster | 7.7 s | 37.04 dB | 0.896 |
| | veryfast | 4.4 s | 36.12 dB | 0.891 |
| Screen recording (text), 1920×1080 | all | 1.2–1.6 s | 94 dB | 1.000 |

Decision: `faster` for delivery (equal on the hardest case), `veryfast` stays for drafts. Whole render 155 s → 122 s. The decoder's cost is the contrast-adaptive sharpening after upscaling (6× the cost of the resize alone): it multiplies fine detail by 5.4 (Laplacian variance 1.84 → 10.0), sharpening before the resize only reaches 2.6, so it stays.

**Tried on the quality check, and rejected** (same Short, standalone `check`, idle machine):
- Running the checks that wait on the Python worker (alignment, re-transcription, faces) alongside those that decode with FFmpeg: **172 s instead of 92.5 s**. On 4 cores both sides use every thread and slow each other down. Same score, so the order is safe, but sequential is faster here.
- Measuring repeated frames in FFmpeg (`tblend` + `signalstats`) instead of JavaScript: 47 s against 12 s.
- Comparing source frames before sharpening: 18.8 s → 9.5 s, but 5 of 1,613 repeat decisions change. Not worth altering a calibrated rule for 10 % of the check.

**Same Short after these changes**: render 121 s, quality check 89 s (was 109 s, the check re-transcribes the render), score 97.9/100. With the 51 s cold analysis: about 261 s instead of 321 s.

**Model loading**: 9.2 s per Python process (Whisper 3.4 s, aligner 4.9 s, partly spent asking the Hugging Face Hub about files already cached). A run starts about ten worker processes. Now: one persistent worker per run, and cached models load offline (7.7 s per cold load). Measured on the quality check of a 54 s Short, two runs each on an idle machine: 99 / 94 s with one process per task, 90 / 89 s with the persistent worker, **7 % faster**. A first measurement (178 → 88 s) was wrong: another job was running during the one-process run.

**Quality check** of a 54 s Short (96 s in total), slowest rules: duplicate frames 28.6 s, caption sync 19.1 s, fillers (re-transcription) 15.4 s, reframing 13.2 s. Next candidates: a lower decode resolution for duplicate frames (needs recalibrating the rule), reusing the analysis transcript for fillers.

## Languages on real speech (A9, 2026-11-21)

60 s of a public-domain LibriVox reading per language, put on a still picture, `cutkiller auto -p long --draft`, language detected automatically.

| Language | Detected | Score | Caption sync (median / p95 / max, frames) | Hesitations left |
|---|---|---|---|---|
| Spanish (Reina-Valera, Tito 1) | es | 99.9/100 | 0.2 / 0.65 / 1.0 | 0 |
| German (Puschkin, Erzählungen 1) | de | 99.9/100 | 0.2 / 0.7 / 1.9 | 0 |
| Italian (Deledda, Canne al vento 1) | it | 99.9/100 | 0.25 / 0.8 / 1.3 | 0 |
| Portuguese (Eça & Ortigão, O Mistério da Estrada de Sintra 1) | pt | 99.9/100 | 0.25 / 0.85 / 1.6 | 0 |
| Dutch (Webster, Vadertje Langbeen 2) | nl | 99.9/100 | 0.25 / 0.7 / 0.85 | 0 |
| Polish (Grabiński, Wybrane opowiadania 2) | pl | 99.9/100 | 0.2 / 0.75 / 0.85 | 0 |
| Russian (Ушкуйники, collection 2) | ru | 99.8/100 | 0.2 / 0.75 / 5.05 | 0 |
| Arabic (al-Kawakibi, Tabai al-Istibdad 1) | ar | 99.9/100 | 0.2 / 0.8 / 1.35 | 0 |
| Chinese (Lu Xun, 阿Q正传 2) | zh | 99.9/100 | 0.2 / 0.6 / 0.8 | 0 |
| Japanese (Tayama, 蒲団 2) | ja | 99.8/100 | 0.25 / 0.85 / 3.55 | 0 |
| Finnish (Zschokke, Kaleri-orja 2) | fi | 99.8/100 | 0.3 / 1.8 / 2.55 | 0 |
| Hungarian (Gárdonyi, Egri csillagok 2) | hu | 99.9/100 | 0.2 / 0.8 / 1.4 | 0 |
| Greek (Plato, Πολιτεία 2) | el | 99.9/100 | 0.25 / 0.75 / 1.65 | 0 |

The 0.1 point lost each time is one repeated frame of the still picture. The German reading first failed sync on « Kapitel II » (« II. » highlighted 12.7 frames early): Roman numerals were not spelled out for the aligner; fixed and re-measured. Read speech is easier than an interview (no overlaps, few hesitations): these numbers validate transcription and alignment, not the hesitation cutting.

No Persian reading on LibriVox: fa is still to be validated.

The second batch (pt … el) found six engine bugs, each fixed with a test and re-measured:

- **Cut pass crash, any language**: in/out points rounded to the µs turned a 91.49999-frame clip into 91.5, read back as 92: one frame of overlap, invalid EDL (Dutch). Clip points are now written to span exactly their planned frames.
- **Greek never aligned**: its aligner has an upper-case Greek vocabulary and the case test only looked at Latin « a »; all 151 words kept raw Whisper timing. And the sync rule still passed, with 0 of 151 words measured: it is now *not evaluated* under half the words measured.
- **Aligner windows**: split mid-sentence, the last word of a 25 s window aligned after the first of the next (« que » / « EF », pt, 9.8 frames). Windows now end in the longest pause, never start before the previous one ended, and their padding stops near the neighbouring words (on a render, with pauses cut, « meu » aligned on « em »: 17 frames), keeping 0.15 s for Whisper's drift.
- **Word cut off by the recording kept** (« es|curo », pt): AAC padding hid the loud edge and a cut inside a stop is quiet anyway. Codec padding is skipped, and an edge word the aligner cannot fit (confidence < 0.5) is dropped.
- **Shot opening on 512 ms of silence** (zh): « 割 » is outside the Chinese aligner's vocabulary and kept Whisper's start, 0.45 s before the voice. Unaligned words are now pulled in to the signal.
- **Last caption on screen 17 frames**, cut by the end of the edit (pt): it now joins the previous screen.

Left as measured: Russian « ее » and Japanese « の » are placed on the rush with confidence 0.999, but the quality check re-aligns them on the render with confidence 0.5, 5.1 and 3.4 frames later, on an ambiguous boundary (« забыть ее »). Finnish p95 is 1.8 frames (limit 1), max 2.55. These are measurement limits of short words on the render more than wrong captions; no threshold was tuned to pass them.

## Motion design and sounds on the Hurley Short (2026-12-23)

Same 42.5 s Short, 4 cores. "Automatic" places the animations by rule, "Claude" had them chosen in conversation.

| | Before | Claude's choice | Automatic |
|---|---|---|---|
| Quality score | 97.6 | 98.3 | 98.8 |
| Editorial score | 99.4 | 98.6 | 99.4 |
| Longest stretch without an event | 5.3 s | 6.5 s | 5.3 s |
| Render | 139 s | 129 s | 128 s |

The user preferred Claude's choice, which does not have the best score: the score does not judge taste.

Sound effects on the same edit: 12 (automatic) to 15 (Claude) before, **6** now (`maxPerMin` 8, 4 s apart). Loudest 0.4 s of each effect against the voice around it, on the stems: up to 6 LU **above** the voice before, because effect gains ignored a quiet recording (voice at -26 LUFS); now at or under it for the shipped sounds (-13 to 0 LU). All six land on their event (0 frame of error).

## Edit cut on music (2026-12-23)

19 NASA shots, 20 s excerpts, 4 cores, 1920×1080. Same shots, three songs: the pace comes from the song.

| | Strings | Folk guitar | Drums and bass |
|---|---|---|---|
| Measured drive (0–1) | 0.18 | 0.44 | 0.91 |
| Cuts | 9, of which 3 dissolves | 20 | 40 |
| Bursts | none | none here (too short to be one) | 1 |
| Quality score, 16:9 / 9:16 | 98.5 / 98.5 | 98.5 / 100 | 99.9 / 100 |

Flashes: 0.5 per second at most (limit 3). Before, `auto` showed each shot for its whole length: 3 shots in the same 20 s.

**Render: 159 s against 76 s for 20 s of `auto`, 2.1 times as long; the design aimed for 1.5.** Mosaics decode and draw up to six shots at once. Smaller copies of the shots for the cells are the next thing to try.

## Render speed (`pnpm bench:render`, measured 2026-12-27)

A made-up film: 8 shots, a dissolve, a fast move, a title, 3 captions. 16 s, 1080p30, cinematic look (grain, halation, vignette, bars). Same machine (4 CPU threads, no GPU), nothing else running, one after the other.

| Render | Time | Frames/s |
|---|---|---|
| Before (commit `08d883f`) | 88.0 s | 5.5 |
| Texture laid once on blurred pictures, glow and grain in one pass; one process | 52.0 s | 9.2 |
| The same, in pieces, 2 processes (the default here) | 49.8 s | **9.6** |
| The same, in pieces, 3 processes | 54.3 s | 8.8 |

On 4 threads FFmpeg already takes most of the machine: pieces bring little (`defaultJobs`). A machine with more cores is to be measured. A piece is the same as in the whole film, byte for byte before the encoder (`packages/render/test/pieces.test.ts`).

Retouch, 72 s film with speech, 540p, drawn in 9 pieces (`.cache/pieces`), its sound kept beside it (`<film>.sound.json`):

| Render | Time |
|---|---|
| First one | 76.3 s |
| One caption word changed (one piece drawn again) | **12.1 s** |
| The same, before the sound was kept | 26.8 s |
| Nothing changed | 1.4 s |

### With a graphics card (2026-12-28)

48 s, 32 shots, 1080p30, cinematic look, on a laptop: i7-13620H (16 threads), RTX 4060 Laptop, Windows 11, Node 24, on mains. One after the other.

| Render | Frames/s |
|---|---|
| Before (commit `08d883f`) | 3.8 |
| Processor alone, 5 processes | 6.7 |
| Card, 3 / 5 / 8 / 12 processes | 10.8 / **11.0** / 8.6 / 9.7 |

The card grades, resizes, sharpens, lays the glow, grain and vignette, and encodes. One frame alone: colours and resize 4.4 ms instead of 45.5 (FFmpeg), glow and grain 7.4 ms instead of 31.
Same pictures but for rounding: 58 to 68 dB before the encoder, 48 dB on average (44 at worst) between the two finished films. At the same weight, NVENC (p7, two passes, no adaptive quantisation) kept as much as x264 `faster` or more on 6 s extracts: VMAF 99.43 against 99.10 (ribbon), 99.02 / 98.96 (gift), 96.26 / 94.50 (planets).
The processor of that laptop slows down sharply when several programs compute at once, for a reason not found: another machine may gain otherwise.
