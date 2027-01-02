import {
  type Box,
  CARDS,
  cardOf,
  cueCount,
  type MotionContent,
  type MotionGraphic,
  type MotionModel,
} from "@cutkiller/core";
import { PresetRegistry, themeOf } from "@cutkiller/style";
import { type CanvasRenderingContext2D, createCanvas } from "canvas";
import { afterEach, expect } from "vitest";
import { drawMotion } from "../src/motion";
import { BlockCache, registerFonts } from "../src/motion/kit";

// What the tests of the motion drawings share. They are in several files because Vitest spreads files
// over the cores, never the tests of one file: in a single one they took 15 minutes of CI.

export const registry = await PresetRegistry.load();
export const THEMES = ["magazine@1", "minimal@1", "cinema@1", "cinema-bold@1"];
for (const name of THEMES) {
  const { display, accentFont } = themeOf(registry, name);
  registerFonts([display, accentFont]);
}

export const FPS = 30;
export const [FROM, TO] = [30, 180];
export const FRAMES = [
  { W: 1080, H: 1920, box: { x: 0.07, y: 0.52, w: 0.86, h: 0.3 } },
  { W: 1920, H: 1080, box: { x: 0.5, y: 0.2, w: 0.44, h: 0.6 } },
];
export type Frame = (typeof FRAMES)[number];

export type Samples = { [M in MotionModel]: Extract<MotionContent, { model: M }> };
export const SAMPLES: Samples = {
  // A new model is drawn here from the example of its card.
  ...(Object.fromEntries(Object.entries(CARDS).map(([model, { example }]) => [model, example])) as Samples),
  swap: {
    model: "swap",
    prefix: "On vend",
    options: ["un produit", "une idée", "une histoire"],
    suffix: ".",
  },
  annotate: { model: "annotate", text: "Le taux directeur monte", emphasis: "directeur", note: "le prix" },
  chart: {
    model: "chart",
    kind: "bars",
    items: [
      { label: "Avant", value: 20 },
      { label: "Après", value: 65 },
    ],
    unit: "%",
    emphasize: 1,
  },
  ring: { model: "ring", percent: 42, label: "des élèves" },
  checklist: { model: "checklist", title: "À prévoir", items: ["Le son", "La lumière", "Le cadre"] },
  quote: {
    model: "quote",
    quote: "Le silence fait la moitié du travail.",
    name: "Une monteuse",
    role: "vingt ans de métier",
    emphasis: "la moitié",
  },
  "lower-third": { model: "lower-third", name: "Camille Exemple", role: "Cheffe monteuse" },
  headline: {
    model: "headline",
    lines: [
      { text: "Couper", voice: "display" },
      { text: "au bon moment", voice: "accent" },
    ],
    kicker: "Chapitre 2",
    caption: "Une leçon de rythme",
    align: "center",
  },
};
export const LINE: MotionContent = { ...SAMPLES.chart, kind: "line" };
export const EVERY = [...Object.values(SAMPLES), LINE] as MotionContent[];
export const nameOf = (c: MotionContent) => (c.model === "chart" ? `chart ${c.kind}` : c.model);

export const graphic = (
  content: MotionContent,
  box: Box,
  extra: Partial<MotionGraphic> = {},
): MotionGraphic => ({
  id: "m",
  type: "motion",
  fromFrame: FROM,
  toFrame: TO,
  content,
  cues: Array.from({ length: cueCount(content) }, (_, i) => FROM + 15 + 18 * i),
  zone: "over",
  box,
  origin: "manual",
  hides: [],
  ...extra,
});

/** The graphic alone, on a transparent picture. */
export const shot = (
  g: MotionGraphic,
  t: number,
  { W, H }: { W: number; H: number },
  o: { theme?: string; language?: string; cache?: BlockCache } = {},
) => {
  const ctx = createCanvas(W, H).getContext("2d");
  drawMotion({
    ctx,
    g,
    theme: themeOf(registry, o.theme ?? "magazine@1"),
    t,
    W,
    H,
    fps: FPS,
    language: o.language,
    cache: o.cache ?? new BlockCache(),
  });
  return ctx.getImageData(0, 0, W, H).data;
};
/**
 * Canvases are only given back once the event loop turns: a test that draws many pictures in
 * one go would hold gigabytes of them.
 */
export const breathe = () => new Promise<void>((done) => setImmediate(done));
afterEach(breathe);
export const same = (a: Uint8ClampedArray, b: Uint8ClampedArray) =>
  Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

/** Touched pixels outside the box, inside it, and the strongest one along its edge. */
export const spread = (px: Uint8ClampedArray, { W, H }: { W: number; H: number }, box: Box) => {
  const [x0, y0] = [Math.floor(box.x * W), Math.floor(box.y * H)];
  const [x1, y1] = [Math.ceil((box.x + box.w) * W) - 1, Math.ceil((box.y + box.h) * H) - 1];
  const r = { outside: 0, inside: 0, edge: 0 };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const a = px[(y * W + x) * 4 + 3] as number;
      if (a === 0) continue;
      if (x < x0 || x > x1 || y < y0 || y > y1) r.outside++;
      else {
        r.inside++;
        if (x - x0 < 2 || x1 - x < 2 || y - y0 < 2 || y1 - y < 2) r.edge = Math.max(r.edge, a);
      }
    }
  return r;
};
/** Nothing outside the box, and nothing cut by its edge: at most the end of a soft shadow there. */
export const expectHeld = (px: Uint8ClampedArray, f: { W: number; H: number }, box: Box, name: string) => {
  const s = spread(px, f, box);
  expect(s.outside, `${name}: outside`).toBe(0);
  expect(s.inside, `${name}: inside`).toBeGreaterThan(500);
  expect(s.edge, `${name}: edge`).toBeLessThan(48);
};

