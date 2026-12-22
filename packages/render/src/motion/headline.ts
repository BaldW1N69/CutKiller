/** A big tight headline, a line per cue; a small line above it, another at the bottom. */
import type { CanvasRenderingContext2D } from "canvas";
import { capHeight, sizeForXHeight } from "./kit";
import {
  asideScale,
  asideSize,
  balanced,
  climbs,
  fade,
  inkOf,
  lay,
  type Placed,
  rising,
  type Scene,
  type SceneOf,
  type Style,
  smaller,
  sprite,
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
  const { ctx, c, theme, s } = sc;
  const still = theme.pace === "still";
  const made = sc.cache.get(sc.g, "layout", () => layout(sc));
  const items = made.lines.flatMap((words, i) =>
    words.map((w, k) => rising(sc, w, sc.since(i) - (still ? 0 : 0.05 * k))),
  );
  if (made.kicker) items.push(rising(sc, made.kicker, s - (still ? 0 : 0.05)));
  if (made.caption) {
    const said = sc.since(c.lines.length - 1);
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
        : { font: theme.accentFont, tracking: 0, fill: theme.accent, shade },
  );
  // Two fonts as large to the eye: by their small letters, or their capitals when one has only these.
  const [low, high] = [xHeight(ctx, sc), capHeight(ctx, theme.display, 100)];
  const eye =
    low > 0.95 * high
      ? high / capHeight(ctx, theme.accentFont, 100)
      : Math.min(1.35, sizeForXHeight(ctx, theme.accentFont, low) / 100);
  const kick: Style = { font: theme.display, tracking: KICKER_TRACKING, fill: theme.accent, shade };
  const foot: Style = { font: theme.accentFont, tracking: 0, fill: theme.text, shade };
  const rule = { w: 0.055 * base * scale, h: Math.max(2, 0.0035 * base * scale), gap: 0.022 * base * scale };
  const kickerText = c.kicker?.toLocaleUpperCase(sc.language ?? "fr");
  for (let k = 1; ; ) {
    const px = k * scale * base;
    const small = asideScale(k) * scale * base;
    const blocks = c.lines.map((l, i) =>
      balanced(ctx, l.text, styles[i] as Style, area, {
        maxPx: 0.135 * px * (l.voice === "display" ? 1 : eye),
        maxLines: 2,
        leading: l.voice === "display" ? Math.min(1, theme.leading) : 0.95,
        align,
      }),
    );
    const kicker = kickerText
      ? balanced(
          ctx,
          kickerText,
          kick,
          { w: area.w - (centre ? 2 : 1) * (rule.w + rule.gap), h: area.h },
          { maxPx: 0.038 * small, maxLines: 1 },
        )
      : undefined;
    const caption = c.caption
      ? balanced(ctx, c.caption, foot, area, {
          maxPx: asideSize(ctx, foot.font, small),
          maxLines: 2,
          leading: 1.1,
          align,
        })
      : undefined;
    const inks = blocks.map((b, i) => inkOf(ctx, b, (styles[i] as Style).font));
    // Capitals fill their line: they need more air under them.
    const gap = (low > 0.95 * high ? 0.044 : 0.026) * px;
    const heights = inks.map(([a, b]) => b - a);
    const middle = heights.reduce((sum, h) => sum + h, 0) + gap * (blocks.length - 1);
    const head = kicker ? kicker.h + 1.2 * gap : 0;
    const tail = caption ? caption.h + 1.6 * gap : 0;
    if (head + middle + tail > area.h && k > 0.02) {
      k = smaller(k, head + middle + tail, area.h);
      continue;
    }

    const xOf = (w: number) => Math.round(centre ? area.x + (area.w - w) / 2 : area.x);
    // On a backdrop the caption goes to the foot of the frame; over the shot it stays with the lines.
    const room = over ? area.h : area.h - tail;
    const stack = head + middle + (over ? tail : 0);
    let y = area.y + (centre ? Math.max(0, room - stack) / 2 : Math.max(0, room - stack));
    const made: Layout = { lines: [], rules: [] };
    if (kicker) {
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
      const left = xOf(block.w);
      const top = Math.round(y - (inks[i]?.[0] ?? 0));
      made.lines.push(
        wordsOf(ctx, block, styles[i] as Style).map((w) => ({
          ...w,
          x: Math.round(left + w.x),
          y: Math.round(top + w.y),
        })),
      );
      y += (heights[i] ?? 0) + gap;
    });
    if (caption) {
      const top = over ? y - gap + 1.6 * gap : area.y + area.h - caption.h;
      made.caption = { sprite: sprite(caption, foot), x: xOf(caption.w), y: Math.round(top) };
    }
    return made;
  }
}

/** Height of the small letters of the display font at 100 px. */
const xHeight = (ctx: CanvasRenderingContext2D, sc: Scene) =>
  (100 * 100) / sizeForXHeight(ctx, sc.theme.display, 100);
