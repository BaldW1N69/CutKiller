import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Edl, type EdlInput, edlDurationFrames, parseEdl } from "@cutkiller/core";
import { ffmpeg, ffprobe } from "@cutkiller/media";
import { PresetRegistry } from "@cutkiller/style";
import { beforeAll, describe, expect, it } from "vitest";
import { planPieces, render } from "../src";
import { gradeFiles } from "../src/shot";
import { renderVideo } from "../src/video";

const FPS = 30;
let dir: string;
let edl: Edl;

const made = (input: EdlInput): Edl => {
  const parsed = parseEdl(input);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  return parsed.edl;
};

/** Shots of all kinds over 35 s: a long one, a dissolve, a fast move, a shader, a glitch, a still, words across cuts. */
const everything = (): Edl => {
  const shot = (id: string, source: string, at: number, seconds: number, from = 0, more = {}) => ({
    ...{ id, source, at: at * FPS, in: from, out: from + seconds },
    color: { look: "film-print@1.0.0", why: { kind: "look-only" as const } },
    ...more,
  });
  const words = (id: string, at: number, to: number) => ({
    ...{ id, style: "karaoke-pop@1", fromFrame: at, toFrame: to },
    words: [{ text: "DEUX", fromFrame: at, toFrame: to }],
  });
  return made({
    version: "1.6.0",
    output: {
      ...{ format: "long", width: 320, height: 180, fps: FPS, audio: {} },
      video: { bitrateMbps: 3, preset: "veryfast" },
      texture: { grain: 0.1, vignette: 0.3, halation: 0.3 },
    },
    sources: {
      a: { path: "a.mp4", durationS: 30, width: 320, height: 180, hasAudio: true },
      b: { path: "b.mp4", durationS: 30, width: 320, height: 180, hasAudio: true },
      s: { path: "s.png", still: true, hasAudio: false },
    },
    video: [
      {
        id: "main",
        clips: [
          shot("c1", "a", 0, 24, 1.5),
          shot("c2", "b", 24, 3, 2),
          shot("c3", "a", 27, 2, 5),
          shot("c4", "b", 29, 2, 7),
          shot("c5", "s", 31, 2),
          shot("c6", "a", 33, 2, 20),
        ],
      },
    ],
    transitions: [
      { id: "t1", atFrame: 24 * FPS, preset: "cross-dissolve@1", durationFrames: 20 },
      { id: "t2", atFrame: 27 * FPS, preset: "whip-pan@1", durationFrames: 9 },
      { id: "t3", atFrame: 29 * FPS, preset: "gl-directional@1", durationFrames: 10 },
      { id: "t4", atFrame: 33 * FPS, preset: "glitch-cut@1", durationFrames: 6 },
    ],
    graphics: [
      {
        ...{ id: "g1", type: "title", style: "over", fromFrame: 590, toFrame: 640 },
        lines: [{ accent: true, words: [{ text: "TITRE", fromFrame: 590 }] }],
      },
    ],
    captions: [words("k1", 595, 610), words("k2", 24 * FPS - 10, 24 * FPS + 20)],
  });
};

/** What each frame of a part is, before the encoder. */
async function prints(e: Edl, from: number, to: number): Promise<string[]> {
  const registry = await PresetRegistry.load();
  const work = await mkdtemp(join(tmpdir(), "ck-prints-"));
  const out: string[] = [];
  const onFrame = (_: number, frame: Buffer) => out.push(createHash("sha1").update(frame).digest("hex"));
  const looks = await gradeFiles(e, registry, work);
  await renderVideo(e, dir, undefined, join(work, "p.mp4"), registry, undefined, looks, {
    from,
    to,
    onFrame,
  });
  return out;
}

const ours = () =>
  spawnSync("ps", ["-eo", "args"], { encoding: "utf8" })
    .stdout.split("\n")
    .filter((l) => l.includes("piece-worker"));

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "ck-pieces-"));
  const rush = (name: string, look: string, tone: number) =>
    ffmpeg([
      ...["-v", "error", "-f", "lavfi", "-i", `testsrc2=s=320x180:r=${FPS}:d=30${look}`],
      ...["-f", "lavfi", "-i", `sine=f=${tone}:d=30`, "-c:v", "libx264", "-preset", "veryfast"],
      ...["-pix_fmt", "yuv420p", "-y", join(dir, name)],
    ]);
  await Promise.all([rush("a.mp4", "", 440), rush("b.mp4", ",hue=h=120", 660)]);
  await ffmpeg([
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "mandelbrot=s=320x180",
    "-frames:v",
    "1",
    join(dir, "s.png"),
  ]);
  edl = everything();
});

