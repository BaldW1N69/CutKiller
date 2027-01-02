/** A globe that turns to each place before its name is said; the dot lands on the word. */
import {
  type Box,
  type Canvas,
  ease,
  lay,
  lineSprite,
  type Placed,
  roundRect,
  type SceneOf,
  type Sprite,
  withAlpha,
} from "../kit";
import { atlas, locate, walk } from "./atlas";
import { between, type Colours, dot, globe, seen, type Vec, type View, vec } from "./globe";

/** The camera, and the line it follows, leave this long before the word, and settle this long after (s). */
const LEAD_S = 0.75;
const SETTLE_S = 0.55;
/** A dot lands in this long; the last look at the whole way starts this long after the last word (s). */
const DOT_S = 0.35;
/** The ring around a dot leaves in this long. */
const WAVE_S = 0.8;
const WHOLE_S = 0.9;
/** Never nearer than this many degrees from the middle to the edge: the outlines are no finer. */
const NEAREST = 7;
/** How high a line flies, for its length. */
const FLIGHT = 0.17;

type Side = "on" | "right" | "left" | "above" | "below";
interface Spot {
  p: Vec;
  whole: boolean;
  /** A country large enough to have its name on it. */
  wide: boolean;
  country: number;
  label: Sprite;
  side: Side;
}
interface Layout {
  spots: Spot[];
  views: View[];
  /** The whole way, when no view shows it. */
  all: View | undefined;
  far: View;
  px: number;
}

