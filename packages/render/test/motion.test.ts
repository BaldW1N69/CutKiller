import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Box,
  cueCount,
  type MotionContent,
  type MotionGraphic,
  type MotionModel,
  parseEdl,
} from "@cutkiller/core";
import { PresetRegistry, themeOf } from "@cutkiller/style";
import { createCanvas } from "canvas";
import { describe, expect, it } from "vitest";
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

const SAMPLES: { [M in MotionModel]: Extract<MotionContent, { model: M }> } = {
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

describe.each(FRAMES)("motion drawings in $W x $H", (f) => {
  it.each(EVERY.map((c) => [nameOf(c), c] as const))("%s: only while it is on, in its box", (name, c) => {
    const g = graphic(c, f.box);
    for (const t of [0, FROM - 0.01, TO, TO + 10])
      expect(
        shot(g, t, f).every((v) => v === 0),
        `${name} t=${t}`,
      ).toBe(true);
    for (const theme of THEMES)
      for (const t of [FROM + 17, FROM + 22, 140, TO - 3])
        expectHeldOrFaint(shot(g, t, f, { theme }), f, `${theme} ${name} t=${t}`);
    for (const theme of THEMES) expectHeld(shot(g, 140, f, { theme }), f, f.box, `${theme} ${name}`);
  });

  it.each(EVERY.map((c) => [nameOf(c), c] as const))("%s: the same picture for the same time", (_, c) => {
    const g = graphic(c, f.box);
    const cache = new BlockCache();
    for (const t of [FROM + 16, FROM + 40, 140]) {
      const fresh = shot(g, t, f);
      shot(g, t + 7, f, { cache });
      expect(same(shot(g, t, f, { cache }), fresh)).toBe(true);
    }
  });

  it.each(EVERY.map((c) => [nameOf(c), c] as const))("%s: something happens at each cue", (name, c) => {
    const g = graphic(c, f.box);
    for (const theme of THEMES)
      for (const cue of g.cues)
        expect(
          same(shot(g, cue - 1, f, { theme }), shot(g, cue + 0.3 * FPS, f, { theme })),
          `${theme} ${name} cue ${cue}`,
        ).toBe(false);
  });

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
  it("holds the longest texts, the longest word, accents and emoji", () => {
    for (const [k, c] of HARD.entries())
      for (const theme of ["magazine@1", "cinema-bold@1"])
        for (const t of [70, 145])
          expectHeld(shot(graphic(c, f.box), t, f, { theme }), f, f.box, `${k} ${c.model} ${theme} t=${t}`);
  });

  it("covers the whole frame in place of the shot", () => {
    for (const c of EVERY)
      for (const theme of THEMES) {
        const px = shot(graphic(c, { x: 0, y: 0, w: 1, h: 1 }, { zone: "full" }), 140, f, { theme });
        let clear = 0;
        for (let i = 3; i < px.length; i += 4) if ((px[i] as number) < 255) clear++;
        expect(clear, `${theme} ${nameOf(c)}`).toBe(0);
      }
  });

  /** On the way in and out: in the box as well, whatever is moving. */
  function expectHeldOrFaint(px: Uint8ClampedArray, frame: Frame, name: string) {
    const s = spread(px, frame, frame.box);
    expect(s.outside, `${name}: outside`).toBe(0);
    expect(s.edge, `${name}: edge`).toBeLessThan(48);
  }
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
