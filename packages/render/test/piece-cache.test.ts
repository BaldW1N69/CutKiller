import { spawnSync } from "node:child_process";
import { copyFile, mkdtemp, readdir, readFile, stat, truncate, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Edl, type EdlInput, edlDurationFrames, parseEdl } from "@cutkiller/core";
import { ffmpeg, ffprobe } from "@cutkiller/media";
import { MotionTimeline, resolveTransitions } from "@cutkiller/motion";
import { PresetRegistry } from "@cutkiller/style";
import { beforeAll, describe, expect, it } from "vitest";
import { planPieces, type RenderLog, render } from "../src";
import { onScreen, PieceCache, pieceKeys } from "../src/piece-cache";
import { prints } from "./prints";

const FPS = 30;
/** Each shot lasts this many frames, and is a piece. */
const SHOT = 135;
let dir: string;
let cache: string;
let first: RenderLog;

/** Five shots: a title; a zoom and words; a still it dissolves into; words again; a glitch on the last cut. */
const film = (): Edl => {
  const shot = (i: number, source: string, from: number) => ({
    ...{ id: `c${i}`, source, at: i * SHOT, in: from, out: from + SHOT / FPS },
    color: { look: "film-print@1", why: { kind: "look-only" as const } },
  });
  const words = (id: string, at: number, said = "UN") => ({
    ...{ id, style: "karaoke-pop@1", fromFrame: at, toFrame: at + 40 },
    words: [
      { text: said, fromFrame: at, toFrame: at + 20 },
      { text: "DEUX", fromFrame: at + 20, toFrame: at + 40 },
    ],
  });
  const input: EdlInput = {
    version: "1.6.0",
    output: {
      ...{ format: "long", width: 320, height: 180, fps: FPS, audio: {} },
      video: { bitrateMbps: 3, preset: "veryfast" },
      texture: { grain: 0.1, vignette: 0.3 },
    },
    sources: {
      a: { path: "a.mp4", durationS: 20, width: 320, height: 180, hasAudio: true },
      b: { path: "b.mp4", durationS: 20, width: 320, height: 180, hasAudio: true },
      s: { path: "s.png", still: true, hasAudio: false },
    },
    // In points the pieces start on (`planPieces`).
    video: [
      {
        id: "main",
        clips: [shot(0, "a", 1), shot(1, "b", 1), shot(2, "s", 1), shot(3, "b", 8), shot(4, "a", 10)],
      },
    ],
    keyframes: [
      {
        target: "c1.scale",
        keys: [
          { frame: SHOT + 70, value: 1 },
          { frame: SHOT + 78, value: 1.4, ease: "ease-out" },
        ],
      },
    ],
    transitions: [
      { id: "t1", atFrame: 2 * SHOT, preset: "cross-dissolve@1", durationFrames: 20 },
      { id: "t2", atFrame: 4 * SHOT, preset: "glitch-cut@1", durationFrames: 6 },
    ],
    graphics: [
      {
        ...{ id: "g1", type: "title", style: "over", fromFrame: 30, toFrame: 90 },
        lines: [{ accent: true, words: [{ text: "TITRE", fromFrame: 34 }] }],
      },
    ],
    // The first one goes on once the title is gone, without the word they share.
    captions: [words("k0", 80, "TITRE"), words("k1", SHOT + 20), words("k3", 3 * SHOT + 30)],
  };
  const parsed = parseEdl(input);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  return parsed.edl;
};

/** The edit `by` frames later. */
const later = (edl: Edl, by: number): Edl =>
  JSON.parse(
    JSON.stringify(edl, (name, v) =>
      ["at", "atFrame", "frame", "fromFrame", "toFrame"].includes(name) ? v + by : v,
    ),
  );

let made = 0;
const drawIt = (edl: Edl, registry?: PresetRegistry): Promise<RenderLog> =>
  render(edl, {
    ...{ baseDir: dir, outPath: join(dir, `film-${made++}.mp4`), jobs: 2, pieceCache: cache },
    ...(registry && { registry }),
  });
/** Each picture of a film, decoded. Drawn twice, the same pieces are not encoded alike: x264 on several threads. */
const picturesOf = ({ output }: RenderLog) =>
  spawnSync("ffmpeg", ["-v", "error", "-i", output, "-map", "0:v", "-f", "framemd5", "-"], {
    encoding: "utf8",
  })
    .stdout.split("\n")
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => l.split(",").at(-1)?.trim());
const kept = async () => (await readdir(cache)).filter((n) => n.endsWith(".mp4"));

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "ck-piece-cache-"));
  cache = join(dir, "pieces");
  const rush = (name: string, look: string, tone: number) =>
    ffmpeg([
      ...["-v", "error", "-f", "lavfi", "-i", `testsrc2=s=320x180:r=${FPS}:d=20${look}`],
      ...["-f", "lavfi", "-i", `sine=f=${tone}:d=20`, "-c:v", "libx264", "-preset", "veryfast"],
      ...["-pix_fmt", "yuv420p", "-y", join(dir, name)],
    ]);
  const still = (name: string, start: number) =>
    ffmpeg([
      ...["-v", "error", "-f", "lavfi", "-i", `mandelbrot=s=320x180:start_scale=${start}`],
      ...["-frames:v", "1", "-y", join(dir, name)],
    ]);
  await Promise.all([
    ...[rush("a.mp4", "", 440), rush("b.mp4", ",hue=h=120", 660)],
    ...[still("s.png", 3), still("other.png", 1)],
  ]);
  first = await drawIt(film());
});

