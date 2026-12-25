import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, open, readFile, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  type Activity,
  type Analysis,
  type BeatGrid,
  type Feel,
  type Heard,
  type Prosody,
  type ShotQuality,
  type SubjectAt,
  type Subjects,
  type Transcript,
  tr,
  type VoiceActivity,
} from "@cutkiller/core";
import { confinePath, darkEdge, probeSource } from "@cutkiller/media";
import { runWorker } from "./worker";

export { runWorker, workersDir } from "./worker";

export interface AnalyzeOptions {
  /** Run speech/beat analyzers (off: probe only). */
  deep?: boolean;
  /** Spoken language (ISO 639-1), or "auto" to let Whisper detect it per rush. */
  language?: string;
  whisperModel?: string;
  cacheDir?: string;
  log?: (message: string) => void;
  /** Screen recordings: also locate where the picture changes (screen zoom). */
  screen?: boolean;
  /** Edits cut on music: also rate each instant of the shots, whose speech is not transcribed. */
  shots?: boolean;
  /** Inputs that are B-roll (resolved paths): probed and analysed for faces and colour, never transcribed. */
  broll?: ReadonlySet<string>;
}

/** Bump when an analyzer's output changes, to invalidate cached results. */
const ANALYZER_VERSION = {
  activity: "1",
  transcribe: "14",
  vad: "5",
  beats: "11",
  prosody: "1",
  subjects: "3",
  shots: "2",
  listen: "2",
  feel: "1",
  follow: "2",
  edge: "1",
} as const;

/**
 * Stage 1 of the pipeline. Every input is probed; with `deep`, rushes with speech
 * are transcribed word by word (forced alignment) and run through VAD, and
 * audio-only inputs (music) get a beat grid. Results are cached by content.
 */
export async function analyzeSources(paths: readonly string[], opts: AnalyzeOptions = {}): Promise<Analysis> {
  const analysis: Analysis = { sources: {} };
  const cacheDir = opts.cacheDir ?? resolve(".cache/analysis");
  const model = opts.whisperModel ?? process.env.CUTKILLER_WHISPER_MODEL ?? "large-v3-turbo";
  const language = opts.language ?? process.env.CUTKILLER_LANGUAGE ?? "auto";
  for (const path of paths) {
    const probe = await probeSource(confinePath(path));
    if (opts.broll?.has(resolve(path)) && probe.hasVideo) probe.role = "broll";
    const id = sourceId(path, analysis.sources);
    analysis.sources[id] = probe;
    if (!opts.deep) continue;
    const key = await contentKey(probe.path);
    if (probe.hasVideo) {
      const edge = probe.still
        ? 0
        : await cached<number>(cacheDir, `${key}.edge-${ANALYZER_VERSION.edge}`, () => darkEdge(probe));
      if (edge > 0) probe.darkEdge = edge;
      opts.log?.(tr(`faces and colour of ${id}…`, `visages et couleurs de ${id}…`));
      const subjects = await cached<Subjects>(cacheDir, `${key}.subjects-${ANALYZER_VERSION.subjects}`, () =>
        runWorker("subjects", { path: probe.path }),
      );
      analysis.subjects = { ...analysis.subjects, [id]: subjects };
      if (opts.screen && probe.role !== "broll" && !probe.still) {
        opts.log?.(tr(`screen activity of ${id}…`, `activité à l'écran de ${id}…`));
        const activity = await cached<Activity>(
          cacheDir,
          `${key}.activity-${ANALYZER_VERSION.activity}`,
          () => runWorker("activity", { path: probe.path }),
        );
        analysis.activity = { ...analysis.activity, [id]: activity };
      }
      if (opts.shots) {
        opts.log?.(tr(`quality of the shots of ${id}…`, `qualité des plans de ${id}…`));
        const shots = await cached<ShotQuality>(cacheDir, `${key}.shots-${ANALYZER_VERSION.shots}`, () =>
          runWorker("shots", { path: probe.path }),
        );
        analysis.shots = { ...analysis.shots, [id]: shots };
      }
    }
    if (!probe.hasAudio || probe.role === "broll" || (opts.shots && probe.hasVideo)) continue;
    if (probe.hasVideo && !probe.still) {
      opts.log?.(tr(`transcribing ${id}…`, `transcription de ${id}…`));
      const transcript = await cached<Transcript>(
        cacheDir,
        `${key}.transcribe-${ANALYZER_VERSION.transcribe}-${model}-${language}`,
        () => runWorker("transcribe", { path: probe.path, model, language }),
      );
      const vad = await cached<VoiceActivity>(cacheDir, `${key}.vad-${ANALYZER_VERSION.vad}`, () =>
        runWorker("vad", { path: probe.path }),
      );
      const prosody = await cached<Prosody>(
        cacheDir,
        `${key}.prosody-${ANALYZER_VERSION.prosody}-t${ANALYZER_VERSION.transcribe}-${model}-${language}`,
        () => runWorker("prosody", { path: probe.path, words: transcript.words }),
      );
      analysis.transcripts = { ...analysis.transcripts, [id]: transcript };
      analysis.prosody = { ...analysis.prosody, [id]: prosody };
      analysis.vad = { ...analysis.vad, [id]: vad };
    } else if (!probe.hasVideo) {
      opts.log?.(tr(`beats of ${id}…`, `beats de ${id}…`));
      const beats = await cached<BeatGrid>(cacheDir, `${key}.beats-${ANALYZER_VERSION.beats}`, () =>
        runWorker("beats", { path: probe.path }),
      );
      analysis.beats = { ...analysis.beats, [id]: beats };
    }
  }
  return analysis;
}

