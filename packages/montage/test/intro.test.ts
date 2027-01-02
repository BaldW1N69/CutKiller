import type { Analysis } from "@cutkiller/core";
import { rng } from "@cutkiller/motion";
import { describe, expect, it } from "vitest";
import {
  alone,
  apartBy,
  type CueSheet,
  checkStoryboard,
  frameAt,
  type IntroOptions,
  placements,
  planFromStart,
  strokesOn,
} from "../src";
import { options, randomCases, sheetOf, shots } from "./helpers";

/** Forty beats before the song hits, then thirty-two. */
const SONG = sheetOf(
  [
    [40, "calm"],
    [32, "strong"],
  ],
  0.47,
);
/** From the eighth beat, phrases of five quick strokes and a longer one. */
const STROKES = Array.from({ length: 41 }, (_, i) => 8 + i * 0.77 + (i % 5 === 0 ? 0 : 0.1));
const lot = (count = 20, lengthS = 12) => {
  const { moments, analysis } = shots(count, lengthS);
  const take = { ...(moments[0] as (typeof moments)[number]), id: "take@0", source: "take", out: 20 };
  analysis.sources.take = { ...(analysis.sources.p0 as Analysis["sources"][string]), durationS: 20 };
  return { moments: [take, ...moments], analysis };
};
const intro = (more: Partial<IntroOptions> = {}, moments = lot().moments): IntroOptions => ({
  ...options(SONG, moments),
  open: { source: "take", in: 5, hit: 40 },
  strokes: STROKES,
  title: "Dernier métro",
  ...more,
});
const made = (o: IntroOptions) => {
  const planned = planFromStart(o);
  if (!planned) throw new Error("no storyboard");
  return planned;
};
const seconds = (sheet: CueSheet, beat: number) => frameAt(sheet, beat) / sheet.fps;

