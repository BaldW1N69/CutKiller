import type { FontRef, ThemeParams } from "@cutkiller/core";
import { PresetRegistry, themeOf } from "@cutkiller/style";
import { type CanvasRenderingContext2D, createCanvas } from "canvas";
import { describe, expect, it } from "vitest";
import { formatCount } from "../src";
import {
  BlockCache,
  blockAt,
  capHeight,
  drawBlock,
  drawLive,
  drawText,
  entrance,
  fitText,
  fontCss,
  formatNumber,
  marker,
  panel,
  registerFonts,
  SHADOW_PAD,
  shadowOf,
  sizeForXHeight,
  strokeReveal,
  textWidth,
} from "../src/motion/kit";

const registry = await PresetRegistry.load();
const themes = ["magazine", "minimal", "cinema", "cinema-bold"].map((n) => themeOf(registry, `${n}@1`));
const fonts = [...new Map(themes.flatMap((t) => [t.display, t.accentFont]).map((f) => [f.file, f])).values()];
registerFonts(fonts);
const [magazine] = themes as [ThemeParams, ...ThemeParams[]];
const inter = magazine.display;

const canvas = (w: number, h: number) => createCanvas(w, h).getContext("2d");
type Bounds = { x0: number; y0: number; x1: number; y1: number; n: number };
/** Bounds and count of the pixels painted on a transparent canvas. */
const ink = (ctx: CanvasRenderingContext2D, min = 40): Bounds => {
  const { width: w, height: h } = ctx.canvas;
  const d = ctx.getImageData(0, 0, w, h).data;
  const b = { x0: w, y0: h, x1: -1, y1: -1, n: 0 };
  for (let i = 3; i < d.length; i += 4) {
    if ((d[i] as number) < min) continue;
    const x = ((i - 3) / 4) % w;
    const y = Math.floor((i - 3) / 4 / w);
    b.x0 = Math.min(b.x0, x);
    b.x1 = Math.max(b.x1, x);
    b.y0 = Math.min(b.y0, y);
    b.y1 = Math.max(b.y1, y);
    b.n++;
  }
  return b;
};
const pixels = (draw: (ctx: CanvasRenderingContext2D) => void, w = 200, h = 100) => {
  const ctx = canvas(w, h);
  draw(ctx);
  return Buffer.from(ctx.getImageData(0, 0, w, h).data);
};

describe("numbers", () => {
  it("writes them as the language does, with a no-break space every font has", () => {
    expect(formatNumber(1234.5, 1, "fr")).toBe("1\u00a0234,5");
    expect(formatNumber(1234.5, 1, "en")).toBe("1,234.5");
    expect(formatNumber(1234.5, 1, "de")).toBe("1.234,5");
    expect(formatNumber(2, 1, "fr")).toBe("2,0");
    for (const l of ["fr", "sv", "pl", "nb", "de", "es"])
      expect(formatNumber(-12345678.9, 1, l), l).not.toMatch(/[\u2000-\u200f\u202f]/);
  });
  it("is unchanged without a language", () => {
    for (const [v, d] of [
      [1234.5, 1],
      [-42, 0],
      [1e6, 0],
    ] as const)
      expect(formatNumber(v, d)).toBe(formatCount(v, d));
  });
  it("does not depend on the machine for a language it does not know, nor count through « -0 »", () => {
    expect(formatNumber(1234.5, 1, "zzz")).toBe("1,234.5");
    expect(formatNumber(1234.5, 1, "ar")).toMatch(/^[\d.,]+$/);
    expect(formatNumber(-0.2, 0, "en")).toBe("0");
  });
});