describe("onScreen", () => {
  it("ce qu'un morceau retient du montage suffit à le dessiner, et 37 images plus tard aussi", async () => {
    const edl = film();
    const total = edlDurationFrames(edl);
    const timeline = new MotionTimeline(edl, resolveTransitions(edl, await PresetRegistry.load()));
    const shifted = later(edl, 37);
    // Inside the title, a caption and the dissolve too.
    const cuts = [0, 60, 100, SHOT, SHOT + 40, 2 * SHOT + 4, 3 * SHOT, 4 * SHOT];
    const alone = async () => {
      const out: string[] = [];
      for (const [i, from] of cuts.entries()) {
        const piece = { from, to: cuts[i + 1] ?? total };
        out.push(...(await prints(onScreen(edl, timeline, piece), dir, piece.from, piece.to)));
      }
      return out;
    };
    const [whole, parts, after] = await Promise.all([
      prints(edl, dir, 0, total),
      alone(),
      prints(shifted, dir, 37, total + 37),
    ]);
    expect(whole).toHaveLength(total);
    expect(parts).toEqual(whole);
    // The bands of a glitch are drawn from the number of the frame: they alone hold a piece to its place.
    const moved = after.flatMap((p, f) => (p === whole[f] ? [] : [f - 4 * SHOT]));
    expect(moved).toEqual([-3, -2, -1, 0, 1, 2]);
  });
});

describe("le cache des morceaux", () => {
  it("un second rendu ne dessine rien et donne le même film et le même journal", async () => {
    expect(planPieces(film()).map((p) => p.from / SHOT)).toEqual([0, 1, 2, 3, 4]);
    expect(first.pieces).toEqual({ total: 5, reused: 0 });
    expect(await kept()).toHaveLength(5);
    const again = await drawIt(film());
    expect(again.pieces).toEqual({ total: 5, reused: 5 });
    expect(picturesOf(again)).toHaveLength(5 * SHOT);
    expect(picturesOf(again)).toEqual(picturesOf(first));
    expect(again.clips).toEqual(first.clips);
    expect(again.motion).toEqual(first.motion);
    // Nothing of the work of a render stays among the pieces.
    expect((await readdir(cache)).filter((n) => !/^[0-9a-f]{64}\.(mp4|json)$/.test(n))).toEqual([]);
  });

  it("le son gardé à côté du film est le même, au même instant, qu'un son refait", async () => {
    const heard = (path: string) =>
      spawnSync("ffmpeg", ["-v", "error", "-i", path, "-map", "0:a", "-f", "md5", "-"], { encoding: "utf8" })
        .stdout;
    const outPath = join(dir, "sound.mp4");
    const again = () =>
      render(film(), { baseDir: dir, outPath, jobs: 2, pieceCache: cache, keepStems: true });
    const [one, two] = [await again(), await again()];
    expect(heard(outPath)).toMatch(/^MD5=/);
    expect(heard(outPath)).toBe(heard(first.output));
    expect(two.audio).toEqual(one.audio);
    const { streams } = await ffprobe(outPath);
    for (const s of streams) expect(Number((s as { start_time?: string }).start_time)).toBe(0);
  });

  it("un mot changé ne redessine que son morceau", async () => {
    const edl = film();
    const word = edl.captions[1]?.words[1];
    if (word) word.text = "TROIS";
    const seen: number[] = [];
    const log = await render(edl, {
      ...{ baseDir: dir, outPath: join(dir, "word.mp4"), jobs: 2, pieceCache: cache },
      onProgress: (f) => seen.push(f),
    });
    expect(log.pieces).toEqual({ total: 5, reused: 4 });
    // What is reused is done from the start.
    expect(seen[0]).toBe(4 * SHOT);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    const before = picturesOf(first);
    const changed = picturesOf(log).flatMap((p, f) => (p === before[f] ? [] : [f]));
    expect(changed).toContain(SHOT + 45);
    expect(changed.filter((f) => f < SHOT || f >= 2 * SHOT)).toEqual([]);
  });

  it("le son et les raisons ne changent aucune clé, l'encodage les change toutes", async () => {
    const registry = await PresetRegistry.load();
    const keys = async (change: (edl: Edl) => void) => {
      const edl = film();
      change(edl);
      const keyOf = await pieceKeys(edl, { baseDir: dir, registry, looks: new Map(), encoder: "cpu" });
      return Promise.all(planPieces(edl).map((p) => keyOf(p)));
    };
    const same = await keys(() => {});
    expect(new Set(same).size).toBe(5);
    const heard = await keys((edl) => {
      edl.output.audio.targetLufs = -20;
      for (const c of edl.video[0]?.clips ?? []) Object.assign(c, { gainDb: -3, why: { kind: "autre" } });
    });
    expect(heard).toEqual(same);
    for (const change of [
      (e: Edl) => Object.assign(e.output.video, { preset: "faster" }),
      (e: Edl) => Object.assign(e.output.video, { bitrateMbps: 2 }),
      (e: Edl) => Object.assign(e.output.texture ?? {}, { grain: 0.2 }),
    ])
      expect((await keys(change)).filter((k) => same.includes(k))).toEqual([]);
    // The id of a clip seeds its grain.
    const renamed = await keys((e) => Object.assign(e.video[0]?.clips[0] ?? {}, { id: "autre" }));
    expect(renamed.map((k, i) => k === same[i])).toEqual([false, true, true, true, true]);
  });

  it("un fichier remplacé sous le même nom redessine les morceaux où on le voit", async () => {
    await copyFile(join(dir, "s.png"), join(dir, "kept.png"));
    await copyFile(join(dir, "other.png"), join(dir, "s.png"));
    // The still, and the shot that dissolves into it.
    expect((await drawIt(film())).pieces).toEqual({ total: 5, reused: 3 });
    await copyFile(join(dir, "kept.png"), join(dir, "s.png"));
  });

  it("un préréglage au contenu changé redessine les morceaux qui s'en servent", async () => {
    const registry = new PresetRegistry();
    for (const p of (await PresetRegistry.load()).all())
      registry.add(p.name === "caption-pop" ? { ...p, params: { ...p.params, durationMs: 400 } } : p);
    // The caption style names it: the three shots with words, not the others.
    expect((await drawIt(film(), registry)).pieces?.reused).toBe(2);
  });

  it("un film décalé de 37 images garde ses morceaux, sauf le premier et ceux du glitch", async () => {
    const log = await drawIt(later(film(), 37));
    expect(log.pieces).toEqual({ total: 5, reused: 2 });
    // Moves are told at their place in this edit.
    const zoom = ({ motion }: RenderLog, by: number) =>
      motion.frames.filter(([f]) => f >= SHOT + 65 + by && f < SHOT + 85 + by).map(([f, v]) => [f - by, v]);
    expect(zoom(first, 0).length).toBeGreaterThan(3);
    expect(zoom(log, 37)).toEqual(zoom(first, 0));
  });

  it("un morceau tronqué ou vide est redessiné", async () => {
    for (const [i, name] of (await kept()).entries()) await truncate(join(cache, name), i % 2 ? 0 : 900);
    const log = await drawIt(film());
    expect(log.pieces?.reused).toBe(0);
    expect(picturesOf(log)).toHaveLength(5 * SHOT);
  });
});

