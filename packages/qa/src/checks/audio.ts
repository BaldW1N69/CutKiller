import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { runWorker } from "@cutkiller/analyze";
import { envelopePeak } from "@cutkiller/audio";
import {
  counterLandS,
  type Edl,
  framesToSeconds,
  mainAudioSpans,
  peakFrame,
  type StyleProfile,
  tr,
  type VoiceActivity,
} from "@cutkiller/core";
import { decodeMono, decodeStereo, ffprobe, measureLoudness, readWavF32 } from "@cutkiller/media";
import { type CheckResult, graded, notEvaluated, type Violation } from "../report";

const RATE = 48_000;

/** Audio edit points of the timeline, in output frames: dialogue edits and music/SFX edits. */
export function audioEditFrames(edl: Edl): { dialogue: number[]; other: number[] } {
  const fps = edl.output.fps;
  const dialogue = mainAudioSpans(edl)
    .filter((s) => s.cutAtStart && s.startFrame > 0)
    .map((s) => s.startFrame);
  const frames: number[] = [];
  for (const track of edl.audio) {
    for (const c of track.clips) {
      frames.push(c.at, c.at + Math.round((c.out - c.in) * fps));
    }
  }
  return {
    dialogue: [...new Set(dialogue)].sort((a, b) => a - b),
    other: [...new Set(frames)].filter((f) => f > 0).sort((a, b) => a - b),
  };
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] as number;
}

/**
 * Click detector: a click is a sample-to-sample jump at the edit point that stands
 * far above the local signal's own slope. Smooth micro-fades keep the jump inside
 * the natural range of the surrounding waveform.
 */
export function clickScore(samples: Float32Array, at: number): { jump: number; baseline: number } {
  const ms = RATE / 1000;
  const slope = (a: number, b: number) => {
    const out: number[] = [];
    for (let i = Math.max(1, Math.round(a)); i < Math.min(samples.length, Math.round(b)); i++)
      out.push(Math.abs((samples[i] as number) - (samples[i - 1] as number)));
    return out;
  };
  const jump = Math.max(0, ...slope(at - 3 * ms, at + 3 * ms));
  const around = [...slope(at - 60 * ms, at - 10 * ms), ...slope(at + 10 * ms, at + 60 * ms)];
  return { jump, baseline: percentile(around, 0.99) };
}

export async function checkCutClicks(video: string, edl: Edl, profile: StyleProfile): Promise<CheckResult> {
  const { dialogue, other } = audioEditFrames(edl);
  const edits = [...dialogue, ...other];
  if (edits.length === 0) return notEvaluated("audio.cut-clicks", tr("no audio edit", "aucune coupe audio"));
  const [minFade, maxFade] = profile.audio.cutFadeMs;
  const violations: Violation[] = [];
  const fade = edl.output.audio.cutFadeMs;
  if (fade < minFade || fade > maxFade)
    violations.push({
      message: tr(
        `cut fades of ${fade} ms (expected ${minFade}–${maxFade} ms)`,
        `fondus de coupe de ${fade} ms (attendu ${minFade}–${maxFade} ms)`,
      ),
    });
  // Dialogue edits are judged on the dialogue stem when it exists: on the mix, a
  // music hit that a beat-snapped cut lands on would read as a click.
  const voice = `${video}.voice.wav`;
  const voiceSamples = existsSync(voice) ? await decodeMono(voice) : undefined;
  const mixSamples = await decodeMono(video);
  let clicks = 0;
  for (const frame of edits) {
    const samples = voiceSamples && dialogue.includes(frame) ? voiceSamples : mixSamples;
    const at = framesToSeconds(frame, edl.output.fps) * RATE;
    const { jump, baseline } = clickScore(samples, at);
    if (jump > 3 * baseline + 0.02) {
      clicks++;
      violations.push({ message: `clic (saut ${jump.toFixed(3)} vs ${baseline.toFixed(3)})`, frame });
    }
  }
  return graded("audio.cut-clicks", edits.length, violations, {
    edits: edits.length,
    clicks,
    cutFadeMs: fade,
  });
}

