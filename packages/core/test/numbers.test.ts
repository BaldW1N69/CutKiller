import { describe, expect, it } from "vitest";
import { numberInWords, openingStrength, saysNumber } from "../src";

const of = (text: string, language: string) => numberInWords(text.split(" "), 0, language);

describe("numbers said in words", () => {
  it("reads English and French", () => {
    expect(of("eight and a half years", "en")).toEqual({ value: 8.5, used: 4 });
    expect(of("twenty five people", "en")).toEqual({ value: 25, used: 2 });
    expect(of("two hundred and ten miles", "en")).toEqual({ value: 210, used: 4 });
    expect(of("three million views", "en")).toEqual({ value: 3e6, used: 2 });
    expect(of("dix-sept ans", "fr")).toEqual({ value: 17, used: 1 });
    expect(of("quatre-vingt-dix jours", "fr")).toEqual({ value: 90, used: 1 });
    expect(of("deux cents personnes", "fr")).toEqual({ value: 200, used: 2 });
  });

  it("does not join separate numbers, nor invent one", () => {
    expect(of("five six", "en")).toEqual({ value: 5, used: 1 });
    expect(of("two, hundred", "en")).toEqual({ value: 2, used: 1 });
    expect(of("one day", "en")).toBeUndefined();
    expect(of("constructor", "en")).toBeUndefined();
    expect(of("neun Jahre", "de")).toBeUndefined();
  });

  it("an opening line is judged on what it says, not on how it is written", () => {
    expect(saysNumber(["this", "nine-year", "wait"], "en")).toBe(true);
    expect(saysNumber(["9", "Jahre"], "de")).toBe(true);
    expect(saysNumber(["a", "long", "wait"], "en")).toBe(false);
    const score = (t: string) => openingStrength(t, t.split(" "), "en");
    expect(score("we waited nine years.")).toBe(score("we waited 9 years."));
    // A line that starts over is weaker than the same line said once.
    expect(score("After this time, I mean, you've had nine years.")).toBeLessThan(
      score("After this time you've had nine years."),
    );
  });
});
