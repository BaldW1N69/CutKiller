import { parseEdl } from "@cutkiller/core";
import { createCanvas } from "canvas";
import { describe, expect, it } from "vitest";
import { GraphicsPainter } from "../src";
import { placeAt } from "../src/motion/marks";

const [W, H] = [640, 360];
const read = (graphics: unknown[]) =>
  parseEdl({
    version: "1.2.0",
    output: { format: "long", width: W, height: H, fps: 30, video: { bitrateMbps: 4 }, audio: {} },
    sources: { s: { path: "s.png", still: true, hasAudio: false } },
    video: [{ id: "main", clips: [{ id: "c1", source: "s", in: 0, out: 4, at: 0 }] }],
    graphics: graphics.map((g, i) => ({ id: `g${i}`, fromFrame: 10, toFrame: 40, ...(g as object) })),
  });

/** Where the picture is lit at a frame: how much, and the middle and edges of it (fractions). */
function lit(graphic: object, t: number) {
  const parsed = read([graphic]);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  const painter = new GraphicsPainter(parsed.edl, W, H);
  const ctx = createCanvas(W, H).getContext("2d");
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, W, H);
  painter.draw(ctx, t);
  const { data } = ctx.getImageData(0, 0, W, H);
  const [xs, ys]: [number[], number[]] = [[], []];
  for (let i = 0; i < data.length; i += 4)
    if ((data[i] as number) > 90) {
      xs.push((i / 4) % W);
      ys.push(Math.floor(i / 4 / W));
    }
  const span = (v: number[], of: number) =>
    v.length
      ? ([v.reduce((a, b) => Math.min(a, b)) / of, v.reduce((a, b) => Math.max(a, b)) / of] as const)
      : ([0, 0] as const);
  return { n: xs.length, x: span(xs, W), y: span(ys, H) };
}

