import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { CaptionTimeline } from "@cutkiller/captions";
import { type Edl, parseEdl } from "@cutkiller/core";
import { PresetRegistry, themeOf } from "@cutkiller/style";
import { createCanvas } from "canvas";
import { describe, expect, it } from "vitest";
import { GraphicsPainter } from "../src";
import { renderGraphicLayers } from "../src/layers";

const registry = await PresetRegistry.load();
const [W, H] = [216, 384];

const edlOf = (graphics: unknown[], theme?: string): Edl => {
  const parsed = parseEdl({
    version: "1.6.0",
    output: {
      format: "short",
      ...(theme && { theme }),
      width: W,
      height: H,
      fps: 30,
      video: { bitrateMbps: 4 },
      audio: {},
    },
    sources: { s: { path: "s.png", still: true, hasAudio: false } },
    video: [{ id: "main", clips: [{ id: "c1", source: "s", in: 0, out: 4, at: 0 }] }],
    graphics,
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  return parsed.edl;
};

const LETTER = {
  id: "letter",
  type: "pop",
  text: "I",
  x: 0.5,
  y: 0.5,
  sizeRel: 0.3,
  fromFrame: 10,
  toFrame: 40,
};
const RING = {
  id: "ring",
  type: "motion",
  content: { model: "ring", percent: 65, label: "clients" },
  fromFrame: 30,
  toFrame: 60,
  cues: [32],
  zone: "full",
  box: { x: 0.07, y: 0.3, w: 0.86, h: 0.4 },
  origin: "manual",
  hides: [],
};

const workdir = () => mkdtemp(join(tmpdir(), "ck-layers-"));
const layersOf = async (edl: Edl, dir?: string) => {
  const baseDir = dir ?? (await workdir());
  const outDir = join(baseDir, "edit-calques");
  const problems: string[] = [];
  const layers = await renderGraphicLayers(edl, { baseDir, outDir, onProblem: (m) => problems.push(m) });
  return { layers, problems, outDir, baseDir };
};

const probe = (file: string) => {
  const r = spawnSync("ffprobe", ["-v", "error", "-count_frames", "-show_streams", "-of", "json", file], {
    encoding: "utf8",
  });
  return JSON.parse(r.stdout).streams[0] as Record<string, string>;
};

/** Every picture of a layer, as straight-alpha RGBA. */
const decode = (file: string) => {
  const r = spawnSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-i",
      file,
      "-vf",
      "scale=in_color_matrix=bt709:in_range=tv,format=rgba",
      "-f",
      "rawvideo",
      "pipe:1",
    ],
    { maxBuffer: 1 << 28 },
  );
  const size = W * H * 4;
  return Array.from({ length: r.stdout.length / size }, (_, i) =>
    r.stdout.subarray(i * size, (i + 1) * size),
  );
};
const pixel = (p: Buffer, x: number, y: number) => [...p.subarray((y * W + x) * 4, (y * W + x) * 4 + 4)];

/** What the final render draws of `edl`'s graphics over a picture, and that picture. */
const rendered = async (edl: Edl, f: number) => {
  const theme = edl.output.theme ? themeOf(registry, edl.output.theme) : undefined;
  const painter = new GraphicsPainter(edl, W, H, theme, new CaptionTimeline(edl, registry));
  await painter.load(".", () => {});
  const ctx = createCanvas(W, H).getContext("2d");
  ctx.quality = "good";
  const shot = ctx.createLinearGradient(0, 0, W, H);
  shot.addColorStop(0, "#205080");
  shot.addColorStop(1, "#D0A060");
  ctx.fillStyle = shot;
  ctx.fillRect(0, 0, W, H);
  const under = ctx.getImageData(0, 0, W, H).data;
  painter.draw(ctx, f);
  painter.close();
  return { under, over: ctx.getImageData(0, 0, W, H).data };
};

/** The layer over that picture against the final render: mean and largest difference. */
const difference = (layer: Buffer, r: { under: Uint8ClampedArray; over: Uint8ClampedArray }) => {
  let [sum, max, semi] = [0, 0, 0];
  for (let i = 0; i < layer.length; i += 4) {
    const a = (layer[i + 3] as number) / 255;
    if (a > 0.1 && a < 0.9) semi++;
    for (let c = 0; c < 3; c++) {
      const made = (layer[i + c] as number) * a + (r.under[i + c] as number) * (1 - a);
      const d = Math.abs(made - (r.over[i + c] as number));
      sum += d;
      max = Math.max(max, d);
    }
  }
  return { mean: sum / (W * H * 3), max, semi };
};

