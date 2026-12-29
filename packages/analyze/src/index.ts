import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import {
  type Activity,
  type Analysis,
  type BeatGrid,
  type Feel,
  type Heard,
  type JoinSeen,
  type Prosody,
  type ShotQuality,
  type SubjectAt,
  type Subjects,
  type Transcript,
  tr,
  type VoiceActivity,
} from "@cutkiller/core";
import { confinePath, contentKey, darkEdge, probeSource } from "@cutkiller/media";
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
  listen: "3",
  clones: "2",
  sky: "2",
  thing: "1",
  parts: "2",
  colour: "1",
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
    let probe = await probeSource(confinePath(path));
    if (probe.hdr && !probe.still) {
      opts.log?.(
        tr(
          `${basename(path)} is HDR: brought to Rec.709 first…`,
          `${basename(path)} est en HDR : ramené en Rec.709 d'abord…`,
        ),
      );
      const { hdr, ...own } = probe;
      const film = await toRec709(probe.path, hdr, resolve(".cache/colour"));
      probe = { ...own, path: film };
    }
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

/** A person multiplied in their own shot: another instant of it for each, one appearing after the other. */
export interface ClonesRequest {
  path: string;
  /** `in`: second of the file each one starts at, on picture `after` of the film (0 for the first). */
  shots: { in: number; after: number }[];
  frames: number;
  fps: number;
}

/**
 * How many people fit in the shot side by side; 0: it is not fit for it. With `film`, the start of a
 * path, their film is made there, once for the same request.
 */
export async function clonesOf(
  request: ClonesRequest,
  film?: string,
  cacheDir = resolve(".cache/analysis"),
): Promise<{ men: number; path?: string }> {
  const { path, ...rest } = request;
  const at = createHash("sha256").update(JSON.stringify(rest)).digest("hex").slice(0, 16);
  const key = `${await contentKey(path)}.clones-${ANALYZER_VERSION.clones}-${at}`;
  if (film === undefined) return cached(cacheDir, key, () => runWorker("clones", { ...request }));
  const out = `${film}-${createHash("sha256").update(key).digest("hex").slice(0, 8)}.mp4`;
  if (existsSync(out)) return { men: request.shots.length, path: out };
  const { men } = await runWorker<{ men: number }>("clones", { ...request, out });
  return men > 0 ? { men, path: out } : { men };
}

/** Another sky behind a take, `states` saying what is seen from which picture on. */
export interface SkyRequest {
  path: string;
  in: number;
  frames: number;
  fps: number;
  sky: { path: string; in: number };
  states: { after: number; show: "own" | "all" | "first" | "sky" }[];
}

/** What a take is worth for it: least and most of the picture its sky takes, unsure edges, people who can come one by one. */
export interface SkyLook {
  cover: number;
  most: number;
  doubt: number;
  people: number;
}

export async function skyLook(
  request: Pick<SkyRequest, "path" | "in" | "frames" | "fps">,
  cacheDir = resolve(".cache/analysis"),
): Promise<SkyLook> {
  const { path, ...rest } = request;
  const at = createHash("sha256").update(JSON.stringify(rest)).digest("hex").slice(0, 16);
  return cached(cacheDir, `${await contentKey(path)}.sky-${ANALYZER_VERSION.sky}-${at}`, () =>
    runWorker<SkyLook>("sky", { ...request }),
  );
}

/** Its film, at `film` followed by a mark of what it shows; made once for the same request. */
export async function skyFilm(request: SkyRequest, film: string): Promise<string> {
  const { path, sky, ...rest } = request;
  const key = JSON.stringify([
    ANALYZER_VERSION.sky,
    await contentKey(path),
    await contentKey(sky.path),
    sky.in,
    rest,
  ]);
  const out = `${film}-${createHash("sha256").update(key).digest("hex").slice(0, 8)}.mp4`;
  if (!existsSync(out)) await runWorker("sky", { ...request, out });
  return out;
}

/** An object of a take laid alone over the shot before (`alone`: from which picture), then the rest of its own picture (`whole`). */
export interface ThingRequest {
  path: string;
  in: number;
  under: { path: string; in: number };
  frames: number;
  fps: number;
  size: [number, number];
  alone: number;
  whole: number;
}

/** The instant, among `at`, an object is the most cleanly cut out on, and what it is worth (0: there is none). */
export async function thingLook(
  request: { path: string; at: number[] },
  cacheDir = resolve(".cache/analysis"),
): Promise<{ in: number; worth: number }> {
  const at = createHash("sha256").update(JSON.stringify(request.at)).digest("hex").slice(0, 16);
  return cached(cacheDir, `${await contentKey(request.path)}.thing-${ANALYZER_VERSION.thing}-${at}`, () =>
    runWorker("thing", { ...request }),
  );
}

