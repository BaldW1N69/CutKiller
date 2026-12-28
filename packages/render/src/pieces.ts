/**
 * An edit drawn in pieces, several at a time, then joined without encoding again: the frame loop
 * (video.ts) runs on one core, an edit does not have to. Each process takes the next piece when it is
 * done with one; a piece is drawn as it is in the whole edit, to the pixel.
 */
import { type ChildProcess, fork } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { availableParallelism, freemem } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { type Edl, edlDurationFrames, type Graphic, sortedClips } from "@cutkiller/core";
import { ffmpeg } from "@cutkiller/media";
import type { Preset, PresetRegistry } from "@cutkiller/style";
import { CardError, type Encoder } from "./encoder";
import { standOf } from "./motion/depth";
import { PieceCache, pieceKeys } from "./piece-cache";
import { audioArgs, type MotionLog, type VideoLog } from "./video";

export interface Piece {
  /** First frame, and the one after the last. */
  from: number;
  to: number;
}

/** An edit shorter than this is drawn in one go; shortest and longest piece (s); one shot in how many may start one. */
const WHOLE_S = 10;
const SHORTEST_S = 4;
const LONGEST_S = 20;
const ONE_IN = 3;

/**
 * A drawing made for the first picture it is on, and kept so: the light of one set in the shot, the ink
 * of one written over it in the colours of the edit. Entered later, it would be made for another.
 */
const looksOnce = (edl: Edl, g: Graphic): boolean =>
  standOf(g) !== undefined ||
  (!!edl.output.palette &&
    ((g.type === "title" && g.style === "over") || (g.type === "motion" && g.zone === "over")));

/**
 * Where an edit is divided: at the start of a shot, chosen by what the shot shows rather than by its
 * place, so that a change near the beginning leaves the pieces that follow as they were; in the middle
 * of a shot that is too long, never inside a drawing that looks at its first picture.
 */
export function planPieces(edl: Edl): Piece[] {
  const { fps } = edl.output;
  const total = edlDurationFrames(edl);
  if (total < WHOLE_S * fps) return [{ from: 0, to: total }];
  const pieces: Piece[] = [];
  const whole = edl.graphics.filter((g) => looksOnce(edl, g));
  let from = 0;
  const end = (to: number) => {
    pieces.push({ from, to });
    from = to;
  };
  /** `f`, or the end of the drawings it is inside of. */
  const clear = (f: number): number => {
    const g = whole.find((g) => g.fromFrame < f && f < g.toFrame);
    return g ? clear(g.toFrame) : f;
  };
  for (const clip of [...sortedClips(edl.video[0]?.clips ?? []), { at: total, source: "", in: 0 }]) {
    for (let f = clear(from + LONGEST_S * fps); f < clip.at; f = clear(from + LONGEST_S * fps)) end(f);
    const last = clip.at >= total;
    const chosen =
      createHash("sha1")
        .update(`${clip.source}|${clip.in.toFixed(3)}`)
        .digest()
        .readUInt32BE(0) %
        ONE_IN ===
      0;
    const free = clear(clip.at) === clip.at;
    if (last ? total > from : chosen && free && clip.at - from >= SHORTEST_S * fps) end(clip.at);
    if (last) break;
  }
  return pieces;
}

/**
 * Processes that draw at once: half the cores (FFmpeg takes the rest), as far as memory goes. At most 4 with
 * a graphics card, which they share: measured, 3 to 5 are as fast, 8 and 12 slower (docs/BENCHMARK.md).
 */
export function defaultJobs({ width, height }: Edl["output"], encoder: Encoder = "cpu"): number {
  const asked = Number(process.env.CUTKILLER_JOBS);
  if (Number.isInteger(asked) && asked > 0) return asked;
  const each = 1.5 * 2 ** 30 * Math.max(1, (width * height) / (1920 * 1080));
  return Math.max(
    1,
    Math.min(
      encoder === "nvenc" ? 4 : 8,
      Math.floor(availableParallelism() / 2),
      Math.floor(freemem() / each),
    ),
  );
}

