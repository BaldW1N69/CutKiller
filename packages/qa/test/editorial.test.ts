import { type Analysis, parseEdl } from "@cutkiller/core";
import { loadProfile } from "@cutkiller/style";
import { describe, expect, it } from "vitest";
import {
  checkEnding,
  checkIllustrations,
  checkMetaTalk,
  checkOpening,
  checkVisualRhythm,
} from "../src/checks/editorial";

const TEXT = "How excited are you to fly it? We are beyond excited. And in the end, that's all that matters.";
const META = " Can you hear me OK?";

/** A 40 s talking head: one clip, one transcript, `graphics` over it. */
function edlOf(text: string, graphics: unknown[] = []) {
  const words = text
    .trim()
    .split(" ")
    .map((t, i) => ({ text: t, start: i * 0.5, end: i * 0.5 + 0.4, timing: "forced" as const }));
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
    video: [
      {
        id: "main",
        clips: [
          {
            id: "c1",
            source: "s",
            in: 0,
            out: 40,
            at: 0,
            why: { kind: "speech", wordIds: words.map((_, i) => i) },
          },
        ],
      },
    ],
    graphics,
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  const analysis: Analysis = {
    sources: { s: { path: "s.mp4", durationS: 40, hasVideo: true, hasAudio: true } },
    transcripts: { s: { language: "en", model: "test", durationS: 40, words } },
  };
  return { edl: parsed.edl, analysis };
}

const picture = (k: number) => ({
  id: `p${k}`,
  type: "image",
  src: "x.jpg",
  fromFrame: k * 120,
  toFrame: k * 120 + 60,
});

describe("editorial checks", () => {
  it("a 40 s talking head with nothing on screen fails rhythm and illustrations", async () => {
    const profile = await loadProfile("short");
    const { edl } = edlOf(TEXT);
    const rhythm = checkVisualRhythm(edl, profile);
    expect(rhythm.status).toBe("fail");
    expect(rhythm.score).toBeLessThan(0.15);
    expect(checkIllustrations(edl, profile)).toMatchObject({ status: "fail", score: 0 });
  });

  it("a picture every 4 s passes both", async () => {
    const profile = await loadProfile("short");
    const { edl } = edlOf(
      TEXT,
      Array.from({ length: 10 }, (_, k) => picture(k)),
    );
    expect(checkVisualRhythm(edl, profile).status).toBe("pass");
    expect(checkIllustrations(edl, profile).status).toBe("pass");
  });

  it("an edit ends on its payoff, not on a question or talk about the recording", () => {
    const good = edlOf(TEXT);
    expect(checkEnding(good.edl, good.analysis, "en").status).toBe("pass");
    const bad = edlOf(TEXT + META);
    const ending = checkEnding(bad.edl, bad.analysis, "en");
    expect(ending).toMatchObject({ status: "fail", score: 0 });
    expect(ending.violations.map((v) => v.message).join(" ")).toMatch(/can you hear/);
    expect(checkMetaTalk(bad.edl, bad.analysis, "en").status).toBe("fail");
    expect(checkMetaTalk(good.edl, good.analysis, "en").status).toBe("pass");
  });

  it("rates the opening line", () => {
    const strong = edlOf(TEXT);
    expect(checkOpening(strong.edl, strong.analysis, "en").status).toBe("pass");
    const weak = edlOf("Hey, Kristen, how are you? Fine.");
    expect(checkOpening(weak.edl, weak.analysis, "en").status).toBe("fail");
  });
});
