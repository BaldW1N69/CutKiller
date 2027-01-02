/**
 * Drawn pieces kept on disk for the next render, so that a retouch draws again only what it changes.
 * A piece is found by everything it is made of, never by its name or its place in the edit alone.
 */
import { createHash } from "node:crypto";
import {
  copyFile,
  link,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  statfs,
  utimes,
  writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { gradeKey } from "@cutkiller/color";
import { type Edl, EFFECTS_DIR, FILTERS, PresetRefSchema, sortedClips, trackClip } from "@cutkiller/core";
import { CONTENT_KEY_WHOLE, confinePath, contentKey, ffmpegBin, run } from "@cutkiller/media";
import { MotionTimeline, resolveTransitions } from "@cutkiller/motion";
import { GL_CATALOG_FILE, PRESETS_DIR, type Preset, type PresetRegistry, REPO_ROOT } from "@cutkiller/style";
import type { Encoder } from "./encoder";
import { glUnavailableReason } from "./gl";
import type { Piece, PieceLog } from "./pieces";

/** Bump whenever the same edit is drawn or encoded otherwise: code, or a font or a picture the code names itself. */
const RENDERER = 4;
/** Room the pieces may take (bytes), and how much of what the disk has left for them at most. */
const MOST = 10 * 2 ** 30;
const SHARE = 0.25;
/** What a render was drawing is left by one that was killed when nothing has entered it for this long (ms). */
const LEFT_MS = 6 * 3600 * 1000;

type Span = readonly [from: number, to: number];
type Lasting = { fromFrame: number; toFrame: number };
const meeting =
  ([from, to]: Span) =>
  (x: Lasting) =>
    x.fromFrame < to && x.toFrame > from;
const around = ([from, to]: Span, things: readonly Lasting[]): Span => [
  Math.min(from, ...things.map((x) => x.fromFrame)),
  Math.max(to, ...things.map((x) => x.toFrame)),
];

/**
 * The part of an edit that a piece shows, at its place: drawn alone, it gives the same pictures. A
 * drawing depends on the shots and the captions of all its length, a caption on the drawings it meets.
 */
export function onScreen(edl: Edl, timeline: MotionTimeline, { from, to }: Piece): Edl {
  const drawn = around([from, to], edl.graphics.filter(meeting([from, to])));
  const captions = edl.captions.filter(meeting(drawn));
  const clips = new Set<string>();
  for (let f = drawn[0]; f < drawn[1]; f++) for (const l of timeline.layersAt(f)) clips.add(l.clip.id);
  // A transition at either end of a shot says what is read of it; it needs both its shots.
  const main = sortedClips(edl.video[0]?.clips ?? []);
  const near = timeline.transitions
    .map(({ id, atFrame, window }) => {
      const k = main.findIndex((c) => c.at === atFrame);
      return { id, window, both: [main[k - 1], main[k]].flatMap((c) => (c ? [c.id] : [])) };
    })
    .filter((t) => (t.window[0] < to && t.window[1] > from) || t.both.some((c) => clips.has(c)));
  for (const c of near.flatMap((t) => t.both)) clips.add(c);
  const transitions = new Set(near.map((t) => t.id));
  const video = edl.video.map((t) => ({ ...t, clips: t.clips.filter((c) => clips.has(c.id)) }));
  const sources = new Set(video.flatMap((t) => t.clips.map((c) => c.source)));
  return {
    version: edl.version,
    meta: {},
    output: edl.output,
    sources: Object.fromEntries(Object.entries(edl.sources).filter(([id]) => sources.has(id))),
    video,
    audio: [],
    keyframes: edl.keyframes.filter((k) => clips.has(trackClip(k))),
    transitions: edl.transitions.filter((t) => transitions.has(t.id)),
    captions,
    graphics: edl.graphics.filter(meeting(around(drawn, captions))),
    markers: {},
  };
}

/** Every text found in a value. */
function textsOf(value: unknown): Set<string> {
  const texts = new Set<string>();
  JSON.stringify(value, (_, v) => {
    if (typeof v === "string") texts.add(v);
    return v;
  });
  return texts;
}

/** Fields that hold a frame of the edit, and those that are heard or read, never seen. */
const PLACES = new Set(["at", "atFrame", "frame", "fromFrame", "toFrame", "rightFrame", "gone"]);
const UNSEEN = new Set(["why", "gainDb", "audioSplitFrames"]);

/** What the files read so far hold, by path. */
type Read = Map<string, Promise<string>>;
/** The key of a piece. Files are read again at each call, unless the calls share what they `read`. */
export type PieceKey = (piece: Piece, read?: Read) => Promise<string>;

/** What a file holds, whatever its name; "" when there is none. A big one is only sampled: its date says the rest. */
function contentOf(path: string, read: Read): Promise<string> {
  const hash = async () => {
    const real = confinePath(path);
    const file = await stat(real);
    if (!file.isFile()) return "";
    const key = await contentKey(real);
    return file.size > CONTENT_KEY_WHOLE ? `${key} ${file.mtimeMs}` : key;
  };
  const known = read.get(path) ?? hash().catch(() => "");
  read.set(path, known);
  return known;
}

/** Every preset and file a value names, whichever field does, then those the presets name. */
export async function contents(
  value: unknown,
  root: string,
  presets: PresetRegistry,
  read: Read,
): Promise<unknown[]> {
  const found: unknown[] = [];
  for (const text of textsOf(value)) {
    const preset = PresetRefSchema.safeParse(text).success && presetOf(presets, text);
    if (preset) found.push(preset, await contents(preset.params, REPO_ROOT, presets, read));
    else {
      const held = await contentOf(resolve(root, text), read);
      if (held) found.push(text, held);
    }
  }
  return found;
}

/** A word on screen may look like the name of a preset. */
function presetOf(presets: PresetRegistry, ref: string): Preset | undefined {
  try {
    return presets.resolve(ref);
  } catch {
    return undefined;
  }
}

export interface KeyOptions {
  baseDir: string;
  registry: PresetRegistry;
  /** Grade files by `gradeKey`. */
  looks: ReadonlyMap<string, string>;
  encoder: Encoder;
}

/**
 * What tells a piece from any other: a hash of all its pictures and their encoding depend on. Its place
 * in the edit is no part of it, unless what it shows is drawn from the number of the frame.
 */
export async function pieceKeys(edl: Edl, o: KeyOptions): Promise<PieceKey> {
  const timeline = new MotionTimeline(edl, resolveTransitions(edl, o.registry));
  const machine = [
    RENDERER,
    o.encoder,
    (await run(ffmpegBin(), ["-version"])).stdout.toString(),
    // Without OpenGL, shaders become dissolves and what is in 3D stays flat.
    glUnavailableReason() === undefined,
    await contentKey(join(PRESETS_DIR, GL_CATALOG_FILE)),
    // Without a theme, some drawings anywhere in the edit decide how others are made (`GraphicsPainter`).
    edl.output.theme ? [] : ["decor", "filter", "motion"].map((t) => edl.graphics.some((g) => g.type === t)),
  ];
  return async ({ from, to }, read = new Map()) => {
    const seen = onScreen(edl, timeline, { from, to });
    const grades = seen.video.flatMap((t) =>
      t.clips.flatMap((c) => (c.color && o.looks.get(gradeKey(c.color))) ?? []),
    );
    // The bands of a glitch, the noise of a filter and what flies off a gag come from the number of the frame.
    let tied = seen.graphics.some((g) => g.type === "filter" || g.type === "decor");
    for (let f = from; f < to && !tied; f++) tied = timeline.glitchAt(f) !== undefined;
    const shown = JSON.stringify({ ...seen, output: { ...seen.output, audio: undefined } }, (name, v) => {
      if (UNSEEN.has(name)) return undefined;
      if (name === "cues" || name === "rolls") return v.map((f: number) => f - from);
      return PLACES.has(name) && typeof v === "number" ? v - from : v;
    });
    const models = new Set(seen.graphics.flatMap((g) => (g.type === "motion" ? [g.content.model] : [])));
    const parts = [
      ...[machine, shown, to - from, tied && from],
      FILTERS.filter((f) => seen.graphics.some((g) => g.type === "filter" && g.filter === f.name)),
      // A model drawn otherwise is drawn again, without a word to say here.
      ...(await Promise.all(
        [...models].sort().map((m) => contentKey(join(EFFECTS_DIR, "motion", m, "draw.ts"))),
      )),
      await contents(seen, o.baseDir, o.registry, read),
      await Promise.all([...new Set(grades)].map((path) => contentOf(path, read))),
    ];
    return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
  };
}

/** The same file under another name, without a copy where the disk can. */
const share = (from: string, to: string) => link(from, to).catch(() => copyFile(from, to));

/** The folder the pieces are kept in, as one render uses it; several may at once. */
export class PieceCache {
  private readonly used = new Set<string>();

  private constructor(
    private readonly dir: string,
    /** Where this render draws, beside the pieces that are kept: nothing half drawn is ever among them. */
    readonly work: string,
    private readonly most: number,
  ) {}

  /** Undefined where nothing can be written: the edit is then drawn without. */
  static async open(dir: string, most = MOST): Promise<PieceCache | undefined> {
    try {
      await mkdir(dir, { recursive: true });
      for (const name of await readdir(dir)) {
        if (!name.startsWith("render-")) continue;
        const left = await stat(join(dir, name)).catch(() => undefined);
        if (left && Date.now() - left.mtimeMs > LEFT_MS)
          await rm(join(dir, name), { recursive: true, force: true });
      }
      return new PieceCache(dir, await mkdtemp(join(dir, "render-")), most);
    } catch (e) {
      console.error(`⚠ [pieces] ${(e as Error).message}`);
      return undefined;
    }
  }

  /** Puts a kept piece at `path`, where nothing takes it away from this render, and gives its log. */
  async take(key: string, path: string): Promise<PieceLog | undefined> {
    const kept = join(this.dir, key);
    try {
      const { bytes, log } = JSON.parse(await readFile(`${kept}.json`, "utf8"));
      await share(`${kept}.mp4`, path);
      if (bytes > 0 && (await stat(path)).size === bytes) {
        await utimes(`${kept}.mp4`, new Date(), new Date());
        this.used.add(key);
        return log;
      }
    } catch {
      // Not there, cut short or taken away meanwhile: it is drawn.
    }
    // Drawing on it would write in the kept file itself.
    await rm(path, { force: true });
    return undefined;
  }

  /** Keeps a whole piece: made ready beside, then named at once, its log first. */
  async keep(key: string, path: string, log: PieceLog): Promise<void> {
    const kept = join(this.dir, key);
    await writeFile(`${path}.json`, JSON.stringify({ bytes: (await stat(path)).size, log }));
    await share(path, `${path}.kept`);
    await rename(`${path}.json`, `${kept}.json`);
    await rename(`${path}.kept`, `${kept}.mp4`);
    this.used.add(key);
  }

  /** Ends this render: what it was drawing goes, then the pieces unused for longest when they take too much room. */
  async close(): Promise<void> {
    await rm(this.work, { recursive: true, force: true });
    const keys = (await readdir(this.dir)).flatMap((n) => (n.endsWith(".mp4") ? [n.slice(0, -4)] : []));
    const pieces = await Promise.all(
      keys.map(async (key) => {
        const file = await stat(join(this.dir, `${key}.mp4`)).catch(() => undefined);
        return { key, size: file?.size ?? 0, at: file?.mtimeMs ?? 0 };
      }),
    );
    const kept = pieces.reduce((n, p) => n + p.size, 0);
    const { bavail, bsize } = await statfs(this.dir);
    let room = Math.min(this.most, SHARE * (bavail * bsize + kept)) - kept;
    for (const { key, size } of pieces.sort((a, b) => a.at - b.at)) {
      if (room >= 0) break;
      if (this.used.has(key)) continue;
      for (const end of ["mp4", "json"]) await rm(join(this.dir, `${key}.${end}`), { force: true });
      room += size;
    }
  }
}