export function draw(sc: SceneOf<"map">): void {
  const { ctx, c, theme, area, over, base, frame } = sc;
  const { spots, views, all, far, px } = sc.cache.get(sc.g, "layout", () => layout(sc));
  const still = theme.pace === "still";
  // In place of the shot, a little past its edges: it may be brought slowly nearer from further away.
  const past = over ? 0 : 0.06 * base;
  const box = over ? area : { x: -past, y: -past, w: frame.w + 2 * past, h: frame.h + 2 * past };
  const middle = { x: area.x + area.w / 2, y: area.y + area.h / 2 };
  const last = spots.length - 1;
  const needs = (i: number) => (i === last && all ? WHOLE_S + LEAD_S + SETTLE_S : Math.max(SETTLE_S, WAVE_S));
  const since = spots.map((_, i) => sc.since(i, needs(i)));

  let view = still ? (all ?? (views.at(-1) as View)) : far;
  if (!still) {
    const go = (to: View, elapsed: number) => {
      const p = ease("ease-in-out-cubic", (elapsed + LEAD_S) / (LEAD_S + SETTLE_S));
      view = { centre: between(view.centre, to.centre, p), r: view.r * (to.r / view.r) ** p };
    };
    views.forEach((to, i) => {
      go(to, since[i] as number);
    });
    if (all) go(all, (since[last] as number) - WHOLE_S - LEAD_S);
  }

  ctx.save();
  if (over) {
    roundRect(ctx, box.x, box.y, box.w, box.h, 0.05 * Math.min(box.w, box.h));
    ctx.clip();
  }
  const on = (i: number) => Math.min(1, Math.max(0, (since[i] as number) / DOT_S));
  const marked = spots.flatMap((s, i) => {
    const p = on(i);
    if (p <= 0) return [];
    return [
      {
        country: s.country,
        fill: s.whole ? withAlpha(theme.accent, 0.5 * p) : withAlpha(theme.text, 0.09 * p),
      },
    ];
  });
  const key = JSON.stringify([view, marked]);
  const kept = sc.cache.get(sc.g, "ground", (): { key: string; picture?: Canvas } => ({ key: "" }));
  if (kept.key !== key || !kept.picture) {
    // The same view again and again once it is there: painted once.
    const size = { w: Math.ceil(box.w), h: Math.ceil(box.h), cx: middle.x - box.x, cy: middle.y - box.y };
    kept.picture = globe(view, size, coloursOf(theme), Math.max(1, 0.0013 * base), marked);
    kept.key = key;
  }
  ctx.drawImage(kept.picture, box.x, box.y);
  ctx.translate(middle.x, middle.y);

  if (c.route)
    for (let i = 1; i < spots.length; i++) {
      const p = still
        ? Number((since[i] as number) >= 0)
        : ease("ease-in-out-cubic", ((since[i] as number) + LEAD_S) / LEAD_S);
      if (p > 0) fly(sc, view, (spots[i - 1] as Spot).p, (spots[i] as Spot).p, p, px);
    }

  const labels: Placed[] = [];
  spots.forEach((s, i) => {
    const elapsed = since[i] as number;
    if (elapsed < 0) return;
    const at = seen(view, s.p);
    if (at.z < 0.08) return;
    const p = still ? 1 : on(i);
    if (!s.whole) {
      const r = 0.17 * px * ease("ease-out-back", p);
      // One ring leaves as it lands.
      const wave = still ? 1 : Math.min(1, elapsed / WAVE_S);
      if (wave < 1) {
        ctx.strokeStyle = withAlpha(theme.accent, 0.8 * (1 - wave));
        ctx.lineWidth = 0.05 * px;
        ctx.beginPath();
        ctx.arc(at.x, at.y, r + 0.75 * px * ease("ease-out-expo", wave), 0, 2 * Math.PI);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(at.x, at.y, 1.55 * r, 0, 2 * Math.PI);
      ctx.fillStyle = theme.background;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(at.x, at.y, r, 0, 2 * Math.PI);
      ctx.fillStyle = theme.accent;
      ctx.fill();
    }
    const where = labelAt(s, at, px);
    // Cut by the edge, a name is not one any more: it goes before it gets there.
    const [x, y] = [where.x + middle.x, where.y + middle.y];
    const gap = Math.min(x - box.x, y - box.y, box.x + box.w - x - where.w, box.y + box.h - y - where.h);
    const alpha = p * Math.min(1, Math.max(0, gap / (0.35 * px))) * Math.min(1, (at.z - 0.08) / 0.12);
    if (alpha <= 0) return;
    const [left, top] = [Math.round(where.x), Math.round(where.y - (1 - p) * 0.12 * px)];
    labels.push({ sprite: s.label, x: left, y: top, alpha });
  });
  lay(ctx, labels);
  ctx.restore();
}

/** A point of the line from one place to another: it bows up, as what flies does, and more over a longer way. */
function flown(view: View, from: Vec, to: Vec, u: number) {
  const long = Math.acos(Math.min(1, dot(from, to)));
  const at = seen(view, between(from, to, u));
  return { ...at, up: FLIGHT * long * view.r * Math.sin(Math.PI * u) };
}

/** The line from one place to another, over its shadow on the ground. */
function fly(sc: SceneOf<"map">, view: View, from: Vec, to: Vec, p: number, px: number): void {
  const { ctx, theme } = sc;
  const steps = Math.max(24, Math.ceil(Math.acos(Math.min(1, dot(from, to))) * 60));
  const line = (high: number, color: string, width: number) => {
    ctx.beginPath();
    let drawn = false;
    for (let k = 0; k <= steps; k++) {
      const at = flown(view, from, to, (k / steps) * p);
      const [x, y] = [at.x, at.y - high * at.up];
      // Behind the globe, unless it is high enough to be seen past its edge.
      const shown = at.z > 0 || Math.hypot(x, y) > view.r;
      if (shown && drawn) ctx.lineTo(x, y);
      else if (shown) ctx.moveTo(x, y);
      drawn = shown;
    }
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();
  };
  line(0.25, "rgba(0,0,0,0.3)", 0.1 * px);
  line(1, theme.accent, 0.085 * px);
}

const LABEL_GAP = 0.42;
function labelAt(s: Spot, at: { x: number; y: number }, px: number): Box {
  const { w, h } = s.label.block;
  // Beside a country, not on what surrounds it.
  const gap = (s.whole ? 1.9 : LABEL_GAP) * px;
  if (s.side === "on") return { x: at.x - w / 2, y: at.y - h / 2, w, h };
  const x = s.side === "right" ? at.x + gap : s.side === "left" ? at.x - gap - w : at.x - w / 2;
  const y =
    s.side === "above" ? at.y - 0.55 * gap - h : s.side === "below" ? at.y + 0.55 * gap : at.y - h / 2;
  return { x, y, w, h };
}

function layout(sc: SceneOf<"map">): Layout {
  const { ctx, c, theme, area, over, base } = sc;
  const short = Math.min(area.w, area.h);
  const longest = (px: number) =>
    Math.max(...c.places.map((p) => lineSprite(ctx, p.name, px, style).block.w));
  const style = { font: theme.display, tracking: theme.tracking, fill: theme.text, shade: 1 };
  let px = over ? Math.min(0.055 * base, 0.16 * short) : Math.max(sc.least, 0.058 * base);
  const widest = longest(px);
  if (widest > 0.6 * area.w) px *= (0.6 * area.w) / widest;
  const spots = c.places.map((p): Spot => {
    const found = locate(p);
    // The schema has refused it already.
    if (typeof found === "string") throw new Error(found);
    return {
      p: vec(found.lon, found.lat),
      whole: found.whole,
      wide: false,
      country: found.country,
      label: lineSprite(ctx, p.name, px, style),
      side: "right",
    };
  });
  const near = Math.min(area.w, area.h) / 2 / Math.sin((NEAREST * Math.PI) / 180);
  const whole = 0.47 * short;
  const fit = (some: readonly Spot[]): View => {
    const points = some.flatMap((s) => (s.whole ? outline(s) : [s.p]));
    let centre = some.reduce<Vec>((sum, s) => [sum[0] + s.p[0], sum[1] + s.p[1], sum[2] + s.p[2]], [0, 0, 0]);
    centre = Math.hypot(...centre) < 1e-3 ? (some[0] as Spot).p : between(centre, centre, 0);
    const n = Math.hypot(...centre);
    centre = [centre[0] / n, centre[1] / n, centre[2] / n];
    const spread = { w: 0, h: 0 };
    for (const p of points) {
      const at = seen({ centre, r: 1 }, p);
      spread.w = Math.max(spread.w, Math.abs(at.x));
      spread.h = Math.max(spread.h, Math.abs(at.y));
    }
    // Names stand beside their dots.
    const room = { w: 0.5 * area.w - Math.min(0.25 * area.w, 0.7 * longest(px)), h: 0.5 * area.h - 1.6 * px };
    const r = Math.min(
      room.w / Math.max(spread.w, 1e-6),
      Math.max(room.h, 0.2 * area.h) / Math.max(spread.h, 1e-6),
    );
    return { centre, r: Math.max(whole, Math.min(near, r)) };
  };
  const views = spots.map((_, i) => {
    if (i > 0) return fit(c.route ? spots.slice(i - 1, i + 1) : spots.slice(0, i + 1));
    const one = fit(spots.slice(0, 1));
    // The first place in its part of the world, not alone in the dark.
    return spots.length > 1
      ? { ...one, r: Math.min(one.r, 2.6 * whole) }
      : { ...one, r: Math.min(one.r, 0.4 * near) };
  });
  const all = c.route && spots.length > 2 ? fit(spots) : undefined;
  const first = views[0] as View;
  const [x, y, z] = first.centre;
  const turn = -0.7;
  const far: View = {
    centre: [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn), z],
    r: whole,
  };
  const end = all ?? (views.at(-1) as View);
  for (const s of spots.filter((one) => one.whole)) {
    const xs = outline(s).map((p) => seen(end, p).x);
    s.wide = Math.max(...xs) - Math.min(...xs) > 1.6 * s.label.block.w;
  }
  beside(spots, [...views, ...(all ? [all, all] : [])], px, c.route);
  return { spots, views, all, far, px };
}

