import { type Analysis, type Edl, parseEdl, type Word } from "@cutkiller/core";
import { loadProfile } from "@cutkiller/style";
import { describe, expect, it } from "vitest";
import { pacePass } from "../src";

/** One long take of 8 s: words every second, one pause of 1 s after the fourth. */
const words: Word[] = [0.2, 1.0, 1.8, 2.6, 4.0, 4.8, 5.6, 6.4].map((start, i) => ({
  text: `m${i}`,
  start,
  end: start + (i === 3 ? 0.4 : 0.7),
  timing: "forced",
}));
const analysis: Analysis = {
  sources: {},
  transcripts: { a: { language: "fr", model: "t", durationS: 8, words } },
};

const edl = (passages: Edl["passages"]): Edl => {
  const r = parseEdl({
    version: "1.1.0",
    output: { format: "long", width: 1920, height: 1080, fps: 30, video: { bitrateMbps: 20 }, audio: {} },
    sources: { a: { path: "a.mp4", durationS: 8 } },
    passages,
    video: [
      {
        id: "main",
        clips: [
          {
            id: "c1",
            source: "a",
            in: 0,
            out: 8,
            at: 0,
            why: { kind: "speech", wordIds: words.map((_, i) => i) },
          },
        ],
      },
    ],
  });
  if (!r.ok) throw new Error(JSON.stringify(r.diagnostics));
  return r.edl;
};

describe("pacePass", () => {
  it("leaves the video as it is without a faster passage", async () => {
    const profile = await loadProfile("cinematic");
    for (const passages of [undefined, [{ fromFrame: 0, toFrame: 240, style: "storytelling" }]]) {
      const given = edl(passages);
      expect(pacePass.run(given, { analysis, profile }).edl).toBe(given);
    }
  });

  it("tightens the pause and cuts long shots inside the passage only", async () => {
    const profile = await loadProfile("cinematic");
    const given = edl([{ fromFrame: 0, toFrame: 180, style: "dynamic" }]);
    const { edl: out } = pacePass.run(given, { analysis, profile });
    const clips = out.video[0]?.clips ?? [];
    const frames = clips.map((c) => Math.round((c.out - c.in) * 30));
    const total = frames.reduce((a, b) => a + b, 0);
    // The pause after « m3 » (1 s) is down to two margins of 60 ms.
    expect(240 - total).toBeGreaterThanOrEqual(25);
    // The passage ends where what it held now ends.
    expect(out.passages?.[0]?.toFrame).toBe(180 - (240 - total));
    // Clips follow one another, every cut changes the framing, and none passes 2 s inside it.
    let at = 0;
    for (const [k, c] of clips.entries()) {
      expect(c.at).toBe(at);
      at += frames[k] as number;
      if (at <= (out.passages?.[0]?.toFrame ?? 0)) expect(frames[k]).toBeLessThanOrEqual(60);
      if (k > 0 && c.at < (out.passages?.[0]?.toFrame ?? 0))
        expect(c.transform.scale).not.toBe(clips[k - 1]?.transform.scale);
    }
    // No word is cut.
    for (const w of words)
      expect(clips.some((c) => c.in <= w.start + 0.02 && c.out >= w.end - 0.02)).toBe(true);
  });
});