describe("la place prise", () => {
  const log = { warnings: [] } as unknown as Parameters<PieceCache["keep"]>[2];
  const put = async (c: PieceCache, key: string, daysAgo: number) => {
    const path = join(c.work, `${key}.mp4`);
    await writeFile(path, Buffer.alloc(100, key));
    await c.keep(key, path, log);
    const at = new Date(Date.now() - daysAgo * 86_400_000);
    await utimes(path, at, at);
  };

  it("le plus ancien s'en va d'abord, jamais ce que le rendu utilise", async () => {
    const folder = join(dir, "room");
    const open = async () => {
      const c = await PieceCache.open(folder, 250);
      if (!c) throw new Error("pas de cache");
      return c;
    };
    const before = await open();
    for (const [key, days] of [
      ["a", 3],
      ["b", 2],
      ["c", 1],
    ] as const)
      await put(before, key, days);
    await before.close();
    // All of them were its own.
    expect((await readdir(folder)).filter((n) => n.endsWith(".mp4"))).toHaveLength(3);
    const next = await open();
    const other = await open();
    // Reused, the oldest is the newest again; another render can no longer lose what it took.
    expect(await next.take("a", join(next.work, "a.mp4"))).toEqual(log);
    expect(await other.take("b", join(other.work, "b.mp4"))).toEqual(log);
    await utimes(join(folder, "b.mp4"), new Date(0), new Date(0));
    await next.close();
    expect((await readdir(folder)).filter((n) => /\.(mp4|json)$/.test(n)).sort()).toEqual([
      ...["a.json", "a.mp4", "c.json", "c.mp4"],
    ]);
    expect((await readFile(join(other.work, "b.mp4"))).length).toBe(100);
    await other.close();
    expect(await stat(other.work).catch(() => undefined)).toBeUndefined();
  });

  it("ce qu'un rendu tué a laissé s'en va, pas ce qu'un autre dessine", async () => {
    const folder = join(dir, "left");
    const [dead, alive] = [await PieceCache.open(folder), await PieceCache.open(folder)];
    if (!dead || !alive) throw new Error("pas de cache");
    await utimes(dead.work, new Date(0), new Date(0));
    await PieceCache.open(folder);
    const names = await readdir(folder);
    expect(names).toHaveLength(2);
    expect(names.map((n) => join(folder, n))).toContain(alive.work);
  });
});
