import {
  type Analysis,
  type Box,
  clipEnd,
  type Edl,
  type Face,
  type PassContext,
  parseEdl,
} from "@cutkiller/core";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { beforeAll, describe, expect, it } from "vitest";
import {
  buildMontage,
  type CueSheet,
  checkStoryboard,
  planPostcards,
  planStoryboard,
  SLIDE_FRAMES,
  type Storyboard,
  titleLines,
} from "../src";
import { options, plan, randomCases, sheetOf, shots } from "./helpers";

let wide: Omit<PassContext, "analysis">;
let tall: Omit<PassContext, "analysis">;
beforeAll(async () => {
  const presets = await PresetRegistry.load();
  wide = { profile: await loadProfile("long"), presets, illustrations: [] };
  tall = { profile: await loadProfile("short"), presets, illustrations: [] };
});

function build(board: Storyboard, sheet: CueSheet, analysis: Analysis, base = wide, keepSound = false) {
  const song = { path: "song.mp3", durationS: 200, hasVideo: false, hasAudio: true };
  const ctx = { ...base, analysis: { ...analysis, sources: { ...analysis.sources, song } } as Analysis };
  const music = { source: "song", in: 10, out: 10 + (sheet.beats.at(-1) as number) / 30 };
  const made = buildMontage({ board: { ...board, music }, sheet, ctx, edlDir: "/tmp", keepSound });
  const parsed = parseEdl(made.edl);
  return { ...made, errors: parsed.diagnostics.filter((d) => d.level === "error") };
}
const track = (edl: Edl, id: string) => edl.video.find((t) => t.id === id)?.clips ?? [];

const SONG = sheetOf([
  [8, "calm"],
  [16, "medium", "up"],
  [20, "strong"],
]);

