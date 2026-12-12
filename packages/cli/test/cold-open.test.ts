import { type Analysis, EdlSchema, type Transcript } from "@cutkiller/core";
import { loadProfile } from "@cutkiller/style";
import { describe, expect, it } from "vitest";
import { coldOpen } from "../src/pipeline";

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
});
