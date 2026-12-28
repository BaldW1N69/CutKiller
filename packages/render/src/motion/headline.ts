/** A big tight headline, a line per cue; a small line above it, another just under it. */
import type { CanvasRenderingContext2D } from "canvas";
import { capHeight, sizeForXHeight } from "./kit";
import {
  asideScale,
  asideSize,
  balanced,
  climbs,
  fade,
  firstScale,
  goesWith,
  inkOf,
  lay,
  type Placed,
  rising,
  type Scene,
  type SceneOf,
  type Style,
  smaller,
  sprite,
  trueScale,
  wordsOf,
} from "./scene";

/** Space between the letters of the line above: small capitals set wide. */
const KICKER_TRACKING = 0.14;

interface Layout {
  lines: Placed[][];
  kicker?: Placed;
  /** Thin rules beside the kicker, and the end they grow from. */
  rules: { x: number; y: number; w: number; h: number; from: "left" | "right" }[];
  caption?: Placed;
}

export function drawHeadline(sc: SceneOf<"headline">): void {
  const { ctx, c, theme } = sc;
  const still = theme.pace === "still";
  const made = sc.cache.get(sc.g, sc.g.letters ? `layout-${theme.display.file}` : "layout", () => layout(sc));
  const last = c.lines.length - 1;
  // Its words one after the other, then the caption under the last line.
  const needs = (i: number) =>
    Math.max(0.58 + 0.05 * ((made.lines[i]?.length ?? 1) - 1), made.caption && i === last ? 0.75 : 0);
  const items = made.lines.flatMap((words, i) =>
    words.map((w, k) => rising(sc, w, sc.since(i, needs(i)) - (still ? 0 : 0.05 * k))),
  );
  const s = sc.hurried(sc.s, 0.72);
  if (made.kicker) items.push(rising(sc, made.kicker, s - (still ? 0 : 0.05)));
  if (made.caption) {
    const said = sc.since(last, needs(last));
    items.push({ ...made.caption, alpha: fade(theme.pace, said - (still ? 0 : 0.35)) });
  }
  const grown = still ? 1 : climbs(s - 0.12, 0.6);
  ctx.fillStyle = theme.accent;
  for (const r of made.rules) {
    const w = r.w * grown;
    ctx.fillRect(r.from === "right" ? r.x + r.w - w : r.x, r.y, w, r.h);
  }
  lay(ctx, items);
}