describe("text", () => {
  const draw = (font: FontRef, text: string) =>
    pixels((ctx) => drawText(ctx, text, 10, 70, { font, px: 60, tracking: 0, fill: "#fff" }), 90, 100);

  it("draws every French character in the six fonts", () => {
    for (const font of fonts) {
      const missing = draw(font, "\uffff");
      for (const c of "àâäçéèêëîïôöùûüÿœæ€«»’") {
        const glyph = draw(font, c);
        expect(glyph.some((v) => v > 0) && !glyph.equals(missing), `${font.file} ${c}`).toBe(true);
      }
    }
  });

  it("never mixes two weights of a family", () => {
    const seen = fonts.map((f) => draw(f, "a").toString("latin1"));
    expect(new Set(seen).size).toBe(fonts.length);
  });

  it("spaces the letters and keeps the kerning", () => {
    const ctx = canvas(400, 100);
    const natural = textWidth(ctx, "AVA", inter, 60, 0);
    const alone = ["A", "V", "A"].reduce((s, c) => s + textWidth(ctx, c, inter, 60, 0), 0);
    expect(natural).toBeLessThan(alone - 2);
    expect(textWidth(ctx, "AVA", inter, 60, 0.1)).toBeCloseTo(natural + 2 * 6, 5);
    // Placed letter by letter, a kerned pair spans what it spans in one go.
    const span = (tracking: number) => {
      const c = canvas(400, 100);
      drawText(c, "AVA", 20, 80, { font: inter, px: 60, tracking, fill: "#fff" });
      return ink(c).x1 - ink(c).x0;
    };
    expect(Math.abs(span(1e-6) - span(0))).toBeLessThanOrEqual(1);
    expect(Math.abs(span(0.1) - span(0) - 12)).toBeLessThanOrEqual(1);
  });

  it("does not split an accent written apart from its letter", () => {
    const ctx = canvas(200, 100);
    expect(textWidth(ctx, "e\u0301", inter, 60, 0.5)).toBeCloseTo(textWidth(ctx, "é", inter, 60, 0), 0);
  });

  it("leaves joined scripts whole", () => {
    const ctx = canvas(200, 100);
    expect(textWidth(ctx, "سلام", inter, 60, 0.5)).toBe(textWidth(ctx, "سلام", inter, 60, 0));
  });

  const LONG = "Anticonstitutionnellement";
  it.each([
    [`${LONG} vôtre`, 300, 400],
    [LONG.toUpperCase(), 120, 60],
    ["ÉLÈVE ÂGÉ, ÇA GÊNE À JAMAIS", 400, 90],
    ["« L’œuvre » 🚀 d’été gjpqy", 500, 200],
  ])("fits « %s » in its frame, nothing cut", (text, w, h) => {
    for (const t of themes) {
      const pad = 40;
      const ctx = canvas(w + 2 * pad, h + 2 * pad);
      const block = fitText(
        ctx,
        text,
        t.display,
        { w, h },
        {
          maxPx: 120,
          tracking: t.tracking,
          leading: t.leading,
          maxLines: 3,
        },
      );
      expect(block.lines.map((l) => l.text).join(" ")).toBe(text);
      expect(block.lines.length).toBeLessThanOrEqual(3);
      expect(block.w).toBeLessThanOrEqual(w);
      expect(block.h).toBeLessThanOrEqual(h);
      for (const l of block.lines) {
        expect(l.width).toBeLessThanOrEqual(w);
        drawText(ctx, l.text, pad + l.x, pad + l.baseline, {
          font: t.display,
          px: block.fontPx,
          tracking: t.tracking,
          fill: "#fff",
        });
      }
      const b = ink(ctx, 128);
      // Two pixels for italics and round letters, which overhang their advance a little.
      expect(b.x0).toBeGreaterThanOrEqual(pad - 2);
      expect(b.x1).toBeLessThanOrEqual(pad + w + 2);
      expect(b.y0).toBeGreaterThanOrEqual(pad - 1);
      expect(b.y1).toBeLessThanOrEqual(pad + h + 1);
    }
  });

  it("uses the size asked when there is room, and keeps a no-break space whole", () => {
    const ctx = canvas(10, 10);
    const o = { maxPx: 40, tracking: 0, leading: 1, maxLines: 3 };
    expect(fitText(ctx, "Oui", inter, { w: 900, h: 300 }, o)).toMatchObject({
      fontPx: 40,
      lines: [{ text: "Oui", x: 0 }],
    });
    const lines = fitText(ctx, "un total de 1\u00a0234\u00a0€", inter, { w: 190, h: 300 }, o).lines;
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.some((l) => l.text.includes("1\u00a0234\u00a0€"))).toBe(true);
    expect(fitText(ctx, "  ", inter, { w: 10, h: 10 }, o)).toMatchObject({ lines: [], w: 0, h: 0 });
  });

  it("casts a soft shadow around the block, larger than it", () => {
    const block = blockAt(canvas(1, 1), "Ombre", inter, 60, 0);
    const shadow = shadowOf(block, inter);
    const pad = Math.ceil(SHADOW_PAD * 60);
    expect(shadow.width).toBe(Math.ceil(block.w) + 2 * pad);
    expect(shadow.height).toBe(Math.ceil(block.h) + 2 * pad);
    const b = ink(shadow.getContext("2d"), 8);
    expect(b.x0).toBeLessThan(pad);
    expect(b.x1).toBeGreaterThan(pad + block.w);
    // Soft, and faded out before the canvas ends.
    expect(b.x0).toBeGreaterThan(0);
    expect(b.y1).toBeLessThan(shadow.height - 1);
  });
});

