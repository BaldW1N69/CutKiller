import { EdlSchema, type Transcript } from "@cutkiller/core";
import { describe, expect, it } from "vitest";
import { applySelection, COLD_OPEN_ID, coldOpenPick, sentences, teaserScore } from "../src/index";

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

const WALK = "We walked into the lab and looked around.";
const TALK = transcript([
  "This is the fastest computer ever built!",
  ...Array.from({ length: 8 }, () => WALK),
  "What does it sound like when it works?",
  "Nothing on Earth is colder than this machine!",
  "And then we drove back home after lunch.",
]);

describe("cold open", () => {
  it("scores a self-contained exclamation over a question, a plain line or an unfinished one", () => {
    const all = sentences({ talk: TALK });
    const by = (start: string) => all.find((s) => s.text.startsWith(start));
    const score = (start: string) => {
      const s = by(start);
      if (!s) throw new Error(start);
      return teaserScore(s, "en");
    };
    expect(score("Nothing on Earth")).toBeGreaterThanOrEqual(7);
    expect(score("What does it")).toBe(0);
    expect(score("We walked")).toBeLessThan(7);
    expect(score("And then we")).toBeLessThan(score("We walked"));
  });

  it("prefers what it cost, and leaves a line that lost its subject", () => {
    const score = (text: string) => {
      const s = sentences({ talk: transcript([text]) })[0];
      if (!s) throw new Error(text);
      return teaserScore(s, "fr");
    };
    const cost = score("les 31 minutes de téléphone ont coûté 780 quelques dollars.");
    expect(cost).toBeGreaterThan(score("On voit les mêmes 25 personnes pendant des longues périodes."));
    expect(score("qui était une école des années 70, en bloc de béton.")).toBeLessThan(6);
  });

  it("picks the best teaser further in, never one from the opening seconds", () => {
    const all = sentences({ talk: TALK });
    const line = coldOpenPick(all, { language: "en", durationS: [2.5, 8], skipS: 20 });
    expect(line?.text).toBe("Nothing on Earth is colder than this machine!");
    // Nothing strong enough after the first 20 s: no cold open at all.
    const plain = sentences({ talk: transcript([...Array.from({ length: 10 }, () => WALK)]) });
    expect(coldOpenPick(plain, { language: "en", durationS: [2.5, 8], skipS: 20 })).toBeUndefined();
  });

  it("marks the teaser clip, played before the whole edit", () => {
    const edl = EdlSchema.parse({
      version: "1.2.0",
      output: {
        format: "long",
        width: 1920,
        height: 1080,
        fps: 30,
        video: { codec: "h264", bitrateMbps: 20, preset: "medium" },
        audio: {},
      },
      sources: { talk: { path: "talk.mp4", durationS: 60, hasAudio: true } },
      video: [{ id: "main", clips: [{ id: "c1", source: "talk", in: 0, out: 60, at: 0 }] }],
    });
    const out = applySelection(edl, [
      { source: "talk", start: 40, end: 43, role: "cold-open" },
      { source: "talk", start: 0, end: 60 },
    ]);
    expect(out.video[0]?.clips.map((c) => [c.id, c.in, c.at, c.why?.kind])).toEqual([
      [COLD_OPEN_ID, 40, 0, "cold-open"],
      ["s02", 0, 90, "selection"],
    ]);
  });
});
