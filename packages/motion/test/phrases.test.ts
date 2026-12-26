import { parseEdl } from "@cutkiller/core";
import { loadProfile } from "@cutkiller/style";
import { describe, expect, it } from "vitest";
import { graphicsPass, spokenNumbers, strongPhrases, titleLines } from "../src";

const FPS = 30;
/** Words said at 4 a second, from `at` (s). */
const say = (text: string, at = 0) =>
  text.split(" ").map((t, i) => ({
    text: t,
    fromFrame: Math.round((at + i * 0.25) * FPS),
    toFrame: Math.round((at + i * 0.25 + 0.2) * FPS),
  }));
const shown = (text: string, language = "en") =>
  strongPhrases(say(text), language, FPS).map((p) => p.words.map((w) => w.text).join(" "));

/** The profile as it is without a theme: no designed animation, and none of their rhythm. */
const unthemed = async (id: string) => {
  const profile = await loadProfile(id);
  return {
    ...profile,
    graphics: { ...profile.graphics, motion: { ...profile.graphics.motion, theme: undefined } },
  };
};

describe("phrases worth a title", () => {
  it("reads durations said in words, with what qualifies them", () => {
    const [p] = strongPhrases(say("and eight and a half years ago to now, it's fine."), "en", FPS);
    expect(p?.kind).toBe("quantity");
    expect(p?.words.map((w) => w.text)).toEqual(["8.5", "years", "ago"]);
    expect(p?.words[0]?.count).toBe(8.5);
    // The figure stands alone on its line, in the accent colour.
    expect(titleLines(p as NonNullable<typeof p>, "en").map((l) => [l.accent, l.words.length])).toEqual([
      [true, 1],
      [false, 2],
    ]);
    expect(shown("We waited about 5 years for this.")).toContain("about 5 years");
    expect(shown("Il y a vingt et un ans, tout a changé.", "fr")).toContain("Il y a 21 ans");
    expect(shown("Il y a quatre vingt dix ans, tout a changé.", "fr")).toContain("Il y a 90 ans");
    expect(shown("We waited twenty one years for this.").join()).not.toContain("20");
    expect(shown("Il y a huit ans et demi, tout a changé.", "fr")).toContain("Il y a 8.5 ans");
  });

  it("reads dates, measures and strong statements", () => {
    expect(shown("I got back in july of 2011 and then of course")).toEqual(["july of 2011"]);
    expect(shown("You're now less than a month away from this launch.")).toEqual([
      "You're now less than a month away from this launch",
    ]);
    expect(shown("Oh, we're beyond excited.")).toEqual(["we're beyond excited"]);
    // The main clause stands alone; a sentence too long for a title keeps its strong opening.
    expect(shown("it's hard to believe we've gotten to the point where we launch")).toEqual([
      "it's hard to believe",
    ]);
    expect(
      shown("It's a little surreal based on everything that's going on in the world right now,"),
    ).toContain("It's a little surreal");
  });

  it("does not end on a word that waits for the next one, whatever the pause", () => {
    const cut = "Alors ça, c'est un changement majeur chez nous d'avoir, euh, augmenté la largeur.";
    expect(shown(cut, "fr")).toContain("c'est un changement majeur chez nous");
    expect(shown("Le capitaine est toujours au courant de ce qui se passe.", "fr")).toEqual([
      "Le capitaine est toujours au courant",
    ]);
    // Said for something else, it does not stand alone.
    expect(
      shown("On explique pour que le capitaine soit toujours au courant de ce qui se passe", "fr"),
    ).toEqual([]);
    expect(shown("Je suis fier d'avoir gagné.", "fr")).toEqual(["Je suis fier d'avoir gagné"]);
  });

  it("never shows words that add nothing, a scrap of a sentence or a misheard word", () => {
    for (const t of [
      "You know, we've both talked about this before.",
      "It's when you, you know, when you start,",
      "I would say that is the way things are going around here.",
      "away",
      "Can you hear me? That's a dream.",
    ])
      expect(shown(t).filter((p) => !/dream/.test(p))).toEqual([]);
    const heard = say("this is an incredible flickest spacecraft.").map((w) => ({
      ...w,
      prob: w.text === "flickest" ? 0.2 : 1,
    }));
    expect(strongPhrases(heard, "en", FPS)).toEqual([]);
    // A language without a grammar: no title rather than a wrong one.
    expect(shown("Wir sind absolut begeistert.", "de")).toEqual([]);
  });

  it("reads French as it is spoken", () => {
    const fr = (t: string) => shown(t, "fr");
    // What the clause says, without the word that joins it to the one before.
    expect(fr("c'est un emploi parce qu'on quitte la maison pour des longues périodes.")).toContain(
      "on quitte la maison pour des longues périodes",
    );
    // « twice » says nothing without what was done twice.
    expect(fr("On parlait du matelas qu'on l'a payé deux fois juste en parlant du fameux matelas.")).toEqual([
      expect.stringMatching(/payé 2 fois$/),
    ]);
    // A time of day, a relative clause on its own, a sentence stopped before what is said.
    expect(fr("puis à cinq heures, il retourne chez eux")).toEqual([]);
    expect(fr("un élément qui était bien important")).toEqual([]);
    const stopped = [...say("après 10-15 minutes à dire"), ...say("je m'ennuie", 3)];
    expect(strongPhrases(stopped, "fr", FPS)).toEqual([]);
  });

  it("reads a range as a figure, and money as a stake", () => {
    const [p] = strongPhrases(
      say("On est toujours en interaction avec les mêmes 20-25 personnes pendant des longues périodes."),
      "fr",
      FPS,
    );
    expect(p?.kind).toBe("quantity");
    expect(p?.words.map((w) => w.text).join(" ")).toBe("les mêmes 20-25 personnes");
    // The figure alone on its line, as big as the frame allows.
    expect(
      titleLines(p as NonNullable<typeof p>, "fr").map((l) => l.words.map((w) => w.text).join(" ")),
    ).toEqual(["les mêmes", "20-25", "personnes"]);
    expect(shown("It took 10-15 minutes, no more.")).toContain("10-15 minutes");
    expect(shown("J'avais quoi, 16-17 ans?", "fr")).toEqual([]);
    const [money] = strongPhrases(say("Et puis, ça coûtait 10$ la minute."), "fr", FPS);
    const [plain] = strongPhrases(say("Et puis, ça coûtait cher la minute."), "fr", FPS);
    expect(money?.score ?? 0).toBeGreaterThan(4);
    expect(money?.score ?? 0).toBeGreaterThan(plain?.score ?? 0);
  });

  it("breaks a phrase into lines without losing a word", () => {
    for (const p of strongPhrases(
      say("every test pilot's dream is to fly a new spaceship, and it's been a long road, for sure."),
      "en",
      FPS,
    )) {
      const lines = titleLines(p, "en");
      expect(lines.flatMap((l) => l.words)).toEqual(p.words);
      expect(lines.length).toBeLessThanOrEqual(5);
      expect(lines.some((l) => l.accent)).toBe(true);
    }
  });
});

