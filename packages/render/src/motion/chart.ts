/** A few values side by side: bars from a common zero, or a line; each one comes in at its cue. */
import type { Box } from "@cutkiller/core";
import type { CanvasRenderingContext2D } from "canvas";
import { capHeight, drawText, extents, type TextBlock, textWidth, withAlpha } from "./kit";
import {
  asideSize,
  balanced,
  capsHeight,
  capsTop,
  centred,
  climbs,
  decimalsOf,
  draws,
  fade,
  fitted,
  inkOf,
  lay,
  onCard,
  type Placed,
  type SceneOf,
  type Style,
  settle,
  sprite,
  withUnit,
} from "./scene";

/** A unit this long at most is written with every number; a longer one, once, above the chart. */
const SHORT_UNIT = 4;
/** How present the values that do not matter are, next to the one that does. */
const QUIET = 0.34;
const GROW_S = 0.75;
/** The line takes this long (s) from a value to the next. */
const REACH_S = 0.45;
/** From the cue of a point to its dot (s), then the climb of its number (s). */
const DOT_S = 0.7 * REACH_S;
const COUNT_S = 0.6;
/** With less time left than this (s), a number does not climb: it could be read on its way. */
const LEGIBLE_S = 0.3;

interface Column {
  /** Middle of the column. */
  x: number;
  /** Height of its value. */
  y: number;
  color: string;
  strong: boolean;
  decimals: number;
  px: number;
  label: Placed;
}

interface Layout {
  card: Box;
  /** What gaps, strokes and dots are fractions of: smaller than the frame's in a small box. */
  base: number;
  unit?: Placed;
  /** Written after every number. */
  suffix: string;
  zero: number;
  left: number;
  right: number;
  bar: number;
  columns: Column[];
}

export function drawChart(sc: SceneOf<"chart">): void {
  const made = sc.cache.get(sc.g, "layout", () => layout(sc));
  onCard(sc, made.card, () => {
    const { ctx, theme } = sc;
    if (made.unit) lay(ctx, [made.unit]);
    if (sc.c.kind === "bars") bars(sc, made);
    else line(sc, made);
    lay(
      ctx,
      made.columns.map((col, i) => ({
        ...col.label,
        alpha: 0.55 + 0.45 * fade(theme.pace, sc.since(i, GROW_S)),
      })),
    );
  });
}

/** The level every value starts from. */
function zeroLine(sc: SceneOf<"chart">, made: Layout): void {
  const { ctx, theme } = sc;
  const { base } = made;
  ctx.fillStyle = withAlpha(theme.text, 0.4);
  const thick = Math.max(1, 0.0022 * base);
  ctx.fillRect(made.left, made.zero, made.right - made.left, thick);
}

function bars(sc: SceneOf<"chart">, made: Layout): void {
  const { ctx, c, theme } = sc;
  const { base } = made;
  zeroLine(sc, made);
  made.columns.forEach((col, i) => {
    const since = sc.since(i, GROW_S);
    if (since < 0) return;
    const value = c.items[i]?.value ?? 0;
    const p = theme.pace === "lively" ? settle("lively", since, GROW_S) : climbs(since, GROW_S);
    const tip = made.zero + (col.y - made.zero) * p;
    ctx.fillStyle = col.strong ? col.color : withAlpha(col.color, QUIET);
    rounded(ctx, col.x - made.bar / 2, made.zero, made.bar, tip - made.zero, 0.01 * base);
    figure(sc, made, col, value, counts(sc, i, since, GROW_S), tip, value < 0 ? "under" : "over");
  });
}

/** How far a number has climbed, `since` its moment: at once to its value when there is no time to. */
const counts = (sc: SceneOf<"chart">, i: number, since: number, lengthS: number) =>
  sc.room(i) < LEGIBLE_S ? 1 : climbs(since, lengthS);

/** A bar from its foot, rounded at the other end only; `h` negative goes up. */
function rounded(
  ctx: CanvasRenderingContext2D,
  x: number,
  foot: number,
  w: number,
  h: number,
  round: number,
) {
  if (h === 0) return;
  const r = Math.min(round, Math.abs(h), w / 2);
  const [tip, k] = [foot + h, Math.sign(h)];
  ctx.beginPath();
  ctx.moveTo(x, foot);
  ctx.lineTo(x, tip - k * r);
  ctx.quadraticCurveTo(x, tip, x + r, tip);
  ctx.lineTo(x + w - r, tip);
  ctx.quadraticCurveTo(x + w, tip, x + w, tip - k * r);
  ctx.lineTo(x + w, foot);
  ctx.closePath();
  ctx.fill();
}