describe("planPieces", () => {
  it("couvre tout le film, sans trou, et divise un long plan", () => {
    const pieces = planPieces(edl);
    expect(pieces[0]?.from).toBe(0);
    expect(pieces.at(-1)?.to).toBe(edlDurationFrames(edl));
    for (const [i, p] of pieces.entries()) {
      expect(p.to).toBeGreaterThan(p.from);
      expect(p.to - p.from).toBeLessThanOrEqual(20 * FPS);
      if (i > 0) expect(p.from).toBe(pieces[i - 1]?.to);
    }
  });

  it("un film court reste d'un seul tenant", () => {
    const short = structuredClone(edl);
    const main = short.video[0];
    if (main) main.clips = main.clips.slice(0, 1).map((c) => ({ ...c, out: c.in + 6 }));
    expect(planPieces(short)).toEqual([{ from: 0, to: 6 * FPS }]);
  });

  it("ne coupe jamais dans un titre posé derrière quelqu'un, même en chaîne", () => {
    const title = (id: string, fromFrame: number, toFrame: number) =>
      ({
        id,
        type: "motion",
        fromFrame,
        toFrame,
        depth: { matte: "m.mkv" },
      }) as unknown as Edl["graphics"][0];
    const behind = { ...edl, graphics: [title("d1", 580, 640), title("d2", 620, 700)] };
    expect(planPieces(edl).map((p) => p.from)).toContain(600);
    expect(planPieces(behind).map((p) => p.from)).toContain(700);
    for (const { from } of planPieces(behind)) expect(from > 580 && from < 700).toBe(false);
    // In the colours of the edit, a title over the shot picks its ink on its first picture.
    const over = { ...title("o", 580, 640), type: "title", style: "over", depth: undefined };
    const inked = { ...edl, graphics: [over] } as unknown as Edl;
    const coloured = { ...inked, output: { ...edl.output, palette: {} } } as unknown as Edl;
    expect(planPieces(inked).map((p) => p.from)).toContain(600);
    expect(planPieces(coloured).map((p) => p.from)).toContain(640);
    // One that lasts the whole edit leaves it in one piece.
    const total = edlDurationFrames(edl);
    expect(planPieces({ ...edl, graphics: [title("d", 0, total)] })).toEqual([{ from: 0, to: total }]);
  });

  it("raccourcir le premier plan ne déplace pas les coupures des plans suivants", () => {
    const clips = Array.from({ length: 40 }, (_, i) => ({ source: "a", in: i * 1.37, out: i * 1.37 + 3 }));
    const film = (first: number) => {
      let at = 0;
      return {
        ...edl,
        video: [
          {
            id: "main",
            clips: clips.map((c, i) => {
              const out = i === 0 ? c.in + first : c.out;
              const clip = { ...c, id: `c${i}`, out, at };
              at += Math.round((out - c.in) * FPS);
              return clip;
            }),
          },
        ],
      } as unknown as Edl;
    };
    const starts = (e: Edl) =>
      planPieces(e).map((p) => e.video[0]?.clips.find((c) => c.at === p.from)?.in ?? -1);
    const [before, after] = [starts(film(3)), starts(film(2))];
    expect(before.length).toBeGreaterThan(5);
    expect(after.slice(-4)).toEqual(before.slice(-4));
  });
});

describe("renderPieces", () => {
  it("chaque image est la même, à l'octet près, dans un morceau et dans le film entier", async () => {
    const total = edlDurationFrames(edl);
    // On purpose at the worst places: inside each transition, a word, the title, the long shot and the still.
    const cuts = [0, 600, 24 * FPS - 5, 24 * FPS + 3, 27 * FPS + 1, 29 * FPS - 2, 32 * FPS, 33 * FPS + 1];
    const [whole, ...parts] = await Promise.all([
      prints(edl, 0, total),
      ...cuts.map((from, i) => prints(edl, from, cuts[i + 1] ?? total)),
    ]);
    expect(whole).toHaveLength(total);
    const together = parts.flat();
    expect(together).toHaveLength(total);
    const wrong = together.flatMap((p, f) => (p === whole?.[f] ? [] : [f]));
    expect(wrong).toEqual([]);
  });

  it("recolle un fichier juste : images, cadence, son, dossier avec espace, accent et apostrophe", async () => {
    const folder = join(dir, "l'été à Paris");
    await mkdir(folder, { recursive: true });
    const seen: number[] = [];
    const log = await render(edl, {
      ...{ baseDir: dir, outPath: join(folder, "film d'été.mp4"), jobs: 2 },
      onProgress: (f) => seen.push(f),
    });
    const total = edlDurationFrames(edl);
    expect(log.frames).toBe(total);
    expect(log.heldFrames).toBe(0);
    expect(log.warnings).toEqual([]);
    expect(log.clips.map((c) => c.id).sort()).toEqual(["c1", "c2", "c3", "c4", "c5", "c6"]);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    const { streams } = await ffprobe(log.output);
    const [v, a] = ["video", "audio"].map((t) => streams.find((s) => s.codec_type === t));
    expect(v).toMatchObject({ nb_frames: String(total), avg_frame_rate: "30/1", r_frame_rate: "30/1" });
    expect(Number(a?.duration)).toBeCloseTo(total / FPS, 1);
    // Each picture at its time, the first at zero: nothing shifts at a joint.
    const probe = spawnSync(
      "ffprobe",
      [
        ...["-v", "error", "-select_streams", "v", "-show_entries", "frame=pts_time", "-of", "csv=p=0"],
        log.output,
      ],
      { encoding: "utf8", maxBuffer: 1e8 },
    );
    const times = probe.stdout.trim().split("\n").map(Number.parseFloat);
    expect(times).toHaveLength(total);
    expect(Math.max(...times.map((t, i) => Math.abs(t - i / FPS)))).toBeLessThan(0.001);
    expect(ours()).toEqual([]);
  });

  it("un processus tué en route : une erreur qui dit où, et rien qui reste", async () => {
    const outPath = join(dir, "killed.mp4");
    const running = render(edl, { baseDir: dir, outPath, jobs: 2 });
    const failed = expect(running).rejects.toThrow(/morceau \d+-\d+ : le processus de rendu s'est arrêté/);
    while (ours().length < 2) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 1500));
    spawnSync("pkill", ["-9", "-o", "-f", "piece-worker"]);
    await failed;
    await new Promise((r) => setTimeout(r, 500));
    expect(ours()).toEqual([]);
    expect(await readdir(dir)).not.toContain("killed.mp4");
  });
});