describe("buildMontage", () => {
  it("piste principale continue, cases sur leur temps, recouvrement qui finit sur le temps", () => {
    const { moments, analysis } = shots(32);
    const { board, sheet } = plan(options(SONG, moments));
    const { edl, errors, diagnostics } = build(board, sheet, analysis);
    expect(errors).toEqual([]);
    expect(diagnostics).toEqual([]);
    expect(edl.meta.kind).toBe("music-montage");
    const main = track(edl, "main");
    main.forEach((c, i) => {
      expect(c.at).toBe(i === 0 ? 0 : clipEnd(main[i - 1] as typeof c, 30));
    });
    const mosaic = board.steps.find((s) => s.recipe === "mosaic");
    mosaic?.shots.forEach((shot, i) => {
      const cell = track(edl, `cell-${i + 1}`)[0];
      expect(cell).toMatchObject({ source: shot.source, at: sheet.beats[mosaic.fromBeat + i] });
      expect(cell?.box).toBeDefined();
    });
    // The shot that slides in goes on where it was: next picture of the same file.
    const cover = track(edl, "cover")[0];
    const landed = main.find((c) => c.at === clipEnd(cover as NonNullable<typeof cover>, 30));
    expect(landed?.source).toBe(cover?.source);
    expect(landed?.in).toBeCloseTo((cover?.in ?? 0) + SLIDE_FRAMES / 30);
    expect(sheet.beats).toContain(landed?.at);
  });

  it("300 déroulés au hasard : chacun donne un montage valide, toutes ses coupes sur la grille", () => {
    for (const [n, { sheet, moments, analysis, where, wide: across }] of randomCases(300).entries()) {
      const made = planStoryboard(options(sheet, moments, { wide: across, variant: n % 3, title: "A | B" }));
      if (!made) continue;
      const { edl, errors } = build(made.board, made.sheet, analysis, across ? wide : tall, n % 3 === 0);
      expect(errors, where).toEqual([]);
      const grid = new Set(
        made.sheet.beats.flatMap((b, i) => [b, Math.round((b + (made.sheet.beats[i + 1] ?? b)) / 2)]),
      );
      const off = edl.video.flatMap((t) =>
        t.clips.map((c) => (t.id === "cover" ? clipEnd(c, 30) : c.at)).filter((at) => !grid.has(at)),
      );
      expect(off, where).toEqual([]);
    }
  });

  it("titre : dans la zone sûre, sur une ou deux lignes ; trop long : erreur ; absent : aucun texte", () => {
    const { moments, analysis } = shots(32);
    const { board, sheet } = plan(options(SONG, moments));
    expect(build(board, sheet, analysis).edl.graphics).toEqual([]);
    const titled = build({ ...board, title: "Lisbonne | juin 2026" }, sheet, analysis).edl.graphics[0];
    expect(titled).toMatchObject({ type: "motion", fromFrame: 0, content: { model: "headline" } });
    const long = build({ ...board, title: "x".repeat(41) }, sheet, analysis);
    expect(long.diagnostics).toMatchObject([{ level: "error", code: "montage.title" }]);
    expect(titleLines("a | b | c")).toBeUndefined();
  });

  it("titre : jamais par-dessus une mosaïque quand l'ouverture suffit à le lire", () => {
    const { moments, analysis } = shots(32);
    const { sheet } = plan(options(SONG, moments));
    const at = (i: number) => ({ source: moments[i]?.source as string, in: moments[i]?.in as number });
    const board = {
      version: 1 as const,
      variant: 0,
      title: "Lisbonne",
      steps: [
        { id: "a", recipe: "opening" as const, fromBeat: 0, toBeat: 6, shots: [at(0)], every: 1 as const },
        {
          ...{ id: "b", recipe: "mosaic" as const, fromBeat: 6, toBeat: 12, every: 1 as const },
          ...{ shots: [1, 2, 3, 4].map(at), layout: { kind: "columns" as const, count: 4 as const } },
        },
        { id: "c", recipe: "ending" as const, fromBeat: 12, toBeat: 16, shots: [at(5)], every: 1 as const },
      ].map((step) => ({ ...step, enter: "cut" as const })),
    };
    expect(build(board, sheet, analysis).edl.graphics[0]?.toFrame).toBe(sheet.beats[6]);
  });

  it("gel : l'image tenue est la dernière du plan d'avant, à la même taille", () => {
    const song = sheetOf([
      [16, "calm"],
      [16, "strong"],
      [8, "medium"],
    ]);
    const { moments, analysis } = shots(32);
    const { board, sheet } = plan(options(song, moments));
    const { edl } = build(board, sheet, analysis);
    const main = track(edl, "main");
    const i = main.findIndex((c) => c.why?.kind === "montage-freeze");
    const [before, held] = [main[i - 1], main[i]];
    expect(held?.freeze).toBe(true);
    expect(held?.source).toBe(before?.source);
    expect(held?.in).toBeCloseTo((before?.out ?? 0) - 1 / 30, 2);
    const size = (id?: string) => edl.keyframes.find((k) => k.target === `${id}.scale`)?.keys.at(-1)?.value;
    expect(size(held?.id)).toBe(size(before?.id));
  });

  it("fin : fondu quand le morceau s'éteint, coupe nette sinon ; son des plans coupé sauf demande", () => {
    const { moments, analysis } = shots(32);
    for (const source of Object.values(analysis.sources)) source.hasAudio = true;
    const fade = sheetOf([
      [16, "strong"],
      [16, "calm", "down"],
    ]);
    const soft = plan(options(fade, moments));
    const faded = build(soft.board, soft.sheet, analysis).edl;
    expect(faded.keyframes.some((k) => k.target.endsWith(".opacity"))).toBe(true);
    const { board, sheet } = plan(options(SONG, moments));
    const { edl } = build(board, sheet, analysis);
    expect(edl.keyframes.some((k) => k.target.endsWith(".opacity"))).toBe(false);
    expect(edl.sources.p0?.hasAudio).toBe(false);
    const kept = build(board, sheet, analysis, wide, true).edl;
    expect(kept.sources.p0?.hasAudio).toBe(true);
    expect(track(kept, "main")[0]?.gainDb).toBe(-20);
  });

  it("deux fois la même demande : le même montage", () => {
    const { moments, analysis } = shots(32);
    const { board, sheet } = plan(options(SONG, moments));
    expect(checkStoryboard(board, sheet, analysis)).toEqual([]);
    expect(build(board, sheet, analysis).edl).toEqual(build(board, sheet, analysis).edl);
  });
});

