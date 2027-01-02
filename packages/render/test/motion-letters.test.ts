import type { MotionContent, MotionGraphic } from "@cutkiller/core";
import { PresetRegistry, themeOf } from "@cutkiller/style";
import { createCanvas } from "canvas";
import { describe, expect, it } from "vitest";
import { paired } from "../../../effects/motion/morph/draw";
import { depthOf } from "../../../effects/motion/shapes";
import { drawMotion } from "../src/motion";
import { BlockCache, registerFonts } from "../src/motion/kit";

const theme = themeOf(await PresetRegistry.load(), "editorial@1");
registerFonts([theme.display, theme.accentFont]);
const [W, H] = [640, 360];
const FULL = { x: 0, y: 0, w: 1, h: 1 };

/** Alpha of the drawing alone, at a frame. */
function alpha(content: MotionContent, t: number, over: Partial<MotionGraphic> = {}) {
  const ctx = createCanvas(W, H).getContext("2d");
  const g = {
    id: "g",
    type: "motion",
    fromFrame: 0,
    toFrame: 90,
    content,
    cues: [20],
    zone: "over",
    box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
    origin: "manual",
    hides: [],
    ...over,
  } as MotionGraphic;
  drawMotion({ ctx, g, theme, t, W, H, fps: 30, cache: new BlockCache() });
  const { data } = ctx.getImageData(0, 0, W, H);
  return Array.from({ length: W * H }, (_, i) => data[i * 4 + 3] as number);
}
const share = (a: number[], test: (v: number) => boolean) => a.filter(test).length / a.length;

describe("the shot seen through letters", () => {
  const content: MotionContent = { model: "window", lines: ["Tokyo"], ground: "dark" };
  const at = (t: number) => alpha(content, t, { zone: "full", box: FULL });

  it("closes on the word when it is said, clear letters in a solid ground", () => {
    const on = at(20);
    expect(share(on, (v) => v === 255)).toBeGreaterThan(0.6);
    expect(share(on, (v) => v === 0)).toBeGreaterThan(0.05);
  });

  it("gives the whole frame back at both ends, without a veil", () => {
    expect(share(at(0), (v) => v === 0)).toBe(1);
    expect(share(at(89), (v) => v === 0)).toBeGreaterThan(0.9);
    // Its edges aside, nothing is half there on the way out.
    expect(share(at(84), (v) => v > 0 && v < 255)).toBeLessThan(0.03);
  });
});

describe("words along a curve", () => {
  it.each(["arch", "wave", "ring"] as const)(
    "%s: nothing before its cue, all inside its box after",
    (shape) => {
      const content: MotionContent = { model: "curve", text: "au fil de l'eau", shape };
      expect(share(alpha(content, 10), (v) => v > 0)).toBe(0);
      const on = alpha(content, 60);
      expect(share(on, (v) => v > 200)).toBeGreaterThan(0.005);
      const outside = on.filter((v, i) => {
        const [x, y] = [(i % W) / W, Math.floor(i / W) / H];
        return v > 0 && (x < 0.1 || x > 0.9 || y < 0.1 || y > 0.9);
      });
      expect(outside).toHaveLength(0);
    },
  );
});

describe("a word that turns into another", () => {
  it("pairs the letters they share, in order", () => {
    expect(paired([..."Doute"], [..."Route"])).toEqual([
      [0, 0],
      [1, 1],
      [2, 2],
      [3, 3],
      [4, 4],
    ]);
    expect(paired([..."ab"], [..."b"])).toEqual([
      [0, undefined],
      [1, 0],
    ]);
    expect(paired([], [..."a"])).toEqual([[undefined, 0]]);
  });

  it("is never emptied on the way, and lands on the second word when it is said", () => {
    const content: MotionContent = { model: "morph", words: ["Partir", "Rouler"] };
    const cues = [5, 60];
    const ink = (t: number) => share(alpha(content, t, { cues }), (v) => v > 200);
    const [from, to] = [ink(30), ink(70)];
    for (const t of [46, 49, 52, 55]) expect(ink(t)).toBeGreaterThan(0.6 * Math.min(from, to));
    expect(ink(60)).toBeCloseTo(to, 2);
  });
});

it("measures how far a point is from the edge of a shape", () => {
  const a = new Uint8Array(81).map((_, i) => (i % 9 >= 2 && i % 9 <= 6 ? 255 : 0));
  const d = depthOf(a, 9, 9);
  expect(d[4 * 9 + 4]).toBeGreaterThan(2);
  expect(d[4 * 9]).toBeLessThan(-1);
});
