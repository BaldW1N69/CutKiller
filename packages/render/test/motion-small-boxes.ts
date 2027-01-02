import { type Box, cueCount } from "@cutkiller/core";
import type { CanvasRenderingContext2D } from "canvas";
import { describe, expect, it } from "vitest";
import {
  breathe,
  DRAWN,
  FRAMES,
  FROM,
  type Frame,
  graphic,
  guarded,
  MORE,
  nameOf,
  paint,
  same,
  THEMES,
} from "./motion-kit";

/** The tests in small boxes of some of the drawings: half of them in each file. */
export const testSmallBoxes = (some: (i: number) => boolean) =>
  describe("motion drawings in small boxes", { timeout: 120_000 }, () => {
    const SMALL = [
      { w: 0.74, h: 0.14 },
      { w: 0.74, h: 0.08 },
      { w: 0.74, h: 0.04 },
      { w: 0.5, h: 0.2 },
      { w: 0.25, h: 0.4 },
      { w: 0.12, h: 0.4 },
      { w: 0.12, h: 0.05 },
      { w: 0.05, h: 0.03 },
    ];
    const all = [...DRAWN, ...MORE]
      .map((c, i) => [`${i} ${nameOf(c)}`, c] as const)
      .filter((_, i) => some(i));

    /** The box and a little around it: what is drawn, and the strongest pixel along its edge. */
    const held = (ctx: CanvasRenderingContext2D, box: Box) => {
      const { width: W, height: H } = ctx.canvas;
      const out = 4;
      const [x0, y0] = [Math.floor(box.x * W) - out, Math.floor(box.y * H) - out];
      const [w, h] = [Math.ceil((box.x + box.w) * W) + out - x0, Math.ceil((box.y + box.h) * H) + out - y0];
      const px = ctx.getImageData(x0, y0, w, h).data;
      const r = { outside: 0, inside: 0, edge: 0 };
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const a = px[(y * w + x) * 4 + 3] as number;
          const near = Math.min(x, y, w - 1 - x, h - 1 - y) - out;
          if (near < 0) r.outside = Math.max(r.outside, a);
          else {
            if (a > 128) r.inside++;
            if (near < 2) r.edge = Math.max(r.edge, a);
          }
        }
      return r;
    };

    it.each(all)("%s: whole in its box, however small", async (_, c) => {
      for (const { W, H } of FRAMES)
        for (const size of SMALL)
          for (const theme of ["magazine@1", "cinema-bold@1"]) {
            await breathe();
            const box = { x: 0.08, y: 0.5, ...size };
            const ctx = guarded(W, H);
            const name = `${theme} ${W}x${H} ${size.w} x ${size.h}`;
            expect(() => paint(ctx, graphic(c, box), 145, { theme }), name).not.toThrow();
            const r = held(ctx, box);
            expect(r.outside, `${name}: outside`).toBe(0);
            expect(r.inside, `${name}: inside`).toBeGreaterThan(0.005 * size.w * W * size.h * H);
            expect(r.edge, `${name}: edge`).toBeLessThan(64);
          }
    });

    it.each(all)("%s: all there before it leaves, on for a second or so", async (_, c) => {
      const f = FRAMES[0] as Frame;
      for (const theme of THEMES) {
        const long = guarded(f.W, f.H);
        paint(long, graphic(c, f.box), 170, { theme });
        const whole = long.getImageData(0, 0, f.W, f.H).data;
        for (const length of [30, 36]) {
          await breathe();
          const n = cueCount(c);
          const cues = Array.from({ length: n }, (_, i) => FROM + 2 + Math.floor((0.3 * length * i) / n));
          const ctx = guarded(f.W, f.H);
          paint(ctx, graphic(c, f.box, { toFrame: FROM + length, cues }), FROM + length - 8, { theme });
          const px = ctx.getImageData(0, 0, f.W, f.H).data;
          expect(same(px, whole), `${theme} ${length} frames`).toBe(true);
        }
      }
    });
  });
