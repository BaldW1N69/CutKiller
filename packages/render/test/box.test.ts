import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Edl, EdlSchema, parseEdl, rampOffsets, type VideoClip } from "@cutkiller/core";
import { ffmpeg } from "@cutkiller/media";
import { beforeAll, describe, expect, it } from "vitest";
import { type RenderLog, render } from "../src";
import { decoderChain } from "../src/video";

const [W, H] = [216, 384];
const output = {
  format: "short" as const,
  width: W,
  height: H,
  fps: 30,
  video: { bitrateMbps: 6 },
  audio: {},
};

describe("decoder of a cell", () => {
  const chain = (o: Record<string, unknown>) => {
    const edl: Edl = EdlSchema.parse({
      version: "1.7.0",
      output: { ...output, width: 1080, height: 1920 },
      sources: { s: { path: "s.mp4", width: 1920, height: 1080 } },
      video: [{ id: "main", clips: [{ id: "c1", source: "s", in: 0, out: 1, at: 0, ...o }] }],
    });
    return decoderChain(edl, edl.video[0]?.clips[0] as VideoClip, "/tmp");
  };

  it("decodes at the size of its rectangle, in its shape", () => {
    const cell = chain({ box: { x: 0, y: 0, w: 1 / 6, h: 1 } });
    expect([cell.width, cell.height]).toEqual([180, 1920]);
    expect(cell.vf).toContain("scale=180:1920:");
    expect(cell.vf).toContain("min(iw,ih*180/1920)");
    expect(chain({}).vf).toContain("min(iw,ih*1080/1920)");
  });

  it("decodes a single picture of a frozen clip", () => {
    expect(chain({ freeze: true }).duration).toBeLessThan(2 / 30);
  });
});

describe("a raised shot (FFmpeg)", () => {
  it("shows the picture higher, over its own reflection in the dark", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-raise-"));
    // White, with a red band from 50 % to 75 % of the height.
    const band = `color=white:s=${W}x${H}:r=30,drawbox=x=0:y=${H / 2}:w=${W}:h=${H / 4}:color=red:t=fill`;
    const to = ["-t", "0.5", "-pix_fmt", "yuv420p", "-qp", "0", join(dir, "s.mp4")];
    await ffmpeg(["-v", "error", "-f", "lavfi", "-i", band, ...to]);
    const edl: Edl = EdlSchema.parse({
      version: "1.7.0",
      output,
      sources: { s: { path: "s.mp4", width: W, height: H } },
      video: [{ id: "main", clips: [{ id: "c1", source: "s", in: 0, out: 0.4, at: 0, raise: 0.125 }] }],
    });
    const { input, vf } = decoderChain(edl, edl.video[0]?.clips[0] as VideoClip, dir);
    const raw = join(dir, "f.rgb");
    const last = ["-vf", `${vf},format=rgb24`, "-frames:v", "8", "-f", "rawvideo", raw];
    await ffmpeg(["-v", "error", "-y", ...input, ...last]);
    const data = await readFile(raw);
    expect(data.length).toBe(8 * W * H * 3);
    // The last picture as well as the first.
    for (const f of [0, 7]) {
      const at = (y: number) => {
        const i = ((f * H + Math.round(y * H)) * W + W / 2) * 3;
        return [...data.subarray(i, i + 3)] as [number, number, number];
      };
      expect(at(0.3)[1], "white above").toBeGreaterThan(240);
      expect(at(0.4)[1], "the band an eighth higher").toBeLessThan(40);
      expect(at(0.4)[0]).toBeGreaterThan(200);
      expect(at(0.66)[1], "white under the band").toBeGreaterThan(200);
      expect(Math.max(...at(0.98)), "dark at the bottom").toBeLessThan(60);
    }
  });
});

