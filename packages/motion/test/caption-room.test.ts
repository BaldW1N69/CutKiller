import type { Box, StyleProfile } from "@cutkiller/core";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { beforeAll, describe, expect, it } from "vitest";
import { captionRoomPass, captionsOnFace, faceBoxes } from "../src";
import { type Talk, talk } from "./speech";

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

const SAID = [["Alors ça c'est un changement majeur chez nous", 1]] as const;
/** A face of the shot, and what the pass makes of its captions. */
const room = (profile: StyleProfile, face: Box, o: Partial<Talk> = {}) => {
  const { edl, analysis } = talk(profile, { said: SAID, seconds: 10, face, ...o });
  const ctx = { analysis, profile, presets };
  const before = captionsOnFace(edl, ctx).length;
  const { edl: out, diagnostics } = captionRoomPass.run(edl, ctx);
  const clips = out.video[0]?.clips ?? [];
  return {
    edl,
    out,
    ctx,
    before,
    diagnostics,
    raise: clips.map((c) => c.raise),
    after: captionsOnFace(out, ctx),
  };
};
const face = (y: number, h: number): Box => ({ x: 0.2, y, w: 0.6, h });

describe("room for the captions", () => {
  it("changes nothing where the captions are clear of the eyes and the mouth", () => {
    for (const f of [face(0.2, 0.3), face(0.15, 0.55), face(0.05, 0.6)]) {
      const { edl, out, before } = room(short, f);
      expect(before).toBe(0);
      expect(out).toBe(edl);
    }
  });

  it("raises a very close shot, by what the interface hides at most, the captions staying in place", () => {
    const { out, ctx, before, raise, after } = room(short, face(0.19, 0.66));
    expect(before).toBe(out.captions.length);
    expect(after).toEqual([]);
    expect(raise[0]).toBeGreaterThan(0.05);
    expect(raise[0]).toBeLessThanOrEqual(0.19);
    expect(out.captions.every((c) => c.y === undefined)).toBe(true);
    // The face is where the render draws it.
    expect(faceBoxes(out, ctx.analysis, 30, 60)?.[0]?.y).toBeCloseTo(0.19 - (raise[0] as number), 3);
  });

  it("raises the shots of one rush together", () => {
    const clip = { id: "c1", source: "s", in: 0, out: 2, at: 0 };
    const clips = [
      clip,
      { ...clip, id: "c2", in: 2, out: 10, at: 60, transform: { scale: 1.08, x: 0, y: 0 } },
    ];
    const { raise, after } = room(short, face(0.19, 0.62), { clips });
    expect(raise[0]).toBe(raise[1]);
    expect(raise[0]).toBeGreaterThan(0);
    expect(after).toEqual([]);
  });

  it("comes in less on a face whose captions would have no room", () => {
    const clip = { id: "c1", source: "s", in: 0, out: 10, at: 0, transform: { scale: 1.12, x: 0, y: 0 } };
    const { out, raise, after } = room(short, face(0.23, 0.7), { clips: [clip] });
    expect(out.video[0]?.clips[0]?.transform.scale).toBeLessThan(1.12);
    expect(raise[0]).toBeGreaterThan(0);
    expect(after).toEqual([]);
    expect(out.captions.every((c) => c.y === undefined)).toBe(true);
  });

  it("writes above the eyes where the picture cannot go up", () => {
    const clip = { id: "c1", source: "s", in: 0, out: 10, at: 0, fit: "contain" as const };
    const { out, raise, after } = room(short, face(0.3, 0.6), { clips: [clip] });
    expect(raise).toEqual([undefined]);
    expect(after).toEqual([]);
    const y = out.captions[0]?.y as number;
    expect(y).toBeGreaterThan(0.14);
    expect(y).toBeLessThan(0.3 + 0.26 * 0.6);
  });

  it("says so when there is no room at all", () => {
    // Two people: the eyes of one are at the top, the mouth of the other is on the captions.
    const { edl, ctx } = room(short, face(0.3, 0.6));
    for (const s of ctx.analysis.subjects?.s?.samples ?? [])
      s.faces.push({ ...(s.faces[0] as (typeof s.faces)[number]), y: 0, h: 0.5 });
    const { diagnostics } = captionRoomPass.run(edl, ctx);
    expect(diagnostics.map((d) => d.code)).toContain("captions.face");
  });

  it("leaves the shots hidden by footage and the faces of passers-by alone", () => {
    const overlays = [{ id: "b1", source: "b", in: 0, out: 10, at: 0 }];
    const { edl, out } = room(short, face(0.19, 0.66), { overlays });
    expect(out).toBe(edl);
    const small = room(short, { x: 0.4, y: 0.66, w: 0.05, h: 0.08 });
    expect(small.out).toBe(small.edl);
  });

  it("keeps wide captions inside their safe area", () => {
    const { out, ctx, after } = room(long, { x: 0.3, y: 0.2, w: 0.4, h: 0.78 });
    expect(after).toEqual([]);
    expect(captionsOnFace(out, ctx)).toEqual([]);
  });
});
