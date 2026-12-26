import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Palette, parseEdl, TITLE_OVER_BOX } from "@cutkiller/core";
import { ffmpeg } from "@cutkiller/media";
import { editTheme, PresetRegistry, themeOf } from "@cutkiller/style";
import { createCanvas } from "canvas";
import { describe, expect, it, vi } from "vitest";
import { counterValue, formatCount, GraphicsPainter, graphicPhase } from "../src";
import { BlockCache } from "../src/motion/kit";
import { wordText } from "../src/motion/title-over";
import { renderVideo } from "../src/video";
import { legacyFrames, rasterizer } from "./legacy-frames";
import reference from "./legacy-frames.json" with { type: "json" };

const input = (graphics: unknown[]) => ({
  version: "1.2.0",
  output: {
    format: "short",
    width: 108,
    height: 192,
    fps: 30,
    video: { bitrateMbps: 4, preset: "veryfast", crf: 20 },
    audio: {},
  },
  sources: { s: { path: "s.png", still: true, hasAudio: false } },
  video: [{ id: "main", clips: [{ id: "c1", source: "s", in: 0, out: 4, at: 0 }] }],
  graphics,
});
const base = (graphics: unknown[]) => {
  const parsed = parseEdl(input(graphics));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  return parsed.edl;
};

/** Pixels of a canvas that are no longer black. */
const painted = (data: Uint8ClampedArray, pred = (r: number, g: number, b: number) => r + g + b > 60) => {
  let n = 0;
  for (let i = 0; i < data.length; i += 4)
    if (pred(data[i] as number, data[i + 1] as number, data[i + 2] as number)) n++;
  return n;
};

describe("motion graphics", () => {
  it("groups thousands and keeps decimals", () => {
    expect(formatCount(1000000, 0)).toBe("1 000 000");
    expect(formatCount(1234.5, 1)).toBe("1 234.5");
    expect(formatCount(-42, 0)).toBe("-42");
  });

  it("times entry and exit inside the graphic's span", () => {
    const [g] = base([{ id: "g", type: "pop", text: "WOW", fromFrame: 30, toFrame: 90 }]).graphics;
    if (!g) throw new Error("no graphic");
    expect(graphicPhase(g, 29, 30)).toBeUndefined();
    expect(graphicPhase(g, 90, 30)).toBeUndefined();
    expect(graphicPhase(g, 30, 30)).toMatchObject({ s: 0, d: 2, enter: 0, exit: 0 });
    expect(graphicPhase(g, 60, 30)).toMatchObject({ enter: 1, exit: 0 });
    expect(graphicPhase(g, 89.9, 30)?.exit).toBeGreaterThan(0.9);
  });

  it("counts up monotonically and lands on the target before leaving", () => {
    const [g] = base([{ id: "g", type: "counter", to: 1000, fromFrame: 0, toFrame: 90 }]).graphics;
    if (g?.type !== "counter") throw new Error("no counter");
    let prev = -1;
    for (let f = 0; f < 90; f++) {
      const v = counterValue(g, graphicPhase(g, f, 30) as NonNullable<ReturnType<typeof graphicPhase>>);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
    expect(counterValue(g, graphicPhase(g, 75, 30) as NonNullable<ReturnType<typeof graphicPhase>>)).toBe(
      1000,
    );
  });

  it("draws every kind, and nothing outside its span", () => {
    const kinds = [
      { type: "counter", to: 99 },
      { type: "pop", text: "WOW" },
      { type: "slide", text: "GO", from: "right" },
      { type: "arrow", x: 0.5, y: 0.5 },
      { type: "circle", x: 0.5, y: 0.5, sizeRel: 0.15 },
      { type: "cta", text: "SUB", accent: "#FF0033" },
    ];
    const edl = base(kinds.map((k, i) => ({ id: `g${i}`, fromFrame: i * 20, toFrame: i * 20 + 20, ...k })));
    const painter = new GraphicsPainter(edl, 108, 192);
    const canvas = createCanvas(108, 192);
    const ctx = canvas.getContext("2d");
    for (let i = 0; i < kinds.length; i++) {
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, 108, 192);
      painter.draw(ctx, i * 20 + 15);
      expect(painted(ctx.getImageData(0, 0, 108, 192).data), kinds[i]?.type).toBeGreaterThan(20);
    }
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, 108, 192);
    painter.draw(ctx, 130);
    expect(painted(ctx.getImageData(0, 0, 108, 192).data)).toBe(0);
  });

  it("a figure of a title is written as its language does, on the way up and at rest", () => {
    const w = { text: "8.5", fromFrame: 0, count: 8.5 };
    expect(wordText(w, 0.2, "fr")).toMatch(/^\d,\d$/);
    expect([wordText(w, 9, "fr"), wordText(w, 9, "en")]).toEqual(["8,5", "8.5"]);
    // Written with something else, it is left as it is.
    expect(wordText({ ...w, text: "8.5 km" }, 9, "fr")).toBe("8.5 km");
  });

  it("lands the counter in the accent colour", () => {
    const edl = base([{ id: "g", type: "counter", to: 7, fromFrame: 0, toFrame: 90, accent: "#FFE14D" }]);
    const ctx = createCanvas(108, 192).getContext("2d");
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, 108, 192);
    new GraphicsPainter(edl, 108, 192).draw(ctx, 76);
    const yellow = painted(ctx.getImageData(0, 0, 108, 192).data, (r, g, b) => r > 200 && g > 180 && b < 120);
    expect(yellow).toBeGreaterThan(10);
  });

  it("refuses a graphic past the end of the timeline", () => {
    const parsed = parseEdl(input([{ id: "g", type: "pop", text: "LATE", fromFrame: 100, toFrame: 200 }]));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.diagnostics.map((d) => d.code)).toContain("graphics.range");
  });
});

