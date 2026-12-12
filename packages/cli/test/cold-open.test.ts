import { type Analysis, EdlSchema, type Transcript } from "@cutkiller/core";
import { loadProfile } from "@cutkiller/style";
import { describe, expect, it } from "vitest";
import { cleanup, coldOpen } from "../src/pipeline";

function transcript(lines: string[]): Transcript {
  const words: Transcript["words"] = [];
  let t = 0;
  for (const line of lines) {
    for (const w of line.split(" ")) {
      words.push({ text: w, start: t, end: t + 0.3, timing: "forced" });
      t += 0.4;
    }
    t += 1;
  }
  return { language: "en", model: "test", durationS: t, words };
}

const WALK = "We walked into the lab and looked around.";
const T = transcript([
  ...Array.from({ length: 10 }, () => WALK),
  "Nothing on Earth is colder than this machine!",
  ...Array.from({ length: 8 }, () => WALK),
]);
const edlFor = (durationS: number) =>
  EdlSchema.parse({
    version: "1.2.0",
    output: {
      format: "long",
      width: 1920,
      height: 1080,
      fps: 30,
      video: { codec: "h264", bitrateMbps: 20, preset: "medium" },
      audio: {},
    },
    sources: { talk: { path: "talk.mp4", durationS, hasAudio: true } },
    video: [{ id: "main", clips: [{ id: "c1", source: "talk", in: 0, out: durationS, at: 0 }] }],
  });

describe("cold open in the pipeline", () => {
  it("opens a long edit on its strongest line, then the whole edit", async () => {
    const long = await loadProfile("long");
    const analysis: Analysis = { sources: {}, transcripts: { talk: T } };
    const ranges = coldOpen(edlFor(T.durationS), analysis, long, "en");
    expect(ranges?.map((r) => r.role ?? "rest")).toEqual(["cold-open", "rest"]);
    expect(ranges?.[0]?.start).toBeGreaterThan(40);
    expect(ranges?.[1]).toMatchObject({ source: "talk", start: 0, end: T.durationS });
  });

  it("does nothing when the profile is off or the edit is short", async () => {
    const long = await loadProfile("long");
    const short = await loadProfile("short");
    const analysis: Analysis = { sources: {}, transcripts: { talk: T } };
    expect(coldOpen(edlFor(T.durationS), analysis, short, "en")).toBeUndefined();
    const brief = {
      ...long,
      montage: { ...long.montage, coldOpen: { ...long.montage.coldOpen, minVideoS: 600 } },
    };
    expect(coldOpen(edlFor(T.durationS), analysis, brief, "en")).toBeUndefined();
  });

  it("after the clean-up, opens on a line the edit keeps", async () => {
    const long = await loadProfile("long");
    const lines = [
      "Hi, thank you so much for having me.",
      ...Array.from({ length: 10 }, () => WALK),
      "Nothing on Earth is colder than this machine!",
      ...Array.from({ length: 4 }, () => WALK),
      "Can you hear me okay?",
      "This is louder than anything we have ever heard!",
      ...Array.from({ length: 6 }, () => WALK),
    ];
    const t = transcript(lines);
    const analysis: Analysis = { sources: {}, transcripts: { talk: t } };
    const base = cleanup(edlFor(t.durationS), analysis, long, "en");
    expect(base?.map((r) => r.role)).toEqual(["trim", "trim"]);
    // « louder » goes with the breakdown, so it cannot be the teaser even though it scores high.
    const ranges = coldOpen(edlFor(t.durationS), analysis, long, "en", base);
    expect(ranges?.map((r) => r.role)).toEqual(["cold-open", "trim", "trim"]);
    const said = (x: string) => t.words.find((w) => w.text === x)?.start ?? -1;
    expect(ranges?.[0]?.start).toBeLessThan(said("Nothing"));
    expect(ranges?.[0]?.end).toBeGreaterThan(said("machine!"));
    expect(base?.[0]?.start).toBeGreaterThan(said("me.")); // the greeting is skipped
    // Off in the profile: nothing.
    const off = {
      ...long,
      montage: { ...long.montage, cleanup: { ...long.montage.cleanup, enabled: false } },
    };
    expect(cleanup(edlFor(t.durationS), analysis, off, "en")).toBeUndefined();
  });
});
