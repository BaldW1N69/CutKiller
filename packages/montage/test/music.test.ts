import type { BeatGrid, MusicSection } from "@cutkiller/core";
import { describe, expect, it } from "vitest";
import {
  cueSheet,
  DRIVING,
  driveOf,
  excerpt,
  excerptOnHit,
  frameOf,
  LEAD_S,
  SOFT,
  silentSheet,
} from "../src";

type Level = MusicSection["level"];

/** A song at a steady tempo; `parts`: level and length in beats. */
function song(bpm: number, parts: [Level, number][], firstBeat = 0): BeatGrid {
  const step = 60 / bpm;
  const count = parts.reduce((n, [, beats]) => n + beats, 0);
  const beats = Array.from({ length: count + 1 }, (_, i) => firstBeat + i * step);
  let at = 0;
  const sections = parts.map(([level, length], i): MusicSection => {
    const start = i === 0 ? 0 : (beats[at] as number);
    at += length;
    return { start, end: beats[at] as number, level, trend: "flat", loudnessDb: -20 };
  });
  return {
    tempoBpm: bpm,
    beats,
    durationS: beats[count] as number,
    downbeats: beats.filter((_, i) => i % 4 === 0),
    sections,
    steady: new Set(parts.map(([level]) => level)).size === 1,
  };
}
const o = { targetS: 20, minS: 8, maxS: 60 };

describe("extrait d'un morceau", () => {
  it("part d'un premier temps, finit sur un temps, à moins d'une mesure de la durée voulue", () => {
    for (const bpm of [72, 97, 120, 174]) {
      const grid = song(bpm, [
        ["calm", 48],
        ["strong", 64],
        ["calm", 48],
      ]);
      const range = excerpt(grid, o);
      if (!range) throw new Error("aucun extrait");
      expect(grid.downbeats).toContain(range.in);
      expect(grid.beats).toContain(range.out);
      expect(Math.abs(range.out - range.in - 20)).toBeLessThanOrEqual(240 / bpm);
      const drop = grid.sections?.[1]?.start as number;
      const place = (drop - range.in) / (range.out - range.in);
      expect(place).toBeGreaterThanOrEqual(0.3);
      expect(place).toBeLessThanOrEqual(0.75);
      expect(excerpt(grid, o)).toEqual(range);
    }
  });

  it("la plus grande explosion, même suivie de moins de changements", () => {
    const grid = song(120, [
      ["calm", 24],
      ["strong", 80],
      ["medium", 8],
      ["strong", 16],
      ["medium", 8],
      ["strong", 16],
      ["medium", 24],
    ]);
    const range = excerpt(grid, o);
    expect(range?.in).toBeLessThan(12);
    expect(range?.out).toBeGreaterThan(12);
  });

  it("un son court : la montée avant le premier temps suivi compte, une mesure part de l'explosion", () => {
    const whole = song(120, [
      ["calm", 13],
      ["strong", 40],
    ]);
    const { beats } = whole;
    const grid = { ...whole, lead: beats.slice(0, 17), beats: beats.slice(17), downbeats: beats.slice(18) };
    const range = excerpt(grid, o);
    expect(range?.in).toBe(0.5);
    const sheet = cueSheet(grid, range as { in: number; out: number }, 30);
    expect(sheet.beats.slice(0, 3)).toEqual([0, 15, 30]);
    expect(sheet.sections[0]).toEqual({ fromBeat: 0, toBeat: 12, level: "calm", trend: "flat" });
    expect(sheet.downbeats).toContain(12);
  });

  it("à choix égal, le plus tôt", () => {
    expect(excerpt(song(120, [["medium", 200]]), o)).toEqual({ in: 0, out: 20 });
  });

  it("quelques millisecondes de jeu ne font pas partir plus tard", () => {
    const grid = song(120, [["medium", 200]]);
    const beats = grid.beats.map((t, i) => (i === 40 ? t + 0.03 : t));
    expect(excerpt({ ...grid, beats }, o)?.in).toBe(0);
  });

  it("un morceau plus court que voulu : tout ce qui se coupe sur un temps", () => {
    expect(excerpt(song(120, [["medium", 24]]), o)).toEqual({ in: 0, out: 12 });
    const short = song(120, [["medium", 11]], 0.4);
    expect(excerpt({ ...short, durationS: 6 }, o)).toEqual({ in: 0, out: 6 });
  });

  it("sans temps : aucun", () => {
    expect(excerpt({ tempoBpm: 0, beats: [], durationS: 30 }, o)).toBeUndefined();
  });

  it("respecte le minimum et le maximum", () => {
    const range = excerpt(song(60, [["medium", 100]]), { targetS: 20, minS: 8, maxS: 18 });
    expect(range).toEqual({ in: 0, out: 18 });
  });
});

