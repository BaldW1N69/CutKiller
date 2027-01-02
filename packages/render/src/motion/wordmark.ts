/** A name set wide across the frame, small words spread above it, whose letters may roll before they are right. */
import { createHash } from "node:crypto";
import type { FontRef, Graphic } from "@cutkiller/core";
import type { CanvasRenderingContext2D } from "canvas";
import { capHeight, drawText, textWidth } from "./kit";

type Wordmark = Extract<Graphic, { type: "wordmark" }>;

const ALPHABET = "ABCDEFGHJKLMNPRSTUVXYZ0123456789";
/** Air between the letters, in sizes of them. */
const WIDE = 0.34;
/** The small words: their size, and what they stand above the name, in heights of its capitals. */
const SMALL = { px: 0.3, up: 0.52, tracking: 0.02 };
/** Share of the rolls gone before a first letter is right. */
const LOST = 0.4;

/** A number from 0 to 1, always the same for the same words. */
const drawn = (...from: (string | number)[]) =>
  createHash("sha256").update(from.join(" ")).digest().readUInt32BE(0) / 2 ** 32;

/** What the name reads after `rolled` of its `rolls` changes: every letter right at the last one, each in its turn. */
export function rolledText(text: string, rolls: number, rolled: number): string {
  if (rolled >= rolls) return text;
  const letters = [...text];
  const turns = letters
    .map((_, i) => i)
    // About from the first to the last, as a board does: not quite in order.
    .sort((a, b) => a + 3 * drawn(text, "turn", a) - (b + 3 * drawn(text, "turn", b)));
  return letters
    .map((letter, i) => {
      if (!/[\p{L}\p{N}]/u.test(letter)) return letter;
      const right = Math.ceil(rolls * (LOST + ((1 - LOST) * (turns.indexOf(i) + 1)) / letters.length));
      if (rolled >= right) return letter;
      // Three letters in five stay as they are from one roll to the next.
      let since = rolled;
      while (since > 0 && drawn(text, "stays", i, since) < 0.6) since--;
      return ALPHABET[Math.floor(drawn(text, i, since) * ALPHABET.length)] as string;
    })
    .join("");
}

export function drawWordmark(
  ctx: CanvasRenderingContext2D,
  g: Wordmark,
  t: number,
  { W, H, font }: { W: number; H: number; font: FontRef },
): void {
  const box = { x: g.box.x * W, y: g.box.y * H, w: g.box.w * W, h: g.box.h * H };
  const caps = (s: string) => s.toLocaleUpperCase();
  const name = caps(g.text);
  const tall = capHeight(ctx, font, 100) / 100;
  const stack = g.above ? 1 + SMALL.up + SMALL.px : 1;
  const px = Math.min(
    (100 * box.w) / textWidth(ctx, name, font, 100, WIDE),
    // Seen, not read: a short name is no taller than this.
    box.h / (tall * stack),
  );
  const cap = tall * px;
  const wide = textWidth(ctx, name, font, px, WIDE);
  const left = box.x + (box.w - wide) / 2;
  const baseline = box.y + (box.h + cap * stack) / 2;
  const fill = "#FFFFFF";
  // Enough to lift white letters off a pale sky, too little to be seen as a shadow.
  ctx.shadowColor = "rgba(0, 0, 0, 0.35)";
  ctx.shadowBlur = 0.35 * cap;
  const shown = rolledText(name, g.rolls.length, g.rolls.filter((f) => f <= t).length);
  const x = box.x + (box.w - textWidth(ctx, shown, font, px, WIDE)) / 2;
  drawText(ctx, shown, x, baseline, { font, px, tracking: WIDE, fill });
  const words = caps(g.above ?? "")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return;
  // The smaller, the more they need it.
  ctx.shadowColor = "rgba(0, 0, 0, 0.7)";
  ctx.shadowBlur = 0.6 * SMALL.px * cap;
  const small = { font, px: SMALL.px * px, tracking: SMALL.tracking, fill };
  const widths = words.map((w) => textWidth(ctx, w, font, small.px, small.tracking));
  const sum = widths.reduce((a, b) => a + b, 0);
  const gap = words.length > 1 ? (wide - sum) / (words.length - 1) : 0;
  // Too long to be spread, they stand together in the middle.
  const space = Math.max(gap, 0.5 * small.px);
  let at = words.length > 1 && gap >= space ? left : left + (wide - sum - space * (words.length - 1)) / 2;
  for (const [i, word] of words.entries()) {
    drawText(ctx, word, at, baseline - cap * (1 + SMALL.up), small);
    at += (widths[i] as number) + space;
  }
}
