import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Edl, parseEdl } from "@cutkiller/core";
import { ffmpeg } from "@cutkiller/media";
import { matteName } from "@cutkiller/motion";
import { PresetRegistry } from "@cutkiller/style";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { withoutPerson } from "../src/motion/depth";
import { renderVideo } from "../src/video";

const [W, H] = [180, 320];
let dir: string;
let registry: PresetRegistry;
beforeAll(async () => {
  registry = await PresetRegistry.load();
  dir = await mkdtemp(join(tmpdir(), "ck-depth-"));
  await mkdir(join(dir, "mattes"));
  const make = (...args: string[]) => ffmpeg(["-v", "error", "-f", "lavfi", "-i", ...args]);
  // A red person, from 40 % of the height, on blue.
  await make(
    `color=blue:s=${W}x${H}:r=30,drawbox=x=60:y=128:w=60:h=192:color=red:t=fill`,
    ...["-t", "2", "-pix_fmt", "yuv420p", "-qp", "0", join(dir, "s.mp4")],
  );
  await make("anullsrc", "-t", "2", join(dir, "a.wav"));
  await make(
    `color=black:s=${W}x${H}:r=30,drawbox=x=60:y=128:w=60:h=192:color=white:t=fill`,
    ...["-frames:v", "40", "-pix_fmt", "gray", "-c:v", "ffv1", join(dir, "made.mkv")],
  );
});
afterAll(() => rm(dir, { recursive: true, force: true }));

const edit = (matte: string | undefined, change: object = {}): Edl => {
  const parsed = parseEdl({
    version: "1.7.0",
    output: {
      ...{ format: "short", width: W, height: H, fps: 30, theme: "editorial@1" },
      ...{ video: { bitrateMbps: 8 }, audio: {} },
      captions: { safeArea: { top: 0, bottom: 0, left: 0, right: 0 }, placement: { x: 0.5, y: 0.8 } },
    },
    sources: { s: { path: "s.mp4", durationS: 2, hasAudio: false, width: W, height: H } },
    video: [{ id: "main", clips: [{ id: "c", source: "s", in: 0, out: 1.5, at: 0, ...change }] }],
    graphics: [
      {
        ...{ id: "claude-1", type: "motion", fromFrame: 0, toFrame: 40, zone: "full", origin: "claude" },
        ...{ box: { x: 0.05, y: 0.1, w: 0.9, h: 0.8 }, cues: [0], hides: [] },
        content: { model: "headline", align: "center", lines: [{ text: "Mot", voice: "accent" }] },
        ...(matte && {
          depth: { matte, shift: 0, scale: 1, hero: { x: 0.1, y: 0.25, w: 0.8, h: 0.35 } },
        }),
      },
    ],
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  return parsed.edl;
};

/** One frame of the render, as RGB. */
async function frame(edl: Edl, n = 25) {
  const out = join(dir, "o.mp4");
  await renderVideo(edl, dir, join(dir, "a.wav"), out, registry);
  const raw = join(dir, "f.rgb");
  const pick = ["-vf", `select=eq(n\\,${n})`, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", raw];
  await ffmpeg(["-v", "error", "-y", "-i", out, ...pick]);
  const data = await readFile(raw);
  const at = (x: number, y: number) => [...data.subarray(3 * (y * W + x), 3 * (y * W + x) + 3)];
  return { data, at };
}

describe("a title in the depth of the shot", () => {
  it("writes behind the person, over the shot without them", async () => {
    const named = matteName(edit("x.mkv"), 0, 40) as string;
    await ffmpeg([
      "-v",
      "error",
      "-y",
      "-i",
      join(dir, "made.mkv"),
      "-c",
      "copy",
      join(dir, "mattes", named),
    ]);
    const { at, data } = await frame(edit(`mattes/${named}`));
    // The person stays in front, in their own colours, all over the word.
    for (const y of [150, 170, 185]) expect(at(90, y)[0], `${y}`).toBeGreaterThan(130);
    for (const y of [150, 170, 185]) expect(at(90, y)[1], `${y}`).toBeLessThan(60);
    // Letters on each side of them, none in the middle of the person.
    const bright = (x0: number, x1: number, y0: number, y1: number) => {
      let n = 0;
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const [, g = 0] = at(x, y);
          if (g > 110) n++;
        }
      return n;
    };
    expect(bright(5, 58, 80, 192)).toBeGreaterThan(150);
    expect(bright(122, 175, 80, 192)).toBeGreaterThan(80);
    expect(bright(66, 114, 136, 192)).toBe(0);
    expect(data.length).toBe(3 * W * H);
  });

  it("falls back on the ordinary layout, and says so, without its matte or once the edit has changed", async () => {
    const flat = await frame(edit(undefined));
    const told = vi.spyOn(console, "error").mockImplementation(() => {});
    const missing = await frame(edit("mattes/0123456789abcdef.mkv"));
    expect(told.mock.calls.flat().join()).toContain("posé à plat");
    expect(missing.data.equals(flat.data)).toBe(true);
    const named = matteName(edit("x.mkv"), 0, 40) as string;
    const moved = { in: 0.2, out: 1.7 };
    const stale = await frame(edit(`mattes/${named}`, moved));
    told.mockRestore();
    expect(stale.data.equals((await frame(edit(undefined, moved))).data)).toBe(true);
  });
});

describe("the shot without the person", () => {
  it("keeps what is seen, and fills what they hide with what is around", () => {
    const [w, h] = [32, 32];
    const shot = new Uint8ClampedArray(4 * w * h);
    const alpha = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const hidden = i % w >= 10 && i % w < 20 && i >= 8 * w;
      shot.set(hidden ? [255, 0, 0, 255] : [0, 0, 200, 255], 4 * i);
      alpha[i] = Number(hidden);
    }
    const [r, , b] = withoutPerson(shot, alpha, w, h) as [Float32Array, Float32Array, Float32Array];
    expect(Math.max(...r)).toBeLessThan(1);
    expect(Math.min(...b)).toBeGreaterThan(195);
    expect(Math.max(...b)).toBeLessThan(205);
  });
});
