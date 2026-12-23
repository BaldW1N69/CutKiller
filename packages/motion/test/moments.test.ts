import { ChoiceContentSchema, type MomentKind } from "@cutkiller/core";
import { describe, expect, it, test } from "vitest";
import { cuesFor, findMoments, spokenNumbers, strongPhrases, unspoken } from "../src";

const FPS = 30;
const say = (text: string) =>
  text
    .split(" ")
    .filter(Boolean)
    .map((t, i) => ({ text: t, fromFrame: i * 8, toFrame: i * 8 + 6 }));
const find = (text: string, language = "fr") => findMoments(say(text), language, FPS);
const of = (kind: MomentKind, text: string, language = "fr") =>
  find(text, language).filter((m) => m.kind === kind);
const suggested = (text: string, language = "fr") =>
  find(text, language)
    .filter((m) => m.kind !== "strong-line")
    .flatMap((m) => (m.suggestion ? [m.suggestion] : []));

describe("series", () => {
  it("draws a change from one value to another", () => {
    const [m] = of("series", "on est passés de 20 % à 65 %");
    expect(m?.suggestion).toMatchObject({
      model: "chart",
      unit: "%",
      items: [
        { label: "avant", value: 20 },
        { label: "après", value: 65 },
      ],
    });
    // The values are in the chart: no second graphic for each of them.
    expect(suggested("on est passés de 20 % à 65 %")).toHaveLength(1);
    expect(suggested("we went from 20 to 65 percent.", "en")[0]).toMatchObject({
      model: "chart",
      unit: "%",
      items: [
        { label: "before", value: 20 },
        { label: "after", value: 65 },
      ],
    });
    expect(suggested("on est passés de 20 % en 2019 à 65 % en 2021")[0]).toMatchObject({
      items: [
        { label: "2019", value: 20 },
        { label: "2021", value: 65 },
      ],
    });
  });

  test.each([
    ["different units", "12 clients et 40 %"],
    ["a range", "ça varie de 20 % à 65 %"],
    ["a range of cuts", "on a baissé les prix de 20 % à 30 % selon les modèles"],
    ["a third value", "on est passés de 20 % à 65 % puis à 80 %"],
    ["a denial", "on n'est pas passés de 20 % à 65 %"],
    ["a question", "on est passés de 20 % à 65 % ?"],
  ])("draws no chart for %s", (_, text) => {
    expect(suggested(text).filter((s) => s.model === "chart")).toEqual([]);
  });
});

describe("enumerations", () => {
  it("lists what is said in order, a cue on each", () => {
    const words = say("d'abord filmer, ensuite monter, enfin publier");
    const [m] = findMoments(words, "fr", FPS).filter((x) => x.kind === "enumeration");
    expect(m?.suggestion).toEqual({ model: "checklist", items: ["Filmer", "Monter", "Publier"] });
    if (!m?.suggestion) throw new Error("no suggestion");
    expect(cuesFor(m.suggestion, words, m.wordFrom, m.wordTo)).toEqual([8, 24, 40]);
  });

  test.each([
    ["en", "three things: price, speed and trust", ["Price", "Speed", "Trust"]],
    ["en", "There are three things, price, speed, and trust.", ["Price", "Speed", "Trust"]],
    [
      "fr",
      "il y a 3 choses : le prix, la vitesse et la confiance.",
      ["Le prix", "La vitesse", "La confiance"],
    ],
    ["en", "First, film. Second, edit. Finally, publish.", ["Film", "Edit", "Publish"]],
    ["fr", "On va d'abord filmer puis monter et enfin publier.", ["Filmer", "Monter", "Publier"]],
  ])("%s: %s", (language, text, items) => {
    expect(suggested(text, language)).toEqual([{ model: "checklist", items }]);
  });

  test.each([
    ["en", "three things: price and speed"],
    ["en", "three things: price, speed and trust matter most to us"],
    ["en", "the first video, then the second one"],
    ["en", "First, you need 3 things. Then you go."],
    ["fr", "enfin bref, ensuite on verra"],
    ["fr", "d'abord je voudrais remercier tous les gens qui sont venus, ensuite monter"],
  ])("%s: no list for « %s »", (language, text) => {
    expect(suggested(text, language)).toEqual([]);
  });
});

