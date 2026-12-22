import type { ChoiceContent } from "@cutkiller/core";
import { describe, expect, it, test } from "vitest";
import { cuesFor, unspoken } from "../src";

/** Words said every 10 frames. */
const say = (text: string) =>
  text
    .split(" ")
    .filter(Boolean)
    .map((t, i) => ({ text: t, fromFrame: i * 10, toFrame: i * 10 + 9 }));
const number = (value: number, more: { decimals?: number; prefix?: string; suffix?: string } = {}) =>
  ({ model: "number", value, decimals: 0, prefix: "", suffix: "", ...more }) as ChoiceContent;
const ring = (percent: number, label?: string): ChoiceContent => ({
  model: "ring",
  percent,
  ...(label ? { label } : {}),
});
const headline = (text: string): ChoiceContent => ({
  model: "headline",
  lines: [{ text, voice: "display" }],
  align: "center",
});
const quote = (q: string, name = "Ada"): ChoiceContent => ({ model: "quote", quote: q, name });
const chart = (items: [string, number][], unit = "%"): ChoiceContent => ({
  model: "chart",
  kind: "bars",
  items: items.map(([label, value]) => ({ label, value })),
  unit,
});

describe("numbers shown were said", () => {
  it("whatever the way they are written", () => {
    const said = say("soixante-cinq pour cent");
    expect(unspoken(number(70, { suffix: "%" }), said)).toEqual(["70"]);
    expect(unspoken(ring(65), said)).toEqual([]);
    expect(unspoken(ring(65), said, "fr")).toEqual([]);
    expect(unspoken(ring(65), say("sixty-five percent of them"), "en")).toEqual([]);
    expect(unspoken(ring(65), say("sixty five per cent"), "en")).toEqual([]);
  });

  test.each([
    ["fr", "1 234,5 €", 1234.5, 1, " €"],
    ["fr", "1\u202f234,5\u00a0€ par mois", 1234.5, 1, " €"],
    ["fr", "3 millions d'euros", 3e6, 0, " €"],
    ["fr", "2,5 millions", 2.5e6, 0, ""],
    ["fr", "2,5 millions", 2.5, 1, " M"],
    ["fr", "vingt et un clients", 21, 0, ""],
    ["fr", "soixante et onze clients", 71, 0, ""],
    ["fr", "quatre vingt dix sept clients", 97, 0, ""],
    ["fr", "mille deux cents clients", 1200, 0, ""],
    ["fr", "deux mille cinq cents clients", 2500, 0, ""],
    ["fr", "trois virgule cinq millions", 3.5e6, 0, ""],
    ["fr", "deux millions et demi", 2.5e6, 0, ""],
    ["fr", "huit ans et demi", 8.5, 1, ""],
    ["fr", "deux mille dix-neuf", 2019, 0, ""],
    ["fr", "on perd moins 20 %", -20, 0, "%"],
    ["fr", "au moins 20 %", 20, 0, "%"],
    ["en", "1,234.5 dollars", 1234.5, 1, " dollars"],
    ["en", "one hundred and twenty people", 120, 0, ""],
    ["en", "a hundred thousand people", 1e5, 0, ""],
    ["en", "two and a half million views", 2.5e6, 0, ""],
    ["en", "three point five percent", 3.5, 1, "%"],
    ["en", "nineteen ninety-nine", 1999, 0, ""],
    ["en", "$5 million", 5e6, 0, " dollars"],
  ])("%s: « %s » says %d", (language, text, value, decimals, suffix) => {
    expect(unspoken(number(value, { decimals, suffix }), say(text), language)).toEqual([]);
  });

  test.each([
    ["fr", "vingt et un clients", 20],
    ["fr", "soixante et onze clients", 60],
    ["fr", "quatre vingt clients", 4],
    ["fr", "quatre vingt clients", 20],
    ["fr", "soixante-cinq pour cent", 100],
    ["fr", "mille deux cents clients", 100200],
    ["fr", "1 234,5 €", 234.5],
    ["fr", "1 234,5 €", 1],
    ["fr", "trois virgule cinq", 3],
    ["fr", "un appartement neuf", 9],
    ["fr", "2,250 kilos", 2250],
    ["fr", "on perd moins 20 %", 20],
    ["en", "twenty third video", 20],
    ["en", "two thirds of people", 2],
    ["en", "half a million views", 1e6],
    ["en", "five six people", 5],
    ["en", "a 4K camera", 4000],
    ["en", "COVID-19 cases", 19],
    ["en", "12 people", 1.2],
  ])("%s: « %s » does not say %d", (language, text, value) => {
    expect(unspoken(number(value, { decimals: 1 }), say(text), language)).toEqual([String(value)]);
  });

  it("refuses another unit, and the rounding of what was said", () => {
    const said = say("on vend à 65 €");
    expect(unspoken(number(65, { suffix: " €" }), said, "fr")).toEqual([]);
    expect(unspoken(number(65, { suffix: "%" }), said, "fr")).toEqual(["65%"]);
    expect(unspoken(ring(65), said, "fr")).toEqual(["65 %"]);
    expect(unspoken(number(12, { suffix: " clients" }), say("12 personnes"), "fr")).toEqual(["clients"]);
    expect(unspoken(number(64.6), say("64,6 kilos"), "fr")).toEqual(["65"]);
  });

  it("checks the numbers written in any text shown", () => {
    const said = say("on a gagné vingt clients en 2019, 24/7");
    const annotate = (note: string): ChoiceContent => ({
      model: "annotate",
      text: "on a gagné",
      emphasis: "gagné",
      note,
    });
    expect(unspoken(annotate("20 clients"), said, "fr")).toEqual([]);
    expect(unspoken(annotate("30 clients"), said, "fr")).toEqual(["30"]);
    expect(unspoken(annotate("trente clients"), said, "fr")).toEqual(["trente"]);
    expect(unspoken(annotate("en 2020"), said, "fr")).toEqual(["2020"]);
    expect(unspoken(headline("24/7, depuis 2019"), said, "fr")).toEqual([]);
    expect(unspoken(headline("Top 10"), said, "fr")).toEqual(["10"]);
    expect(unspoken(headline("COVID-19"), said, "fr")).toEqual(["COVID-19"]);
    expect(
      unspoken({ ...(headline("Bravo") as object), kicker: "+300 %" } as ChoiceContent, said, "fr"),
    ).toEqual(["+300 %"]);
    expect(unspoken(ring(20, "de 50 pays"), say("20 % des pays"), "fr")).toEqual(["50"]);
    expect(unspoken({ model: "phrase", text: "Plus de 40 clients" }, said, "fr")).toEqual(["40"]);
    expect(unspoken({ model: "checklist", items: ["Filmer", "3 fois"] }, said, "fr")).toEqual(["3"]);
    expect(
      unspoken({ model: "swap", prefix: "On vend", options: ["20", "90"], suffix: "vidéos" }, said, "fr"),
    ).toEqual(["20 vidéos", "90"]);
  });
});

