/** A share of a whole: an arc and its number going up together, landed at the cue. */
import { type Box, easeProgress } from "@cutkiller/core";
import { clamp01, drawLive, extents, sizeForXHeight, textWidth, withAlpha } from "./kit";
import {
  balanced,
  centred,
  decimalsOf,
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
  const { disc, x, y, r, thick, number } = made;
  const said = s - sc.since(0);
  const length = Math.max(0.3, Math.min(CLIMB_S, said));
  const p = easeProgress(CLIMB, clamp01((s - Math.max(0, said - length)) / length), length);
  onCard({ ...sc, over: false }, disc, () => {
    if (over) {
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
    const k = theme.pace === "lively" ? 1 + 0.07 * Math.sin(Math.PI * clamp01(sc.since(0) / 0.3)) : 1;
    ctx.translate(x, y);
    ctx.scale(k, k);
    const style = { font: theme.display, tracking: theme.tracking, fill: theme.accent };
    const width = textWidth(ctx, text, theme.display, number.px, theme.tracking);
    // Against its unit, in the middle all along: both glide as digits are added.
    const digits = (v: number) => Math.log10(Math.max(1, v));
    const missing = digits(c.percent) - digits(c.percent * p);
    const right = number.right - (missing * textWidth(ctx, "0", theme.display, number.px, 0)) / 2;
    drawLive(ctx, text, right - width, number.baseline, { ...style, px: number.px });
    drawLive(ctx, number.unit, right + number.gap, number.baseline, { ...style, px: number.unitPx });
  });
  if (made.label) lay(ctx, [rising(sc, made.label, s - (theme.pace === "still" ? 0 : 0.15))]);
}

interface Layout {
  disc: Box;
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
  const under: Style = { font: theme.accentFont, tracking: 0, fill: theme.text, shade };
  const label = c.label
    ? balanced(
        ctx,
        c.label,
        under,
        { w: area.w, h: 0.3 * area.h },
        {
          maxPx: sizeForXHeight(ctx, under.font, (over ? 0.032 : 0.04) * base),
          maxLines: 2,
          leading: 1.08,
          align: "center",
        },
      )
    : undefined;
  const gap = label ? 0.02 * base : 0;
  const d = Math.min(area.w, area.h - (label?.h ?? 0) - gap, (over ? 0.46 : 0.62) * base);
  const group = centred(area, d, d + gap + (label?.h ?? 0));
  const [x, y] = [area.x + area.w / 2, group.y + d / 2];
  const thick = 0.078 * d;
  const r = d / 2 - (over ? 0.055 * d : 0) - thick / 2;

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
  const room = 1.62 * (r - thick / 2);
  if (n.total > room) n = sizes((n.px * room) / n.total);
  const ink = extents(ctx, [final], font, n.px);
  return {
    disc: { x: x - d / 2, y: y - d / 2, w: d, h: d },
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
        x: Math.round(x - label.w / 2),
        y: Math.round(group.y + d + gap),
      },
    }),
  };
}