describe("titre d'une ouverture frappée", () => {
  const { moments, analysis } = shots(30);
  const open = { source: "p4", in: 4, hit: 7 };
  const { board, sheet } = plan(options(SONG, moments, { open }));
  const seen = (faces: Face[]) => {
    const samples = Array.from({ length: 31 }, (_, i) => ({ t: i / 5, faces }));
    const subjects = Object.fromEntries(moments.map((m) => [m.source, { sampleFps: 5, samples }]));
    return { ...analysis, subjects } as unknown as Analysis;
  };
  const made = (title: string, base = wide, faces: Face[] = []) =>
    build({ ...board, title }, sheet, seen(faces), base).edl.graphics;

  it("la lumière des plans y est rapprochée davantage, seulement là", () => {
    expect(build(board, sheet, analysis).edl.meta.evenLight).toBe(true);
    const { open: _, ...plain } = board;
    expect(build(plain, sheet, analysis).edl.meta.evenLight).toBeUndefined();
  });

  it("trois blocs dans trois endroits, l'un après l'autre, tous partis sur la frappe", () => {
    for (const base of [wide, tall]) {
      const graphics = made("ma ville | une nuit de décembre | 2026", base);
      expect(graphics).toHaveLength(3);
      expect(graphics.map((g) => g.toFrame)).toEqual([105, 105, 105]);
      const starts = graphics.map((g) => g.fromFrame);
      expect(starts).toEqual([...new Set(starts)].sort((a, b) => a - b));
      const boxes = graphics.map((g) => (g as unknown as { box: Box }).box);
      for (const [i, a] of boxes.entries()) {
        expect(a.x >= 0 && a.y >= 0 && a.x + a.w <= 1 && a.y + a.h <= 1).toBe(true);
        for (const b of boxes.slice(i + 1))
          expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
      }
    }
  });
  it("un visage sur un bloc : le titre va ailleurs, d'un seul tenant", () => {
    const face = { x: 0.1, y: 0.1, w: 0.2, h: 0.3, score: 0.9 } as Face;
    const graphics = made("ma ville | la nuit", wide, [face]);
    expect(graphics.length).toBe(1);
  });
});