/** What a process is told once, then for each piece; what it answers. */
export interface PieceSetup {
  edl: Edl;
  baseDir: string;
  presets: Preset[];
  looks: [string, string][];
  threads: number;
  encoder: Encoder;
}
export interface PieceAsk extends Piece {
  path: string;
}
export type PieceLog = VideoLog & { motion: MotionLog };
export type PieceAnswer = { done: PieceLog } | { at: number } | { error: string; encoder: boolean };

const WORKER = fileURLToPath(new URL("./piece-worker.ts", import.meta.url));

function start(setup: PieceSetup): ChildProcess {
  const loader = pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href;
  const child = fork(WORKER, [], { execArgv: ["--import", loader], serialization: "advanced" });
  child.send(setup);
  return child;
}

/** One piece in a process that is ready; told how many frames are drawn as they go. */
function draw(child: ChildProcess, ask: PieceAsk, onFrames: (n: number) => void): Promise<PieceLog> {
  const name = `morceau ${ask.from}-${ask.to}`;
  return new Promise((resolve, reject) => {
    const settle = (end: () => void) => {
      child.off("message", hear);
      child.off("exit", gone);
      child.off("error", failed);
      end();
    };
    const hear = (m: PieceAnswer) => {
      if ("at" in m) onFrames(m.at);
      else if ("done" in m) settle(() => resolve(m.done));
      else {
        const why = `${name} : ${m.error}`;
        settle(() => reject(m.encoder ? new CardError(why) : new Error(why)));
      }
    };
    const gone = (code: number | null, signal: string | null) =>
      settle(() =>
        reject(new Error(`${name} : le processus de rendu s'est arrêté (${signal ?? `code ${code}`})`)),
      );
    const failed = (e: Error) => settle(() => reject(new Error(`${name} : ${e.message}`)));
    child.on("message", hear);
    child.on("exit", gone);
    child.on("error", failed);
    child.send(ask, (e) => e && failed(e));
  });
}

export interface PiecesOptions {
  baseDir: string;
  outPath: string;
  /** The mix, encoded with the joined pictures. */
  audioPath: string;
  /** The mix already encoded, joined as it is. */
  encoded?: string | undefined;
  /** Folder of this render, removed after it. */
  work: string;
  registry: PresetRegistry;
  looks: ReadonlyMap<string, string>;
  jobs: number;
  /** The same for all: pieces encoded otherwise do not join. */
  encoder: Encoder;
  /** Folder of the pieces kept from one render to the next. */
  cache: string | false;
  onProgress?: ((frame: number, total: number) => void) | undefined;
}

/** How many pieces an edit was drawn in, and how many of them were there from an earlier render. */
export interface PieceCount {
  total: number;
  reused: number;
}

export async function renderPieces(
  edl: Edl,
  pieces: Piece[],
  o: PiecesOptions,
): Promise<PieceLog & { pieces: PieceCount }> {
  const cache = o.cache ? await PieceCache.open(o.cache) : undefined;
  try {
    return await drawPieces(edl, pieces, o, cache);
  } finally {
    // The edit is made: what goes wrong in tidying up is not its concern.
    await cache?.close().catch(() => {});
  }
}