/** Its film, at `film` followed by a mark of what it shows; made once for the same request. */
export async function thingFilm(request: ThingRequest, film: string): Promise<string> {
  const { path, under, ...rest } = request;
  const files = [await contentKey(path), await contentKey(under.path), under.in];
  const key = JSON.stringify([ANALYZER_VERSION.thing, ...files, rest]);
  const out = `${film}-${createHash("sha256").update(key).digest("hex").slice(0, 8)}.mp4`;
  if (!existsSync(out)) await runWorker("thing", { ...request, out });
  return out;
}

/** An object of a take, shown by a point of the picture it comes in on (`at`, fractions; `from`, `to`: pictures of the film). */
export interface TakePart {
  at: [number, number];
  from: number;
  to: number;
  /** Where to look for it, when the point is not enough: left, top, right, bottom. */
  box?: [number, number, number, number];
  /** Which reading of the point to take: 0 the smallest thing there, 2 the largest. */
  pick?: number;
  /** White for so many pictures, then its own colours in `fade` more. */
  white?: number;
  fade?: number;
  /** Comes in so many times its size, and settles in its place in `settle` pictures. */
  scale?: number;
  settle?: number;
  /** Its first pose stays where it was, and shows only after `wait` pictures. */
  keep?: boolean;
  wait?: number;
  /** Share of the picture to look at around the point: a small thing is read better from close. */
  near?: number;
}
export interface PartsRequest {
  path: string;
  in: number;
  frames: number;
  fps: number;
  size: [number, number];
  parts: TakePart[];
  /** The shot before, seen until the picture `whole`, with the objects laid on it. */
  under?: { path: string; in: number };
  whole?: number;
  /** Light left around the objects while one is lit. */
  dim?: number;
  /** Where a narrower frame looks, across. */
  centre?: number;
}

/** A take whose objects light up, come in one by one or leave their pose; made once for the same request. */
export async function partsFilm(request: PartsRequest, film: string): Promise<string> {
  const { path, under, ...rest } = request;
  const files = [await contentKey(path), under && (await contentKey(under.path)), under?.in];
  const key = JSON.stringify([ANALYZER_VERSION.parts, ...files, rest]);
  const out = `${film}-${createHash("sha256").update(key).digest("hex").slice(0, 8)}.mp4`;
  if (!existsSync(out)) await runWorker("parts", { ...request, out });
  return out;
}

/** Where the colour of a film comes from. */
export interface ColourOf {
  /** What its tags say: `rec709` also when they say nothing. */
  space: string;
  /** Written in the file, and not denied by the picture. */
  sure: boolean;
  /** Pale, without black nor white: most likely a log profile, which no tag tells. */
  flat: boolean;
  /** Already brought to Rec.709 here. */
  made: boolean;
  bits: number;
  transfer: string;
  primaries: string;
  matrix: string;
  range: string;
}

/** Colour spaces a film can be brought from; the log ones come from OpenColorIO. */
export const COLOUR_SPACES = [
  "hlg",
  "pq",
  "slog3",
  "slog3-sgamut3",
  "clog2",
  "clog3",
  "vlog",
  "logc3",
  "logc4",
  "applelog",
  "dlog",
] as const;

export const colourOf = (path: string): Promise<ColourOf> => runWorker("colour-of", { path });

