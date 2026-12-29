/**
 * What the drawings of the `motion` graphics share: where they may draw, how they move, text
 * made once and laid many times. Everything is in pixels of the frame and seconds.
 */
export { type Canvas, type CanvasRenderingContext2D, createCanvas, Image } from "canvas";

import {
  type Box,
  easeProgress,
  type FontRef,
  type MotionContent,
  type MotionGraphic,
  type MotionModel,
  type ThemeParams,
} from "@cutkiller/core";
import { type Canvas, type CanvasRenderingContext2D, createCanvas, type DOMMatrix } from "canvas";
import {
  type BlockCache,
  blockAt,
  capHeight,
  clamp01,
  drawBlock,
  ease,
  extents,
  fitText,
  formatNumber,
  marker,
  panel,
  roundRect,
  SHADOW_PAD,
  shadowOf,
  sizeForXHeight,
  type TextBlock,
  textWidth,
  withAlpha,
} from "./kit";

type Pace = ThemeParams["pace"];

/** One drawing at one moment. */
export interface Scene {
  ctx: CanvasRenderingContext2D;
  g: MotionGraphic;
  theme: ThemeParams;
  language: string | undefined;
  cache: BlockCache;
  /** Shorter side of the frame, which sizes are fractions of. */
  base: number;
  /** The whole frame, and the transform it is upright and still in, whatever its content does. */
  frame: { w: number; h: number };
  upright: DOMMatrix;
  /** Where the content goes. */
  area: Box;
  /** Over the shot (texts need a shadow or a card), or on a backdrop of its own. */
  over: boolean;
  /** Colour of the strong words of a title. */
  strong: string;
  /**
   * Size of the captions (px): in place of the shot nothing is written smaller, as long as there
   * is room and the main text is not smaller itself. 0 over the shot.
   */
  least: number;
  /** Times a shadow goes under a text with no card: 2 over the shot, 1 over a darkened picture. */
  shade: number;
  /** Seconds since it appeared, and how long it stays. */
  s: number;
  d: number;
  /** Seconds since its i-th cue, negative before; on a clock that `hurried` sets when it `needs` some time. */
  since: (i: number, needs?: number) => number;
  /** Seconds from its i-th cue to the moment all must be in place, just before it leaves. */
  room: (i: number) => number;
  /**
   * Time `elapsed` since a moment, on a clock that runs faster when what follows that moment
   * `needs` more seconds than are left before it leaves: all is seen in its place.
   */
  hurried: (elapsed: number, needs: number) => number;
}

/** A scene and what it says. */
export type SceneOf<M extends MotionModel> = Scene & { c: Extract<MotionContent, { model: M }> };

// ---------------------------------------------------------------- pace

/** Lands 2 % past its place and comes back: felt more than seen. */
const LIVELY = { cubicBezier: [0.2, 1.24, 0.36, 1] as [number, number, number, number] };

/** Progress of something moving to its place in about `lengthS`, at the pace of the theme. */
export function settle(pace: Pace, elapsedS: number, lengthS: number): number {
  if (elapsedS < 0) return 0;
  if (pace === "still") return 1;
  if (pace === "lively") return easeProgress(LIVELY, clamp01(elapsedS / lengthS), lengthS);
  return ease("ease-out-cubic", elapsedS / (1.15 * lengthS));
}

/** Opacity of something that comes in at the pace of the theme. */
export function fade(pace: Pace, elapsedS: number): number {
  if (elapsedS < 0) return 0;
  return pace === "still" ? 1 : clamp01(elapsedS / (pace === "lively" ? 0.14 : 0.4));
}

/** A stroke, a bar or an arc on its way: it is what the drawing says, so it shows in every theme. */
export const draws = (elapsedS: number, lengthS: number) => ease("ease-in-out-cubic", elapsedS / lengthS);
/** Same, off at once and landing softly. */
export const climbs = (elapsedS: number, lengthS: number) => ease("ease-out-expo", elapsedS / lengthS);

// ---------------------------------------------------------------- text

export interface Style {
  font: FontRef;
  tracking: number;
  fill: string;
  /** Times the soft shadow is laid under it (0: none, 2: thin letters on a bright picture). */
  shade: number;
}

/** A text drawn once: its ink and its shadow apart, so that no shadow falls on a neighbour's ink. */
export interface Sprite {
  block: TextBlock;
  ink: Canvas;
  pad: number;
  shade?: Canvas;
  shadePad: number;
}

/** Ink that leaves its line: overhanging italics, accents. */
const INK_PAD = 0.3;