describe("quotations", () => {
  it("are kept whole: half of what was said is something else", () => {
    const got = shown(
      "Puis évidemment, après 10-15 minutes à dire« je m'ennuie, je t'aime», je me rappelais",
      "fr",
    );
    expect(got.some((t) => t.includes("ennuie") && !t.includes("aime"))).toBe(false);
    expect(got.some((t) => /10-15 minutes à dire je m'ennuie,? je t'aime$/.test(t))).toBe(true);
    // No line ends on « je », away from its verb.
    const quoted = strongPhrases(
      say("après 10-15 minutes à dire« je m'ennuie, je t'aime», je me rappelais"),
      "fr",
      FPS,
    ).find((p) => p.words.some((w) => w.text === "dire"));
    const lines = titleLines(quoted as NonNullable<typeof quoted>, "fr");
    expect(lines.map((l) => l.words.at(-1)?.text)).not.toContain("je");
  });
});

describe("counters", () => {
  it("the number of a name is not an amount", () => {
    const of = (t: string) => spokenNumbers(say(t)).map((n) => n.value);
    expect(of("i got back from sts 135 in july")).toEqual([]);
    expect(of("we flew on Apollo 11 that day")).toEqual([]);
    expect(of("then we sold 135 cars")).toEqual([135]);
    expect(of("I spent 40 minutes")).toEqual([40]);
  });
});