describe("cells and frozen clips (FFmpeg)", () => {
  let dir: string;
  let log: RenderLog;
  /** RGB pixels of every frame of the render. */
  let frames: Buffer;

  const pixel = (f: number, x: number, y: number) => {
    const i = ((f * H + y) * W + x) * 3;
    return [...frames.subarray(i, i + 3)];
  };
  const colour = (p: number[]) => {
    const [r, g, b] = p.map((v) => (v > 170 ? 1 : v < 80 ? 0 : 9));
    return (
      ({ "100": "red", "010": "green", "001": "blue", "000": "black" } as Record<string, string>)[
        `${r}${g}${b}`
      ] ?? p.join(",")
    );
  };
  const difference = (a: number, b: number, y0: number, y1: number) => {
    let sum = 0;
    const from = y0 * W * 3;
    const to = y1 * W * 3;
    for (let i = from; i < to; i++)
      sum += Math.abs((frames[a * W * H * 3 + i] as number) - (frames[b * W * H * 3 + i] as number));
    return sum / (to - from);
  };

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "ck-box-"));
    const make = (name: string, lavfi: string, vf = "null") =>
      ffmpeg([
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        lavfi,
        "-vf",
        `${vf},format=yuv420p`,
        "-y",
        join(dir, name),
      ]);
    await Promise.all([
      ...["red", "0x00ff00", "blue"].map((c, i) =>
        make(`c${i}.mp4`, `color=c=${c}:size=640x360:rate=30:duration=1`),
      ),
      make("moving.mp4", "testsrc2=size=640x360:rate=30:duration=1"),
      // Stored 640×360, red on the left; vertical 360×640, red on top.
      make("lying.mp4", "color=c=blue:size=640x360:rate=30:duration=1", "drawbox=w=320:h=360:c=red:t=fill"),
      make("tall.mp4", "color=c=blue:size=360x640:rate=30:duration=1", "drawbox=w=360:h=320:c=red:t=fill"),
    ]);
    // Shown turned a quarter counter-clockwise: red at the bottom.
    await ffmpeg([
      "-v",
      "error",
      "-display_rotation",
      "90",
      "-i",
      join(dir, "lying.mp4"),
      "-c",
      "copy",
      "-y",
      join(dir, "turned.mp4"),
    ]);

    const source = (path: string, width = 640, height = 360) => ({
      path,
      durationS: 1,
      width,
      height,
      hasAudio: false,
    });
    // Top quarter: three columns. Then a turned band, a vertical band, a frozen band.
    const column = (i: number) => ({ x: i / 3, y: 0, w: 1 / 3, h: 0.25 });
    const clip = (id: string, src: string, box: unknown, o = {}) => ({
      id,
      clip: { id, source: src, in: 0, out: 1, at: 0, box, ...o },
    });
    const cells = [
      clip("a", "r", column(0)),
      clip("b", "g", column(1), { transform: { scale: 1.3 } }),
      clip("c", "bl", column(2)),
      clip("d", "turned", { x: 0, y: 0.25, w: 1, h: 0.25 }),
      clip("e", "tall", { x: 0, y: 0.5, w: 1, h: 0.25 }),
      clip("f", "m", { x: 0, y: 0.75, w: 1, h: 0.25 }, { freeze: true, in: 0, out: 1 }),
    ];
    const parsed = parseEdl({
      version: "1.7.0",
      output,
      sources: {
        r: source("c0.mp4"),
        g: source("c1.mp4"),
        bl: source("c2.mp4"),
        m: source("moving.mp4"),
        turned: source("turned.mp4", 360, 640),
        tall: source("tall.mp4", 360, 640),
      },
      video: cells.map((c) => ({ id: `t-${c.id}`, clips: [c.clip] })),
      keyframes: [
        {
          target: "b.scale",
          keys: [
            { frame: 0, value: 1.3 },
            { frame: 29, value: 1.3, ease: "ease-in-out-cubic" },
          ],
        },
      ],
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const out = join(dir, "out.mp4");
    log = await render(parsed.edl, { baseDir: dir, outPath: out });
    const raw = join(dir, "out.rgb");
    await ffmpeg([
      "-v",
      "error",
      "-i",
      out,
      "-vf",
      "scale=in_color_matrix=bt709:in_range=tv,format=rgb24",
      "-f",
      "rawvideo",
      "-y",
      raw,
    ]);
    frames = await readFile(raw);
  }, 60_000);

  it("fills each column to its edges, a zoomed one not spilling over", () => {
    for (const f of [0, 29]) {
      for (const [x0, name] of [
        [0, "red"],
        [72, "green"],
        [144, "blue"],
      ] as const)
        for (const x of [x0 + 2, x0 + 69])
          for (const y of [2, 93]) expect([f, x, y, colour(pixel(f, x, y))]).toEqual([f, x, y, name]);
    }
  });

  it("fills a band with a turned or a vertical source, the right way up", () => {
    for (const x of [2, W - 3]) {
      expect(colour(pixel(5, x, 98))).toBe("blue");
      expect(colour(pixel(5, x, 189))).toBe("red");
      expect(colour(pixel(5, x, 194))).toBe("red");
      expect(colour(pixel(5, x, 285))).toBe("blue");
    }
  });

  it("shows a frozen clip as one picture, none held for want of source", () => {
    expect(difference(0, 29, 290, H - 2)).toBeLessThan(3);
    expect(log.heldFrames).toBe(0);
    expect(log.warnings).toEqual([]);
  });
});

describe("a changing speed (FFmpeg)", () => {
  it("shows the source where the ramp says, for as many frames as without it", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-ramp-"));
    // Its grey tells the time: 40 a second.
    const clock = `color=black:s=64x64:r=60,format=gray,geq=lum='16+40*T',format=yuv420p`;
    await ffmpeg(["-v", "error", "-f", "lavfi", "-i", clock, "-t", "5", "-qp", "0", join(dir, "s.mp4")]);
    const ramp = { enter: 2.6, hold: 0.5, leave: 2.6 };
    const edl: Edl = EdlSchema.parse({
      version: "1.7.0",
      output: { ...output, width: 64, height: 64 },
      sources: { s: { path: "s.mp4", width: 64, height: 64 } },
      video: [{ id: "main", clips: [{ id: "c1", source: "s", in: 1, out: 2.5, at: 0, ramp }] }],
    });
    const clip = edl.video[0]?.clips[0] as VideoClip;
    const offsets = rampOffsets(clip, 30);
    for (const head of [0, 6]) {
      const { input, vf, duration } = decoderChain(edl, clip, dir, 1, new Map(), { head, tail: 0 });
      const raw = join(dir, `f${head}.gray`);
      const out = ["-t", duration.toFixed(6), "-vf", `${vf},format=gray`, "-f", "rawvideo", raw];
      await ffmpeg(["-v", "error", "-y", ...input, ...out]);
      const data = await readFile(raw);
      expect(data.length / 4096).toBeGreaterThanOrEqual(45 + head);
      for (const f of [0, 5, 22, 40, 44]) {
        const time = ((data[(f + head) * 4096 + 2080] as number) - 16) / 40;
        expect(Math.abs(time - 1 - (offsets[f] as number)), `head ${head}, frame ${f}`).toBeLessThan(0.08);
      }
    }
  });
});
