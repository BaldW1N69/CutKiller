import { PresetRegistry } from "@cutkiller/style";
import { describe, expect, it } from "vitest";
import { applyLook, LookParamsSchema, lookCube } from "../src/look";

const looks = (await PresetRegistry.load()).all().filter((p) => p.kind === "look");
const of = (over: object) => LookParamsSchema.parse(over);
const luma = ([r, g, b]: number[]) =>
  0.2126 * (r as number) + 0.7152 * (g as number) + 0.0722 * (b as number);
const spread = (c: number[]) => Math.max(...c) - Math.min(...c);

describe("colours as film gives them", () => {
  it("the more vivid, the darker; greys do not move", () => {
    const p = of({ density: 1 });
    expect(luma(applyLook(p, [0.1, 0.3, 0.9]))).toBeLessThan(luma([0.1, 0.3, 0.9]) * 0.85);
    expect(applyLook(p, [0.5, 0.5, 0.5])).toEqual([0.5, 0.5, 0.5]);
  });

  it("raises weak colours more than strong ones", () => {
    const p = of({ vibrance: 0.5 });
    const gain = (c: [number, number, number]) => spread(applyLook(p, c)) / spread(c);
    expect(gain([0.45, 0.5, 0.55])).toBeGreaterThan(gain([0.1, 0.3, 0.8]) + 0.2);
  });

  it("the shadows alone take or lose colour", () => {
    const p = of({ shadowSaturation: -0.5 });
    const share = (c: [number, number, number]) => spread(applyLook(p, c)) / spread(c);
    expect(share([0.2, 0.3, 0.4])).toBeLessThan(0.7);
    expect(share([0.85, 0.9, 0.95])).toBeGreaterThan(0.85);
  });

  it("half a look is half-way", () => {
    const [none, half, whole] = [0, 0.5, 1].map((s) =>
      (lookCube(of({ gamma: 1.5, size: 9 }), "x", s).split("\n")[4 + 4 * 91] as string)
        .split(" ")
        .map(Number),
    ) as [number[], number[], number[]];
    expect(half[0]).toBeCloseTo(((none[0] as number) + (whole[0] as number)) / 2, 5);
  });
});

describe.each(looks.map((p) => [p.name, p] as const))("look %s", (_, preset) => {
  const p = LookParamsSchema.parse(preset.params);

  it("has a sheet that does not contradict itself", () => {
    expect(preset.sheet).toBeDefined();
    expect(preset.sheet?.suits.filter((s) => preset.sheet?.spoils.includes(s))).toEqual([]);
  });

  it("keeps the order of greys, blacks not above a veil", () => {
    const greys = Array.from({ length: 65 }, (_, i) => luma(applyLook(p, [i / 64, i / 64, i / 64])));
    for (let i = 1; i < greys.length; i++)
      expect(greys[i]).toBeGreaterThanOrEqual((greys[i - 1] as number) - 1e-6);
    expect(greys[0]).toBeLessThan(0.08);
  });

  it("keeps every skin a skin", () => {
    // Its sheet says so: under neon signs, skin turns pink.
    if (p.skinProtect < 0.5 || p.saturation === -1 || preset.name === "neon-80s") return;
    for (const skin of [
      [0.9, 0.74, 0.65],
      [0.78, 0.58, 0.47],
      [0.6, 0.42, 0.32],
      [0.36, 0.24, 0.18],
    ] as [number, number, number][]) {
      const [r, g, b] = applyLook(p, skin);
      const hue = (60 * (g - b)) / (r - b);
      expect(r).toBeGreaterThan(g);
      expect(hue).toBeGreaterThan(2);
      expect(hue).toBeLessThan(46);
    }
  });
});