describe("effets d'un montage parti du début du morceau", () => {
  const sheet = sheetOf([[24, "strong"]]);
  const { moments, analysis } = shots(12, 9);
  const shot = (i: number, at = 1) => ({ source: moments[i]?.source as string, in: at });
  const board: Storyboard = {
    version: 1,
    variant: 0,
    title: "Dernier métro",
    open: { ...shot(0), fromStart: true },
    steps: [
      { id: "s1", recipe: "opening", fromBeat: 0, toBeat: 4, shots: [shot(0)], every: 1, enter: "cut" },
      {
        id: "s2",
        recipe: "mosaic",
        fromBeat: 4,
        toBeat: 8,
        shots: [shot(1), shot(2), shot(3)],
        every: 1,
        on: [4, 5.25, 6],
        enter: "cut",
        layout: { kind: "pile", count: 3 },
      },
      {
        id: "s3",
        recipe: "burst",
        fromBeat: 8,
        toBeat: 12,
        shots: [shot(4), { ...shot(5), tight: true }],
        every: 1,
        on: [8, 10],
        enter: "whip",
        punch: true,
      },
      {
        id: "s4",
        recipe: "close",
        fromBeat: 12,
        toBeat: 16,
        shots: [shot(6), shot(7), shot(8), shot(9)],
        every: 1,
        on: [12, 13, 14, 15],
        enter: "cut",
      },
      { id: "s5", recipe: "ending", fromBeat: 16, toBeat: 24, shots: [shot(10)], every: 1, enter: "cut" },
    ],
  };

  it("images empilées sur le plan d'avant, bandes qui se ferment jusqu'au noir, lettres qui changent", () => {
    expect(checkStoryboard(board, sheet, analysis)).toEqual([]);
    const { edl, errors } = build(board, sheet, analysis);
    expect(errors).toEqual([]);
    const main = track(edl, "main");
    // The opening goes on behind the pile, to its end.
    expect(clipEnd(main[0] as never, 30)).toBe(sheet.beats[8]);
    expect([1, 2, 3].map((n) => track(edl, `cell-${n}`)[0]?.at)).toEqual([
      sheet.beats[4],
      79,
      sheet.beats[6],
    ]);
    const heights = main.filter((c) => c.id.startsWith("s4")).map((c) => c.box?.h ?? 1);
    expect(heights[1]).toBeLessThan(heights[0] as number);
    expect(heights[2]).toBeLessThan(heights[1] as number);
    expect(edl.keyframes.find((k) => k.target === "s4-4.opacity")?.keys.every((k) => k.value === 0)).toBe(
      true,
    );
    const words = edl.graphics.find((g) => g.id === "letters-s4");
    expect(words).toMatchObject({ fromFrame: sheet.beats[12], toFrame: sheet.beats[15] });
    const letters = words?.type === "motion" ? (words.letters ?? []) : [];
    expect(new Set(letters.map((l) => l.in)).size).toBe(3);
  });

  it("le choc de zoom retombe aussitôt, jamais sur un plan déjà serré ; le balayage est sur la coupe", () => {
    const { edl } = build(board, sheet, analysis);
    const punched = edl.keyframes.filter((k) => k.why?.kind === "montage-punch").map((k) => k.target);
    expect(punched).toEqual(["s3-1.scale"]);
    expect(edl.transitions).toMatchObject([{ atFrame: sheet.beats[8], preset: "whip-pan@1" }]);
  });

  it("personne gardée devant la mosaïque, bandes par à-coups, nom sur noir dont les lettres défilent, bandes qui s'ouvrent", () => {
    const { analysis } = shots(12);
    const song = sheetOf([[20, "strong"]]);
    const sources = Object.keys(analysis.sources);
    const at = (i: number) => ({ source: sources[i] as string, in: 1 });
    const steps: Storyboard["steps"] = [
      { id: "walker", recipe: "opening", fromBeat: 0, toBeat: 1, shots: [at(0)], every: 1, enter: "cut" },
      {
        ...{ id: "wall", recipe: "mosaic", fromBeat: 1, toBeat: 8, every: 0.5, enter: "cut" },
        shots: [at(1), at(2), at(3)],
        layout: { kind: "columns", count: 3 },
        ahead: { gone: 3 },
        bars: { way: "close", on: [5, 6, 7] },
      },
      {
        id: "name",
        recipe: "black",
        fromBeat: 8,
        toBeat: 12,
        shots: [at(4)],
        every: 1,
        enter: "cut",
        on: [9, 10, 10.5, 11],
      },
      {
        ...{ id: "rush", recipe: "burst", fromBeat: 12, toBeat: 14, every: 0.5, enter: "cut", title: true },
        shots: [at(5), at(6), at(7), at(8)],
        bars: { way: "open" },
      },
      { id: "end", recipe: "ending", fromBeat: 14, toBeat: 20, shots: [at(9)], every: 1, enter: "cut" },
    ];
    const board: Storyboard = { version: 1, variant: 0, title: "moving postcards from | Himachal", steps };
    expect(checkStoryboard(board, song, analysis)).toEqual([]);
    const { edl, errors, diagnostics } = build(board, song, analysis);
    expect([errors, diagnostics]).toEqual([[], []]);
    const f = (beat: number) => song.beats[beat] as number;
    const of = <T extends Edl["graphics"][number]["type"]>(type: T) =>
      edl.graphics.filter((g): g is Extract<Edl["graphics"][number], { type: T }> => g.type === type);
    expect(of("cutout")).toMatchObject([{ fromFrame: f(1), gone: f(3) }]);
    // The shot they are cut out of goes on behind, as long as they are seen.
    expect(track(edl, "main").some((c) => c.at <= f(1) && !c.freeze && clipEnd(c, 30) >= f(3) + 7)).toBe(
      true,
    );
    const [closes, opens] = of("bars");
    expect(closes?.keys.map((k) => Number(k.value.toFixed(2)))).toEqual([1, 1, 0.83, 0.83, 0.48, 0.48, 0]);
    expect(opens?.keys).toMatchObject([
      { frame: f(12), value: 0 },
      { frame: f(14), value: 1 },
    ]);
    expect(of("wordmark")).toMatchObject([
      { text: "Himachal", above: "moving postcards from", fromFrame: f(9), toFrame: f(14) },
    ]);
    expect(of("wordmark")[0]?.rolls).toHaveLength(3);
    const wrong = (step: number, change: Partial<Storyboard["steps"][number]>) =>
      checkStoryboard(
        { ...board, steps: steps.with(step, { ...(steps[step] as (typeof steps)[number]), ...change }) },
        song,
        analysis,
      ).map((d) => d.code);
    expect(wrong(3, { ahead: {} })).toContain("montage.ahead");
    expect(wrong(1, { bars: { way: "close", on: [6, 5] } })).toContain("montage.beat");
    expect(wrong(2, { on: [13] })).toContain("montage.beat");
  });

  it("cartes postales : le modèle entier, valide avec beaucoup ou peu de plans, refusé quand il en manque", () => {
    const song = sheetOf([[44, "strong"]], 0.48);
    for (const [count, lengthS, across] of [
      [30, 9, true],
      [14, 12, false],
      [12, 14, true],
    ] as const) {
      const { moments, analysis } = shots(count, lengthS);
      const [, ...places] = moments;
      const board = planPostcards({
        ...options(song, places, { wide: across }),
        person: { source: "p0", in: 0.5 },
        title: "cartes postales des | sommets",
        hit: 38,
      });
      const where = `${count} plans`;
      expect(board, where).toBeDefined();
      if (!board) continue;
      expect(checkStoryboard(board, song, analysis), where).toEqual([]);
      const { edl, errors, diagnostics } = build(board, song, analysis, across ? wide : tall);
      expect([errors, diagnostics], where).toEqual([[], []]);
      expect(edl.graphics.map((g) => g.type).sort(), where).toEqual(["bars", "bars", "cutout", "wordmark"]);
      // Never the same place twice in a row.
      const seen = board.steps.filter((s) => s.recipe === "burst").flatMap((s) => s.shots);
      seen.forEach((shot, i) => {
        expect(shot.source, `${where}, ${i}`).not.toBe(seen[i - 1]?.source);
      });
    }
    const few = shots(5, 5);
    expect(
      planPostcards({
        ...options(song, few.moments),
        person: { source: "p0", in: 0.5 },
        title: "a | b",
        hit: 38,
      }),
    ).toBeUndefined();
  });

  it("cartes postales sous un autre ciel : paysage puis personnes, un film par passage", () => {
    const song = sheetOf([[44, "strong"]], 0.48);
    const { moments, analysis } = shots(30, 9);
    const at = (n: number) => ({ source: `p${n}`, in: 2 });
    const board = planPostcards({
      ...options(song, moments.slice(1)),
      person: { source: "p0", in: 0.5 },
      title: "a | b",
      hit: 38,
      skies: { land: { take: at(3), sky: at(28) }, people: { take: { source: "p0", in: 5 }, sky: at(29) } },
    });
    if (!board) throw new Error("aucun montage");
    expect(checkStoryboard(board, song, analysis)).toEqual([]);
    const skies = board.steps.filter((s) => s.recipe === "sky");
    expect(skies.map((s) => [s.fromBeat, s.toBeat, s.show?.length])).toEqual([
      [28, 32, 3],
      [32, 35, 4],
    ]);
    // A sky put behind is not a place too.
    const places = board.steps.filter((s) => s.recipe !== "sky").flatMap((s) => s.shots);
    expect(places.filter((x) => ["p28", "p29"].includes(x.source))).toEqual([]);
    // Without its film, the take as it was shot; with it, the film.
    const clip = (a: Analysis) => track(build(board, song, a).edl, "main").find((c) => c.id === "land-1");
    expect(clip(analysis)?.source).toBe("p3");
    const film = { ...analysis.sources.p3, path: "land.mp4" } as Analysis["sources"][string];
    const made = { ...analysis, sources: { ...analysis.sources, "sky-land": film } };
    expect(clip(made)).toMatchObject({ source: "sky-land", in: 0 });
    // As many things seen as beats to see them on.
    const wrong = board.steps.map((s) => (s.id === "land" ? { ...s, show: s.show?.slice(1) } : s));
    expect(checkStoryboard({ ...board, steps: wrong }, song, analysis).map((d) => d.code)).toEqual([
      "montage.shots",
    ]);
  });

  it("cartes postales avec un objet : seul sur un lieu, puis dans son image", () => {
    const song = sheetOf([[44, "strong"]], 0.48);
    const { moments, analysis } = shots(30, 9);
    const plan = (object?: { source: string; in: number }) =>
      planPostcards({
        ...options(song, moments.slice(1)),
        person: { source: "p0", in: 0.5 },
        title: "a | b",
        hit: 36,
        ...(object ? { object } : {}),
      });
    const board = plan({ source: "p28", in: 2 });
    if (!board) throw new Error("aucun montage");
    expect(checkStoryboard(board, song, analysis)).toEqual([]);
    const step = board.steps.find((s) => s.recipe === "object");
    expect(step).toMatchObject({ fromBeat: 38, toBeat: 40, on: [39, 39.5] });
    expect(step?.shots[1]).toEqual({ source: "p28", in: 2 });
    // Seen there only; the end keeps its beat.
    const others = board.steps.filter((s) => s !== step).flatMap((s) => s.shots);
    expect(others.some((x) => x.source === "p28")).toBe(false);
    expect(board.steps.at(-1)?.fromBeat).toBe(plan()?.steps.at(-1)?.fromBeat);
    const film = { ...analysis.sources.p3, path: "object.mp4" } as Analysis["sources"][string];
    const made = { ...analysis, sources: { ...analysis.sources, "object-object": film } };
    const clip = track(build(board, song, made).edl, "main").find((c) => c.source === "object-object");
    expect(clip).toMatchObject({ in: 0 });
    const wrong = board.steps.map((s) => (s === step ? { ...s, on: [39.5, 39] } : s));
    expect(checkStoryboard({ ...board, steps: wrong }, song, analysis).map((d) => d.code)).toEqual([
      "montage.beat",
    ]);
  });
});
