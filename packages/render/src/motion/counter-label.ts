/**
 * Where a counter stands, with what it counts written under its number in the theme's
 * supporting font.
 */
import type { Graphic } from "@cutkiller/core";
import type { CanvasRenderingContext2D } from "canvas";
import { capHeight, drawBlock, entrance, extents, fitText, sizeForXHeight, type TextBlock } from "./kit";
import type { Stage } from "./title-over";

type Counter = Extract<Graphic, { type: "counter" }>;

/**
 * Height of the label's small letters, in sizes of the number: about half the number's size
 * whatever the font, a thin italic as large to the eye as a sans serif.
 */
const X_HEIGHT = 0.3;
/** Nor smaller than this fraction of the frame's height, under a small number. */
const X_HEIGHT_MIN = 0.012;
/** Left free on each side of the frame by the label, as a fraction of its width. */
const MARGIN = 0.04;
/** Left free on each side by the number at its largest, as a fraction of the shorter side. */
const CLEAR = 0.015;
/** Top of the label under the centre of the number, in sizes of the number. */
const DROP = 0.62;

/** Centre and size of the number (px), and its label set for that size. */
export interface CounterPlace {
  x: number;
  y: number;
  px: number;
  label?: TextBlock;
}

/**
 * Width (px) of what is centred on the counter's place: up to the nearest edge, so that a counter
 * beside the speaker never comes over them, and near an edge wide enough to be read.
 */
const roomAt = (g: Counter, margin: number, { W, H }: Stage) =>
  Math.max(0.5 * Math.min(W, H), 2 * (Math.min(g.x, 1 - g.x) * W - margin));

function labelBlock(ctx: CanvasRenderingContext2D, g: Counter, text: string, numberPx: number, stage: Stage) {
  const { W, H, theme } = stage;
  const { accentFont: font } = theme;
  const w = roomAt(g, MARGIN * W, stage);
  const maxPx = sizeForXHeight(ctx, font, Math.max(X_HEIGHT * numberPx, X_HEIGHT_MIN * H));
  const o = { maxPx, tracking: 0, leading: 1.05, maxLines: 2, align: "center" as const };
  return fitText(ctx, text, font, { w, h: 3 * maxPx }, o);
}

/** Where the edit puts it, whatever leaves the frame: how a counter without a theme stands. */
export function counterAsked(
  ctx: CanvasRenderingContext2D,
  g: Counter,
  px: number,
  stage: Stage,
): CounterPlace {
  const label = g.label ? labelBlock(ctx, g, g.label, px, stage) : undefined;
  return { x: g.x * stage.W, y: g.y * stage.H, px, ...(label && { label }) };
}

/**
 * Number and label as a group, pushed back into the frame by whichever side they would leave
 * it, and smaller if they are taller than the frame or the number wider than its room. `grow` is the largest scale of the number,
 * `width` its width at `px`.
 */
export function counterInFrame(
  ctx: CanvasRenderingContext2D,
  g: Counter,
  final: string,
  o: { px: number; width: number; grow: number },
  stage: Stage,
): CounterPlace {
  const { W, H, theme } = stage;
  const { display: font, pace } = theme;
  const clear = CLEAR * Math.min(W, H);
  for (let k = Math.min(1, roomAt(g, clear, stage) / (o.width * o.grow)); ; k *= 0.95) {
    const px = k * o.px;
    const half = capHeight(ctx, font, px) / 2;
    const ink = extents(ctx, [final], font, px);
    const label = g.label ? labelBlock(ctx, g, g.label, px, stage) : undefined;
    const side = Math.min(W / 2, (k * o.width * o.grow) / 2 + clear);
    const up = o.grow * (ink.up - half) + clear;
    // Everything comes from a little below its place.
    const rise = entrance(pace, 0).dy * px;
    const down = Math.max(o.grow * (ink.down + half), label ? DROP * px + label.h : 0) + rise + clear;
    if (up + down > H && k > 0.05) continue;
    return {
      x: Math.min(Math.max(g.x * W, side), W - side),
      y: Math.max(Math.min(g.y * H, H - down), up),
      px,
      ...(label && { label }),
    };
  }
}

export function drawCounterLabel(
  ctx: CanvasRenderingContext2D,
  g: Counter,
  block: TextBlock,
  /** Seconds since the counter appeared, and progress of its exit. */
  at: { s: number; exit: number },
  place: CounterPlace,
  stage: Stage,
): void {
  const { W, theme, cache } = stage;
  const { accentFont: font, pace } = theme;
  const e = entrance(pace, pace === "still" ? at.s : at.s - 0.12);
  const alpha = e.opacity * (1 - at.exit);
  if (alpha <= 0) return;
  // Under the number, pushed back into the frame when that stands near an edge.
  const left = Math.min(Math.max(place.x - block.w / 2, MARGIN * W), (1 - MARGIN) * W - block.w);
  const top = place.y + DROP * place.px + e.dy * block.fontPx;
  ctx.save();
  ctx.globalAlpha = alpha;
  const shadow = { cache, owner: g, times: 2 };
  drawBlock(ctx, block, left, top, { font, tracking: 0, fill: g.color, shadow });
  ctx.restore();
}
