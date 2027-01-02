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
  const quality = (luma: number, rgb: [number, number, number]) => ({
    fps: 6,
    cuts: [],
    samples: [1, 1.5, 2].map((t) => ({ t, sharp: 1, luma, rgb, motion: 0, shake: 0, focus: [0.5, 0.5] })),
  });
  const ctx = {
    analysis: {
      sources: {},
      shots: {
        dark: quality(0.2, [0.6, 0.35, 0.15]),
        mid: quality(0.4, [0.4, 0.4, 0.4]),
        light: quality(0.45, [0.2, 0.4, 0.6]),
      },
    } as unknown as Analysis,
    profile: await loadProfile("cinematic"),
    presets: await PresetRegistry.load(),
  };
  const { edl } = colorPass.run(parsed.edl, ctx);
  const of = (id: string) => edl.video.flatMap((t) => t.clips).find((c) => c.id === id)?.color;
  expect(of("a")?.exposureEv).toBe(0.6);
  expect(of("b")?.exposureEv).toBe(0);
  expect(of("c")?.exposureEv).toBeLessThan(0);
  expect(of("a-in")).toEqual(of("c"));
  // The grey file is the common tint; the orange one cools a little, the blue one warms.
  const [warm, grey, cold] = ["a", "b", "c"].map((id) => of(id)?.balance ?? []);
  expect(grey).toEqual([1, 1, 1]);
  expect(warm?.[2]).toBeGreaterThan(warm?.[0] as number);
  expect(cold?.[0]).toBeGreaterThan(cold?.[2] as number);
  for (const b of [...(warm ?? []), ...(cold ?? [])]) expect(Math.abs(Math.log(b))).toBeLessThan(0.151);
  expect(of("a")?.look).toMatch(/^film-print@/);
  // Places that pass one per beat: the dark one may be lifted further, never past 1.2 stops.
  const even = colorPass.run({ ...parsed.edl, meta: { ...parsed.edl.meta, evenLight: true } }, ctx).edl;
  const lifted = even.video[0]?.clips[0]?.color?.exposureEv;
  expect(lifted).toBeGreaterThan(0.6);
  expect(lifted).toBeLessThanOrEqual(1.2);
});
