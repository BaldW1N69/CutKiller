import type { BeatGrid, Feel, Heard, Moods } from "@cutkiller/core";
import { describe, expect, it } from "vitest";
import {
  type CueSheet,
  checkStoryboard,
  cueSheet,
  excerpt,
  frameAt,
  type Moment,
  placements,
  planStoryboard,
  struckOn,
  suited,
} from "../src";
import { options, plan, randomCases, sheetOf, shots } from "./helpers";

const NEUTRAL: Moods = { dark: 0, sad: 0, dreamy: 0, calm: 0, happy: 0, epic: 0, intense: 0 };
const DARK: Moods = { ...NEUTRAL, dark: 0.7, intense: 0.3 };
const O = { targetS: 20, minS: 8, maxS: 60 };

/** Quiet up to `at` seconds, then everything at once: 96 beats a minute, 34 s. */
function violent(at = 7.5): BeatGrid {
  const beats = Array.from({ length: 48 }, (_, i) => at + (i - 8) * 0.625).filter((t) => t >= 0 && t < 34);
  const part = { trend: "flat" as const, drums: 0.8, bass: 0.7, attacks: 5.3 };
  return {
    tempoBpm: 96,
    durationS: 34,
    beats: beats.filter((t) => t > at + 0.5),
    lead: beats.filter((t) => t <= at + 0.5),
    downbeats: beats.filter((t) => t > at + 0.5).filter((_, i) => i % 4 === 0),
    drops: [{ t: at, db: 13 }],
    sections: [
      { ...part, start: 0, end: at, level: "calm", loudnessDb: -30 },
      { ...part, start: at, end: 34, level: "strong", loudnessDb: -5 },
    ],
  };
}
const heard = (from: number, more: Partial<Heard> = {}): Heard => ({
  in: from,
  out: 34,
  hits: [],
  hushes: [],
  sung: [],
  mood: DARK,
  ...more,
});
function violentSheet(): CueSheet {
  const grid = violent();
  const range = excerpt(grid, O);
  if (!range) throw new Error("aucun extrait");
  return cueSheet(grid, range, 30, heard(range.in));
}
/** One shot in three is strong and bright, the others dark and quiet. */
function rated(moments: Moment[]): Moment[] {
  const feel = Object.fromEntries(
    moments.map((m, i): [string, Feel[]] => [
      m.source,
      [{ t: 1, mood: i % 3 ? { ...NEUTRAL, dark: 2 } : { ...NEUTRAL, intense: 4 } }],
    ]),
  );
  return suited(moments, DARK, feel);
}

describe("explosion d'un morceau", () => {
  it("l'extrait garde l'attente, et l'explosion tombe sur un temps", () => {
    const grid = violent();
    const range = excerpt(grid, O);
    expect(7.5 - (range?.in ?? 0)).toBeGreaterThanOrEqual(3);
    const sheet = violentSheet();
    expect(sheet.heavy).toBe(true);
    expect(sheet.beats[sheet.drop as number]).toBe(Math.round((7.5 - (range?.in as number)) * 30));
  });

  it("morceau violent : plans calmes et tenus, arrêt, puis un plan fort sur l'explosion et des images qui frappent", () => {
    const sheet = violentSheet();
    const { moments, analysis } = shots(26);
    const lot = rated(moments);
    const { board } = plan(options(sheet, lot));
    expect(checkStoryboard(board, sheet, analysis)).toEqual([]);
    const drop = sheet.drop as number;
    const power = (source?: string) => lot.find((m) => m.source === source)?.power ?? 0;
    const hit = board.steps.findIndex((s) => s.fromBeat === drop);
    expect(board.steps[hit - 1]?.recipe).toBe("freeze");
    expect(power(board.steps[hit]?.shots[0]?.source)).toBeGreaterThan(0.5);
    for (const s of board.steps.slice(0, hit)) expect(power(s.shots[0]?.source)).toBeLessThan(0.5);
    const after = placements(board, sheet).filter((p) => p.from >= (sheet.beats[drop] as number));
    expect(after.every((p) => p.role === "main")).toBe(true);
    for (const p of after.slice(0, -1)) expect(p.to - p.from).toBeLessThanOrEqual(1.8 * 30);
    // Strong shots come back rather than leave the place to weak ones.
    const shown = board.steps.slice(hit).flatMap((s) => s.shots.map((x) => power(x.source)));
    expect(shown.filter((p) => p > 0.5).length).toBeGreaterThan(shown.length / 3);
  });

  it("trop peu de plans pour frapper : un montage plus simple, pas un montage écourté", () => {
    const sheet = violentSheet();
    for (const count of [6, 8, 10, 14]) {
      const lot = shots(count).moments;
      const heavy = plan(options(sheet, rated(lot))).sheet.beats.length;
      const plain = plan(options({ ...sheet, heavy: undefined }, rated(lot))).sheet.beats.length;
      expect(heavy, `${count} plans`).toBeGreaterThanOrEqual(plain);
    }
  });
});

