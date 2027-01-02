import type { Edl } from "@cutkiller/core";
import { PresetRegistry } from "@cutkiller/style";
import { describe, expect, it } from "vitest";
import { contrast, edlFaults, repair } from "../src/motion-check";

const edl = (over: Partial<Edl> = {}): Edl =>
  ({
    meta: { title: "t" },
    output: { fps: 24, width: 1920, height: 1080 },
    sources: { a: { path: "a.mp4", durationS: 10 } },
    video: [
      {
        id: "main",
        clips: [
          { id: "c1", source: "a", in: 1, out: 3, at: 0 },
          { id: "c2", source: "a", in: 0, out: 2, at: 48 },
        ],
      },
    ],
    transitions: [],
    keyframes: [],
    graphics: [],
    captions: [],
    ...over,
  }) as unknown as Edl;

const label = (id: string) =>
  ({ id, type: "label", fromFrame: 0, toFrame: 48, x: 0.9, y: 0.8, color: "#000000", shadow: 0 }) as never;

describe("motion-check", () => {
  it("says a dissolve has nothing to blend, and a figure left too soon", async () => {
    const registry = await PresetRegistry.load();
    const faults = edlFaults(
      edl({
        transitions: [{ id: "t1", atFrame: 48, preset: "cross-dissolve@1.0.0", durationFrames: 12 }],
        graphics: [{ id: "g1", type: "motion", fromFrame: 0, toFrame: 30, cues: [26] } as never],
      }),
      registry,
    );
    expect(faults.map((f) => [f.type, f.about[0]])).toEqual([
      ["no_footage", "t1"],
      ["gone_too_soon", "g1"],
    ]);
  });

  it("repairs only what is at fault, and leaves the edit it was given as it was", () => {
    const given = edl({
      transitions: [
        { id: "t1", atFrame: 48, preset: "whip-pan@1.0.0", durationFrames: 8, direction: "left" },
      ],
      graphics: [label("g1"), label("g2")],
      keyframes: [
        {
          target: "c1.scale",
          keys: [
            { frame: 0, value: 1 },
            { frame: 20, value: 1.1, ease: "hold" },
          ],
        },
      ],
    });
    const issue = (type: string, about: string[], more: object = {}) =>
      ({ type, severity: "high", frame: 20, about, ...more }) as never;
    const { edl: next, done } = repair(
      given,
      [
        issue("join_against", ["t1"]),
        issue("jump", ["c1"]),
        issue("out_of_frame", ["g1"], { side: ["right"] }),
        issue("unreadable", ["g2"], { dark: true }),
      ],
      new Map([["t1", "right"]]),
    );
    expect(done).toHaveLength(4);
    expect(next.transitions[0]?.direction).toBe("right");
    expect(next.keyframes).toEqual([]);
    expect(next.graphics[0]).toMatchObject({ x: expect.closeTo(0.82), y: 0.8 });
    expect(next.graphics[1]).toMatchObject({ color: "#FFFFFF", shadow: 0.8 });
    expect(given.keyframes).toHaveLength(1);
  });

  it("measures words against what is around them", () => {
    const [W, H] = [200, 60];
    const ink = new Uint8ClampedArray(W * H * 4);
    // Black upright strokes.
    for (let y = 10; y < 50; y++)
      for (let x = 10; x < 190; x++) if (x % 16 < 8) ink[(y * W + x) * 4 + 3] = 255;
    const film = (ground: number) =>
      Uint8Array.from({ length: W * H }, (_, i) => (ink[i * 4 + 3] ? 0 : ground));
    expect(contrast(ink, film(8), W, H)).toEqual({ value: 8, under: 8 });
    expect(contrast(ink, film(220), W, H)?.value).toBe(220);
  });
});