describe("numbers", () => {
  it("a share is a ring, an amount a counter", () => {
    const [m] = of("percent", "80 % des gens abandonnent");
    expect(m?.suggestion).toEqual({ model: "ring", percent: 80, label: "des gens abandonnent" });
    expect([m?.wordFrom, m?.wordTo]).toEqual([0, 2]);
    expect(suggested("95 % des clients viennent de")).toEqual([{ model: "ring", percent: 95 }]);
    expect(suggested("quatre-vingts pour cent des gens abandonnent")[0]).toMatchObject({ percent: 80 });
    expect(suggested("une hausse de 80 % des ventes")[0]).toMatchObject({ model: "number", value: 80 });
    expect(of("number", "1 234,5 €")[0]?.suggestion).toEqual({
      model: "number",
      value: 1234.5,
      decimals: 1,
      prefix: "",
      suffix: " €",
    });
    expect(suggested("on a 2 000 clients")[0]).toMatchObject({ value: 2000, label: "clients" });
    expect(suggested("it cost five million dollars", "en")[0]).toMatchObject({ value: 5e6, prefix: "$" });
  });

  test.each([
    ["fr", "en 2019"],
    ["fr", "le 12 juillet"],
    ["fr", "à 18 heures"],
    ["en", "the crew of STS 135 is here"],
    ["en", "see page 40"],
    ["en", "I have 2 kids"],
  ])("%s: « %s » is no quantity", (language, text) => {
    expect(suggested(text, language)).toEqual([]);
  });
  it("a year is no moment at all", () => expect(of("number", "en 2019")).toEqual([]));

  test.each([
    ["fr", "ce n'est pas 80 %"],
    ["fr", "moins de 20 % des gens"],
    ["fr", "entre 20 et 30 % des gens"],
    ["fr", "80 ou 90 % des gens"],
    ["fr", "est-ce que 80 % des gens abandonnent ?"],
    ["en", "up to 80% of people"],
    ["en", "10 to 20 people"],
  ])("%s: « %s » is seen, but nothing is suggested", (language, text) => {
    expect(find(text, language).some((m) => m.kind === "percent" || m.kind === "number")).toBe(true);
    expect(suggested(text, language)).toEqual([]);
  });

  it("spokenNumbers says which words it read", () => {
    const [a, b] = spokenNumbers(say("WE RAISED $5 MILLION AND 30 PERCENT"));
    expect([a?.wordFrom, a?.wordTo, b?.wordFrom, b?.wordTo]).toEqual([2, 4, 5, 7]);
  });
});

describe("lines, people and markers", () => {
  it("reuses the strong phrases as they are", () => {
    const text = "and eight and a half years ago to now, it's hard to believe.";
    const lines = of("strong-line", text, "en");
    const phrases = strongPhrases(say(text), "en", FPS);
    expect(lines.map((m) => m.score)).toEqual(phrases.map((p) => p.score));
    expect(lines[0]).toMatchObject({
      wordFrom: 1,
      wordTo: 7,
      suggestion: { model: "phrase", text: "8.5 years ago", emphasis: "8.5 years" },
    });
    expect(of("strong-line", "Il y a huit ans et demi, tout a changé.")[0]?.suggestion).toMatchObject({
      text: "Il y a 8,5 ans",
    });
  });

  it("points at definitions, quotes, people and new subjects without choosing for them", () => {
    const seen = (text: string, language = "fr") =>
      find(text, language)
        .filter((m) => !m.suggestion)
        .map((m) => m.kind);
    expect(seen("Le montage, ça veut dire couper.")).toEqual(["definition"]);
    expect(seen("Comme disait mon père, il faut couper.")).toEqual(["quote"]);
    expect(seen("Hier on a vu Doug Hurley ici.")).toEqual(["person"]);
    expect(seen("Passons à la suite.")).toEqual(["topic"]);
    expect(seen("Let's talk about editing.", "en")).toEqual(["topic"]);
    const [who] = of("person", "Hier on a vu Doug Hurley ici.");
    expect([who?.wordFrom, who?.wordTo]).toEqual([4, 6]);
  });
});

it("everything suggested is valid and was said; same words, same moments", () => {
  const text =
    "On est passés de 20 % à 65 %. 80 % des gens abandonnent. D'abord filmer, ensuite monter, enfin publier. " +
    "Il y a huit ans et demi, tout a changé. Trois choses : le prix, la vitesse et la confiance. On a gagné 1 234,5 €.";
  const words = say(text);
  const found = findMoments(words, "fr", FPS);
  expect(found.length).toBeGreaterThan(5);
  for (const m of found) {
    expect(m.wordTo).toBeGreaterThan(m.wordFrom);
    if (!m.suggestion) continue;
    expect(ChoiceContentSchema.safeParse(m.suggestion).success).toBe(true);
    expect(unspoken(m.suggestion, words.slice(m.wordFrom, m.wordTo), "fr")).toEqual([]);
  }
  expect(new Set(found.map((m) => m.id)).size).toBe(found.length);
  expect(findMoments(words, "fr", FPS)).toEqual(found);
});

it("no words, or a language it does not read: nothing", () => {
  expect(findMoments([], "fr", FPS)).toEqual([]);
  expect(findMoments(say("80 % der Leute"), "de", FPS)).toEqual([]);
  expect(findMoments(say("80 % des gens"), undefined, FPS)).toEqual([]);
});
