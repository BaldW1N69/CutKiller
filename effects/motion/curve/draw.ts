/** Letters that slide along a curve to their place, then live on it. */
import {
  type CanvasRenderingContext2D,
  capHeight,
  drawText,
  type FontRef,
  fade,
  graphemes,
  lineSprite,
  type SceneOf,
  type Sprite,
  settle,
  spaced,
  textWidth,
} from "../kit";

/** A letter leaves this long after the one before it, all of them within this long (s). */
const STEP_S = 0.035;
const SPREAD_S = 0.45;
const SLIDE_S = 0.6;
/** Turns of the ring in a second, and swells of the wave: felt more than watched. */
const TURN = 0.045;
const SWELL = 0.16;
/** Between the words and themselves, when they go round more than once. */
const LINK = "  ·  ";

interface Point {
  x: number;
  y: number;
  angle: number;
}
interface Path {
  length: number;
  /** Height of all that is written on it. */
  tall: number;
  /** Whether it is still a curve: large letters would leave it no height. */
  bent: boolean;
  /** The point so far along it; it goes on past its ends. */
  at(u: number, s: number): Point;
}
interface Letter {
  text: string;
  /** Its middle along the path, and its width. */
  u: number;
  w: number;
  shade: Sprite;
}
interface Layout {
  px: number;
  path: Path;
  letters: Letter[];
  /** From the path down to the baseline: the capitals are centred on a ring, set on the others. */
  drop: number;
}

export function draw(sc: SceneOf<"curve">): void {
  const { ctx, theme } = sc;
  const { px, path, letters, drop } = sc.cache.get(sc.g, "layout", () => layout(sc));
  const step = Math.min(STEP_S, SPREAD_S / Math.max(1, letters.length));
  const said = sc.since(0, 1.15 * SLIDE_S + step * letters.length);
  if (said < 0) return;
  const still = theme.pace === "still";
  const placed = letters.map((l, i) => {
    const mine = still ? said : said - step * i;
    // From ahead of its place: the one behind it is nearer its own, and they never meet.
    const ahead = (0.5 + (1.6 * i) / letters.length) * px * (1 - settle(theme.pace, mine, SLIDE_S));
    return { l, ...path.at(l.u + ahead, still ? 0 : sc.s), alpha: fade(theme.pace, mine) };
  });
  const whole = ctx.globalAlpha;
  const style = { font: theme.display, px, tracking: 0, fill: theme.text };
  for (const part of ["shade", "ink"] as const)
    for (const { l, x, y, angle, alpha } of placed) {
      if (alpha <= 0) continue;
      ctx.save();
      ctx.globalAlpha = whole * alpha;
      ctx.translate(x, y);
      ctx.rotate(angle);
      if (part === "ink") drawText(ctx, l.text, -l.w / 2, drop, style);
      else if (l.shade.shade) {
        const top = drop - (l.shade.block.lines[0]?.baseline ?? 0);
        ctx.drawImage(l.shade.shade, -l.w / 2 - l.shade.shadePad, top - l.shade.shadePad);
      }
      ctx.restore();
    }
}

function layout(sc: SceneOf<"curve">): Layout {
  const { ctx, c, theme, area, base } = sc;
  const font = theme.display;
  for (let px = (c.shape === "ring" ? 0.12 : 0.21) * base; ; px *= 0.96) {
    const path = PATHS[c.shape](area, px, sc.over ? 1.6 : 0.6);
    const times = c.shape === "ring" ? timesRound(ctx, c.text, font, px, theme.tracking, path.length) : 1;
    const text = c.shape === "ring" ? (c.text + LINK).repeat(times) : c.text;
    const width = textWidth(ctx, text, font, px, theme.tracking);
    if ((width > 0.97 * path.length || path.tall > area.h || !path.bent) && px > 2) continue;
    // Round and round, the words share the ring evenly; elsewhere they sit in its middle.
    const spare = path.length - width;
    const parts = partsOf(ctx, text, font, px, theme.tracking);
    const air = c.shape === "ring" ? spare / parts.length : 0;
    const start = c.shape === "ring" ? 0 : spare / 2;
    // The shadows of letters side by side add up: one time is enough.
    const shade = Math.min(1, sc.shade);
    const letters = parts.flatMap(({ text: t, x }, i) => {
      if (!t.trim()) return [];
      const w = textWidth(ctx, t, font, px, 0);
      const style = { font, tracking: 0, fill: theme.text, shade };
      return [{ text: t, u: start + x + i * air + w / 2, w, shade: lineSprite(ctx, t, px, style) }];
    });
    return { px, path, letters, drop: c.shape === "ring" ? capHeight(ctx, font, px) / 2 : 0 };
  }
}

