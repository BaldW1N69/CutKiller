import { mkdtemp, readFile, stat, symlink, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEdl } from "@cutkiller/core";
import { ffmpeg } from "@cutkiller/media";
import { PresetRegistry } from "@cutkiller/style";
import { DotLottie } from "@lottiefiles/dotlottie-web";
import { createCanvas } from "canvas";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GraphicsPainter } from "../src";
import { LottieLayer } from "../src/lottie";
import { renderVideo } from "../src/video";

vi.mock(import("node:fs/promises"), async (original) => {
  const real = await original();
  return { ...real, stat: vi.fn(real.stat) as unknown as typeof real.stat };
});

const CHECK = fileURLToPath(new URL("../../../fixtures/lottie/check.json", import.meta.url));
const SIDE = 120;
let dir: string;
let check: Record<string, unknown>;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "ck-lottie-"));
  check = JSON.parse(await readFile(CHECK, "utf8"));
  // Any address but `data:` is an error, from the loading of the player on.
  const real = globalThis.fetch;
  vi.stubGlobal("fetch", (url: unknown, init?: RequestInit) => {
    if (!String(url).startsWith("data:")) throw new Error(`network: ${url}`);
    return real(url as string, init);
  });
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => vi.unstubAllGlobals());

/** An animation file: `check.json` with these fields changed. */
const file = async (name: string, change: Record<string, unknown>) => {
  await writeFile(join(dir, name), JSON.stringify({ ...check, ...change }));
  return join(dir, name);
};
const shot = (layer: LottieLayer, s: number) => {
  const ctx = createCanvas(SIDE, SIDE).getContext("2d");
  layer.draw(ctx, s, 0, 0);
  return Buffer.from(ctx.getImageData(0, 0, SIDE, SIDE).data);
};
const pixel = (px: Uint8Array | Uint8ClampedArray, x: number, y: number, w = SIDE) => [
  ...px.subarray((y * w + x) * 4, (y * w + x) * 4 + 4),
];
const covered = (px: Uint8Array | Uint8ClampedArray) => {
  let n = 0;
  for (let i = 3; i < px.length; i += 4) if ((px[i] as number) > 0) n++;
  return n;
};
const white = (px: Uint8Array) => {
  let n = 0;
  for (let i = 0; i < px.length; i += 4) if (Math.min(...px.subarray(i, i + 4)) > 240) n++;
  return n;
};

