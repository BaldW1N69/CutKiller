import { describe, expect, it } from "vitest";
import { keywordCandidates, payoffScore, type Sentence, topicWords, vocatives } from "../src";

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

  it("leaves out the host's name, idioms and generic words", () => {
    const words = ws(
      "Hey, Kristen, how are you? Hi, this is Kristen Fisher with Fox News. It was a long road. In my humble opinion the Crew Dragon flew. We live in the Los Angeles area. The post-flight process takes short weeks. Kristen Kristen can you hear me?",
    );
    expect([...vocatives(words)].sort()).toEqual(["fisher", "kristen"]);
    const found = keywordCandidates(words, "en", 30);
    const terms = found.map((c) => c.term);
    for (const t of [
      "kristen fisher",
      "kristen",
      "fisher",
      "long road",
      "humble opinion",
      "angeles area",
      "short weeks",
    ])
      expect(terms).not.toContain(t);
    expect(terms.filter((t) => /process|news|opinion/.test(t))).toEqual([]);
    expect(found.find((c) => c.term === "crew dragon")?.proper).toBe(true);
    // The whole place name: « Angeles » alone finds a bridge or a person.
    expect(found.find((c) => c.term === "los angeles")).toMatchObject({
      display: "Los Angeles",
      proper: true,
    });
    expect(terms).not.toContain("angeles");
  });

  it("does not take a joining word for a thing", () => {
    const said = "I drove a Tesla across the country and the signals travel through that region.";
    const terms = keywordCandidates(
      said.split(" ").map((text) => ({ text })),
      "en",
      20,
    ).map((c) => c.term);
    expect(terms.join(" ")).not.toMatch(/across|through/);
    expect(terms).toContain("tesla");
  });

  it("keeps French things, not the words that join or act", () => {
    const words = ws(
      "On était à l'ancre au large de Beyrouth, au Liban, puis je voyais passer les bateaux. Alors j'ai quitté avant de travailler sur les bateaux, parce que certains bateaux ont un téléphone satellite. Les bateaux et le marché.",
    );
    const terms = keywordCandidates(words, "fr", 30).map((c) => c.term);
    for (const t of ["beyrouth", "liban", "téléphone satellite", "bateaux", "marché"])
      expect(terms).toContain(t);
    expect(terms.filter((t) => /puis|avant|passer|quitté|travailler|parce|certains|voyais/.test(t))).toEqual(
      [],
    );
    expect(topicWords(words, "fr").map((t) => t.word)).toEqual(["bateaux"]);
    // Written with a capital in the middle of a sentence, as if they were names.
    const said = "On va l'expliquer au capitaine Juste avant et ce qui se passe Lors de la manœuvre";
    const names = keywordCandidates(ws(said), "fr", 30).map((c) => c.term);
    expect(names.filter((t) => /lors|juste/.test(t))).toEqual([]);
    // A stranger's picture on « my father » shows no one.
    expect(keywordCandidates(ws("Mon père parle à ma femme et aux enfants."), "fr")).toEqual([]);
  });

  it("finds what the edit is about", () => {
    const words = ws(
      "Hey, Kristen, thanks. The SpaceX vehicle is great. SpaceX built the vehicle, and the vehicle flew. Kristen asked about NASA and SpaceX.",
    );
    const topics = topicWords(words, "en");
    expect(topics.map((t) => t.word)).toEqual(["spacex", "vehicle"]);
    expect(topics[0]).toMatchObject({ count: 3, proper: true });
  });
});

describe("payoff", () => {
  it("rates how a sentence lands as an ending", () => {
    expect(payoffScore(sentence("And in the end, that's all that matters."), "en")).toBeGreaterThanOrEqual(8);
    expect(payoffScore(sentence("How excited are you to fly it?"), "en")).toBe(0);
    expect(payoffScore(sentence("Can you hear me OK, guys."), "en")).toBe(0);
    expect(payoffScore(sentence("Yeah."), "en")).toBe(0);
    expect(payoffScore(sentence("and then of course we went back"), "en")).toBe(1);
    expect(payoffScore(sentence("Avant de poursuivre sur ton cheminement scolaire, je vais..."), "fr")).toBe(
      1,
    );
  });
});

describe("acronym and number", () => {
  it("« sts 135 » is one name, searched as « STS-135 »; « 12 km 30 » is not", () => {
    const [first] = keywordCandidates(ws("i got back from sts 135 in july of 2011"), "en");
    expect(first).toMatchObject({ term: "sts 135", display: "STS-135", proper: true });
    expect(keywordCandidates(ws("we ran 12 km 30 times"), "en").map((c) => c.term)).not.toContain("km 30");
  });
});