/** How often the words go round: enough to be read whatever its turn, once when they are long. */
function timesRound(
  ctx: CanvasRenderingContext2D,
  text: string,
  font: FontRef,
  px: number,
  tracking: number,
  length: number,
): number {
  return Math.max(1, Math.floor(length / textWidth(ctx, text + LINK, font, px, tracking)));
}

/** Letter by letter, or word by word in a script whose letters hold together. */
function partsOf(ctx: CanvasRenderingContext2D, text: string, font: FontRef, px: number, tracking: number) {
  if (spaced(text)) return graphemes(ctx, text, font, px, tracking);
  let before = "";
  return text.split(/(?<=\s)/).map((word) => {
    const x = textWidth(ctx, before, font, px, tracking);
    before += word;
    return { text: word.trimEnd(), x };
  });
}

type Area = SceneOf<"curve">["area"];

const PATHS: Record<SceneOf<"curve">["c"]["shape"], (area: Area, px: number, side: number) => Path> = {
  /** Part of a circle, its ends down; leaning out there, its letters need room on each `side`. */
  arch(area, px, side) {
    const chord = Math.max(px, area.w - side * px);
    const rise = Math.max(0.002 * chord, Math.min(0.2 * chord, area.h - 1.5 * px));
    const r = (chord ** 2 / 4 + rise ** 2) / (2 * rise);
    const half = Math.asin(Math.min(1, chord / 2 / r));
    const cx = area.x + area.w / 2;
    const top = area.y + (area.h - rise - 1.2 * px) / 2 + px;
    return {
      length: 2 * half * r,
      tall: rise + 1.4 * px,
      bent: rise >= Math.min(0.12 * chord, 0.3 * area.h),
      at: (u) => {
        const angle = u / r - half;
        return { x: cx + r * Math.sin(angle), y: top + r * (1 - Math.cos(angle)), angle };
      },
    };
  },
  /** One swell across, which goes on moving under the letters. */
  wave(area, px) {
    const w = area.w - 0.6 * px;
    const high = Math.max(0, Math.min(0.045 * area.w, (area.h - 1.5 * px) / 2));
    const k = (2 * Math.PI) / w;
    const middle = area.y + area.h / 2 + 0.35 * px;
    return {
      length: w,
      tall: 2 * high + 1.4 * px,
      bent: high >= Math.min(0.03 * w, 0.12 * area.h),
      at: (u, s) => {
        const phase = k * u - 2 * Math.PI * SWELL * s;
        return {
          x: area.x + (area.w - w) / 2 + u,
          y: middle - high * Math.sin(phase),
          angle: Math.atan(-high * k * Math.cos(phase)),
        };
      },
    };
  },
  /** All round, from the top, turning slowly. */
  ring(area, px) {
    const r = Math.max(px, Math.min(area.w, area.h) / 2 - 0.75 * px);
    const [cx, cy] = [area.x + area.w / 2, area.y + area.h / 2];
    return {
      length: 2 * Math.PI * r,
      tall: 2 * r + 1.4 * px,
      bent: true,
      at: (u, s) => {
        const angle = u / r + 2 * Math.PI * TURN * s;
        return { x: cx + r * Math.sin(angle), y: cy - r * Math.cos(angle), angle };
      },
    };
  },
};