export interface ShotColour {
  shot_id: string;
  /** Seconds. */
  from: number;
  to: number;
  exposure: {
    status: "balanced" | "underexposed" | "overexposed" | "high_contrast" | "low_key" | "high_key";
    /** 0 to 1. */
    severity: number;
    /** Shares of the picture where nothing is left. */
    shadow_clipping: number;
    highlight_clipping: number;
    largest_highlight_clipping: number;
    /** Stops, then 0 to 1. */
    recommendation: { exposure_compensation: number; shadow_recovery: number; highlight_recovery: number };
    confidence: number;
  };
  white_balance: {
    status: "neutral" | "warm" | "cool" | "green" | "magenta";
    /** `uncertain`: figures cannot tell, someone has to look. Only `accidental` is advised to be corrected. */
    kind: "none" | "accidental" | "natural" | "artistic" | "uncertain";
    severity: number;
    /** b and a of Lab, as a middle grey shows them: above 0, warm and magenta. */
    temperature: number;
    tint: number;
    shadows: [number, number];
    highlights: [number, number];
    neutral_share: number;
    /** Linear gains, red, green, blue: the advised ones, and those that would make the greys grey. */
    recommendation: { gains: [number, number, number]; gains_to_neutral: [number, number, number] };
    confidence: number;
  };
  saturation: {
    status: "black_and_white" | "muted" | "natural" | "vivid" | "excessive";
    severity: number;
    mean_chroma: number;
    vivid_chroma: number;
    colour_clipping: number;
    dominant: { hue: string; share: number }[];
    recommendation: { saturation: number };
    confidence: number;
  };
  contrast: {
    status: "flat" | "normal" | "strong";
    spread: number;
    dynamic_range_stops: number;
    black_level: number;
    white_level: number;
  };
  skin: {
    seen_in: number;
    lightness: number;
    hue: number;
    natural_hue: boolean;
    clipping: number;
    backlit: boolean;
  } | null;
  levels: Record<string, number>;
  /** Luma, 32 bars, shares of the picture. */
  histogram: number[];
  stability: { status: "too_short" | "steady" | "light_change" | "flicker"; drift: number; flicker: number };
  /** Its sheet: picture, lost zones, RGB parade, vectorscope. */
  scopes?: string;
}

/** What each shot of a Rec.709 film measures; `scopes`: where to write their sheets. */
export const colourReport = (path: string, scopes?: string): Promise<{ shots: ShotColour[] }> =>
  runWorker("colour-report", { path, ...(scopes ? { scopes } : {}) });

/** One side of a cut: seconds of a file. */
export interface JoinPart {
  path: string;
  in: number;
  out: number;
}

/** What moves on each side of these cuts, in the same order. */
export const seeJoins = async (
  cuts: readonly { before: JoinPart; after: JoinPart }[],
): Promise<JoinSeen[]> =>
  cuts.length === 0 ? [] : (await runWorker<{ cuts: JoinSeen[] }>("joins", { cuts })).cuts;

/** One technical correction, the same all along a shot. Units and limits: `operations` of the plan. */
export interface Corrections {
  exposure: number;
  temperature: number;
  tint: number;
  black_point: number;
  white_point: number;
  shadows: number;
  contrast: number;
  saturation: number;
  /** Brightest level of the shot, where its whites start rolling off. */
  peak?: number;
}

export type Verdict = "pass" | "warning" | "fail";

export interface CorrectedShot {
  shot_id: string;
  from: number;
  to: number;
  fades: [boolean, boolean];
  corrected: boolean;
  /** Its settings were given, not worked out. */
  given: boolean;
  corrections: Corrections;
  /** Open to discussion, so not applied: what would make its greys grey, or its colours quieter. */
  suggested: Partial<Corrections>;
  before: ShotColour;
  after: ShotColour;
  /** Each measure on its own, once corrected. */
  quality_report: Record<string, Verdict>;
  /** What the look must not spoil: skin, blacks, whites, a night that can be read. */
  look_report?: Record<string, Verdict>;
  /** The scene it was matched in, when asked. */
  match?: ShotMatch;
  scopes?: { before: string; after?: string };
}

/** How far two shots are: light (stops), colour of the light (Lab), contrast and saturation (log2). */
export type ShotGap = Record<"exposure" | "colour" | "contrast" | "saturation", number>;

export interface ShotMatch {
  scene: string;
  /** The shot the others of the scene were brought towards. */
  reference: string;
  /** Its own settings, before it was matched: matched again, it starts from these. */
  base: Corrections;
  /** From the reference, before and after; absent on the reference itself. */
  apart?: ShotGap;
  left?: ShotGap;
  moved?: boolean;
}

export interface CorrectionPlan {
  operations: Record<string, { space: string; unit: string; limits: [number, number]; neutral: number }>;
  shots: CorrectedShot[];
}

/** Corrects a Rec.709 film shot by shot into `out`; `given`: settings of some shots, which win. */
export const correctColour = (request: {
  path: string;
  /** Nothing is written without it: the shots are only measured. */
  out?: string;
  scopes?: string;
  given?: Record<string, Partial<Corrections>>;
  /** The `.cube` laid over each corrected shot. */
  looks?: Record<string, string>;
  /** Matches the shots of a scene; empty, scenes and references are chosen. */
  match?: Record<string, { scene?: string; reference?: boolean }>;
  /** The shots to work on: the others keep their settings to the figure. */
  only?: readonly string[];
}): Promise<CorrectionPlan> => runWorker("colour-correct", request);