describe("a context somebody else has used", () => {
  /** Everything a drawing before may have left behind. */
  const used = (ctx: CanvasRenderingContext2D) => {
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    ctx.font = "italic 7px serif";
    ctx.fillStyle = "#123456";
    return ctx;
  };
  const o = { maxPx: 60, tracking: 0.02, leading: 1.1, maxLines: 3 };

  it("measures the same, whatever its baseline, alignment, font, opacity and transform", () => {
    const measures: Record<string, (ctx: CanvasRenderingContext2D) => unknown> = {
      capHeight: (ctx) => capHeight(ctx, inter, 61),
      sizeForXHeight: (ctx) => sizeForXHeight(ctx, inter, 30),
      textWidth: (ctx) => textWidth(ctx, "Été gâché", inter, 61, 0.02),
      blockAt: (ctx) => blockAt(ctx, "Été gâché", inter, 61, 0.02),
      fitText: (ctx) => fitText(ctx, "Été gâché jamais", inter, { w: 200, h: 200 }, o),
    };
    for (const [name, measure] of Object.entries(measures)) {
      const fresh = measure(canvas(10, 10));
      const ctx = used(canvas(10, 10));
      ctx.globalAlpha = 0.3;
      ctx.scale(0.37, 0.37);
      ctx.rotate(0.2);
      expect(measure(ctx), name).toEqual(fresh);
      expect([ctx.textBaseline, ctx.textAlign, ctx.font], name).toEqual([
        "middle",
        "right",
        "italic 7px serif",
      ]);
    }
    // A capital stands on its baseline: about 0.73 of the size in Inter.
    expect(capHeight(used(canvas(10, 10)), inter, 100)).toBeCloseTo(73, -0.5);
  });

  it("draws the same, and is left as it was", () => {
    const style = { font: inter, tracking: 0.02, fill: "#ffffff" };
    const block = blockAt(canvas(1, 1), "Été", inter, 40, 0.02);
    const draws: Record<string, (ctx: CanvasRenderingContext2D) => void> = {
      drawText: (ctx) => drawText(ctx, "Été", 40, 60, { ...style, px: 40 }),
      drawBlock: (ctx) =>
        drawBlock(ctx, block, 40, 30, { ...style, shadow: { cache: new BlockCache(), owner: {} } }),
      drawLive: (ctx) =>
        drawLive(ctx, "12", 40, 60, { ...style, px: 40, shadow: { cache: new BlockCache(), owner: {} } }),
    };
    for (const [name, draw] of Object.entries(draws)) {
      const after = pixels((ctx) => {
        draw(used(ctx));
        expect([ctx.textBaseline, ctx.textAlign, ctx.font, ctx.fillStyle], name).toEqual([
          "middle",
          "right",
          "italic 7px serif",
          "#123456",
        ]);
      });
      expect(after.equals(pixels(draw)), name).toBe(true);
    }
  });
});

