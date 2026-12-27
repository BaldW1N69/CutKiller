import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Edl, parseEdl } from "@cutkiller/core";
import { ffmpeg } from "@cutkiller/media";
import { matteName } from "@cutkiller/motion";
import { PresetRegistry, themeOf } from "@cutkiller/style";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { setSpeed, withoutPerson } from "../src/motion/depth";
import { Space } from "../src/space";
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

const edit = (matte: string | undefined, change: object = {}, beside?: object): Edl => {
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
        ...(matte && beside && { aside: { matte, ...beside } }),
        ...(matte &&
          !beside && {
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

/** Largest difference between two pictures: at a constant bitrate, the encoder never gives twice the same. */
const apart = (a: Buffer, b: Buffer) =>
  a.reduce(
    (most, v, i) => Math.max(most, Math.abs(v - (b[i] as number))),
    Number(a.length !== b.length) * 255,
  );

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

  it("is the same when the edit is drawn from the title on, in the middle of a shot, the person moving", async () => {
    const make = (...args: string[]) => ffmpeg(["-v", "error", "-y", "-f", "lavfi", "-i", ...args]);
    await make(
      `testsrc2=s=${W}x${H}:r=30`,
      ...["-t", "2", "-pix_fmt", "yuv420p", "-qp", "0", join(dir, "moving.mp4")],
    );
    const edl = edit("x.mkv");
    edl.sources = { s: { ...edl.sources.s, path: "moving.mp4" } } as Edl["sources"];
    const [g] = edl.graphics;
    if (g?.type !== "motion" || !g.depth) throw new Error("no title");
    g.fromFrame = 12;
    const named = matteName(edl, 12, 40) as string;
    await make(
      `color=black:s=${W}x${H}:r=30,geq=lum='255*between(X,20+2*N,80+2*N)*gt(Y,128)'`,
      ...["-frames:v", "40", "-pix_fmt", "gray", "-c:v", "ffv1", join(dir, "mattes", named)],
    );
    g.depth.matte = `mattes/${named}`;
    const drawn = async (from: number, to: number) => {
      const frames: Buffer[] = [];
      const onFrame = (_: number, f: Buffer) => frames.push(Buffer.from(f));
      const part = { from, to, onFrame };
      await renderVideo(edl, dir, undefined, join(dir, "part.mp4"), registry, undefined, undefined, part);
      return frames;
    };
    const whole = await drawn(0, 45);
    const parts = [...(await drawn(0, 12)), ...(await drawn(12, 40)), ...(await drawn(40, 45))];
    expect(parts.map((f, i) => f.equals(whole[i] as Buffer))).toEqual(whole.map(() => true));
    // The person does move, and is seen in front of the word.
    expect((whole[20] as Buffer).equals(whole[30] as Buffer)).toBe(false);
  });

  it("draws a line by hand first: the words come out of it, and it stays under them", async () => {
    const named = matteName(edit("x.mkv"), 0, 40) as string;
    const made = edit(`mattes/${named}`);
    const [g] = made.graphics;
    if (g?.type !== "motion" || !g.depth) throw new Error("no title");
    const stroke = { ...g, cues: [15], depth: { ...g.depth, enter: "stroke" as const } };
    const lit = async (n: number) => {
      const { at } = await frame({ ...made, graphics: [stroke] }, n);
      const count = (y0: number, y1: number) => {
        let k = 0;
        for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) if ((at(x, y)[1] ?? 0) > 110) k++;
        return k;
      };
      return { words: count(70, 192), line: count(198, 216) };
    };
    const [before, after] = [await lit(14), await lit(33)];
    expect(before.line).toBeGreaterThan(40);
    expect(before.words).toBe(0);
    expect(after.words).toBeGreaterThan(200);
    expect(after.line).toBeGreaterThan(40);
  });

  it("draws the strong words in 3D: thick letters that turn into place, or a view that moves", async () => {
    const named = matteName(edit("x.mkv"), 0, 40) as string;
    const made = edit(`mattes/${named}`);
    const [g] = made.graphics;
    if (g?.type !== "motion" || !g.depth) throw new Error("no title");
    const accent = (await frame(made)).data;
    for (const space of ["volume", "camera"] as const) {
      const solid = { ...g, depth: { ...g.depth, space } };
      const [turning, set] = [
        await frame({ ...made, graphics: [solid] }, 8),
        await frame({ ...made, graphics: [solid] }, 30),
      ];
      const lit = ({ at }: typeof set) => {
        let n = 0;
        for (let y = 80; y < 192; y++) for (let x = 5; x < 175; x++) if ((at(x, y)[1] ?? 0) > 110) n++;
        return n;
      };
      expect(lit(set), space).toBeGreaterThan(200);
      expect(apart(turning.data, set.data), space).toBeGreaterThan(80);
      // Not the flat title: that is what is drawn without an OpenGL.
      expect(apart(accent, (await frame({ ...made, graphics: [solid] })).data), space).toBeGreaterThan(80);
      // The person stays in front.
      expect(set.at(90, 170)[0], space).toBeGreaterThan(130);
      expect(set.at(90, 170)[1], space).toBeLessThan(60);
    }
  });

  it("floats screens around the person: behind them, and in front of a shoulder", async () => {
    const named = matteName(edit("x.mkv"), 0, 40) as string;
    const made = edit(`mattes/${named}`);
    await ffmpeg([
      ...["-v", "error", "-y", "-f", "lavfi", "-i", "color=lime:s=160x90:r=30", "-t", "2"],
      ...["-pix_fmt", "yuv420p", "-qp", "0", join(dir, "green.mp4")],
    ]);
    await ffmpeg([
      ...["-v", "error", "-y", "-f", "lavfi", "-i", "color=yellow:s=160x90", "-frames:v", "1"],
      join(dir, "yellow.png"),
    ]);
    const graphics = [
      {
        ...{ id: "auto-space-1", type: "space" as const, fromFrame: 0, toFrame: 40 },
        stand: { matte: `mattes/${named}`, shift: 0, scale: 1, x: 0 },
        scene: {
          model: "screens" as const,
          panels: [
            // Across the person, behind them: they hide its middle.
            { src: "green.mp4", in: 0, front: false, box: { x: 0.1, y: 0.42, w: 0.8, h: 0.2 } },
            { src: "yellow.png", front: true, box: { x: 0.1, y: 0.75, w: 0.8, h: 0.15 } },
          ],
        },
      },
    ];
    const { at } = await frame({ ...made, graphics }, 28);
    const [red, green] = [at(90, 165), at(35, 165)];
    expect(red[0]).toBeGreaterThan(130);
    expect(red[1]).toBeLessThan(80);
    expect(green[1]).toBeGreaterThan(150);
    expect(green[0]).toBeLessThan(90);
    const [r = 0, g = 0, b = 255] = at(90, 264);
    expect(Math.min(r, g)).toBeGreaterThan(150);
    expect(b).toBeLessThan(90);
    // Not there yet at the first frame.
    const first = await frame({ ...made, graphics }, 0);
    expect(first.at(35, 165)[1]).toBeLessThan(80);
    // Without an OpenGL, the shot alone, and a word about it.
    const told = vi.spyOn(console, "error").mockImplementation(() => {});
    const none = vi.spyOn(Space, "open").mockResolvedValue(undefined);
    const plain = await frame({ ...made, graphics }, 28);
    none.mockRestore();
    expect(told.mock.calls.flat().join()).toContain("OpenGL");
    told.mockRestore();
    expect(apart(plain.data, (await frame({ ...made, graphics: [] }, 28)).data)).toBeLessThan(8);
  });

  it("puts a thing in space behind the person, which grows into place", async () => {
    const named = matteName(edit("x.mkv"), 0, 40) as string;
    const made = edit(`mattes/${named}`);
    const show = (object: string, f: number) =>
      frame(
        {
          ...made,
          graphics: [
            {
              ...{ id: "auto-space-1", type: "space" as const, fromFrame: 0, toFrame: 40 },
              stand: { matte: `mattes/${named}`, shift: 0, scale: 1, x: 0 },
              scene: {
                model: "object" as const,
                object: object as "heart",
                sign: "$",
                box: { x: 0.05, y: 0.35, w: 0.9, h: 0.5 },
              },
            },
          ],
        } as never,
        f,
      );
    const plain = await frame({ ...made, graphics: [] }, 28);
    for (const object of ["earth", "rocket", "coin", "clock", "heart"]) {
      const set = await show(object, 28);
      expect(apart(set.data, plain.data), object).toBeGreaterThan(8);
      // The person stays in front.
      const [r = 0, g = 255] = set.at(90, 200);
      expect(r, object).toBeGreaterThan(130);
      expect(g, object).toBeLessThan(80);
    }
    expect((await show("heart", 0)).at(35, 165)[0]).toBeLessThan(60);
    expect((await show("heart", 28)).at(35, 165)[0]).toBeGreaterThan(120);
  });

  it("goes fast when the person makes room, then hardly moves", () => {
    const beside = { shift: 0.2, scale: 0.8, enter: "rise", box: { x: 0.05, y: 0.05, w: 0.9, h: 0.4 } };
    const [g] = edit("mattes/x.mkv", {}, beside).graphics;
    if (!g) throw new Error("no title");
    const speed = (f: number, name = "editorial@1") =>
      setSpeed(g, f, { W: 1080, H: 1920, fps: 30, theme: themeOf(registry, name) }, true);
    expect(Math.max(...[1, 2, 3].map((f) => speed(f)))).toBeGreaterThan(30);
    expect(speed(28)).toBeLessThan(3);
    // In a theme that keeps still, everything is there from the start.
    expect(speed(2, "cinema@1")).toBe(0);
  });

  it("sets a drawing in the shot, over a person who comes down, then lets it leave the way of the cut", async () => {
    const named = matteName(edit("x.mkv"), 0, 40) as string;
    const made = edit(
      `mattes/${named}`,
      {},
      {
        ...{ shift: 0.2, scale: 0.8, enter: "rise", leave: "left" },
        box: { x: 0.05, y: 0.05, w: 0.9, h: 0.4 },
      },
    );
    const { at } = await frame(made);
    const lit = (see: typeof at, x0: number, x1: number) => {
      let n = 0;
      for (let y = 16; y < 144; y++) for (let x = x0; x < x1; x++) if ((see(x, y)[1] ?? 0) > 110) n++;
      return n;
    };
    expect(lit(at, 0, W)).toBeGreaterThan(150);
    // From 40 % of the height, they now start at 72 %; the shot shows around them, a little darker.
    expect(at(90, 218)[0]).toBeLessThan(60);
    expect(at(90, 250)[0]).toBeGreaterThan(130);
    expect(at(10, 100)[2]).toBeGreaterThan(60);
    const gone = (await frame(made, 38)).at;
    expect(lit(gone, 90, W)).toBeLessThan(lit(at, 90, W) / 2);
  });

  it("shrinks a shot to its window, the head of the person out of it", async () => {
    const named = matteName(edit("x.mkv"), 0, 40) as string;
    const window = { box: { x: 0, y: 0.5, w: 1, h: 0.4 }, view: { x: 0, y: 0.45, w: 1, h: 0.4 } };
    const { at } = await frame(
      edit(
        `mattes/${named}`,
        {},
        { shift: 0, scale: 1, enter: "stroke", box: { x: 0.05, y: 0.05, w: 0.9, h: 0.3 }, window },
      ),
    );
    const dark = (c: number[]) => Math.max(...c) < 60;
    // The night above and below, the picture between.
    expect(dark(at(8, 150))).toBe(true);
    expect(dark(at(8, 312))).toBe(true);
    expect(at(8, 175)[2]).toBeGreaterThan(130);
    // They start 5 % of the height over its edge.
    expect(at(90, 152)[0]).toBeGreaterThan(130);
    expect(dark(at(90, 136))).toBe(true);
  });

  it("lets a title go before its person comes back over its place", async () => {
    const named = matteName(edit("x.mkv"), 0, 40) as string;
    const box = { x: 0.05, y: 0.05, w: 0.9, h: 0.4 };
    const beside = { matte: `mattes/${named}`, shift: 0.2, scale: 0.8, box, enter: "rise" };
    const parsed = parseEdl({
      ...edit(undefined),
      graphics: [
        {
          ...{ id: "t", type: "title", fromFrame: 0, toFrame: 40, aside: beside },
          lines: [{ accent: true, words: [{ text: "MOT", fromFrame: 0 }] }],
        },
      ],
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const made = parsed.edl;
    const lit = async (n: number) => {
      const { at } = await frame(made, n);
      let count = 0;
      for (let y = 16; y < 120; y++) for (let x = 0; x < W; x++) if ((at(x, y)[1] ?? 0) > 110) count++;
      return count;
    };
    expect(await lit(25)).toBeGreaterThan(100);
    expect(await lit(37)).toBe(0);
  });

  it("falls back on the ordinary layout, and says so, without its matte or once the edit has changed", async () => {
    const flat = await frame(edit(undefined));
    const told = vi.spyOn(console, "error").mockImplementation(() => {});
    const missing = await frame(edit("mattes/0123456789abcdef.mkv"));
    expect(told.mock.calls.flat().join()).toContain("posé à plat");
    expect(apart(missing.data, flat.data)).toBeLessThan(8);
    const named = matteName(edit("x.mkv"), 0, 40) as string;
    const moved = { in: 0.2, out: 1.7 };
    const stale = await frame(edit(`mattes/${named}`, moved));
    told.mockRestore();
    expect(apart(stale.data, (await frame(edit(undefined, moved))).data)).toBeLessThan(8);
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