describe("keyword pictures", () => {
  it("draws a cutaway and a card from the picture, skips a missing one", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-img-"));
    const red = createCanvas(64, 48);
    const rc = red.getContext("2d");
    rc.fillStyle = "#FF0000";
    rc.fillRect(0, 0, 64, 48);
    await writeFile(join(dir, "red.png"), red.toBuffer("image/png"));
    const edl = base([
      {
        id: "full",
        type: "image",
        src: "red.png",
        style: "full",
        fromFrame: 0,
        toFrame: 60,
        label: "SHUTTLE",
      },
      { id: "card", type: "image", src: "red.png", style: "card", fromFrame: 60, toFrame: 120 },
      { id: "gone", type: "image", src: "missing.png", fromFrame: 0, toFrame: 120 },
    ]);
    const painter = new GraphicsPainter(edl, 108, 192);
    const warnings: string[] = [];
    await painter.load(dir, (m) => warnings.push(m));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/missing\.png/);
    const isRed = (r: number, g: number, b: number) => r > 200 && g < 60 && b < 60;
    const at = (t: number) => {
      const c = createCanvas(108, 192);
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, 108, 192);
      painter.draw(ctx, t);
      return painted(ctx.getImageData(0, 0, 108, 192).data, isRed);
    };
    // Full frame once in: nearly every pixel is the picture.
    expect(at(30)).toBeGreaterThan(108 * 192 * 0.7);
    // The card covers a good part of the frame, not all of it.
    const card = at(90);
    expect(card).toBeGreaterThan(108 * 192 * 0.15);
    expect(card).toBeLessThan(108 * 192 * 0.6);
    // Still entering: mostly off screen.
    expect(at(1)).toBeLessThan(at(30));
  });

  it("refuses an image graphic without a picture", () => {
    expect(parseEdl(input([{ id: "x", type: "image", fromFrame: 0, toFrame: 10 }])).ok).toBe(false);
  });
  it("draws an « A vs B » screen: one half, then the other with the winner lit up", () => {
    const edl = base([
      {
        id: "vs",
        type: "versus",
        left: "cars",
        right: "boats",
        winner: "right",
        accent: "#00FF00",
        fromFrame: 0,
        toFrame: 120,
        rightFrame: 30,
      },
    ]);
    const painter = new GraphicsPainter(edl, 108, 192);
    const at = (t: number, y0: number, y1: number, pred?: (r: number, g: number, b: number) => boolean) => {
      const c = createCanvas(108, 192);
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, 108, 192);
      painter.draw(ctx, t);
      return painted(ctx.getImageData(0, y0, 108, y1 - y0).data, pred);
    };
    const half = 108 * 96;
    // Vertical frame: the first side fills the top half, the bottom is still the shot.
    expect(at(20, 0, 90)).toBeGreaterThan(half * 0.8);
    expect(at(20, 100, 192)).toBeLessThan(half * 0.05);
    // After the verdict, the second half is in the accent colour.
    const green = (r: number, g: number, b: number) => g > 180 && r < 80 && b < 80;
    expect(at(80, 100, 192, green)).toBeGreaterThan(half * 0.5);
    expect(at(80, 0, 90, green)).toBeLessThan(half * 0.05);
  });

  it("refuses a versus whose second half comes after it ends", () => {
    const parsed = parseEdl(
      input([{ id: "vs", type: "versus", left: "a", right: "b", fromFrame: 0, toFrame: 30, rightFrame: 40 }]),
    );
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.diagnostics.map((d) => d.code)).toContain("graphics.range");
  });

  const title = (style: string, extra: object = {}) => ({
    id: "t",
    type: "title",
    style,
    fromFrame: 0,
    toFrame: 90,
    x: style === "side" ? 0.76 : 0.5,
    accent: "#00FF00",
    lines: [
      { accent: true, words: [{ text: "8.5", fromFrame: 10, count: 8.5 }] },
      {
        words: [
          { text: "YEARS", fromFrame: 20 },
          { text: "AGO", fromFrame: 40 },
        ],
      },
    ],
    ...extra,
  });

  it("draws a title: a panel in place of the shot, or a shade beside the speaker", () => {
    const [W, H] = [192, 108];
    const wide = (g: unknown) => {
      const parsed = parseEdl({
        ...input([g]),
        output: { ...input([]).output, format: "long", width: W, height: H },
      });
      if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
      const painter = new GraphicsPainter(parsed.edl, W, H);
      return (t: number, x0 = 0, x1 = W) => {
        const c = createCanvas(W, H);
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, W, H);
        painter.draw(ctx, t);
        return ctx.getImageData(x0, 0, x1 - x0, H).data;
      };
    };
    const green = (r: number, g: number, b: number) => g > 150 && r < 110 && b < 110;
    const white = (r: number, g: number, b: number) => r + g + b > 740;
    const full = wide(title("full"));
    // The panel hides the shot; the figure comes in on its word, « ago » on its own.
    expect(painted(full(30), white)).toBeLessThan(W * H * 0.15);
    expect(painted(full(9), green)).toBeLessThan(W);
    expect(painted(full(35), green)).toBeGreaterThan(W * H * 0.03);
    expect(painted(full(60), white)).toBeGreaterThan(painted(full(38), white));
    // Beside the speaker: their half of the frame is untouched.
    const side = wide(title("side"));
    expect(painted(side(60, 0, 70), white)).toBe(70 * H);
    expect(painted(side(60, 120, W), green)).toBeGreaterThan(50);
    // It never stands still: a frozen picture would read as a fault.
    expect(Buffer.compare(Buffer.from(full(70)), Buffer.from(full(71)))).not.toBe(0);
  });

  it("keeps a title of a vertical frame clear of the platform's buttons", () => {
    const area = { top: 0.14, bottom: 0.25, left: 0.05, right: 0.2 };
    const line = { accent: true, words: [{ text: "RESPONSABILITÉ", fromFrame: 0 }] };
    const parsed = parseEdl({
      ...input([title("full", { lines: [line] })]),
      output: { ...input([]).output, captions: { safeArea: area } },
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const [W, H] = [540, 960];
    const painter = new GraphicsPainter(parsed.edl, W, H);
    const c = createCanvas(W, H);
    const ctx = c.getContext("2d");
    painter.draw(ctx, 80);
    const green = (r: number, g: number, b: number) => g > 150 && r < 110 && b < 110;
    const strip = (x0: number, x1: number) =>
      painted(ctx.getImageData(Math.round(x0 * W), 0, Math.round((x1 - x0) * W), H).data, green);
    expect(strip(0.8, 1)).toBe(0);
    expect(strip(0, 0.05)).toBe(0);
    // It still fills the room it has.
    expect(strip(0.72, 0.8)).toBeGreaterThan(50);
    expect(strip(0.05, 0.13)).toBeGreaterThan(50);
  });

  it("refuses a title with a word outside its span", () => {
    const parsed = parseEdl(input([title("full", { toFrame: 35 })]));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.diagnostics.map((d) => d.code)).toContain("graphics.range");
  });
});

