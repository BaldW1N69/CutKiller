import { describe, expect, it } from "vitest";
import { BRIGHT, contrast, givenPalette, picturePalette, READABLE } from "../src";

const flat = (...parts: [share: number, rgb: [number, number, number]][]) =>
  Uint8Array.from(parts.flatMap(([n, rgb]) => Array.from({ length: n }, () => rgb).flat()));
const hue = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ];
  return ((Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI + 360) % 360;
};
const readable = (p: ReturnType<typeof givenPalette>) => {
  for (const c of [p.text, p.accent]) expect(contrast(c, p.background)).toBeGreaterThanOrEqual(READABLE);
  for (const c of [p.onLight.text, p.onLight.accent])
    expect(contrast(c, BRIGHT)).toBeGreaterThanOrEqual(READABLE);
  if (p.second) expect(contrast(p.second, p.background)).toBeGreaterThanOrEqual(READABLE);
  expect(contrast(p.ink, p.accent)).toBeGreaterThanOrEqual(READABLE);
};

describe("palette of an edit", () => {
  it("takes the hue the pictures show most, not the skin's", () => {
    const skin = [0.78, 0.55, 0.42] as [number, number, number];
    const p = picturePalette([
      { pixels: flat([60, [199, 140, 107]], [30, [39, 120, 178]], [10, [200, 30, 40]]), skin },
    ]);
    expect(hue(p.accent)).toBeGreaterThan(180);
    expect(hue(p.accent)).toBeLessThan(230);
    readable(p);
  });

  it("a pale sky colours an edit, grey pictures get sand", () => {
    const sky = picturePalette([{ pixels: flat([70, [218, 240, 248]], [30, [14, 19, 22]]) }]);
    expect(hue(sky.accent)).toBeGreaterThan(170);
    const grey = picturePalette([{ pixels: flat([50, [120, 121, 120]], [50, [30, 30, 31]]) }]);
    expect(hue(grey.accent)).toBeGreaterThan(25);
    expect(hue(grey.accent)).toBeLessThan(55);
    expect(picturePalette([])).toEqual(grey);
  });

  it("one loud picture does not colour the others", () => {
    const blue = { pixels: flat([100, [40, 90, 170]]) };
    const red = { pixels: flat([100, [250, 20, 20]]) };
    expect(picturePalette([blue, blue, red])).toMatchObject(picturePalette([blue]));
  });

  it("finds a second colour as small as a badge, none when only the skin is left", () => {
    const skin = [0.78, 0.55, 0.42] as [number, number, number];
    const suit: [number, [number, number, number]] = [900, [30, 80, 170]];
    const face: [number, [number, number, number]] = [98, [199, 140, 107]];
    const none = picturePalette([{ pixels: flat(suit, face), skin }]);
    expect(none.second).toBeUndefined();
    const badge = picturePalette([{ pixels: flat(suit, face, [2, [235, 190, 40]]), skin }]);
    expect(badge.accent).toBe(none.accent);
    expect(hue(badge.second as string)).toBeGreaterThan(32);
    expect(hue(badge.second as string)).toBeLessThan(60);
    readable(badge);
  });

  it("reads whatever the hue", () => {
    for (let h = 0; h < 360; h += 15) {
      const at = (k: number) => 128 + 90 * Math.cos(((h - k) * Math.PI) / 180);
      const rgb: [number, number, number] = [at(0), at(120), at(240)].map(Math.round) as never;
      readable(picturePalette([{ pixels: flat([10, rgb]) }]));
    }
  });

  it("reads whatever the colour given", () => {
    const steps = [0, 51, 102, 153, 204, 255];
    for (const r of steps)
      for (const g of steps)
        for (const b of steps)
          readable(givenPalette(`#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`));
  });

  it("keeps the colour given as it is where it reads, and the edit readable where it does not", () => {
    for (const hex of ["#FFE14D", "#8FD6F5"]) expect(givenPalette(hex).accent).toBe(hex);
    expect(givenPalette("#0e5a7a").onLight.accent).toBe("#0E5A7A");
    expect(givenPalette("#0E5A7A", "#ffc436")).toMatchObject({ second: "#FFC436" });
    for (const hex of [
      "#FFE14D",
      "#0E5A7A",
      "#D7263D",
      "#000000",
      "#FFFFFF",
      "#808080",
      "#0000FF",
      "#00FF00",
    ])
      readable(givenPalette(hex));
  });
});
