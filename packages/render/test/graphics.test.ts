import { parseEdl } from "@cutkiller/core";
import { createCanvas } from "canvas";
import { describe, expect, it } from "vitest";
import { counterValue, formatCount, GraphicsPainter, graphicPhase } from "../src";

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
    const { mkdtemp, writeFile } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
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
