/**
 * Drawing kit of the motion graphics: fitted and letter-spaced text, soft shadows,
 * hand-drawn marks, paces. Everything is a pure function of its arguments; lengths
 * and boxes are in pixels of the current transform.
 */
import { fontFace } from "@cutkiller/captions";
import { type Box, easeProgress, type FontRef, type NamedEase, type ThemeParams } from "@cutkiller/core";
import { rng } from "@cutkiller/motion";
import { type Canvas, type CanvasRenderingContext2D, createCanvas } from "canvas";

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const ease = (name: NamedEase, p: number) => easeProgress(name, clamp01(p), 0.35);

/** A person and the drawing they make room for move as one: the same curve, over the same time (s). */
export const GLIDE_S = 0.7;
export const glide = (elapsedS: number, lengthS = GLIDE_S) =>
  easeProgress({ cubicBezier: [0.2, 0.7, 0.1, 1] }, clamp01(elapsedS / lengthS), lengthS);

/** What a drawing gains on its way through the screen: it ends at its size, never past its box. */
const HOLD = 0.045;
/** Brings what is drawn next slowly nearer: `p` of its time on screen is past. */
export function hold(ctx: CanvasRenderingContext2D, area: Box, p: number): void {
  const k = 1 - HOLD * (1 - clamp01(p));
  const [cx, cy] = [area.x + area.w / 2, area.y + area.h / 2];
  ctx.translate(cx, cy);
  ctx.scale(k, k);
  ctx.translate(-cx, -cy);
}

// ---------------------------------------------------------------- fonts

/** Smallest size (px) a text is set at: too small to read, but still a size. */
export const MIN_PX = 1;
/** A size a font can be set at, whatever was computed. */
const sound = (px: number, min = MIN_PX) => (px > min && Number.isFinite(px) ? px : min);

/** A name of its own per file, so that no system font or other weight answers in its place. */
const faceOf = (f: FontRef) =>
  fontFace(f.file, {
    family: `CK ${f.file.replace(/[^a-z0-9]+/gi, " ")} Graphics`,
    weight: String(f.weight),
    style: f.italic ? "italic" : "normal",
  });

/** Makes fonts known to the canvas. Call it before the first canvas is created. */
export function registerFonts(fonts: readonly FontRef[]): void {
  for (const f of fonts) faceOf(f);
}

export function fontCss(font: FontRef, px: number, decimals = 2): string {
  const f = faceOf(font);
  return `${f.style} ${f.weight} ${sound(px, 10 ** -decimals).toFixed(decimals)}px "${f.family}"`;
}

// ---------------------------------------------------------------- text

const SEGMENTS = new Intl.Segmenter("und", { granularity: "grapheme" });
/** Scripts whose letters stand apart. The others (Arabic, Devanagari…) join: spacing would break them. */
const SPACED =
  /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}\p{Script=Inherited}]*$/u;

/**
 * Measures with a font whatever the context was left with. A baseline moves the ascents, a
 * transform rounds them otherwise: neither may reach a layout, which is kept between frames.
 */
function measuring<T>(
  ctx: CanvasRenderingContext2D,
  font: FontRef,
  px: number,
  read: (measure: (text: string) => ReturnType<CanvasRenderingContext2D["measureText"]>) => T,
): T {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.font = fontCss(font, px);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const result = read((text) => ctx.measureText(text));
  ctx.restore();
  return result;
}

/** Whether the letters of a text stand apart, and can be moved one by one. */
export const spaced = (text: string) => SPACED.test(text);

/** Each grapheme and its x from the start of the text, kerning kept. */
export function graphemes(
  ctx: CanvasRenderingContext2D,
  text: string,
  font: FontRef,
  px: number,
  tracking: number,
): { text: string; x: number }[] {
  return measuring(ctx, font, px, (measure) => {
    let prefix = "";
    return [...SEGMENTS.segment(text)].map(({ segment }, i) => {
      prefix += segment;
      // Measured with its prefix: the pair it forms with the letter before it is in.
      const x = measure(prefix).width - measure(segment).width;
      return { text: segment, x: x + i * tracking * px };
    });
  });
}

