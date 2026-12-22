/** What a counter counts, written under its number in the theme's supporting font. */
import type { Graphic } from "@cutkiller/core";
import type { CanvasRenderingContext2D } from "canvas";
import { drawBlock, entrance, fitText, sizeForXHeight } from "./kit";
import type { Stage } from "./title-over";

/**
 * Height of its small letters, in sizes of the number: about half the number's size whatever
 * the font, a thin italic as large to the eye as a sans serif.
 */
const X_HEIGHT = 0.3;
/** Nor smaller than this fraction of the frame's height, under a small number. */
const X_HEIGHT_MIN = 0.012;
/** Left free on each side of the frame, as a fraction of its width. */
const MARGIN = 0.04;

export function drawCounterLabel(
  ctx: CanvasRenderingContext2D,
  g: Extract<Graphic, { type: "counter" }>,
  text: string,
  /** Seconds since the counter appeared, and progress of its exit. */
  at: { s: number; exit: number },
  /** Size of the number above it. */
  numberPx: number,
  stage: Stage,
): void {
  const { W, H, theme, cache } = stage;
  const { accentFont: font, pace } = theme;
  const e = entrance(pace, pace === "still" ? at.s : at.s - 0.12);
  const alpha = e.opacity * (1 - at.exit);
  if (alpha <= 0) return;
  const block = cache.get(g, "label", () => {
    // As wide as it can be centred under the number, and near an edge wide enough to be read.
    const w = Math.max(0.5 * Math.min(W, H), 2 * (Math.min(g.x, 1 - g.x) - MARGIN) * W);
    const maxPx = sizeForXHeight(ctx, font, Math.max(X_HEIGHT * numberPx, X_HEIGHT_MIN * H));
    const o = { maxPx, tracking: 0, leading: 1.05, maxLines: 2, align: "center" as const };
    return fitText(ctx, text, font, { w, h: 3 * maxPx }, o);
  });
  // Under the number, pushed back into the frame when that stands near an edge.
  const left = Math.min(Math.max(g.x * W - block.w / 2, MARGIN * W), (1 - MARGIN) * W - block.w);
  const top = g.y * H + 0.62 * numberPx + e.dy * block.fontPx;
  ctx.save();
  ctx.globalAlpha = alpha;
  const shadow = { cache, owner: g, times: 2 };
  drawBlock(ctx, block, left, top, { font, tracking: 0, fill: g.color, shadow });
  ctx.restore();
}