/** One measure of a graded film, on its own: never a mark for the whole, which would hide a serious fault. */
export interface Mark {
  status: Verdict | "not_seen";
  value: number | string | null;
  limit: number | string | null;
  /** What of it is at fault, when it can be several things. */
  what?: string;
  /** The shot it was compared with. */
  reference?: string;
}

export interface CheckedShot {
  shot_id: string;
  from: number;
  to: number;
  scene: string;
  reference: string;
  seen: ShotColour;
  quality_report: Record<string, Mark>;
  scopes?: { before?: string; after: string };
}

export interface ColourIssue extends Mark {
  /** Null: the file itself. */
  shot_id: string | null;
  type: string;
  severity: "high" | "medium";
  /** The settings that would answer for it, when figures can tell. */
  correction?: Partial<Corrections>;
}

/** Measures a graded film as it was written, against the film before it was and against what was decided. */
export const checkColour = (request: {
  path: string;
  source?: string;
  given?: Record<string, Partial<Corrections>>;
  looks?: Record<string, string>;
  scopes?: string;
}): Promise<{ shots: CheckedShot[]; output: Record<string, Mark>; issues: ColourIssue[] }> =>
  runWorker("colour-check", request);

/** One step of a shot that goes wrong on the film: the picture jumps, or stops while it was moving. */
export interface Jolt {
  span: string;
  frame: number;
  kind: "jump" | "stutter";
  size: number;
  /** The same instant of the rush does it too. */
  already_there?: boolean;
}

export const checkMotion = async (request: {
  video: string;
  fps: number;
  spans: readonly { id: string; from: number; to: number; source?: { path: string; at: number } }[];
}): Promise<Jolt[]> =>
  request.spans.length === 0 ? [] : (await runWorker<{ jolts: Jolt[] }>("motion-check", request)).jolts;

export const CAMERA_MOVES = [
  "parallax",
  "travel-right",
  "travel-left",
  "crane-up",
  "push-in",
  "pull-out",
  "dolly-zoom",
] as const;
export type CameraMove = (typeof CAMERA_MOVES)[number];

export interface CameraMade {
  frames: number;
  /** What the picture could take of the move asked for. */
  amount: number;
  asked: number;
  zoom: number;
  /** Above 1, pixels are made larger than the source gives. */
  enlarged: number;
  /** The camera of the shot itself, in picture widths per second. */
  moving: number;
  /** 0 a wall, 1 a scene in depth. */
  relief: number;
}

/** Moves the camera of a still shot or of a photo, from the depth of the scene. */
export const moveCamera = (request: {
  path: string;
  out: string;
  move: CameraMove;
  photo: boolean;
  in: number;
  seconds: number;
  fps: number;
  /** Its own when not given; 1920 × 1080 for a photo, or upright. */
  size?: [number, number];
  amount: number;
}): Promise<CameraMade> => runWorker("camera", request);

/** The same film in Rec.709, 10 bits, with its sound; made once. Its LUT (`.cube`) is next to it. */
export async function toRec709(path: string, space: string, dir: string): Promise<string> {
  const key = [ANALYZER_VERSION.colour, await contentKey(path), space].join("-");
  const name = basename(path).replace(/\.[^.]+$/, "");
  const out = join(dir, `${name}-${createHash("sha256").update(key).digest("hex").slice(0, 8)}.mov`);
  if (!existsSync(out)) await runWorker("to-rec709", { path, space, out });
  return out;
}

export interface TrackedPoints {
  /** One place per picture for each point (fractions of the frame). */
  paths: [number, number][][];
  /** Its size at each of them, 1 at the first: what goes away gets smaller. */
  sizes: number[][];
  /** The picture each starts on: 0, but for those found on the way. */
  from: number[];
  /** Share of the pictures each was held on: under 0.9, do not hang a name on it. */
  held: number[];
}

/** Points of a take followed from its first picture (`at`), or found on their own (`find`: so many at a time). */
export async function trackPoints(
  request: {
    path: string;
    in: number;
    frames: number;
    fps: number;
    at?: [number, number][];
    find?: number;
    reach?: number;
  },
  cacheDir = resolve(".cache/analysis"),
): Promise<TrackedPoints> {
  const { path, ...rest } = request;
  const key = createHash("sha256").update(JSON.stringify(rest)).digest("hex").slice(0, 16);
  return cached(cacheDir, `${await contentKey(path)}.points-${ANALYZER_VERSION.parts}-${key}`, () =>
    runWorker("points", { ...request }),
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
