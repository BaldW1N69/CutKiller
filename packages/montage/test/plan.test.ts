import type { Analysis } from "@cutkiller/core";
import { rng } from "@cutkiller/motion";
import { describe, expect, it } from "vitest";
import {
  type CueSheet,
  checkStoryboard,
  frameOf,
  type Moment,
  type PlanOptions,
  placements,
  planStoryboard,
  type Storyboard,
} from "../src";

type Part = CueSheet["sections"][number];

function sheetOf(parts: [number, Part["level"], Part["trend"]?][], beatS = 0.5, steady = false): CueSheet {
  const sections: Part[] = [];
  let beat = 0;
  for (const [length, level, trend = "flat"] of parts) {
    sections.push({ fromBeat: beat, toBeat: beat + length, level, trend });
    beat += length;
  }
  const beats = Array.from({ length: beat + 1 }, (_, i) => Math.round(i * beatS * 30));
  return {
    beats,
    downbeats: beats.map((_, i) => i).filter((i) => i % 4 === 0 && i < beat),
    sections,
    steady,
    fps: 30,
  };
}

function shots(count: number, lengthS = 6): { moments: Moment[]; analysis: Analysis } {
  const moments = Array.from(
    { length: count },
    (_, i): Moment => ({
      id: `p${i}@0.3`,
      source: `p${i}`,
      still: false,
      in: 0.3,
      out: 0.3 + lengthS,
      score: 1 + ((i * 7) % 5) / 10,
      motion: ((i * 3) % 4) / 10,
      luma: 0.3 + ((i * 5) % 4) / 10,
      close: i % 3 === 0,
      order: i,
    }),
  );
  const sources = Object.fromEntries(
    moments.map((m) => [
      m.source,
      {
        path: `${m.source}.mp4`,
        durationS: lengthS + 0.6,
        hasVideo: true,
        hasAudio: false,
        width: 1920,
        height: 1080,
        fps: 30,
      },
    ]),
  );
  return { moments, analysis: { sources } as unknown as Analysis };
}

const options = (sheet: CueSheet, moments: Moment[], more: Partial<PlanOptions> = {}): PlanOptions => ({
  sheet,
  moments,
  wide: true,
  variant: 0,
  frame: () => ({ transform: { scale: 1, x: 0, y: 0 }, fill: 0 }),
  ...more,
});
const recipes = (b: Storyboard) => b.steps.map((s) => s.recipe);

function plan(o: PlanOptions) {
  const made = planStoryboard(o);
  if (!made) throw new Error("no storyboard");
  return made;
}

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

  it("mêmes fichiers : même déroulé ; une variante en donne un autre", () => {
    const { moments } = shots(30);
    const one = JSON.stringify(plan(options(SONG, moments)).board.steps);
    expect(JSON.stringify(plan(options(SONG, moments)).board.steps)).toBe(one);
    expect(JSON.stringify(plan(options(SONG, moments, { variant: 1 })).board.steps)).not.toBe(one);
  });

  it("300 morceaux et lots de plans au hasard : aucun trou, aucune répétition, aucune image manquante", () => {
    const rand = rng(7);
    const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)] as T;
    let none = 0;
    for (let n = 0; n < 300; n++) {
      const beatS = 0.32 + rand() * 0.7;
      const parts: Parameters<typeof sheetOf>[0] = [];
      let total = 0;
      while (total * beatS < 8 || (rand() < 0.75 && total * beatS < 45)) {
        const length = pick([4, 4, 8, 8, 12, 16, 5, 7]);
        parts.push([length, pick(["calm", "medium", "strong"]), pick(["up", "flat", "down"])]);
        total += length;
      }
      const sheet = sheetOf(parts, beatS, rand() < 0.2);
      const { moments, analysis } = shots(1 + Math.floor(rand() * 45), 1 + rand() * 8);
      const made = planStoryboard(options(sheet, moments, { wide: rand() < 0.5, variant: n }));
      if (!made) {
        none++;
        continue;
      }
      const where = `cas ${n} : ${JSON.stringify(parts)} ${beatS} ${moments.length}`;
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