describe("an EDL without theme nor language", () => {
  // Hashes taken from the painter as it was before themes (commit 0e72e5a).
  it.skipIf(rasterizer() !== reference.rasterizer)("draws the very same pixels as before", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-legacy-"));
    const red = createCanvas(64, 48);
    const ctx = red.getContext("2d");
    ctx.fillStyle = "#FF0000";
    ctx.fillRect(0, 0, 64, 48);
    await writeFile(join(dir, "red.png"), red.toBuffer("image/png"));
    expect(await legacyFrames(dir)).toEqual(reference.frames);
  });
});

const registry = await PresetRegistry.load();

/** Pixels of one graphic, or several, over a plain picture, with an output theme and language. */
const shot = (
  graphic: object | object[],
  t: number,
  o: { theme?: string; language?: string; W?: number; H?: number; bg?: string; hidden?: object } = {},
) => {
  const { W = 270, H = 480, bg = "#48607A" } = o;
  const raw = input([graphic].flat().map((g) => ({ id: "g", fromFrame: 0, toFrame: 90, ...g })));
  const parsed = parseEdl({
    ...raw,
    output: {
      ...raw.output,
      format: W > H ? "long" : "short",
      width: W,
      height: H,
      ...(o.theme && { theme: o.theme }),
      ...(o.language && { language: o.language }),
      ...(o.hidden && { captions: { safeArea: o.hidden } }),
    },
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  const painter = new GraphicsPainter(parsed.edl, W, H, o.theme ? themeOf(registry, o.theme) : undefined);
  const ctx = createCanvas(W, H).getContext("2d");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  painter.draw(ctx, t);
  return (x0 = 0, y0 = 0, x1 = W, y1 = H) => ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
};
const same = (a: Uint8ClampedArray, b: Uint8ClampedArray) =>
  Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

/** Bounds and count of the pixels a test picks, in a picture `W` wide. */
const boundsOf = (data: Uint8ClampedArray, W: number, pred: (r: number, g: number, b: number) => boolean) => {
  const b = { x0: W, y0: data.length / 4 / W, x1: -1, y1: -1, n: 0 };
  for (let i = 0; i < data.length; i += 4) {
    if (!pred(data[i] as number, data[i + 1] as number, data[i + 2] as number)) continue;
    const [x, y] = [(i / 4) % W, Math.floor(i / 4 / W)];
    b.x0 = Math.min(b.x0, x);
    b.x1 = Math.max(b.x1, x);
    b.y0 = Math.min(b.y0, y);
    b.y1 = Math.max(b.y1, y);
    b.n++;
  }
  return b;
};

const THEMES = ["magazine@1", "minimal@1", "cinema@1", "cinema-bold@1"];
const yellow = (r: number, g: number, b: number) => r > 200 && g > 170 && b < 130;
const white = (r: number, g: number, b: number) => r + g + b > 720;

describe("graphics in a theme", () => {
  it("draws every text in the theme's fonts", () => {
    const kinds = [
      { type: "counter", to: 99 },
      { type: "pop", text: "Wow" },
      { type: "slide", text: "Go" },
      { type: "cta", text: "Sub" },
      { type: "versus", left: "a", right: "b" },
      { type: "title", lines: [{ accent: true, words: [{ text: "Yes", fromFrame: 0 }] }] },
    ];
    for (const k of kinds) {
      const drawn = [undefined, ...THEMES].map((theme) =>
        Buffer.from(shot(k, 50, { ...(theme && { theme }) })()).toString("latin1"),
      );
      expect(new Set(drawn).size, k.type).toBe(5);
    }
  });

  it("keeps one colour from the first digit to the last, with its unit", () => {
    const g = { type: "counter", to: 80, suffix: " km", color: "#FFFFFF", accent: "#FFE14D" };
    for (const t of [30, 80]) {
      const themed = shot(g, t, { theme: "magazine@1" })();
      expect(painted(themed, yellow)).toBeGreaterThan(200);
      expect(painted(themed, white)).toBe(0);
    }
    expect(painted(shot(g, 30)(), white)).toBeGreaterThan(200);
  });

  it("writes what the number counts under it", () => {
    const g = { type: "counter", to: 80, y: 0.4, color: "#00FF00", accent: "#FFE14D" };
    const green = (r: number, gg: number, b: number) => gg > 180 && r < 120 && b < 120;
    for (const theme of [undefined, "magazine@1", "cinema@1"]) {
      const o = theme ? { theme } : {};
      const labelled = shot({ ...g, label: "élèves par an" }, 80, o);
      expect(painted(labelled(0, 192, 270, 480), green), theme).toBeGreaterThan(60);
      expect(painted(labelled(0, 0, 270, 192), green), theme).toBe(0);
      expect(painted(shot(g, 80, o)(0, 192, 270, 480), green), theme).toBe(0);
    }
  });

  it("keeps that label in the frame when the number stands near an edge", () => {
    const g = { type: "counter", to: 8, y: 0.4, color: "#00FF00", accent: "#FFE14D" };
    const green = (r: number, gg: number, b: number) => gg > 150 && r < 120 && b < 120;
    for (const [W, H] of [
      [270, 480],
      [480, 270],
    ] as const)
      for (const theme of [undefined, ...THEMES])
        for (const label of ["élèves par an", "kilomètres parcourus en un an par jour"]) {
          const at = (x: number) =>
            boundsOf(
              shot({ ...g, x, label }, 80, { W, H, bg: "#000000", ...(theme && { theme }) })(),
              W,
              green,
            );
          const centre = at(0.5);
          expect(centre.n).toBeGreaterThan(60);
          for (const x of [0, 0.05, 0.2, 0.8, 0.95, 1]) {
            const b = at(x);
            const name = `${theme} ${W}x${H} x=${x}`;
            expect(b.x0, name).toBeGreaterThanOrEqual(0.02 * W);
            expect(b.x1, name).toBeLessThanOrEqual(0.98 * W);
          }
          // Under the number, and not at the middle of the frame, as long as there is room.
          expect(at(0.05).x0).toBeLessThanOrEqual(centre.x0);
        }
  });

  it("keeps a counter and its label in the frame, on every side", () => {
    const ink = (r: number, gg: number, b: number) => (gg > 150 && b < 130) || (r > 150 && b > 150);
    const g = { type: "counter", to: 1250, suffix: " km", color: "#00FF00", accent: "#FF00FF" };
    // Landed, then at the top of its bump.
    for (const [W, H] of [
      [270, 480],
      [480, 270],
    ] as const)
      for (const theme of THEMES)
        for (const label of [undefined, "parcourus en un an"])
          for (const sizeRel of [0.08, 0.3])
            for (const [x, y] of [
              [0, 0],
              [1, 0],
              [0, 1],
              [1, 1],
              [0.5, 0.99],
              [0.02, 0.5],
            ] as const)
              for (const t of [70, 79]) {
                const o = { W, H, bg: "#000000", theme, language: "fr" };
                const b = boundsOf(shot({ ...g, x, y, sizeRel, ...(label && { label }) }, t, o)(), W, ink);
                const name = `${theme} ${W}x${H} ${label} ${sizeRel} at ${x},${y} t=${t}`;
                expect(b.n, name).toBeGreaterThan(20);
                expect(b.x0, name).toBeGreaterThanOrEqual(2);
                expect(b.y0, name).toBeGreaterThanOrEqual(2);
                expect(b.x1, name).toBeLessThan(W - 2);
                expect(b.y1, name).toBeLessThan(H - 2);
              }
  });

  it("keeps a long number beside the speaker, on the side it was given", () => {
    const ink = (r: number, gg: number, b: number) => (gg > 150 && b < 130) || (r > 150 && b > 150);
    const g = { type: "counter", to: 12480.5, decimals: 1, suffix: " km", y: 0.42, sizeRel: 0.2 };
    const [W, H] = [480, 270];
    for (const theme of THEMES)
      for (const label of [undefined, "parcourus à vélo pour les repérages"])
        for (const t of [70, 79]) {
          const o = { W, H, bg: "#000000", theme, language: "fr" };
          const colors = { color: "#00FF00", accent: "#FF00FF", ...(label && { label }) };
          const at = (x: number) => boundsOf(shot({ ...g, ...colors, x }, t, o)(), W, ink);
          const [right, left] = [at(0.72), at(0.28)];
          const name = `${theme} ${label} t=${t}`;
          expect(right.x0, name).toBeGreaterThan(0.4 * W);
          expect(left.x1, name).toBeLessThan(0.6 * W);
        }
  });

  it("writes that label at half the size of the number at least", () => {
    const g = { type: "counter", to: 8, y: 0.4, sizeRel: 0.075, color: "#00FF00", accent: "#FF00FF" };
    const [W, H] = [540, 960];
    const green = (r: number, gg: number, b: number) => gg > 150 && r < 100 && b < 100;
    const pink = (r: number, gg: number, b: number) => r > 150 && b > 150 && gg < 100;
    for (const theme of [undefined, ...THEMES]) {
      const o = { W, H, bg: "#000000", ...(theme && { theme }) };
      const px = shot({ ...g, label: "HE" }, 80, o)();
      const [number, label] = [boundsOf(px, W, pink), boundsOf(px, W, green)];
      const ratio = (label.y1 - label.y0) / (number.y1 - number.y0);
      expect(ratio, theme).toBeGreaterThan(0.45);
      expect(ratio, theme).toBeLessThan(0.7);
      expect(label.y0, theme).toBeGreaterThan(number.y1);
    }
  });

  it("centres the words of a title on their line, over the whole shot and beside the speaker", () => {
    const lines = [{ words: [{ text: "HEURE", fromFrame: 0 }] }];
    const green = (r: number, gg: number, b: number) => gg > 180 && r < 120 && b < 120;
    const [W, H] = [960, 540];
    for (const theme of THEMES)
      for (const [style, y] of [
        ["full", 0.5],
        ["side", 0.4],
      ] as const) {
        const g = { type: "title", style, y, x: 0.76, color: "#00FF00", accent: "#FF00FF", lines };
        const b = boundsOf(shot(g, 45, { W, H, theme })(), W, green);
        expect(b.n).toBeGreaterThan(300);
        // Capitals and nothing else: their middle is that of the line.
        expect(Math.abs((b.y0 + b.y1 + 1) / 2 - y * H), `${theme} ${style}`).toBeLessThanOrEqual(1.5);
      }
  });

  it("keeps the blocks of a quantity clear of its figure, comma included", () => {
    const lines = [{ accent: true, words: [{ text: "8,5", fromFrame: 0, count: 8.5 }] }];
    const [W, H] = [960, 540];
    for (const theme of THEMES)
      for (const style of ["full", "side"]) {
        const g = { type: "title", style, x: 0.76, y: 0.5, accent: "#FFE14D", lines };
        const px = shot(g, 60, { W, H, theme })();
        const rows = Array.from(
          { length: H },
          (_, y) => painted(px.subarray(y * W * 4, (y + 1) * W * 4), yellow) > 0,
        );
        // The figure, then the blocks: two bands of the accent colour, a gap between them.
        expect(rows.filter((on, y) => on && !rows[y - 1]).length, `${theme} ${style}`).toBe(2);
      }
  });

  describe("two graphics with the same id", () => {
    const over = (text: string, y: number, extra: object = {}) => ({
      type: "title",
      style: "over",
      box: { x: 0.1, y, w: 0.8, h: 0.2 },
      lines: [{ accent: true, words: [{ text, fromFrame: 0 }] }],
      ...extra,
    });
    const counter = (label: string, y: number) => ({ type: "counter", to: 8, label, y });

    it("each draw their own words", () => {
      for (const [a, b] of [
        [over("Oui", 0.1), over("Jamais", 0.6)],
        [counter("ans", 0.2), counter("kilomètres", 0.7)],
      ] as const) {
        const o = { theme: "cinema@1" };
        const twins = shot([a, b], 45, o)();
        const apart = shot([a, { ...b, id: "h" }], 45, o)();
        expect(same(twins, apart), a.type).toBe(true);
      }
    });

    it("keep what each has made while the other is off screen", () => {
      const later = { fromFrame: 90, toFrame: 119, lines: [{ words: [{ text: "Non", fromFrame: 90 }] }] };
      const parsed = base([
        { id: "g", fromFrame: 0, toFrame: 60, ...over("Oui", 0.1) },
        { id: "g", ...over("Non", 0.6, later) },
      ]);
      const get = BlockCache.prototype.get;
      let made = 0;
      const spy = vi.spyOn(BlockCache.prototype, "get").mockImplementation(function (
        this: BlockCache,
        owner,
        key,
        make,
      ) {
        return get.call(this, owner, key, () => {
          made++;
          return make();
        });
      });
      try {
        const painter = new GraphicsPainter(parsed, 108, 192, themeOf(registry, "cinema@1"));
        const ctx = createCanvas(108, 192).getContext("2d");
        painter.draw(ctx, 30);
        const first = made;
        expect(first).toBeGreaterThan(0);
        painter.draw(ctx, 31);
        expect(made).toBe(first);
      } finally {
        spy.mockRestore();
      }
    });
  });

  it("writes numbers in the language spoken: counters, and titles that count", () => {
    const counter = { type: "counter", to: 1234.5, decimals: 1 };
    const title = {
      type: "title",
      lines: [{ accent: true, words: [{ text: "1234", fromFrame: 0, count: 1234.5 }] }],
    };
    for (const g of [counter, title]) {
      const [fr, en, none] = ["fr", "en", undefined].map((language) =>
        shot(g, 12, { ...(language && { language }) })(),
      ) as [Uint8ClampedArray, Uint8ClampedArray, Uint8ClampedArray];
      expect(same(fr, en), g.type).toBe(false);
      expect(same(none, en), g.type).toBe(false);
    }
  });

  it("does not bounce when the theme is still", () => {
    const at = (t: number, theme: string) => shot({ type: "pop", text: "Wow" }, t, { theme })();
    expect(same(at(0, "cinema@1"), at(40, "cinema@1"))).toBe(true);
    expect(same(at(2, "magazine@1"), at(40, "magazine@1"))).toBe(false);
  });
});

describe("a full-frame title", () => {
  const [W, H] = [216, 384];
  /** The four corners of a frame filled with `color`, under a title drawn mid-life. */
  const corners = (color: string, under?: "shot" | "veil", theme?: string) => {
    const edl = base([
      {
        id: "t",
        type: "title",
        lines: [{ words: [{ text: "Oui", fromFrame: 0 }] }],
        fromFrame: 0,
        toFrame: 90,
      },
    ]);
    const painter = new GraphicsPainter(
      edl,
      W,
      H,
      theme ? themeOf(registry, theme) : undefined,
      undefined,
      under,
    );
    const ctx = createCanvas(W, H).getContext("2d");
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, W, H);
    painter.draw(ctx, 45);
    return [0, W - 1].flatMap((x) =>
      [0, H - 1].map((y) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3)),
    );
  };

  it("with a theme, stands on the running shot, blurred and darkened; without one, on its panel", () => {
    for (const theme of THEMES)
      for (const under of ["shot", "veil"] as const) {
        const [red, blue] = [corners("#FF0000", under, theme), corners("#0000FF", under, theme)];
        for (const [i, [r, , b]] of red.entries()) {
          expect(r, `${theme} ${under}`).toBeGreaterThan((blue[i]?.[0] as number) + 20);
          expect(b, `${theme} ${under}`).toBeLessThan((blue[i]?.[2] as number) - 20);
          expect(r).toBeLessThan(140);
        }
      }
    expect(corners("#FF0000", "shot")).toEqual(corners("#0000FF", "shot"));
  });
});