function layout(sc: SceneOf<"headline">): Layout {
  const { ctx, c, theme, area, base, over, shade } = sc;
  const centre = c.align === "center";
  const align = centre ? "center" : "left";
  const scale = over ? 1 : 1.3;
  const styles = c.lines.map(
    ({ voice }): Style =>
      voice === "display"
        ? { font: theme.display, tracking: theme.tracking, fill: theme.text, shade }
        : { font: theme.accentFont, tracking: 0, fill: sc.strong, shade },
  );
  // Two fonts as large to the eye: by their small letters, or their capitals when one has only these.
  const [low, high] = [xHeight(ctx, sc), capHeight(ctx, theme.display, 100)];
  const eye =
    low > 0.95 * high
      ? high / capHeight(ctx, theme.accentFont, 100)
      : Math.min(1.35, sizeForXHeight(ctx, theme.accentFont, low) / 100);
  const kick: Style = { font: theme.display, tracking: KICKER_TRACKING, fill: theme.accent, shade };
  const foot: Style = { font: theme.accentFont, tracking: 0, fill: theme.text, shade };
  // The rules beside the line above: a third of the width at most, less when it must be read from afar.
  const slim = Math.min(1, ((over ? 0.3 : 0.16) * area.w) / ((centre ? 2 : 1) * 0.077 * base * scale));
  const [ruleW, ruleGap] = [0.055 * base * scale * slim, 0.022 * base * scale * slim];
  const kickerText = c.kicker?.toLocaleUpperCase(sc.language ?? "fr");
  for (let k = firstScale(sc, 0.135 * scale * base); ; ) {
    const px = k * scale * base;
    const small = asideScale(k) * scale * base;
    const most = (l: (typeof c.lines)[number]) => 0.135 * px * (l.voice === "display" ? 1 : eye);
    const blocks = c.lines.map((l, i) =>
      balanced(ctx, l.text, styles[i] as Style, area, {
        maxPx: most(l),
        maxLines: 2,
        leading: l.voice === "display" ? Math.min(1, theme.leading) : 0.95,
        align,
      }),
    );
    const shares = c.lines.map((l, i) => (blocks[i]?.fontPx ?? 0) / most(l));
    const real = trueScale(sc, k, Math.max(...shares), 1);
    if (real < k) {
      k = real;
      continue;
    }
    const main = Math.min(...blocks.map((b) => b.fontPx));
    const kicker = kickerText
      ? balanced(
          ctx,
          kickerText,
          kick,
          { w: area.w - (centre ? 2 : 1) * (ruleW + ruleGap), h: area.h },
          { maxPx: Math.max(0.038 * small, Math.min(sc.least, main)), maxLines: 1 },
        )
      : undefined;
    const caption = c.caption
      ? goesWith(
          sc,
          c.caption,
          foot,
          area,
          { maxPx: asideSize(ctx, foot.font, small), maxLines: 2, leading: 1.1, align },
          main,
        )
      : undefined;
    const inks = blocks.map((b, i) => inkOf(ctx, b, (styles[i] as Style).font));
    // Capitals fill their line: they need more air under them.
    const gap = (low > 0.95 * high ? 0.044 : 0.026) * px;
    const heights = inks.map(([a, b]) => b - a);
    const middle = heights.reduce((sum, h) => sum + h, 0) + gap * (blocks.length - 1);
    const head = kicker ? kicker.h + 1.2 * gap : 0;
    // The caption is part of the title: no further from it than the size of its letters.
    const air = caption ? capHeight(ctx, foot.font, caption.fontPx) : 0;
    const [footTop, footEnd] = caption ? inkOf(ctx, caption, foot.font) : [0, 0];
    const tail = air + footEnd - footTop;
    if (head + middle + tail > area.h && k > 0.02) {
      k = smaller(k, head + middle + tail, area.h);
      continue;
    }

    const xOf = (w: number) => Math.round(centre ? area.x + (area.w - w) / 2 : area.x);
    const left = Math.max(0, area.h - head - middle - tail);
    let y = area.y + (centre ? left / 2 : left);
    const made: Layout = { lines: [], rules: [] };
    if (kicker) {
      // No longer than suits its letters, when these are small.
      const rule = {
        w: Math.min(ruleW, 2.2 * kicker.fontPx),
        h: Math.max(1, Math.min(Math.max(2, 0.0035 * base * scale), 0.2 * kicker.fontPx)),
        gap: Math.min(ruleGap, kicker.fontPx),
      };
      const shift = centre ? 0 : rule.w + rule.gap;
      const x = xOf(kicker.w) + Math.round(shift);
      made.kicker = { sprite: sprite(kicker, kick), x, y: Math.round(y) };
      const mid = y + (kicker.lines[0]?.baseline ?? 0) - capHeight(ctx, kick.font, kicker.fontPx) / 2;
      const at = { y: Math.round(mid - rule.h / 2), w: rule.w, h: Math.round(rule.h) };
      made.rules.push({ ...at, x: x - rule.gap - rule.w, from: centre ? "right" : "left" });
      if (centre) made.rules.push({ ...at, x: x + kicker.w + rule.gap, from: "left" });
      y += head;
    }
    blocks.forEach((block, i) => {
      const x = xOf(block.w);
      const top = Math.round(y - (inks[i]?.[0] ?? 0));
      made.lines.push(
        wordsOf(ctx, block, styles[i] as Style).map((w) => ({
          ...w,
          x: Math.round(x + w.x),
          y: Math.round(top + w.y),
        })),
      );
      y += (heights[i] ?? 0) + gap;
    });
    if (caption) {
      const top = y - gap + air - footTop;
      made.caption = { sprite: sprite(caption, foot), x: xOf(caption.w), y: Math.round(top) };
    }
    return made;
  }
}

/** Height of the small letters of the display font at 100 px. */
const xHeight = (ctx: CanvasRenderingContext2D, sc: Scene) =>
  (100 * 100) / sizeForXHeight(ctx, sc.theme.display, 100);