describe("graphics exported as transparent layers", () => {
  it("ProRes 4444 with alpha, exact to the frame, tagged like the render", async () => {
    const { layers, problems, outDir } = await layersOf(edlOf([LETTER]));
    expect(problems).toEqual([]);
    const file = layers.get("letter") as string;
    expect(file).toBe(join(outDir, "letter.mov"));
    const s = probe(file);
    expect(s.codec_name).toBe("prores");
    expect(s.pix_fmt).toMatch(/^yuva444p/);
    expect([s.width, s.height]).toEqual([W, H]);
    expect([s.nb_read_frames, s.r_frame_rate]).toEqual(["30", "30/1"]);
    expect([s.color_space, s.color_primaries, s.color_transfer]).toEqual(["bt709", "bt709", "bt709"]);

    const pictures = decode(file);
    // Mid-life: nothing in the corner, the letter solid.
    expect(pixel(pictures[15] as Buffer, 0, 0)[3]).toBe(0);
    expect(pixel(pictures[15] as Buffer, W / 2, H / 2)[3]).toBe(255);
    // Fading out, half transparent: the colour is brighter than its alpha, which a premultiplied
    // one never is.
    const [r, g, b, a] = pixel(pictures[27] as Buffer, W / 2, H / 2) as [number, number, number, number];
    expect(a).toBeGreaterThan(40);
    expect(a).toBeLessThan(215);
    expect(Math.min(r, g, b)).toBeGreaterThan(a + 10);
  });

  it("over the shot, a layer gives the pictures of the final render, soft edges included", async () => {
    const edl = edlOf([LETTER]);
    const { layers } = await layersOf(edl);
    const pictures = decode(layers.get("letter") as string);
    for (const k of [3, 15, 27]) {
      const d = difference(pictures[k] as Buffer, await rendered(edl, 10 + k));
      expect(d.semi, `frame ${k}`).toBeGreaterThan(20);
      expect(d.mean, `frame ${k}`).toBeLessThan(1);
      expect(d.max, `frame ${k}`).toBeLessThan(12);
    }
  });

  it("one clip per graphic, each alone though others are on screen with it", async () => {
    const top = { ...LETTER, id: "top", y: 0.15 };
    const edl = edlOf([top, { ...LETTER, id: "bottom", y: 0.85 }, RING], "cinema@1");
    const { layers } = await layersOf(edl);
    expect([...layers.keys()]).toEqual(["top", "bottom", "ring"]);
    expect(decode(layers.get("ring") as string)).toHaveLength(30);
    const alone = decode(layers.get("top") as string)[15] as Buffer;
    const lit = (from: number, to: number) => {
      for (let y = from; y < to; y++)
        for (let x = 0; x < W; x++) if ((pixel(alone, x, y)[3] as number) > 0) return true;
      return false;
    };
    expect([lit(0, H / 2), lit(H / 2, H)]).toEqual([true, false]);
  });

  it("a rational rate keeps the exact count", async () => {
    const edl = edlOf([{ ...LETTER, fromFrame: 0, toFrame: 7 }]);
    edl.output.fps = 30000 / 1001;
    const { layers } = await layersOf(edl);
    const s = probe(layers.get("letter") as string);
    expect([s.nb_read_frames, s.r_frame_rate]).toEqual(["7", "30000/1001"]);
  });

  it("what cannot be drawn is left out with a warning, the rest is written", async () => {
    const dir = await workdir();
    const check = JSON.parse(
      await readFile(resolve(import.meta.dirname, "../../../fixtures/lottie/check.json"), "utf8"),
    );
    await writeFile(join(dir, "code.json"), JSON.stringify({ ...check, extra: { x: "alert(1)" } }));
    const edl = edlOf([
      { id: "gone", type: "image", src: "gone.jpg", style: "full", fromFrame: 0, toFrame: 6 },
      {
        id: "trap",
        type: "lottie",
        src: "code.json",
        box: { x: 0, y: 0, w: 1, h: 1 },
        fromFrame: 0,
        toFrame: 6,
      },
      { ...LETTER, fromFrame: 0, toFrame: 6 },
    ]);
    const { layers, problems, outDir } = await layersOf(edl, dir);
    expect([...layers.keys()]).toEqual(["letter"]);
    expect(await readdir(outDir)).toEqual(["letter.mov"]);
    expect(problems.join("\n")).toMatch(/« gone ».*laissé de côté/);
    expect(problems.join("\n")).toMatch(/« trap ».*laissée de côté/);
  });

  it("file names stay inside the folder, one per graphic", async () => {
    const short = { ...LETTER, fromFrame: 0, toFrame: 3 };
    const edl = edlOf([short, { ...short, id: "Letter" }, { ...short, id: "x" }]);
    // Not an id the schema takes: the file name must not trust it.
    (edl.graphics[2] as { id: string }).id = "../../up";
    const { layers, outDir } = await layersOf(edl);
    expect(layers.size).toBe(3);
    const files = [...layers.values()];
    expect(files.every((f) => dirname(f) === outDir)).toBe(true);
    expect(new Set(files.map((f) => f.toLowerCase())).size).toBe(3);
  });

  it("no graphic: no folder", async () => {
    const { layers, outDir } = await layersOf(edlOf([]));
    expect(layers.size).toBe(0);
    expect(existsSync(outDir)).toBe(false);
  });
});