export function sprite(block: TextBlock, o: Style): Sprite {
  const px = block.fontPx;
  const pad = Math.ceil(INK_PAD * px);
  const ink = createCanvas(Math.ceil(block.w) + 2 * pad + 1, Math.ceil(block.h) + 2 * pad + 1);
  drawBlock(ink.getContext("2d"), block, pad, pad, o);
  const made: Sprite = { block, ink, pad, shadePad: Math.ceil(SHADOW_PAD * px) };
  if (o.shade > 0) {
    // The thin strokes of an italic hold less well on a bright picture.
    const times = o.font.italic ? 2 * o.shade : o.shade;
    const once = shadowOf(block, o.font, o.tracking);
    const shade = createCanvas(once.width, once.height);
    for (let i = 0; i < times; i++) shade.getContext("2d").drawImage(once, 0, 0);
    made.shade = shade;
  }
  return made;
}

/** One line of text, drawn once. */
export const lineSprite = (ctx: CanvasRenderingContext2D, text: string, px: number, o: Style) =>
  sprite(blockAt(ctx, text, o.font, px, o.tracking), o);

/** A sprite and the top left corner of its block. */
export interface Placed {
  sprite: Sprite;
  x: number;
  y: number;
  alpha?: number;
}

/** Lays texts: every shadow, then every ink. */
export function lay(ctx: CanvasRenderingContext2D, items: readonly Placed[]): void {
  const alpha = ctx.globalAlpha;
  for (const part of ["shade", "ink"] as const)
    for (const { sprite: s, x, y, alpha: own = 1 } of items) {
      const picture = s[part];
      if (!picture || own <= 0) continue;
      const pad = part === "ink" ? s.pad : s.shadePad;
      ctx.globalAlpha = alpha * clamp01(own);
      ctx.drawImage(picture, x - pad, y - pad);
    }
  ctx.globalAlpha = alpha;
}

/** A text coming in from a little below its place, `elapsedS` after its moment. */
export function rising(sc: Scene, p: Placed, elapsedS: number): Placed {
  const { pace } = sc.theme;
  const dy = 0.42 * p.sprite.block.fontPx * (1 - settle(pace, elapsedS, 0.5));
  return { ...p, y: p.y + (pace === "calm" ? 0.5 * dy : dy), alpha: fade(pace, elapsedS) };
}

/** `fitText` in a style. */
export const fitted = (
  ctx: CanvasRenderingContext2D,
  text: string,
  o: Style,
  area: { w: number; h: number },
  f: { maxPx: number; maxLines: number; leading?: number; align?: "left" | "center" },
) => {
  // Cannot be larger than all of its lines full: a long text gets near its size at once.
  const words = text.split(/\s+/).length;
  const spaces = Math.min(f.maxLines, words) * 0.4 * f.maxPx;
  const long = Math.max(1, textWidth(ctx, text, o.font, f.maxPx, o.tracking) - spaces);
  const maxPx = Math.min(f.maxPx, (f.maxPx * f.maxLines * Math.max(0, area.w)) / long);
  return fitText(ctx, text, o.font, area, { leading: 1.1, ...f, maxPx, tracking: o.tracking });
};

/**
 * `fitted`, but a line more only when it makes the text `worth` times larger, and lines of about
 * the same length: no word alone on the last one.
 */
export function balanced(
  ctx: CanvasRenderingContext2D,
  text: string,
  o: Style,
  area: { w: number; h: number },
  f: { maxPx: number; maxLines: number; leading?: number; align?: "left" | "center"; worth?: number },
): TextBlock {
  let best = fitted(ctx, text, o, area, { ...f, maxLines: 1 });
  const worth = f.worth ?? 1.3;
  for (let n = 2; n <= f.maxLines && f.maxPx > worth * best.fontPx; n++) {
    const more = fitted(ctx, text, o, area, { ...f, maxLines: n });
    if (more.fontPx > worth * best.fontPx) best = more;
  }
  return evened(ctx, text, o, best, f);
}

/** A block with the same lines and size, as narrow as it can be: no line much shorter than the others. */
export function evened(
  ctx: CanvasRenderingContext2D,
  text: string,
  o: Style,
  block: TextBlock,
  f: { leading?: number; align?: "left" | "center" },
): TextBlock {
  let best = block;
  const n = best.lines.length;
  for (let w = best.w * 0.96; n > 1 && w >= 1; w *= 0.96) {
    const tighter = fitted(ctx, text, o, { w, h: Infinity }, { ...f, maxPx: best.fontPx, maxLines: n });
    // At its smallest a text no longer shrinks: it comes back too long or too wide.
    if (tighter.fontPx < best.fontPx || tighter.lines.length > n || tighter.w > w) break;
    best = tighter;
  }
  return best;
}

