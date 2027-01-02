import type { Analysis, Face, ShotQuality, SourceProbe } from "@cutkiller/core";
import { describe, expect, it } from "vitest";
import { frameIn, type Moment, moments } from "../src";

type Sample = ShotQuality["samples"][number];
const FPS = 6;
const clip = (durationS: number, more: Partial<SourceProbe> = {}): SourceProbe => ({
  path: "/x.mp4",
  durationS,
  hasVideo: true,
  hasAudio: false,
  width: 1920,
  height: 1080,
  ...more,
});
const quality = (
  durationS: number,
  at: (t: number) => Partial<Sample> = () => ({}),
  cuts: number[] = [],
): ShotQuality => ({
  fps: FPS,
  cuts,
  samples: Array.from({ length: Math.round(durationS * FPS) }, (_, i) => ({
    t: i / FPS,
    sharp: 1,
    luma: 0.5,
    motion: 0,
    shake: 0,
    focus: [0.5, 0.5],
    ...at(i / FPS),
  })),
});
const face = (x: number, w = 0.1, y = 0.2, h = 0.3): Face => ({
  x,
  y,
  w,
  h,
  score: 0.9,
  rgb: [0.6, 0.5, 0.4],
});
const subjects = (durationS: number, at: (t: number) => Face[]) => ({
  width: 640,
  height: 360,
  sampleFps: 5,
  samples: Array.from({ length: Math.round(durationS * 5) }, (_, i) => ({
    t: i / 5,
    faces: at(i / 5),
    rgb: [0.5, 0.5, 0.5] as [number, number, number],
  })),
});
const one = (a: Analysis, minS = 0.5) => moments(a, { minS });
const of = (durationS: number, at?: (t: number) => Partial<Sample>, cuts?: number[]): Analysis => ({
  sources: { a: clip(durationS) },
  shots: { a: quality(durationS, at, cuts) },
});

describe("moments utilisables", () => {
  it("laisse de côté le flou, le noir, les secousses et les bords de la prise", () => {
    const bad: Partial<Sample>[] = [{ sharp: 0.4 }, { luma: 0.05 }, { shake: 0.3 }];
    for (const defect of bad) {
      const { usable } = one(of(6, (t) => (t >= 2 && t < 3 ? defect : {})));
      expect(usable.map((m) => [m.in, m.out].map((s) => Math.round(s * 100) / 100))).toEqual([
        [0.3, 2],
        [3, 5.7],
      ]);
    }
  });

  it("filmé de nuit : ce qui est sombre sert, le noir non ; un plan sombre parmi des plans de jour, non", () => {
    const lot = (...lumas: number[]): Analysis => ({
      sources: Object.fromEntries(lumas.map((_, i) => [`p${i}`, clip(4)])),
      shots: Object.fromEntries(lumas.map((luma, i) => [`p${i}`, quality(4, () => ({ luma }))])),
    });
    const left = (a: Analysis, night: boolean) =>
      moments(a, { minS: 0.5, night }).rejected.map((r) => r.source);
    expect(left(lot(0.05, 0.12, 0.01), true)).toEqual(["p2"]);
    expect(left(lot(0.05, 0.12, 0.01), false)).toEqual(["p0", "p2"]);
    expect(left(lot(0.05, 0.4, 0.5), true)).toEqual(["p0"]);
  });

  it("ne traverse jamais une coupe du fichier", () => {
    const { usable } = one(of(6, undefined, [2.6]));
    expect(usable).toHaveLength(2);
    expect(usable[0]?.out).toBeLessThan(2.6);
    expect(usable[1]?.in).toBeGreaterThan(2.6);
  });

  it("une longue prise donne plusieurs moments sans instant commun, une courte au plus un", () => {
    const { usable } = one(of(30));
    expect(usable.length).toBeGreaterThanOrEqual(4);
    usable.slice(1).forEach((m, i) => {
      expect(m.in).toBeGreaterThanOrEqual((usable[i] as Moment).out - 1e-9);
    });
    expect(one(of(1)).usable).toHaveLength(1);
    expect(new Set(usable.map((m) => m.id)).size).toBe(usable.length);
  });

  it("dit pourquoi un fichier ne sert pas", () => {
    const why = (at?: (t: number) => Partial<Sample>, s = 4) => one(of(s, at)).rejected[0]?.reason;
    expect(why(() => ({ sharp: 0.2 }))).toBe("blurry");
    expect(why(() => ({ luma: 0.02 }))).toBe("dark");
    expect(why(() => ({ shake: 0.4 }))).toBe("shaky");
    expect(why(undefined, 0.3)).toBe("too-short");
  });

  it("range par date de tournage si tous les fichiers en ont une, sinon dans l'ordre donné", () => {
    const files = (second?: string): Analysis => ({
      sources: {
        soir: clip(3, { createdAt: "2026-07-14T19:00:00.000Z" }),
        matin: clip(3, second ? { createdAt: second } : {}),
      },
    });
    const order = (a: Analysis) => [...one(a).usable].sort((m, n) => m.order - n.order).map((m) => m.source);
    expect(order(files("2026-07-14T07:00:00.000Z"))).toEqual(["matin", "soir"]);
    expect(order(files())).toEqual(["soir", "matin"]);
  });

  it("préfère un visage net et une bonne lumière ; reconnaît un gros plan", () => {
    const score = (a: Analysis) => one(a).usable[0] as Moment;
    const plain = score(of(3));
    const withFace = score({ ...of(3), subjects: { a: subjects(3, () => [face(0.4)]) } });
    const close = score({ ...of(3), subjects: { a: subjects(3, () => [face(0.3, 0.3, 0.1, 0.6)]) } });
    expect(withFace.score).toBeCloseTo(plain.score + 0.5);
    expect([plain.close, withFace.close, close.close]).toEqual([false, false, true]);
    expect(score(of(3, () => ({ luma: 0.12 }))).score).toBeLessThan(plain.score);
  });

  it("une photo sert, aussi longtemps qu'il faut", () => {
    const { usable } = one({ sources: { p: clip(0, { still: true }) }, shots: { p: quality(1 / FPS) } });
    expect(usable).toHaveLength(1);
    expect(usable[0]).toMatchObject({ still: true, in: 0 });
    expect(usable[0]?.out).toBeGreaterThanOrEqual(20);
  });
});

