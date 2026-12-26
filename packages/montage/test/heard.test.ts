import type { Feel, Heard, Moods } from "@cutkiller/core";
import { rng } from "@cutkiller/motion";
import { describe, expect, it } from "vitest";
import {
  type CueSheet,
  checkStoryboard,
  clash,
  dropOf,
  frameAt,
  type PlanOptions,
  placements,
  planStoryboard,
  shownWords,
  struckOn,
  suited,
} from "../src";
import { options, plan, randomCases, sheetOf, shots } from "./helpers";

const NEUTRAL: Moods = { dark: 0, sad: 0, dreamy: 0, calm: 0, happy: 0, epic: 0, intense: 0 };
const DARK: Moods = { ...NEUTRAL, dark: 0.7, epic: 0.2, sad: 0.1 };

const heard = (more: Partial<Heard>): Heard => ({
  in: 10,
  out: 40,
  hits: [],
  hushes: [],
  sung: [],
  mood: DARK,
  ...more,
});
const strokes = (times: number[], force = 0.9): Heard["hits"] =>
  times.map((t) => ({ t, kind: "kick", force }));
/** A kick on every beat of half a second, from `from` to `to` seconds. */
const steady = (from: number, to: number) =>
  strokes(Array.from({ length: Math.round((to - from) / 0.5) }, (_, i) => from + i * 0.5));

const listened = (sheet: CueSheet, h: Heard): CueSheet => ({ ...sheet, struck: struckOn(sheet, h, 10) });
const SONG = () =>
  sheetOf([
    [16, "calm"],
    [24, "strong"],
    [8, "calm", "down"],
  ]);
const ROLL = [16.5, 16.7, 16.9, 17.1, 17.3, 17.5, 17.7];

describe("ce qui est frappé", () => {
  it("un roulement se voit à sa vitesse, un battement régulier non", () => {
    const sheet = listened(
      SONG(),
      heard({ hits: [...steady(10, 16.5), ...strokes(ROLL), ...steady(18, 34)] }),
    );
    expect(sheet.struck?.fills).toHaveLength(1);
    expect(sheet.struck?.fills[0]?.[0]).toBeCloseTo(13, 1);
    expect(listened(SONG(), heard({ hits: steady(10, 34) })).struck?.fills).toEqual([]);
  });

  it("le roulement devient une rafale sur chaque coup, le plan le plus fort tombe sur l'explosion et tient", () => {
    const sheet = listened(
      SONG(),
      heard({ hits: [...steady(10, 16.5), ...strokes(ROLL), ...steady(18, 34)] }),
    );
    const { moments, analysis } = shots(30);
    const strong = moments.map((m, i) => ({ ...m, power: i === 17 ? 1 : 0 }));
    const { board } = plan(options(sheet, strong));
    expect(checkStoryboard(board, sheet, analysis)).toEqual([]);
    const burst = board.steps.find((s) => s.recipe === "burst");
    expect(burst).toMatchObject({ toBeat: 16 });
    // Every cut of the burst on a stroke, to the frame.
    const cuts = placements(board, sheet).filter((p) => board.steps[p.step] === burst);
    for (const { from } of cuts.slice(1))
      expect(Math.min(...ROLL.map((t) => Math.abs((t - 10) * 30 - from)))).toBeLessThanOrEqual(1);
    expect(cuts.length).toBeGreaterThanOrEqual(5);
    const landing = board.steps.find((s) => s.fromBeat === 16);
    expect(landing?.recipe).toBe("long");
    expect(landing?.shots[0]?.source).toBe("p17");
  });

  it("un silence fige l'image et rien ne coupe dedans", () => {
    const sheet = listened(
      sheetOf([
        [24, "calm"],
        [16, "medium"],
      ]),
      heard({ hits: steady(10, 30), hushes: [[17.0, 18.0]] }),
    );
    const { moments, analysis } = shots(30, 9);
    const { board } = plan(options(sheet, moments));
    expect(checkStoryboard(board, sheet, analysis)).toEqual([]);
    expect(board.steps.find((s) => s.recipe === "freeze")).toMatchObject({ fromBeat: 14, toBeat: 16 });
  });

  it("trop de trous pour être des silences : c'est le morceau qui respire", () => {
    const hushes = [12, 14, 16, 18, 20].map((t): [number, number] => [t, t + 0.3]);
    expect(listened(SONG(), heard({ hushes })).struck?.hushes).toEqual([]);
  });

  it("l'explosion est le retour de la batterie quand le niveau ne dit rien", () => {
    const flat = sheetOf([[40, "medium"]], 0.5, true);
    expect(dropOf(flat)).toBeUndefined();
    const sheet = listened(flat, heard({ hits: [...steady(10, 14), ...steady(18, 30)] }));
    expect(dropOf(sheet)).toBe(16);
  });

  it("écouté ou non, le déroulé reste valide et couvre toutes les images", () => {
    const rand = rng(11);
    let none = 0;
    for (const [n, { sheet, moments, analysis, where, wide }] of randomCases(500).entries()) {
      const total = (sheet.beats.at(-1) as number) / 30;
      const hits: Heard["hits"] = [];
      let quick = 0;
      for (let t = 10; t < 10 + total; t += quick > 0 ? 0.18 : 0.3 + rand() * 0.5) {
        quick = quick > 0 ? quick - 1 : rand() < 0.08 ? 6 : 0;
        hits.push({ t, kind: "snare", force: rand() });
      }
      const start = 10 + rand() * total;
      const struck = listened(sheet, heard({ hits, hushes: [[start, start + 0.2 + rand()]] }));
      const o: PlanOptions = options(struck, moments, { wide, variant: n % 2 });
      const made = planStoryboard(o);
      if (!made) {
        none++;
        continue;
      }
      expect(checkStoryboard(made.board, made.sheet, analysis), where).toEqual([]);
      const main = placements(made.board, made.sheet)
        .filter((p) => p.role === "main" || p.role === "hold")
        .sort((a, b) => a.from - b.from);
      let at = 0;
      for (const p of main) {
        expect(p.from, where).toBe(at);
        expect(p.to, where).toBeGreaterThan(p.from);
        at = p.to;
      }
      expect(at, where).toBe(made.sheet.beats.at(-1));
    }
    // One short clip cannot hold a whole edit; nothing else fails.
    expect(none).toBeLessThan(8);
  });
});