/** Integrated loudness and true peak of the delivered file (EBU R128, after encoding). */
export async function checkLoudness(video: string, profile: StyleProfile): Promise<CheckResult> {
  const a = profile.audio;
  const l = await measureLoudness(video);
  // FFmpeg reports pure silence as -70 LUFS: no sound to measure, not a loudness fault.
  if (!Number.isFinite(l.integrated) || l.integrated <= -69.5)
    return notEvaluated("audio.loudness", tr("silent audio track", "piste audio silencieuse"));
  const violations: Violation[] = [];
  if (Math.abs(l.integrated - a.integratedLufs) > a.lufsTolerance + 1e-9)
    violations.push({
      message: tr(
        `${l.integrated.toFixed(1)} LUFS (target ${a.integratedLufs} ±${a.lufsTolerance})`,
        `${l.integrated.toFixed(1)} LUFS (cible ${a.integratedLufs} ±${a.lufsTolerance})`,
      ),
    });
  if (l.truePeak > a.truePeakDbtp + 1e-9)
    violations.push({ message: `true peak ${l.truePeak.toFixed(1)} dBTP (max ${a.truePeakDbtp})` });
  return graded("audio.loudness", 2, violations, {
    lufs: l.integrated,
    truePeakDbtp: l.truePeak,
    lra: l.range,
  });
}

/** Short-term level (dBFS) of a stereo float stem, per window. */
function levels(samples: Float32Array, rate: number, windowS: number): Float64Array {
  const win = Math.round(windowS * rate);
  const n = Math.floor(samples.length / 2 / win);
  const out = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    let acc = 0;
    for (let i = k * win; i < (k + 1) * win; i++) {
      const l = samples[i * 2] as number;
      const r = samples[i * 2 + 1] as number;
      acc += (l * l + r * r) / 2;
    }
    out[k] = 10 * Math.log10(acc / win + 1e-20);
  }
  return out;
}

/** Below this the dry music is too quiet for its gain to be measured. */
const AUDIBLE_DB = -55;
/** Steepest gain change allowed between two 10 ms windows (a 15 dB duck in 80 ms ≈ 3 dB/10 ms). */
const MAX_SLOPE_DB = 4;

/**
 * Ducking: wherever the dialogue speaks (independent VAD on the dialogue stem),
 * the music must play 12–18 dB under its own level (rendered music stem vs the
 * same music without ducking), and the gain must move smoothly (no step, no
 * up-and-down shorter than 300 ms between two sentences).
 */
