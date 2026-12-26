/** A share of a whole: an arc and its number going up together, landed at the cue. */
import { type Box, easeProgress } from "@cutkiller/core";
import { clamp01, drawLive, extents, textWidth, withAlpha } from "./kit";
import {
  asideSize,
  centred,
  decimalsOf,
  goesWith,
  lay,
  onCard,
  type Placed,
  rising,
  type SceneOf,
  type Style,
  sprite,
  withUnit,
} from "./scene";

/** The climb lasts this long (s), less when the cue comes sooner. */
const CLIMB_S = 1.1;
/** Off gently, quick in the middle, landing softly. */
const CLIMB = { cubicBezier: [0.45, 0, 0.15, 1] as [number, number, number, number] };

export function drawRing(sc: SceneOf<"ring">): void {
  const { ctx, c, theme, s, language, over } = sc;
  const made = sc.cache.get(sc.g, "layout", () => layout(sc));
  const { disc, card, x, y, r, thick, number } = made;
  // Landed at the cue, or just before it leaves when the cue is too late to be read.
  const cue = s - sc.since(0);
  const latest = Math.max(0.05, cue + sc.room(0));
  const said = Math.min(cue, latest);
  const length = Math.min(latest, Math.max(0.3, Math.min(CLIMB_S, said)));
  const p = easeProgress(CLIMB, clamp01((s - Math.max(0, said - length)) / length), length);
  // Late enough to be seen coming in after the ring.
  const label = made.label && [
    rising(sc, made.label, sc.hurried(s, 0.75) - (theme.pace === "still" ? 0 : 0.15)),
  ];
  onCard({ ...sc, over: card !== undefined }, card ?? disc, () => {
    if (label && card) lay(ctx, label);
    if (over && !card) {
      ctx.beginPath();
      ctx.arc(x, y, disc.w / 2, 0, 2 * Math.PI);
      ctx.fillStyle = withAlpha(theme.background, 0.94);
      ctx.fill();
      ctx.strokeStyle = withAlpha(theme.text, 0.14);
      ctx.lineWidth = Math.max(1, 0.0018 * sc.base);
      ctx.stroke();
    }
    ctx.lineWidth = thick;
    ctx.strokeStyle = withAlpha(theme.text, 0.15);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.stroke();
    const share = (c.percent / 100) * p * 2 * Math.PI;
    if (share > 0) {
      // Round ends inside the share: the arc never covers more than what is said.
      const end = share < 2 * Math.PI - 1e-6 ? thick / 2 / r : 0;
      const round = share > 2 * end && end > 0;
      ctx.lineCap = round ? "round" : "butt";
      ctx.strokeStyle = theme.accent;
      ctx.beginPath();
      ctx.arc(x, y, r, -Math.PI / 2 + (round ? end : 0), -Math.PI / 2 + share - (round ? end : 0));
      ctx.stroke();
    }
    const text = withUnit(c.percent * p, number.decimals, "", language);
    const k = theme.pace === "lively" ? 1 + 0.07 * Math.sin(Math.PI * clamp01(sc.since(0, 0.3) / 0.3)) : 1;
    ctx.translate(x, y);
    ctx.scale(k, k);
    const style = { font: theme.display, tracking: theme.tracking, fill: theme.accent };
    const width = textWidth(ctx, text, theme.display, number.px, theme.tracking);
    // Against its unit, in the middle all along: both glide as digits are added.
    const digits = (v: number) => Math.log10(Math.max(1, v));
    const added = Math.floor(digits(c.percent));
    const missing = added > 0 ? added * (1 - digits(c.percent * p) / digits(c.percent)) : 0;
    const right = number.right - (missing * textWidth(ctx, "0", theme.display, number.px, 0)) / 2;
    drawLive(ctx, text, right - width, number.baseline, { ...style, px: number.px });
    drawLive(ctx, number.unit, right + number.gap, number.baseline, { ...style, px: number.unitPx });
  });
  if (label && !card) lay(ctx, label);
}

