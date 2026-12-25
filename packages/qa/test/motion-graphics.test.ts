import { type Analysis, type Edl, parseEdl, profileSafeArea } from "@cutkiller/core";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { beforeAll, describe, expect, it } from "vitest";
import { checkIllustrations, checkVisualRhythm, visualEvents } from "../src/checks/editorial";
import { checkPresets } from "../src/checks/motion";
import {
  checkMotionPlacement,
  checkMotionReading,
  checkMotionRhythm,
  checkMotionTruth,
} from "../src/checks/motion-graphics";
import { buildReport, type CheckResult } from "../src/report";

const TEXT = "Our sales grew by 65 percent in one year. That is a huge change for the team.";
let profile: Awaited<ReturnType<typeof loadProfile>>;
let registry: PresetRegistry;
beforeAll(async () => {
  profile = await loadProfile("short");
  registry = await PresetRegistry.load();
});

/** A 40 s talking head: one clip, one transcript (a word every 0.5 s), a face in the upper half. */
function edlOf(graphics: unknown[] = [], captions: unknown[] = [], text = TEXT, language = "en") {
  const words = text.split(" ").map((t, i) => ({
    text: t,
    start: i * 0.5,
    end: i * 0.5 + 0.4,
    timing: "forced" as const,
  }));
  const parsed = parseEdl({
    version: "1.6.0",
    output: {
      format: "short",
      language,
      width: 1080,
      height: 1920,
      fps: 30,
      video: { bitrateMbps: 16, preset: "veryfast", crf: 20 },
      audio: {},
      captions: { placement: { anchor: "center", y: 0.65 } },
    },
    sources: { s: { path: "s.mp4", hasAudio: true, width: 1080, height: 1920 } },
    video: [
      {
        id: "main",
        clips: [
          {
            id: "c1",
            source: "s",
            in: 0,
            out: 40,
            at: 0,
            why: { kind: "speech", wordIds: words.map((_, i) => i) },
          },
        ],
      },
    ],
    captions,
    graphics,
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  const analysis: Analysis = {
    sources: { s: { path: "s.mp4", durationS: 40, hasVideo: true, hasAudio: true } },
    transcripts: { s: { language, model: "test", durationS: 40, words } },
    subjects: {
      s: {
        width: 1080,
        height: 1920,
        sampleFps: 1,
        samples: Array.from({ length: 41 }, (_, t) => ({
          t,
          faces: [{ x: 0.3, y: 0.2, w: 0.4, h: 0.2, score: 0.9, rgb: [0.6, 0.45, 0.35] }],
          rgb: [0.4, 0.4, 0.4],
        })),
      },
    },
  } as Analysis;
  return { edl: parsed.edl, analysis };
}

/** An animation under the face, inside the safe area. */
const motion = (over: Record<string, unknown> = {}) => ({
  id: "auto-motion-001",
  type: "motion",
  fromFrame: 0,
  toFrame: 90,
  content: { model: "ring", percent: 65 },
  cues: [60],
  zone: "over",
  box: { x: 0.2, y: 0.5, w: 0.6, h: 0.2 },
  origin: "rules",
  hides: [],
  ...over,
});
const titleOver = (over: Record<string, unknown> = {}) => ({
  id: "auto-title-001",
  type: "title",
  style: "over",
  fromFrame: 0,
  toFrame: 90,
  box: { x: 0.2, y: 0.5, w: 0.6, h: 0.2 },
  lines: [{ words: [{ text: "SALES", fromFrame: 0 }] }],
  ...over,
});
const caption = {
  id: "k1",
  style: "karaoke-pop@1",
  fromFrame: 0,
  toFrame: 90,
  words: [{ text: "SALES", fromFrame: 0, toFrame: 90 }],
};

type Check = (edl: Edl, p: typeof profile, a?: Analysis) => CheckResult;
const run = (check: Check, graphics: unknown[], captions: unknown[] = []) => {
  const { edl, analysis } = edlOf(graphics, captions);
  return check(edl, profile, analysis);
};
const said = (r: CheckResult) => r.violations.map((v) => v.message).join(" | ");

describe("contrôle des animations", () => {
  it("sans animation ni titre « over », les 4 règles ne sont pas évaluées et la note est la même", () => {
    const { edl, analysis } = edlOf([
      { id: "n", type: "counter", fromFrame: 0, toFrame: 9, to: 12 },
      titleOver({ style: "full", box: undefined }),
    ]);
    const results = [checkMotionTruth, checkMotionPlacement, checkMotionReading, checkMotionRhythm].map((c) =>
      c(edl, profile, analysis),
    );
    expect(results.map((r) => r.status)).toEqual(Array(4).fill("not-evaluated"));
    const meta = { video: "v.mp4", profile: "short" };
    const base = [checkVisualRhythm(edl, profile), checkIllustrations(edl, profile)];
    const [before, after] = [buildReport(meta, base), buildReport(meta, [...base, ...results])];
    expect(after.score).toBe(before.score);
    expect(after.coverage).toBe(before.coverage);
    expect(after.categories).toEqual(before.categories);
  });

  it("vérité : un chiffre dit passe, un chiffre non dit posé automatiquement échoue", () => {
    expect(run(checkMotionTruth, [motion()]).status).toBe("pass");
    const bad = run(checkMotionTruth, [motion({ content: { model: "ring", percent: 97 } })]);
    expect(bad).toMatchObject({ status: "fail", score: 0 });
    expect(said(bad)).toMatch(/97/);
    const title = titleOver({ lines: [{ words: [{ text: "300%", fromFrame: 0 }] }] });
    expect(run(checkMotionTruth, [title]).status).toBe("fail");
    // Posé là où rien n'est dit : rien ne le confirme.
    const late = motion({ fromFrame: 900, toFrame: 990, cues: [930] });
    expect(run(checkMotionTruth, [late]).status).toBe("fail");
  });

  it("vérité : ajouté à la main, c'est signalé sans toucher à la note", () => {
    const manual = motion({
      id: "manual-motion-001",
      origin: "manual",
      content: { model: "ring", percent: 97 },
    });
    const r = run(checkMotionTruth, [manual]);
    expect(r).toMatchObject({ status: "pass", score: 1 });
    expect(said(r)).toMatch(/97.*à la main/);
  });

  it("placement : sous le visage et hors de l'interface, ça passe", () => {
    expect(run(checkMotionPlacement, [motion()]).status).toBe("pass");
    expect(run(checkMotionPlacement, [titleOver()]).status).toBe("pass");
    // En plein cadre, le visage est couvert exprès ; la bande des sous-titres reste libre.
    const full = motion({ zone: "full", box: { x: 0.2, y: 0.15, w: 0.6, h: 0.4 } });
    expect(run(checkMotionPlacement, [full], [caption]).status).toBe("pass");
  });

  it("placement : un titre sans cadre à lui reste hors de l'interface, comme il est dessiné", () => {
    const { edl, analysis } = edlOf([titleOver({ box: undefined })]);
    edl.output.captions.safeArea = profileSafeArea(profile);
    expect(checkMotionPlacement(edl, profile, analysis).status).toBe("pass");
  });

  it.each([
    ["visage", { x: 0.3, y: 0.25, w: 0.4, h: 0.2 }, /visage/],
    ["interface", { x: 0.2, y: 0.8, w: 0.6, h: 0.19 }, /interface/],
    ["hors image", { x: 0.6, y: 0.5, w: 0.6, h: 0.2 }, /hors de l'image/],
  ])("placement : %s", (_, box, message) => {
    for (const g of [motion(), titleOver()]) {
      // Set after parsing: the validator already refuses a box out of the frame.
      const { edl, analysis } = edlOf([g]);
      Object.assign(edl.graphics[0] as object, { box });
      const r = checkMotionPlacement(edl, profile, analysis);
      expect(r.status).toBe("fail");
      expect(said(r)).toMatch(message);
    }
  });

  it("placement : un sous-titre visible gêne, un sous-titre masqué par l'animation non", () => {
    const low = motion({ box: { x: 0.2, y: 0.55, w: 0.6, h: 0.2 } });
    const r = run(checkMotionPlacement, [low], [caption]);
    expect(said(r)).toMatch(/sous-titre/);
    const { edl, analysis } = edlOf([{ ...low, hides: ["k1"] }], [caption]);
    expect(checkMotionPlacement(edl, profile, analysis, registry).status).toBe("pass");
  });

  it("lecture : 1,2 s au moins et 3 mots/s au plus", () => {
    expect(run(checkMotionReading, [motion(), titleOver({ toFrame: 36 })]).status).toBe("pass");
    expect(run(checkMotionReading, [motion({ toFrame: 30, cues: [20] })]).status).toBe("fail");
    const items = ["one two three four", "five six seven eight", "nine ten eleven twelve"];
    const list = motion({ content: { model: "checklist", items }, cues: [10, 20, 30] });
    const r = run(checkMotionReading, [list]);
    expect(r.status).toBe("fail");
    expect(said(r)).toMatch(/4\.0 s/);
  });

  it("rythme : écart, densité et répétition du profil, compteurs compris", () => {
    const ring = (from: number, k: number) =>
      motion({ id: `auto-motion-00${k}`, fromFrame: from, toFrame: from + 60, cues: [from + 30] });
    const counter = (from: number) => ({
      id: "auto-counter-001",
      type: "counter",
      fromFrame: from,
      toFrame: from + 60,
      to: 65,
    });
    expect(run(checkMotionRhythm, [ring(0, 1), counter(180), ring(360, 2)]).status).toBe("pass");
    expect(said(run(checkMotionRhythm, [ring(0, 1), counter(90)]))).toMatch(/moins de 3 s/);
    expect(said(run(checkMotionRhythm, [ring(0, 1), ring(180, 2)]))).toMatch(/même modèle/);
    const many = Array.from({ length: 9 }, (_, k) => (k % 2 ? counter(k * 140) : ring(k * 140, 1)));
    const ids = many.map((g, k) => ({ ...g, id: `auto-g-${k}` }));
    expect(said(run(checkMotionRhythm, ids))).toMatch(/plus de 8/);
  });

  it("une animation est une image nouvelle à l'entrée, et à la sortie en plein cadre", () => {
    const over = edlOf([motion({ fromFrame: 30, toFrame: 120 })]);
    expect(visualEvents(over.edl).frames).toEqual([30]);
    const full = edlOf([motion({ fromFrame: 30, toFrame: 120, zone: "full" })]);
    expect(visualEvents(full.edl).frames).toEqual([30, 120]);
  });

  it("30 animations n'ont pas une meilleure note éditoriale que 8", () => {
    const score = (n: number) => {
      const step = Math.floor(1200 / n);
      const graphics = Array.from({ length: n }, (_, k) =>
        motion({
          id: `auto-motion-${k}`,
          fromFrame: k * step,
          toFrame: k * step + 36,
          cues: [k * step + 20],
        }),
      );
      const { edl, analysis } = edlOf(graphics);
      const results = [checkVisualRhythm, checkIllustrations, checkMotionTruth].map((c) =>
        c(edl, profile, analysis as never),
      );
      return buildReport({ video: "v.mp4", profile: "short" }, results).editorialScore as number;
    };
    expect(score(30)).toBeLessThanOrEqual(score(8));
  });

  it("vérité : non évaluée dans une langue que l'outil ne sait pas lire", () => {
    const { edl, analysis } = edlOf(
      [motion({ content: { model: "quote", quote: "never said this", name: "Bob" }, cues: [] })],
      [],
      "Hoy hablamos de ventas.",
      "es",
    );
    const r = checkMotionTruth(edl, profile, analysis);
    expect(r.status).toBe("not-evaluated");
    expect(r.note).toMatch(/« es »/);
  });

  const TIPS = "Here are 3 tips. Listen carefully because this really matters a lot to me. Sleep. Eat. Walk.";
  const checklist = (title: string, from: number) =>
    motion({
      fromFrame: from,
      toFrame: from + 90,
      cues: [from + 15, from + 30, from + 45],
      content: { model: "checklist", title, items: ["Sleep", "Eat", "Walk"] },
    });
  it("vérité : un chiffre annoncé dans les 10 s avant le graphisme compte comme dit", () => {
    const truth = (title: string, from: number) => {
      const { edl, analysis } = edlOf([checklist(title, from)], [], TIPS);
      return checkMotionTruth(edl, profile, analysis);
    };
    expect(truth("3 tips", 210).status).toBe("pass");
    expect(said(truth("5 tips", 210))).toMatch(/non dit : « 5 »/);
    // Annoncé plus de 10 s avant : trop loin.
    expect(truth("3 tips", 450).status).toBe("fail");
  });

  it("placement : en plein cadre, la boîte n'entre pas dans la bande des sous-titres restés visibles", () => {
    const full = motion({ zone: "full", box: { x: 0.2, y: 0.2, w: 0.6, h: 0.55 } });
    expect(said(run(checkMotionPlacement, [full], [caption]))).toMatch(/sous-titre/);
    // Masqué : nommé, ou tous ses mots sont montrés par le graphisme.
    expect(run(checkMotionPlacement, [{ ...full, hides: ["k1"] }], [caption]).status).toBe("pass");
    const shows = { ...full, content: { model: "checklist", items: ["sales", "team"] }, cues: [30, 60] };
    expect(run(checkMotionPlacement, [shows], [caption]).status).toBe("pass");
  });

  it("placement : les graphismes non vérifiés sont comptés, même à côté d'autres écarts", () => {
    const { edl } = edlOf([
      motion(),
      motion({ id: "auto-motion-002", box: { x: 0.2, y: 0.8, w: 0.6, h: 0.19 } }),
    ]);
    const r = checkMotionPlacement(edl, profile, undefined);
    expect(r.status).toBe("fail");
    expect(r.measured).toMatchObject({ unchecked: 2 });
    expect(said(r)).toMatch(/interface/);
    expect(said(r)).toMatch(/2 graphisme\(s\) non vérifié/);
  });

  it("rythme : ce qui est ajouté à la main n'est pas jugé ni compté", () => {
    const manual = motion({
      id: "manual-motion-001",
      origin: "manual",
      fromFrame: 100,
      toFrame: 160,
      cues: [130],
    });
    const r = run(checkMotionRhythm, [motion({ toFrame: 60, cues: [30] }), manual]);
    expect(r).toMatchObject({ status: "pass", score: 1, measured: { graphics: 1 } });
    expect(run(checkMotionRhythm, [manual]).status).toBe("not-evaluated");
  });

  /** A headline set in the shot with its person. */
  const inShot = (k: number, from: number, set: object) =>
    motion({
      ...{ id: `auto-motion-00${k}`, fromFrame: from, toFrame: from + 60, cues: [from + 10] },
      ...{ zone: "full", box: { x: 0.1, y: 0.2, w: 0.7, h: 0.4 } },
      content: { model: "headline", lines: [{ text: "sales grew", voice: "accent" }], align: "center" },
      ...set,
    });
  const deep = (o: object = {}) => ({
    depth: {
      ...{ matte: "mattes/x.mkv", shift: 0.1, scale: 0.9 },
      hero: { x: 0.05, y: 0.15, w: 0.9, h: 0.14 },
      ...o,
    },
  });

  it("rythme : deux animations de suite n'entrent pas de la même façon", () => {
    const aside = (enter: string) => ({
      aside: {
        matte: "mattes/y.mkv",
        shift: 0.1,
        scale: 0.9,
        box: { x: 0.1, y: 0.1, w: 0.8, h: 0.2 },
        enter,
      },
    });
    const two = (a: object, b: object) => said(run(checkMotionRhythm, [inShot(1, 0, a), inShot(2, 200, b)]));
    expect(two(deep({ enter: "stroke" }), aside("stroke"))).toMatch(/même entrée/);
    expect(two(deep(), deep())).toMatch(/même entrée/);
    expect(two(deep({ enter: "stroke" }), aside("rise"))).not.toMatch(/même entrée/);
  });

  it("lecture : une ligne minuscule posée dans le plan échoue", () => {
    const tail = (h: number) => inShot(1, 0, deep({ tail: { x: 0.3, y: 0.6, w: 0.4, h } }));
    expect(run(checkMotionReading, [tail(0.05)]).status).toBe("pass");
    expect(said(run(checkMotionReading, [tail(0.008)]))).toMatch(/trop petite/);
  });

  it("polices : deux familles au plus par vidéo, sous-titres compris", () => {
    const fonts = (theme: string, style: string) => {
      const { edl } = edlOf([motion()]);
      edl.output.theme = theme;
      edl.captions = [{ id: "k", style, fromFrame: 0, toFrame: 20, words: [] }];
      return said(checkPresets(edl, registry, profile));
    };
    expect(fonts("editorial@1", "look-editorial@2")).not.toMatch(/polices/);
    expect(fonts("editorial@1", "karaoke-pop@1")).not.toMatch(/polices/);
    expect(fonts("magazine@1", "karaoke-pop@1")).toMatch(/3 polices/);
  });

  it("lecture : le dernier élément reste au moins 1 s, le dernier mot d'un titre aussi", () => {
    expect(run(checkMotionReading, [motion({ cues: [60] })]).status).toBe("pass");
    const r = run(checkMotionReading, [motion({ cues: [62] })]);
    expect(r.status).toBe("fail");
    expect(said(r)).toMatch(/1 s/);
    // « About 2 years ago », gone 0.3 s after « ago »: it was leaving before it had come in.
    const ago = (fromFrame: number) => titleOver({ lines: [{ words: [{ text: "AGO", fromFrame }] }] });
    expect(run(checkMotionReading, [ago(80)]).status).toBe("fail");
    expect(run(checkMotionReading, [ago(51)]).status).toBe("pass");
  });

  it("lecture : en plein cadre, rien à voir pendant plus de 0,5 s échoue", () => {
    const lines = [{ text: "sales grew", voice: "display" }];
    const headline = { model: "headline", lines, align: "center" };
    const at = (cue: number, over: Record<string, unknown> = {}) =>
      run(checkMotionReading, [motion({ zone: "full", content: headline, cues: [cue], ...over })]);
    expect(at(15).status).toBe("pass");
    const late = at(16);
    expect(late.status).toBe("fail");
    expect(said(late)).toMatch(/écran vide pendant 0\.53 s/);
    expect(said(at(36))).toMatch(/écran vide pendant 1\.20 s/);
    // Quelque chose est là dès le début, ou le plan se voit derrière.
    expect(at(36, { content: { ...headline, kicker: "news" } }).status).toBe("pass");
    expect(at(36, { zone: "over" }).status).toBe("pass");
    expect(at(36, { background: "office.jpg" }).status).toBe("pass");
    // Un point seul vient avec chaque mot : il ne remplit pas l'écran.
    const swap = { model: "swap", prefix: "", options: ["sales", "grew"], suffix: "." };
    expect(at(36, { content: swap, cues: [36, 45] }).status).toBe("fail");
  });

  it("lottie : placement et rythme s'appliquent, pas la vérité ni la lecture", () => {
    const lottie = {
      id: "claude-lottie-001",
      type: "lottie",
      src: "check.json",
      fromFrame: 0,
      toFrame: 30,
      box: { x: 0.3, y: 0.5, w: 0.4, h: 0.2 },
    };
    expect(run(checkMotionPlacement, [lottie]).status).toBe("pass");
    expect(run(checkMotionRhythm, [lottie]).status).toBe("pass");
    expect(run(checkMotionTruth, [lottie]).status).toBe("not-evaluated");
    expect(run(checkMotionReading, [lottie]).status).toBe("not-evaluated");
    expect(
      said(run(checkMotionPlacement, [{ ...lottie, box: { x: 0.3, y: 0.25, w: 0.4, h: 0.2 } }])),
    ).toMatch(/visage/);
    expect(
      said(run(checkMotionRhythm, [lottie, { ...lottie, id: "l2", fromFrame: 60, toFrame: 90 }])),
    ).toMatch(/moins de 3 s/);
  });
});