export async function checkDucking(
  video: string,
  edl: Edl,
  profile: StyleProfile,
  vadOverride?: VoiceActivity,
): Promise<CheckResult> {
  const hasMusic = edl.audio.some((t) => t.clips.some((c) => c.source !== undefined));
  if (!hasMusic) return notEvaluated("audio.ducking", tr("no music", "pas de musique"));
  const ducked = `${video}.music.wav`;
  const dryPath = `${video}.music-dry.wav`;
  if (!existsSync(ducked) || !existsSync(dryPath))
    return notEvaluated(
      "audio.ducking",
      tr(
        "music stems missing (rendered without --keep-stems)",
        "stems musique absents (rendu sans --keep-stems)",
      ),
    );
  const vad = vadOverride ?? (await runWorker<VoiceActivity>("vad", { path: resolve(`${video}.voice.wav`) }));
  const wet = await readWavF32(ducked);
  const dry = await readWavF32(dryPath);
  const W = 0.01;
  const gw = levels(wet.samples, wet.rate, W);
  const gd = levels(dry.samples, dry.rate, W);
  const gain = (k: number) =>
    (gd[k] as number) > AUDIBLE_DB ? (gw[k] as number) - (gd[k] as number) : Number.NaN;
  const [lo, hi] = profile.audio.duckingDb;
  const fps = edl.output.fps;
  const violations: Violation[] = [];
  let items = 0;
  const depths: number[] = [];
  for (const s of vad.speech) {
    if (s.end - s.start < 0.4) continue;
    const g: number[] = [];
    for (let k = Math.ceil((s.start + 0.05) / W); k < Math.floor((s.end - 0.05) / W); k++) {
      const v = gain(k);
      if (Number.isFinite(v)) g.push(v);
    }
    if (g.length < 10) continue;
    items++;
    g.sort((a, b) => a - b);
    const depth = g[Math.floor(g.length / 2)] as number;
    depths.push(depth);
    if (depth < lo - 0.5 || depth > hi + 0.5)
      violations.push({
        message: tr(
          `music at ${depth.toFixed(1)} dB under speech (expected ${lo}–${hi} dB)`,
          `musique à ${depth.toFixed(1)} dB sous la parole (attendu ${lo}–${hi} dB)`,
        ),
        frame: Math.round(s.start * fps),
      });
  }
  // Smoothness: no gain step, no short release-attack cycle.
  items++;
  let steep = 0;
  let worst = 0;
  for (let k = 1; k < gw.length; k++) {
    const d = Math.abs(gain(k) - gain(k - 1));
    if (Number.isFinite(d) && d > MAX_SLOPE_DB) {
      steep++;
      worst = Math.max(worst, d);
    }
  }
  if (steep > 0)
    violations.push({
      message: tr(
        `${steep} abrupt gain change(s) (up to ${worst.toFixed(1)} dB in 10 ms)`,
        `${steep} variation(s) brusque(s) du gain (jusqu'à ${worst.toFixed(1)} dB en 10 ms)`,
      ),
    });
  const up = (k: number) => gain(k) > lo / 3;
  let pumps = 0;
  let k = 0;
  while (k < gw.length) {
    if (!(up(k) && k > 0 && !up(k - 1))) {
      k++;
      continue;
    }
    let j = k;
    while (j < gw.length && up(j)) j++;
    if (j < gw.length && (j - k) * W < 0.3) pumps++;
    k = j;
  }
  if (pumps > 0)
    violations.push({
      message: tr(
        `${pumps} music swell(s) shorter than 300 ms (pumping)`,
        `${pumps} remontée(s) de la musique de moins de 300 ms (pompage)`,
      ),
    });
  if (items === 1 && depths.length === 0)
    return notEvaluated("audio.ducking", tr("no speech under the music", "aucune parole sous la musique"));
  depths.sort((a, b) => a - b);
  return graded("audio.ducking", items, violations, {
    speech: depths.length,
    medianDepthDb: depths.length
      ? Math.round((depths[Math.floor(depths.length / 2)] as number) * 10) / 10
      : null,
    steepSteps: steep,
    pumps,
  });
}

/**
 * Sound effects: each effect's loudest instant, measured on the rendered effects
 * stem, must fall within ±1 frame of the visual event it is synced to (the cut
 * of its transition, the start of its punch-in).
 */
