import { firstDrawn, type MotionContent } from "@cutkiller/core";
import { describe, expect, it } from "vitest";
import { BlockCache } from "../src/motion/kit";
import {
  breathe,
  DRAWN,
  EVERY,
  expectHeld,
  FPS,
  FROM,
  type Frame,
  graphic,
  HARD,
  nameOf,
  SAMPLES,
  same,
  shot,
  spread,
  THEMES,
  TO,
} from "./motion-kit";

/** The tests of every drawing in one shape of picture, each shape in its own file. */
export const testDrawings = (f: Frame) =>
  describe(`motion drawings in ${f.W} x ${f.H}`, () => {
    it.each(DRAWN.map((c) => [nameOf(c), c] as const))(
      "%s: only while it is on, in its box",
      async (name, c) => {
        const g = graphic(c, f.box);
        for (const t of [0, FROM - 0.01, TO, TO + 10])
          expect(
            shot(g, t, f).every((v) => v === 0),
            `${name} t=${t}`,
          ).toBe(true);
        for (const theme of THEMES) {
          for (const t of [FROM + 17, FROM + 22, 140, TO - 3])
            expectHeldOrFaint(shot(g, t, f, { theme }), f, `${theme} ${name} t=${t}`);
          expectHeld(shot(g, 140, f, { theme }), f, f.box, `${theme} ${name}`);
          await breathe();
        }
      },
    );

    it.each(EVERY.map((c) => [nameOf(c), c] as const))("%s: the same picture for the same time", (_, c) => {
      const g = graphic(c, f.box);
      const cache = new BlockCache();
      for (const t of [FROM + 16, FROM + 40, 140]) {
        const fresh = shot(g, t, f);
        shot(g, t + 7, f, { cache });
        expect(same(shot(g, t, f, { cache }), fresh)).toBe(true);
      }
    });

    it.each(EVERY.map((c) => [nameOf(c), c] as const))(
      "%s: something happens at each cue",
      async (name, c) => {
        const g = graphic(c, f.box);
        for (const theme of THEMES) {
          for (const cue of g.cues)
            expect(
              same(shot(g, cue - 1, f, { theme }), shot(g, cue + 0.3 * FPS, f, { theme })),
              `${theme} ${name} cue ${cue}`,
            ).toBe(false);
          await breathe();
        }
      },
    );

    it("holds the longest texts, the longest word, accents and emoji", async () => {
      for (const [k, c] of HARD.entries())
        for (const theme of ["magazine@1", "cinema-bold@1"]) {
          for (const t of [70, 145])
            expectHeld(shot(graphic(c, f.box), t, f, { theme }), f, f.box, `${k} ${c.model} ${theme} t=${t}`);
          await breathe();
        }
    });

    it("covers the whole frame in place of the shot", async () => {
      for (const c of DRAWN)
        for (const theme of THEMES) {
          const px = shot(graphic(c, { x: 0, y: 0, w: 1, h: 1 }, { zone: "full" }), 140, f, { theme });
          let clear = 0;
          for (let i = 3; i < px.length; i += 4) if ((px[i] as number) < 255) clear++;
          expect(clear, `${theme} ${nameOf(c)}`).toBe(0);
          await breathe();
        }
    });

    it("draws its first thing when it says it does", () => {
      const bare: MotionContent[] = [
        { ...SAMPLES.headline, kicker: undefined },
        { ...SAMPLES.swap, prefix: "", suffix: "" },
        { ...SAMPLES.swap, prefix: "", suffix: "." },
        { ...SAMPLES.swap, prefix: " ", suffix: " " },
      ];
      for (const c of [...EVERY, ...bare]) {
        const g = graphic(c, f.box);
        const first = firstDrawn(c, g.fromFrame, g.cues);
        const blank = (t: number) => shot(g, t, f).every((v) => v === 0);
        if (first > FROM) expect(blank(first - 1), nameOf(c)).toBe(true);
        expect(blank(first + 0.3 * FPS), nameOf(c)).toBe(false);
      }
    });

    /** On the way in and out: in the box as well, whatever is moving. */
    function expectHeldOrFaint(px: Uint8ClampedArray, frame: Frame, name: string) {
      const s = spread(px, frame, frame.box);
      expect(s.outside, `${name}: outside`).toBe(0);
      expect(s.edge, `${name}: edge`).toBeLessThan(48);
    }
  });
