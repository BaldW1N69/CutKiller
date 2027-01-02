import { describe, expect, it } from "vitest";
import {
  checkStoryboard,
  frameOf,
  type PlanOptions,
  placements,
  planStoryboard,
  type Storyboard,
} from "../src";
import { options, plan, randomCases, sheetOf, shots } from "./helpers";

const recipes = (b: Storyboard) => b.steps.map((s) => s.recipe);

const SONG = sheetOf([
  [8, "calm"],
  [16, "medium", "up"],
  [16, "strong"],
  [8, "calm", "down"],
]);

describe("planStoryboard", () => {
  it("suit le morceau : ouverture, mosaïque dans la montée, rafale au temps fort, plan posé à la fin", () => {
    const { moments, analysis } = shots(30);
    const { board, sheet, diagnostics } = plan(options(SONG, moments));
    expect(diagnostics).toEqual([]);
    expect(checkStoryboard(board, sheet, analysis)).toEqual([]);
    expect(board.steps[0]).toMatchObject({ recipe: "opening", fromBeat: 0, toBeat: 8 });
    expect(board.steps.at(-1)?.recipe).toBe("ending");
    const burst = board.steps.find((s) => s.recipe === "burst");
    expect(burst).toMatchObject({ fromBeat: 24, every: 0.5 });
    expect(board.steps.some((s) => s.recipe === "mosaic" && s.toBeat <= 24)).toBe(true);
    // At the peak, two mosaics in a row, one over the other.
    const strong = board.steps.filter((s) => s.fromBeat >= 24 && s.toBeat <= 40 && s.recipe === "mosaic");
    expect(strong.every((s) => s.every === 0.5)).toBe(true);
    expect(strong.length).toBeGreaterThan(0);
  });

  it("gèle l'image juste avant le temps fort, une fois", () => {
    const { board } = plan(
      options(
        sheetOf([
          [16, "calm"],
          [16, "strong"],
          [8, "medium"],
        ]),
        shots(30).moments,
      ),
    );
    const freezes = board.steps.filter((s) => s.recipe === "freeze");
    expect(freezes).toHaveLength(1);
    expect(freezes[0]).toMatchObject({ fromBeat: 15, toBeat: 16 });
  });

  it("un morceau régulier alterne plans posés et mosaïques, une rafale au plus", () => {
    const { board } = plan(options(sheetOf([[40, "medium"]], 0.5, true), shots(40).moments));
    expect(recipes(board).filter((r) => r === "burst").length).toBeLessThanOrEqual(1);
    expect(recipes(board)).toContain("mosaic");
    expect(recipes(board)).toContain("long");
    expect(recipes(board)).not.toContain("freeze");
  });

  it("peu de plans : ni rafale ni mosaïque de 6, et c'est dit", () => {
    const { moments, analysis } = shots(4, 9);
    const { board, sheet, diagnostics } = plan(options(SONG, moments));
    expect(diagnostics.map((d) => d.code)).toEqual(["montage.few-shots"]);
    expect(recipes(board)).not.toContain("burst");
    expect(board.steps.every((s) => (s.layout?.count ?? 0) <= 4)).toBe(true);
    expect(checkStoryboard(board, sheet, analysis)).toEqual([]);
  });

  it("suit le caractère du morceau : posé sur des cordes, nerveux sur une batterie", () => {
    const { moments, analysis } = shots(45, 8);
    const at = (drive: number, steady = false) => {
      const song = steady
        ? sheetOf([[60, "medium"]], 0.5, true)
        : sheetOf([
            [8, "calm"],
            [16, "medium"],
            [36, "strong"],
          ]);
      const { board, sheet, diagnostics } = plan(options({ ...song, drive }, moments));
      expect(diagnostics).toEqual([]);
      expect(checkStoryboard(board, sheet, analysis)).toEqual([]);
      return board;
    };
    const cuts = (b: Storyboard) => b.steps.reduce((n, s) => n + s.shots.length, 0);
    const count = (b: Storyboard, r: string) => recipes(b).filter((x) => x === r).length;
    for (const steady of [false, true]) {
      const [strings, folk, drums] = [at(0.2, steady), at(0.5, steady), at(0.9, steady)];
      expect(cuts(strings)).toBeLessThan(cuts(folk));
      expect(cuts(folk)).toBeLessThan(cuts(drums));
      expect([count(strings, "burst"), count(strings, "freeze")]).toEqual([0, 0]);
      expect(count(strings, "mosaic")).toBeLessThanOrEqual(1);
      expect(strings.steps.filter((s) => s.enter === "fade").length).toBeGreaterThan(2);
      expect(folk.steps.every((s) => s.every === 1)).toBe(true);
      expect(drums.steps.some((s) => s.every === 0.5)).toBe(true);
      expect(drums.steps.some((s) => s.enter === "fade")).toBe(false);
    }
  });

  it("mêmes fichiers : même déroulé ; une variante en donne un autre", () => {
    const { moments } = shots(30);
    const one = JSON.stringify(plan(options(SONG, moments)).board.steps);
    expect(JSON.stringify(plan(options(SONG, moments)).board.steps)).toBe(one);
    const variants = [1, 2, 3].map((variant) =>
      JSON.stringify(plan(options(SONG, moments, { variant })).board.steps),
    );
    expect(new Set([one, ...variants]).size).toBe(4);
  });

  /** Faces do not hold in every cell. */
  const picky: PlanOptions["frame"] = (m, aspect) =>
    (m.order * 7 + Math.round(aspect * 10)) % 5 === 0
      ? undefined
      : { axis: "x", centre: 0.5, fill: (m.order % 4) / 8 };

  it("1400 morceaux et lots de plans au hasard : aucun trou, aucune répétition, aucune image manquante", () => {
    let none = 0;
    for (const [n, { sheet, moments, analysis, where, wide }] of randomCases(1400).entries()) {
      const made = planStoryboard(options(sheet, moments, { wide, variant: n % 3, frame: picky }));
      if (!made) {
        none++;
        continue;
      }
      expect(checkStoryboard(made.board, made.sheet, analysis), where).toEqual([]);
      const { steps } = made.board;
      expect(steps.filter((s) => s.recipe === "freeze").length, where).toBeLessThanOrEqual(1);
      for (const s of steps) {
        const seconds = (frameOf(made.sheet, s.toBeat) - frameOf(made.sheet, s.fromBeat)) / 30;
        if (s.recipe === "burst") expect(seconds, where).toBeLessThanOrEqual(2.04);
      }
      // The picture never stops: the main track covers every frame, once.
      const main = placements(made.board, made.sheet)
        .filter((p) => p.role === "main" || p.role === "hold")
        .sort((a, b) => a.from - b.from);
      let at = 0;
      for (const p of main) {
        expect(p.from, where).toBe(at);
        at = p.to;
      }
      expect(at, where).toBe(made.sheet.beats.at(-1));
    }
    // One short clip cannot hold a whole edit; nothing else fails.
    expect(none).toBeLessThan(15);
  });
});

