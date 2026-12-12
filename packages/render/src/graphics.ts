/**
 * Motion graphics of the EDL (`graphics`): drawn with Cairo over the pictures,
 * under the captions. Every animation is a pure function of the timeline time,
 * so motion blur samples and re-renders give the same picture.
 */
import { resolve } from "node:path";
import {
  COUNTER_START_S,
  counterLandS,
  type Edl,
  easeProgress,
  type Graphic,
  type NamedEase,
} from "@cutkiller/core";
import { type CanvasRenderingContext2D, registerFont } from "canvas";

const FONT_FILE = resolve(import.meta.dirname, "../../../assets/fonts/poppins/Poppins-ExtraBold.ttf");
const FAMILY = "CK Graphics";
let fontRegistered = false;

/** Entry and exit lengths (s), shortened for a graphic shorter than three times that. */
const ENTER_S = 0.35;
const EXIT_S = 0.25;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ease = (name: NamedEase, p: number) => easeProgress(name, clamp01(p), 0.35);

/** Where a graphic is in its life at timeline time t (fractional frame). */
export interface GraphicPhase {
  /** Seconds since it appeared. */
  s: number;
  /** Its length in seconds. */
  d: number;
  /** Entry progress 0 → 1 (linear). */
  enter: number;
  /** Exit progress 0 → 1 (linear): 0 until the exit starts. */
  exit: number;
}

export function graphicPhase(g: Graphic, t: number, fps: number): GraphicPhase | undefined {
  if (t < g.fromFrame || t >= g.toFrame) return undefined;
  const s = (t - g.fromFrame) / fps;
  const d = (g.toFrame - g.fromFrame) / fps;
  const enterS = Math.min(ENTER_S, d / 3);
  const exitS = Math.min(EXIT_S, d / 3);
  return { s, d, enter: clamp01(s / enterS), exit: clamp01((s - (d - exitS)) / exitS) };
}

