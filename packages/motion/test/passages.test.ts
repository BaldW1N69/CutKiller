import { parseEdl, profileAt, readPassages } from "@cutkiller/core";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { describe, expect, it } from "vitest";
import { motionPass } from "../src";

describe("passages", () => {
  it("changes only the movement of the passage, not the rest of the video", async () => {
    const profile = await loadProfile("cinematic");
    const edl = { passages: readPassages(["0:10-0:20=dynamic"], profile, 30) };
    expect(edl.passages).toEqual([{ fromFrame: 300, toFrame: 600, style: "dynamic" }]);
    expect(profileAt(profile, edl, 299)).toBe(profile);
    const inside = profileAt(profile, edl, 300);
    expect(inside.motion.punchPreset).toBe("zoom-punch@1");
    expect(inside.graphics.motion).toMatchObject({ theme: "cinema@1", maxPerMin: 10 });
    expect(inside.montage.punchInScale).toEqual([1.04, 1.18]);
    expect(inside.color).toBe(profile.color);
    expect(inside.captions).toBe(profile.captions);
    expect(profileAt(profile, edl, 600)).toBe(profile);
  });

  it("refuses an unknown behaviour, a backwards time and two passages on one another", async () => {
    const profile = await loadProfile("cinematic");
    for (const bad of [["1-2=wild"], ["5-2=dynamic"], ["1:-2=dynamic"], ["0-9=dynamic", "8-12=corporate"]])
      expect(() => readPassages(bad, profile, 30), String(bad)).toThrow();
  });

  it("has all the behaviours of the brief, each with presets that exist", async () => {
    const registry = await PresetRegistry.load();
    const { styles } = await loadProfile("short");
    expect(Object.keys(styles)).toEqual([
      "cinematic",
      "dynamic",
      "documentary",
      "shorts",
      "storytelling",
      "corporate",
      "experimental",
    ]);
    for (const { motion } of Object.values(styles)) {
      const { sameSource = [], crossSource = [] } = motion.transitions ?? {};
      for (const ref of [motion.punchPreset as string, ...sameSource, ...crossSource])
        expect(registry.resolve(ref).name).toBe(ref.split("@")[0]);
    }
  });

  it("always has something for a cut where nothing moves, in every behaviour", async () => {
    const registry = await PresetRegistry.load();
    const { styles } = await loadProfile("short");
    const still = ["dissolve", "gl", "invert"];
    for (const [name, { motion }] of Object.entries(styles))
      for (const list of [motion.transitions?.sameSource, motion.transitions?.crossSource])
        expect(
          (list ?? []).some((r) => still.includes((registry.resolve(r).params as { type: string }).type)),
          name,
        ).toBe(true);
  });

  it("joins the shots of a passage its own way, and those outside as the video does", async () => {
    const profile = await loadProfile("cinematic");
    const clip = (id: string, source: string, at: number) => ({ id, source, in: 0, out: 30, at });
    const parsed = parseEdl({
      version: "1.1.0",
      output: { format: "long", width: 1920, height: 1080, fps: 30, video: { bitrateMbps: 20 }, audio: {} },
      sources: { a: { path: "a.mp4", durationS: 40 }, b: { path: "b.mp4", durationS: 40 } },
      passages: readPassages(["25-95=dynamic"], profile, 30),
      video: [{ id: "main", clips: [clip("A", "a", 0), clip("B", "b", 900), clip("C", "a", 1800)] }],
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const registry = await PresetRegistry.load();
    const { edl } = motionPass.run(parsed.edl, { analysis: { sources: {} }, profile, presets: registry });
    expect(edl.transitions.map((t) => [t.atFrame, t.preset.split("@")[0]])).toEqual([
      [900, "whip-pan"],
      [1800, "glitch-cut"],
    ]);
    const without = motionPass.run(
      { ...parsed.edl, passages: [] },
      { analysis: { sources: {} }, profile, presets: registry },
    );
    expect(without.edl.transitions.map((t) => t.preset.split("@")[0])).toEqual([
      "cross-dissolve",
      "cross-dissolve",
    ]);
  });
});