describe("LottieLayer", () => {
  it("draws the check mark as it is traced, on nothing", async () => {
    const layer = await LottieLayer.load(CHECK, SIDE, SIDE);
    expect(layer.duration).toBeCloseTo(1.5);
    expect(covered(shot(layer, 0))).toBe(0);
    const [half, done] = [shot(layer, 0.55), shot(layer, 1.4)];
    expect(pixel(done, 2, 2)).toEqual([0, 0, 0, 0]);
    expect(pixel(done, 60, 20)).toEqual([26, 176, 92, 255]);
    expect(white(half)).toBeGreaterThan(50);
    expect(white(done)).toBeGreaterThan(white(half) * 1.5);
  });

  it("the same time gives the same pixels, in any order, between two frames, and after `close`", async () => {
    const layer = await LottieLayer.load(CHECK, SIDE, SIDE);
    const [a, b] = [shot(layer, 0.5), shot(layer, 0.51)];
    expect(a.equals(b)).toBe(false);
    shot(layer, 1.4);
    expect(shot(layer, 0.5).equals(a)).toBe(true);
    layer.close();
    expect(shot(layer, 0.51).equals(b)).toBe(true);
    const other = await LottieLayer.load(CHECK, SIDE, SIDE);
    expect(shot(other, 0.5).equals(a)).toBe(true);
  });

  it("holds its last picture past the end, and its first before the start", async () => {
    const layer = await LottieLayer.load(CHECK, SIDE, SIDE);
    expect(shot(layer, 60).equals(shot(layer, 44 / 30))).toBe(true);
    expect(shot(layer, -1).equals(shot(layer, 0))).toBe(true);
  });

  it("keeps its proportions, in the middle of the box", async () => {
    const layer = await LottieLayer.load(CHECK, 200, 100);
    const ctx = createCanvas(220, 120).getContext("2d");
    layer.draw(ctx, 1.4, 10, 10);
    const px = ctx.getImageData(0, 0, 220, 120).data;
    expect(pixel(px, 110, 20, 220)[3]).toBe(255);
    expect(pixel(px, 60, 60, 220)[3]).toBe(0);
    expect(pixel(px, 160, 60, 220)[3]).toBe(0);
  });

  const image = (p: string, u = "") => ({ assets: [{ id: "i", w: 10, h: 10, u, p, e: 0 }] });
  const precomp = (refId: string) => ({ ty: 0, refId, ip: 0, op: 45, w: 200, h: 200, ks: {} });
  const shapes = (it: unknown[]) => ({
    layers: [{ ty: 4, ip: 0, op: 45, ks: {}, shapes: [{ ty: "gr", it }] }],
  });
  const fill = { ty: "fl", c: { a: 0, k: [1, 0, 0, 1] }, o: { a: 0, k: 100 } };
  const ellipse = (d: number) => ({ ty: "el", p: { a: 0, k: [0, 0] }, s: { a: 0, k: [d, d] } });
  const scaled = (percent: number) => ({ ty: "tr", s: { a: 0, k: [percent, percent] } });
  /** A closed path of `n` points on a circle, joined `step` by `step`. */
  const ring = (n: number, step = 1) => {
    const at = (i: number) => (i * step * 2 * Math.PI) / n;
    const v = Array.from({ length: n }, (_, i) => [80 * Math.cos(at(i)), 80 * Math.sin(at(i))]);
    const flat = v.map(() => [0, 0]);
    return { ty: "sh", ks: { a: 0, k: { c: true, v, i: flat, o: flat } } };
  };
  const grown = (path: ReturnType<typeof ring>) => ({
    ty: "sh",
    ks: {
      a: 1,
      k: [
        { t: 0, s: [ring(4).ks.k] },
        { t: 40, s: [path.ks.k] },
      ],
    },
  });
  const dashed = (d: number | number[]) => {
    const v = Array.isArray(d) ? { a: 1, k: d.map((x, i) => ({ t: 40 * i, s: [x] })) } : { a: 0, k: d };
    return {
      ty: "st",
      c: { a: 0, k: [1, 0, 0, 1] },
      o: { a: 0, k: 100 },
      w: { a: 0, k: 2 },
      d: [
        { n: "d", v },
        { n: "g", v },
      ],
    };
  };
  const text = (t: string, f = "Foo") => ({
    ty: 5,
    ip: 0,
    op: 45,
    ks: { p: { a: 0, k: [20, 100] } },
    t: { d: { k: [{ t: 0, s: { s: 60, f, t, j: 0, lh: 60, fc: [1, 0, 0] } }] }, a: [] },
  });
  it.each<[string, Record<string, unknown>, RegExp]>([
    ["no layers", { layers: undefined }, /Lottie/],
    ["layers of anything", { layers: ["x", null] }, /Lottie/],
    ["no size", { w: 0 }, /Lottie/],
    ["no frame rate", { fr: "30" }, /Lottie/],
    ["ends before it starts", { ip: 45 }, /images/],
    ["millions of frames", { op: 5e6 }, /images/],
    ["a picture on a site", image("https://example.com/a.png"), /externe/],
    ["a picture in a remote folder", image("a.png", "//example.com/"), /externe/],
    ["a picture file", image("a.png", "images/"), /externe/],
    [
      "a font on a site",
      { fonts: { list: [{ fName: "A", fPath: "https://example.com/a.ttf" }] } },
      /externe/,
    ],
    [
      "an expression",
      { layers: [{ ty: 4, ks: { r: { a: 0, k: 0, x: "time*90" } }, shapes: [] }] },
      /expression/,
    ],
    [
      "a composition inside itself",
      { layers: [precomp("a")], assets: [{ id: "a", layers: [precomp("a")] }] },
      /lourde/,
    ],
    [
      "compositions that multiply",
      {
        layers: [precomp("c0")],
        assets: Array.from({ length: 9 }, (_, i) => ({
          id: `c${i}`,
          layers: Array.from({ length: 10 }, () => (i < 8 ? precomp(`c${i + 1}`) : { ty: 1, ks: {} })),
        })),
      },
      /lourde/,
    ],
    ["a million copies", shapes([{ ty: "el" }, { ty: "rp", c: { a: 0, k: 1e6 } }]), /lourde/],
    ["a million points", shapes([{ ty: "sr", pt: { a: 1, k: [{ t: 0, s: [1e6] }] } }]), /lourde/],
    [
      "a long path copied many times",
      shapes([ring(10_000), fill, { ty: "rp", c: { a: 0, k: 100 } }]),
      /lourde/,
    ],
    ["a path that crosses itself everywhere", shapes([ring(3000, 1000), fill]), /lourde/],
    ["a path that only becomes heavy later", shapes([grown(ring(3000, 1000)), fill]), /lourde/],
    ["absurdly short dashes", shapes([ellipse(180), dashed(1e-4)]), /lourde/],
    ["dashes that become absurdly short", shapes([ellipse(180), dashed([10, 1e-4])]), /lourde/],
    ["a text without end", { layers: [text("a".repeat(20_000))] }, /lourde/],
    [
      "a heavy mask",
      { layers: [{ ...precomp("a"), masksProperties: [{ pt: ring(3000, 1000).ks }] }] },
      /lourde/,
    ],
    ["a giant shape", shapes([ellipse(1e7), fill]), /démesurées/],
    ["a giant position", shapes([{ ...ellipse(9), p: { a: 0, k: [1e9, 0] } }, fill]), /démesurées/],
    [
      "scales that add up to a giant shape",
      {
        layers: [
          { ty: 3, ind: 1, ks: { s: { a: 0, k: [1e4, 1e4] } } },
          { ...shapes([ellipse(180), fill, scaled(1e4)]).layers[0], ind: 2, parent: 1 },
        ],
      },
      /démesurées/,
    ],
    [
      "a heavy composition behind a light one of the same name",
      {
        layers: [precomp("1")],
        assets: [
          { id: "1", ...shapes([ellipse(9), fill, { ty: "rp", c: { a: 0, k: 1e5 } }]) },
          { id: "1", ...shapes([ellipse(9), fill]) },
        ],
      },
      /lourde/,
    ],
    [
      "a giant parent behind a small one of the same number",
      {
        layers: [
          { ty: 3, ind: 1, ks: { s: { a: 0, k: [1e5, 1e5] } } },
          { ty: 3, ind: 1, ks: {} },
          { ...shapes([ellipse(1000), fill]).layers[0], ind: 2, parent: 1 },
        ],
      },
      /démesurées/,
    ],
    [
      "copies that grow",
      shapes([ellipse(20), fill, { ty: "rp", c: { a: 0, k: 100 }, tr: scaled(150) }]),
      /démesurées/,
    ],
  ])("refuses %s", async (_, change, message) => {
    await expect(LottieLayer.load(await file("bad.json", change), SIDE, SIDE)).rejects.toThrow(message);
  });

  it.each([
    ["copies", '"ty":"rp","ty":"tm","c":{"a":0,"k":150000}', "rp"],
    ["an expression", '"ty":"tm","q":{"x":"time*90","x":0}', "time*90"],
    ["an external picture", '"ty":"tm","q":{"p":"https://example.com/a.png","p":0}', "example.com"],
  ])(
    "gives the player what was checked, not a first value hidden by a second: %s",
    async (_, trap, hidden) => {
      const clean = await file("clean.json", shapes([ellipse(180), fill]));
      const path = join(dir, "twice.json");
      await writeFile(path, (await readFile(clean, "utf8")).replace('{"ty":"el"', `{${trap}},{"ty":"el"`));
      const given = vi.spyOn(DotLottie.prototype, "load");
      const layer = await LottieLayer.load(path, SIDE, SIDE);
      expect(shot(layer, 0.5).equals(shot(await LottieLayer.load(clean, SIDE, SIDE), 0.5))).toBe(true);
      expect(given).toHaveBeenCalled();
      for (const [config] of given.mock.calls) expect(config.data).not.toContain(hidden);
    },
  );

  it("takes dashes, repeated shapes, long paths and strong scales of an ordinary size", async () => {
    const change = shapes([
      ellipse(180),
      ring(5000),
      dashed(4),
      { ty: "rp", c: { a: 0, k: 5 } },
      scaled(900),
    ]);
    await expect(LottieLayer.load(await file("fine.json", change), SIDE, SIDE)).resolves.toBeDefined();
  });

  it("gives up on a file too slow to draw, without waiting for its end", async () => {
    const layers = Array.from({ length: 2000 }, () => ({
      ...shapes([ellipse(200), fill]).layers[0],
      ks: { p: { a: 0, k: [100, 100] }, o: { a: 0, k: 50 } },
    }));
    const slow = await file("slow.json", { layers });
    const from = performance.now();
    await expect(LottieLayer.load(slow, 3000, 3000)).rejects.toThrow(/trop longue à dessiner/);
    expect(performance.now() - from).toBeLessThan(60_000);
  });

  it("says plainly that the player cannot draw it, and lets the player go", async () => {
    const destroyed = vi.spyOn(DotLottie.prototype, "destroy");
    vi.spyOn(DotLottie.prototype, "setFrame").mockImplementation(() => {
      throw new Error("unreachable");
    });
    const failure = await LottieLayer.load(CHECK, SIDE, SIDE).catch((e: Error) => e.message);
    expect(failure).toMatch(/lecteur/);
    expect(failure).not.toMatch(/unreachable/);
    expect(destroyed).toHaveBeenCalledTimes(1);
  });

  it("refuses a file nested without end", async () => {
    const path = join(dir, "deep.json");
    const deep = `${"[".repeat(200_000)}${"]".repeat(200_000)}`;
    await writeFile(path, JSON.stringify(check).replace("{", `{"zz":${deep},`));
    await expect(LottieLayer.load(path, SIDE, SIDE)).rejects.toThrow(/lourde/);
  });

  it("warns when a text has no font in the file", async () => {
    const font = await readFile(
      new URL("../../../assets/fonts/bebas-neue/BebasNeue-Regular.ttf", import.meta.url),
    );
    const list = (fPath = "") => ({ fonts: { list: [{ fName: "Foo", fFamily: "Foo", fPath }] } });
    const glyph = { ch: "H", fFamily: "Foo", w: 60, data: { shapes: [{ ty: "gr", it: [ring(8)] }] } };
    const warning = async (change: Record<string, unknown>) =>
      (await LottieLayer.load(await file("text.json", change), SIDE, SIDE)).warning;
    expect(await warning({ layers: [text("Hi")] })).toMatch(/police/);
    expect(await warning({ layers: [text("Hi")], ...list() })).toMatch(/police/);
    expect(await warning({ layers: [text("Hi")], ...list(), chars: [glyph] })).toMatch(/police/);
    expect(await warning({ layers: [text("H H")], ...list(), chars: [glyph] })).toBeUndefined();
    const inside = list(`data:font/ttf;base64,${font.toString("base64")}`);
    expect(await warning({ layers: [text("Hi")], ...inside })).toBeUndefined();
    expect(await warning({ layers: [text("Hi", "Bar")], ...inside })).toMatch(/police/);
    expect(await warning({})).toBeUndefined();
  });

  it("refuses what is not a file of at most 5 MB, before reading it", async () => {
    const big = join(dir, "big.json");
    await writeFile(big, "{}");
    await truncate(big, 5 * 1024 * 1024 + 1);
    await expect(LottieLayer.load(big, SIDE, SIDE)).rejects.toThrow(/5 Mo/);
    // The size announced is not what is read.
    vi.mocked(stat).mockResolvedValueOnce({ isFile: () => true, size: 2 } as Awaited<
      ReturnType<typeof stat>
    >);
    await expect(LottieLayer.load(big, SIDE, SIDE)).rejects.toThrow(/5 Mo/);
    await expect(LottieLayer.load(dir, SIDE, SIDE)).rejects.toThrow(/fichier/);
    await writeFile(join(dir, "cut.json"), JSON.stringify(check).slice(0, 900));
    await expect(LottieLayer.load(join(dir, "cut.json"), SIDE, SIDE)).rejects.toThrow(/JSON/);
  });

  it("takes a picture held in the file", async () => {
    const png = createCanvas(10, 10).toDataURL("image/png");
    await expect(LottieLayer.load(await file("in.json", image(png)), SIDE, SIDE)).resolves.toBeDefined();
  });
});