/** Width of a line, its letter spacing included (`tracking` in em). */
export function textWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  font: FontRef,
  px: number,
  tracking: number,
): number {
  const natural = measuring(ctx, font, px, (measure) => measure(text).width);
  if (tracking === 0 || !SPACED.test(text)) return natural;
  return natural + Math.max(0, [...SEGMENTS.segment(text)].length - 1) * tracking * px;
}

/**
 * Text from x, on its baseline. The transform, opacity and shadow of the context apply, as to
 * any drawing; its font, alignment, baseline and fill neither count nor change.
 */
export function drawText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  baseline: number,
  o: { font: FontRef; px: number; tracking: number; fill: string },
): void {
  ctx.save();
  ctx.font = fontCss(o.font, o.px);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = o.fill;
  if (o.tracking === 0 || !SPACED.test(text)) ctx.fillText(text, x, baseline);
  else
    for (const g of graphemes(ctx, text, o.font, o.px, o.tracking)) ctx.fillText(g.text, x + g.x, baseline);
  ctx.restore();
}

/** Height of the capitals of a font at a size. */
export function capHeight(ctx: CanvasRenderingContext2D, font: FontRef, px: number): number {
  return extents(ctx, ["H"], font, px).up;
}

/** Size at which a font's small letters are `height` tall: two fonts side by side look as large. */
export function sizeForXHeight(ctx: CanvasRenderingContext2D, font: FontRef, height: number): number {
  return sound((height * 100) / extents(ctx, ["x"], font, 100).up);
}

/** Laid out lines, from the block's top left corner. */
export interface TextBlock {
  fontPx: number;
  lines: { text: string; x: number; baseline: number; width: number }[];
  w: number;
  h: number;
}

/** How far the ink of texts goes above and below their baseline, together. */
export function extents(
  ctx: CanvasRenderingContext2D,
  texts: readonly string[],
  font: FontRef,
  px: number,
): { up: number; down: number; left: number } {
  return measuring(ctx, font, px, (measure) => {
    const all = texts.map(measure);
    return {
      up: Math.max(...all.map((m) => m.actualBoundingBoxAscent)),
      down: Math.max(...all.map((m) => m.actualBoundingBoxDescent)),
      // From the point they start from to their ink, as node-canvas gives it: negative when it starts before.
      left: Math.min(...all.map((m) => m.actualBoundingBoxLeft)),
    };
  });
}

/** Room every block keeps around its lines, whatever they say: accented capitals and descenders. */
const TALLEST = "ÉÂÇgjpq";

function blockOf(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  font: FontRef,
  size: number,
  tracking: number,
  leading: number,
  align: "left" | "center",
): TextBlock {
  const px = sound(size);
  if (lines.length === 0) return { fontPx: px, lines: [], w: 0, h: 0 };
  const widths = lines.map((l) => textWidth(ctx, l, font, px, tracking));
  const w = Math.max(...widths);
  const { up, down } = extents(ctx, [TALLEST, ...lines], font, px);
  return {
    fontPx: px,
    lines: lines.map((text, i) => {
      const width = widths[i] as number;
      return { text, x: align === "center" ? (w - width) / 2 : 0, baseline: up + i * leading * px, width };
    }),
    w,
    h: up + (lines.length - 1) * leading * px + down,
  };
}

/** One line at a given size. */
export function blockAt(
  ctx: CanvasRenderingContext2D,
  text: string,
  font: FontRef,
  px: number,
  tracking: number,
): TextBlock {
  return blockOf(ctx, [text], font, px, tracking, 1, "left");
}

/**
 * Text wrapped at the largest size, `maxPx` at most, that fits the area in `maxLines`.
 * Words are never cut: a long one makes the whole text smaller. A no-break space holds.
 * What cannot fit, or has no area at all, comes back whole at `MIN_PX`, past `maxLines` and
 * the area if need be: unreadable, never over the picture.
 */
export function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  font: FontRef,
  area: { w: number; h: number },
  o: { maxPx: number; tracking: number; leading: number; maxLines: number; align?: "left" | "center" },
): TextBlock {
  const words = text.split(/[ \t\r\n]+/).filter(Boolean);
  const align = o.align ?? "left";
  if (words.length === 0) return blockOf(ctx, [], font, o.maxPx, o.tracking, o.leading, align);
  const room = area.w > 0 ? area.w : 0;
  for (let px = sound(o.maxPx); ; ) {
    const width = (s: string) => textWidth(ctx, s, font, px, o.tracking);
    const longest = Math.max(...words.map(width));
    const lines: string[] = [];
    for (const word of words) {
      const last = lines.at(-1);
      if (last !== undefined && width(`${last} ${word}`) <= room) lines[lines.length - 1] = `${last} ${word}`;
      else lines.push(word);
    }
    const block = blockOf(ctx, lines, font, px, o.tracking, o.leading, align);
    const fits = longest <= room && lines.length <= o.maxLines && block.h <= area.h;
    if (fits || px <= MIN_PX) return block;
    px = sound(px * (longest > room ? Math.min(0.99, room / longest) : 0.96));
  }
}