/** Next scale to try for a layout `h` tall in `room`: never past the largest that fits, or nearly. */
export const smaller = (k: number, h: number, room: number) =>
  k * Math.min(0.97, Math.max(0.5, Math.sqrt(Math.max(0, room) / h)));

/**
 * Size of what goes with the main text (a role, a caption, a label): read on a phone in vertical,
 * where thin italics need more.
 */
export const asideSize = (ctx: CanvasRenderingContext2D, font: FontRef, px: number) =>
  sizeForXHeight(ctx, font, (font.italic ? 0.036 : 0.03) * px);

/** Its scale when the main text is at `k`: it shrinks less, and hardly past what a phone shows. */
export const asideScale = (k: number) => Math.min(Math.max(Math.sqrt(Math.min(1, k)), 0.76), 1.9 * k);

/** In place of the shot the main text takes the width it is given, up to this size (fraction of `base`). */
const LARGEST = 0.22;

/** Largest size of a main text that is `usual` over the shot or by default (px): see `LARGEST`. */
export const mainSize = (sc: Scene, usual: number) => (sc.over ? usual : Math.max(usual, LARGEST * sc.base));

/** First scale to try for a layout whose main text is `px` at 1. */
export const firstScale = (sc: Scene, px: number) => mainSize(sc, px) / px;

/**
 * The scale a main text really has: it could be `most`, the width leaves it `px`. What stands around
 * it is then drawn at that scale too. Over the shot the scale stays as it is.
 */
export const trueScale = (sc: Scene, k: number, px: number, most: number) =>
  !sc.over && k > 0.02 && px < 0.97 * most ? (k * px) / most : k;

/** `balanced` for what goes with a main text of `main` px: no smaller than the captions (see `least`). */
export function goesWith(
  sc: Scene,
  text: string,
  o: Style,
  area: { w: number; h: number },
  f: { maxPx: number; maxLines: number; leading?: number; align?: "left" | "center"; worth?: number },
  main: number,
): TextBlock {
  if (sc.over) return balanced(sc.ctx, text, o, area, f);
  const least = Math.min(sc.least, main);
  const maxPx = Math.max(f.maxPx, least);
  const usual = balanced(sc.ctx, text, o, area, { ...f, maxPx });
  if (usual.fontPx >= 0.99 * least) return usual;
  // Lines more rather than smaller letters.
  const more = fitted(sc.ctx, text, o, area, { ...f, maxPx: least, maxLines: f.maxLines + 2 });
  return more.fontPx > usual.fontPx ? evened(sc.ctx, text, o, more, f) : usual;
}

/** The ink of a block from its top: how far down it starts and ends, whatever room it keeps. */
export function inkOf(ctx: CanvasRenderingContext2D, block: TextBlock, font: FontRef): [number, number] {
  const [first, last] = [block.lines[0], block.lines.at(-1)];
  if (!first || !last) return [0, 0];
  return [
    first.baseline - extents(ctx, [first.text], font, block.fontPx).up,
    last.baseline + extents(ctx, [last.text], font, block.fontPx).down,
  ];
}

/** From a block's top to that of its first capitals: margins are measured from there, not from accents. */
export const capsTop = (ctx: CanvasRenderingContext2D, block: TextBlock, o: Style) =>
  (block.lines[0]?.baseline ?? 0) - capHeight(ctx, o.font, block.fontPx);
/** From the top of its first capitals to its last baseline. */
export const capsHeight = (ctx: CanvasRenderingContext2D, block: TextBlock, o: Style) =>
  (block.lines.at(-1)?.baseline ?? 0) - capsTop(ctx, block, o);

/** The words of a block, each drawn once, placed from the block's corner. */
export function wordsOf(
  ctx: CanvasRenderingContext2D,
  block: TextBlock,
  o: Style,
): (Placed & { line: number })[] {
  return block.lines.flatMap((l, line) => {
    let k = 0;
    return l.text.split(" ").map((word) => {
      const x = l.x + xOf(ctx, l.text, k, block.fontPx, o);
      k += word.length + 1;
      const s = lineSprite(ctx, word, block.fontPx, o);
      return { sprite: s, x, y: l.baseline - (s.block.lines[0]?.baseline ?? 0), line };
    });
  });
}