/** The song between two of its instants, instrument by instrument. */
export async function listenTo(
  path: string,
  range: { in: number; out: number },
  cacheDir = resolve(".cache/analysis"),
): Promise<Heard> {
  const at = `${Math.round(range.in * 1000)}-${Math.round(range.out * 1000)}`;
  return cached<Heard>(cacheDir, `${await contentKey(path)}.listen-${ANALYZER_VERSION.listen}-${at}`, () =>
    runWorker("listen", { path, start: range.in, end: range.out }),
  );
}

/** What the shots feel like at the instants given, and how much they look like `words`. */
export async function feelOf(
  shots: readonly { path: string; at: readonly number[] }[],
  words: readonly string[] = [],
  cacheDir = resolve(".cache/analysis"),
): Promise<Feel[][]> {
  const keys = await Promise.all(shots.map((s) => contentKey(s.path)));
  const all = createHash("sha256").update(JSON.stringify([keys, shots.map((s) => s.at), words]));
  return cached<Feel[][]>(cacheDir, `${all.digest("hex").slice(0, 32)}.feel-${ANALYZER_VERSION.feel}`, () =>
    runWorker("feel", { shots, words }),
  );
}

/** Where the subject of a shot is, over the stretches given (seconds). */
export async function followIn(
  path: string,
  spans: readonly (readonly [number, number])[],
  /** Pictures looked at a second. */
  fps = 6,
  cacheDir = resolve(".cache/analysis"),
): Promise<SubjectAt[]> {
  const at = createHash("sha256")
    .update(JSON.stringify([spans, fps]))
    .digest("hex")
    .slice(0, 16);
  return cached<SubjectAt[]>(
    cacheDir,
    `${await contentKey(path)}.follow-${ANALYZER_VERSION.follow}-${at}`,
    () => runWorker("follow", { path, spans, fps }),
  );
}

async function cached<T>(dir: string, key: string, compute: () => Promise<T>): Promise<T> {
  const file = join(dir, `${key}.json`);
  if (existsSync(file)) return JSON.parse(await readFile(file, "utf8")) as T;
  const t0 = performance.now();
  const value = await compute();
  if (process.env.CUTKILLER_TIMINGS !== "0")
    console.error(
      `ℹ [timing] ${key.split(".").slice(1).join(".")} ${((performance.now() - t0) / 1000).toFixed(1)} s`,
    );
  await mkdir(dir, { recursive: true });
  await writeFile(file, JSON.stringify(value));
  return value;
}

/** Fast content key: size + SHA-256 of the first and last 4 MB. */
export async function contentKey(path: string): Promise<string> {
  const { size } = await stat(path);
  const handle = await open(path, "r");
  try {
    const hash = createHash("sha256").update(String(size));
    const chunk = Math.min(size, 4 * 1024 * 1024);
    const buf = Buffer.alloc(chunk);
    await handle.read(buf, 0, chunk, 0);
    hash.update(buf);
    await handle.read(buf, 0, chunk, Math.max(0, size - chunk));
    hash.update(buf);
    return hash.digest("hex").slice(0, 24);
  } finally {
    await handle.close();
  }
}

/** Stable, human-readable source id derived from the file name. */
export function sourceId(path: string, taken: Record<string, unknown> = {}): string {
  const base =
    (path.split(/[\\/]/).pop() ?? "src")
      .replace(/\.[^.]+$/, "")
      .replace(/[^A-Za-z0-9_.-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "src";
  let id = base;
  for (let i = 2; id in taken; i++) id = `${base}-${i}`;
  return id;
}
