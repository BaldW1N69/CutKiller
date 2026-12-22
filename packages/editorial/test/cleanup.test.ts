import { EdlSchema, type Transcript } from "@cutkiller/core";
import { describe, expect, it } from "vitest";
import { applySelection, cleanupRanges, sentences } from "../src/index";

/** Each word lasts 0.3 s, 0.1 s apart, 1 s between sentences. */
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

const STORY = "We spent nine years building this spacecraft with the team.";
// An interview as it was recorded: small talk, the talk, a sound breakdown, the talk
// again, a conclusion, then the sound breaks down for good.
const INTERVIEW = transcript([
  "Okay, great.",
  "Hi, this is Kristen with the news, thank you so much.",
  "Hey, Kristen, how are you?",
  "After nine years, you are less than a month away from this launch!",
  ...Array.from({ length: 6 }, () => STORY),
  "Can you hear me okay?",
  "I can talk a lot louder if that helps.",
  "No, that's perfect now.",
  "Thank you.",
  ...Array.from({ length: 6 }, () => STORY),
  "And in the end, that's all that matters.",
  "Yeah.",
  "So the administration has been very committed to the state.",
  "Can you hear me okay?",
  "Mic check.",
  "One, two, three.",
  "We have you just fairly audible.",
]);
const all = sentences({ talk: INTERVIEW });
const at = (text: string) => all.find((s) => s.text.startsWith(text)) as (typeof all)[number];

describe("clean-up of a full edit", () => {
  it("cuts breakdowns whole, skips the small talk, ends on the conclusion", () => {
    const plan = cleanupRanges([{ source: "talk", start: 0, end: INTERVIEW.durationS }], all, {
      language: "en",
    });
    expect(plan?.cuts.map((c) => [c.reason, c.text.slice(0, 20)])).toEqual([
      ["opening", "Okay, great."],
      ["meta-talk", "Can you hear me okay"],
      ["ending", "Yeah."],
      ["meta-talk", "Can you hear me okay"],
    ]);
    const ranges = plan?.ranges ?? [];
    expect(ranges.every((r) => r.role === "trim")).toBe(true);
    // Opens just before « After nine years », resumes just before the story, ends just after the conclusion.
    expect(ranges).toHaveLength(2);
    expect(ranges[0]?.start).toBeCloseTo(at("After nine years").start - 0.25, 2);
    expect(ranges[0]?.end).toBeLessThan(at("Can you hear").start);
    expect(ranges[1]?.start).toBeGreaterThan(at("Thank you.").end);
    expect(ranges[1]?.end).toBeCloseTo(at("And in the end").end + 0.35, 2);
  });

  it("leaves a clean recording alone", () => {
    const clean = transcript([
      "After nine years, the launch is next month!",
      STORY,
      STORY,
      "That's all that matters.",
    ]);
    const ss = sentences({ talk: clean });
    expect(
      cleanupRanges([{ source: "talk", start: 0, end: clean.durationS }], ss, { language: "en" }),
    ).toBeUndefined();
  });

  it("opens after a start the speaker gave up", () => {
    const open = (line: string) => {
      const t = transcript([line, STORY, STORY, "That's all that matters."]);
      const plan = cleanupRanges([{ source: "talk", start: 0, end: t.durationS }], sentences({ talk: t }), {
        language: "en",
      });
      const from = plan?.ranges[0]?.start ?? 0;
      return { first: t.words.find((w) => w.start >= from)?.text, reasons: plan?.cuts.map((c) => c.reason) };
    };
    const line = "After all of this time, I mean, you've had this nine-year, nearly a decade-long wait.";
    expect(open(line)).toEqual({ first: "you've", reasons: ["false-start"] });
    // Not set off by commas (« what I mean is »), or nothing whole after it: the line stays.
    expect(open("After nine years you know what I mean by that word.").first).toBe("After");
    expect(open("After all of these nine years, I mean, wow.").first).toBe("After");
  });

  it("names the kept passages tNN, not new sections", () => {
    const edl = EdlSchema.parse({
      version: "1.2.0",
      output: { format: "long", width: 1920, height: 1080, fps: 30, video: { bitrateMbps: 20 }, audio: {} },
      sources: { talk: { path: "talk.mp4", durationS: 60, hasAudio: true } },
      video: [{ id: "main", clips: [{ id: "c1", source: "talk", in: 0, out: 60, at: 0 }] }],
    });
    const out = applySelection(edl, [
      { source: "talk", start: 2, end: 10, role: "trim" },
      { source: "talk", start: 20, end: 30, role: "trim" },
    ]);
    expect(out.video[0]?.clips.map((c) => [c.id, c.at, c.why?.kind])).toEqual([
      ["t01", 0, "cleanup"],
      ["t02", 240, "cleanup"],
    ]);
  });
});