/** Same text with single spaces, as a block writes it. */
export const plain = (text: string) =>
  text
    .split(/[ \t\r\n]+/)
    .filter(Boolean)
    .join(" ");

/** Left edge of the character `k` of a line. */
export const xOf = (ctx: CanvasRenderingContext2D, line: string, k: number, px: number, o: Style) =>
  k <= 0 ? 0 : textWidth(ctx, line.slice(0, k), o.font, px, o.tracking) + o.tracking * px;

/** A part of a text and the punctuation that sticks to it: a marker goes round both. */
export function withStops(text: string, part: string): string {
  const start = text.indexOf(part);
  if (part === "" || start < 0) return "";
  const end = start + part.length;
  return part + (/^[.,;:!?…]+/.exec(text.slice(end))?.[0] ?? "");
}

/** Where a part of a wrapped text stands: one piece per line it is on. */
export function pieces(
  ctx: CanvasRenderingContext2D,
  block: TextBlock,
  text: string,
  part: string,
  o: Style,
): { line: number; from: number; to: number; x: number; w: number }[] {
  const start = text.indexOf(part);
  if (part === "" || start < 0) return [];
  const end = start + part.length;
  let at = 0;
  return block.lines.flatMap((l, line) => {
    const [a, b] = [Math.max(0, start - at), Math.min(l.text.length, end - at)];
    at += l.text.length + 1;
    if (a >= b) return [];
    const [x0, x1] = [xOf(ctx, l.text, a, block.fontPx, o), xOf(ctx, l.text, b, block.fontPx, o)];
    return [{ line, from: a, to: b, x: l.x + x0, w: x1 - x0 - o.tracking * block.fontPx }];
  });
}

// ---------------------------------------------------------------- numbers

/** Digits after the point of a number, as it was given. */
export function decimalsOf(v: number): number {
  const [digits = "", exponent = "0"] = String(Math.abs(v)).split("e");
  return Math.min(20, Math.max(0, (digits.split(".")[1] ?? "").length - Number(exponent)));
}

/** A number and its unit as the language spoken writes them (« 12,5 % », "12.5%"). */
export function withUnit(v: number, decimals: number, unit: string, language: string | undefined): string {
  const number = formatNumber(v, decimals, language);
  if (unit === "") return number;
  const tight = unit === "%" && language !== undefined && !/\s/.test(percentOf(language));
  return `${number}${tight ? "" : "\u00a0"}${unit}`;
}
const percentOf = (language: string) =>
  new Intl.NumberFormat([language, "en"], { style: "percent" }).format(0.5).replace(/[\u200e\u200f]/g, "");

// ---------------------------------------------------------------- shapes

/** A stroke by hand over the shot: on a shade of its own, so that it holds on a bright picture. */
export function markOver(
  sc: Scene,
  kind: "underline" | "circle",
  box: Box,
  p: number,
  seed: number,
  color: string,
): void {
  if (sc.over) marker(sc.ctx, kind, { ...box, y: box.y + 0.035 * box.h }, p, seed, "rgba(0,0,0,0.4)");
  marker(sc.ctx, kind, box, p, seed, color);
}

/**
 * A card in the theme's background, that what stands on it moves with. On a backdrop there is
 * no card: the content is laid straight on it.
 */
export function onCard(sc: Scene, box: Box, content: () => void): void {
  const { ctx, theme, base } = sc;
  const p = settle(theme.pace, sc.s, 0.5);
  ctx.save();
  ctx.globalAlpha *= fade(theme.pace, sc.s);
  const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
  const k = 0.94 + 0.06 * p;
  ctx.translate(cx, cy);
  ctx.scale(k, k);
  ctx.translate(-cx, -cy);
  if (sc.over) {
    // Less round when small: the corners stay clear of what it holds.
    const r = Math.min(0.026 * base, 0.12 * Math.min(box.w, box.h));
    panel(ctx, box, theme, 1, r);
    // A hairline: without it the card melts into a dark picture.
    ctx.strokeStyle = withAlpha(theme.text, 0.14);
    ctx.lineWidth = Math.max(1, 0.0018 * base);
    roundRect(ctx, box.x, box.y, box.w, box.h, r);
    ctx.stroke();
  }
  content();
  ctx.restore();
}

/** A box of a size at the middle of an area, on whole pixels. */
export const centred = (area: Box, w: number, h: number): Box => ({
  x: Math.round(area.x + (area.w - w) / 2),
  y: Math.round(area.y + (area.h - h) / 2),
  w: Math.round(w),
  h: Math.round(h),
});
