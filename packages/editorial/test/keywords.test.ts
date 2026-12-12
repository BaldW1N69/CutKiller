import { describe, expect, it } from "vitest";
import { keywordCandidates, payoffScore, type Sentence } from "../src";

const ws = (text: string) =>
  text.split(" ").map((t, i) => ({ text: t, start: i, end: i + 0.5, timing: "forced" as const }));
const sentence = (text: string): Sentence => ({
  id: 0,
  source: "s",
  start: 0,
  end: 5,
  text,
  words: ws(text),
});

describe("keywords", () => {
  it("keeps what can be seen, names and two-word names first", () => {
    const terms = keywordCandidates(
      ws(
        "I really think the next big thing was to fly the space shuttle, and now this Crew Dragon from SpaceX is a cool vehicle.",
      ),
      "en",
    ).map((c) => c.term);
    expect(terms.slice(0, 2)).toEqual(["crew dragon", "spacex"]);
    expect(terms).toContain("space shuttle");
    expect(terms).toContain("vehicle");
    for (const abstract of ["really", "think", "thing", "cool", "next"])
      expect(terms).not.toContain(abstract);
    // « dragon » alone is the same picture as « crew dragon ».
    expect(terms).not.toContain("dragon");
  });
});

describe("payoff", () => {
  it("rates how a sentence lands as an ending", () => {
    expect(payoffScore(sentence("And in the end, that's all that matters."), "en")).toBeGreaterThanOrEqual(8);
    expect(payoffScore(sentence("How excited are you to fly it?"), "en")).toBe(0);
    expect(payoffScore(sentence("Can you hear me OK, guys."), "en")).toBe(0);
    expect(payoffScore(sentence("Yeah."), "en")).toBe(0);
    expect(payoffScore(sentence("and then of course we went back"), "en")).toBe(1);
  });
});