describe("a title over the shot", () => {
  const over = (extra: object = {}) => ({
    type: "title",
    style: "over",
    lines: [
      {
        words: [
          { text: "Le", fromFrame: 0 },
          { text: "prix", fromFrame: 5 },
        ],
      },
      { accent: true, words: [{ text: "ÉLEVÉ", fromFrame: 10 }] },
    ],
    ...extra,
  });

  it("draws text inside its frame and leaves the rest of the shot untouched", () => {
    for (const [W, H] of [
      [270, 480],
      [480, 270],
    ] as const)
      for (const theme of [undefined, ...THEMES])
        for (const mark of ["underline", "highlight", "circle"])
          for (const box of [undefined, { x: 0.3, y: 0.1, w: 0.4, h: 0.2 }]) {
            const px = shot(over({ mark, ...(box && { box }) }), 70, { W, H, ...(theme && { theme }) });
            const b = box ?? TITLE_OVER_BOX;
            const name = `${theme} ${mark} ${W}x${H}`;
            const inside = px(
              Math.floor(b.x * W),
              Math.floor(b.y * H),
              Math.ceil((b.x + b.w) * W),
              Math.ceil((b.y + b.h) * H),
            );
            expect(
              painted(inside, (r, g, bl) => (r > 180 && g > 180 && bl < 215) || r + g + bl > 700),
              name,
            ).toBeGreaterThan(100);
            // Only a soft shadow may cross the edge: nothing bright outside.
            const bright = (r: number, g: number, bl: number) =>
              r > 0x48 + 12 || g > 0x60 + 12 || bl > 0x7a + 12;
            expect(painted(px(), bright), name).toBe(painted(inside, bright));
            for (const [x, y] of [
              [0, 0],
              [W - 1, 0],
              [0, H - 1],
              [W - 1, H - 1],
            ] as const)
              expect([...px(x, y, x + 1, y + 1)], name).toEqual([0x48, 0x60, 0x7a, 255]);
          }
  });

  it("holds five lines and a very long word in its frame", () => {
    const line = (accent: boolean, ...texts: string[]) => ({
      accent,
      words: texts.map((text) => ({ text, fromFrame: 0 })),
    });
    const lines = [
      line(false, "ÇA", "FAIT"),
      line(true, "Anticonstitutionnellement"),
      line(false, "«", "l’œuvre", "»"),
      line(true, "ÉLEVÉ"),
      line(false, "gênée"),
    ];
    for (const mark of ["underline", "highlight", "circle"]) {
      const px = shot(over({ lines, mark }), 80, { theme: "magazine@1", bg: "#000000" });
      const b = TITLE_OVER_BOX;
      const inside = px(
        Math.floor(b.x * 270),
        Math.floor(b.y * 480),
        Math.ceil((b.x + b.w) * 270),
        Math.ceil((b.y + b.h) * 480),
      );
      expect(painted(inside), mark).toBeGreaterThan(500);
      expect(painted(px()), mark).toBe(painted(inside));
    }
  });

  it("stays clear of what the platforms hide when it has no frame of its own", () => {
    const hidden = { top: 0.14, bottom: 0.25, left: 0.05, right: 0.2 };
    const lines = [{ accent: true, words: [{ text: "RESPONSABILITÉ", fromFrame: 0 }] }];
    for (const style of ["over", "full"])
      for (const theme of [undefined, ...THEMES]) {
        const px = shot(over({ style, lines }), 70, { hidden, ...(theme && { theme }) });
        const strip = (x0: number, x1: number) =>
          painted(px(Math.round(x0 * 270), 0, Math.round(x1 * 270)), yellow);
        expect(strip(0.8, 1), `${style} ${theme}`).toBe(0);
        expect(strip(0, 0.05), `${style} ${theme}`).toBe(0);
        // It still fills the room it has.
        expect(strip(0.65, 0.8), `${style} ${theme}`).toBeGreaterThan(20);
      }
  });

  it("keeps the underline of a full title off an accented capital below, with a theme too", () => {
    const [W, H] = [540, 960];
    const lines = (below: string) => [
      { accent: true, words: [{ text: "HOMME", fromFrame: 0 }] },
      { words: [{ text: below, fromFrame: 0 }] },
    ];
    const green = (r: number, g: number, b: number) => g > 170 && r < 120 && b < 120;
    for (const theme of [undefined, ...THEMES]) {
      const o = { W, H, bg: "#000000", ...(theme && { theme }) };
      const px = shot(
        { type: "title", style: "full", color: "#00FF00", accent: "#FFE14D", lines: lines("ÉTÉ") },
        70,
        o,
      )();
      const [bar, word] = [boundsOf(px, W, yellow), boundsOf(px, W, green)];
      expect(word.y0, theme).toBeGreaterThan(bar.y1);
    }
  });

  it("brings each word in when it is said", () => {
    const n = (t: number) => painted(shot(over(), t, { theme: "cinema@1" })(), (r, g) => r > 200 && g > 180);
    expect(n(2)).toBeGreaterThan(0);
    expect(n(7)).toBeGreaterThan(n(2));
    expect(n(12)).toBeGreaterThan(n(7));
  });

  it("circles the line that matters in the accent colour", () => {
    const g = over({ color: "#FFFFFF", accent: "#00FF00", box: { x: 0.1, y: 0.4, w: 0.8, h: 0.3 } });
    const green = (r: number, gg: number, b: number) => gg > 170 && r < 120 && b < 120;
    const extent = (mark: string) => {
      const data = shot({ ...g, mark }, 80, { theme: "magazine@1" })();
      const b = { x0: 270, x1: 0, y0: 480, y1: 0 };
      for (let i = 0; i < data.length; i += 4) {
        if (!green(data[i] as number, data[i + 1] as number, data[i + 2] as number)) continue;
        const [x, y] = [(i / 4) % 270, Math.floor(i / 4 / 270)];
        b.x0 = Math.min(b.x0, x);
        b.x1 = Math.max(b.x1, x);
        b.y0 = Math.min(b.y0, y);
        b.y1 = Math.max(b.y1, y);
      }
      return b;
    };
    const [circle, line] = [extent("circle"), extent("underline")];
    // Wider than tall, and past the word on both sides.
    expect(circle.x1 - circle.x0).toBeGreaterThan(line.x1 - line.x0);
    expect(circle.y1 - circle.y0).toBeGreaterThan(line.y1 - line.y0);
  });

  it("never writes in dark ink where the highlighter has not been yet", () => {
    const words = [
      { text: "Trois", fromFrame: 0 },
      { text: "jours", fromFrame: 3 },
      { text: "gagnés", fromFrame: 12 },
    ];
    const g = {
      ...over({ mark: "highlight", accent: "#FFE14D", box: { x: 0.1, y: 0.3, w: 0.8, h: 0.3 } }),
      lines: [{ accent: true, words }],
    };
    const [W, H] = [480, 270];
    const dark = (r: number, gg: number, b: number) => r < 0x50 && gg < 0x50 && b < 0x50;
    for (const theme of [undefined, ...THEMES]) {
      let most = 0;
      for (let t = 0; t <= 30; t++) {
        const px = shot(g, t, { W, H, bg: "#909090", ...(theme && { theme }) })();
        const [ink, mark] = [boundsOf(px, W, dark), boundsOf(px, W, yellow)];
        most = Math.max(most, ink.n);
        if (ink.n === 0) continue;
        const name = `${theme} t=${t}`;
        expect(ink.x0, name).toBeGreaterThan(mark.x0);
        expect(ink.x1, name).toBeLessThanOrEqual(mark.x1 + 1);
        expect(ink.y0, name).toBeGreaterThan(mark.y0);
        expect(ink.y1, name).toBeLessThan(mark.y1);
      }
      expect(most, theme).toBeGreaterThan(500);
    }
  });

  it("only marks the accent by default in a theme that has a marker", () => {
    const at = (theme: string, mark?: string) =>
      shot(over({ ...(mark && { mark }) }), 80, { theme, bg: "#000000" })();
    expect(same(at("cinema@1"), at("cinema@1", "underline"))).toBe(false);
    expect(same(at("magazine@1"), at("magazine@1", "underline"))).toBe(true);
  });
});

