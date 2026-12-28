import { createCanvas } from "canvas";
import { describe, expect, it } from "vitest";
import { letterboxBar, TexturePainter } from "../src";

/** A dark grey frame with a white square (a window) in the middle. */
function scene(W: number, H: number) {
  const c = createCanvas(W, H);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "rgb(60,60,60)";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#fff";
  ctx.fillRect(W / 2 - 40, H / 2 - 40, 80, 80);
  return { c, ctx };
}
const px = (ctx: ReturnType<typeof scene>["ctx"], x: number, y: number) => [
  ...ctx.getImageData(x, y, 1, 1).data,
];

describe("texture film", () => {
  it("halation : halo chaud autour des hautes lumières, rien loin d'elles", () => {
    const W = 320;
    const H = 240;
    const { ctx } = scene(W, H);
    const before = px(ctx, W / 2 + 46, H / 2);
    new TexturePainter({ grain: 0, vignette: 0, halation: 0.6, bloom: 0 }, W, H).paint(ctx, 0);
    const edge = px(ctx, W / 2 + 46, H / 2);
    // Just outside the window: warmer (red up more than blue).
    expect((edge[0] as number) - (before[0] as number)).toBeGreaterThan(15);
    expect((edge[0] as number) - (edge[2] as number)).toBeGreaterThan(10);
    // Far from it: untouched.
    expect(px(ctx, 10, 10)).toEqual([60, 60, 60, 255]);
  });

  it("bloom : halo néon de la couleur de la source autour d'une lumière vive", () => {
    const W = 320;
    const H = 240;
    const c = createCanvas(W, H);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "rgb(20,20,30)";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "rgb(110,240,255)"; // a cyan neon tube
    ctx.fillRect(W / 2 - 60, H / 2 - 6, 120, 12);
    new TexturePainter({ grain: 0, vignette: 0, halation: 0, bloom: 0.8 }, W, H).paint(ctx, 0);
    const near = px(ctx as never, W / 2, H / 2 + 16);
    // Cyan glow below the tube: blue and green lifted, red barely.
    expect((near[2] as number) - 30).toBeGreaterThan(20);
    expect((near[1] as number) - 20).toBeGreaterThan(15);
    expect((near[0] as number) - 20).toBeLessThan((near[2] as number) - 30);
    expect(px(ctx as never, 5, 5)).toEqual([20, 20, 30, 255]);
  });

  it("grain : même graine, même grain ; graine différente, grain différent", () => {
    const paint = (seed: number) => {
      const { ctx } = scene(160, 120);
      new TexturePainter({ grain: 0.1, vignette: 0, halation: 0, bloom: 0 }, 160, 120).paint(ctx, seed);
      return ctx.getImageData(0, 0, 160, 120).data;
    };
    expect(Buffer.from(paint(3)).equals(Buffer.from(paint(3)))).toBe(true);
    expect(Buffer.from(paint(3)).equals(Buffer.from(paint(4)))).toBe(false);
  });

  it("look complet : bandes noires pures, mêmes octets à chaque passage pour la même graine", () => {
    const W = 320;
    const H = 240;
    const look = { grain: 0.1, vignette: 0.5, halation: 0.6, bloom: 0.4, letterbox: 2 };
    const bar = letterboxBar(W, H, look.letterbox);
    const painter = new TexturePainter(look, W, H);
    const paint = (p: TexturePainter, seed: number) => {
      const { c, ctx } = scene(W, H);
      // A light that runs under the top bar: its glow must not show on the bar.
      ctx.fillRect(100, 0, 40, bar + 10);
      p.paint(ctx, seed);
      return c.toBuffer("raw");
    };
    const first = paint(painter, 7);
    paint(painter, 8);
    expect(paint(painter, 7).equals(first)).toBe(true);
    expect(paint(new TexturePainter(look, W, H), 7).equals(first)).toBe(true);

    const row = 4 * W;
    const black = Buffer.from(new Uint32Array(W * bar).fill(0xff000000).buffer);
    expect(first.subarray(0, bar * row).equals(black)).toBe(true);
    expect(first.subarray((H - bar) * row).equals(black)).toBe(true);
    // The picture itself starts right after them.
    expect(first.subarray(bar * row, (bar + 1) * row).some((v, i) => i % 4 < 3 && v > 0)).toBe(true);
  });

  it("letterbox : hauteur des bandes", () => {
    expect(letterboxBar(1920, 1080, 2.39)).toBe(138);
    expect(letterboxBar(1080, 1920, undefined)).toBe(0);
    expect(letterboxBar(1920, 800, 2)).toBe(0);
  });
});