export async function checkSfxSync(video: string, edl: Edl, profile: StyleProfile): Promise<CheckResult> {
  const fps = edl.output.fps;
  const clips = edl.audio.flatMap((t) => t.clips.filter((c) => c.asset !== undefined && c.syncTo));
  if (clips.length === 0) return notEvaluated("audio.sfx-sync", tr("no sound effect", "aucun effet sonore"));
  const path = `${video}.sfx.wav`;
  if (!existsSync(path))
    return notEvaluated(
      "audio.sfx-sync",
      tr(
        "SFX stem missing (rendered without --keep-stems)",
        "stem des effets absent (rendu sans --keep-stems)",
      ),
    );
  const { samples, rate } = await readWavF32(path);
  const tol = profile.audio.sfxToleranceFrames;
  const violations: Violation[] = [];
  const errors: number[] = [];
  /** Frame a clip's impact is heard on, on the effects stem. */
  const hitOf = (c: (typeof clips)[number]) => {
    const from = Math.round(framesToSeconds(c.at, fps) * rate);
    const to = Math.min(samples.length / 2, from + Math.round((c.out - c.in) * rate));
    return ((from + envelopePeak(samples.subarray(from * 2, to * 2), rate)) / rate) * fps;
  };
  const hits = new Map(clips.map((c) => [c, hitOf(c)]));
  for (const c of clips) {
    const [kind, id] = (c.syncTo as string).split(/:(.*)/s);
    let expected: number | undefined;
    let strong: number | undefined;
    if (kind === "transition") expected = edl.transitions.find((t) => t.id === id)?.atFrame;
    else if (kind === "keyframes") expected = edl.keyframes.find((k) => k.target === id)?.keys[0]?.frame;
    else if (kind === "cut") expected = edl.video.flatMap((t) => t.clips).find((v) => v.id === id)?.at;
    else if (kind === "graphic") {
      // Same moment as the audio pass: a counter's landing, any other graphic's entry.
      // An animation also sounds on its strong moment: the one this clip was placed for.
      // « id#right »: the second half of an « A vs B » screen, on its word.
      const [gid, part] = (id ?? "").split("#");
      const g = edl.graphics.find((x) => x.id === gid);
      if (g && part === "right") expected = g.type === "versus" ? g.rightFrame : undefined;
      else if (g?.type === "motion") {
        expected = g.fromFrame;
        strong = peakFrame(g);
      } else if (g)
        expected =
          g.type === "counter"
            ? g.fromFrame +
              Math.round(counterLandS((g.toFrame - g.fromFrame) / edl.output.fps) * edl.output.fps)
            : g.fromFrame;
    }
    if (expected === undefined) {
      violations.push({
        message: tr(
          `${c.id}: event « ${c.syncTo} » not found`,
          `${c.id} : événement « ${c.syncTo} » introuvable`,
        ),
        frame: c.at,
      });
      continue;
    }
    const hit = hits.get(c) as number;
    if (strong !== undefined) {
      // Of an animation's two clips the earlier one is its entry, the later one its strong
      // moment; a single one may be either.
      const [first, second] = clips
        .filter((x) => x.syncTo === c.syncTo)
        .sort((a, b) => (hits.get(a) as number) - (hits.get(b) as number));
      const later = second ? c !== first : Math.abs(hit - strong) < Math.abs(hit - expected);
      if (later) expected = strong;
    }
    const err = hit - expected;
    errors.push(Math.abs(err));
    if (Math.abs(err) > tol + 1e-9)
      violations.push({
        message: tr(
          `${c.id} (${c.asset}): impact at ${err > 0 ? "+" : ""}${err.toFixed(1)} frame(s) from ${c.syncTo}`,
          `${c.id} (${c.asset}) : impact à ${err > 0 ? "+" : ""}${err.toFixed(1)} frame(s) de ${c.syncTo}`,
        ),
        frame: expected,
      });
  }
  return graded("audio.sfx-sync", clips.length, violations, {
    sfx: clips.length,
    maxErrorFrames: errors.length ? Math.round(Math.max(...errors) * 100) / 100 : null,
  });
}

/**
 * Dialogue balance: on the rendered dialogue, each rush's speech plays at a
 * similar level (loud speech: 90th percentile of 10 ms frames above the noise,
 * per rush), within the profile's spread. A second camera's mic left 8 dB under
 * the first sounds like a cut to another room.
 */
export async function checkDialogueBalance(
  video: string,
  edl: Edl,
  profile: StyleProfile,
): Promise<CheckResult> {
  const fps = edl.output.fps;
  const spans = mainAudioSpans(edl);
  const sources = new Set(spans.map((s) => s.clip.source));
  if (sources.size < 2) return notEvaluated("audio.dialogue-balance", tr("a single rush", "un seul rush"));
  const voice = existsSync(`${video}.voice.wav`) ? `${video}.voice.wav` : video;
  const rate = 16_000;
  const samples = await decodeMono(voice, rate);
  const hop = rate / 100;
  const frames = Math.floor(samples.length / hop);
  const db = new Float64Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) sum += (samples[i] as number) ** 2;
    db[f] = 10 * Math.log10(sum / hop + 1e-12);
  }
  const floor = [...db].sort((a, b) => a - b)[Math.floor(frames * 0.1)] ?? -120;
  const bySource = new Map<string, number[]>();
  for (const span of spans) {
    const from = Math.floor(framesToSeconds(span.startFrame, fps) * 100);
    const to = Math.min(frames, Math.floor(framesToSeconds(span.endFrame, fps) * 100));
    const list = bySource.get(span.clip.source) ?? [];
    for (let f = from; f < to; f++) if ((db[f] as number) > floor + 15) list.push(db[f] as number);
    bySource.set(span.clip.source, list);
  }
  const levels = new Map<string, number>();
  for (const [source, list] of bySource)
    if (list.length >= 100)
      levels.set(source, [...list].sort((a, b) => a - b)[Math.floor(list.length * 0.9)] as number);
  if (levels.size < 2)
    return notEvaluated("audio.dialogue-balance", tr("speech from a single rush", "parole d'un seul rush"));
  const values = [...levels.values()];
  const spread = Math.max(...values) - Math.min(...values);
  const max = profile.audio.dialogueBalance.maxSpreadDb;
  const measured = Object.fromEntries([...levels].map(([s, v]) => [s, Math.round(v * 10) / 10]));
  return graded(
    "audio.dialogue-balance",
    1,
    spread > max
      ? [
          {
            message: tr(
              `speech levels of the rushes ${spread.toFixed(1)} dB apart (max ${max} dB)`,
              `niveaux de parole des rushes écartés de ${spread.toFixed(1)} dB (max ${max} dB)`,
            ),
          },
        ]
      : [],
    { spreadDb: Math.round(spread * 10) / 10, ...measured },
  );
}

