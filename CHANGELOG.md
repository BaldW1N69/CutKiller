# Changelog

All notable changes. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [SemVer](https://semver.org/).

## [Unreleased]

### Added
- **Pictures that say something** (feedback on training n°7): a common word gets a picture only when the edit is about it (said three times or more, « vehicle ») or when it is long and rare (« spacecraft »); « away », « road », « decade » said in passing get none. The label under a picture is kept for names and two-word things (« Crew Dragon », « Boeing »), never a lone common word. In the `long` profile one picture in two now fills the frame instead of the speaker (`images.style: mix`). Pictures come in on sounds that take turns (`sfx.image` takes a list; new presets `whoosh-swipe@1`, `whoosh-deep@1`), never the same whoosh twice in a row. A two-word term without a picture (« vehicle left ») now falls back to its word worth showing.
- **Pictures on topic**: keyword pictures now follow what the edit is about. The names said most (« SpaceX ») and the things said most (« vehicle ») make the topic; a picture of a common word must name one of them (« vehicle » → a SpaceX vehicle, never any car), and a picture that does is preferred. The host's name (« Hey, Kristen, », « Kristen Fisher with… ») gets no picture, nor do idioms and generic words (« long road », « humble opinion », « short weeks », « Los Angeles area » → « Angeles », « public-private partnership »); a full name is never split into a first name alone.
- **Clean-up of a full edit** (profile `long`, `montage.cleanup`): a breakdown of the recording (« can you hear me? », « mic check », « testing », « louder ») is cut whole with the talk around it; the opening skips the small talk (greetings, thanks, « how are you ») up to the first line that hooks; the end lands on the last line that concludes when only weaker talk follows it. Each cut is logged (`editorial.cleanup`); the joins are plain cuts, without the section-change sound.
- **Cold open** (profile `long`, videos of 60 s and more): the edit opens on its strongest line (exclamation, emphasis, a figure, 5–16 words, never a question or talk about the recording), taken from past the first 20 s, then a glitch takes it back to the start, where the line is heard again in its place. Below a score of 7/10 there is no cold open.
- **« A vs B » screens** (graphic type `versus`, profiles `short` and `long`): when the speaker sets two things against each other (« not faster cars. They're boats », « X instead of Y », « X vs Y », and the French « pas X, c'est Y », « X plutôt que Y »), the first side slides in on its word, the second on its own with a « VS » badge, then the side the speaker settles on lights up in the accent colour while the other is struck through; a whoosh for each half. Side by side in a wide frame, stacked in a vertical one.
- **Pictures of what is said**: the concrete keywords of an edit (« space shuttle », « Crew Dragon ») get a free picture each (Pexels with `PEXELS_API_KEY`, Wikimedia Commons, Openverse, NASA; public domain, CC0, CC BY only, credits in credits.txt), shown on the word as a full-frame cutaway that slides in or a tilted card that pops, with a whoosh (graphic type `image`, profiles `short` and `long`; `--no-images` to skip). A picture that comes too soon after the previous one is shown a little later instead of dropped; when nothing concrete is said in the first seconds, the main subject is shown under the hook; cards sit under the captions in a vertical frame (to the right in a wide one) so they never hide the face.
- **Editorial quality rules** (half of the /100 score): a new picture at regular intervals, illustrations per minute, an ending on the payoff, a strong opening line, no talk about the recording. The report also gives `technicalScore` and `editorialScore`; `--min-technical` gates on the technical one.
- **Shorts end on their payoff**: the offline planner never ends a Short on a question, an interjection or a sentence cut mid-thought, never keeps talk about the recording (« can you hear me? »), and prefers endings that land; greetings no longer count as hooks.
- **Motion graphics track** (`graphics` in the EDL): a number that counts up and lands in the accent colour, a word that pops, text that slides in, a hand-drawn arrow and circle, a call-to-action button. Drawn by the compositor under the captions; the new `graphics` pass puts a counter on every number said with weight (amount, percentage, 10 and up), with a sound effect when it lands (profiles `short` and `long`).
- **212 shader transitions** (gl-transitions collection, ported from the Python line): presets `gl-*@1`, rendered by headless-gl in the compositor (each picture composed alone, then mixed). `cutkiller transitions [word]` lists them; `doctor` checks OpenGL. Without an OpenGL context (Linux server without `xvfb-run`) they fall back to a cross-dissolve, with a warning.
- **Consolidation**: `main` now holds the whole product (base: the TypeScript line); the older branches are listed in `MEMOIRE.md` with what was ported and what is still to port.
- **Recorded sound effects from Freesound**: `cutkiller sfx "<query>"` and the MCP tool `find_sound` (CC0 / CC BY only, credit in credits.txt; `FREESOUND_API_KEY`). Ported from the Python line.
- **Jamendo music** searched before Openverse when `JAMENDO_CLIENT_ID` is set (CC BY and public domain only); **Pixabay B-roll** between Pexels and Wikimedia Commons with `PIXABAY_API_KEY`.
- **API keys in a `.env` file** read at every run (`./.env`, then `%APPDATA%\cutkiller\.env` or `~/.config/cutkiller/.env`); `doctor` lists the keys found, never their values.
- **`install.ps1`**: Windows installer (Node 22, FFmpeg, uv via winget; dependencies; key file; doctor).
- `MEMOIRE.md` + `CLAUDE.md`: the short project memory read at the start of every session; `docs/review/`: video review grid and corrections log.

### Security
Audit of the whole code for a shared-service use ([report](docs/security/AUDIT-2026-11-20.md), [SECURITY.md](SECURITY.md)):
- **FFmpeg inputs restricted to local files of self-contained media formats**: a `.m3u8` playlist sent as a rush made FFmpeg read another file of the machine into the render (reproduced, now refused; TS and Python tests).
- **`CUTKILLER_WORKSPACE`**: every user path (rushes, EDL sources, outputs, MCP arguments) must stay inside it, `..` and symlinks included. `read_edl` only returns a valid EDL; `write_edl` only writes `.json`.
- **Studio**: session key in the printed link (HttpOnly SameSite cookie), Host and Origin checks, JSON-only render API, 413 over 1 MB. Blocks CSRF and DNS rebinding.
- **EDL limits** (4096 px, 120 fps, 400 Mbps, 4 h, bounded collections) and a 100 MB cap on music downloads.
- **Downloads**: https and public addresses only, each redirect re-checked, FFmpeg limited to https for remote media.
- **Dependencies**: zod 4.6.6 (HIGH advisory); Python index restricted to torch, which brought urllib3 1.26 → 2.8, requests 2.28 → 2.34, certifi, idna, filelock, setuptools up to date; `pnpm audit` and `pip-audit` in CI.
- **Docker image runs as an unprivileged user** (uid 10001); run it with `-u "$(id -u):$(id -g)"`.

### Changed
- **Transcription 2.9× faster** (60 s of speech: 73 s → 25 s on 4 CPU threads, same 146 words): the second, local Whisper pass that looked for hidden hesitations is now opt-in (`CUTKILLER_FILLER_RESCAN=1`). On 240 s of real interviews it found none the first pass had missed and took 60–70 % of the transcription time; the quality check, which re-transcribes the render, gets the same saving.

- **Final renders 21 % faster** (54 s Short: 155 s → 122 s): delivery encodes use x264 `faster` instead of `medium`. At the delivery bitrate they measured the same: PSNR 37.04 vs 37.01 dB and SSIM 0.896 vs 0.893 on dense film grain (the hardest case), transparent on screen text, -0.9 dB at 54 dB on a soft interview. `veryfast` was rejected (-0.9 dB on grain). The upscale sharpening was kept: it multiplies fine detail by 5.4 (Laplacian variance), a visible effect, though it costs most of the decoding time.

### Fixed
- Third-party requests (music, SFX, B-roll searches and downloads) give up after 30 s without an answer: `auto --music` could hang forever.
- Docker image: the virtual display is started by `docker/with-display.sh`; `xvfb-run` as the container's PID 1 never returned.
- Shader sources are sent to OpenGL as ASCII: a multi-byte character in a comment made `ArrowWipe` fail to compile on CI.
- **Test fixtures corrupted by parallel workers**: two test files generating the same talking head at once left an AAC track that decoded for 9.5 of its 14.6 s; generation now runs under a cross-process lock.
- **Invalid EDL on some rushes**: clip points rounded to the µs could overlap the next clip by a frame (crashed the cut pass on a Dutch reading).
- **Greek never force-aligned** (upper-case Greek aligner vocabulary), and `captions.sync` no longer passes when under half the words are measured.
- **Aligner windows** end in a pause and stay ordered; their padding no longer reaches the neighbouring words of a render (captions 9.8 and 17 frames early in Portuguese).
- **Word cut off by the recording** detected behind codec padding and inside a stop (« es|curo »).
- **Words outside the aligner's vocabulary** (« 割 ») no longer open a shot on half a second of silence.
- **Last caption** cut short by the end of the edit joins the previous screen.
- Help and MCP text give the real rule count (30).
- **Roman numerals aligned** (« Kapitel II », « Louis XIV », « World War II »): spelled out in the spoken language before forced alignment, like digits. On a German audiobook « II. » was highlighted 12.7 frames early; now in sync.
- **Speech models downloaded twice** (3.6 GB lost): depending on which analysis ran first in the worker, the aligner went to `~/.cache/huggingface` or to `~/.cache/cutkiller/hf`. The cache is now fixed when the worker starts: `~/.cache/cutkiller/hf` (or `HF_HOME`). A copy left in `~/.cache/huggingface` by an earlier version can be deleted.
- **A word cut off by the recording itself is no longer kept**: the voice analysis measures the first and last 30 ms of each rush; when they are within 15 dB of the speech level, the word touching that edge was cut mid-way by the recording and is dropped (`montage.whole-words` flags it if kept). On the 60 s interview the edit no longer ends on a truncated « pour… »; the 180 s one, whose last word fades out 22 dB, is untouched.
- Captions and the margin checks now follow the sound, not the picture: a J/L cut written by hand in the EDL put the words under the neighbouring shot at the wrong time.
- **`render` then `check` reported false caption-sync errors** (99.3 % → 92.4 % on the same video): `render` only kept the dialogue stem with `--keep-stems`, so the check aligned words on the mix with music. Stems are now always kept, and `check` warns when it has to measure on the mix.
- **Shorts and cut-downs no longer end on the first syllable of the next sentence**: the air kept after a selection (350 ms) now stops before the next word. Two of three real Shorts ended on a clipped « entre » / « mais » captioned for 1–2 frames.
- **No more flash captions in fast speech**: a screen that would stay up less than `captions.minDurationMs` joins its neighbour, or the two are split again into readable screens (« OUI » · « ON VA VOIR » → « OUI ON » · « VA VOIR »), never across the end of a sentence.
- Windows: Studio served every file as 404 (path check with `/`); the OTIO test expected POSIX file URLs.

### Added
- **Two more quality rules (39)**: `audio.dropouts` (no digital silence inside the sound) and `audio.loudness-range` (LRA ≤ 10 LU, 15 for cinematic profiles). A caption reading-speed rule was measured and dropped: real read speech reaches 22.9 characters per second, so it would judge the speaker, not the edit.
- **Four more quality rules (37)**: `audio.channel-balance` (no voice from one side only), `audio.clipping`, `audio.export-format` (AAC, 44.1/48 kHz, ≥ 128 kb/s), `image.interlace` (progressive picture; caption text is masked, Cyrillic strokes fooled the detector). Calibrated, no false alarm on the 10 language renders.
- **Three new quality rules (33)**: `image.flashes` (no more than 3 flashes per second, WCAG 2.3.1), `audio.phase` (the mix does not cancel on a mono speaker), `montage.tail` (no dead air after the last word). Each is calibrated with an injected defect and a valid witness; weights rebalanced, still 20 points per category.
- **Spanish, German and Italian validated on real speech** (LibriVox, 60 s each, language detected automatically): 99.9/100 each, caption sync median 0.2 frame, p95 ≤ 0.8 frame, no hesitation left.
- **Dialogue balanced across rushes** (`profile.audio.dialogueBalance`, on by default): each rush's clips get the gain that brings its speech level (measured in analysis, loud speech within the voice activity) to the median of the rushes, up to ±12 dB, manual gains untouched. **QA rule `audio.dialogue-balance`** (30 rules): speech levels of the rushes within 3 dB on the rendered dialogue. Measured with a second mic 9 dB quieter: spread 7.6 dB without balancing (rule fails).
- **QA rule `montage.whole-words`** (29 rules): no audio edit (start, end, cut) inside a word of the rush, ±20 ms, read from the transcript — a voice detector on the render misses a 2-frame syllable. It fails the two earlier Shorts that ended on a clipped « Entre » / « Mais » and passes every current edit.
- **QA rule `montage.hook`** (28 rules): the voice must be heard within the profile's first seconds (Short 1 s, long 2.5 s, cinematic 5 s), measured by voice activity on the rendered dialogue. Real edits: first word at 0.13–0.19 s. Calibration: 1.5 s of silent intro is detected.
- **L-cuts at changes of rush** (`montage.sourceChangeLCutFrames`, 6 frames by default): the next rush's picture comes in before its sound, over the end of the previous line, the classic editor's transition. The sound is unchanged sample for sample (only the picture cut moves). Never on a jump cut (lips would be out of sync), never when the edit is cut to music, only where the next rush shows no speech in those frames. On a real two-rush interview: 1 L-cut, rule `montage.jl-cuts` evaluated for the first time (100 %), score 97.3/100.
- **QA rule `captions.reading-time`** (27 rules): each caption stays on screen at least the profile's minimum (±1 frame). It fails on the earlier Shorts (screens of 1–7 frames), passes on long-form edits.
- **`tutorial` profile with screen zoom**: on screen recordings, a new `activity` analyzer finds where the picture changes and the camera pushes in on it (1.6×, eased 0.6 s moves, framing held ≥ 2 s, confirmed targets only), pulls back on a change of window, never leaves the picture. QA 100/100 on a synthetic screen recording.
- Silent renders: loudness is reported as not evaluated instead of failing at -70 LUFS; every "not evaluated" note is translated.
- **`--broll-search "<query>"`**: free cutaways downloaded as 8 s excerpts (Pexels with `PEXELS_API_KEY`, else Wikimedia Commons, public domain / CC0 / CC BY only; CC BY-SA never by default since it would relicense the edit), credits in `credits.txt`.
- **Persistent analysis worker**: one Python process serves every task of a run, models stay loaded (`CUTKILLER_WORKER_MODE=oneshot` for the old behaviour); cached models load without contacting the Hub (9.2 s → 7.7 s per cold load). Quality check of a 54 s Short: 96.5 s → 89.5 s (-7 %).
- **`cutkiller studio`**: a local web page to edit by transcript — untick sentences, render, watch the result with its quality score and failed rules (no dependency, works on phones).
- **16 languages** with word alignment and hesitation removal (was 7): Polish, Russian, Arabic, Chinese, Japanese, Finnish, Greek, Hungarian and Persian added.
- **Riser → impact on changes of section**: two synthesized SFX (`riser@1`, `impact-boom@1`) land on the first cut of each editorial selection after the first (`profile.audio.sfx.sectionChange`, on in `short` and `long`); QA checks them against the cut (`syncTo: cut:<clip>`).
- **`--target <seconds>`** on `auto` / `plan`: a cut-down of a long video to its strongest sentences, strongest hook first (`--ai`: chosen by Claude).
- **Dialogue cleanup** before compression (`profile.audio.voiceCleanup`): 80 Hz high-pass on by default; adaptive denoising opt-in (`denoiseDb: 10`). Measured on speech with -40 dBFS pink noise: noise in the pauses -6.1 dB, voice -0.13 dB. Denoising is off by default because it softens word attacks: caption sync measured on clean speech moved from a 0.2 to a 0.75 frame median (p95 1.2 frames, over the 1-frame threshold).
- **`cutkiller shorts`** (and MCP `make_shorts`): one long recording → N Shorts that open on their strongest line, each edited, rendered, scored and ranked in `shorts.md`. Offline editorial planner by default; `--ai` lets Claude choose the clips (structured output, server-side fallbacks, offline fallback when unavailable).
- **Stage timings** (`ℹ [timing]`) for analysis workers, planning, render and QA, to measure where the time goes (`CUTKILLER_TIMINGS=0` hides them).
- **Multilingual editing**: spoken language detected per rush; hesitation lists, forced aligner and number spelling for English, French, Spanish, German, Italian, Portuguese and Dutch; `--lang` to force it.
- **Docker image** `ghcr.io/baldw1n69/cutkiller`: FFmpeg 6.1, Node, Python workers in one command.
- **`cutkiller doctor`**: checks FFmpeg, workers, canvas, models, GPU and memory, with the fix for each problem.
- **MCP server** (`cutkiller mcp`): auto_edit, plan_edit, read_edl, write_edl, render_edl, quality_check, export_timeline, list_styles, doctor.
- **Export to pro editors** (`cutkiller export`): OpenTimelineIO (`.otio`) and Final Cut Pro 7 XML (`.xml`) for DaVinci Resolve, Premiere Pro and Final Cut.
- **Claude Code plugin**: `video-editing` skill (edit → read the report → fix → render loop) and MCP configuration.
- **English messages and reports by default** (`CUTKILLER_LANG=fr` for French): CLI help, pipeline logs, edit notes, the 26 rule titles and thresholds, every QA and EDL validation message.
- **Documentation site** (GitHub Pages, MkDocs): getting started, AI agents, export, a quality-rule reference generated from code (`pnpm run docs:rules`, checked in CI).
- English README with a before/after demo; contributing guide, code of conduct, security policy, issue and PR templates.

### Changed
- Repository consolidated on the TypeScript + Python pipeline (formerly branch `lucid-knuth`), licensed Apache-2.0.

## [0.8.0] — 2026-11-18
Phases 0–8 of the original pipeline: EDL v1, cut/zoom cuts/beats, motion, karaoke captions, audio (-14 LUFS, ducking, SFX), 9:16 face tracking and skin matching, calibrated 26-rule QA, cinematic profiles, B-roll and looks. See `docs/phases/`.
