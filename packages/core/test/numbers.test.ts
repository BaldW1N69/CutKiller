import { describe, expect, it, test } from "vitest";
import { exactNumberInWords, openingStrength, saysNumber } from "../src";

const of = (text: string, language: string) => {
  const n = exactNumberInWords(text.split(" "), 0, language);
  return n && { value: n.value, used: n.used };
};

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
    expect(of("five six", "en")).toEqual({ value: undefined, used: 2 });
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

describe("exact numbers", () => {
  const exact = (text: string, language: string) => exactNumberInWords(text.split(" "), 0, language);
  test.each([
    ["fr", "vingt et un ans", 21, 3],
    ["fr", "vingt-et-un ans", 21, 1],
    ["fr", "soixante-dix-sept", 77, 1],
    ["fr", "quatre vingt dix neuf", 99, 4],
    ["fr", "quatre-vingts pour cent", 80, 1],
    ["fr", "mille deux cents", 1200, 3],
    ["fr", "deux cent mille", 2e5, 3],
    ["fr", "un million deux cent mille", 1.2e6, 5],
    ["fr", "trois virgule zéro cinq", 3.05, 4],
    ["fr", "deux et trois", 2, 1],
    ["fr", "septante cinq", 75, 2],
    ["en", "two thousand five hundred and ten", 2510, 6],
    ["en", "a hundred people", 100, 2],
    ["en", "twenty five hundred", 2500, 3],
    ["en", "twenty twenty five", 2025, 3],
    ["en", "two and a half million", 2.5e6, 5],
    ["en", "three point one four", 3.14, 4],
    ["en", "zero", 0, 1],
  ])("%s: %s", (language, text, value, used) => {
    expect(exact(text, language)).toMatchObject({ value, used });
  });

  it("owns up to what it cannot read, and takes no article for a number", () => {
    for (const t of ["five six", "twenty third video", "two thirds", "five hundred six hundred"])
      expect(exact(t, "en")).toMatchObject({ value: undefined });
    expect(exact("one day", "en")).toBeUndefined();
    expect(exact("a day", "en")).toBeUndefined();
    expect(exact("un jour", "fr")).toBeUndefined();
    expect(exact("neun Jahre", "de")).toBeUndefined();
  });
});