describe("cadrage dans une case", () => {
  const column = 1 / 3.375; // une colonne sur six en 16:9
  const at = (faces: (t: number) => Face[]) => {
    const a: Analysis = { ...of(4), subjects: { a: subjects(4, faces) } };
    const m = one(a).usable[0] as Moment;
    return { a, m };
  };
  /** Left and right edges of the crop, in fractions of the source. */
  const span = (middle: number, aspect: number) => {
    const w = aspect / (16 / 9);
    return [middle - w / 2, middle + w / 2] as const;
  };

  it("garde entier un visage sur le côté, avec un peu d'air", () => {
    const { a, m } = at(() => [face(0.1)]);
    const framed = frameIn(m, a, column, 2);
    if (!framed) throw new Error("refusé");
    const [left, right] = span(framed.centre, column);
    const w = right - left;
    expect(left).toBeLessThanOrEqual(0.1 - 0.05 * w + 1e-9);
    expect(right).toBeGreaterThanOrEqual(0.2 + 0.05 * w - 1e-9);
    expect(framed.fill).toBeCloseTo(0.1 / w);
  });

  it("deux visages éloignés : le plus grand entier, l'autre dehors ; les deux dès que ça tient", () => {
    const { a, m } = at(() => [face(0.1, 0.06), face(0.8, 0.1)]);
    const [left, right] = span(frameIn(m, a, column, 2)?.centre ?? 9, column);
    expect(left).toBeGreaterThan(0.16);
    expect(left).toBeLessThan(0.8);
    expect(right).toBeGreaterThan(0.9);
    const [from, to] = span(frameIn(m, a, 1.6, 2)?.centre ?? 9, 1.6);
    expect(from).toBeLessThan(0.1);
    expect(to).toBeGreaterThan(0.9);
  });

  it("refuse plutôt que de couper un visage : trop large, ou deux qui se touchent", () => {
    const wide = at(() => [face(0.4, 0.25)]);
    expect(frameIn(wide.m, wide.a, column, 2)).toBeUndefined();
    const together = at(() => [face(0.3, 0.12), face(0.4, 0.12)]);
    expect(frameIn(together.m, together.a, column, 2)).toBeUndefined();
  });

  it("suit un visage qui bouge : entier du début à la fin, sinon refusé", () => {
    const slow = at((t) => [face(0.3 + 0.01 * t, 0.08)]);
    const framed = frameIn(slow.m, slow.a, column, 2);
    const [left, right] = span(framed?.centre ?? 9, column);
    expect(left).toBeLessThan(0.3);
    expect(right).toBeGreaterThan(0.38 + 0.02);
    const fast = at((t) => [face(0.1 + 0.15 * t, 0.08)]);
    expect(frameIn(fast.m, fast.a, column, 2)).toBeUndefined();
    expect(frameIn(fast.m, fast.a, column, 0.2)).toBeDefined();
  });

  it("sans visage : ce qui attire l'œil, sans sortir de l'image ; sinon le centre", () => {
    const rocket = of(4, () => ({ focus: [0.25, 0.5] }));
    const m = one(rocket).usable[0] as Moment;
    const [left, right] = span(frameIn(m, rocket, column, 2)?.centre ?? 9, column);
    expect((left + right) / 2).toBeCloseTo(0.25);
    const edge = of(4, () => ({ focus: [0.01, 0.5] }));
    expect(span(frameIn(m, edge, column, 2)?.centre ?? 9, column)[0]).toBeCloseTo(0);
    const bare: Analysis = { sources: { a: clip(4) } };
    const b = one(bare).usable[0] as Moment;
    expect(b.close).toBe(false);
    expect(frameIn(b, bare, column, 2)).toEqual({ axis: "x", centre: 0.5, fill: 0 });
  });
});
