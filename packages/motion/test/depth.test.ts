import type { Graphic, StyleProfile } from "@cutkiller/core";
import { loadProfile } from "@cutkiller/style";
import { beforeAll, describe, expect, it } from "vitest";
import { asideLines, type DepthGraphic, depthLines, depthSpans, matteName, writtenBy } from "../src";
import { CENTRE, talk } from "./speech";

let short: StyleProfile;
beforeAll(async () => {
  short = await loadProfile("short");
});

const headline = (
  lines: { text: string; voice: "display" | "accent" }[],
  o: object = {},
): Extract<Graphic, { type: "motion" }> =>
  ({
    id: "claude-1",
    type: "motion",
    fromFrame: 30,
    toFrame: 90,
    zone: "full",
    origin: "claude",
    box: { x: 0, y: 0, w: 1, h: 1 },
    cues: [33, 45, 57],
    hides: [],
    content: { model: "headline", lines, ...o },
  }) as never;

describe("lines of a title in depth", () => {
  it("puts the accented line behind the person, what comes before above, what comes after in front", () => {
    const g = headline([
      { text: "On a été", voice: "display" },
      { text: "choisis", voice: "accent" },
      { text: "pour voler", voice: "display" },
    ]);
    const lines = depthLines(g, 30);
    expect([lines?.lead?.text, lines?.hero.text, lines?.tail?.text]).toEqual([
      "On a été",
      "choisis",
      "pour voler",
    ]);
    // Each line comes at its cue, its words close behind one another.
    expect(lines?.hero.words[0]?.fromFrame).toBe(45);
    expect(lines?.tail?.words.map((w) => w.fromFrame)).toEqual([57, 59]);
  });

  it("takes the first line when none is accented, with the small title above it", () => {
    const g = headline([{ text: "Couper", voice: "display" }], {
      kicker: "Chapitre 2",
      caption: "Une leçon",
    });
    const lines = depthLines(g, 30);
    expect([lines?.lead?.text, lines?.hero.text]).toEqual(["Chapitre 2", "Couper"]);
    // The small caption is not written in depth: nothing may count it as shown.
    const deep = { ...g, depth: { matte: "m.mkv", shift: 0, scale: 1, hero: CENTRE } };
    expect(writtenBy(deep)).toEqual(["Chapitre 2", "Couper"]);
    expect(writtenBy(g)).toContain("Une leçon");
  });

  it("leaves lines too long for it to the ordinary layout", () => {
    expect(depthLines(headline([{ text: "Internationalement", voice: "accent" }]), 30)).toBeUndefined();
    const long = headline([
      { text: "Oui", voice: "accent" },
      { text: "mais pas avant la semaine prochaine", voice: "display" },
    ]);
    expect(depthLines(long, 30)).toBeUndefined();
  });

  it("goes on in front when its strong line is too long to stand large", () => {
    const lines = depthLines(headline([{ text: "Aller toujours plus haut", voice: "accent" }]), 30);
    expect([lines?.hero.text, lines?.tail?.text]).toEqual(["Aller toujours", "plus haut"]);
  });

  it("keeps the frame and the count of the words of a title", () => {
    const g = {
      id: "auto-1",
      type: "title",
      style: "over",
      fromFrame: 0,
      toFrame: 60,
      lines: [
        { words: [{ text: "Il reste", fromFrame: 0 }] },
        { accent: true, words: [{ text: "42 %", fromFrame: 12, count: 42 }] },
      ],
    } as unknown as DepthGraphic;
    expect(depthLines(g, 30)?.hero.words).toEqual([{ text: "42 %", fromFrame: 12, count: 42 }]);
  });
});

describe("pictures the person is cut out of", () => {
  const clips = [
    { id: "a", source: "s", in: 1, out: 3, at: 0 },
    { id: "b", source: "s", in: 5, out: 8, at: 60 },
  ];
  const edit = (over: object = {}) => {
    const { edl } = talk(short, { said: [], seconds: 10, clips });
    Object.assign(edl.video[0]?.clips[1] ?? {}, over);
    return edl;
  };

  it("follows the shots across a cut", () => {
    const spans = depthSpans(edit(), 45, 90);
    expect(spans?.map((s) => [s.clip.id, s.from, s.frames, s.start])).toEqual([
      ["a", 45, 15, 2.5],
      ["b", 60, 30, 5],
    ]);
  });

  it("has none where the shots leave a hole, or stand in a cell", () => {
    expect(depthSpans(edit(), 120, 170)).toBeUndefined();
    expect(depthSpans(edit({ box: { x: 0, y: 0, w: 1, h: 0.5 } }), 45, 90)).toBeUndefined();
    expect(depthSpans(edit({ at: 65 }), 45, 90)).toBeUndefined();
    // A window over the same picture out of focus is a shot alone on screen.
    const windowed = { box: { x: 0, y: 0.09, w: 1, h: 0.59 }, surround: "blur" };
    expect(depthSpans(edit(windowed), 45, 90)).toHaveLength(2);
  });

  it("names the matte after its pictures only: another cut has another one", () => {
    const name = matteName(edit(), 45, 90);
    expect(name).toMatch(/^[0-9a-f]{16}\.mkv$/);
    expect(matteName(edit({ transform: { scale: 1.2, x: 0, y: 0 } }), 45, 90)).toBe(name);
    expect(matteName(edit({ in: 5.5, out: 8.5 }), 45, 90)).not.toBe(name);
    expect(matteName(edit({ freeze: true }), 45, 90)).not.toBe(name);
    expect(matteName(edit(), 45, 91)).not.toBe(name);
  });
});

describe("a title beside its person", () => {
  const line = (text: string, accent = false) => ({
    accent,
    words: text.split(" ").map((t, i) => ({ text: t, fromFrame: i })),
  });
  const read = (lines: ReturnType<typeof line>[]) =>
    asideLines(lines).map((l) => `${l.accent ? "*" : ""}${l.words.map((w) => w.text).join(" ")}`);

  it("has one strong line, the last that matters, and the others small around it", () => {
    const four = [
      line("LOW-EARTH", true),
      line("ORBITING", true),
      line("SATELLITES", true),
      line("ARE ORBITING"),
    ];
    expect(read(four)).toEqual(["LOW-EARTH ORBITING", "*SATELLITES", "ARE ORBITING"]);
    const long = [line("WE ARE SO VERY PROUD OF"), line("EVERYTHING THAT"), line("HAPPENED", true)];
    expect(read(long)).toEqual(["WE ARE SO VERY PROUD OF", "EVERYTHING THAT", "*HAPPENED"]);
    expect(read([line("a"), line("b")])).toEqual(["a", "b"]);
  });
});
