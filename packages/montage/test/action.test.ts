import {
  type Analysis,
  clipEnd,
  type PassContext,
  parseEdl,
  rampOffsets,
  type SubjectAt,
} from "@cutkiller/core";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { beforeAll, expect, it } from "vitest";
import {
  bestInstants,
  buildMontage,
  moments as findMoments,
  followKeys,
  followSpans,
  type Moment,
  pursued,
  type Storyboard,
} from "../src";
import { options, plan, sheetOf, shots } from "./helpers";

let tall: Omit<PassContext, "analysis">;
beforeAll(async () => {
  tall = { profile: await loadProfile("short"), presets: await PresetRegistry.load(), illustrations: [] };
});

const SONG = sheetOf([
  [8, "calm"],
  [32, "strong"],
]);
const { moments, analysis } = shots(32);
const { board, sheet } = plan(options(SONG, moments));

/** A subject that crosses the picture, in every file. */
const crossing = (width: (t: number) => number): Record<string, SubjectAt[]> =>
  Object.fromEntries(
    Object.keys(analysis.sources).map((id) => [
      id,
      Array.from({ length: 180 }, (_, k) => ({
        t: k / 6,
        x: 0.3 + 0.4 * ((k / 30) % 1),
        y: 0.5,
        w: width(k / 6),
        h: 0.3,
      })),
    ]),
  );

function build(b: Storyboard, follow?: Analysis["follow"]) {
  const a = { ...analysis, subjects: {}, ...(follow ? { follow } : {}) } as Analysis;
  const { edl } = buildMontage({ board: b, sheet, ctx: { ...tall, analysis: a }, edlDir: "/tmp" });
  return { edl, errors: parseEdl(edl).diagnostics.filter((d) => d.level === "error") };
}

it("sans le mode action, rien ne change : ni accélération, ni suivi, ni lumière à part", () => {
  const { edl } = build(
    board,
    crossing(() => 0.4),
  );
  const clips = edl.video.flatMap((t) => t.clips);
  expect(clips.every((c) => !c.ramp && (c.reframe?.keys.length ?? 0) <= 1)).toBe(true);
  expect(edl.meta.ownLight).toBeUndefined();
});

it("mode action : les coupes ne bougent pas, les plans accélèrent vers elles, le cadre suit", () => {
  const still = build(board).edl;
  const { edl, errors } = build(
    { ...board, action: true },
    crossing(() => 0.4),
  );
  expect(errors).toEqual([]);
  expect(edl.meta.ownLight).toBe(true);
  const cuts = (e: typeof edl) => e.video[0]?.clips.map((c) => [c.at, clipEnd(c, 30)]);
  expect(cuts(edl)).toEqual(cuts(still));
  const main = edl.video[0]?.clips ?? [];
  const ramped = main.filter((c) => c.ramp);
  expect(ramped.length).toBeGreaterThan(0);
  // The wait before the song hits stays calm.
  for (const c of ramped) expect(c.at).toBeGreaterThanOrEqual(sheet.beats[8] as number);
  expect(main.filter((c) => (c.reframe?.keys.length ?? 0) > 2).length).toBeGreaterThan(2);
});

it("vitesse variable : même durée, arrivée et départ rapides, ralenti au milieu", () => {
  const offsets = rampOffsets({ in: 0, out: 1.5, ramp: { enter: 2.6, hold: 0.5, leave: 2.6 } }, 30);
  const speed = offsets.slice(1).map((o, i) => (o - (offsets[i] as number)) * 30);
  expect(speed).toHaveLength(45);
  expect(speed[0]).toBeCloseTo(2.6);
  expect(speed[22]).toBeCloseTo(0.5, 1);
  expect(speed[44]).toBeGreaterThan(1.8);
  expect(rampOffsets({ in: 0, out: 1 }, 30).at(-1)).toBeCloseTo(1);
});

it("suivi : le centre du cadre est sur le sujet ; perdu trop longtemps, le cadre reste fixe", () => {
  const seen = Array.from({ length: 31 }, (_, k) => ({
    t: k / 6,
    x: 0.2 + 0.1 * (k / 6),
    y: 0.5,
    w: 0.3,
    h: 0.2,
  }));
  const clip = { source: "a", in: 1, out: 3, at: 60 };
  const keys = followKeys(clip, "x", seen, 30);
  expect(keys?.[0]).toMatchObject({ frame: 60 });
  expect(keys?.at(-1)?.frame).toBe(120);
  expect(keys?.[0]?.value).toBeCloseTo(0.3, 1);
  expect(keys?.at(-1)?.value).toBeCloseTo(0.5, 1);
  expect(
    followKeys(
      clip,
      "x",
      seen.filter((s) => s.t < 1.4),
      30,
    ),
  ).toBeUndefined();
  expect(followKeys(clip, "x", undefined, 30)).toBeUndefined();
});

it("chaque plan part de l'instant où son sujet est le plus grand, sans rien montrer deux fois", () => {
  const follow = crossing((t) => 0.2 + 0.1 * Math.min(t % 5, 4));
  const a = { ...analysis, follow } as Analysis;
  const moved = bestInstants(board, sheet, a, moments);
  const starts = (b: Storyboard) => b.steps.flatMap((s) => s.shots.map((x) => x.in));
  expect(starts(moved)).not.toEqual(starts(board));
  expect(build({ ...moved, action: true }, follow).errors).toEqual([]);
  // What is looked at covers what is shown.
  const spans = followSpans(moved, sheet, a, moments);
  for (const s of moved.steps.flatMap((x) => x.shots))
    expect(spans.get(s.source)?.some(([from, to]) => from <= s.in + 1e-3 && to >= s.in)).toBe(true);
});

it("un plan de course, secoué et sombre, sert dans un montage d'action et pas ailleurs", () => {
  const source = { path: "r.mp4", durationS: 4, hasVideo: true, hasAudio: false, width: 1920, height: 1080 };
  const samples = Array.from({ length: 24 }, (_, k) => ({
    t: k / 6,
    sharp: 0.4,
    luma: 0.06,
    motion: 0.8,
    shake: 0.4,
    focus: [0.5, 0.5] as [number, number],
  }));
  const race = {
    sources: { race: source },
    shots: { race: { fps: 6, cuts: [], samples } },
  } as unknown as Analysis;
  expect(findMoments(race, { minS: 0.6 }).usable).toEqual([]);
  expect(findMoments(race, { minS: 0.6, action: true }).usable).toHaveLength(1);
});

it("un passage sans sujet passe après ; celui qui en a un ne garde que l'instant où il est là", () => {
  const [a, b] = [moments[0], moments.find((m) => m.source !== moments[0]?.source)] as [Moment, Moment];
  const plain = [a, b].map((m) => ({ ...m, face: false, score: 1 }));
  const seen = Array.from({ length: 20 }, (_, k) => ({
    t: a.in + 0.5 + k / 2,
    x: 0.5,
    y: 0.5,
    w: 0.6,
    h: 0.3,
  }));
  const [car, smoke] = pursued(plain, { [a.source]: seen, [b.source]: [] }, 2);
  expect(car?.score).toBeCloseTo(1.6);
  expect(car?.in).toBeCloseTo(a.in + 0.25);
  expect(smoke?.score).toBeLessThan(1);
  const face = [{ ...b, face: true }];
  expect(pursued(face, { [b.source]: [] }, 2)).toEqual(face);
});