describe("titles in the gaps", () => {
  const said = [
    { at: 1, text: "You're now less than a month away from this launch." },
    { at: 10, text: "I came home in july of 2011." },
    { at: 19, text: "It's been a long road." },
    { at: 28, text: "We're beyond excited." },
  ];
  const build = (pictures: unknown[] = []) => {
    const words = said.flatMap((s) => say(s.text, s.at));
    const parsed = parseEdl({
      version: "1.2.0",
      output: {
        format: "long",
        width: 1920,
        height: 1080,
        fps: FPS,
        video: { bitrateMbps: 16, preset: "veryfast", crf: 20 },
        audio: {},
      },
      sources: { s: { path: "s.mp4", durationS: 36, hasAudio: true } },
      video: [{ id: "main", clips: [{ id: "c1", source: "s", in: 0, out: 36, at: 0 }] }],
      captions: said.map((s, k) => ({
        id: `c${k}`,
        style: "subtitle-clean@1",
        fromFrame: s.at * FPS,
        toFrame: (s.at + 4) * FPS,
        words: say(s.text, s.at).map((w) => ({
          ...w,
          text: w.text.toUpperCase().replace(/[.,]/g, ""),
          source: "s",
          wordId: words.findIndex((x) => x.fromFrame === w.fromFrame),
        })),
      })),
      graphics: pictures,
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const tw = words.map((w) => ({
      text: w.text,
      start: w.fromFrame / FPS,
      end: w.toFrame / FPS,
      timing: "forced" as const,
    }));
    const analysis = {
      sources: {},
      transcripts: { s: { language: "en", model: "t", durationS: 36, words: tw } },
    };
    return { edl: parsed.edl, analysis };
  };

  it("fills what is longer than the limit, in turn full frame and beside the speaker", async () => {
    const long = await loadProfile("long");
    // 36 s of speech with four phrases: room for all of them.
    const profile = {
      ...long,
      graphics: { ...long.graphics, titles: { ...long.graphics.titles, maxPerMin: 8 } },
    };
    const { edl, analysis } = build();
    const out = graphicsPass.run(edl, { analysis, profile }).edl;
    const titles = out.graphics.filter((g) => g.type === "title");
    expect(titles.length).toBeGreaterThanOrEqual(3);
    expect(new Set(titles.map((g) => g.type === "title" && g.style))).toEqual(new Set(["full", "side"]));
    const points = [0, ...titles.flatMap((g) => [g.fromFrame, g.toFrame]), 36 * FPS];
    for (let k = 1; k < points.length; k++)
      expect((points[k] as number) - (points[k - 1] as number)).toBeLessThanOrEqual(8 * FPS);
    // Every word comes in while its title is on: the EDL is valid as it is.
    expect(parseEdl(out).ok).toBe(true);
    // Run again: rebuilt, not stacked.
    expect(graphicsPass.run(out, { analysis, profile }).edl.graphics).toEqual(out.graphics);
    const off = {
      ...profile,
      graphics: { ...profile.graphics, titles: { ...profile.graphics.titles, enabled: false } },
    };
    expect(graphicsPass.run(edl, { analysis, profile: off }).edl.graphics).toEqual([]);
  });

  it("sits on the side the speaker leaves free, and takes the frame when there is none", async () => {
    const long = await unthemed("long");
    const profile = {
      ...long,
      graphics: { ...long.graphics, titles: { ...long.graphics.titles, maxPerMin: 8 } },
    };
    const { edl, analysis } = build();
    const at = (x: number) => {
      const face = {
        x,
        y: 0.2,
        w: 0.2,
        h: 0.4,
        score: 0.9,
        rgb: [0.6, 0.4, 0.3] as [number, number, number],
      };
      const samples = Array.from({ length: 36 }, (_, t) => ({
        t,
        faces: [face],
        rgb: [0.5, 0.5, 0.5] as [number, number, number],
      }));
      const subjects = { s: { width: 1920, height: 1080, sampleFps: 1, samples } };
      const out = graphicsPass.run(edl, { analysis: { ...analysis, subjects }, profile }).edl.graphics;
      return out.flatMap((g) => (g.type === "title" && g.style === "side" ? [[g.x, g.enter]] : []));
    };
    expect(at(0.15)[0]).toEqual([0.76, "right"]);
    expect(at(0.65)[0]).toEqual([0.24, "left"]);
    expect(at(0.4)).toEqual([]);
  });

  it("leaves alone a stretch that already has its pictures", async () => {
    const profile = await loadProfile("long");
    const pictures = [4, 12, 21, 30].map((s, k) => ({
      id: `p${k}`,
      type: "pop",
      text: "WOW",
      fromFrame: s * FPS,
      toFrame: (s + 2) * FPS,
    }));
    const { edl, analysis } = build(pictures);
    const kinds = graphicsPass.run(edl, { analysis, profile }).edl.graphics.map((g) => g.type);
    expect(kinds).not.toContain("title");
  });
});

describe("titles of a Short", () => {
  const build = (said: { at: number; text: string }[], durationS: number, graphics: unknown[] = []) => {
    const words = said.flatMap((s) => say(s.text, s.at));
    const parsed = parseEdl({
      version: "1.2.0",
      output: {
        format: "short",
        width: 1080,
        height: 1920,
        fps: FPS,
        video: { bitrateMbps: 16, preset: "veryfast", crf: 20 },
        audio: {},
      },
      sources: { s: { path: "s.mp4", durationS, hasAudio: true } },
      video: [{ id: "main", clips: [{ id: "c1", source: "s", in: 0, out: durationS, at: 0 }] }],
      captions: words.map((w, k) => ({
        id: `c${k}`,
        style: "karaoke-pop@1",
        fromFrame: w.fromFrame,
        toFrame: w.toFrame,
        words: [{ ...w, text: w.text.toUpperCase().replace(/[.,]/g, ""), source: "s", wordId: k }],
      })),
      graphics,
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const tw = words.map((w) => ({
      text: w.text,
      start: w.fromFrame / FPS,
      end: w.toFrame / FPS,
      timing: "forced" as const,
    }));
    const transcripts = { s: { language: "fr", model: "t", durationS, words: tw } };
    return { edl: parsed.edl, analysis: { sources: {}, transcripts } };
  };

  it.each([
    ["without a theme", unthemed],
    ["with a theme", loadProfile],
  ])("opens on what is said, not on a picture of something said later, %s", async (_, load) => {
    const profile = await load("short");
    const { edl, analysis } = build(
      [
        { at: 1, text: "On voit les mêmes 20-25 personnes." },
        { at: 12, text: "C'était le téléphone satellite." },
      ],
      16,
    );
    const illustrations = [{ term: "téléphone satellite", file: "illustrations/01.jpg" }];
    const run = (words: typeof analysis, e: typeof edl) =>
      graphicsPass.run(e, { analysis: words, profile, illustrations }).edl.graphics;
    const got = run(analysis, edl).sort((a, b) => a.fromFrame - b.fromFrame);
    expect(got.map((g) => g.type)).toEqual(["title", "image"]);
    // The picture waits for its word.
    expect(got[1]?.fromFrame).toBeGreaterThan(12 * FPS);
    // Nothing worth a title in the first seconds: the picture opens, as before.
    const bare = build([{ at: 1, text: "On était là." }], 16);
    expect(run(bare.analysis, bare.edl).map((g) => [g.type, g.fromFrame])).toEqual([["image", 18]]);
  });

  it.each([
    ["without a theme", unthemed],
    ["with a theme", loadProfile],
  ])("shows the punch line, even right after a picture and in a short last stretch, %s", async (_, load) => {
    const profile = await load("short");
    const pop = { id: "p", type: "pop", text: "MATELAS", fromFrame: 60, toFrame: 126 };
    const { edl, analysis } = build([{ at: 4.1, text: "On l'a payé deux fois." }], 8, [pop]);
    const titles = graphicsPass
      .run(edl, { analysis, profile })
      .edl.graphics.filter((g) => g.type === "title");
    expect(titles.map((g) => g.why?.note)).toEqual(["On l'a payé 2 fois"]);
    // Said on the last words, it stays to the end.
    const last = build([{ at: 6.6, text: "On l'a payé deux fois." }], 8);
    const [t] = graphicsPass
      .run(last.edl, { analysis: last.analysis, profile })
      .edl.graphics.filter((g) => g.type === "title");
    expect(t?.toFrame).toBe(8 * FPS);
  });
});
