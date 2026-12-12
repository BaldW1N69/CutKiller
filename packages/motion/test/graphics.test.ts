import { parseEdl } from "@cutkiller/core";
import { loadProfile } from "@cutkiller/style";
import { describe, expect, it } from "vitest";
import { graphicsPass, parseAmount, spokenNumbers } from "../src";

const words = (text: string, step = 10) =>
  text.split(" ").map((t, i) => ({ text: t, fromFrame: i * step, toFrame: i * step + step - 1 }));

describe("spoken numbers", () => {
  it("reads thousands separators and decimal commas", () => {
    expect(parseAmount("1,000,000")).toEqual({ value: 1_000_000, decimals: 0 });
    expect(parseAmount("2.5")).toEqual({ value: 2.5, decimals: 1 });
    expect(parseAmount("2,5")).toEqual({ value: 2.5, decimals: 1 });
    expect(parseAmount("1.000")).toEqual({ value: 1000, decimals: 0 });
    expect(parseAmount("abc")).toBeUndefined();
  });

  it("finds amounts, multipliers, units and percentages", () => {
    const found = spokenNumbers(words("WE RAISED $5 MILLION AND 30% MORE , 250 EUROS"));
    expect(found.map((n) => [n.value, n.prefix, n.suffix])).toEqual([
      [5_000_000, "$", ""],
      [30, "", "%"],
      [250, "", " €"],
    ]);
    expect(found[0]?.frame).toBe(20);
    expect(found[0]?.text).toBe("$5 MILLION");
  });

  it("reads « 10 pour cent » and « 3 millions de dollars »", () => {
    expect(spokenNumbers(words("10 POUR CENT"))[0]).toMatchObject({ value: 10, suffix: "%" });
    expect(spokenNumbers(words("3 MILLIONS DOLLARS"))[0]).toMatchObject({ value: 3e6, prefix: "$" });
  });

  it("skips small bare numbers and years", () => {
    expect(spokenNumbers(words("I HAVE 2 KIDS SINCE 2019"))).toEqual([]);
    expect(spokenNumbers(words("IN 2019 WE MADE 40 VIDEOS")).map((n) => n.value)).toEqual([40]);
  });
});

describe("graphics pass", () => {
  it("puts a spaced counter on each spoken number, inside the timeline", async () => {
    const profile = await loadProfile("short");
    const parsed = parseEdl({
      version: "1.2.0",
      output: {
        format: "short",
        width: 1080,
        height: 1920,
        fps: 30,
        video: { bitrateMbps: 16, preset: "veryfast", crf: 20 },
        audio: {},
      },
      sources: { s: { path: "s.mp4", hasAudio: true } },
      video: [{ id: "main", clips: [{ id: "c1", source: "s", in: 0, out: 10, at: 0 }] }],
      captions: [
        {
          id: "k1",
          style: "karaoke-pop@1",
          fromFrame: 0,
          toFrame: 30,
          words: [{ text: "100", fromFrame: 10, toFrame: 20 }],
        },
        {
          id: "k2",
          style: "karaoke-pop@1",
          fromFrame: 30,
          toFrame: 60,
          words: [{ text: "200", fromFrame: 40, toFrame: 50 }],
        },
        {
          id: "k3",
          style: "karaoke-pop@1",
          fromFrame: 240,
          toFrame: 270,
          words: [{ text: "300%", fromFrame: 250, toFrame: 260 }],
        },
      ],
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const disabled = { ...profile, graphics: { ...profile.graphics, enabled: false } };
    const off = graphicsPass.run(parsed.edl, { analysis: { sources: {} }, profile: disabled });
    expect(off.edl.graphics).toEqual([]);
    const on = { ...profile, graphics: { ...profile.graphics, enabled: true } };
    const { edl } = graphicsPass.run(parsed.edl, { analysis: { sources: {} }, profile: on });
    // 200 comes too soon after 100; 300% is cut short by the end of the timeline.
    expect(edl.graphics.map((g) => (g.type === "counter" ? [g.to, g.suffix, g.fromFrame] : []))).toEqual([
      [100, "", 7],
      [300, "%", 247],
    ]);
    expect(edl.graphics.every((g) => g.toFrame <= 300)).toBe(true);
  });
});
