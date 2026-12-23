import { type Analysis, type EdlInput, parseEdl } from "@cutkiller/core";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { expect, it } from "vitest";
import { colorPass } from "../src";

it("montage musical : un seul réglage par fichier, sur toutes les pistes, à mi-chemin du niveau commun", async () => {
  const source = (path: string) => ({ path, durationS: 8, hasAudio: false, width: 1920, height: 1080 });
  const clip = (id: string, src: string, at: number) => ({ id, source: src, in: 1, out: 2, at });
  const input: EdlInput = {
    version: "1.7.0",
    meta: { kind: "music-montage" },
    output: { format: "long", width: 1920, height: 1080, fps: 30, video: { bitrateMbps: 10 }, audio: {} },
    sources: { dark: source("d.mp4"), mid: source("m.mp4"), light: source("l.mp4") },
    video: [
      { id: "main", clips: [clip("a", "dark", 0), clip("b", "mid", 30), clip("c", "light", 60)] },
      { id: "cover", clips: [clip("a-in", "light", 20)] },
    ],
  };
  const parsed = parseEdl(input);
  if (!parsed.ok) throw new Error(parsed.diagnostics.map((d) => d.message).join());
  const quality = (luma: number) => ({
    fps: 6,
    cuts: [],
    samples: [1, 1.5, 2].map((t) => ({ t, sharp: 1, luma, motion: 0, shake: 0, focus: [0.5, 0.5] })),
  });
  const { edl } = colorPass.run(parsed.edl, {
    analysis: {
      sources: {},
      shots: { dark: quality(0.2), mid: quality(0.4), light: quality(0.45) },
    } as unknown as Analysis,
    profile: await loadProfile("cinematic"),
    presets: await PresetRegistry.load(),
  });
  const of = (id: string) => edl.video.flatMap((t) => t.clips).find((c) => c.id === id)?.color;
  expect(of("a")?.exposureEv).toBe(0.6);
  expect(of("b")?.exposureEv).toBe(0);
  expect(of("c")?.exposureEv).toBeLessThan(0);
  expect(of("a-in")).toEqual(of("c"));
  expect(of("a")?.balance).toEqual([1, 1, 1]);
  expect(of("a")?.look).toMatch(/^film-print@/);
});
