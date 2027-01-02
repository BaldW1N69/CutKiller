import { type EdlInput, type Face, parseEdl } from "@cutkiller/core";
import { PresetRegistry } from "@cutkiller/style";
import { describe, expect, it } from "vitest";
import { judgeLook, type LookSample, lookAt } from "../src/checks/look";

const W = 90;
const H = 160;
type Rgb = [number, number, number];

/** A picture painted pixel by pixel, with the grain every filmed picture has. */
function painted(at: (x: number, y: number) => Rgb, grain = 12): Uint8Array {
  const px = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const n = ((x * 7 + y * 13) % 3) * grain;
      const rgb = at(x, y);
      for (let c = 0; c < 3; c++) px[(y * W + x) * 3 + c] = Math.min(255, (rgb[c] as number) + n);
    }
  return px;
}

const face = (over: Partial<Face> = {}): Face => ({
  x: 0.3,
  y: 0.2,
  w: 0.4,
  h: 0.3,
  score: 0.9,
  rgb: [0.5, 0.4, 0.3],
  ...over,
});
const onFace = (f: Face, x: number, y: number) =>
  x >= f.x * W && x < (f.x + f.w) * W && y >= f.y * H && y < (f.y + f.h) * H;
/** Someone in front of a wall: the skin, lit from `dark` to `bright`, and the wall. */
const portrait = (dark: number, bright: number, wall: number, f = face()) =>
  lookAt(
    painted((x, y) => {
      if (!onFace(f, x, y)) return [wall, wall, wall];
      const v = x % 5 === 0 ? bright : dark;
      return [v, v * 0.8, v * 0.7];
    }),
    W,
    H,
    [f],
  );

const film = (s: Omit<LookSample, "t">, n = 10): LookSample[] =>
  Array.from({ length: n }, (_, i) => ({ ...s, t: i / 5 }));
const judge = (s: LookSample[], more = {}) =>
  new Map(judgeLook(s, { fps: 30, upright: true, ...more }).map((r) => [r.ruleId, r]));

describe("what the viewer sees", () => {
  it("catches a face in the dark before a burnt window, not a dark skin in a good light", () => {
    expect(judge(film(portrait(40, 70, 250))).get("look.light")).toMatchObject({ status: "fail", score: 0 });
    // The same dark skin, lit: its highlights tell it, before a white wall too.
    expect(judge(film(portrait(60, 190, 250))).get("look.light")?.status).toBe("pass");
    // A night scene is dark on purpose: nothing is burnt behind the face.
    expect(judge(film(portrait(40, 70, 30))).get("look.light")?.status).toBe("pass");
  });

  it("catches colour bars", () => {
    const bars: Rgb[] = [
      [255, 0, 0],
      [0, 255, 0],
      [255, 255, 0],
      [0, 0, 255],
    ];
    const look = lookAt(
      painted((x) => bars[Math.floor((x * 4) / W)] as Rgb, 0),
      W,
      H,
    );
    const result = judge(film(look));
    expect(result.get("look.colours")).toMatchObject({ status: "fail", score: 0 });
    expect(result.get("look.light")?.status).toBe("not-evaluated");
  });

  it("catches a third of the screen with nothing in it, and accepts a plain wall overhead", () => {
    const filled = (from: number, to: number) =>
      lookAt(
        painted((x, y) => (y >= from * H && y < to * H && x % 9 === 0 ? [200, 180, 160] : [5, 5, 5]), 0),
        W,
        H,
      );
    const bottom = judge(film(filled(0, 0.66))).get("look.empty");
    expect(bottom?.status).toBe("fail");
    expect(bottom?.violations[0]?.message).toMatch(/bas de l'image vide pendant 2.0 s \(34 %/);
    expect(judge(film(filled(0.34, 1))).get("look.empty")?.status).toBe("pass");
    expect(judge(film(filled(0.5, 1))).get("look.empty")?.status).toBe("fail");
  });

  it("accepts the blur under a picture that stands in a window, not a hole deeper than it", () => {
    const edl = (surround: boolean) => {
      const parsed = parseEdl({
        version: "1.4.0",
        output: {
          format: "short",
          width: 1080,
          height: 1920,
          fps: 30,
          video: { bitrateMbps: 16 },
          audio: {},
        },
        sources: { a: { path: "a.mp4", durationS: 4 } },
        video: [
          {
            id: "main",
            clips: [
              {
                id: "c1",
                source: "a",
                in: 0,
                out: 4,
                at: 0,
                box: { x: 0, y: 0.09, w: 1, h: 0.59 },
                ...(surround && { surround: "blur" }),
              },
            ],
          },
        ],
      } as EdlInput);
      if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
      return parsed.edl;
    };
    const seen = (to: number) =>
      film(
        lookAt(
          painted((x, y) => (y < to * H && x % 9 === 0 ? [200, 180, 160] : [5, 5, 5]), 0),
          W,
          H,
        ),
      );
    expect(judge(seen(0.68), { edl: edl(true) }).get("look.empty")?.status).toBe("pass");
    expect(judge(seen(0.68), { edl: edl(false) }).get("look.empty")?.status).toBe("fail");
    expect(judge(seen(0.5), { edl: edl(true) }).get("look.empty")?.status).toBe("fail");
  });

  it("catches a face that fills an upright frame, not a close-up in a wide one", () => {
    const tight = film(portrait(90, 200, 90, face({ x: 0.1, w: 0.8, h: 0.5 })));
    expect(judge(tight).get("look.framing")?.status).toBe("fail");
    expect(judge(tight, { upright: false }).get("look.framing")?.status).toBe("not-evaluated");
  });

  it("counts the share of the film and ignores a single passing picture", () => {
    const good = portrait(90, 200, 90);
    const bad = portrait(40, 70, 250);
    const mixed = film(good).map((s, i) => (i < 5 ? { ...s, ...bad } : s));
    expect(judge(mixed).get("look.light")?.score).toBeCloseTo(0.5);
    const one = film(good).map((s, i) => (i === 4 ? { ...s, ...bad } : s));
    expect(judge(one).get("look.light")?.status).toBe("pass");
  });

  it("catches a caption on the forehead, and accepts it under the chin", async () => {
    const registry = await PresetRegistry.load();
    const input: EdlInput = {
      version: "1.4.0",
      output: {
        format: "short",
        width: 1080,
        height: 1920,
        fps: 30,
        video: { bitrateMbps: 8, preset: "veryfast" },
        audio: {},
      },
      sources: { a: { path: "a.mp4", durationS: 2 } },
      video: [{ id: "main", clips: [{ id: "c1", source: "a", in: 0, out: 2, at: 0 }] }],
      captions: [
        {
          id: "k1",
          style: "subtitle-clean@1",
          fromFrame: 0,
          toFrame: 60,
          words: [{ text: "bonjour", fromFrame: 0, toFrame: 60 }],
        },
      ],
    };
    const parsed = parseEdl(input);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const { CaptionTimeline } = await import("@cutkiller/captions");
    const box = new CaptionTimeline(parsed.edl, registry).placed[0]?.layout.box;
    if (!box) throw new Error("no caption");
    const y = box.y / 1920;
    const seen = (f: Face) =>
      judge(film(portrait(90, 200, 90, f)), { edl: parsed.edl, registry }).get("look.text-on-face");
    // The detector's box starts at the eyebrows: the caption is above it, on the forehead.
    expect(seen(face({ y: y + 0.02, h: 0.3 }))?.status).toBe("fail");
    expect(seen(face({ y: y - 0.4, h: 0.3 }))?.status).toBe("pass");
  });
});
