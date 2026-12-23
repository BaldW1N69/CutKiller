import { describe, expect, it } from "vitest";
import { clipRect, type Edl, EdlSchema, parseEdl, type VideoClip } from "../src";

const edlOf = (width: number, height: number, clips: unknown[], extra: Record<string, unknown> = {}) => ({
  version: "1.7.0",
  output: { format: "short", width, height, fps: 30, video: { bitrateMbps: 6 }, audio: {} },
  sources: { s: { path: "s.mp4", durationS: 10, width: 1920, height: 1080 } },
  video: [{ id: "main", clips }, ...((extra.tracks as unknown[]) ?? [])],
  ...(extra.transitions ? { transitions: extra.transitions } : {}),
});
const clip = (o: Record<string, unknown> = {}) => ({ id: "c1", source: "s", in: 0, out: 1, at: 0, ...o });
const errors = (input: unknown) => {
  const r = parseEdl(input);
  return r.ok ? [] : r.diagnostics.filter((d) => d.level === "error");
};

describe("clipRect", () => {
  const rect = (width: number, height: number, box?: unknown) => {
    const edl: Edl = EdlSchema.parse(edlOf(width, height, [clip(box ? { box } : {})]));
    return clipRect(edl, edl.video[0]?.clips[0] as VideoClip);
  };

  it("is the whole frame without a box", () => {
    expect(rect(1080, 1920)).toEqual({ x: 0, y: 0, w: 1080, h: 1920 });
  });

  it.each([1080, 1920, 540, 270])("splits %i pixels in cells with no gap nor overlap", (size) => {
    for (let n = 2; n <= 8; n++) {
      let next = 0;
      let below = 0;
      for (let i = 0; i < n; i++) {
        const across = rect(size, 1920, { x: i / n, y: 0, w: 1 / n, h: 1 });
        const down = rect(1080, size, { x: 0, y: i / n, w: 1, h: 1 / n });
        expect([across.x, down.y]).toEqual([next, below]);
        expect([across.w % 2, down.h % 2]).toEqual([0, 0]);
        next += across.w;
        below += down.h;
      }
      expect([next, below]).toEqual([size, size]);
    }
  });
});

describe("diagnostics of cells and frozen clips", () => {
  it("a frozen clip needs the picture of its in point only", () => {
    const beyond = (freeze: boolean) => {
      const input = edlOf(1080, 1920, [clip({ in: 9.5, out: 14, freeze })]);
      for (const source of Object.values(input.sources)) source.durationS = 10;
      return parseEdl(input).diagnostics.filter((d) => d.code === "source.range").length;
    };
    expect(beyond(true)).toBe(0);
    expect(beyond(false)).toBeGreaterThan(0);
  });

  it("accepts a box, a freeze and the montage kind", () => {
    const input = edlOf(1080, 1920, [clip({ box: { x: 0, y: 0, w: 0.5, h: 1 }, freeze: true })]);
    expect(errors({ ...input, meta: { kind: "music-montage" } })).toEqual([]);
  });

  it.each([
    ["outside the frame", { box: { x: 0.6, y: 0, w: 0.5, h: 1 } }, "clip.box"],
    ["outside the frame, down", { box: { x: 0, y: 0.6, w: 1, h: 0.5 } }, "clip.box"],
    ["of no pixel", { box: { x: 0, y: 0, w: 0.0001, h: 1 } }, "clip.box"],
  ])("refuses a box %s, naming the clip", (_, o, code) => {
    const [d] = errors(edlOf(1080, 1920, [clip(o)]));
    expect(d).toMatchObject({ code, path: "video.0.c1" });
    expect(d?.message).toContain("c1");
  });

  it("refuses a frozen clip with a J/L cut", () => {
    const clips = [clip(), clip({ id: "c2", at: 30, freeze: true, audioSplitFrames: -3, in: 1, out: 2 })];
    const [d] = errors(edlOf(1080, 1920, clips));
    expect(d).toMatchObject({ code: "clip.freeze", path: "video.0.c2" });
    expect(d?.message).toContain("c2");
  });

  it("refuses a transition on a clip with a box", () => {
    const clips = [clip(), clip({ id: "c2", at: 30, box: { x: 0, y: 0, w: 0.5, h: 1 } })];
    const transitions = [{ id: "t1", preset: "cross-dissolve@1", atFrame: 30, durationFrames: 6 }];
    const [d] = errors(edlOf(1080, 1920, clips, { transitions }));
    expect(d).toMatchObject({ code: "transition.box" });
    expect(d?.message).toContain("c2");
  });
});
