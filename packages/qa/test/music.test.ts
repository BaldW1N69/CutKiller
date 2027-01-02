import { type Analysis, clipEnd, type Edl, type PassContext } from "@cutkiller/core";
import { buildMontage, frameIn, planPostcards, planStoryboard } from "@cutkiller/montage";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { beforeAll, describe, expect, it } from "vitest";
import { options, randomCases, sheetOf, shots } from "../../montage/test/helpers";
import {
  buildReport,
  checkCellFaces,
  checkDrop,
  checkMusicCues,
  checkNoRepeat,
  checkVariety,
  MUSIC_RULES,
  notEvaluated,
  pass,
  RULES,
  SPEECH_RULES,
} from "../src";
import { darkWindows } from "../src/checks/image";

let base: Omit<PassContext, "analysis">;
beforeAll(async () => {
  base = { profile: await loadProfile("long"), presets: await PresetRegistry.load(), illustrations: [] };
});

/** An edit of the planner and what it was made from, with the beats as the song has them. */
function edit(
  sheet: ReturnType<typeof sheetOf>,
  lot: ReturnType<typeof shots>,
  variant = 0,
  postcards = false,
) {
  const seconds = (sheet.beats.at(-1) as number) / 30;
  const analysis = {
    ...lot.analysis,
    sources: {
      ...lot.analysis.sources,
      song: { path: "song.mp3", durationS: 200, hasVideo: false, hasAudio: true },
    },
    beats: { song: { tempoBpm: 120, durationS: 200, beats: sheet.beats.map((f) => 10 + f / 30) } },
    // Two faces apart: both whole, or one of them out of the cell.
    subjects: Object.fromEntries(
      lot.moments
        .filter((m) => m.face)
        .map((m) => [
          m.source,
          { sampleFps: 2, samples: [0, 2, 4, 6].map((t) => ({ t, rgb: [0, 0, 0], faces: FACES })) },
        ]),
    ),
  } as unknown as Analysis;
  const o = options(sheet, lot.moments, {
    variant,
    music: { source: "song", in: 10, out: 10 + seconds },
    frame: (m, aspect, s) => frameIn(m, analysis, aspect, s),
  });
  const cards = postcards
    ? planPostcards({
        ...o,
        person: { source: "p1", in: 0.5 },
        title: "a | b",
        hit: sheet.beats.length - 7,
        skies: {
          land: { take: { source: "p3", in: 2 }, sky: { source: "p28", in: 0 } },
          people: { take: { source: "p1", in: 5 }, sky: { source: "p29", in: 0 } },
        },
      })
    : undefined;
  const made = postcards ? cards && { board: cards, sheet } : planStoryboard(o);
  if (!made) return undefined;
  const { edl } = buildMontage({ ...made, ctx: { ...base, analysis }, edlDir: "/tmp" });
  return { edl, analysis };
}
const FACES = [
  { x: 0.2, y: 0.3, w: 0.1, h: 0.2, score: 0.9, rgb: [0.6, 0.5, 0.4] },
  { x: 0.7, y: 0.3, w: 0.1, h: 0.2, score: 0.9, rgb: [0.6, 0.5, 0.4] },
];

const SONG = () =>
  sheetOf([
    [8, "calm"],
    [16, "medium", "up"],
    [20, "strong"],
  ]);
function example() {
  const made = edit(SONG(), shots(32));
  if (!made) throw new Error("aucun montage");
  return made;
}
const all = ({ edl, analysis }: { edl: Edl; analysis: Analysis }) => [
  checkMusicCues(edl, analysis),
  checkCellFaces(edl, analysis),
  checkNoRepeat(edl),
  checkVariety(edl),
];
const cell = (edl: Edl) =>
  edl.video.flatMap((t) => t.clips).find((c) => c.box) as Edl["video"][number]["clips"][number];

