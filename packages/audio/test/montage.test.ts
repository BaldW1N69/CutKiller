import { type EdlInput, parseEdl } from "@cutkiller/core";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { expect, it } from "vitest";
import { audioPass } from "../src";

it("montage musical : aucun bruitage, la musique fait tout", async () => {
  const clip = (id: string, at: number, frames: number, kind: string, more = {}) => ({
    ...{ id, source: "a", in: at / 30, out: (at + frames) / 30, at, why: { kind } },
    ...more,
  });
  const edlOf = (kind?: "music-montage"): EdlInput => ({
    version: "1.7.0",
    meta: kind ? { kind } : {},
    output: { format: "long", width: 1920, height: 1080, fps: 30, video: { bitrateMbps: 10 }, audio: {} },
    sources: { a: { path: "a.mp4", durationS: 60, hasAudio: false, width: 1920, height: 1080 } },
    video: [
      {
        id: "main",
        clips: [
          clip("open", 0, 60, "montage-opening"),
          clip("b1", 60, 15, "montage-burst"),
          clip("b2", 75, 15, "montage-burst"),
          clip("under", 90, 60, "montage-long"),
          clip("end", 150, 60, "montage-ending"),
        ],
      },
      {
        id: "cell-1",
        clips: [clip("cell", 100, 50, "montage-mosaic", { box: { x: 0, y: 0, w: 0.5, h: 1 } })],
      },
      { id: "cover", clips: [clip("in", 142, 8, "montage-ending")] },
    ],
    transitions: [{ id: "t1", atFrame: 60, preset: "cross-dissolve@1", durationFrames: 10 }],
  });
  const profile = await loadProfile("cinematic");
  const ctx = { analysis: { sources: {} }, profile, presets: await PresetRegistry.load() };
  const sounds = (input: EdlInput) => {
    const parsed = parseEdl(input);
    if (!parsed.ok) throw new Error(parsed.diagnostics.map((d) => d.message).join());
    return audioPass.run(parsed.edl, ctx).edl.audio.flatMap((t) => t.clips);
  };
  // The same edit has a sound on its dissolve when it is not cut on music.
  profile.audio.sfx = { ...profile.audio.sfx, transitions: { dissolve: "air-short@1" } };
  expect(sounds(edlOf())).toHaveLength(1);
  expect(sounds(edlOf("music-montage"))).toEqual([]);
});
