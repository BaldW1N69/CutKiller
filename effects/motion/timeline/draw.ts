/** The line goes from date to date and gets there on the word. Across a wide picture, down a tall one. */
import {
  capsHeight,
  capsTop,
  centred,
  ease,
  fade,
  fitted,
  lay,
  lineSprite,
  onCard,
  type Placed,
  type SceneOf,
  type Style,
  sprite,
  strokeReveal,
  withAlpha,
} from "../kit";

/** The line leaves this long before a date is said (s). */
const TRAVEL_S = 0.7;
const LAND_S = 0.4;
/** After the last date, the line goes on to its end. */
const ON_S = 0.9;
/** How present a date is once the next one is there. */
const PAST = 0.62;

interface Stop {
  x: number;
  y: number;
  when: Placed;
  label: Placed;
}
interface Layout {
  card: { x: number; y: number; w: number; h: number };
  stops: Stop[];
  /** Both ends of the line. */
  from: readonly [number, number];
  to: readonly [number, number];
  /** Of a dot. */
  r: number;
}

export function draw(sc: SceneOf<"timeline">): void {
  const { ctx, theme } = sc;
  const made = sc.cache.get(sc.g, "layout", () => layout(sc));
  const { stops, from, to, r } = made;
  const still = theme.pace === "still";
  const since = stops.map((_, i) => sc.since(2 * i, i === stops.length - 1 ? ON_S : LAND_S));
  const named = stops.map((_, i) => sc.since(2 * i + 1, LAND_S));
  const along = (p: { x: number; y: number }) => Math.hypot(p.x - from[0], p.y - from[1]);
  const whole = Math.hypot(to[0] - from[0], to[1] - from[1]);
  // From one date to the next, then a little past the last one: time goes on.
  let gone = 0;
  stops.forEach((stop, i) => {
    const p = still
      ? Number((since[i] as number) >= 0)
      : ease("ease-in-out-cubic", ((since[i] as number) + TRAVEL_S) / TRAVEL_S);
    gone += (along(stop) - gone) * p;
  });
  gone += (whole - gone) * ease("ease-out-expo", (since.at(-1) as number) / ON_S);
  onCard(sc, made.card, () => {
    strokeReveal(ctx, [from, to], 1, 0.22 * r, withAlpha(theme.text, 0.22));
    strokeReveal(ctx, [from, to], gone / whole, 0.42 * r, theme.accent);
    stops.forEach((stop, i) => {
      const elapsed = since[i] as number;
      if (elapsed < 0) return;
      const p = still ? 1 : ease("ease-out-back", elapsed / LAND_S);
      const next = since[i + 1];
      const old = next === undefined ? 0 : fade(theme.pace, next);
      ctx.beginPath();
      ctx.arc(stop.x, stop.y, r * p, 0, 2 * Math.PI);
      ctx.fillStyle = theme.accent;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(stop.x, stop.y, 0.45 * r * p, 0, 2 * Math.PI);
      ctx.fillStyle = theme.background;
      ctx.fill();
      const rise = (at: number) => (still ? 0 : 0.8 * r * (1 - ease("ease-out-expo", at / LAND_S)));
      const alpha = (at: number) => fade(theme.pace, at) * (1 - (1 - PAST) * old);
      const said = named[i] as number;
      lay(ctx, [
        { ...stop.when, y: Math.round(stop.when.y + rise(elapsed)), alpha: alpha(elapsed) },
        ...(said < 0
          ? []
          : [{ ...stop.label, y: Math.round(stop.label.y - rise(said)), alpha: alpha(said) }]),
      ]);
    });
  });
}

/** Years of the dates, when they all are. */
function years(items: readonly { when: string }[]): number[] | undefined {
  const all = items.map((i) => Number(/\b(\d{3,4})\b/.exec(i.when)?.[1] ?? Number.NaN));
  return all.every((y, i) => Number.isFinite(y) && (i === 0 || y > (all[i - 1] as number))) ? all : undefined;
}

/** Gaps in proportion to the time between dates, none under what the texts need. */
function gapsOf(needs: readonly number[], room: number, time: readonly number[] | undefined): number[] {
  const total = needs.reduce((a, b) => a + b, 0);
  if (!time) return needs.map((n) => n + (room - total) / needs.length);
  const spans = needs.map((_, i) => (time[i + 1] as number) - (time[i] as number));
  let [low, high] = [0, room / Math.min(...spans)];
  for (let k = 0; k < 40; k++) {
    const mid = (low + high) / 2;
    const used = needs.reduce((sum, n, i) => sum + Math.max(n, mid * (spans[i] as number)), 0);
    if (used > room) high = mid;
    else low = mid;
  }
  return needs.map((n, i) => Math.max(n, low * (spans[i] as number)));
}

function layout(sc: SceneOf<"timeline">): Layout {
  const { area } = sc;
  const wide = across(sc, area.w >= area.h);
  if (wide) return wide;
  return down(sc);
}

const styles = (sc: SceneOf<"timeline">): [Style, Style] => {
  const { theme } = sc;
  const shade = sc.over ? 0 : sc.shade;
  const one = { font: theme.display, tracking: theme.tracking, fill: theme.text, shade };
  return [one, one];
};

