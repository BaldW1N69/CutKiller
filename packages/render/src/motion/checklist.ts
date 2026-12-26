/** A list that is there from the start, held back; each line lights up at its cue, ticked by hand. */
import { capHeight, ease, strokeReveal } from "./kit";
import {
  capsHeight,
  capsTop,
  centred,
  draws,
  evened,
  fade,
  firstScale,
  fitted,
  goesWith,
  inkOf,
  lay,
  onCard,
  type Placed,
  type SceneOf,
  type Style,
  settle,
  smaller,
  sprite,
} from "./scene";

/** How present a line is before its turn. */
const WAITING = 0.42;
/** A line takes this long to light up (s). */
const LIT_S = 0.5;

export function drawChecklist(sc: SceneOf<"checklist">): void {
  const { ctx, theme } = sc;
  const { pace } = theme;
  const made = sc.cache.get(sc.g, "layout", () => layout(sc));
  onCard(sc, made.card, () => {
    if (made.title) lay(ctx, [made.title]);
    made.rows.forEach((row, i) => {
      const since = sc.since(i, LIT_S);
      const lit = fade(pace, since);
      const alpha = ctx.globalAlpha;
      const { x, y, r } = row.tick;
      ctx.save();
      // The circle waits as an outline, then fills up from its centre.
      ctx.lineWidth = Math.max(1.5, 0.11 * r);
      ctx.strokeStyle = theme.text;
      ctx.globalAlpha = alpha * WAITING * (1 - lit);
      ctx.beginPath();
      ctx.arc(x, y, r - ctx.lineWidth / 2, 0, 2 * Math.PI);
      ctx.stroke();
      const full = pace === "still" ? Number(since >= 0) : ease("ease-out-back", since / 0.32);
      if (full > 0) {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = theme.accent;
        ctx.beginPath();
        ctx.arc(x, y, r * full, 0, 2 * Math.PI);
        ctx.fill();
        const at = (u: number, v: number) => [x + u * r, y + v * r] as const;
        const stroke = [at(-0.42, 0.04), at(-0.12, 0.34), at(0.44, -0.3)];
        strokeReveal(ctx, stroke, draws(since - 0.1, 0.28), 0.2 * r, theme.ink);
      }
      ctx.restore();
      // Steps forward as it lights up.
      const step = made.step * (settle(pace, since, 0.4) - 1);
      lay(ctx, [{ ...row.text, x: row.text.x + step, alpha: WAITING + (1 - WAITING) * lit }]);
    });
  });
}

interface Layout {
  card: { x: number; y: number; w: number; h: number };
  title?: Placed;
  rows: { text: Placed; tick: { x: number; y: number; r: number } }[];
  step: number;
  /** Size of the lines. */
  size: number;
}

function layout(sc: SceneOf<"checklist">): Layout {
  if (sc.over) return layoutIn(sc, 2);
  // As for a text alone: lines more when they make it a third larger, or as large as the captions.
  let best = layoutIn(sc, 1);
  for (const lines of [2, 3, 4]) {
    const more = layoutIn(sc, lines);
    if (more.size <= (best.size < sc.least ? 1 : 1.3) * best.size) break;
    best = more;
  }
  return best;
}

/** The list with items of at most that many lines. */
function layoutIn(sc: SceneOf<"checklist">, maxLines: number): Layout {
  const { ctx, c, theme, area, base, over } = sc;
  const scale = over ? 1 : 1.35;
  const shade = over ? 0 : sc.shade;
  const head: Style = { font: theme.display, tracking: theme.tracking, fill: theme.text, shade };
  const item: Style = { font: theme.display, tracking: theme.tracking, fill: theme.text, shade };
  // Its title is a quarter larger than its lines.
  for (let k = firstScale(sc, 0.086 * scale * base); ; ) {
    const px = k * scale * base;
    const pad = over ? 0.052 * k * base : 0;
    const size = 0.069 * px;
    const lead = 1.5 * size;
    const step = Math.min(0.012 * base * scale, 0.25 * lead);
    // Margins and ticks leave at least half of a narrow box to the words.
    const taken = 2 * pad + lead + step;
    if (taken > 0.5 * area.w && k > 0.02) {
      k = smaller(k, taken, 0.5 * area.w);
      continue;
    }
    const room = area.w - 2 * pad;
    const f = { maxPx: size, maxLines, leading: 1.12 };
    const blocks = c.items.map((text) =>
      evened(ctx, text, item, fitted(ctx, text, item, { w: room - lead - step, h: area.h }, f), f),
    );
    // One size for the whole list: that of the line that needs the smallest.
    const least = Math.min(...blocks.map((b) => b.fontPx));
    if (least < 0.97 * size && k > 0.02) {
      // Never past the size that fits: smaller ticks leave the words more room.
      k *= over ? 0.97 : Math.min(0.97, Math.sqrt(least / size));
      continue;
    }
    const title = c.title
      ? goesWith(
          sc,
          c.title,
          head,
          { w: room, h: area.h },
          { maxPx: 0.086 * px, maxLines: 2, leading: 1.02 },
          size,
        )
      : undefined;
    const gap = 0.7 * size;
    const under = title ? 0.95 * size : 0;
    const heights = blocks.map((b) => capsHeight(ctx, b, item));
    // On a card, accents and the last tick may hang in its margins; in full they need their room.
    const [air, tail] = over
      ? [0, 0]
      : [
          title ? Math.max(0, capsTop(ctx, title, head) - inkOf(ctx, title, head.font)[0]) : 0.2 * size,
          0.2 * size,
        ];
    const h =
      2 * pad +
      air +
      tail +
      (title ? capsHeight(ctx, title, head) + under : 0) +
      heights.reduce((sum, x) => sum + x, 0) +
      gap * (blocks.length - 1);
    if (h > area.h && k > 0.02) {
      k = smaller(k, h, area.h);
      continue;
    }
    // A card fills the width it is given.
    const w = over ? area.w : Math.max(title?.w ?? 0, ...blocks.map((b) => lead + step + b.w));
    const card = centred(area, w, h);
    const x = card.x + pad;
    let y = card.y + pad + air;
    const made: Layout = { card, rows: [], step, size };
    if (title) {
      made.title = {
        sprite: sprite(title, head),
        x: Math.round(x),
        y: Math.round(y - capsTop(ctx, title, head)),
      };
      y += capsHeight(ctx, title, head) + under;
    }
    blocks.forEach((block, i) => {
      const top = y - capsTop(ctx, block, item);
      const cap = capHeight(ctx, item.font, size);
      const r = 0.5 * size;
      made.rows.push({
        text: { sprite: sprite(block, item), x: Math.round(x + lead + step), y: Math.round(top) },
        tick: { x: x + r, y: top + (block.lines[0]?.baseline ?? 0) - cap / 2, r },
      });
      y += (heights[i] ?? 0) + gap;
    });
    return made;
  }
}