/** The number of a column on its way up, on the outer side of `y`; `lean` moves it left or right. */
function figure(
  sc: SceneOf<"chart">,
  made: Layout,
  col: Column,
  value: number,
  p: number,
  y: number,
  side: "over" | "under",
  lean = 0,
  curve: readonly (readonly [number, number])[] = [],
): void {
  const { ctx, theme, language } = sc;
  const { base } = made;
  const text = withUnit(p >= 1 ? value : value * p, col.decimals, made.suffix, language);
  const { display: font, tracking } = theme;
  const width = textWidth(ctx, text, font, col.px, tracking);
  const gap = 0.016 * base;
  const pitch = (made.right - made.left) / made.columns.length;
  const shift = Math.min(0.45 * width, Math.max(0, pitch - width - gap));
  // Not into the next column. Never past the edges of the chart either, for the first and last points of a line.
  const x = Math.min(Math.max(col.x + lean * shift - 0.5 * width, made.left), made.right - width);
  let baseline = side === "over" ? y - gap : y + gap + capHeight(ctx, font, col.px);
  if (side === "over") {
    // Above all of the curve it stands over, where it will stand once at its value: never crossed.
    const last = textWidth(ctx, withUnit(value, col.decimals, made.suffix, language), font, col.px, tracking);
    const under = curve.filter(([cx]) => Math.abs(cx - x - width / 2) <= (last + gap) / 2);
    baseline = Math.min(baseline, ...under.map(([, cy]) => cy - gap));
  }
  if (p > 0) drawText(ctx, text, x, baseline, { font, px: col.px, tracking, fill: col.color });
}

function line(sc: SceneOf<"chart">, made: Layout): void {
  const { ctx, c, theme } = sc;
  // Dots stay apart, however close the columns.
  const base = Math.min(made.base, (12 * (made.right - made.left)) / made.columns.length);
  zeroLine(sc, made);
  const points = made.columns.map((col) => [col.x, col.y] as const);
  const curve = smooth(points);
  // How far along the line has come: it reaches each value just after its cue.
  const sinceCue = (i: number) => sc.since(i, DOT_S + COUNT_S);
  let reach = 0;
  points.forEach((_, i) => {
    if (i > 0) reach += draws(sinceCue(i), REACH_S);
  });
  const n = Math.floor(reach);
  const shown = curve.slice(0, n * STEPS + 1);
  const rest = (reach - n) * STEPS;
  const [a, b] = [curve[n * STEPS + Math.floor(rest)], curve[n * STEPS + Math.floor(rest) + 1]];
  shown.push(...curve.slice(n * STEPS + 1, n * STEPS + Math.floor(rest) + 1));
  if (a && b) {
    const u = rest - Math.floor(rest);
    shown.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]);
  }
  const strong = c.emphasize === undefined ? theme.accent : theme.text;
  const [first, last] = [shown[0], shown.at(-1)];
  if (first && last && reach > 0) {
    const trace = () => {
      ctx.beginPath();
      ctx.moveTo(first[0], first[1]);
      for (const [x, y] of shown) ctx.lineTo(x, y);
    };
    trace();
    ctx.lineTo(last[0], made.zero);
    ctx.lineTo(first[0], made.zero);
    ctx.closePath();
    const ys = points.map(([, y]) => y);
    const [top, bottom] = [Math.min(made.zero, ...ys), Math.max(made.zero, ...ys)];
    const wash = ctx.createLinearGradient(0, top, 0, Math.max(bottom, top + 1));
    const at = (made.zero - top) / Math.max(1, bottom - top);
    wash.addColorStop(0, withAlpha(strong, at > 0 ? 0.26 : 0));
    wash.addColorStop(at, withAlpha(strong, 0));
    wash.addColorStop(1, withAlpha(strong, at < 1 ? 0.26 : 0));
    ctx.fillStyle = wash;
    ctx.fill();
    trace();
    ctx.strokeStyle = strong;
    ctx.lineWidth = 0.0075 * base;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();
  }
  made.columns.forEach((col, i) => {
    const since = sinceCue(i) - (i === 0 ? 0 : DOT_S);
    if (since < 0) return;
    const value = c.items[i]?.value ?? 0;
    const size = (col.strong ? 0.0165 : 0.0115) * base * settle(theme.pace, since, 0.35);
    ctx.fillStyle = theme.background;
    ctx.beginPath();
    ctx.arc(col.x, col.y, size + 0.005 * base, 0, 2 * Math.PI);
    ctx.fill();
    ctx.fillStyle = col.color;
    ctx.beginPath();
    ctx.arc(col.x, col.y, size, 0, 2 * Math.PI);
    ctx.fill();
    // Off the line: under a dip when there is room above zero, else on the side it does not rise to.
    const [prev, next] = [points[i - 1], points[i + 1]].map((q) => q !== undefined && q[1] < col.y - 1);
    const off = 0.018 * base;
    const deep = off + 1.7 * capHeight(ctx, theme.display, col.px);
    const under =
      (prev || i === 0) &&
      (next || i === points.length - 1) &&
      (col.y > made.zero || col.y + deep < made.zero);
    const lean = under ? 0 : Number(prev) - Number(next);
    figure(
      sc,
      made,
      col,
      value,
      counts(sc, i, since, COUNT_S),
      col.y + (under ? off : -off),
      under ? "under" : "over",
      lean,
      curve,
    );
  });
}