/** Side by side along a level line; nothing when the texts are too small that way. */
function across(sc: SceneOf<"timeline">, first: boolean): Layout | undefined {
  const { ctx, c, area, base, over } = sc;
  const [date, label] = styles(sc);
  const n = c.items.length;
  const time = years(c.items);
  const least = Math.max(over ? 0.03 * base : sc.least, 1);
  for (let k = 1; k > 0.04; k *= 0.96) {
    const big = (over ? 0.1 : 0.17) * base * k;
    const small = Math.max(over ? 0.05 * base * k : 0.068 * base * k, Math.min(least, 0.7 * big));
    if (small < least && first === false) return undefined;
    const pad = over ? 0.045 * base * Math.max(k, 0.3) : 0;
    const w = area.w - 2 * pad;
    const widest = Math.min(w / n - 0.3 * small, 7.5 * small);
    if (widest < small) continue;
    const cells = c.items.map((item) => ({
      when: lineSprite(ctx, item.when, big, date),
      label: fitted(
        ctx,
        item.label,
        label,
        { w: widest, h: 4 * small },
        { maxPx: small, maxLines: 3, leading: 1.12 },
      ),
    }));
    if (cells.some((one) => one.label.fontPx < 0.97 * small)) continue;
    const width = cells.map((one) => Math.max(one.when.block.w, one.label.w));
    const air = 0.55 * small;
    const needs = width.slice(1).map((v, i) => (v + (width[i] as number)) / 2 + air);
    const ends = ((width[0] as number) + (width[n - 1] as number)) / 2;
    if (needs.reduce((a, b) => a + b, 0) + ends > w) continue;
    const gaps = gapsOf(needs, w - ends, time);
    const r = 0.17 * small + 0.05 * big;
    const lines = Math.max(...cells.map((one) => capsHeight(ctx, one.label, label)));
    const up = capsHeight(ctx, (cells[0] as (typeof cells)[number]).when.block, date);
    const off = 1.1 * r + 0.42 * small;
    const drop = 0.35 * small;
    const h = 2 * pad + up + 2 * off + lines + drop;
    if (h > area.h) continue;
    const card = centred(area, area.w, h);
    const y = card.y + pad + up + off;
    let x = card.x + pad + (width[0] as number) / 2;
    const stops = cells.map((one, i): Stop => {
      if (i > 0) x += gaps[i - 1] as number;
      const { block } = one.when;
      return {
        x,
        y,
        when: {
          sprite: one.when,
          x: Math.round(x - block.w / 2),
          y: Math.round(y - off - up - capsTop(ctx, block, date)),
        },
        label: {
          sprite: sprite({ ...one.label, lines: middled(one.label) }, label),
          x: Math.round(x - one.label.w / 2),
          y: Math.round(y + off - capsTop(ctx, one.label, label)),
        },
      };
    });
    return { card, stops, from: [card.x + pad, y], to: [card.x + card.w - pad, y], r };
  }
  return undefined;
}

type Block = Placed["sprite"]["block"];
/** Its lines in its middle. */
const middled = (block: Block): Block["lines"] =>
  block.lines.map((l) => ({ ...l, x: (block.w - l.width) / 2 }));

/** One under the other, the line on their left. */
function down(sc: SceneOf<"timeline">): Layout {
  const { ctx, c, area, base, over } = sc;
  const [date, label] = styles(sc);
  const time = years(c.items);
  for (let k = 1; ; k *= 0.96) {
    const big = Math.max(1, (over ? 0.1 : 0.17) * base * k);
    const small = Math.max(1, 0.5 * big);
    const pad = over ? 0.45 * small : 0;
    const r = 0.17 * small + 0.05 * big;
    const left = 2 * r + 0.6 * small;
    const room = area.w - 2 * pad - left;
    const tiny = big < 3;
    const cells = c.items.map((item) => ({
      when: lineSprite(ctx, item.when, big, date),
      label: fitted(
        ctx,
        item.label,
        label,
        { w: Math.max(1, room), h: area.h },
        { maxPx: small, maxLines: 2, leading: 1.12 },
      ),
    }));
    const wide = Math.max(...cells.map((one) => Math.max(one.when.block.w, one.label.w)));
    if (!tiny && (wide > room || cells.some((one) => one.label.fontPx < 0.97 * small))) continue;
    const up = capsHeight(ctx, (cells[0] as (typeof cells)[number]).when.block, date);
    const heights = cells.map((one) => up + 0.55 * small + capsHeight(ctx, one.label, label));
    const needs = heights.slice(0, -1).map((h) => h + 0.95 * small);
    const last = heights.at(-1) as number;
    const least = needs.reduce((a, b) => a + b, 0) + last + 2 * pad + 0.4 * small;
    if (!tiny && least > area.h) continue;
    // Over the shot, no taller than it has to be; in its place, it takes the room there is.
    const h = Math.min(area.h, over ? 1.15 * least : Math.max(least, 0.92 * area.h));
    const gaps = gapsOf(needs, Math.max(least, h) - 2 * pad - last - 0.4 * small, time);
    const card = centred(area, over ? area.w : Math.min(area.w, left + wide), h);
    const x = card.x + pad + r;
    let top = card.y + pad;
    const stops = cells.map((one, i): Stop => {
      if (i > 0) top += gaps[i - 1] as number;
      const text = Math.round(card.x + pad + left);
      return {
        x,
        y: top + up / 2,
        when: { sprite: one.when, x: text, y: Math.round(top - capsTop(ctx, one.when.block, date)) },
        label: {
          sprite: sprite(one.label, label),
          x: text,
          y: Math.round(top + up + 0.55 * small - capsTop(ctx, one.label, label)),
        },
      };
    });
    return { card, stops, from: [x, card.y + pad + up / 2], to: [x, card.y + card.h - pad], r };
  }
}