describe("checkStoryboard", () => {
  const { moments, analysis } = shots(30);
  const { board, sheet } = plan(options(SONG, moments));
  const changed = (edit: (b: Storyboard) => void) => {
    const copy = structuredClone(board);
    edit(copy);
    return checkStoryboard(copy, sheet, analysis);
  };
  const first = (b: Storyboard) => b.steps[0] as Storyboard["steps"][number];

  it("nomme l'étape fautive : plan inconnu, hors du fichier, temps qui se chevauchent", () => {
    const unknown = changed((b) => {
      first(b).shots = [{ source: "nope", in: 0 }];
    });
    expect(unknown[0]).toMatchObject({ code: "montage.source", path: "steps.s01" });
    const beyond = changed((b) => {
      first(b).shots = [{ source: "p3", in: 5.5 }];
    });
    expect(beyond.map((d) => d.code)).toContain("montage.range");
    const overlap = changed((b) => {
      first(b).toBeat += 1;
    });
    expect(overlap[0]).toMatchObject({ code: "montage.beat", path: "steps.s02" });
  });

  it("refuse un instant montré deux fois", () => {
    const twice = changed((b) => {
      const last = b.steps.at(-1);
      if (last) last.shots = [...first(b).shots];
    });
    expect(twice.map((d) => d.code)).toContain("montage.repeat");
  });
});

describe("un plan qui ouvre", () => {
  const { moments, analysis } = shots(30);
  const open = { source: "p4", in: 4, hit: 7 };
  const { board, sheet } = plan(options(SONG, moments, { open }));

  it("une seule prise, sa révélation sur la frappe, puis des images qui passent", () => {
    const [first, second] = board.steps;
    expect(first).toMatchObject({ recipe: "opening", fromBeat: 0, hit: 7 });
    expect(first?.shots).toHaveLength(1);
    expect(first?.shots[0]?.source).toBe("p4");
    expect((first?.shots[0]?.in as number) + 7 * 0.5).toBeCloseTo(4);
    expect(first?.toBeat).toBeGreaterThan(7);
    expect(second?.recipe).toBe("burst");
    expect(checkStoryboard(board, sheet, analysis)).toEqual([]);
  });
  it("tous les lieux passent avant qu'un seul revienne", () => {
    const seen = board.steps.flatMap((s) => s.shots.map((x) => x.source));
    expect(new Set(seen).size).toBe(Math.min(seen.length, 30));
    // Places that go badly with the song are places all the same.
    const lot = shots(14, 20);
    const mood = lot.moments.map((m, i) => ({ ...m, suits: i < 7 ? 0.8 : -0.8 }));
    const all = plan(options(SONG, mood, { open })).board.steps.flatMap((s) => s.shots.map((x) => x.source));
    expect(new Set(all).size).toBe(Math.min(all.length, 14));
  });
  it("ce plan ne revient pas", () =>
    expect(board.steps.slice(1).flatMap((s) => s.shots.map((x) => x.source))).not.toContain("p4"));
  it("sans lui, le même déroulé qu'avant", () =>
    expect(plan(options(SONG, moments)).board.steps[0]?.hit).toBeUndefined());
});