describe("a text without room", () => {
  const o = { maxPx: 40, tracking: 0.02, leading: 1, maxLines: 2 };

  it("comes back whole at the smallest size, never huge nor in a font that does not exist", () => {
    const ctx = canvas(10, 10);
    for (const area of [
      { w: 0, h: 100 },
      { w: -50, h: 100 },
      { w: 100, h: 0 },
      { w: 100, h: -50 },
      { w: 0, h: 0 },
      { w: Number.NaN, h: 100 },
    ]) {
      const block = fitText(ctx, "trois petits mots", inter, area, o);
      const name = JSON.stringify(area);
      expect(block.fontPx, name).toBe(1);
      expect(block.lines.map((l) => l.text).join(" "), name).toBe("trois petits mots");
      expect(block.w, name).toBeLessThan(20);
      expect(block.h, name).toBeLessThan(10);
    }
  });

  it("holds a size of zero or less at the smallest one", () => {
    const ctx = canvas(10, 10);
    for (const maxPx of [0, -40, Number.NaN, Number.POSITIVE_INFINITY]) {
      const block = fitText(ctx, "mot", inter, { w: 100, h: 100 }, { ...o, maxPx });
      expect(block.fontPx, `${maxPx}`).toBe(1);
      expect(blockAt(ctx, "mot", inter, maxPx, 0).fontPx, `${maxPx}`).toBe(1);
      expect(fontCss(inter, maxPx), `${maxPx}`).toMatch(/ [\d.]*[1-9][\d.]*px /);
    }
    expect(shadowOf(blockAt(ctx, "mot", inter, -40, 0), inter).width).toBeLessThan(20);
  });
});

describe("fonts", () => {
  it("knows a file by its path, whatever name a theme gives it", () => {
    const renamed = { ...inter, family: "Autre nom", weight: 400 };
    const width = textWidth(canvas(1, 1), "Mesure", inter, 60, 0);
    registerFonts([renamed]);
    expect(fontCss(renamed, 60)).toBe(fontCss(inter, 60));
    expect(textWidth(canvas(1, 1), "Mesure", renamed, 60, 0)).toBe(width);
    expect(textWidth(canvas(1, 1), "Mesure", inter, 60, 0)).toBe(width);
  });

  it("tells two files of the same name apart", () => {
    const [a, b] = [inter, fonts.find((f) => f.family !== inter.family)] as [FontRef, FontRef];
    expect(fontCss({ ...b, family: a.family, weight: a.weight, italic: a.italic }, 60)).not.toBe(
      fontCss(a, 60),
    );
  });
});

describe("what is kept between frames", () => {
  it("is made once per graphic, until the graphic leaves", () => {
    const cache = new BlockCache();
    let made = 0;
    // Two graphics may bear the same id: they are told apart all the same.
    const [a, b] = [{ id: "g" }, { id: "g" }];
    const get = (owner: object) => cache.get(owner, "shadow", () => ++made);
    expect([get(a), get(a), get(b)]).toEqual([1, 1, 2]);
    cache.forget(a);
    expect([get(b), get(a)]).toEqual([2, 3]);
  });

  it("tells apart two blocks of the same words set otherwise", () => {
    const o = { maxPx: 30, tracking: 0, leading: 1, maxLines: 2 };
    const area = { w: 130, h: 90 };
    const set = (align: "left" | "center", leading: number) =>
      fitText(canvas(1, 1), "Longue ligne ici", inter, area, { ...o, align, leading });
    const shadow = { cache: new BlockCache(), owner: {} };
    const draw = (block: ReturnType<typeof set>, s: typeof shadow) =>
      pixels((ctx) => drawBlock(ctx, block, 30, 5, { font: inter, tracking: 0, fill: "#fff", shadow: s }));
    draw(set("left", 1), shadow);
    for (const block of [set("center", 1), set("left", 1.3)]) {
      expect(block.lines.length).toBe(2);
      expect(draw(block, shadow).equals(draw(block, { cache: new BlockCache(), owner: {} }))).toBe(true);
    }
  });
});