describe("words shown as someone's were said", () => {
  it("compares names and quotes without accents, case or punctuation", () => {
    const said = say("Hier, Doug Hurley's crew. Il a dit : « l'été, euh, c'est la vie », vingt fois");
    expect(unspoken({ model: "lower-third", name: "Doug Hurley" }, said)).toEqual([]);
    expect(unspoken({ model: "lower-third", name: "DOUG HURLEY" }, said, "fr")).toEqual([]);
    expect(unspoken({ model: "lower-third", name: "Doug Hurle" }, said, "fr")).toEqual(["Doug Hurle"]);
    expect(unspoken({ model: "lower-third", name: "Bob Behnken" }, said, "fr")).toEqual(["Bob Behnken"]);
    expect(unspoken(quote("L’ete c'est la vie, 20 fois !", "Hurley"), said, "fr")).toEqual([]);
  });

  it("refuses a quote that was not said", () => {
    expect(unspoken(quote("la vie est belle"), say("Ada : la vie est dure"), "fr")).toEqual([
      "la vie est belle",
    ]);
    expect(unspoken(quote("j'ai 20 ans"), say("Ada : j'ai 30 ans"), "fr")).toEqual(["j'ai 20 ans"]);
    expect(unspoken(quote("la vie est dure", "Bob"), say("Ada : la vie est dure"), "fr")).toEqual(["Bob"]);
  });
});