describe("driveOf", () => {
  const part = (start: number, end: number, level: Level, drums: number, bass: number, attacks: number) =>
    ({ start, end, level, trend: "flat", loudnessDb: -12, drums, bass, attacks }) as const;
  const song = (tempoBpm: number, ...sections: ReturnType<typeof part>[]) => ({
    tempoBpm,
    beats: [],
    durationS: 60,
    sections,
  });
  const all = { in: 0, out: 60 };

  it("batterie et basses en haut, cordes en bas, guitare folk entre les deux (mesures de vrais morceaux)", () => {
    expect(driveOf(song(136, part(0, 60, "medium", 0.94, 0.72, 4.2)), all)).toBeGreaterThan(0.85);
    expect(driveOf(song(140, part(0, 60, "strong", 0.16, 0.24, 1.9)), all)).toBeLessThan(SOFT);
    const folk = driveOf(song(117, part(0, 60, "medium", 0.42, 0.25, 3)), all) as number;
    expect(folk).toBeGreaterThan(SOFT);
    expect(folk).toBeLessThan(DRIVING);
  });

  it("ne juge que l'extrait gardé, et ses parties calmes seulement s'il n'y a qu'elles", () => {
    const grid = song(120, part(0, 30, "calm", 0, 0, 0), part(30, 60, "strong", 0.9, 0.8, 5));
    expect(driveOf(grid, all)).toBe(driveOf(grid, { in: 30, out: 60 }));
    expect(driveOf(grid, { in: 0, out: 20 })).toBeLessThan(SOFT);
    expect(driveOf({ ...grid, sections: [] }, all)).toBeUndefined();
  });
});

describe("grille des temps", () => {
  it("ne dérive pas : 60 s à 97 BPM et 29,97 images par seconde", () => {
    const fps = 30000 / 1001;
    const grid = song(97, [["medium", 97]], 0.21);
    const from = grid.beats[0] as number;
    const sheet = cueSheet(grid, { in: from, out: grid.beats.at(-1) as number }, fps);
    expect(sheet.beats[0]).toBe(0);
    expect(sheet.beats).toHaveLength(98);
    sheet.beats.forEach((f, i) => {
      expect(Math.abs(f - ((grid.beats[i] as number) - from) * fps)).toBeLessThanOrEqual(0.5);
    });
  });

  it("place les parties et les premiers temps de l'extrait", () => {
    const grid = song(120, [
      ["calm", 16],
      ["strong", 16],
      ["medium", 16],
    ]);
    const sheet = cueSheet(grid, { in: 4, out: 14 }, 30);
    expect(sheet.beats).toHaveLength(21);
    expect(sheet.beats.at(-1)).toBe(300);
    expect(sheet.downbeats).toEqual([0, 4, 8, 12, 16]);
    expect(sheet.sections).toEqual([
      { fromBeat: 0, toBeat: 8, level: "calm", trend: "flat" },
      { fromBeat: 8, toBeat: 20, level: "strong", trend: "flat" },
    ]);
    expect(sheet.steady).toBe(false);
  });

  it("une partie de moins de 4 temps dans l'extrait rejoint sa voisine", () => {
    const grid = song(120, [
      ["calm", 16],
      ["strong", 16],
      ["medium", 16],
    ]);
    const levels = (range: { in: number; out: number }) =>
      cueSheet(grid, range, 30).sections.map((p) => [p.fromBeat, p.toBeat, p.level]);
    expect(levels({ in: 7, out: 17 })).toEqual([[0, 20, "strong"]]);
    expect(levels({ in: 6, out: 18 })).toEqual([
      [0, 4, "calm"],
      [4, 20, "strong"],
      [20, 24, "medium"],
    ]);
  });

  it("morceau entier : le début et la fin comptent comme des temps, sans temps minuscule", () => {
    const grid = song(120, [["medium", 11]], 0.1);
    const sheet = cueSheet({ ...grid, durationS: 6 }, { in: 0, out: 6 }, 30);
    expect(sheet.beats[0]).toBe(0);
    expect(sheet.beats.at(-1)).toBe(180);
    sheet.beats.slice(1).forEach((f, i) => {
      expect(f - (sheet.beats[i] as number)).toBeGreaterThanOrEqual(7);
    });
    expect(sheet.sections).toHaveLength(1);
  });

  it("sans musique : un temps par demi-seconde, une partie calme", () => {
    const sheet = silentSheet(12, 30);
    expect(sheet.beats).toHaveLength(25);
    expect(sheet.beats.at(-1)).toBe(360);
    expect(sheet.sections).toEqual([{ fromBeat: 0, toBeat: 24, level: "calm", trend: "flat" }]);
    expect(sheet.steady).toBe(true);
  });

  it("image d'un temps et d'un demi-temps ; refuse le reste en le nommant", () => {
    const sheet = { ...silentSheet(4, 30), beats: [0, 14, 29, 45, 60] };
    expect(frameOf(sheet, 2)).toBe(29);
    expect(frameOf(sheet, 3.5)).toBe(53);
    for (const beat of [-1, 4.5, 1.25, Number.NaN])
      expect(() => frameOf(sheet, beat)).toThrow(`temps ${beat}`);
  });
});

describe("extrait dont la frappe tombe pendant le premier plan", () => {
  const grid = song(120, [
    ["calm", 40],
    ["strong", 60],
    ["calm", 60],
  ]);
  it("la frappe est l'entrée forte du morceau, l'attente ne dépasse pas ce que le plan montre", () => {
    const range = excerptOnHit(grid, { ...o, leadS: 10 });
    expect(range?.hit).toBeCloseTo(20);
    expect(20 - (range?.in as number)).toBeCloseTo(LEAD_S.ideal);
    expect(excerptOnHit(grid, { ...o, leadS: 2 })?.in).toBeCloseTo(18);
  });
  it("sans entrée forte : un premier temps ; sans temps : aucun", () => {
    const range = excerptOnHit(song(120, [["medium", 200]]), { ...o, leadS: 3 });
    expect((range?.hit as number) - (range?.in as number)).toBeGreaterThanOrEqual(LEAD_S.min);
    expect(range?.hit).toBeCloseTo(2);
    expect(excerptOnHit({ ...grid, beats: [], downbeats: [] }, { ...o, leadS: 3 })).toBeUndefined();
  });
});