/** Thousands grouped with a space, `decimals` digits after a point. */
export function formatCount(v: number, decimals: number): string {
  const fixed = Math.abs(v).toFixed(decimals);
  const [int = "0", frac] = fixed.split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${v < 0 ? "-" : ""}${grouped}${frac ? `.${frac}` : ""}`;
}

/** Value a counter shows at a phase: eased count up, landing 0.5 s before the exit. */
export function counterValue(g: Extract<Graphic, { type: "counter" }>, ph: GraphicPhase): number {
  const p = ease("ease-out-expo", (ph.s - COUNTER_START_S) / (counterLandS(ph.d) - COUNTER_START_S));
  const v = g.from + (g.to - g.from) * p;
  return p >= 1 ? g.to : v;
}

/** Black or near-white, whichever reads better on a #RRGGBB colour. */
function inkOn(color: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) return "#111111";
  const n = Number.parseInt(m[1] as string, 16);
  const lum = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
  return lum > 140 ? "#111111" : "#FFFFFF";
}

export class GraphicsPainter {
  readonly active: boolean;
  private readonly graphics: Graphic[];
  private readonly fps: number;

  /** Build before the first canvas: the font must be registered before any canvas exists. */
  constructor(
    edl: Edl,
    private readonly W: number,
    private readonly H: number,
  ) {
    this.graphics = edl.graphics;
    this.fps = edl.output.fps;
    this.active = this.graphics.length > 0;
    if (this.active && !fontRegistered) {
      registerFont(FONT_FILE, { family: FAMILY, weight: "800" });
      fontRegistered = true;
    }
  }

  /** Graphics on screen at timeline time t (fractional frame). */
  at(t: number): Graphic[] {
    return this.graphics.filter((g) => t >= g.fromFrame && t < g.toFrame);
  }

  draw(ctx: CanvasRenderingContext2D, t: number): void {
    if (!this.active) return;
    for (const g of this.graphics) {
      const ph = graphicPhase(g, t, this.fps);
      if (!ph) continue;
      ctx.save();
      switch (g.type) {
        case "counter":
          this.counter(ctx, g, ph);
          break;
        case "pop":
          this.pop(ctx, g, ph);
          break;
        case "slide":
          this.slide(ctx, g, ph);
          break;
        case "arrow":
          this.arrow(ctx, g, ph);
          break;
        case "circle":
          this.circle(ctx, g, ph);
          break;
        case "cta":
          this.cta(ctx, g, ph);
          break;
      }
      ctx.restore();
    }
  }

  private font(px: number): string {
    return `800 ${px.toFixed(1)}px "${FAMILY}"`;
  }

  /** Font size (px) for `text` at `sizeRel`, shrunk to fit 86 % of the width. */
  private fit(ctx: CanvasRenderingContext2D, text: string, sizeRel: number): number {
    let px = sizeRel * this.H;
    ctx.font = this.font(px);
    const w = ctx.measureText(text).width;
    if (w > 0.86 * this.W) px *= (0.86 * this.W) / w;
    return px;
  }

  /** Outlined, shadowed text centred on (x, y) px, scaled and rotated about that point. */
  private text(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    px: number,
    fill: string,
    o: { alpha?: number; scale?: number; rotation?: number; width?: number } = {},
  ): void {
    const scale = o.scale ?? 1;
    if (scale <= 0.01 || (o.alpha ?? 1) <= 0) return;
    ctx.save();
    ctx.globalAlpha = clamp01(o.alpha ?? 1);
    ctx.translate(x, y);
    ctx.rotate(((o.rotation ?? 0) * Math.PI) / 180);
    ctx.scale(scale, scale);
    ctx.font = this.font(px);
    // With a fixed width (a counting number), the left edge stays put while digits change.
    ctx.textAlign = o.width === undefined ? "center" : "left";
    const x0 = o.width === undefined ? 0 : -o.width / 2;
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.shadowColor = "rgba(0,0,0,0.55)";
    ctx.shadowBlur = px * 0.12;
    ctx.shadowOffsetY = px * 0.06;
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = px * 0.16;
    ctx.strokeText(text, x0, 0);
    ctx.shadowColor = "transparent";
    ctx.fillStyle = fill;
    ctx.fillText(text, x0, 0);
    ctx.restore();
  }

  /** Number that pops in, counts up, then lands in the accent colour with a bump. */
  private counter(ctx: CanvasRenderingContext2D, g: Extract<Graphic, { type: "counter" }>, ph: GraphicPhase) {
    const v = counterValue(g, ph);
    const landed = v === g.to;
    const label = `${g.prefix}${formatCount(v, g.decimals)}${g.suffix}`;
    const final = `${g.prefix}${formatCount(g.to, g.decimals)}${g.suffix}`;
    const px = this.fit(ctx, final, g.sizeRel);
    let scale = 0.3 + 0.7 * ease("ease-out-back", ph.enter);
    if (landed) {
      const k = clamp01((ph.s - counterLandS(ph.d)) / 0.25);
      scale *= 1 + 0.14 * Math.sin(k * Math.PI);
    }
    scale *= 1 - 0.4 * ease("ease-in-cubic", ph.exit);
    ctx.font = this.font(px);
    const width = ctx.measureText(final).width;
    this.text(ctx, label, g.x * this.W, g.y * this.H, px, landed ? g.accent : g.color, {
      scale,
      alpha: 1 - ph.exit,
      width,
    });
  }

  /** Word that pops with an overshoot, slightly tilted, and shrinks away. */
  private pop(ctx: CanvasRenderingContext2D, g: Extract<Graphic, { type: "pop" }>, ph: GraphicPhase) {
    const px = this.fit(ctx, g.text, g.sizeRel);
    const scale = (0.2 + 0.8 * ease("ease-out-back", ph.enter)) * (1 - 0.3 * ease("ease-in-cubic", ph.exit));
    const rotation = -3 - 6 * (1 - ease("ease-out-cubic", ph.enter));
    this.text(ctx, g.text, g.x * this.W, g.y * this.H, px, g.color, { scale, rotation, alpha: 1 - ph.exit });
  }

  /** Text that slides in from an edge with a speed trail, and leaves the same way. */
  private slide(ctx: CanvasRenderingContext2D, g: Extract<Graphic, { type: "slide" }>, ph: GraphicPhase) {
    const px = this.fit(ctx, g.text, g.sizeRel);
    const [sx, sy] = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] }[g.from] as [
      number,
      number,
    ];
    const off = 1 - ease("ease-out-expo", ph.enter) + ease("ease-in-cubic", ph.exit);
    const at = (o: number) => [(g.x + sx * o) * this.W, (g.y + sy * o) * this.H] as const;
    if (off > 0.03)
      for (const [k, ghost] of [0.08, 0.04].entries()) {
        const [gx, gy] = at(off + ghost);
        this.text(ctx, g.text, gx, gy, px, g.color, { alpha: 0.25 / (k + 1) });
      }
    const [x, y] = at(off);
    // Accent bar wiping in under the text.
    ctx.font = this.font(px);
    const w = ctx.measureText(g.text).width;
    const bar = ease("ease-out-cubic", (ph.s - 0.15) / 0.3) * (1 - ph.exit);
    if (bar > 0) {
      ctx.fillStyle = g.accent;
      ctx.fillRect(x - w / 2, y + px * 0.55, w * bar, px * 0.14);
    }
    this.text(ctx, g.text, x, y, px, g.color);
  }

  /** Curved arrow drawn towards (x, y), its head bobbing to keep the eye on the target. */
  private arrow(ctx: CanvasRenderingContext2D, g: Extract<Graphic, { type: "arrow" }>, ph: GraphicPhase) {
    const L = g.sizeRel * this.H * 2;
    const a = (g.angle * Math.PI) / 180;
    const [dx, dy] = [Math.cos(a), Math.sin(a)];
    const grow = ease("ease-out-cubic", ph.s / 0.4);
    const bob = ph.enter >= 1 ? 0.05 * L * Math.sin(2 * Math.PI * 1.6 * (ph.s - ENTER_S)) : 0;
    const tx = g.x * this.W + dx * (0.12 * L + bob);
    const ty = g.y * this.H + dy * (0.12 * L + bob);
    const sx = tx + dx * L;
    const sy = ty + dy * L;
    // Control point off to one side: a hand-drawn curve rather than a ruler line.
    const cx = (sx + tx) / 2 - dy * 0.25 * L;
    const cy = (sy + ty) / 2 + dx * 0.25 * L;
    const point = (u: number) => [
      (1 - u) ** 2 * sx + 2 * (1 - u) * u * cx + u ** 2 * tx,
      (1 - u) ** 2 * sy + 2 * (1 - u) * u * cy + u ** 2 * ty,
    ];
    const width = L * 0.09;
    ctx.globalAlpha = 1 - ph.exit;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const path = () => {
      ctx.beginPath();
      const n = 24;
      for (let i = 0; i <= n; i++) {
        const [px, py] = point((i / n) * grow) as [number, number];
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      if (grow > 0.7) {
        const [ex, ey] = point(grow) as [number, number];
        const [bx, by] = point(grow - 0.05) as [number, number];
        const h = Math.atan2(ey - by, ex - bx);
        const head = width * 2.6 * clamp01((grow - 0.7) / 0.3);
        for (const side of [-1, 1]) {
          ctx.moveTo(ex, ey);
          ctx.lineTo(ex - head * Math.cos(h + side * 0.55), ey - head * Math.sin(h + side * 0.55));
        }
      }
    };
    path();
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = width * 1.6;
    ctx.stroke();
    path();
    ctx.strokeStyle = g.accent;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  /** Hand-drawn ellipse around (x, y): drawn in one stroke that overshoots its start. */
  private circle(ctx: CanvasRenderingContext2D, g: Extract<Graphic, { type: "circle" }>, ph: GraphicPhase) {
    const ry = g.sizeRel * this.H;
    const rx = ry * g.aspect;
    const draw = ease("ease-in-out-cubic", ph.s / 0.5);
    const turns = 1.08 * draw;
    const a0 = (-100 * Math.PI) / 180;
    const n = Math.max(2, Math.ceil(64 * turns));
    ctx.globalAlpha = 1 - ph.exit;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const path = () => {
      ctx.beginPath();
      for (let i = 0; i <= n; i++) {
        const u = (i / n) * turns;
        const th = a0 + u * 2 * Math.PI;
        const wobble = 1 + 0.035 * Math.sin(3 * th + 1) + 0.04 * u;
        const px = g.x * this.W + rx * wobble * Math.cos(th);
        const py = g.y * this.H + ry * wobble * Math.sin(th);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
    };
    const width = ry * 0.09;
    path();
    ctx.strokeStyle = "rgba(0,0,0,0.6)";
    ctx.lineWidth = width * 1.5;
    ctx.stroke();
    path();
    ctx.strokeStyle = g.accent;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  /** Call-to-action button: pops in, breathes, gets "pressed" once with a ripple. */
  private cta(ctx: CanvasRenderingContext2D, g: Extract<Graphic, { type: "cta" }>, ph: GraphicPhase) {
    const px = this.fit(ctx, g.text, g.sizeRel * 0.7);
    ctx.font = this.font(px);
    const w = ctx.measureText(g.text).width + px * 1.6;
    const h = px * 1.7;
    const press = ph.s > 0.9 && ph.s < 1.1 ? Math.sin(((ph.s - 0.9) / 0.2) * Math.PI) : 0;
    const scale =
      ease("ease-out-back", ph.enter) *
      (1 + 0.035 * Math.sin(2 * Math.PI * 1.4 * ph.s)) *
      (1 - 0.08 * press) *
      (1 - 0.3 * ease("ease-in-cubic", ph.exit));
    const x = g.x * this.W;
    const y = g.y * this.H;
    ctx.globalAlpha = 1 - ph.exit;
    // Ripple after the press.
    const r = clamp01((ph.s - 1.0) / 0.5);
    if (r > 0 && r < 1) {
      ctx.save();
      ctx.globalAlpha = (1 - r) * 0.7 * (1 - ph.exit);
      ctx.strokeStyle = g.accent;
      ctx.lineWidth = px * 0.12;
      roundRect(
        ctx,
        x - (w / 2) * (1 + 0.3 * r),
        y - (h / 2) * (1 + 0.6 * r),
        w * (1 + 0.3 * r),
        h * (1 + 0.6 * r),
        h,
      );
      ctx.stroke();
      ctx.restore();
    }
    if (scale <= 0.01) return;
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.shadowColor = "rgba(0,0,0,0.5)";
    ctx.shadowBlur = px * 0.3;
    ctx.shadowOffsetY = px * 0.12;
    ctx.fillStyle = g.accent;
    roundRect(ctx, -w / 2, -h / 2, w, h, h / 2);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.fillStyle = inkOn(g.accent);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(g.text, 0, px * 0.04);
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
