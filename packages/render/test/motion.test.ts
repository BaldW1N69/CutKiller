import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Box,
  CARDS,
  cardOf,
  cueCount,
  firstDrawn,
  type MotionContent,
  type MotionGraphic,
  type MotionModel,
  parseEdl,
} from "@cutkiller/core";
import { PresetRegistry, themeOf } from "@cutkiller/style";
import { type CanvasRenderingContext2D, createCanvas, type Image, loadImage } from "canvas";
import { afterEach, describe, expect, it } from "vitest";
import { GraphicsPainter } from "../src";
import { drawMotion } from "../src/motion";
import { BlockCache, registerFonts } from "../src/motion/kit";

const registry = await PresetRegistry.load();
const THEMES = ["magazine@1", "minimal@1", "cinema@1", "cinema-bold@1"];
for (const name of THEMES) {
  const { display, accentFont } = themeOf(registry, name);
  registerFonts([display, accentFont]);
}

const FPS = 30;
const [FROM, TO] = [30, 180];
const FRAMES = [
  { W: 1080, H: 1920, box: { x: 0.07, y: 0.52, w: 0.86, h: 0.3 } },
  { W: 1920, H: 1080, box: { x: 0.5, y: 0.2, w: 0.44, h: 0.6 } },
];
type Frame = (typeof FRAMES)[number];