describe("renderVideo", () => {
  it("draws in the theme of the EDL, and names a theme that does not exist", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-theme-"));
    const still = createCanvas(108, 192);
    await writeFile(join(dir, "s.png"), still.toBuffer("image/png"));
    await ffmpeg(["-v", "error", "-f", "lavfi", "-i", "anullsrc", "-t", "1", join(dir, "a.wav")]);
    const frame = async (theme?: string) => {
      const raw = input([{ id: "g", type: "pop", text: "Wow", sizeRel: 0.2, fromFrame: 0, toFrame: 6 }]);
      const parsed = parseEdl({
        ...raw,
        output: { ...raw.output, ...(theme && { theme }) },
        video: [{ id: "main", clips: [{ id: "c1", source: "s", in: 0, out: 0.2, at: 0 }] }],
      });
      if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
      const out = join(dir, "o.mp4");
      await renderVideo(parsed.edl, dir, join(dir, "a.wav"), out, registry);
      const raw8 = join(dir, "f.gray");
      await ffmpeg([
        "-v",
        "error",
        "-y",
        "-i",
        out,
        "-frames:v",
        "1",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "gray",
        raw8,
      ]);
      return (await readFile(raw8)).filter((v) => v > 128).length;
    };
    // First frame: « still » is already there in full, the unthemed pop has barely started.
    expect(await frame("cinema@1")).toBeGreaterThan((await frame()) + 50);
    await expect(frame("absent@1")).rejects.toThrow(/absent@1/);
  });
});