// ---------------------------------------------------------------- shadows

/** Room a shadow takes on each side of its block, in font sizes. */
export const SHADOW_PAD = 0.6;
const SHADOW = "rgba(0,0,0,0.8)";

/**
 * Soft shadow of a block, to lay under it `SHADOW_PAD` further up and left. Blurring is
 * slow: make it once and keep it (`BlockCache`).
 */
export function shadowOf(block: TextBlock, font: FontRef, tracking = 0): Canvas {
  const px = block.fontPx;
  const pad = Math.ceil(SHADOW_PAD * px);
  const canvas = createCanvas(
    Math.max(1, Math.ceil(block.w) + 2 * pad),
    Math.max(1, Math.ceil(block.h) + 2 * pad),
  );
  const ctx = canvas.getContext("2d");
  ctx.shadowColor = SHADOW;
  ctx.shadowOffsetY = px * 0.03;
  // Tight ones that hold the edges of thin letters on a light picture, a wide one that lifts the text.
  for (const blur of [0.06, 0.13, 0.3]) {
    ctx.shadowBlur = px * blur;
    for (const l of block.lines)
      drawText(ctx, l.text, pad + l.x, pad + l.baseline, { font, px, tracking, fill: "#000000" });
  }
  return canvas;
}

/**
 * What is made once for a graphic (layouts, blurred shadows) and kept while it is on screen.
 * It belongs to the graphic itself, not to its id: two graphics may bear the same one.
 */
export class BlockCache {
  private readonly kept = new Map<object, Map<string, unknown>>();

  get<T>(owner: object, key: string, make: () => T): T {
    let own = this.kept.get(owner);
    if (!own) {
      own = new Map();
      this.kept.set(owner, own);
    }
    if (!own.has(key)) own.set(key, make());
    return own.get(key) as T;
  }

  /** Drops what was kept for a graphic that has left the screen. */
  forget(owner: object): void {
    this.kept.delete(owner);
  }
}

/** Where a text gets its shadow from: the cache, and the graphic it belongs to. */
export interface Shadowed {
  cache: BlockCache;
  owner: object;
  /** Laid this many times (1): twice holds thin letters on a light picture. */
  times?: number;
}

/** Lays the shadow of a block whose top left corner is at (x, y). */
function castShadow(
  ctx: CanvasRenderingContext2D,
  block: TextBlock,
  x: number,
  y: number,
  o: { font: FontRef; tracking: number; shadow: Shadowed },
): void {
  // All that the picture depends on: the same words centred or further apart are another one.
  const lines = block.lines.map((l) => [l.text, l.x, l.baseline]);
  const key = JSON.stringify(["shadow", o.font.file, block.fontPx, o.tracking, block.w, block.h, lines]);
  const canvas = o.shadow.cache.get(o.shadow.owner, key, () => shadowOf(block, o.font, o.tracking));
  const pad = Math.ceil(SHADOW_PAD * block.fontPx);
  for (let i = 0; i < (o.shadow.times ?? 1); i++) ctx.drawImage(canvas, x - pad, y - pad);
}

/** A block at (x, y), its top left corner, over its soft shadow when one is asked for. */
export function drawBlock(
  ctx: CanvasRenderingContext2D,
  block: TextBlock,
  x: number,
  y: number,
  o: { font: FontRef; tracking: number; fill: string; shadow?: Shadowed },
): void {
  const { shadow } = o;
  if (shadow) castShadow(ctx, block, x, y, { ...o, shadow });
  for (const l of block.lines) drawText(ctx, l.text, x + l.x, y + l.baseline, { ...o, px: block.fontPx });
}

/**
 * A line that changes at every frame (a number counting): each character brings its own
 * shadow, so that nothing is blurred again.
 */