type Samples = { [M in MotionModel]: Extract<MotionContent, { model: M }> };
const SAMPLES: Samples = {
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
const LINE: MotionContent = { ...SAMPLES.chart, kind: "line" };
const EVERY = [...Object.values(SAMPLES), LINE] as MotionContent[];
const nameOf = (c: MotionContent) => (c.model === "chart" ? `chart ${c.kind}` : c.model);

const graphic = (content: MotionContent, box: Box, extra: Partial<MotionGraphic> = {}): MotionGraphic => ({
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
const shot = (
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
const breathe = () => new Promise<void>((done) => setImmediate(done));
afterEach(breathe);
const same = (a: Uint8ClampedArray, b: Uint8ClampedArray) =>
  Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

/** Touched pixels outside the box, inside it, and the strongest one along its edge. */
const spread = (px: Uint8ClampedArray, { W, H }: { W: number; H: number }, box: Box) => {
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
const expectHeld = (px: Uint8ClampedArray, f: { W: number; H: number }, box: Box, name: string) => {
  const s = spread(px, f, box);
  expect(s.outside, `${name}: outside`).toBe(0);
  expect(s.inside, `${name}: inside`).toBeGreaterThan(500);
  expect(s.edge, `${name}: edge`).toBeLessThan(48);
};

const yellow = (px: Uint8ClampedArray, i: number) =>
  (px[i] as number) > 230 &&
  (px[i + 1] as number) > 200 &&
  (px[i + 2] as number) < 110 &&
  (px[i + 3] as number) > 200;

const long = "anticonstitutionnellement";
const wide = (max: number) => "MÉMORISÉ ÉCŒURÉ ".repeat(20).slice(0, max).trim();
const HARD: MotionContent[] = [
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
const DRAWN = EVERY.filter((c) => !cardOf(c).ownGround);

describe.each(FRAMES)("motion drawings in $W x $H", (f) => {
  it.each(DRAWN.map((c) => [nameOf(c), c] as const))(
    "%s: only while it is on, in its box",
    async (name, c) => {
      const g = graphic(c, f.box);
      for (const t of [0, FROM - 0.01, TO, TO + 10])
        expect(
          shot(g, t, f).every((v) => v === 0),
          `${name} t=${t}`,
        ).toBe(true);
      for (const theme of THEMES) {
        for (const t of [FROM + 17, FROM + 22, 140, TO - 3])
          expectHeldOrFaint(shot(g, t, f, { theme }), f, `${theme} ${name} t=${t}`);
        expectHeld(shot(g, 140, f, { theme }), f, f.box, `${theme} ${name}`);
        await breathe();
      }
    },
  );

  it.each(EVERY.map((c) => [nameOf(c), c] as const))("%s: the same picture for the same time", (_, c) => {
    const g = graphic(c, f.box);
    const cache = new BlockCache();
    for (const t of [FROM + 16, FROM + 40, 140]) {
      const fresh = shot(g, t, f);
      shot(g, t + 7, f, { cache });
      expect(same(shot(g, t, f, { cache }), fresh)).toBe(true);
    }
  });

  it.each(EVERY.map((c) => [nameOf(c), c] as const))("%s: something happens at each cue", async (name, c) => {
    const g = graphic(c, f.box);
    for (const theme of THEMES) {
      for (const cue of g.cues)
        expect(
          same(shot(g, cue - 1, f, { theme }), shot(g, cue + 0.3 * FPS, f, { theme })),
          `${theme} ${name} cue ${cue}`,
        ).toBe(false);
      await breathe();
    }
  });

  it("holds the longest texts, the longest word, accents and emoji", async () => {
    for (const [k, c] of HARD.entries())
      for (const theme of ["magazine@1", "cinema-bold@1"]) {
        for (const t of [70, 145])
          expectHeld(shot(graphic(c, f.box), t, f, { theme }), f, f.box, `${k} ${c.model} ${theme} t=${t}`);
        await breathe();
      }
  });

  it("covers the whole frame in place of the shot", async () => {
    for (const c of DRAWN)
      for (const theme of THEMES) {
        const px = shot(graphic(c, { x: 0, y: 0, w: 1, h: 1 }, { zone: "full" }), 140, f, { theme });
        let clear = 0;
        for (let i = 3; i < px.length; i += 4) if ((px[i] as number) < 255) clear++;
        expect(clear, `${theme} ${nameOf(c)}`).toBe(0);
        await breathe();
      }
  });

  it("draws its first thing when it says it does", () => {
    const bare: MotionContent[] = [
      { ...SAMPLES.headline, kicker: undefined },
      { ...SAMPLES.swap, prefix: "", suffix: "" },
      { ...SAMPLES.swap, prefix: "", suffix: "." },
      { ...SAMPLES.swap, prefix: " ", suffix: " " },
    ];
    for (const c of [...EVERY, ...bare]) {
      const g = graphic(c, f.box);
      const first = firstDrawn(c, g.fromFrame, g.cues);
      const blank = (t: number) => shot(g, t, f).every((v) => v === 0);
      if (first > FROM) expect(blank(first - 1), nameOf(c)).toBe(true);
      expect(blank(first + 0.3 * FPS), nameOf(c)).toBe(false);
    }
  });

  /** On the way in and out: in the box as well, whatever is moving. */
  function expectHeldOrFaint(px: Uint8ClampedArray, frame: Frame, name: string) {
    const s = spread(px, frame, frame.box);
    expect(s.outside, `${name}: outside`).toBe(0);
    expect(s.edge, `${name}: edge`).toBeLessThan(48);
  }
});

/**
 * A timeout cannot stop a loop that never gives the hand back: a drawing that measures texts
 * this many times is one, and fails.
 */
const MEASURES = 60_000;
const guarded = (W: number, H: number) => {
  const ctx = createCanvas(W, H).getContext("2d");
  const measure = ctx.measureText.bind(ctx);
  let n = 0;
  ctx.measureText = (text) => {
    if (++n > MEASURES) throw new Error("never-ending layout");
    return measure(text);
  };
  return ctx;
};
const paint = (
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

const MORE: MotionContent[] = [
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

describe("motion drawings in small boxes", { timeout: 120_000 }, () => {
  const SMALL = [
    { w: 0.74, h: 0.14 },
    { w: 0.74, h: 0.08 },
    { w: 0.74, h: 0.04 },
    { w: 0.5, h: 0.2 },
    { w: 0.25, h: 0.4 },
    { w: 0.12, h: 0.4 },
    { w: 0.12, h: 0.05 },
    { w: 0.05, h: 0.03 },
  ];
  const all = [...DRAWN, ...MORE].map((c, i) => [`${i} ${nameOf(c)}`, c] as const);

  /** The box and a little around it: what is drawn, and the strongest pixel along its edge. */
  const held = (ctx: CanvasRenderingContext2D, box: Box) => {
    const { width: W, height: H } = ctx.canvas;
    const out = 4;
    const [x0, y0] = [Math.floor(box.x * W) - out, Math.floor(box.y * H) - out];
    const [w, h] = [Math.ceil((box.x + box.w) * W) + out - x0, Math.ceil((box.y + box.h) * H) + out - y0];
    const px = ctx.getImageData(x0, y0, w, h).data;
    const r = { outside: 0, inside: 0, edge: 0 };
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const a = px[(y * w + x) * 4 + 3] as number;
        const near = Math.min(x, y, w - 1 - x, h - 1 - y) - out;
        if (near < 0) r.outside = Math.max(r.outside, a);
        else {
          if (a > 128) r.inside++;
          if (near < 2) r.edge = Math.max(r.edge, a);
        }
      }
    return r;
  };

  it.each(all)("%s: whole in its box, however small", async (_, c) => {
    for (const { W, H } of FRAMES)
      for (const size of SMALL)
        for (const theme of ["magazine@1", "cinema-bold@1"]) {
          await breathe();
          const box = { x: 0.08, y: 0.5, ...size };
          const ctx = guarded(W, H);
          const name = `${theme} ${W}x${H} ${size.w} x ${size.h}`;
          expect(() => paint(ctx, graphic(c, box), 145, { theme }), name).not.toThrow();
          const r = held(ctx, box);
          expect(r.outside, `${name}: outside`).toBe(0);
          expect(r.inside, `${name}: inside`).toBeGreaterThan(0.005 * size.w * W * size.h * H);
          expect(r.edge, `${name}: edge`).toBeLessThan(64);
        }
  });

  it.each(all)("%s: all there before it leaves, on for a second or so", async (_, c) => {
    const f = FRAMES[0] as Frame;
    for (const theme of THEMES) {
      const long = guarded(f.W, f.H);
      paint(long, graphic(c, f.box), 170, { theme });
      const whole = long.getImageData(0, 0, f.W, f.H).data;
      for (const length of [30, 36]) {
        await breathe();
        const n = cueCount(c);
        const cues = Array.from({ length: n }, (_, i) => FROM + 2 + Math.floor((0.3 * length * i) / n));
        const ctx = guarded(f.W, f.H);
        paint(ctx, graphic(c, f.box, { toFrame: FROM + length, cues }), FROM + length - 8, { theme });
        const px = ctx.getImageData(0, 0, f.W, f.H).data;
        expect(same(px, whole), `${theme} ${length} frames`).toBe(true);
      }
    }
  });
});

describe("quote", () => {
  it("stands its mark on the margin of the words", () => {
    // In a tall box the mark is above the words: yellow, and nothing else is.
    const box = { x: 0.1, y: 0.2, w: 0.7, h: 0.5 };
    const { W, H } = FRAMES[0] as Frame;
    const content: MotionContent = { model: "quote", quote: "HHHH HHHH HHHH", name: "HHHH" };
    const px = shot(graphic(content, box), 140, { W, H });
    const first = { mark: W, words: W };
    for (let i = 0; i < px.length; i += 4) {
      const x = (i / 4) % W;
      if ((px[i + 3] as number) < 250) continue;
      if (yellow(px, i)) first.mark = Math.min(first.mark, x);
      else if ((px[i] as number) > 230 && (px[i + 2] as number) > 230) first.words = Math.min(first.words, x);
    }
    expect(Math.abs(first.mark - first.words)).toBeLessThan(12);
  });
});

describe("cues close to the end", () => {
  const f = FRAMES[0] as Frame;
  /** The numbers written at a frame: the only text drawn as it goes. */
  const written = (g: MotionGraphic, t: number) => {
    const ctx = guarded(f.W, f.H);
    let said = "";
    const fill = ctx.fillText.bind(ctx);
    ctx.fillText = (text, x, y) => {
      said += text;
      fill(text, x, y);
    };
    paint(ctx, g, t);
    return said;
  };

  it("never leaves on a number that is not the one given", () => {
    for (const kind of ["bars", "line"] as const) {
      const c: MotionContent = {
        model: "chart",
        kind,
        items: [
          { label: "avant", value: 2 },
          { label: "après", value: 8 },
        ],
        unit: "",
      };
      // On screen from 0 to 150, on its way out from 142.5.
      for (const last of [90, 110, 120, 128, 135, 140, 144, 149]) {
        const g = graphic(c, f.box, { fromFrame: 0, toFrame: 150, cues: [10, last] });
        for (let t = 140; t < 150; t++)
          expect(["2", "28"], `${kind} ${last} at ${t}`).toContain(written(g, t));
        if (last <= 135) expect(written(g, 142), `${kind} ${last}`).toBe("28");
      }
    }
    for (const cue of [5, 60, 135, 142, 149]) {
      const g = graphic({ model: "ring", percent: 42 }, f.box, { fromFrame: 0, toFrame: 150, cues: [cue] });
      for (const t of [142, 146, 149]) expect(written(g, t), `ring ${cue} at ${t}`).toBe("42%");
    }
  });
});

describe("annotate", () => {
  it("circles nothing when the words that matter are only spaces", () => {
    const f = FRAMES[0] as Frame;
    const content: MotionContent = { model: "annotate", text: "Deux mots", emphasis: " ", note: "une note" };
    for (const box of [f.box, { x: 0.1, y: 0.5, w: 0.12, h: 0.05 }]) {
      const ctx = guarded(f.W, f.H);
      paint(ctx, graphic(content, box), 140);
      const px = ctx.getImageData(0, 0, f.W, f.H).data;
      expect(px.some((v) => v > 0)).toBe(true);
      for (let i = 0; i < px.length; i += 4) if (yellow(px, i)) expect.fail("something is circled");
    }
  });
});

describe("in place of the shot, with captions", () => {
  it("is told where they are, for as long as it is on", () => {
    const g = graphic(SAMPLES.quote, { x: 0, y: 0, w: 1, h: 1 }, { zone: "full" });
    const parsed = parseEdl({
      version: "1.6.0",
      output: { format: "short", width: 1080, height: 1920, fps: FPS, video: { bitrateMbps: 4 }, audio: {} },
      sources: { s: { path: "s.png", still: true, hasAudio: false } },
      video: [{ id: "m", clips: [{ id: "c", source: "s", in: 0, out: 8, at: 0 }] }],
      graphics: [g],
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const band = { x: 0.1, y: 0.3, w: 0.8, h: 0.1 };
    const asked: number[][] = [];
    const captions = {
      band: (from: number, to: number) => {
        asked.push([from, to]);
        return band;
      },
    };
    const theme = themeOf(registry, "magazine@1");
    const ctx = createCanvas(1080, 1920).getContext("2d");
    new GraphicsPainter(parsed.edl, 1080, 1920, theme, captions).draw(ctx, 140);
    expect(asked).toEqual([[FROM, TO]]);
    const alone = createCanvas(1080, 1920).getContext("2d");
    paint(alone, g, 140, { keepOff: band, drift: true });
    const all = [0, 0, 1080, 1920] as const;
    expect(same(ctx.getImageData(...all).data, alone.getImageData(...all).data)).toBe(true);
  });

  it("keeps what it draws off them", async () => {
    for (const { W, H } of FRAMES) {
      const band = W < H ? { x: 0.06, y: 0.6, w: 0.75, h: 0.09 } : { x: 0.05, y: 0.78, w: 0.9, h: 0.16 };
      const [y0, y1] = [Math.round(band.y * H), Math.round((band.y + band.h) * H)];
      for (const c of [...EVERY, ...MORE])
        for (const theme of ["magazine@1", "cinema-bold@1"]) {
          await breathe();
          const g = graphic(c, { x: 0, y: 0, w: 1, h: 1 }, { zone: "full" });
          const ctx = guarded(W, H);
          paint(ctx, g, 145, { theme, keepOff: band });
          const px = ctx.getImageData(0, y0, W, y1 - y0).data;
          // The ground of a map goes on under them, never its names.
          const least = c.model === "map" ? 225 : 90;
          let bright = 0;
          for (let i = 0; i < px.length; i += 4)
            if (Math.max(px[i] as number, px[i + 1] as number, px[i + 2] as number) > least) bright++;
          expect(bright, `${theme} ${W}x${H} ${nameOf(c)}`).toBe(0);
        }
    }
  });
});

describe("chart", () => {
  const f = FRAMES[0] as Frame;
  /** The bar of an item, in pixels: the longest run of the accent colour in a column. */
  const bar = (values: number[], i: number, frame = f) => {
    const c: MotionContent = {
      model: "chart",
      kind: "bars",
      items: values.map((value, k) => ({ label: `n${k}`, value })),
      unit: "",
      emphasize: i,
    };
    const px = shot(graphic(c, frame.box), 140, frame);
    let best = { top: 0, bottom: 0, h: 0 };
    for (let x = 0; x < frame.W; x += 3)
      for (let y = 0, from = -1; y <= frame.H; y++) {
        const on = y < frame.H && yellow(px, (y * frame.W + x) * 4);
        if (on && from < 0) from = y;
        if (!on && from >= 0) {
          if (y - from > best.h) best = { top: from, bottom: y, h: y - from };
          from = -1;
        }
      }
    return best;
  };

  it("draws bars in proportion to their values, from one zero", () => {
    for (const frame of FRAMES) {
      const [a, b] = [bar([20, 65], 0, frame), bar([20, 65], 1, frame)];
      expect(b.h).toBeGreaterThan(150);
      expect(Math.abs(a.h - (b.h * 20) / 65)).toBeLessThanOrEqual(2);
      expect(Math.abs(a.bottom - b.bottom)).toBeLessThanOrEqual(1);
    }
  });

  it("hangs negative values under that zero", () => {
    const [down, up] = [bar([-3, 4], 0), bar([-3, 4], 1)];
    expect(Math.abs(down.top - up.bottom)).toBeLessThanOrEqual(1);
    expect(Math.abs(down.h - (up.h * 3) / 4)).toBeLessThanOrEqual(2);
  });

  it("keeps its scale with extreme, equal and null values", () => {
    const big = bar([3, 3_000_000], 1);
    expect(big.h).toBeGreaterThan(150);
    const [a, b] = [bar([7, 7], 0), bar([7, 7], 1)];
    expect(a).toEqual(b);
    expect(bar([0, 5], 1).h).toBeGreaterThan(150);
    for (const kind of ["bars", "line"] as const)
      for (const values of [
        [0, 5],
        [-3, 4],
        [3, 3_000_000],
        [7, 7],
        [0, 0],
        [-2, -9],
      ]) {
        const items = values.map((value, k) => ({ label: `n${k}`, value }));
        const c: MotionContent = { model: "chart", kind, items, unit: "" };
        expectHeld(shot(graphic(c, f.box), 140, f), f, f.box, `${kind} ${values}`);
      }
  });

  it("never runs a line across a number", () => {
    const frame = FRAMES[1] as Frame;
    const items = [12, 30, 65, 22, 41, 8].map((value, k) => ({ label: `n${k}`, value }));
    for (const emphasize of [1, 3, 4]) {
      const c: MotionContent = { model: "chart", kind: "line", items, unit: "%", emphasize };
      const px = shot(graphic(c, frame.box), 170, frame);
      const row = (y: number) =>
        Array.from({ length: frame.W }, (_, x) => x).filter((x) => yellow(px, (y * frame.W + x) * 4));
      // The number is the first thing in yellow from the top; its dot is lower.
      let y = 0;
      while (row(y).length === 0) y++;
      const [top, xs] = [y, [] as number[]];
      for (let on = row(y); on.length > 0; on = row(++y)) xs.push(...on);
      expect(y - top).toBeGreaterThan(15);
      let white = 0;
      for (let v = top; v < y; v++)
        for (let x = Math.min(...xs); x <= Math.max(...xs); x++) {
          const at = (v * frame.W + x) * 4;
          if ([0, 1, 2, 3].every((k) => (px[at + k] as number) > 225)) white++;
        }
      expect(white, `n${emphasize}`).toBeLessThan(8);
    }
  });

  it("writes numbers in the language spoken", () => {
    const c: MotionContent = {
      model: "chart",
      kind: "bars",
      items: [
        { label: "a", value: 1234.5 },
        { label: "b", value: 2 },
      ],
      unit: "%",
    };
    for (const content of [c, { model: "ring", percent: 12.5 } as const]) {
      const [fr, en] = ["fr", "en"].map((language) => shot(graphic(content, f.box), 140, f, { language }));
      expect(same(fr as Uint8ClampedArray, en as Uint8ClampedArray), content.model).toBe(false);
    }
  });
});

describe("ring", () => {
  it("covers the share of the circle that is said, no more", () => {
    const f = FRAMES[0] as Frame;
    const lit = (percent: number, t = 140) => {
      const px = shot(graphic({ model: "ring", percent }, f.box), t, f);
      const at = { x0: f.W, x1: 0, y0: f.H, y1: 0 };
      for (let y = 0; y < f.H; y++)
        for (let x = 0; x < f.W; x++)
          if ((px[(y * f.W + x) * 4 + 3] as number) > 128) {
            at.x0 = Math.min(at.x0, x);
            at.x1 = Math.max(at.x1, x);
            at.y0 = Math.min(at.y0, y);
            at.y1 = Math.max(at.y1, y);
          }
      const [cx, cy, r] = [(at.x0 + at.x1) / 2, (at.y0 + at.y1) / 2, (at.x1 - at.x0) / 2];
      // Looked at past the number, one ray per twentieth of the circle.
      return Array.from({ length: 20 }, (_, k) => {
        const a = ((k + 0.5) / 20) * 2 * Math.PI - Math.PI / 2;
        for (let d = 0.78 * r; d < r; d++)
          if (yellow(px, (Math.round(cy + d * Math.sin(a)) * f.W + Math.round(cx + d * Math.cos(a))) * 4))
            return true;
        return false;
      }).filter(Boolean).length;
    };
    expect([0, 25, 50, 100].map((p) => lit(p))).toEqual([0, 5, 10, 20]);
    expect(lit(100, FROM + 9)).toBeLessThan(20);
  });
});

describe("in place of the shot, on what is under it", () => {
  const [W, H] = [270, 480];
  const box = { x: 0.2, y: 0.4, w: 0.6, h: 0.3 };
  const g = graphic(SAMPLES.checklist, box, { zone: "full" });
  type Under = "shot" | "veil";
  /** The graphic over a picture. */
  const over = (
    picture: ((ctx: CanvasRenderingContext2D) => void) | undefined,
    o: { theme?: string; under?: Under; t?: number; image?: Image; cache?: BlockCache; drift?: boolean } = {},
  ) => {
    const ctx = createCanvas(W, H).getContext("2d");
    picture?.(ctx);
    drawMotion({
      ctx,
      g,
      theme: themeOf(registry, o.theme ?? "magazine@1"),
      t: o.t ?? 140,
      W,
      H,
      fps: FPS,
      cache: o.cache ?? new BlockCache(),
      ...(o.under && { under: o.under }),
      ...(o.image && { image: o.image }),
      ...(o.drift && { drift: o.drift }),
    });
    return ctx.getImageData(0, 0, W, H).data;
  };
  const plainOf = (fill: string) => (ctx: CanvasRenderingContext2D) => {
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, W, H);
  };
  /** Bright on the left, dark on the right, with fine stripes. */
  const stripes = (ctx: CanvasRenderingContext2D) => {
    plainOf("#000000")(ctx);
    ctx.fillStyle = "#FFFFFF";
    for (let y = 0; y < H; y += 8) ctx.fillRect(0, y, W / 2, 4);
  };
  const at = (px: Uint8ClampedArray, x: number, y: number) => {
    const i = (Math.round(y * (H - 1)) * W + Math.round(x * (W - 1))) * 4;
    return [...px.slice(i, i + 4)] as [number, number, number, number];
  };
  const luminance = ([r, g, b]: readonly number[]) => {
    const lin = (v = 0) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));

  it("the shot, blurred and darkened: it follows the picture under it, and nothing else", () => {
    const px = over(stripes, { under: "shot" });
    expect(same(over(stripes, { under: "shot" }), px)).toBe(true);
    expect(same(over(plainOf("#808080"), { under: "shot" }), px)).toBe(false);
    // The same whatever was drawn before with the same cache.
    const cache = new BlockCache();
    over(plainOf("#FF0000"), { under: "shot", t: 130, cache });
    expect(same(over(stripes, { under: "shot", cache }), px)).toBe(true);
    // Opaque, still bright on one side; the stripes cannot be told, nor the edge between the sides.
    const [left, right] = [at(px, 0.1, 0.25), at(px, 0.9, 0.25)];
    expect([left[3], right[3]]).toEqual([255, 255]);
    expect(left[0]).toBeGreaterThan(right[0] + 20);
    for (let x = 1; x < W; x++)
      expect(Math.abs((px[(120 * W + x) * 4] ?? 0) - (px[(120 * W + x - 1) * 4] ?? 0))).toBeLessThan(5);
    for (let y = 40; y < 180; y++)
      expect(Math.abs((px[(y * W + 20) * 4] ?? 0) - (px[((y - 1) * W + 20) * 4] ?? 0))).toBeLessThan(4);
  });

  it("keeps white, yellow and the theme's colours above 4.5:1 on a white shot, darker at the corners", async () => {
    const white = plainOf("#FFFFFF");
    for (const theme of THEMES)
      for (const under of ["shot", "veil"] as const) {
        const px = over(white, { theme, under });
        const { text, accent } = themeOf(registry, theme);
        const middle = luminance(at(px, 0.5, 0.36));
        for (const colour of ["#FFFFFF", "#FFE14D", text, accent])
          expect(
            (luminance(rgb(colour)) + 0.05) / (middle + 0.05),
            `${theme} ${under} ${colour}`,
          ).toBeGreaterThanOrEqual(4.5);
        for (const [x, y] of [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ] as const)
          expect(luminance(at(px, x, y))).toBeLessThan(0.8 * middle);
        await breathe();
      }
  });

  it("comes in and goes as the panel does", () => {
    const grey = plainOf("#C0C0C0");
    for (const under of ["shot", "veil"] as const) {
      // Up from the bottom behind its strip, then the shot again.
      const rising = over(grey, { under, t: FROM + 1 });
      expect(at(rising, 0.02, 0.02)).toEqual([192, 192, 192, 255]);
      expect(at(rising, 0.5, 0.99)[0]).toBeLessThan(130);
      expect(at(over(grey, { under, t: TO - 0.01 }), 0.02, 0.5)[0]).toBeGreaterThan(185);
      const calm = at(over(grey, { under, theme: "minimal@1", t: FROM + 6 }), 0.5, 0.3)[0];
      expect(calm).toBeLessThan(180);
      expect(calm).toBeGreaterThan(at(over(grey, { under, theme: "minimal@1" }), 0.5, 0.3)[0]);
    }
  });

  it("a half-transparent darkening alone, for a layer laid over the shot later", () => {
    const px = over(undefined, { under: "veil" });
    const [, , , alpha] = at(px, 0.5, 0.36);
    expect(alpha).toBeGreaterThan(150);
    expect(alpha).toBeLessThan(230);
    // Without being told, it takes nothing for granted: a plain panel.
    expect(at(over(undefined), 0.5, 0.36)[3]).toBe(255);
  });

  it("a picture of the subject, when there is one, keeps its place", async () => {
    const image = await loadImage(
      (() => {
        const canvas = createCanvas(64, 48);
        const c = canvas.getContext("2d");
        c.fillStyle = "#FF0000";
        c.fillRect(0, 0, 64, 48);
        return canvas.toBuffer("image/png");
      })(),
    );
    expect(same(over(stripes, { under: "shot", image }), over(undefined, { image }))).toBe(true);
  });

  it("nothing it draws stands frozen for 1.5 s", () => {
    const title = (style: string) => ({
      ...{ id: `t-${style}`, type: "title", style, fromFrame: 0, toFrame: 240 },
      lines: [{ accent: true, words: [{ text: "MOVING", fromFrame: 0 }] }],
    });
    for (const one of [{ ...g, fromFrame: 0, toFrame: 240 }, title("over"), title("full")]) {
      const parsed = parseEdl({
        version: "1.7.0",
        output: { format: "short", width: W, height: H, fps: FPS, video: { bitrateMbps: 4 }, audio: {} },
        sources: { s: { path: "s.png", still: true, hasAudio: false } },
        video: [{ id: "m", clips: [{ id: "c", source: "s", in: 0, out: 8, at: 0 }] }],
        graphics: [one],
      });
      if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
      const at = (t: number, theme = "editorial@1") => {
        const ctx = createCanvas(W, H).getContext("2d");
        new GraphicsPainter(parsed.edl, W, H, themeOf(registry, theme)).draw(ctx, t);
        return ctx.getImageData(0, 0, W, H).data;
      };
      expect(same(at(150), at(195)), one.id).toBe(false);
    }
  });

  it("the painter is told what is under it", () => {
    const parsed = parseEdl({
      version: "1.6.0",
      output: { format: "short", width: W, height: H, fps: FPS, video: { bitrateMbps: 4 }, audio: {} },
      sources: { s: { path: "s.png", still: true, hasAudio: false } },
      video: [{ id: "m", clips: [{ id: "c", source: "s", in: 0, out: 8, at: 0 }] }],
      graphics: [g],
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const painted = (under?: Under) => {
      const ctx = createCanvas(W, H).getContext("2d");
      stripes(ctx);
      const theme = themeOf(registry, "magazine@1");
      new GraphicsPainter(parsed.edl, W, H, theme, undefined, under).draw(ctx, 140);
      return ctx.getImageData(0, 0, W, H).data;
    };
    for (const under of [undefined, "shot", "veil"] as const)
      expect(same(painted(under), over(stripes, { drift: true, ...(under && { under }) }))).toBe(true);
  });
});

describe.each([
  { W: 1080, H: 1920, box: { x: 0.147, y: 0.14, w: 0.667, h: 0.477 }, captions: 0.042 * 1920 },
  { W: 1920, H: 1080, box: { x: 0.104, y: 0.05, w: 0.792, h: 0.74 }, captions: 0.05 * 1080 },
])("in place of the shot in $W x $H", ({ W, H, box, captions }) => {
  /** The end of a stroke by hand, or of a leaning letter. */
  const edge = 0.005 * W;
  const LISTS: MotionContent[] = [
    // All of its circle is bright.
    { ...SAMPLES.ring, percent: 100 },
    { model: "swap", prefix: "It's been", options: ["an honor", "a challenge"], suffix: "" },
    {
      model: "checklist",
      title: "Their way",
      items: ["How quickly they turn things around", "How innovative they can be"],
    },
    {
      model: "chart",
      kind: "line",
      items: ["Janvier", "Février", "Mars", "Avril"].map((label, i) => ({ label, value: 20 + 9 * i })),
      unit: "abonnés gagnés",
    },
  ];
  /** The bright pixels, as shares of the box: a black panel does not count. */
  const ink = (c: MotionContent, name: string, t = 150) => {
    const g = graphic(c, box, { zone: "full" });
    const cache = new BlockCache();
    const ctx = createCanvas(W, H).getContext("2d");
    const theme = { ...themeOf(registry, name), background: "#000000" };
    drawMotion({ ctx, g, theme, t, W, H, fps: FPS, cache });
    const px = ctx.getImageData(0, 0, W, H).data;
    let [x0, x1, y0, y1] = [W, 0, H, 0];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        if (Math.max(px[i] as number, px[i + 1] as number, px[i + 2] as number) < 100) continue;
        [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
      }
    const [bx, by, bw, bh] = [box.x * W, box.y * H, box.w * W, box.h * H];
    const sizes: number[] = [];
    const walk = (v: unknown) => {
      if (Array.isArray(v)) for (const one of v) walk(one);
      else if (v && typeof v === "object") {
        const { block } = v as { block?: { fontPx: number } };
        if (block) sizes.push(block.fontPx);
        else for (const one of Object.values(v)) walk(one);
      }
    };
    walk(
      cache.get(g, "layout", () => {
        throw new Error("no layout");
      }),
    );
    const out = Math.max(bx - x0, x1 - bx - bw, by - y0, y1 - by - bh);
    return { w: (x1 - x0) / bw, h: (y1 - y0) / bh, out, sizes };
  };

  it("fills the width it is given, or the height, and writes nothing smaller than the captions", async () => {
    for (const theme of THEMES)
      for (const c of [...DRAWN.filter((one) => !["ring", "map"].includes(one.model)), ...LISTS]) {
        const { w, h, out, sizes } = ink(c, theme);
        const name = `${theme} ${nameOf(c)}`;
        expect(W < H ? w : Math.max(w, h), name).toBeGreaterThan(0.8);
        expect(out, name).toBeLessThanOrEqual(edge);
        expect(Math.min(...sizes), name).toBeGreaterThan(0.98 * captions);
        await breathe();
      }
  });

  it("gives every option of a swap the size of the longest", () => {
    const c: MotionContent = { model: "swap", prefix: "", options: ["nnn", "nnnnnnnnnnnn"], suffix: "" };
    // Three frames before the second cue, then long after it.
    const [short, long] = [ink(c, "minimal@1", FROM + 30), ink(c, "minimal@1", 150)];
    expect(long.w).toBeGreaterThan(3 * short.w);
    expect(Math.abs(long.h - short.h) * box.h * H).toBeLessThanOrEqual(2);
  });

  it("keeps the longest texts in its area", async () => {
    for (const theme of ["magazine@1", "cinema-bold@1"])
      for (const [k, c] of HARD.entries()) {
        expect(ink(c, theme).out, `${theme} ${k} ${c.model}`).toBeLessThanOrEqual(edge);
        await breathe();
      }
  });
});

describe("the caption of a headline", () => {
  const caption = "Une leçon de rythme";
  const lines = [{ text: "HHH", voice: "display" as const }];
  /** First and last rows of ink in each group of rows, over the shot's place left empty. */
  const groups = (c: MotionContent, zone: "over" | "full", f: Frame) => {
    const { W, H } = f;
    const g = graphic(c, { x: 0.1, y: 0.2, w: 0.8, h: 0.5 }, { zone });
    const ctx = createCanvas(W, H).getContext("2d");
    drawMotion({
      ctx,
      g,
      theme: { ...themeOf(registry, "cinema-bold@1"), background: "#000000", text: "#00FF00" },
      t: 150,
      W,
      H,
      fps: FPS,
      cache: new BlockCache(),
    });
    const px = ctx.getImageData(0, 0, W, H).data;
    const found: [number, number][] = [];
    let gap = 99;
    for (let y = 0; y < H; y++) {
      let ink = false;
      for (let x = 0; x < W && !ink; x++) ink = (px[(y * W + x) * 4 + 1] ?? 0) > 200;
      if (!ink) gap++;
      else {
        if (gap > 12) found.push([y, y]);
        (found.at(-1) as [number, number])[1] = y;
        gap = 0;
      }
    }
    return found;
  };

  it.each(FRAMES)("stays with the title in $W x $H, the group in the middle", (f) => {
    const c: MotionContent = { model: "headline", lines, caption, align: "center" };
    for (const zone of ["full", "over"] as const) {
      const [title, foot, ...rest] = groups(c, zone, f) as [[number, number], [number, number]];
      expect(rest).toEqual([]);
      // About the size of its text: its ink, from the capital to the tail of the « y », is as high.
      const size = foot[1] - foot[0];
      expect((foot[0] - title[1]) / size, zone).toBeGreaterThan(0.6);
      expect((foot[0] - title[1]) / size, zone).toBeLessThan(1.5);
      expect(Math.abs((title[0] + foot[1]) / 2 - 0.45 * f.H), zone).toBeLessThan(0.02 * f.H);
    }
  });
});

describe("in the graphics of an edit", () => {
  const [W, H] = [270, 480];
  const edlOf = (graphics: object[], output: object = {}) => {
    const parsed = parseEdl({
      version: "1.6.0",
      output: {
        format: "short",
        width: W,
        height: H,
        fps: FPS,
        video: { bitrateMbps: 4, preset: "veryfast", crf: 20 },
        audio: {},
        ...output,
      },
      sources: { s: { path: "s.png", still: true, hasAudio: false } },
      video: [{ id: "main", clips: [{ id: "c1", source: "s", in: 0, out: 6, at: 0 }] }],
      graphics,
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    return parsed.edl;
  };
  const drawn = (painter: GraphicsPainter, t: number) => {
    const ctx = createCanvas(W, H).getContext("2d");
    painter.draw(ctx, t);
    return ctx.getImageData(0, 0, W, H).data;
  };

  it("is drawn in the « magazine » theme when the edit has none", () => {
    const edl = edlOf([graphic(SAMPLES.ring, (FRAMES[0] as Frame).box)]);
    const plain = drawn(new GraphicsPainter(edl, W, H), 140);
    const magazine = drawn(new GraphicsPainter(edl, W, H, themeOf(registry, "magazine@1")), 140);
    const cinema = drawn(new GraphicsPainter(edl, W, H, themeOf(registry, "cinema@1")), 140);
    expect(plain.some((v) => v > 0)).toBe(true);
    expect(same(plain, magazine)).toBe(true);
    expect(same(plain, cinema)).toBe(false);
  });

  it("stands on its picture, darkened by 55 %, or on the theme's panel when it cannot be read", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-motion-"));
    const red = createCanvas(64, 48);
    const rc = red.getContext("2d");
    rc.fillStyle = "#FF0000";
    rc.fillRect(0, 0, 64, 48);
    await writeFile(join(dir, "red.png"), red.toBuffer("image/png"));
    const full = (background: string) =>
      edlOf([graphic(SAMPLES.headline, { x: 0, y: 0, w: 1, h: 1 }, { zone: "full", background })]);
    const corner = async (background: string) => {
      const painter = new GraphicsPainter(full(background), W, H);
      const warnings: string[] = [];
      await painter.load(dir, (m) => warnings.push(m));
      return { warnings, px: [...drawn(painter, 140).slice(0, 4)] };
    };
    const { px, warnings } = await corner("red.png");
    expect(warnings).toEqual([]);
    expect(Math.abs((px[0] as number) - 255 * 0.45)).toBeLessThanOrEqual(3);
    expect(px.slice(1)).toEqual([0, 0, 255]);
    const missing = await corner("absent.png");
    expect(missing.warnings.join()).toMatch(/absent\.png/);
    expect(missing.px[3]).toBe(255);
    expect(Math.max(...missing.px.slice(0, 3))).toBeLessThan(60);
  });
});
