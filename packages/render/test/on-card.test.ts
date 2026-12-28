import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gradeCube, gradeKey } from "@cutkiller/color";
import { parseEdl, type VideoClip } from "@cutkiller/core";
import { ffmpeg, ffmpegBin } from "@cutkiller/media";
import { createCanvas } from "canvas";
import { beforeAll, describe, expect, it } from "vitest";
import { TexturePainter } from "../src";
import { CardError } from "../src/encoder";
import { Passes } from "../src/gl-passes";
import { GlGrader, lanczos, readCube } from "../src/grade-gl";
import { decoderArgs, decoderChain } from "../src/video";

const [W, H] = [640, 360];
const grader = GlGrader.create();
const color = { exposureEv: 0.2, balance: [1.05, 1, 0.94], why: { kind: "look-only" } };
let dir: string;

/** Largest difference between two pictures, and how alike they are (dB). */
function compare(a: Uint8Array | Uint8ClampedArray, b: Uint8Array | Uint8ClampedArray) {
  expect(a.length).toBe(b.length);
  let [worst, sum] = [0, 0];
  for (let i = 0; i < a.length; i++) {
    const d = (a[i] as number) - (b[i] as number);
    worst = Math.max(worst, Math.abs(d));
    sum += d * d;
  }
  return { worst, db: 10 * Math.log10(65025 / Math.max(1e-9, sum / a.length)) };
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "ck-card-"));
  await ffmpeg([
    ...["-v", "error", "-f", "lavfi", "-i", `testsrc2=s=${W}x${H}:r=30:d=1`, "-vf", "noise=alls=12:allf=t"],
    ...["-pix_fmt", "yuv420p", "-crf", "12", "-y", join(dir, "a.mp4")],
  ]);
});

describe.skipIf(!grader)("image finie par la carte graphique, comme par FFmpeg", () => {
  it.each<[string, object]>([
    ["plein cadre", {}],
    ["zoomé, au pixel impair près", { transform: { scale: 1.13, x: -0.031, y: 0.017 } }],
    ["agrandi et rendu net", { transform: { scale: 1.4, x: 0.1, y: -0.05 } }],
    ["réduit dans une case", { box: { x: 0.1, y: 0.1, w: 0.37, h: 0.61 } }],
  ])("%s", async (_, more) => {
    const parsed = parseEdl({
      version: "1.6.0",
      output: { format: "long", width: W, height: H, fps: 30, video: { bitrateMbps: 8 }, audio: {} },
      sources: { a: { path: "a.mp4", durationS: 1, width: W, height: H, hasAudio: false } },
      video: [{ id: "main", clips: [{ id: "c", source: "a", in: 0.2, out: 0.5, at: 0, color, ...more }] }],
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const { edl } = parsed;
    const clip = edl.video[0]?.clips[0] as VideoClip;
    const cube = join(dir, "g.cube");
    await writeFile(cube, gradeCube(undefined, [1.2, 1.14, 1.07], "g"));
    const looks = new Map([[gradeKey(clip.color as NonNullable<typeof clip.color>), cube]]);
    const { card, width, height } = decoderChain(edl, clip, dir, 1, looks);
    if (!card) throw new Error("ce plan doit pouvoir passer par la carte");
    const first = (onCard: boolean, bytes: number) => {
      const args = decoderArgs(edl, clip, dir, 1, looks, undefined, onCard);
      const { stdout, stderr } = spawnSync(ffmpegBin(), args, { maxBuffer: 1e9 });
      if (stdout.length < bytes) throw new Error(`pas d'image : ${stderr}`);
      return stdout.subarray(0, bytes);
    };
    const { from, sharpen } = card;
    const finisher = grader?.open({
      ...{ from, to: { w: width, h: height }, sharpen },
      cube: () => readFileSync(card.cube, "utf8"),
    });
    const out = new Uint8Array(4 * width * height);
    finisher?.run(first(true, 4 * from.w * from.h), out);
    finisher?.dispose();
    const { worst, db } = compare(out, first(false, out.length));
    expect(db).toBeGreaterThan(50);
    expect(worst).toBeLessThanOrEqual(12);
  });

  it("grain, vignette, bandes et halos : à quelques niveaux près", () => {
    const paint = (onCard: boolean, texture: object) => {
      const c = createCanvas(W, H);
      const ctx = c.getContext("2d");
      const sky = ctx.createLinearGradient(0, 0, W, H);
      for (const [at, tone] of [
        [0, "#102030"],
        [0.6, "#c08050"],
        [1, "#fff8e0"],
      ] as const)
        sky.addColorStop(at, tone);
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#fff";
      ctx.fillRect(200, 120, 60, 80);
      const painter = new TexturePainter(texture as never, W, H, onCard);
      painter.paint(ctx, 41);
      painter.dispose();
      return ctx.getImageData(0, 0, W, H).data;
    };
    const none = { grain: 0, vignette: 0, halation: 0, bloom: 0 };
    const exact = { ...none, grain: 0.07, vignette: 0.35, letterbox: 2.39 };
    expect(compare(paint(true, exact), paint(false, exact)).worst).toBeLessThanOrEqual(1);
    const film = { ...exact, halation: 0.35, bloom: 0.5 };
    expect(compare(paint(true, film), paint(false, film)).db).toBeGreaterThan(48);
  });
});

describe.skipIf(!grader)("carte graphique en panne", () => {
  it("une erreur est dite, jamais une image noire", () => {
    const gl = Passes.with((p) => p) as Passes;
    const small = gl.target(4, 4);
    gl.read(small, new Uint8Array(64));
    // More than any card has: what a full memory answers.
    gl.texture(1 << 20, 1 << 20);
    expect(() => gl.read(small, new Uint8Array(64))).toThrow(CardError);
    gl.dispose();
  });
});

describe("tables de la carte graphique", () => {
  it("lanczos : chaque pixel pèse 1 en tout, et rien ne bouge à taille égale", () => {
    for (const [from, to] of [
      [1920, 2070],
      [1920, 700],
      [7, 7],
    ] as const) {
      const { taps, table } = lanczos(from, to);
      for (let x = 0; x < to; x++) {
        let sum = 0;
        for (let i = 1; i <= taps; i++) sum += table[i * to + x] as number;
        expect(sum).toBeCloseTo(1, 5);
      }
    }
  });

  it("une table de couleurs tronquée est refusée", () => {
    const cube = gradeCube(undefined, [1, 1, 1], "g");
    expect(readCube(cube).colours).toHaveLength(4 * readCube(cube).n ** 3);
    expect(() => readCube(cube.slice(0, cube.length / 2))).toThrow("illisible");
  });
});