interface Layout {
  disc: Box;
  /** Over the shot: what holds the ring and what it measures, side by side in a wide box. */
  card?: Box;
  x: number;
  y: number;
  r: number;
  thick: number;
  /** From the centre of the ring. */
  number: {
    decimals: number;
    px: number;
    baseline: number;
    right: number;
    gap: number;
    unit: string;
    unitPx: number;
  };
  label?: Placed;
}

function layout(sc: SceneOf<"ring">): Layout {
  const { ctx, c, theme, area, base, over, shade, language } = sc;
  const wide = c.label !== undefined && area.w > 1.3 * area.h;
  const under: Style = {
    font: theme.accentFont,
    tracking: 0,
    fill: theme.text,
    // On the card, no shadow is needed.
    shade: over ? 0 : shade,
  };
  // In a low or narrow box, margins are a share of it: the ring and its label keep the rest.
  const pad = c.label !== undefined && over ? Math.min(0.05 * base, 0.12 * Math.min(area.w, area.h)) : 0;
  const inner = area.w - 2 * pad;
  const between = Math.min(0.05 * base, 0.1 * inner);
  const beside = Math.min(area.h - 2 * pad, (over ? 0.5 : 0.42) * inner, 0.62 * base);
  const label = c.label
    ? goesWith(
        sc,
        c.label,
        under,
        wide ? { w: inner - beside - between, h: beside } : { w: inner, h: 0.3 * area.h },
        {
          maxPx: wide
            ? Math.max(1.4 * asideSize(ctx, under.font, base), over ? 0 : 0.17 * base)
            : (over ? 1 : 1.2) * asideSize(ctx, under.font, base),
          maxLines: wide ? 4 : 2,
          leading: 1.08,
          worth: 1.12,
          align: wide ? "left" : "center",
        },
        // The number is the main text.
        0.36 * beside,
      )
    : undefined;
  const gap = label && !wide ? Math.min(0.035 * base, 0.08 * area.h) : 0;
  const d = wide
    ? beside
    : Math.min(inner, area.h - 2 * pad - (label?.h ?? 0) - gap, (over ? 0.56 : 0.72) * base);
  const group = wide
    ? centred(area, d + between + (label?.w ?? 0), d)
    : centred(area, d, d + gap + (label?.h ?? 0));
  const x = wide ? group.x + d / 2 : area.x + area.w / 2;
  const y = group.y + d / 2;
  const card = pad > 0 ? centred(area, area.w, (wide ? d : d + gap + (label?.h ?? 0)) + 2 * pad) : undefined;
  const thick = 0.085 * d;
  const r = d / 2 - (over && !card ? 0.055 * d : 0) - thick / 2;

  const { display: font, tracking } = theme;
  const decimals = decimalsOf(c.percent);
  const final = withUnit(c.percent, decimals, "", language);
  const whole = withUnit(c.percent, decimals, "%", language);
  const spaced = whole.length > final.length + 1;
  const sizes = (px: number) => {
    const unitPx = 0.56 * px;
    const between = (spaced ? 0.09 : 0.03) * px;
    const [w, u] = [textWidth(ctx, final, font, px, tracking), textWidth(ctx, "%", font, unitPx, tracking)];
    return { px, unitPx, between, w, u, total: w + between + u };
  };
  let n = sizes(0.36 * d);
  const room = 1.5 * (r - thick / 2);
  if (n.total > room) n = sizes((n.px * room) / n.total);
  const ink = extents(ctx, [final], font, n.px);
  return {
    disc: { x: x - d / 2, y: y - d / 2, w: d, h: d },
    ...(card && { card }),
    x,
    y,
    r,
    thick,
    number: {
      decimals,
      px: n.px,
      baseline: ink.up / 2,
      right: -n.total / 2 + n.w,
      gap: n.between,
      unit: "%",
      unitPx: n.unitPx,
    },
    ...(label && {
      label: {
        sprite: sprite(label, under),
        x: Math.round(wide ? group.x + d + between : x - label.w / 2),
        y: Math.round(wide ? y - label.h / 2 : group.y + d + gap),
      },
    }),
  };
}