const LICK = [22.4, 22.7, 23.2, 23.5, 24, 24.5, 25];
const LAST = [44, 44.5, 45, 45.5, 46, 46.5, 47];
const phrased = (licks: number[][], beatS = 0.5): CueSheet => ({
  ...sheetOf(
    [
      [16, "calm"],
      [32, "strong"],
    ],
    beatS,
  ),
  drive: 0.7,
  struck: { hits: [], fills: [], hushes: [], licks },
});

describe("phrase rapide d'une guitare", () => {
  it("à la fin, une petite mosaïque se remplit sur le dernier plan", () => {
    const sheet = phrased([LAST], 0.36);
    const { moments, analysis } = shots(40);
    const { board } = plan(options(sheet, moments));
    expect(checkStoryboard(board, sheet, analysis)).toEqual([]);
    const [before, final] = board.steps.slice(-2);
    expect(before?.recipe).toBe("ending");
    expect(final).toMatchObject({ recipe: "mosaic", toBeat: 48 });
    expect(final?.shots.length).toBeLessThanOrEqual(4);
    expect(plan(options(phrased([], 0.36), moments)).board.steps.at(-1)?.recipe).toBe("ending");
  });

  it("sur un plan posé, les images suivent les notes ; avant l'explosion, rien ne bouge", () => {
    const { moments, analysis } = shots(40);
    const quiet = plan(options(phrased([]), moments)).board;
    const held = quiet.steps.find((s) => s.recipe === "long" && s.fromBeat >= 16);
    if (!held) throw new Error("aucun plan posé");
    const start = held.fromBeat + 2;
    const notes = LICK.map((b) => b - 22.4 + start).filter((b) => b < held.toBeat);
    const sheet = phrased([notes]);
    const { board } = plan(options(sheet, moments));
    expect(checkStoryboard(board, sheet, analysis)).toEqual([]);
    const burst = board.steps.find((s) => s.recipe === "burst" && s.fromBeat === start);
    const cuts = placements(board, sheet).filter((p) => board.steps[p.step] === burst);
    expect(cuts.length).toBeGreaterThanOrEqual(3);
    for (const c of cuts.slice(1)) expect(notes.map((n) => frameAt(sheet, n))).toContain(c.from);
    const early = plan(options(phrased([LICK.map((b) => b - 18)]), moments)).board;
    expect(early.steps.map((s) => [s.recipe, s.fromBeat])).toEqual(
      quiet.steps.map((s) => [s.recipe, s.fromBeat]),
    );
  });

  it("au hasard : toujours un montage juste", () => {
    for (const [n, { sheet, moments, analysis, where }] of randomCases(150).entries()) {
      const last = sheet.beats.length - 1;
      const licks = [0.35, 0.6, 0.9].map((at) =>
        [0, 0.6, 1.1, 1.7, 2.3, 2.8].map((b) => at * last + b).filter((b) => b < last - 0.2),
      );
      const drop = Math.round(last / 3);
      const o = {
        ...sheet,
        ...(n % 2 ? { drop, heavy: true } : {}),
        struck: { ...struckOn(sheet, heard(0), 0), licks: licks.filter((l) => l.length >= 4) },
      };
      const made = planStoryboard(options(o, rated(moments), { variant: n % 3 }));
      if (made) expect(checkStoryboard(made.board, made.sheet, analysis), where).toEqual([]);
    }
  });
});

describe("morceau violent sans ambiance nette", () => {
  const sheet = (mood: Moods, db: number) => {
    const grid = { ...violent(), drops: [{ t: 7.5, db }] };
    const range = excerpt(grid, O);
    if (!range) throw new Error("aucun extrait");
    return cueSheet(grid, range, 30, heard(range.in, { mood }));
  };
  const VAGUE: Moods = { ...NEUTRAL, calm: 0.25, intense: 0.21, happy: 0.2, sad: 0.19 };

  it("une grosse explosion suffit", () => expect(sheet(VAGUE, 12).heavy).toBe(true));
  it("l'attente prend les plans sombres et calmes", () => {
    const cues = sheet(VAGUE, 12);
    const moments = shots(16).moments.map((m, i) => ({
      ...m,
      luma: i % 2 ? 0.1 : 0.7,
      power: 0.2,
      suits: 0,
    }));
    const { board } = plan(options(cues, moments));
    const dark = new Set(moments.filter((m) => m.luma < 0.5).map((m) => m.source));
    const wait = board.steps.filter((s) => s.toBeat <= (cues.drop as number)).flatMap((s) => s.shots);
    expect(wait.length).toBeGreaterThan(1);
    expect(wait.every((s) => dark.has(s.source))).toBe(true);
  });
  it("une petite ne suffit pas", () => expect(sheet(VAGUE, 6).heavy).toBeUndefined());
  it("un morceau joyeux reste joyeux", () =>
    expect(sheet({ ...NEUTRAL, happy: 0.6 }, 12).heavy).toBeUndefined());
});
