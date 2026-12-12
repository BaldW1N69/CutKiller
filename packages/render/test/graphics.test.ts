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