describe("the colours of an edit", () => {
  const palette = {
    text: "#F2FAFE",
    accent: "#91D9FA",
    ink: "#061921",
    background: "#0E3545",
    onLight: { text: "#0C2028", accent: "#015B77" },
  };
  const title = {
    id: "t",
    fromFrame: 0,
    toFrame: 90,
    type: "title",
    style: "over",
    lines: [{ accent: true, words: [{ text: "MAJEUR", fromFrame: 0 }] }],
    color: palette.text,
    accent: palette.accent,
  };
  /** The drawing on a plain shot of this grey, and how many of its pixels are of a colour. */
  const drawn = (grey: number, extra: object = {}, colours: Palette = palette) => {
    const edl = base([{ ...title, ...extra }]);
    edl.output.theme = "editorial@1";
    edl.output.palette = colours;
    const [W, H] = [270, 480];
    const ctx = createCanvas(W, H).getContext("2d");
    const painter = new GraphicsPainter(edl, W, H, editTheme(registry, edl), undefined, "shot");
    ctx.fillStyle = `rgb(${grey},${grey},${grey})`;
    ctx.fillRect(0, 0, W, H);
    painter.draw(ctx, 60);
    const { data } = ctx.getImageData(0, 0, W, H);
    const of = (hex: string) => {
      const c = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
      return painted(data, (...rgb) => rgb.every((v, k) => Math.abs(v - (c[k] as number)) < 6));
    };
    return { of, darker: painted(data, (r, g, b) => r === g && g === b && r < grey - 8) };
  };

  it("are light on a dark shot, deep and without a shadow on a bright one", () => {
    const dark = drawn(60);
    expect(dark.of(palette.accent)).toBeGreaterThan(200);
    expect(dark.of(palette.onLight.accent)).toBe(0);
    const bright = drawn(240);
    expect(bright.of(palette.onLight.accent)).toBeGreaterThan(200);
    expect(bright.of(palette.accent)).toBe(0);
    expect(bright.darker).toBe(0);
  });

  it("put the strong words of a title in the second one, their mark in the first", () => {
    const second = "#FDC436";
    const dark = drawn(60, {}, { ...palette, second });
    expect(dark.of(second)).toBeGreaterThan(200);
    expect(dark.of(palette.accent)).toBeGreaterThan(50);
    expect(drawn(240, {}, { ...palette, second }).of(second)).toBe(0);
  });

  it("give way to those the user gave a title", () => {
    const own = drawn(240, { accent: "#D7263D" });
    expect(own.of("#D7263D")).toBeGreaterThan(200);
    expect(own.of(palette.onLight.accent)).toBe(0);
  });
});