/** Under this L/R correlation, a window is in anti-phase: the voice cancels when played in mono. */
export const ANTIPHASE_CORRELATION = -0.2;
const PHASE_WINDOW_S = 0.5;
/** Windows quieter than this (dBFS) are not judged: nothing to cancel. */
const PHASE_MIN_DB = -45;

/**
 * L/R correlation of each window of interleaved stereo samples loud enough to
 * judge (null otherwise). +1: same signal on both sides (a centred voice);
 * 0: unrelated; -1: one side inverted, silent once summed to mono (a phone, a
 * smart speaker, a mono Bluetooth earbud).
 */
export function phaseCorrelations(stereo: Float32Array, rate: number): (number | null)[] {
  const win = Math.round(PHASE_WINDOW_S * rate);
  const out: (number | null)[] = [];
  for (let start = 0; start + win <= stereo.length / 2; start += win) {
    let ll = 0;
    let rr = 0;
    let lr = 0;
    for (let i = start; i < start + win; i++) {
      const l = stereo[2 * i] as number;
      const r = stereo[2 * i + 1] as number;
      ll += l * l;
      rr += r * r;
      lr += l * r;
    }
    const db = 10 * Math.log10((ll + rr) / (2 * win) + 1e-12);
    out.push(db < PHASE_MIN_DB ? null : lr / Math.sqrt(ll * rr + 1e-24));
  }
  return out;
}

/** The mix survives a mono speaker: no stretch where left and right cancel. */
export async function checkPhase(video: string, fps: number): Promise<CheckResult> {
  const rate = 16_000;
  const corr = phaseCorrelations(await decodeStereo(video, rate), rate);
  const judged = corr.filter((c): c is number => c !== null);
  if (judged.length === 0)
    return notEvaluated("audio.phase", tr("silent audio track", "piste audio silencieuse"));
  const violations: Violation[] = [];
  let runStart = -1;
  corr.forEach((c, k) => {
    const bad = c !== null && c < ANTIPHASE_CORRELATION;
    if (bad && runStart < 0) runStart = k;
    if ((!bad || k === corr.length - 1) && runStart >= 0) {
      const end = bad ? k + 1 : k;
      violations.push({
        message: tr(
          `left and right in anti-phase for ${((end - runStart) * PHASE_WINDOW_S).toFixed(1)} s: the sound cancels in mono`,
          `gauche et droite en opposition de phase pendant ${((end - runStart) * PHASE_WINDOW_S).toFixed(1)} s : le son s'annule en mono`,
        ),
        frame: Math.round(runStart * PHASE_WINDOW_S * fps),
      });
      runStart = -1;
    }
  });
  const sorted = [...judged].sort((a, b) => a - b);
  const bad = judged.filter((c) => c < ANTIPHASE_CORRELATION).length;
  const result = graded("audio.phase", judged.length, violations, {
    windows: judged.length,
    minCorrelation: Math.round((sorted[0] as number) * 100) / 100,
    medianCorrelation: Math.round((sorted[Math.floor(sorted.length / 2)] as number) * 100) / 100,
    antiphaseWindows: bad,
  });
  // Scored on the share of sound that cancels, not on the number of stretches:
  // a mix inverted from start to end is one stretch, and fully broken.
  return { ...result, score: (judged.length - bad) / judged.length };
}