export const yellow = (px: Uint8ClampedArray, i: number) =>
  (px[i] as number) > 230 &&
  (px[i + 1] as number) > 200 &&
  (px[i + 2] as number) < 110 &&
  (px[i + 3] as number) > 200;

export const long = "anticonstitutionnellement";
export const wide = (max: number) => "MÉMORISÉ ÉCŒURÉ ".repeat(20).slice(0, max).trim();
export const HARD: MotionContent[] = [
  { model: "swap", prefix: wide(40), options: [wide(24), "🎬 « déjà »", "ÉCŒURÉ"], suffix: wide(40) },
  { model: "swap", prefix: "", options: [long.slice(0, 24), "🎬 « déjà »"], suffix: "" },
  { model: "annotate", text: wide(120), emphasis: wide(40), note: wide(60) },
  { model: "annotate", text: `On dit ${long} ?`, emphasis: long, note: '🎬 "déjà"' },
  {
    model: "annotate",
    text: `Un mot au milieu ${long} puis la suite du texte`,
    emphasis: long,
    note: long,
  },
  {
    model: "chart",
    kind: "bars",
    items: Array.from({ length: 6 }, () => ({ label: wide(16), value: 1_234_567.5 })),
    unit: wide(16),
  },
  {
    model: "chart",
    kind: "line",
    items: Array.from({ length: 6 }, (_, i) => ({ label: wide(16), value: (i % 2 ? 1 : -1) * 98_765.4 })),
    unit: "€",
  },
  { model: "ring", percent: 99.99, label: wide(40) },
  { model: "ring", percent: 100, label: `${long} ÉCŒURÉ` },
  { model: "checklist", title: wide(40), items: Array.from({ length: 5 }, () => wide(40)) },
  { model: "checklist", items: [long, "ÉCŒURÉ", '🎬 "déjà"'] },
  { model: "quote", quote: wide(200), name: wide(40), role: wide(40), emphasis: wide(40) },
  { model: "quote", quote: `« ${long} », ÉCŒURÉ, 🎬 "déjà"`, name: long, emphasis: "ÉCŒURÉ" },
  { model: "lower-third", name: wide(40), role: wide(50) },
  { model: "lower-third", name: long, role: '🎬 "déjà"' },
  ...(["center", "bottom-left"] as const).map(
    (align): MotionContent => ({
      model: "headline",
      lines: [
        { text: wide(40), voice: "display" },
        { text: long, voice: "accent" },
      ],
      kicker: wide(30),
      caption: wide(60),
      align,
    }),
  ),
];

/** Those drawn like any other: one that lays its own ground is seen through (`motion-letters.test.ts`). */
export const DRAWN = EVERY.filter((c) => !cardOf(c).ownGround);

/**
 * A timeout cannot stop a loop that never gives the hand back: a drawing that measures texts
 * this many times is one, and fails.
 */
export const MEASURES = 60_000;
export const guarded = (W: number, H: number) => {
  const ctx = createCanvas(W, H).getContext("2d");
  const measure = ctx.measureText.bind(ctx);
  let n = 0;
  ctx.measureText = (text) => {
    if (++n > MEASURES) throw new Error("never-ending layout");
    return measure(text);
  };
  return ctx;
};
export const paint = (
  ctx: CanvasRenderingContext2D,
  g: MotionGraphic,
  t: number,
  o: { theme?: string; keepOff?: Box; cache?: BlockCache; drift?: boolean } = {},
) =>
  drawMotion({
    ctx,
    g,
    theme: themeOf(registry, o.theme ?? "magazine@1"),
    t,
    W: ctx.canvas.width,
    H: ctx.canvas.height,
    fps: FPS,
    language: "fr",
    cache: o.cache ?? new BlockCache(),
    ...(o.keepOff && { keepOff: o.keepOff }),
    ...(o.drift && { drift: o.drift }),
  });

export const MORE: MotionContent[] = [
  { model: "ring", percent: 42 },
  { model: "quote", quote: "Le silence fait la moitié du travail.", name: "Une monteuse" },
  { model: "lower-third", name: "Maximilienne Exemple-Lefèvre", role: "Réalisatrice et étalonneuse" },
  {
    model: "annotate",
    text: "Un raccord dans le mouvement se coupe pendant le geste, jamais une fois la main posée",
    emphasis: "pendant le geste",
    note: "L’œil suit la main : il ne voit pas la coupe",
  },
  {
    model: "checklist",
    title: "À vérifier avant chaque tournage",
    items: ["Écouter le micro au casque", "Régler la balance des blancs", "Éteindre le réfrigérateur"],
  },
  {
    model: "chart",
    kind: "line",
    items: [1200, 900, 1650, 2100, 1480, 2875].map((value, i) => ({ label: `mois ${i + 1}`, value })),
    unit: "minutes montées",
  },
];
