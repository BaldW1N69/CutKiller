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
import { LottieFile, LottieLayer, lottiePicture, lottiePictures } from "../src/lottie";
import { pixelsOf } from "../src/picture-size";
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
/** Times the tests look at, in seconds: only a picture tried beforehand is drawn. */
const TIMES = [0, 0.5, 0.51, 0.55, 1.4, 1.5, 60];
const load = async (path: string, w: number, h: number, times = TIMES) => {
  const file = await LottieFile.read(path);
  const [layer] = await file.open([{ w, h, pictures: times.map((s) => file.frameAt(s)) }]);
  return layer as LottieLayer;
};
const shot = (layer: LottieLayer, s: number) => {
  const ctx = createCanvas(SIDE, SIDE).getContext("2d");
  layer.draw(ctx, layer.file.frameAt(s), 0, 0);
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
    const layer = await load(CHECK, SIDE, SIDE);
    expect(layer.file.durationS).toBeCloseTo(1.5);
    expect(covered(shot(layer, 0))).toBe(0);
    const [half, done] = [shot(layer, 0.55), shot(layer, 1.4)];
    expect(pixel(done, 2, 2)).toEqual([0, 0, 0, 0]);
    expect(pixel(done, 60, 20)).toEqual([26, 176, 92, 255]);
    expect(white(half)).toBeGreaterThan(50);
    expect(white(done)).toBeGreaterThan(white(half) * 1.5);
  });

  it("the same time gives the same pixels, in any order, between two frames, and after `close`", async () => {
    const layer = await load(CHECK, SIDE, SIDE);
    const [a, b] = [shot(layer, 0.5), shot(layer, 0.51)];
    expect(a.equals(b)).toBe(false);
    shot(layer, 1.4);
    expect(shot(layer, 0.5).equals(a)).toBe(true);
    layer.close();
    expect(shot(layer, 0.51).equals(b)).toBe(true);
    const other = await load(CHECK, SIDE, SIDE);
    expect(shot(other, 0.5).equals(a)).toBe(true);
  });

  it("holds its last picture past the end, and its first before the start", async () => {
    const layer = await load(CHECK, SIDE, SIDE);
    expect(shot(layer, 60).equals(shot(layer, 44 / 30))).toBe(true);
    expect(shot(layer, -1).equals(shot(layer, 0))).toBe(true);
  });

  it("keeps its proportions, in the middle of the box", async () => {
    const layer = await load(CHECK, 200, 100);
    const ctx = createCanvas(220, 120).getContext("2d");
    layer.draw(ctx, layer.file.frameAt(1.4), 10, 10);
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
    ["a text just too long", { layers: [text("a".repeat(10_001))] }, /lourde/],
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
    await expect(load(await file("bad.json", change), SIDE, SIDE)).rejects.toThrow(message);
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
      const layer = await load(path, SIDE, SIDE);
      expect(shot(layer, 0.5).equals(shot(await load(clean, SIDE, SIDE), 0.5))).toBe(true);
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
    await expect(load(await file("fine.json", change), SIDE, SIDE)).resolves.toBeDefined();
  });

  it("gives up on a file too slow to draw, without waiting for its end", async () => {
    const layers = Array.from({ length: 2000 }, () => ({
      ...shapes([ellipse(200), fill]).layers[0],
      ks: { p: { a: 0, k: [100, 100] }, o: { a: 0, k: 50 } },
    }));
    const slow = await file("slow.json", { layers });
    const from = performance.now();
    await expect(load(slow, 3000, 3000)).rejects.toThrow(/trop longue à dessiner/);
    expect(performance.now() - from).toBeLessThan(60_000);
  });

  it("says plainly that the player cannot draw it, and lets the player go", async () => {
    const layer = await load(CHECK, SIDE, SIDE);
    vi.spyOn(DotLottie.prototype, "setFrame").mockImplementation(() => {
      throw new Error("unreachable");
    });
    expect(() => shot(layer, 0.5)).toThrow(/lecteur/);
    const destroyed = vi.spyOn(DotLottie.prototype, "destroy");
    layer.destroy();
    expect(destroyed).toHaveBeenCalledTimes(1);
  });

  /** From 1 to 2 copies between two pictures, by way of thousands: the handle of the curve is far out. */
  const burst = () => {
    const ease = { x: [0.5], y: [100_000] };
    const copies = {
      a: 1,
      k: [
        { t: 21, s: [1], o: ease, i: ease },
        { t: 23, s: [2] },
      ],
    };
    return shapes([ellipse(150), { ...fill, o: { a: 0, k: 50 } }, { ty: "rp", c: copies, tr: scaled(100) }]);
  };

  it("tries the very pictures that will be drawn", async () => {
    const path = await file("burst.json", burst());
    const frames = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => (from + i) / 30);
    await expect(load(path, 500, 500, frames(0, 45))).rejects.toThrow(/trop longue à dessiner/);
    // Nothing endless in those.
    const early = await load(path, 500, 500, frames(0, 21));
    const last = shot(early, 20 / 30);
    // A picture that was not tried is not drawn: the last one stays.
    expect(shot(early, 22 / 30).equals(last)).toBe(true);
    early.close();
    expect(covered(shot(early, 22 / 30))).toBe(0);
  });

  it("gives up on a file endless from its opening, however many pictures are asked for", async () => {
    const checked = await LottieFile.read(CHECK);
    const heavy = Array.from({ length: 2000 }, () => ({
      ...shapes([ellipse(200), fill]).layers[0],
      ks: { p: { a: 0, k: [100, 100] }, o: { a: 0, k: 50 } },
    }));
    const slow = await LottieFile.read(await file("opening.json", { layers: heavy }));
    const pictures = Array.from({ length: 600 }, (_, i) => i / 20);
    const from = performance.now();
    await expect(slow.open([{ w: 6000, h: 6000, pictures }])).rejects.toThrow(/trop longue/);
    expect(performance.now() - from).toBeLessThan(30_000);
    await expect(checked.open([{ w: 60, h: 60, pictures }])).resolves.toHaveLength(1);
  });

  it("counts a picture each time a loop draws it again", async () => {
    // A few tenths of a second each: two of them pass, forty-eight do not.
    const layers = Array.from({ length: 500 }, () => ({
      ...shapes([ellipse(200), fill]).layers[0],
      ks: { p: { a: 0, k: [100, 100] }, o: { a: 0, k: 50 } },
    }));
    const heavy = await LottieFile.read(await file("loop.json", { layers }));
    const pictures = Array.from({ length: 48 }, (_, i) => i % 2);
    await expect(heavy.open([{ w: 1400, h: 1400, pictures }])).rejects.toThrow(/trop longue/);
  });

  it("tries every size it is drawn at", async () => {
    const checked = await LottieFile.read(CHECK);
    const layers = await checked.open([
      { w: 40, h: 40, pictures: [44] },
      { w: 80, h: 80, pictures: [10, 44] },
    ]);
    expect(layers).toHaveLength(2);
    for (const [i, side] of [40, 80].entries()) {
      const ctx = createCanvas(80, 80).getContext("2d");
      layers[i]?.draw(ctx, 44, 0, 0);
      expect(pixel(ctx.getImageData(0, 0, 80, 80).data, side / 2, Math.round(side / 6), 80)[3]).toBe(255);
    }
  });

  it.each([
    ["a value", { ty: "rp\0x", c: { a: 0, k: 4 } }],
    ["a key", { "ty\0x": "rp", c: { a: 0, k: 4 } }],
    ["an expression", { ty: "tm", s: { a: 0, k: 0, "x\0": "time*90" } }],
    ["an address", { ty: "tm", "p\0": "https://example.com/a.png" }],
  ])("refuses a character the player stops at, in %s", async (_, hidden) => {
    const path = await file("nul.json", shapes([ellipse(30), fill, hidden]));
    await expect(load(path, SIDE, SIDE)).rejects.toThrow(/caractère caché/);
  });

  it("refuses a file nested without end", async () => {
    const path = join(dir, "deep.json");
    const deep = `${"[".repeat(200_000)}${"]".repeat(200_000)}`;
    await writeFile(path, JSON.stringify(check).replace("{", `{"zz":${deep},`));
    await expect(load(path, SIDE, SIDE)).rejects.toThrow(/lourde/);
  });

  it("checks a file made to slow the check down in no time", async () => {
    const twins = [...Array(30_000).fill({ ty: 3, ind: 1 }), ...Array(30_000).fill({ ty: 3, parent: 1 })];
    const deep = `${"[".repeat(2000)}${"1,".repeat(500_000)}1${"]".repeat(2000)}`;
    const path = await file("deep-size.json", shapes([{ ty: "el", s: { a: 0, k: "deep" } }]));
    await writeFile(path, (await readFile(path, "utf8")).replace('"deep"', deep));
    const from = performance.now();
    await expect(LottieFile.read(await file("twins.json", { layers: twins }))).rejects.toThrow(/lourde/);
    await LottieFile.read(path).catch(() => {});
    expect(performance.now() - from).toBeLessThan(5000);
  });

  it("warns when a text has no font in the file", async () => {
    const font = await readFile(
      new URL("../../../assets/fonts/bebas-neue/BebasNeue-Regular.ttf", import.meta.url),
    );
    const list = (fPath = "") => ({ fonts: { list: [{ fName: "Foo", fFamily: "Foo", fPath }] } });
    const glyph = { ch: "H", fFamily: "Foo", w: 60, data: { shapes: [{ ty: "gr", it: [ring(8)] }] } };
    const warning = async (change: Record<string, unknown>) =>
      (await load(await file("text.json", change), SIDE, SIDE)).file.warning;
    expect(await warning({ layers: [text("Hi")] })).toMatch(/police/);
    expect(await warning({ layers: [text("Hi")], ...list() })).toMatch(/police/);
    expect(await warning({ layers: [text("Hi")], ...list(), chars: [glyph] })).toMatch(/police/);
    expect(await warning({ layers: [text("H H")], ...list(), chars: [glyph] })).toBeUndefined();
    const inside = list(`data:font/ttf;base64,${font.toString("base64")}`);
    expect(await warning({ layers: [text("Hi")], ...inside })).toBeUndefined();
    expect(await warning({ layers: [text("Hi", "Bar")], ...inside })).toMatch(/police/);
    expect(await warning({})).toBeUndefined();
    // Only what is shown counts, compositions included.
    const held = (id: string) => ({ assets: [{ id, layers: [text("Hi")] }] });
    expect(await warning({ layers: [precomp("a")], ...held("a") })).toMatch(/police/);
    expect(await warning(held("unused"))).toBeUndefined();
  });

  it("refuses what is not a file of at most 5 MB, before reading it", async () => {
    const big = join(dir, "big.json");
    await writeFile(big, "{}");
    await truncate(big, 5 * 1024 * 1024 + 1);
    await expect(load(big, SIDE, SIDE)).rejects.toThrow(/5 Mo/);
    // The size announced is not what is read.
    vi.mocked(stat).mockResolvedValueOnce({ isFile: () => true, size: 2 } as Awaited<
      ReturnType<typeof stat>
    >);
    await expect(load(big, SIDE, SIDE)).rejects.toThrow(/5 Mo/);
    await expect(load(dir, SIDE, SIDE)).rejects.toThrow(/fichier/);
    await writeFile(join(dir, "cut.json"), JSON.stringify(check).slice(0, 900));
    await expect(load(join(dir, "cut.json"), SIDE, SIDE)).rejects.toThrow(/JSON/);
  });

  const data = (type: string, bytes: Uint8Array) =>
    `data:image/${type};base64,${Buffer.from(bytes).toString("base64")}`;
  /** A PNG that says it is this large. */
  const png = (w: number, h: number) => {
    const bytes = createCanvas(10, 10).toBuffer("image/png");
    bytes.writeUInt32BE(w, 16);
    bytes.writeUInt32BE(h, 20);
    return data("png", bytes);
  };
  const jpeg = (w = 10, h = 10) => {
    const bytes = createCanvas(10, 10).toBuffer("image/jpeg");
    const sof = bytes.findIndex((b, i) => b === 0xff && [0xc0, 0xc2].includes(bytes[i + 1] as number));
    bytes.writeUInt16BE(h, sof + 5);
    bytes.writeUInt16BE(w, sof + 7);
    return data("jpeg", bytes);
  };
  const WEBP = "UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAgA0JaQAA3AA/vuUAAA=";
  const LOSSLESS = "UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==";
  const webp = (w: number, h: number) => {
    const bytes = Buffer.from(WEBP, "base64");
    bytes.writeUInt16LE(w, 26);
    bytes.writeUInt16LE(h, 28);
    return data("webp", bytes);
  };
  const lossless = (w: number, h: number) => {
    const bytes = Buffer.from(LOSSLESS, "base64");
    bytes.writeUInt32LE((w - 1) | ((h - 1) << 14), 21);
    return data("webp", bytes);
  };

  it.each([
    ["PNG", png(10, 10)],
    ["JPEG", jpeg()],
    ["WebP", `data:image/webp;base64,${WEBP}`],
    ["lossless WebP", `data:image/webp;base64,${LOSSLESS}`],
    ["PNG as large as allowed", png(4096, 4096)],
  ])("takes a picture held in the file: %s", async (_, picture) => {
    await expect(LottieFile.read(await file("in.json", image(picture)))).resolves.toBeDefined();
  });

  it.each([
    ["PNG", png(4097, 4096)],
    ["JPEG", jpeg(60_000, 60_000)],
    ["WebP", webp(8000, 8000)],
    ["lossless WebP", lossless(16_000, 16_000)],
  ])("refuses a picture too large once unpacked: %s", async (_, picture) => {
    await expect(LottieFile.read(await file("wide.json", image(picture)))).rejects.toThrow(/4096/);
  });

  it("adds up the pictures of a file", async () => {
    const assets = ["a", "b"].map((id) => ({ ...image(png(3000, 3000)).assets[0], id }));
    await expect(LottieFile.read(await file("two.json", { assets }))).rejects.toThrow(/4096/);
  });

  it.each([
    ["another format", data("png", Buffer.from("GIF89a, or so it says, and more bytes after"))],
    ["a cut PNG", data("png", createCanvas(9, 9).toBuffer("image/png").subarray(0, 15))],
    ["a cut JPEG", data("jpeg", createCanvas(9, 9).toBuffer("image/jpeg").subarray(0, 30))],
    ["something else than base64", `${png(9, 9)}!!!!`],
    ["nothing", "data:image/png;base64,"],
  ])("refuses a picture that cannot be measured: %s", async (_, picture) => {
    await expect(LottieFile.read(await file("odd.json", image(picture)))).rejects.toThrow(/PNG, JPEG/);
  });

  const marker = (type: number, content: Uint8Array, length = content.length + 2) =>
    Buffer.concat([Buffer.from([0xff, type, length >> 8, length & 255]), content]);
  /** Says one point. */
  const tiny = marker(0xc0, Buffer.from([8, 0, 1, 0, 1, 1, 1, 0x11, 0]));
  const wide = Buffer.from(jpeg(6000, 6000).split(",")[1] as string, "base64");
  const [start, body] = [wide.subarray(0, 2), wide.subarray(2)];
  const chunk = (kind: string, content: Uint8Array) => {
    const head = Buffer.alloc(8);
    head.write(kind, "latin1");
    head.writeUInt32LE(content.length, 4);
    return Buffer.concat([head, content, Buffer.alloc(content.length % 2)]);
  };
  const riff = (...chunks: Buffer[]) => chunk("RIFF", Buffer.concat([Buffer.from("WEBP"), ...chunks]));
  const canvas = (w: number, h: number, flags = 0) => {
    const b = Buffer.alloc(10);
    b[0] = flags;
    b.writeUIntLE(w - 1, 4, 3);
    b.writeUIntLE(h - 1, 7, 3);
    return chunk("VP8X", b);
  };
  const frameOf = (url: string) => Buffer.from(url.split(",")[1] as string, "base64").subarray(12);
  const pngBytes = createCanvas(10, 10).toBuffer("image/png");
  const bytes = (...b: number[]) => Buffer.from(b);

  it.each<[string, string, Buffer[]]>([
    // The decoder skips `FF 00`; read as a segment, it leads to the size hidden in the comment.
    [
      "a JPEG whose size is hidden behind a false one",
      "jpeg",
      [start, bytes(0xff, 0, 0, 6), marker(0xfe, tiny), body],
    ],
    ["a JPEG with a stray byte", "jpeg", [start, bytes(0), body]],
    ["a JPEG with a restart mark first", "jpeg", [start, bytes(0xff, 0xd0), body]],
    ["a JPEG with two sizes", "jpeg", [start, tiny, body]],
    ["a JPEG segment without a length", "jpeg", [start, marker(0xfe, bytes(), 1), body]],
    ["a JPEG segment past the end", "jpeg", [start, marker(0xe1, bytes(1, 2), 60_000)]],
    ["an arithmetic JPEG", "jpeg", [start, marker(0xc9, tiny.subarray(4)), body]],
    ["a JPEG cut in its size", "jpeg", [start, tiny.subarray(0, 8)]],
    [
      "a PNG that starts with another chunk",
      "png",
      [pngBytes.subarray(0, 8), bytes(0, 0, 0, 13), Buffer.from("tEXt"), pngBytes.subarray(16)],
    ],
    [
      "a PNG header of another length",
      "png",
      [pngBytes.subarray(0, 8), bytes(0, 0, 0, 12), pngBytes.subarray(12)],
    ],
    ["a PNG cut in its size", "png", [pngBytes.subarray(0, 22)]],
    ["a WebP larger than it says", "webp", [riff(canvas(1, 1), frameOf(webp(8000, 8000)))]],
    ["a lossless WebP larger than it says", "webp", [riff(canvas(1, 1), frameOf(lossless(8000, 8000)))]],
    ["an animated WebP", "webp", [riff(canvas(1, 1, 2), frameOf(webp(1, 1)))]],
    ["a WebP with animation frames", "webp", [riff(canvas(1, 1), chunk("ANMF", Buffer.alloc(16)))]],
    ["a WebP with two pictures", "webp", [riff(canvas(8, 8), frameOf(webp(1, 1)), frameOf(webp(8, 8)))]],
    ["a WebP without a picture", "webp", [riff(canvas(8, 8))]],
    ["a WebP cut in its size", "webp", [Buffer.from(WEBP, "base64").subarray(0, 27)]],
  ])("refuses a picture that lies about its size: %s", async (_, type, parts) => {
    const path = await file("lie.json", image(data(type, Buffer.concat(parts))));
    await expect(LottieFile.read(path)).rejects.toThrow(/PNG, JPEG/);
  });

  it("reads the size of ordinary pictures of every kind", async () => {
    const source = createCanvas(30, 20);
    source.getContext("2d").fillRect(3, 3, 9, 9);
    await writeFile(join(dir, "in.png"), source.toBuffer("image/png"));
    const made = async (name: string, ...how: string[]) => {
      await ffmpeg(["-v", "error", "-y", "-i", join(dir, "in.png"), ...how, join(dir, name)]);
      return data(name.split(".")[1] as string, await readFile(join(dir, name)));
    };
    const pictures = [
      source.toDataURL("image/png"),
      source.toDataURL("image/jpeg"),
      data("jpeg", source.toBuffer("image/jpeg", { progressive: true })),
      await made("a.png"),
      await made("a.jpg"),
      // With and without transparency, with loss and without.
      await made("a.webp", "-c:v", "libwebp"),
      await made("b.webp", "-c:v", "libwebp", "-pix_fmt", "yuv420p"),
      await made("c.webp", "-c:v", "libwebp", "-lossless", "1"),
    ];
    for (const picture of pictures) expect(pixelsOf(picture)).toBe(600);
  });

  it("does not mind large numbers in what is not drawn", async () => {
    const path = await file("meta.json", {
      meta: { g: "tool", created: 1.7e12 },
      metadata: { id: 9e15 },
      markers: [{ tm: 1e9, cm: "end", dr: 0 }],
      layers: [{ ...shapes([ellipse(180), fill]).layers[0], ct: 1e12, op: 1e7 }],
    });
    await expect(LottieFile.read(path)).resolves.toBeDefined();
  });

  it("says in the user's language that a file is not there or cannot be read", async () => {
    await expect(LottieFile.read(join(dir, "absent.json"))).rejects.toThrow("fichier introuvable");
    const refused = Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
    vi.mocked(stat).mockRejectedValueOnce(refused);
    await expect(LottieFile.read(CHECK)).rejects.toThrow("fichier illisible");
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

  it("draws only what `lottiePictures` lists, sub-samples of a moving picture included", async () => {
    const checked = await LottieFile.read(CHECK);
    for (const extra of [{}, { loop: true }, { speed: 0.37 }, { speed: 2.9, loop: true }, { toFrame: 11 }]) {
      const [g] = input([lottie({ fromFrame: 10, toFrame: 100, ...extra })]).graphics;
      if (g?.type !== "lottie") throw new Error("no lottie");
      const listed = lottiePictures(g, 30, checked);
      for (let t = 9.5; t < g.toFrame + 0.5; t += 0.05)
        expect(listed).toContain(lottiePicture(g, t, 30, checked));
      expect(Math.max(...listed)).toBeLessThanOrEqual(44);
      // Each time the picture changes, and no more.
      expect(listed.some((frame, i) => i > 0 && frame === listed[i - 1])).toBe(false);
    }
    const count = (extra: object) => {
      const [g] = input([lottie({ toFrame: 90, ...extra })]).graphics;
      return g?.type === "lottie" ? lottiePictures(g, 30, checked).length : 0;
    };
    // Held, then drawn again at each pass.
    expect([count({}), count({ loop: true })]).toEqual([45, 90]);
    const { at } = await painter([lottie({ fromFrame: 10, toFrame: 100 })]);
    expect(at(25.3).equals(at(25))).toBe(true);
    expect(at(24.6).equals(at(25))).toBe(true);
    expect(at(26).equals(at(25))).toBe(false);
  });

  it("reads and tries a file once for all the graphics that use it, and leaves them all out if it fails", async () => {
    const read = vi.spyOn(LottieFile, "read");
    const open = vi.spyOn(LottieFile.prototype, "open");
    const { at } = await painter([lottie(), lottie({ id: "m", fromFrame: 90, toFrame: 119 })]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
    expect(covered(at(60))).toBeGreaterThan(0);
    expect(covered(at(110))).toBeGreaterThan(0);
    open.mockRejectedValueOnce(new Error("too slow"));
    const { warnings } = await painter([lottie(), lottie({ id: "m" })]);
    expect(warnings).toHaveLength(2);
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
    const destroyed = vi.spyOn(DotLottie.prototype, "destroy");
    expect(covered(at(20))).toBe(0);
    at(21);
    expect(destroyed).toHaveBeenCalledTimes(1);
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