describe("charts", () => {
  const said = say("Paris est passé de 20 % à 65 % en 2021");
  it("takes no label that was not said, but before and after in the language spoken", () => {
    expect(
      unspoken(
        chart([
          ["avant", 20],
          ["après", 65],
        ]),
        said,
        "fr",
      ),
    ).toEqual([]);
    expect(
      unspoken(
        chart([
          ["Avant", 20],
          ["Après", 65],
        ]),
        said,
      ),
    ).toEqual([]);
    expect(
      unspoken(
        chart([
          ["before", 20],
          ["after", 65],
        ]),
        said,
        "fr",
      ),
    ).toEqual(["before", "after"]);
    expect(
      unspoken(
        chart([
          ["Paris", 20],
          ["2021", 65],
        ]),
        said,
        "fr",
      ),
    ).toEqual([]);
    expect(
      unspoken(
        chart([
          ["Lyon", 20],
          ["2021", 66],
        ]),
        said,
        "fr",
      ),
    ).toEqual(["Lyon", "66"]);
  });

  it("refuses before and after the wrong way round, and a unit not said", () => {
    expect(
      unspoken(
        chart([
          ["avant", 65],
          ["après", 20],
        ]),
        said,
        "fr",
      ),
    ).toEqual(["avant", "après"]);
    expect(
      unspoken(
        chart(
          [
            ["avant", 20],
            ["après", 65],
          ],
          "€",
        ),
        said,
        "fr",
      ),
    ).toEqual(["20 €", "65 €"]);
    expect(
      unspoken(
        chart(
          [
            ["avant", 20],
            ["après", 65],
          ],
          "%",
        ),
        say("de 20 à 65 %"),
        "fr",
      ),
    ).toEqual([]);
  });
});

it("says nothing without words, or in a language it does not read", () => {
  for (const c of [
    number(70),
    quote("la vie est belle"),
    chart([
      ["a", 1],
      ["b", 2],
    ]),
  ]) {
    expect(unspoken(c, [], "fr")).toEqual([]);
    expect(unspoken(c, [])).toEqual([]);
    expect(unspoken(c, say("siebzig Prozent"), "de")).toEqual([]);
  }
});

describe("cues", () => {
  const said = say("d'abord filmer, ensuite monter, enfin publier à soixante-cinq pour cent");
  it("falls on the words of each item, in the range given", () => {
    const list: ChoiceContent = { model: "checklist", items: ["Filmer", "Monter", "Publier"] };
    expect(cuesFor(list, said, 0, said.length)).toEqual([10, 30, 50]);
    expect(cuesFor(ring(65), said, 0, said.length)).toEqual([70]);
    expect(cuesFor(number(65), said, 0, said.length)).toEqual([70]);
    expect(cuesFor(quote("filmer"), said, 0, said.length)).toEqual([]);
    expect(cuesFor({ model: "phrase", text: "Ensuite monter" }, said, 0, said.length)).toEqual([20, 30]);
    const twice = say("20 puis 20 puis 65");
    expect(
      cuesFor(
        chart([
          ["a", 20],
          ["b", 65],
        ]),
        twice,
        1,
        5,
      ),
    ).toEqual([20, 40]);
  });

  it("gives every item a cue, strictly in order, even one that was not said", () => {
    const list: ChoiceContent = { model: "checklist", items: ["Filmer", "Dormir", "Publier", "Rire"] };
    const cues = cuesFor(list, said, 0, said.length);
    expect(cues).toHaveLength(4);
    expect(cues[0]).toBe(10);
    expect(cues[2]).toBe(50);
    expect(cues.every((c, i) => i === 0 || c > (cues[i - 1] as number))).toBe(true);
    expect(cuesFor(list, [], 0, 0)).toEqual([]);
  });
});