/** Over this level difference (dB) between left and right, the voice comes from one side. */
export const MAX_CHANNEL_IMBALANCE_DB = 3;

/**
 * Left and right levels (dB) over the windows loud enough to judge, and their
 * difference. A lavalier recorded on one channel only plays in one ear.
 */
export function channelLevels(
  stereo: Float32Array,
  rate: number,
): { left: number; right: number } | undefined {
  const win = Math.round(PHASE_WINDOW_S * rate);
  let ll = 0;
  let rr = 0;
  let n = 0;
  for (let start = 0; start + win <= stereo.length / 2; start += win) {
    let wl = 0;
    let wr = 0;
    for (let i = start; i < start + win; i++) {
      wl += (stereo[2 * i] as number) ** 2;
      wr += (stereo[2 * i + 1] as number) ** 2;
    }
    if (10 * Math.log10(Math.max(wl, wr) / win + 1e-12) < PHASE_MIN_DB) continue;
    ll += wl;
    rr += wr;
    n += win;
  }
  if (n === 0) return undefined;
  return { left: 10 * Math.log10(ll / n + 1e-12), right: 10 * Math.log10(rr / n + 1e-12) };
}

/** Both channels carry the sound at the same level (no one-sided voice). */
export async function checkChannelBalance(video: string): Promise<CheckResult> {
  const rate = 16_000;
  const levels = channelLevels(await decodeStereo(video, rate), rate);
  if (!levels)
    return notEvaluated("audio.channel-balance", tr("silent audio track", "piste audio silencieuse"));
  const diff = levels.left - levels.right;
  const round = (v: number) => Math.round(v * 10) / 10;
  return graded(
    "audio.channel-balance",
    1,
    Math.abs(diff) > MAX_CHANNEL_IMBALANCE_DB
      ? [
          {
            message: tr(
              `${diff > 0 ? "left" : "right"} channel ${Math.abs(diff).toFixed(1)} dB louder (max ${MAX_CHANNEL_IMBALANCE_DB} dB)`,
              `canal ${diff > 0 ? "gauche" : "droit"} plus fort de ${Math.abs(diff).toFixed(1)} dB (max ${MAX_CHANNEL_IMBALANCE_DB} dB)`,
            ),
          },
        ]
      : [],
    { leftDb: round(levels.left), rightDb: round(levels.right), differenceDb: round(diff) },
  );
}

/** At or over this magnitude a sample is at full scale. */
const CLIP_LEVEL = 0.999;
/** Consecutive full-scale samples that make a clipped peak (one can be a true peak). */
const CLIP_RUN = 3;

/** Seconds (indices) holding a clipped peak: CLIP_RUN samples in a row at full scale on one channel. */
export function clippedSeconds(stereo: Float32Array, rate: number): number[] {
  const seconds = new Set<number>();
  for (let ch = 0; ch < 2; ch++) {
    let run = 0;
    for (let i = ch; i < stereo.length; i += 2) {
      run = Math.abs(stereo[i] as number) >= CLIP_LEVEL ? run + 1 : 0;
      if (run === CLIP_RUN) seconds.add(Math.floor(i / 2 / rate));
    }
  }
  return [...seconds].sort((a, b) => a - b);
}

/** No clipped peak in the delivered sound. */
export async function checkClipping(video: string, fps: number): Promise<CheckResult> {
  const rate = 48_000;
  const stereo = await decodeStereo(video, rate);
  const total = Math.ceil(stereo.length / 2 / rate);
  if (total === 0) return notEvaluated("audio.clipping", tr("no audio", "pas de son"));
  const clipped = clippedSeconds(stereo, rate);
  return graded(
    "audio.clipping",
    total,
    clipped.map((sec) => ({
      message: tr("clipped peaks (samples at full scale)", "crêtes écrêtées (échantillons à pleine échelle)"),
      frame: Math.round(sec * fps),
    })),
    { seconds: total, clippedSeconds: clipped.length },
  );
}