describe("shapes", () => {
  const box = { x: 40, y: 40, w: 120, h: 40 };
  const area = (draw: (ctx: CanvasRenderingContext2D) => void) => {
    const ctx = canvas(200, 120);
    draw(ctx);
    return ink(ctx);
  };

  it("reveals a stroke from its start to its end", () => {
    const pts = [
      [20, 60],
      [100, 60],
      [180, 60],
    ] as const;
    const at = (p: number) => area((ctx) => strokeReveal(ctx, pts, p, 6, "#fff"));
    expect(at(0).n).toBe(0);
    expect(at(0.5)).toMatchObject({ x0: 17 });
    expect(at(0.5).x1).toBeLessThan(105);
    expect(at(1).x1).toBeGreaterThan(178);
    expect(area((ctx) => strokeReveal(ctx, [], 1, 6, "#fff")).n).toBe(0);
  });

  it("draws the three marks where they belong, the same for the same seed", () => {
    const at = (kind: "underline" | "highlight" | "circle", p: number, seed = 3) =>
      area((ctx) => marker(ctx, kind, box, p, seed, "#FFE14D"));
    for (const kind of ["underline", "highlight", "circle"] as const) {
      expect(at(kind, 0).n, kind).toBe(0);
      expect(at(kind, 1).n, kind).toBeGreaterThan(at(kind, 0.4).n);
      expect(at(kind, 1), kind).toEqual(at(kind, 1));
      const other = pixels((ctx) => marker(ctx, kind, box, 1, 4, "#FFE14D"), 200, 120);
      expect(other.equals(pixels((ctx) => marker(ctx, kind, box, 1, 3, "#FFE14D"), 200, 120)), kind).toBe(
        false,
      );
    }
    expect(at("underline", 1).y0).toBeGreaterThan(box.y + box.h * 0.8);
    expect(at("highlight", 1).n).toBeGreaterThan(box.w * box.h * 0.8);
    const circle = at("circle", 1);
    expect(circle.x0).toBeLessThan(box.x);
    expect(circle.x1).toBeGreaterThan(box.x + box.w);
    expect(circle.y0).toBeLessThan(box.y);
    expect(circle.y1).toBeGreaterThan(box.y + box.h);
    // Around the box, not over it.
    const inside = canvas(200, 120);
    marker(inside, "circle", box, 1, 3, "#FFE14D");
    const d = inside.getImageData(box.x + 6, box.y + 6, box.w - 12, box.h - 12).data;
    expect(d.every((v) => v === 0)).toBe(true);
  });

  it("brings in a panel in the theme's background", () => {
    expect(area((ctx) => panel(ctx, box, magazine, 0)).n).toBe(0);
    const ctx = canvas(200, 120);
    panel(ctx, box, magazine, 1);
    expect([...ctx.getImageData(100, 60, 1, 1).data.slice(0, 3)]).toEqual([0x11, 0x11, 0x11]);
    expect(ink(ctx)).toMatchObject({ x0: 40, x1: 159, y0: 40, y1: 79 });
  });
});

describe("entrances", () => {
  it("starts « still » already in place", () => {
    expect(entrance("still", 0)).toEqual({ opacity: 1, dy: 0, scale: 1 });
  });
  it("brings the others in within half a second, « calm » without any rebound", () => {
    for (const pace of ["lively", "calm"] as const) {
      expect(entrance(pace, 0).opacity).toBe(0);
      expect(entrance(pace, 0.5)).toEqual({ opacity: 1, dy: 0, scale: 1 });
    }
    const calm = Array.from({ length: 50 }, (_, i) => entrance("calm", i / 100));
    expect(calm.every((e) => e.scale === 1 && e.dy >= 0)).toBe(true);
    expect(
      Math.max(...Array.from({ length: 50 }, (_, i) => entrance("lively", i / 100).scale)),
    ).toBeGreaterThan(1);
  });
  it("shows nothing before its time", () => {
    for (const pace of ["lively", "calm", "still"] as const) expect(entrance(pace, -0.01).opacity).toBe(0);
  });
});