describe("règles du montage musical", () => {
  it("un montage de l'outil les passe toutes", () => {
    expect(all(example()).map((r) => [r.status, r.violations])).toEqual(Array(4).fill(["pass", []]));
  });

  it("200 montages au hasard : aucune fausse alerte", () => {
    let judged = 0;
    for (const [n, { sheet, where, ...lot }] of randomCases(200).entries()) {
      const made = edit(sheet, lot, n % 3);
      if (!made) continue;
      for (const r of all(made)) {
        expect(r.violations, `${where} ${r.ruleId}`).toEqual([]);
        if (r.status === "pass") judged++;
      }
    }
    expect(judged).toBeGreaterThan(400);
  });

  it("une case décalée de 3 images est vue", () => {
    const { edl, analysis } = example();
    cell(edl).at += 3;
    const r = checkMusicCues(edl, analysis);
    expect([r.status, r.violations[0]?.message]).toEqual(["fail", expect.stringContaining(cell(edl).id)]);
  });

  it("une coupe sur un coup de batterie est calée, même entre deux temps", () => {
    const { edl, analysis } = example();
    const c = cell(edl);
    c.at += 3;
    c.in += 3 / edl.output.fps;
    const song = edl.audio.flatMap((t) => t.clips).find((x) => x.source === "song");
    expect(checkMusicCues(edl, analysis).status).toBe("fail");
    const t = (song?.in ?? 0) + (c.at - (song?.at ?? 0)) / edl.output.fps;
    const heard = { song: { hits: [{ t, kind: "snare", force: 1 }] } } as unknown as Analysis["heard"];
    expect(checkMusicCues(edl, { ...analysis, ...(heard ? { heard } : {}) }).status).toBe("pass");
  });

  it("un visage coupé par sa case est vu ; hors de la case, il ne compte pas", () => {
    const { edl, analysis } = example();
    const c = edl.video
      .flatMap((t) => t.clips)
      .find((x) => x.box && x.reframe?.axis === "x" && analysis.subjects?.[x.source]);
    if (!c?.reframe) throw new Error("aucune case avec un visage");
    (c.reframe.keys[0] as { value: number }).value = 0.2;
    const width = ((c.box?.w ?? 1) * 1) / (c.box?.h ?? 1);
    // The edge of the cell in the middle of the face.
    (c.reframe.keys[0] as { value: number }).value = 0.25 + width / 2;
    expect(checkCellFaces(edl, analysis).status).toBe("fail");
  });

  it("un instant déjà montré est vu ; une image figée ou un plan qui arrive en glissant, non", () => {
    const { edl } = example();
    const [first, , third] = edl.video[0]?.clips ?? [];
    if (!first || !third) throw new Error("montage trop court");
    Object.assign(third, {
      source: first.source,
      in: first.in + 0.5,
      out: first.in + 0.5 + (third.out - third.in),
    });
    expect(checkNoRepeat(edl).status).toBe("fail");
    third.freeze = true;
    expect(checkNoRepeat(edl).status).toBe("pass");
  });

  it("deux mosaïques de même forme de suite sont vues, deux plans posés non", () => {
    const { edl } = example();
    const steps = new Set(edl.video[0]?.clips.map((c) => c.why?.note));
    expect(steps.size).toBeGreaterThan(3);
    const c = cell(edl);
    const mosaic = edl.video.flatMap((t) => t.clips.filter((x) => x.box && x.why?.note === c.why?.note));
    const later = Math.max(...mosaic.map((x) => clipEnd(x, 30)));
    edl.video.push({
      id: "again",
      clips: mosaic.map((x, i) => ({
        ...structuredClone(x),
        id: `again-${i}`,
        at: later - 1,
        why: { kind: "montage-mosaic", note: "again" },
      })),
    });
    expect(checkVariety(edl).status).toBe("fail");
  });

  it("sans musique ou sans mosaïque, rien à juger", () => {
    const { edl, analysis } = example();
    expect(checkMusicCues({ ...edl, audio: [] }, analysis).status).toBe("not-evaluated");
    expect(checkCellFaces({ ...edl, video: edl.video.slice(0, 1) }, analysis).status).toBe("not-evaluated");
  });

  it("les règles de parole ne comptent pas dans la note d'un montage musical", () => {
    const evaluated = RULES.filter((r) => !SPEECH_RULES.has(r.id)).map((r) => pass(r.id));
    const speech = [...SPEECH_RULES].map((id) => notEvaluated(id, ""));
    const meta = { video: "v.mp4", profile: "cinematic@1.0.0" };
    expect(buildReport(meta, [...evaluated, ...speech], { besides: SPEECH_RULES }).coverage).toBe(100);
    expect(buildReport(meta, [...evaluated, ...speech]).coverage).toBeLessThan(100);
    for (const id of [...SPEECH_RULES, ...MUSIC_RULES])
      expect(
        RULES.some((r) => r.id === id),
        id,
      ).toBe(true);
  });

  it("cartes postales : le noir des bandes est voulu, le plan caché dessous n'est pas une répétition", () => {
    const made = edit(sheetOf([[44, "strong"]], 0.48), shots(30, 9), 0, true);
    if (!made) throw new Error("aucun montage");
    for (const r of all(made)) expect(r.violations, r.ruleId).toEqual([]);
    const windows = darkWindows(made.edl, base.presets as PresetRegistry);
    const dark = (f: number) => windows.some(([a, b]) => f >= a && f < b);
    const name = made.edl.graphics.find((g) => g.type === "wordmark")?.fromFrame ?? 0;
    // From the bars that shut to those that open: all of it, and not the wall before.
    for (let f = name - 2; f < name + 57; f++) expect(dark(f), `${f}`).toBe(true);
    expect(dark(name - 20)).toBe(false);
  });

  it("le fondu au noir de fin est voulu", () => {
    const fading = sheetOf([
      [16, "medium"],
      [8, "calm", "down"],
    ]);
    const made = edit(fading, shots(32));
    if (!made) throw new Error("aucun montage");
    const last = made.edl.video[0]?.clips.at(-1);
    const end = last ? clipEnd(last, made.edl.output.fps) : 0;
    const windows = darkWindows(made.edl, base.presets as PresetRegistry);
    expect(windows.some(([a, b]) => a < end - 10 && b >= end)).toBe(true);
  });

  it("une explosion sans attente, sans image, ou suivie de plans mous est vue", () => {
    const { edl, analysis } = example();
    const song = edl.audio.flatMap((t) => t.clips).find((x) => x.source === "song");
    const cut = edl.video
      .flatMap((t) => t.clips)
      .filter((c) => c.at > 90 && !c.box && !c.freeze)
      .sort((a, b) => a.at - b.at)[0];
    if (!song || !cut) throw new Error("montage trop court");
    const at = (frame: number, more = {}) => {
      const t = song.in + (frame - song.at) / edl.output.fps;
      const grid = {
        ...analysis.beats?.song,
        drops: [{ t, db: 12 }],
        sections: [{ start: 0, end: 200, level: "strong", trend: "flat", loudnessDb: -5, attacks: 5 }],
      };
      return checkDrop(edl, { ...analysis, beats: { song: grid }, ...more } as unknown as Analysis);
    };
    expect(checkDrop(edl, analysis).status).toBe("not-evaluated");
    expect(at(cut.at).status).toBe("pass");
    expect(at(cut.at + 5).violations).toHaveLength(1);
    expect(at(10).violations.length).toBeGreaterThanOrEqual(1);
    // The song hits inside a take chosen for what it shows there: nothing to cut.
    const take = edl.video[0]?.clips.find((c) => c.at <= cut.at + 5 && c.at + 6 > cut.at) ?? cut;
    const why = take.why;
    take.why = { kind: "montage-reveal", note: "s01" };
    expect(at(cut.at + 5).status).toBe("pass");
    take.why = why;
    const heard = { song: { mood: { dark: 0.7, happy: 0.1, intense: 0.2 } } };
    expect(at(cut.at, { heard }).violations.length).toBeGreaterThan(0);
  });
});
