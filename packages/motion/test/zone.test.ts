import { type PassContext, profileSafeArea, type StyleProfile } from "@cutkiller/core";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { beforeAll, describe, expect, it } from "vitest";
import { captionZone, faceBoxes, freeBox } from "../src";
import { CENTRE, meet, type Talk, talk } from "./speech";

let short: StyleProfile;
let long: StyleProfile;
let presets: PresetRegistry;
beforeAll(async () => {
  [short, long, presets] = await Promise.all([
    loadProfile("short"),
    loadProfile("long"),
    PresetRegistry.load(),
  ]);
});

const SAID = [["Voilà ce que je voulais vous dire depuis longtemps.", 1]] as const;
const set = (profile: StyleProfile, o: Partial<Talk>) => {
  const { edl, analysis } = talk(profile, { said: SAID, seconds: 10, ...o });
  return { edl, ctx: { analysis, profile, presets } satisfies PassContext };
};

describe("faces on the frame", () => {
  it("follows the framing: punch-in, crop, moving crop", () => {
    const at = (o: Partial<Talk>, sourceSize?: [number, number]) => {
      const { edl, ctx } = set(short, { face: { x: 0.4, y: 0.4, w: 0.2, h: 0.2 }, ...o });
      const s = edl.sources.s;
      if (sourceSize && s) [s.width, s.height] = sourceSize;
      return faceBoxes(edl, ctx.analysis, 30, 60)?.[0];
    };
    const near = (box: unknown, x: number, y: number, w: number, h: number) => {
      const b = box as { x: number; y: number; w: number; h: number };
      for (const [k, v] of Object.entries({ x, y, w, h })) expect(b[k as "x"]).toBeCloseTo(v, 2);
    };
    const clip = { id: "c1", source: "s", in: 0, out: 10, at: 0 };
    near(at({}), 0.4, 0.4, 0.2, 0.2);
    near(at({ clips: [{ ...clip, transform: { scale: 2, x: 0, y: 0 } }] }), 0.3, 0.3, 0.4, 0.4);
    // Moved right by a tenth of the picture: the face goes left by as much.
    near(at({ clips: [{ ...clip, transform: { scale: 2, x: 0.1, y: 0 } }] }), 0.1, 0.3, 0.4, 0.4);
    // 9:16 out of 16:9: the crop is 0.316 of the width.
    near(at({}, [1920, 1080]), 0.184, 0.4, 0.632, 0.2);
    const reframe = {
      axis: "x" as const,
      keys: [
        { frame: 0, value: 0.6 },
        { frame: 299, value: 0.6, ease: "ease-in-out-cubic" as const },
      ],
    };
    // What is out of the frame is left out.
    near(at({ clips: [{ ...clip, reframe }] }, [1920, 1080]), 0, 0.4, 0.5, 0.2);
  });

  it("sees the faces of cells, in their rectangle, and the frozen picture of a freeze", () => {
    const { edl, ctx } = set(short, { face: { x: 0.4, y: 0.4, w: 0.2, h: 0.2 } });
    const clip = edl.video[0]?.clips[0];
    if (!clip) throw new Error("no clip");
    clip.box = { x: 0, y: 0, w: 1, h: 0.5 };
    edl.video.push({ id: "b", clips: [{ ...clip, id: "c2", box: { x: 0, y: 0.5, w: 1, h: 0.5 } }] });
    const boxes = faceBoxes(edl, ctx.analysis, 30, 60) ?? [];
    // Cover crop of the upper half: the face, twice as high in it, keeps its size on the frame.
    const ys = [...new Set(boxes.map((b) => `${b.y.toFixed(3)} ${b.h.toFixed(3)} ${b.w.toFixed(3)}`))];
    expect(ys.sort()).toEqual(["0.150 0.200 0.200", "0.650 0.200 0.200"]);
    const frozen = { ...clip, box: undefined, freeze: true };
    edl.video.splice(0, 2, { id: "main", clips: [frozen] });
    const seen = ctx.analysis.subjects?.s;
    if (!seen) throw new Error("no subjects");
    for (const sample of seen.samples) if (sample.t > 0.5) sample.faces = [];
    expect(faceBoxes(edl, ctx.analysis, 150, 180)?.[0]?.x).toBeCloseTo(0.4, 2);
  });

  it("knows the shots of the window, and says when it does not know", () => {
    const clips = [
      { id: "c1", source: "s", in: 0, out: 2, at: 0 },
      { id: "c2", source: "b", in: 0, out: 8, at: 60 },
    ];
    const { edl, ctx } = set(short, { face: CENTRE, clips });
    expect(faceBoxes(edl, ctx.analysis, 0, 50)?.length).toBeGreaterThan(0);
    // The B-roll was not looked at.
    expect(faceBoxes(edl, ctx.analysis, 40, 90)).toBeUndefined();
    expect(faceBoxes(edl, { sources: {} }, 0, 50)).toBeUndefined();
    const nobody = set(short, { face: "none" });
    expect(faceBoxes(nobody.edl, nobody.ctx.analysis, 0, 50)).toEqual([]);
  });
});

describe("free box", () => {
  it("touches no face, no visible caption and no safe zone", () => {
    const faces = [
      CENTRE,
      { x: 0.1, y: 0.1, w: 0.3, h: 0.3 },
      { x: 0.6, y: 0.35, w: 0.3, h: 0.3 },
      { x: 0.42, y: 0.15, w: 0.16, h: 0.3 },
    ];
    let found = 0;
    for (const profile of [short, long])
      for (const face of faces)
        for (const aspect of [0.7, 1, 1.8, 3]) {
          const { edl, ctx } = set(profile, { face });
          const box = freeBox(edl, ctx, 30, 90, aspect);
          if (!box) continue;
          found++;
          expect(meet(box, face)).toBe(false);
          const captions = captionZone(edl, ctx, 30, 90);
          expect(captions && meet(box, captions)).toBe(false);
          const safe = profileSafeArea(profile);
          expect(box.x).toBeGreaterThanOrEqual(safe.left - 1e-9);
          expect(box.y).toBeGreaterThanOrEqual(safe.top - 1e-9);
          expect(box.x + box.w).toBeLessThanOrEqual(1 - safe.right + 1e-9);
          expect(box.y + box.h).toBeLessThanOrEqual(1 - safe.bottom + 1e-9);
          const { width, height } = edl.output;
          expect((box.w * width) / (box.h * height)).toBeCloseTo(aspect, 1);
        }
    expect(found).toBeGreaterThan(20);
  });

  it("is larger when no caption is on screen, and undefined when nothing is known", () => {
    const { edl, ctx } = set(short, { face: CENTRE });
    const said = freeBox(edl, ctx, 30, 90, 2);
    const quiet = freeBox(edl, ctx, 200, 260, 2);
    expect(quiet?.h).toBeGreaterThan(said?.h ?? 0);
    expect(captionZone(edl, ctx, 200, 260)).toBeUndefined();
    const blind = set(short, {});
    expect(freeBox(blind.edl, blind.ctx, 30, 90, 2)).toBeUndefined();
  });
});
