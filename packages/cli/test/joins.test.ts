import { EdlSchema, type PassContext } from "@cutkiller/core";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { expect, it, vi } from "vitest";

const pan = (x: number) => ({ camera: [x, 0], zoom: 0, subject: null });
vi.mock("@cutkiller/analyze", () => ({
  seeJoins: async (cuts: unknown[]) => cuts.map(() => ({ before: pan(-0.5), after: pan(-0.5) })),
}));

const edit = (meta = {}) =>
  EdlSchema.parse({
    version: "1.7.0",
    meta,
    output: { format: "long", width: 1920, height: 1080, fps: 30, video: { bitrateMbps: 20 }, audio: {} },
    sources: { a: { path: "a.mp4" } },
    video: [
      { id: "v", clips: [0, 1, 2].map((k) => ({ id: `c${k}`, source: "a", in: 0, out: 4, at: k * 120 })) },
    ],
    transitions: [{ id: "t001", atFrame: 120, preset: "cross-dissolve@1", durationFrames: 12 }],
  });

it("joins the cuts again, but never touches a transition someone chose, nor a music montage", async () => {
  const { rejoin } = await import("../src/joins");
  const ctx: PassContext = {
    analysis: { sources: {} },
    profile: await loadProfile("long"),
    presets: await PresetRegistry.load(),
  };
  const { edl } = await rejoin(edit(), ctx, "/tmp");
  expect(edl.transitions.map((t) => [t.id, t.atFrame, t.preset, t.direction])).toEqual([
    ["t001", 120, "cross-dissolve@1", undefined],
    ["t002", 240, "whip-pan@1.0.0", "left"],
  ]);
  // Asked again, the same edit.
  expect((await rejoin(edl, ctx, "/tmp")).edl).toEqual(edl);
  await expect(rejoin(edit({ kind: "music-montage" }), ctx, "/tmp")).rejects.toThrow(/montage/);
});
