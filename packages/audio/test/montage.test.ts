import { type EdlInput, parseEdl } from "@cutkiller/core";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { expect, it } from "vitest";
import { audioPass } from "../src";

it("montage musical : un souffle par recouvrement et au temps fort, rien sur les cases ni en rafale", async () => {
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
  });
  const profile = await loadProfile("cinematic");
  const ctx = { analysis: { sources: {} }, profile, presets: await PresetRegistry.load() };
  const sounds = (input: EdlInput) => {
    const parsed = parseEdl(input);
    if (!parsed.ok) throw new Error(parsed.diagnostics.map((d) => d.message).join());
    return audioPass.run(parsed.edl, ctx).edl.audio.flatMap((t) => t.clips);
  };
  const made = sounds(edlOf("music-montage"));
  expect(made.map((c) => c.syncTo)).toEqual(["cut:b1", "cut:end"]);
  expect(new Set(made.map((c) => c.asset)).size).toBe(2);
  expect(made.every((c) => c.asset?.startsWith("air-") && c.gainDb === profile.audio.sfx.gainDb - 6)).toBe(
    true,
  );
  expect(sounds(edlOf())).toEqual([]);

  // It follows the song: soft over a soft part, louder to be heard over a loud one.
  const song = { path: "song.mp3", durationS: 60, hasVideo: false, hasAudio: true };
  const input = edlOf("music-montage");
  input.sources.song = song;
  input.audio = [{ id: "music", clips: [{ id: "song", source: "song", in: 10, out: 17, at: 0 }] }];
  const part = (start: number, end: number, loudnessDb: number) => ({
    start,
    end,
    level: "medium",
    trend: "flat",
    loudnessDb,
  });
  const grid = {
    beats: [],
    tempoBpm: 120,
    durationS: 60,
    sections: [part(0, 12, -30), part(12, 60, -13.5)],
  };
  const loud = parseEdl(input);
  if (!loud.ok) throw new Error(loud.diagnostics.map((d) => d.message).join());
  const heard = audioPass.run(loud.edl, {
    ...ctx,
    analysis: { sources: {}, beats: { song: grid } } as never,
  });
  const gains = heard.edl.audio.flatMap((t) => t.clips.filter((c) => c.asset).map((c) => c.gainDb));
  expect(gains).toEqual([-8, 7].map((g) => profile.audio.sfx.gainDb + g));
});