/** Segments the curve is drawn with, from a value to the next. */
const STEPS = 24;

/** A curve through points that never goes past them: it shows no high nor low nobody gave. */
function smooth(points: readonly (readonly [number, number])[]): [number, number][] {
  const slope = points.slice(1).map((q, i) => {
    const [x, y] = points[i] as readonly [number, number];
    return (q[1] - y) / (q[0] - x);
  });
  const tangents = points.map((_, i) => {
    const [a, b] = [slope[i - 1], slope[i]];
    if (a === undefined || b === undefined) return a ?? b ?? 0;
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return points.flatMap(([x, y], i): [number, number][] => {
    const next = points[i + 1];
    if (!next) return [[x, y]];
    const w = next[0] - x;
    const [m0, m1] = [(tangents[i] ?? 0) * w, (tangents[i + 1] ?? 0) * w];
    return Array.from({ length: STEPS }, (_, k): [number, number] => {
      const u = k / STEPS;
      const [u2, u3] = [u * u, u * u * u];
      return [
        x + u * w,
        (2 * u3 - 3 * u2 + 1) * y + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * next[1] + (u3 - u2) * m1,
      ];
    });
  });
}

/** The plot has at least this share of the height in a box too low for the usual sizes. */
const PLOT_MIN = 0.3;

function layout(sc: SceneOf<"chart">): Layout {
  const { area } = sc;
  for (let k = 1; ; k *= 0.94) {
    const { made, left, most } = layoutAt(sc, k * sc.base);
    // As designed when it fits; otherwise everything smaller together, for the bars to be seen.
    const fits =
      k === 1 && sc.over ? Math.min(left, most) >= 0.04 * sc.base : left >= Math.min(most, PLOT_MIN * area.h);
    if (fits || k < 0.02) return made();
  }
}

/** The chart at the sizes that go with `base`: the height left for its plot, and the most it takes. */
function layoutAt(sc: SceneOf<"chart">, base: number): { made: () => Layout; left: number; most: number } {
  const { ctx, c, theme, area, over, language } = sc;
  const scale = over ? 1 : 1.35;
  const shade = over ? 0 : sc.shade;
  const n = c.items.length;
  const { display: font, tracking } = theme;
  const unit = c.unit.trim();
  const suffix = unit.length <= SHORT_UNIT ? unit : "";
  const small: Style = { font: theme.accentFont, tracking: 0, fill: theme.text, shade };
  const pad = over ? Math.min(0.045 * base, 0.08 * area.w) : 0;
  const w = area.w;
  const inner = w - 2 * pad;
  const pitch = inner / n;

  const decimals = c.items.map((i) => decimalsOf(i.value));
  const finals = c.items.map((i, k) => withUnit(i.value, decimals[k] ?? 0, suffix, language));
  const fits = (text: string, max: number, room: number) =>
    Math.min(max, (max * room) / Math.max(1, textWidth(ctx, text, font, max, tracking)));
  const isStrong = (i: number) => c.emphasize === undefined || c.emphasize === i;
  const usual = Math.min(
    ...finals.map((t) =>
      fits(t, (over ? 0.068 : 0.09) * base * scale, (c.kind === "line" ? 0.8 : 0.9) * pitch),
    ),
  );
  // The one that matters is also the largest.
  const sizes = finals.map((t, i) => (c.emphasize === i ? fits(t, 1.32 * usual, 0.98 * pitch) : usual));

  const captions = Math.min(sc.least, usual);
  const xMax = Math.max(asideSize(ctx, small.font, base * scale), captions);
  const labelsAt = (maxPx: number, room = 0.88 * pitch) =>
    c.items.map((i) =>
      fitted(
        ctx,
        i.label,
        small,
        { w: room, h: area.h },
        { maxPx, maxLines: 2, leading: 1, align: "center" },
      ),
    );
  let labels: TextBlock[] = labelsAt(xMax);
  // All at the size of the one that needs the smallest.
  let least = Math.min(...labels.map((l) => l.fontPx));
  // Many columns: every other label goes a line lower, and each has twice the width.
  const stepped = n > 3 && least < Math.max(0.55 * xMax, captions);
  // Less than two columns in full: the first and the last, held back by the edges, meet no other.
  const twice = (over ? 1.7 : 1.62) * pitch;
  if (stepped) least = Math.min(...labelsAt(Math.max(0.64 * xMax, captions), twice).map((l) => l.fontPx));
  labels = labelsAt(least, stepped ? twice : undefined);

  const caption =
    suffix === unit
      ? undefined
      : balanced(ctx, unit, small, { w: inner, h: area.h }, { maxPx: xMax, maxLines: 1 });
  const values = c.items.map((i) => i.value);
  const [max, min] = [Math.max(0, ...values), Math.min(0, ...values)];
  const tall = Math.max(...sizes.map((px) => capHeight(ctx, font, px)));
  const beside = tall + (c.kind === "line" ? 0.034 : 0.018) * base;
  const above = max > 0 || min === 0 ? beside : 0;
  const below = min < 0 ? beside : c.kind === "line" ? 0.02 * base : 0;
  const lower = stepped ? 0.88 * Math.max(...labels.map((l) => l.h)) : 0;
  const foot = Math.max(...labels.map((l) => l.h)) + lower;
  // On a card its accents may hang in the margin.
  const air =
    caption && !over ? Math.max(0, capsTop(ctx, caption, small) - inkOf(ctx, caption, small.font)[0]) : 0;
  const top = caption ? air + capsHeight(ctx, caption, small) + 0.035 * base : 0;
  // The tails of the labels may hang in the margin of a card.
  const tails = over ? 0.2 * (labels[0]?.fontPx ?? 0) : 0;
  const fixed = 2 * pad + top + above + below + 0.022 * base + foot - tails;
  const [left, most] = [area.h - fixed, Math.min((over ? 0.4 : 0.62) * base, 0.95 * inner)];
  const plot = Math.max(1, Math.min(left, most));
  const card = centred(area, w, fixed + plot);
  const y0 = card.y + pad + top + above;
  const span = max - min || 1;
  const yOf = (v: number) => y0 + ((max - v) / span) * plot;
  const x0 = card.x + pad;
  const labelTop = y0 + plot + below + 0.022 * base;
  const made = (): Layout => ({
    card,
    base,
    ...(caption && {
      unit: {
        sprite: sprite(caption, small),
        x: Math.round(x0),
        y: Math.round(card.y + pad + air - capsTop(ctx, caption, small)),
      },
    }),
    suffix,
    zero: Math.round(max === 0 && min === 0 ? y0 + plot : yOf(0)),
    left: x0,
    right: x0 + inner,
    bar: Math.min(0.66 * pitch, (over ? 0.17 : 0.3) * base * scale),
    columns: c.items.map((item, i) => {
      const x = x0 + (i + 0.5) * pitch;
      const label = labels[i] as TextBlock;
      // The tail of a leaning « J » goes further left than its line.
      const starts = label.lines.map((l) => extents(ctx, [l.text], small.font, label.fontPx).left);
      const lean = over ? 0 : Math.max(0, ...starts.map((left) => -left));
      return {
        x,
        y: max === 0 && min === 0 ? Math.round(y0 + plot) : yOf(item.value),
        color: c.emphasize === i ? theme.accent : theme.text,
        strong: isStrong(i),
        decimals: decimals[i] ?? 0,
        px: sizes[i] ?? usual,
        label: {
          sprite: sprite(label, small),
          x: Math.round(Math.min(Math.max(x - label.w / 2, x0 + lean), x0 + inner - label.w)),
          y: Math.round(labelTop + (i % 2) * lower),
        },
      };
    }),
  });
  return { made, left, most };
}