describe("planFromStart", () => {
  it("une image par coup, et la prise reprend où elle s'était arrêtée", () => {
    const { analysis } = lot();
    const { board, diagnostics } = made(intro());
    expect(diagnostics).toEqual([]);
    expect(checkStoryboard(board, SONG, analysis)).toEqual([]);
    const [opening, ...rest] = board.steps;
    const back = rest.find((s) => s.hit === 40);
    expect(opening).toMatchObject({ recipe: "opening", fromBeat: 0, title: true });
    const [first, again] = [opening?.shots[0]?.in as number, back?.shots[0]?.in as number];
    expect(first + seconds(SONG, opening?.toBeat as number)).toBeCloseTo(again, 1);
    // What the take shows lands on the hit.
    expect(again + seconds(SONG, 40) - seconds(SONG, back?.fromBeat as number)).toBeCloseTo(5, 1);
    const arrivals = board.steps.filter((s) => s.fromBeat < 40 && s.on).flatMap((s) => s.on ?? []);
    expect(arrivals.length).toBeGreaterThan(25);
    expect(arrivals.every((b) => STROKES.some((s) => Math.abs(s - b) < 1e-6))).toBe(true);
    expect(board.steps.filter((s) => s.recipe === "mosaic").map((s) => s.layout?.kind)).toEqual([
      "columns",
      "pile",
    ]);
  });

  it("quelqu'un seul à l'écran est multiplié, à d'autres instants que ses plans", () => {
    const people = { source: "p3", at: [9, 7, 5, 3, 1], runS: 2 };
    const { board } = made(intro({ people }));
    const step = board.steps.find((s) => s.recipe === "clones");
    expect(step?.shots.map((s) => s.in)).toEqual(people.at);
    expect(placements(board, SONG).filter((p) => board.steps[p.step] === step)).toHaveLength(1);
    const others = board.steps.filter((s) => s !== step).flatMap((s) => s.shots);
    expect(others.some((s) => s.source === "p3" && s.in >= 1 && s.in < 11)).toBe(false);
    expect(made(intro()).board.steps.some((s) => s.recipe === "clones")).toBe(false);
  });

  it("après la frappe : les bruits sourds, toute la batterie, puis un coup d'accélérateur qui ferme l'image", () => {
    // Two thuds and two snares a bar.
    const hits = Array.from({ length: 8 }, (_, bar) => 40 + 4 * bar).flatMap((b) => [
      { beat: b, kind: "kick" as const, force: 1 },
      { beat: b + 0.75, kind: "snare" as const, force: 1 },
      { beat: b + 2, kind: "kick" as const, force: 1 },
      { beat: b + 3, kind: "snare" as const, force: 1 },
    ]);
    const { moments, analysis } = lot(30);
    const sheet = { ...SONG, struck: { hits, fills: [], hushes: [] } };
    const { board } = made(intro({ sheet }, moments));
    expect(checkStoryboard(board, sheet, analysis)).toEqual([]);
    const cuts = (from: number) =>
      board.steps
        .flatMap((s) => s.on ?? [s.fromBeat])
        .filter((b) => b >= from && b < from + 4)
        .map((b) => b - from);
    expect(cuts(44)).toEqual([0, 0.75, 2, 3]);
    expect(cuts(48)).toEqual([0, 2]);
    expect(cuts(52)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]);
    const step = (from: number) => board.steps.find((s) => s.fromBeat === from);
    expect(step(44)).toMatchObject({ enter: "whip" });
    expect(step(52)?.recipe).toBe("close");
    // Out of the black, on a thud.
    expect(step(56)).toMatchObject({ punch: true });
    expect(cuts(60)).toEqual([0, 0.75, 2, 3]);
    // Never two slow bars in a row: a race again, then the last bar settles.
    expect(cuts(64)).toHaveLength(8);
    expect(step(64)).toMatchObject({ recipe: "burst", enter: "flash" });
    expect(cuts(68)).toEqual([0, 2]);
    const places = board.steps.filter((s) => s.fromBeat >= 42).flatMap((s) => s.shots.map((x) => x.source));
    expect(places.indexOf(places.at(-1) as string)).toBe(places.length - 1);
    expect(board.steps.at(-1)?.recipe).toBe("long");
  });

  it("sans coups, les temps portent l'intro ; sans plans, rien", () => {
    const { board } = made(intro({ strokes: [] }));
    const arrivals = board.steps.filter((s) => s.fromBeat < 39 && s.on).flatMap((s) => s.on ?? []);
    expect(arrivals.length).toBeGreaterThan(10);
    expect(arrivals.every(Number.isInteger)).toBe(true);
    expect(planFromStart(intro({}, lot(1, 2).moments))).toBeUndefined();
  });

  it("une prise trop courte pour l'attente laisse la place à des lieux", () => {
    const { analysis } = lot();
    const { board } = made(intro({ open: { source: "take", in: 2.4, hit: 40 } }));
    expect(checkStoryboard(board, SONG, analysis)).toEqual([]);
    expect(seconds(SONG, board.steps[0]?.toBeat as number)).toBeLessThan(2.4);
  });

  it("300 morceaux et lots au hasard : jamais un déroulé faux", () => {
    const rand = rng(5);
    let planned = 0;
    for (const { moments, analysis, sheet, where, wide } of randomCases(300)) {
      const last = sheet.beats.length - 1;
      const hit = Math.round(last * (0.3 + rand() * 0.4));
      const every = 0.3 + rand() * 1.5;
      const strokes = Array.from({ length: Math.floor(hit / every) }, (_, i) => i * every + rand() * 0.1);
      const open = { source: moments[0]?.source as string, in: 0.5 + rand() * 6, hit };
      const own = moments.find((m) => m.source !== open.source);
      const at = own ? [own.in + 0.1, own.in + 0.8, own.in + 1.5].filter((t) => t + 0.5 < own.out) : [];
      const people = own && at.length === 3 ? { source: own.source, at, runS: 0.5 } : undefined;
      const o = { ...options(sheet, moments, { wide }), open, strokes, ...(people ? { people } : {}) };
      const found = planFromStart(o);
      if (!found) continue;
      planned++;
      const file = analysis.sources[open.source];
      if (file) file.durationS = 60;
      const wrong = checkStoryboard(found.board, sheet, analysis).filter((d) => d.level === "error");
      expect(wrong, where).toEqual([]);
      expect(JSON.stringify(planFromStart(o)?.board), where).toBe(JSON.stringify(found.board));
    }
    expect(planned).toBeGreaterThan(100);
  });
});

describe("l'intro", () => {
  it("deux coups trop proches n'en font qu'un", () => {
    expect(apartBy([0, 0.1, 0.5, 0.6, 1.2], 0.05, 1.1, (a, b) => b - a >= 0.3)).toEqual([0.1, 0.5]);
  });
  it("les coups du morceau deviennent des temps de l'extrait", () => {
    const beats = strokesOn(SONG, [9, 10.47, 12, 400], 10);
    expect(beats).toEqual([expect.closeTo(1, 1), expect.closeTo(4.26, 1)]);
  });
  it("à multiplier : une personne seule, entière, devant une caméra stable", () => {
    const face = { x: 0.4, y: 0.3, w: 0.1, h: 0.2, score: 0.9 };
    const filmed = (faces: object[], shake = 0.01) => ({
      subjects: { samples: Array.from({ length: 21 }, (_, i) => ({ t: i * 0.5, faces })) },
      shots: { samples: Array.from({ length: 21 }, (_, i) => ({ t: i * 0.5, shake })) },
    });
    const people = (of: ReturnType<typeof filmed>) => {
      const analysis = { subjects: { p: of.subjects }, shots: { p: of.shots } } as unknown as Analysis;
      const moment = { ...(shots(1).moments[0] as object), source: "p", in: 0, out: 10 };
      return alone(analysis, [moment] as never, { runS: 2, band: 0.75 });
    };
    expect(people(filmed([face]))).toEqual([{ source: "p", at: [8, 7, 6, 5, 4], runS: 2 }]);
    expect(people(filmed([face, { ...face, x: 0.7 }]))).toEqual([]);
    expect(people(filmed([{ ...face, y: 0.1 }]))).toEqual([]);
    expect(people(filmed([face], 0.2))).toEqual([]);
  });
});