describe("words, names and lines set over a shot", () => {
  it("writes a label where it is asked, there at once and gone at once", () => {
    const g = { type: "label", text: "RECORD", x: 0.9, y: 0.8, anchor: "right", sizeRel: 0.1 };
    expect(lit(g, 9).n).toBe(0);
    expect(lit(g, 40).n).toBe(0);
    const seen = lit(g, 10);
    expect(seen.n).toBe(lit(g, 39).n);
    expect(seen.x[1]).toBeCloseTo(0.9, 1);
    expect(seen.x[0]).toBeGreaterThan(0.6);
    expect((seen.y[0] + seen.y[1]) / 2).toBeCloseTo(0.8, 1);
  });

  it("types it in place, and stands it upright", () => {
    const g = { type: "label", text: "ABCD", sizeRel: 0.1, typedFrames: 8 };
    const [some, all] = [lit(g, 13), lit(g, 30)];
    expect(some.n).toBeLessThan(all.n);
    expect(some.x[0]).toBe(all.x[0]);
    const up = lit({ type: "label", text: "ABCD", sizeRel: 0.1, vertical: true }, 20);
    expect((up.y[1] - up.y[0]) * H).toBeGreaterThan((up.x[1] - up.x[0]) * W * 2.5);
    // A hand of its own.
    expect(lit({ type: "label", text: "Record", letters: "script", sizeRel: 0.2 }, 20).n).toBeGreaterThan(
      200,
    );
  });

  it("brings its letters in no order, cut in strips that close up, and cuts them again to leave", () => {
    const g = { type: "label", text: "ABCDEF", sizeRel: 0.1, typedFrames: 12, scattered: true };
    const whole = lit(g, 30);
    // Some are there, not only the first ones, and it ends as it is without the effect.
    expect(lit(g, 14).n).toBeLessThan(whole.n);
    expect(lit(g, 14).x[1]).toBeGreaterThan(0.5);
    const plain = lit({ type: "label", text: "ABCDEF", sizeRel: 0.1 }, 30);
    expect(whole.x[0]).toBeCloseTo(plain.x[0], 2);
    expect(whole.x[1]).toBeCloseTo(plain.x[1], 2);
    const cut = { type: "label", text: "ABCDEF", sizeRel: 0.1, slicedFrames: 6 };
    const wide = (t: number) => lit(cut, t).x[1] - lit(cut, t).x[0];
    expect(wide(10)).toBeGreaterThan(wide(25));
    expect(wide(39)).toBeGreaterThan(wide(25));
    expect(lit(cut, 25).n).toBe(lit({ ...g, scattered: true, typedFrames: 0 }, 25).n);
  });

  it("hangs a name on a point that moves, and never lets it out of the frame", () => {
    const path = [
      { frame: 10, x: 0.2, y: 0.5, size: 1 },
      { frame: 30, x: 0.96, y: 0.05, size: 1 },
    ];
    expect(placeAt(path, 0)).toEqual({ x: 0.2, y: 0.5, size: 1 });
    expect(placeAt(path, 20).x).toBeCloseTo(0.58, 5);
    expect(placeAt(path, 99)).toEqual({ x: 0.96, y: 0.05, size: 1 });
    const g = { type: "tracker", marks: [{ as: "tag", path, text: "RAINBOW BRIDGE", dx: 0.1, dy: -0.1 }] };
    const [first, last] = [lit(g, 18), lit(g, 38)];
    expect(first.x[0]).toBeLessThan(0.55);
    expect(last.x[1]).toBeLessThan(0.985);
    expect(last.y[0]).toBeGreaterThan(0.01);
  });

  it("locks its corners on a thing, then draws its line, then types its name", () => {
    const path = [{ frame: 0, x: 0.3, y: 0.7 }];
    const tag = {
      as: "tag",
      path,
      text: "TAIL LIGHTS",
      below: "TWIN ROUND",
      number: "01",
      box: { w: 0.1, h: 0.1 },
    };
    const g = (more: object = {}) => ({ type: "tracker", marks: [{ ...tag, dx: 0.2, dy: -0.4, ...more }] });
    const n = (t: number, more?: object) => lit(g(more), t).n;
    expect(n(10)).toBeGreaterThan(20);
    expect(lit(g(), 10).x[1]).toBeLessThan(0.42);
    const steps = [10, 13, 16, 19, 28].map((t) => n(t));
    expect([...steps].sort((a, b) => a - b)).toEqual(steps);
    // One after the other.
    expect(n(15, { delay: 6 })).toBe(0);
    // The way of the line changes, not where the name stands.
    expect(lit(g({ line: "drop" }), 35).x[1]).toBeCloseTo(lit(g(), 35).x[1], 2);
    // What goes away gets smaller, and its corners with it.
    const far = [...path, { frame: 30, x: 0.3, y: 0.7, size: 0.4 }];
    const frame = (p: object[]) =>
      lit({ type: "tracker", marks: [{ as: "frame", path: p, w: 0.4, h: 0.4 }] }, 35);
    expect(frame(far).x[1]).toBeLessThan(frame(path).x[1] - 0.05);
    const link = { as: "link", paths: [path, [{ frame: 0, x: 0.8, y: 0.7 }]] };
    expect(lit({ type: "tracker", marks: [link] }, 30).y[0]).toBeLessThan(0.55);
  });

  it("frames a thing, wires points, and draws a viewfinder inside its box", () => {
    const at = (x: number, y: number) => [{ frame: 0, x, y }];
    const frame = lit({ type: "tracker", marks: [{ as: "frame", path: at(0.5, 0.5), w: 0.4, h: 0.2 }] }, 30);
    expect(frame.x[0]).toBeCloseTo(0.3, 1);
    expect(frame.y[1]).toBeCloseTo(0.6, 1);
    const web = { as: "web", paths: [at(0.2, 0.2), at(0.8, 0.2), at(0.5, 0.8)] };
    expect(lit({ type: "tracker", marks: [web] }, 30).n).toBeGreaterThan(300);
    const box = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
    const lines = lit({ type: "viewfinder", box, opacity: 1, crosses: true, dots: true }, 30);
    expect(lines.n).toBeGreaterThan(500);
    expect(lines.x[0]).toBeGreaterThan(0.24);
    expect(lines.x[1]).toBeLessThan(0.76);
  });

  it("refuses frames out of order", () => {
    const path = [
      { frame: 20, x: 0.5, y: 0.5 },
      { frame: 10, x: 0.5, y: 0.5 },
    ];
    expect(read([{ type: "tracker", marks: [{ as: "tag", path, text: "A" }] }]).ok).toBe(false);
  });
});