/** Delivered audio stream: AAC, a platform sample rate, enough bitrate. */
export async function checkAudioFormat(video: string, profile: StyleProfile): Promise<CheckResult> {
  const info = await ffprobe(video);
  const a = info.streams.find((s) => s.codec_type === "audio");
  if (!a) return graded("audio.export-format", 1, [{ message: tr("no audio stream", "aucun flux audio") }]);
  const rate = Number(a.sample_rate ?? 0);
  const kbps = Math.round(Number(a.bit_rate ?? 0) / 1000);
  const { audioSampleRates, minAudioKbps } = profile.export;
  const violations: Violation[] = [];
  if (a.codec_name !== "aac")
    violations.push({
      message: tr(`codec ${a.codec_name} (expected AAC)`, `codec ${a.codec_name} (attendu AAC)`),
    });
  if (!audioSampleRates.includes(rate))
    violations.push({
      message: `${rate} Hz (${tr("expected", "attendu")} ${audioSampleRates.join(" / ")} Hz)`,
    });
  if (kbps > 0 && kbps < minAudioKbps) violations.push({ message: `${kbps} kb/s < ${minAudioKbps} kb/s` });
  return graded("audio.export-format", 3, violations, {
    codec: a.codec_name,
    sampleRate: rate,
    channels: a.channels,
    kbps,
  });
}

/** Loudness range of the delivered sound (EBU R128 LRA): no part much louder or quieter than the rest. */
export async function checkLoudnessRange(video: string, profile: StyleProfile): Promise<CheckResult> {
  const l = await measureLoudness(video);
  if (!Number.isFinite(l.integrated) || l.integrated <= -69.5)
    return notEvaluated("audio.loudness-range", tr("silent audio track", "piste audio silencieuse"));
  const max = profile.audio.maxLoudnessRangeLu;
  return graded(
    "audio.loudness-range",
    1,
    l.range > max + 1e-9
      ? [
          {
            message: tr(
              `loudness range ${l.range.toFixed(1)} LU (max ${max}): parts too quiet or too loud`,
              `plage de loudness ${l.range.toFixed(1)} LU (max ${max}) : passages trop faibles ou trop forts`,
            ),
          },
        ]
      : [],
    { lraLu: l.range, maxLu: max },
  );
}

/** Under this magnitude a sample is digital silence (about -100 dBFS): no room tone is that quiet. */
const DROPOUT_LEVEL = 1e-5;
/** Digital silence longer than this inside the programme is a dropout. */
export const DROPOUT_MIN_S = 0.1;

/**
 * Runs [start, end) in seconds of digital silence longer than DROPOUT_MIN_S
 * between the first and the last sound: the sound went missing (a corrupt
 * stream, a decoder gap), not a pause, which keeps the room's noise.
 */
export function dropouts(mono: Float32Array, rate: number): [number, number][] {
  const loud = (i: number) => Math.abs(mono[i] as number) >= DROPOUT_LEVEL;
  let first = 0;
  while (first < mono.length && !loud(first)) first++;
  let last = mono.length - 1;
  while (last > first && !loud(last)) last--;
  const out: [number, number][] = [];
  let run = -1;
  for (let i = first; i <= last; i++) {
    if (!loud(i)) {
      if (run < 0) run = i;
    } else if (run >= 0) {
      if ((i - run) / rate > DROPOUT_MIN_S) out.push([run / rate, i / rate]);
      run = -1;
    }
  }
  return out;
}

/** No stretch of digital silence inside the delivered sound. */
export async function checkDropouts(video: string, fps: number): Promise<CheckResult> {
  const rate = 48_000;
  const mono = await decodeMono(video, rate);
  if (mono.length === 0) return notEvaluated("audio.dropouts", tr("no audio", "pas de son"));
  const gaps = dropouts(mono, rate);
  const seconds = Math.max(1, Math.ceil(mono.length / rate));
  return graded(
    "audio.dropouts",
    seconds,
    gaps.map(([a, b]) => ({
      message: tr(
        `${Math.round((b - a) * 1000)} ms of digital silence (the sound drops out)`,
        `${Math.round((b - a) * 1000)} ms de silence numérique (le son disparaît)`,
      ),
      frame: Math.round(a * fps),
    })),
    { dropouts: gaps.length, missingS: Math.round(gaps.reduce((n, [a, b]) => n + b - a, 0) * 100) / 100 },
  );
}