async function drawPieces(
  edl: Edl,
  pieces: Piece[],
  o: PiecesOptions,
  cache: PieceCache | undefined,
): Promise<PieceLog & { pieces: PieceCount }> {
  const started = performance.now();
  const total = edlDurationFrames(edl);
  const work = cache?.work ?? o.work;
  const asks = pieces.map((p, i) => ({ ...p, path: join(work, `piece-${i}.mp4`) }));
  const logs: PieceLog[] = [];
  const drawn = pieces.map(() => 0);
  const progress = () =>
    o.onProgress?.(
      drawn.reduce((a, b) => a + b, 0),
      total,
    );
  const keyOf = cache && (await pieceKeys(edl, o));
  const keys: string[] = [];
  const read = new Map();
  const missing: number[] = [];
  for (const [i, { from, to, path }] of asks.entries()) {
    const key = await keyOf?.({ from, to }, read);
    const log = key && (await cache?.take(key, path));
    if (key) keys[i] = key;
    if (log) {
      logs[i] = moved(log, from);
      drawn[i] = to - from;
    } else missing.push(i);
  }
  const reused = pieces.length - missing.length;
  if (reused > 0) progress();
  const jobs = Math.min(o.jobs, missing.length);
  const setup: PieceSetup = {
    edl,
    baseDir: o.baseDir,
    presets: o.registry.all(),
    looks: [...o.looks],
    threads: Math.max(2, Math.round((1.5 * availableParallelism()) / jobs)),
    encoder: o.encoder,
  };
  /** Keeps a piece for the next render, unless chance had a part in it or a file changed while it was drawn. */
  const keep = async (i: number, { from, to, path }: PieceAsk, log: PieceLog) => {
    const key = keys[i];
    if (!key || log.warnings.length > 0 || log.leftOut.length > 0) return;
    if ((await keyOf?.({ from, to })) === key) await cache?.keep(key, path, moved(log, -from));
  };
  let next = 0;
  const children: ChildProcess[] = [];
  try {
    await Promise.all(
      Array.from({ length: jobs }, async () => {
        const child = start(setup);
        children.push(child);
        for (let n = next++; n < missing.length; n = next++) {
          const i = missing[n] as number;
          const ask = asks[i] as PieceAsk;
          const log = await draw(child, ask, (frames) => {
            drawn[i] = frames;
            progress();
          });
          logs[i] = log;
          drawn[i] = ask.to - ask.from;
          // A full disk only costs the next render some time.
          await keep(i, ask, log).catch(() => {});
        }
      }),
    );
  } finally {
    // Its FFmpegs end with it: their pipes close.
    for (const c of children) c.kill("SIGKILL");
  }
  // Plain names, read from the folder of the list: nothing to escape.
  const list = join(work, "pieces.txt");
  await writeFile(list, asks.map((_, i) => `file piece-${i}.mp4\n`).join(""));
  await ffmpeg([
    ...["-v", "error", "-f", "concat", "-safe", "0", "-i", list, "-i", o.encoded ?? o.audioPath],
    ...["-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", ...(o.encoded ? ["-c:a", "copy"] : audioArgs(edl))],
    ...(edl.output.video.codec === "h265" ? ["-tag:v", "hvc1"] : []),
    ...["-movflags", "+faststart", "-y", o.outPath],
  ]);
  return { ...joined(logs, total, performance.now() - started), pieces: { total: pieces.length, reused } };
}

/** The log of a piece `by` frames further in the edit. */
const moved = (log: PieceLog, by: number): PieceLog => ({
  ...log,
  motion: { ...log.motion, frames: log.motion.frames.map(([f, v, n]) => [f + by, v, n]) },
});

/** The log of the whole edit: a clip drawn in two pieces counts once. */
function joined(logs: PieceLog[], total: number, elapsedMs: number): PieceLog {
  const clips = new Map<string, VideoLog["clips"][number]>();
  for (const c of logs.flatMap((l) => l.clips)) {
    const known = clips.get(c.id);
    if (known) known.held += c.held;
    else clips.set(c.id, { ...c });
  }
  const sum = (of: (l: PieceLog) => number) => logs.reduce((n, l) => n + of(l), 0);
  return {
    frames: total,
    clips: [...clips.values()],
    heldFrames: sum((l) => l.heldFrames),
    elapsedMs,
    renderFps: total / (elapsedMs / 1000),
    warnings: [...new Set(logs.flatMap((l) => l.warnings))],
    leftOut: [...new Set(logs.flatMap((l) => l.leftOut))],
    motion: {
      frames: logs.flatMap((l) => l.motion.frames),
      blurredFrames: sum((l) => l.motion.blurredFrames),
      glitchFrames: sum((l) => l.motion.glitchFrames),
      captionFrames: sum((l) => l.motion.captionFrames),
    },
  };
}