export function drawLive(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  baseline: number,
  o: { font: FontRef; px: number; tracking: number; fill: string; shadow?: Shadowed },
): void {
  const { shadow } = o;
  if (shadow)
    for (const g of graphemes(ctx, text, o.font, o.px, o.tracking)) {
      if (!g.text.trim()) continue;
      const block = blockAt(ctx, g.text, o.font, o.px, 0);
      const top = baseline - (block.lines[0]?.baseline ?? 0);
      castShadow(ctx, block, x + g.x, top, { font: o.font, tracking: 0, shadow });
    }
  drawText(ctx, text, x, baseline, o);
}

// ---------------------------------------------------------------- shapes

export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Black or near-white, whichever reads better on a #RRGGBB colour. */
export function inkOn(color: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) return "#111111";
  const n = Number.parseInt(m[1] as string, 16);
  const lum = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
  return lum > 140 ? "#111111" : "#FFFFFF";
}

/** #RRGGBB with an alpha; any other colour notation comes back opaque. */
export function withAlpha(color: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) return color;
  const n = Number.parseInt(m[1] as string, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${clamp01(alpha).toFixed(3)})`;
}

/** Backing in the theme's background, rising into place as it fades in (`p` 0 → 1). */
export function panel(
  ctx: CanvasRenderingContext2D,
  box: Box,
  theme: ThemeParams,
  p: number,
  radius = 0.08 * Math.min(box.w, box.h),
): void {
  if (p <= 0) return;
  ctx.save();
  ctx.globalAlpha *= 0.94 * clamp01(p);
  ctx.fillStyle = theme.background;
  roundRect(ctx, box.x, box.y + (1 - clamp01(p)) * 0.08 * box.h, box.w, box.h, radius);
  ctx.fill();
  ctx.restore();
}

/** The first `p` (0 → 1) of a line through points, by length, with round ends. */
export function strokeReveal(
  ctx: CanvasRenderingContext2D,
  points: readonly (readonly [number, number])[],
  p: number,
  width: number,
  color: string,
): void {
  const [first, ...rest] = points;
  if (!first || p <= 0) return;
  let from = first;
  const steps = rest.map((to) => {
    const step = { from, to, length: Math.hypot(to[0] - from[0], to[1] - from[1]) };
    from = to;
    return step;
  });
  let left = clamp01(p) * steps.reduce((s, x) => s + x.length, 0);
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.moveTo(first[0], first[1]);
  for (const s of steps) {
    if (left <= 0) break;
    const u = s.length > left ? left / s.length : 1;
    ctx.lineTo(s.from[0] + (s.to[0] - s.from[0]) * u, s.from[1] + (s.to[1] - s.from[1]) * u);
    left -= s.length;
  }
  ctx.stroke();
  ctx.restore();
}

export type MarkKind = "underline" | "highlight" | "circle";

/** Room a mark takes around its box, in box heights. */
export const MARK_ROOM: Record<MarkKind, { side: number; up: number; down: number }> = {
  underline: { side: 0.04, up: 0, down: 0.26 },
  highlight: { side: 0.2, up: 0.13, down: 0.13 },
  circle: { side: 0.45, up: 0.36, down: 0.36 },
};

/**
 * Restricts drawing to what the first `p` of a highlighter covers: the shape of its stroke,
 * and that of the ink on it, which must never stand on the bare picture.
 */
export function clipHighlight(ctx: CanvasRenderingContext2D, box: Box, p: number, seed: number): void {
  const random = rng(seed);
  const off = (amount: number) => (random() * 2 - 1) * amount * box.h;
  const { x, y, w, h } = box;
  const [x0, x1] = [x - 0.13 * h + off(0.02), x + w + 0.13 * h + off(0.02)];
  const [top, bottom] = [y - 0.09 * h, y + h + 0.09 * h];
  const corners = [off(0.03), off(0.03), off(0.03), off(0.03)] as [number, number, number, number];
  ctx.beginPath();
  ctx.rect(x0 - h, top - h, h + (x1 - x0) * clamp01(p) + (p > 0.999 ? h : 0), bottom - top + 2 * h);
  ctx.clip();
  ctx.beginPath();
  ctx.moveTo(x0, top + corners[0]);
  ctx.lineTo(x1 + 0.05 * h, top + corners[1]);
  ctx.lineTo(x1 - 0.05 * h, bottom + corners[2]);
  ctx.lineTo(x0 - 0.05 * h, bottom + corners[3]);
  ctx.closePath();
  ctx.clip();
}

/** Hand-drawn mark on a box, drawn from left to right (`p` 0 → 1); a seed, a hand. */
export function marker(
  ctx: CanvasRenderingContext2D,
  kind: MarkKind,
  box: Box,
  p: number,
  seed: number,
  color: string,
): void {
  if (p <= 0) return;
  const { x, y, w, h } = box;
  if (kind === "highlight") {
    ctx.save();
    clipHighlight(ctx, box, p, seed);
    ctx.fillStyle = color;
    ctx.fillRect(x - h, y - h, w + 2 * h, 3 * h);
    ctx.restore();
    return;
  }
  const random = rng(seed);
  /** A small gap either way, in box heights. */
  const off = (amount: number) => (random() * 2 - 1) * amount * h;
  const n = 72;
  const at = Array.from({ length: n + 1 }, (_, i) => i / n);
  if (kind === "underline") {
    const [a, b, bend] = [off(0.03), off(0.03), 0.04 + 0.03 * random()];
    const line = at.map(
      (u) =>
        [x + u * w, y + h * 1.17 + a * (1 - u) + b * u - Math.sin(u * Math.PI) * bend * h] as [
          number,
          number,
        ],
    );
    strokeReveal(ctx, line, p, Math.max(2, h * 0.075), color);
    return;
  }
  // Round the corners of the box rather than through them: a rounded rectangle, by hand.
  const [rx, ry] = [w / 2 + 0.34 * h, h / 2 + 0.22 * h];
  const start = -(2.1 + 0.3 * random());
  const [phase, tilt] = [random() * 6, off(0.03) / Math.max(rx, 1)];
  const loop = at.map((u) => {
    const a = start + u * 2 * Math.PI * 1.06;
    // Opens a little as it goes round, by the same amount however wide the box is.
    const grow = h * (0.05 * u + 0.012 * Math.sin(3 * a + phase));
    const round = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / 2.6);
    const [dx, dy] = [(rx + grow) * round(Math.cos(a)), (ry + grow) * round(Math.sin(a))];
    return [x + w / 2 + dx, y + h / 2 + dy + dx * tilt] as [number, number];
  });
  strokeReveal(ctx, loop, p, Math.max(2, h * 0.055), color);
}

// ---------------------------------------------------------------- pace

/** How a text stands `elapsedS` after its cue: `dy` (font sizes) below its place. */
export function entrance(
  pace: ThemeParams["pace"],
  elapsedS: number,
): { opacity: number; dy: number; scale: number } {
  if (elapsedS < 0) return { opacity: 0, dy: 0, scale: 1 };
  switch (pace) {
    case "still":
      return { opacity: 1, dy: 0, scale: 1 };
    case "calm":
      return {
        opacity: ease("ease-out-cubic", elapsedS / 0.45),
        dy: 0.18 * (1 - ease("ease-out-cubic", elapsedS / 0.45)),
        scale: 1,
      };
    case "lively":
      return {
        opacity: clamp01(elapsedS / 0.1),
        dy: 0.3 * (1 - ease("ease-out-expo", elapsedS / 0.3)),
        scale: 0.7 + 0.3 * ease("ease-out-back", elapsedS / 0.32),
      };
  }
}

// ---------------------------------------------------------------- numbers

/** Thousands grouped with a space, `decimals` digits after a point. */
export function formatCount(v: number, decimals: number): string {
  const fixed = Math.abs(v).toFixed(decimals);
  const [int = "0", frac] = fixed.split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${v < 0 ? "-" : ""}${grouped}${frac ? `.${frac}` : ""}`;
}

/** A number as the language spoken writes it (« 1 234,5 »); as `formatCount` without one. */
export function formatNumber(v: number, decimals: number, language?: string): string {
  if (!language) return formatCount(v, decimals);
  // English for a language ICU does not know: never the machine's own.
  return new Intl.NumberFormat([language, "en"], {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    numberingSystem: "latn",
    signDisplay: "negative",
  })
    .format(v)
    .replace(/[\u2000-\u200a\u202f]/g, "\u00a0")
    .replace(/[\u200e\u200f\u061c]/g, "");
}