describe("ce que le morceau fait ressentir", () => {
  const { moments } = shots(12);
  const feel: Record<string, Feel[]> = Object.fromEntries(
    moments.map((m, i) => [
      m.source,
      [{ t: 1, mood: { ...NEUTRAL, dark: i < 6 ? 1.5 : -1, happy: i < 6 ? -1 : 1.5 } }],
    ]),
  );

  it("les plans qui vont avec passent devant ; un morceau sans ambiance n'en préfère aucun", () => {
    const rated = suited(moments, DARK, feel);
    expect(Math.min(...rated.slice(0, 6).map((m) => m.suits as number))).toBeGreaterThan(0.3);
    expect(Math.max(...rated.slice(6).map((m) => m.suits as number))).toBeLessThan(-0.3);
    const even = Object.fromEntries(Object.keys(NEUTRAL).map((k) => [k, 1 / 7])) as Moods;
    for (const m of suited(moments, even, feel)) expect(Math.abs(m.suits as number)).toBeLessThan(0.01);
  });

  it("prévient quand la plupart des plans vont à l'opposé, et seulement là", () => {
    expect(clash(moments.slice(6), DARK, feel)).toEqual({ song: "dark", shots: "happy" });
    expect(clash(moments, DARK, feel)).toBeUndefined();
  });

  it("un mot chanté rencontre le plan qui le montre", () => {
    const sheet = SONG();
    const seen = Object.fromEntries(
      moments.map((m, i): [string, Feel[]] => [
        m.source,
        [{ t: 1, mood: NEUTRAL, words: { ocean: i === 9 ? 0.27 : 0.15, message: 0.2 } }],
      ]),
    );
    const words = [
      { word: "ocean", start: 23.2 },
      { word: "message", start: 14 },
    ];
    const sung = shownWords(sheet, 10, words, seen);
    expect(sung.map((s) => [s.word, s.sources])).toEqual([["ocean", ["p9"]]]);
    const more = shots(30);
    const { board } = plan(options(sheet, more.moments, { sung }));
    const beat = sung[0]?.beat as number;
    const step = board.steps.find((s) => s.fromBeat <= beat && beat < s.toBeat);
    expect(step?.shots.map((s) => s.source)).toContain("p9");
  });
});

it("un refrain qui revient ramène ses lieux", () => {
  const { moments, analysis } = shots(24);
  // Every place was filmed twice.
  const twice = moments.map((m, i) => ({
    ...m,
    source: `p${i % 12}`,
    in: i < 12 ? 0.3 : 7,
    out: i < 12 ? 6.3 : 13,
  }));
  for (const s of Object.values(analysis.sources)) s.durationS = 14;
  const song = (like?: number): CueSheet => {
    const sheet = sheetOf([
      [8, "calm"],
      [16, "medium"],
      [8, "calm"],
      [16, "medium"],
      [8, "calm"],
    ]);
    if (like !== undefined) Object.assign(sheet.sections[3] as object, { like });
    return sheet;
  };
  const shared = (sheet: CueSheet) => {
    const { board } = plan(options(sheet, twice));
    const within = (a: number, b: number) =>
      new Set(
        board.steps
          .filter((s) => s.fromBeat >= a && s.fromBeat < b)
          .flatMap((s) => s.shots.map((x) => x.source)),
      );
    const [first, back] = [within(8, 24), within(32, 48)];
    return [...back].filter((x) => first.has(x)).length;
  };
  expect(shared(song(1))).toBeGreaterThan(shared(song()));
});

it("un instant entre deux temps tombe à sa place", () => {
  expect(frameAt({ beats: [0, 15, 45] }, 1.5)).toBe(30);
  expect(() => frameAt({ beats: [0, 15] }, 2)).toThrow();
});