const W = 108;
const H = 192;
const input = (graphics: unknown[], out = 4) => {
  const parsed = parseEdl({
    version: "1.6.0",
    output: {
      format: "short",
      width: W,
      height: H,
      fps: 30,
      video: { bitrateMbps: 4, preset: "veryfast" },
      audio: {},
    },
    sources: { s: { path: "s.png", still: true, hasAudio: false } },
    video: [{ id: "main", clips: [{ id: "c1", source: "s", in: 0, out, at: 0 }] }],
    graphics,
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  return parsed.edl;
};
const box = { x: 0.25, y: 0.25, w: 0.5, h: 0.25 };
const lottie = (extra: Record<string, unknown> = {}) => ({
  id: "l",
  type: "lottie",
  src: "check.json",
  fromFrame: 0,
  toFrame: 90,
  box,
  ...extra,
});
const painter = async (graphics: unknown[], base = dir) => {
  const warnings: string[] = [];
  const p = new GraphicsPainter(input(graphics), W, H);
  await p.load(base, (m) => warnings.push(m));
  const at = (t: number) => {
    const ctx = createCanvas(W, H).getContext("2d");
    p.draw(ctx, t);
    return Buffer.from(ctx.getImageData(0, 0, W, H).data);
  };
  return { p, at, warnings };
};

describe("lottie graphics", () => {
  beforeAll(() => file("check.json", {}));

  it("plays in its box while it is on, then holds and leaves", async () => {
    const { at, warnings } = await painter([lottie({ fromFrame: 10, toFrame: 100 })]);
    expect(warnings).toEqual([]);
    expect(covered(at(9.9))).toBe(0);
    expect(covered(at(100))).toBe(0);
    const held = at(60);
    expect(pixel(held, 54, 53, W)[3]).toBe(255);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (x < 27 || x >= 81 || y < 48 || y >= 96) expect(held[(y * W + x) * 4 + 3]).toBe(0);
    expect(at(25).equals(held)).toBe(false);
    expect(at(85).equals(held)).toBe(true);
    expect(pixel(at(98), 54, 53, W)[3]).toBeLessThan(200);
  });

  it("starts again with `loop`, and goes at its `speed`", async () => {
    const once = (await painter([lottie()])).at;
    const loop = (await painter([lottie({ loop: true })])).at;
    const fast = (await painter([lottie({ speed: 2 })])).at;
    expect(loop(45 + 16).equals(once(16))).toBe(true);
    expect(once(45 + 16).equals(once(16))).toBe(false);
    expect(fast(8).equals(once(16))).toBe(true);
  });

  it("closes the animation when it leaves the screen, and at the end", async () => {
    const { p, at } = await painter([lottie({ toFrame: 30 }), lottie({ id: "m" })]);
    const close = vi.spyOn(LottieLayer.prototype, "close");
    const closed = () => new Set(close.mock.contexts).size;
    at(29);
    expect(closed()).toBe(0);
    at(30);
    expect(closed()).toBe(1);
    const destroyed = vi.spyOn(DotLottie.prototype, "destroy");
    p.close();
    expect(closed()).toBe(2);
    expect(destroyed).toHaveBeenCalledTimes(2);
  });

  it("draws a text without its font, with a warning", async () => {
    const t = { d: { k: [{ t: 0, s: { s: 60, f: "Foo", t: "Hi", j: 0, lh: 60, fc: [1, 0, 0] } }] }, a: [] };
    await file("text.json", { layers: [{ ty: 5, ip: 0, op: 45, ks: { p: { a: 0, k: [20, 100] } }, t }] });
    const { at, warnings } = await painter([lottie({ src: "text.json" })]);
    expect(warnings).toEqual([expect.stringMatching(/text\.json.*police/)]);
    expect(covered(at(20))).toBeGreaterThan(0);
  });

  it("leaves out a bad file or one outside the workspace, with a warning, and draws the rest", async () => {
    await writeFile(join(dir, "broken.json"), "{ not json");
    await file("remote.json", { assets: [{ id: "i", u: "", p: "https://example.com/a.png" }] });
    const good = lottie({ id: "good" });
    const alone = (await painter([good])).at(60);
    const { at, warnings } = await painter([
      ...["broken.json", "remote.json", "absent.json"].map((src, i) => lottie({ id: `b${i}`, src })),
      good,
    ]);
    expect(warnings).toHaveLength(3);
    for (const [i, name] of ["broken", "remote", "absent"].entries())
      expect(warnings[i]).toContain(`${name}.json`);
    expect(at(60).equals(alone)).toBe(true);

    const root = await mkdtemp(join(tmpdir(), "ck-space-"));
    await symlink(join(dir, "check.json"), join(root, "link.json"));
    vi.stubEnv("CUTKILLER_WORKSPACE", root);
    try {
      const out = await painter(
        [lottie({ src: join(dir, "check.json") }), lottie({ src: "link.json" })],
        root,
      );
      expect(out.warnings).toHaveLength(2);
      for (const w of out.warnings) expect(w).toMatch(/espace de travail/);
      expect(covered(out.at(60))).toBe(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("an animation that fails while it is drawn is left out too", async () => {
    const { at, warnings } = await painter([lottie()]);
    vi.spyOn(LottieLayer.prototype, "draw").mockImplementation(() => {
      throw new Error("trap");
    });
    expect(covered(at(20))).toBe(0);
    at(21);
    expect(warnings).toEqual([expect.stringContaining("trap")]);
  });

  it("renders the edit to the end with a good and a bad one", async () => {
    await writeFile(join(dir, "s.png"), createCanvas(W, H).toBuffer("image/png"));
    await ffmpeg(["-v", "error", "-f", "lavfi", "-i", "anullsrc", "-t", "1", "-y", join(dir, "a.wav")]);
    const edl = input([lottie({ toFrame: 30 }), lottie({ id: "b", src: "broken.json", toFrame: 30 })], 1);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const close = vi.spyOn(LottieLayer.prototype, "close");
    const out = join(dir, "o.mp4");
    const log = await renderVideo(edl, dir, join(dir, "a.wav"), out, await PresetRegistry.load());
    expect(log.frames).toBe(30);
    expect(error.mock.calls).toEqual([[expect.stringMatching(/graphics\.lottie.*broken\.json/)]]);
    expect(close).toHaveBeenCalled();
    const raw = join(dir, "f.rgb");
    await ffmpeg([
      "-v",
      "error",
      "-y",
      "-ss",
      "0.6",
      "-i",
      out,
      "-frames:v",
      "1",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgb24",
      raw,
    ]);
    const [r = 0, g = 0] = (await readFile(raw)).subarray((53 * W + 54) * 3);
    expect(g).toBeGreaterThan(r + 60);
  });
});