/** The mainland of a country: what is far from its name does not widen the view. */
function outline(s: Spot): Vec[] {
  const { countries, grid } = atlas();
  const all = (countries[s.country]?.[3] ?? []).flatMap((ring) =>
    [...walk(ring, grid)].filter((_, i) => i % 8 === 0).map(([lon, lat]) => vec(lon, lat)),
  );
  return all.filter((p) => dot(p, s.p) > Math.cos(0.45));
}

/** Puts each name on the side where it meets no other name, no dot and no line. */
function beside(spots: Spot[], views: readonly View[], px: number, route: boolean): void {
  const meets = (a: Box, b: Box) =>
    Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
    Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  for (const [i, s] of spots.entries()) {
    let best = Number.POSITIVE_INFINITY;
    let chosen: Side = "right";
    const sides = ["right", "left", "below", "above"] as const;
    for (const side of s.wide ? (["on", ...sides] as const) : sides) {
      const cost = views.reduce((sum, view) => {
        const mine = labelAt({ ...s, side }, seen(view, s.p), px);
        const dots = spots.reduce((n, o, k) => {
          if (k === i) return n;
          const at = seen(view, o.p);
          const spot = { x: at.x - 0.4 * px, y: at.y - 0.4 * px, w: 0.8 * px, h: 0.8 * px };
          const name = k < i ? meets(mine, labelAt(o, at, px)) : 0;
          let way = 0;
          if (route && Math.abs(k - i) === 1)
            for (let u = 0.04; u < 0.6; u += 0.04) {
              const on = flown(view, s.p, o.p, u);
              way += meets(mine, {
                x: on.x - 0.1 * px,
                y: on.y - on.up - 0.1 * px,
                w: 0.2 * px,
                h: 0.2 * px,
              });
            }
          return n + 4 * meets(mine, spot) + name + 6 * way;
        }, 0);
        return sum + dots;
      }, 0);
      if (cost < best - 1e-6) [best, chosen] = [cost, side];
    }
    s.side = chosen;
  }
}

/** Its own, in the shade of the theme: water that is water, land the colour of land. */
function coloursOf(theme: SceneOf<"map">["theme"]): Colours {
  const { background, text } = theme;
  const land = (p: number) => rgbOf(blend(background, "#CBBDA2", p));
  return {
    space: background,
    sea: blend(background, "#1D4257", 0.5),
    low: land(0.1),
    high: land(0.78),
    border: withAlpha(text, 0.3),
    grid: withAlpha(text, 0.05),
    glow: withAlpha("#7FB2CC", 0.28),
    coast: withAlpha("#7FB2CC", 0.035),
  };
}

const rgbOf = (hex: string) =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/** From one #RRGGBB to another. */
function blend(a: string, b: string, p: number): string {
  const [from, to] = [a, b].map((c) => Number.parseInt(c.slice(1, 7), 16)) as [number, number];
  const part = (shift: number) => {
    const [u, v] = [(from >> shift) & 255, (to >> shift) & 255];
    return Math.round(u + (v - u) * p)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${part(16)}${part(8)}${part(0)}`;
}
