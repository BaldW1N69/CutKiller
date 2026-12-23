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
import { confinePath } from "@cutkiller/media";
import { type CanvasRenderingContext2D, type Image, loadImage, registerFont } from "canvas";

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

type ImageGraphic = Extract<Graphic, { type: "image" }>;
type VersusGraphic = Extract<Graphic, { type: "versus" }>;

/** A half of a versus screen slides in over this long (s). */
const VS_IN_S = 0.35;
/** The side the speaker settles on lights up this long after the second half comes in (s). */
const VS_VERDICT_S = 0.35;
const VS_PANEL = "#14161D";
const VS_STRIKE = "#FF4D4D";

type TitleGraphic = Extract<Graphic, { type: "title" }>;
/** A word of a title comes in over this long (s); a quantity counts up over the next one. */
const TITLE_WORD_S = 0.28;
const TITLE_COUNT_S = 0.7;
/** Up to this many, a quantity is also shown as that many blocks filling up. */
const TITLE_BLOCKS = 12;
/** The block pushes in slowly: its scale at the start, and what it gains by the end. */
const TITLE_PUSH = [0.985, 0.045] as const;
const TITLE_PANEL = ["#222A40", "#0B0D14"] as const;

/** #RRGGBB with an alpha; any other colour notation comes back opaque. */
function withAlpha(color: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) return color;
  const n = Number.parseInt(m[1] as string, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${clamp01(alpha).toFixed(3)})`;
}

/** Picture paths a graphic draws (image: one; versus: up to two). */
function sourcesOf(g: Graphic): string[] {
  if (g.type === "image") return [g.src];
  if (g.type === "versus") return [g.leftSrc, g.rightSrc].filter((x): x is string => x !== undefined);
  return [];
}

export class GraphicsPainter {
  readonly active: boolean;
  private readonly graphics: Graphic[];
  private readonly fps: number;
  /** Fractions of the frame the platform's interface hides (that of the captions). */
  private readonly hidden: Edl["output"]["captions"]["safeArea"];
  private readonly images = new Map<string, Image>();

  /** Build before the first canvas: the font must be registered before any canvas exists. */
  constructor(
    edl: Edl,
    private readonly W: number,
    private readonly H: number,
  ) {
    this.graphics = edl.graphics;
    this.fps = edl.output.fps;
    this.hidden = edl.output.captions.safeArea;
    this.active = this.graphics.length > 0;
    if (this.active && !fontRegistered) {
      registerFont(FONT_FILE, { family: FAMILY, weight: "800" });
      fontRegistered = true;
    }
  }

  /**
   * Loads the pictures of `image` graphics (paths relative to the EDL, confined
   * to the workspace). A picture that cannot be read is skipped with a warning:
   * the edit renders without it rather than failing.
   */
  async load(baseDir: string, warn: (m: string) => void = () => {}): Promise<void> {
    for (const src of new Set(this.graphics.flatMap(sourcesOf))) {
      try {
        this.images.set(src, await loadImage(confinePath(resolve(baseDir, src))));
      } catch (e) {
        warn(`image « ${src} » illisible : ${(e as Error).message}`);
      }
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
        case "image":
          this.image(ctx, g, ph);
          break;
        case "versus":
          this.versus(ctx, g, ph);
          break;
        case "title":
          this.title(ctx, g, ph);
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
    o: { alpha?: number; scale?: number; rotation?: number; width?: number; outline?: boolean } = {},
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
    // Without outline: dark ink on a bright fill, where a black outline would only blur it.
    if (o.outline !== false) {
      ctx.shadowColor = "rgba(0,0,0,0.55)";
      ctx.shadowBlur = px * 0.12;
      ctx.shadowOffsetY = px * 0.06;
      ctx.strokeStyle = "#000000";
      ctx.lineWidth = px * 0.16;
      ctx.strokeText(text, x0, 0);
      ctx.shadowColor = "transparent";
    }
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

  /** Offset (px) of an image graphic sliding in from / out to its edge. */
  private slideOffset(g: ImageGraphic, ph: GraphicPhase, span: number): [number, number] {
    const inP = 1 - ease("ease-out-expo", ph.enter);
    const outP = ease("ease-in-cubic", ph.exit);
    const dir = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] }[g.enter] as [number, number];
    // Comes in from its edge, leaves by the opposite one.
    return [(dir[0] * inP - dir[0] * outP) * span, (dir[1] * inP - dir[1] * outP) * span];
  }

  /** A picture of what is said: full-frame cutaway or tilted card. */
  private image(ctx: CanvasRenderingContext2D, g: ImageGraphic, ph: GraphicPhase) {
    const img = this.images.get(g.src);
    if (!img) return;
    // Motion trail while it moves fast: earlier positions, fainter.
    const moving = ph.enter < 1 || ph.exit > 0;
    const ghosts = moving ? 4 : 0;
    for (let k = ghosts; k >= 0; k--) {
      const back = (k * 0.018) / Math.max(0.1, ph.d);
      const at: GraphicPhase = {
        ...ph,
        enter: clamp01(ph.enter - (ph.enter < 1 ? back * 3 : 0)),
        exit: clamp01(ph.exit - (ph.exit > 0 ? back * 4 : 0)),
      };
      ctx.save();
      ctx.globalAlpha = k === 0 ? 1 : 0.22 / k;
      if (g.style === "full") this.fullImage(ctx, g, img, at);
      else this.cardImage(ctx, g, img, at);
      ctx.restore();
    }
    if (g.style === "full") this.fullOverlay(ctx, g, ph);
  }

  /** Cover-fit draw of `img` into a box, zoomed by `zoom` around its centre. */
  private cover(
    ctx: CanvasRenderingContext2D,
    img: Image,
    x: number,
    y: number,
    w: number,
    h: number,
    zoom: number,
    panX = 0,
  ) {
    const scale = Math.max(w / img.width, h / img.height) * zoom;
    const sw = w / scale;
    const sh = h / scale;
    const sx = Math.min(img.width - sw, Math.max(0, (img.width - sw) / 2 + panX * (img.width - sw)));
    const sy = (img.height - sh) / 2;
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  }

  private fullImage(ctx: CanvasRenderingContext2D, g: ImageGraphic, img: Image, ph: GraphicPhase) {
    const [dx, dy] = this.slideOffset(g, ph, g.enter === "top" || g.enter === "bottom" ? this.H : this.W);
    // Slow push-in over the whole cutaway, a little pan toward where it came from.
    const zoom = 1.06 + 0.08 * clamp01(ph.s / ph.d);
    const pan = (g.enter === "left" ? -0.15 : 0.15) * (1 - clamp01(ph.s / ph.d));
    this.cover(ctx, img, dx, dy, this.W, this.H, zoom, pan);
  }

  /** Keyword tag and credit over a cutaway, plus a shade at the bottom for the captions. */
  private fullOverlay(ctx: CanvasRenderingContext2D, g: ImageGraphic, ph: GraphicPhase) {
    const [dx, dy] = this.slideOffset(g, ph, g.enter === "top" || g.enter === "bottom" ? this.H : this.W);
    const shade = ctx.createLinearGradient(0, this.H * 0.55, 0, this.H);
    shade.addColorStop(0, "rgba(0,0,0,0)");
    shade.addColorStop(1, "rgba(0,0,0,0.55)");
    ctx.save();
    ctx.translate(dx, dy);
    ctx.fillStyle = shade;
    ctx.fillRect(0, this.H * 0.55, this.W, this.H * 0.45);
    if (g.label) {
      const tagIn = ease("ease-out-back", clamp01((ph.s - 0.12) / 0.3));
      if (tagIn > 0) this.tag(ctx, g, g.label, this.W / 2, this.H * 0.16, tagIn);
    }
    if (g.credit) this.credit(ctx, g.credit, this.W - this.W * 0.03, this.H * 0.03, "right");
    ctx.restore();
  }

  private cardImage(ctx: CanvasRenderingContext2D, g: ImageGraphic, img: Image, ph: GraphicPhase) {
    const aspect = Math.min(1.4, Math.max(0.75, img.width / img.height));
    // The card stays inside the frame around its centre (x, y), with a margin for its border
    // and its tag: placed under the captions, it is smaller rather than off the edge.
    const margin = this.H * 0.035;
    const maxW = Math.min(this.W * 0.76, 2 * Math.min(g.x, 1 - g.x) * this.W - 2 * margin);
    const maxH = Math.min(this.H * 0.42, 2 * Math.min(g.y, 1 - g.y) * this.H - 2 * margin);
    let cw = Math.max(this.W * 0.2, maxW);
    let ch = cw / aspect;
    if (ch > maxH) {
      ch = Math.max(this.H * 0.1, maxH);
      cw = ch * aspect;
    }
    const [dx, dy] = this.slideOffset(g, ph, this.W * 0.7);
    const side = g.enter === "left" ? -1 : 1;
    const pop = 0.6 + 0.4 * ease("ease-out-back", ph.enter);
    const shrink = 1 - 0.15 * ease("ease-in-cubic", ph.exit);
    const bob = Math.sin(ph.s * 2.4) * this.H * 0.005;
    const tilt =
      ((side * (8 * (1 - ease("ease-out-cubic", ph.enter)) + 3) + Math.sin(ph.s * 1.7) * 0.6) * Math.PI) /
      180;
    const border = this.W * 0.014;
    ctx.translate(g.x * this.W + dx, g.y * this.H + dy + bob);
    ctx.rotate(tilt);
    ctx.scale(pop * shrink, pop * shrink);
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = this.W * 0.04;
    ctx.shadowOffsetY = this.W * 0.015;
    ctx.fillStyle = "#FFFFFF";
    roundRect(ctx, -cw / 2 - border, -ch / 2 - border, cw + 2 * border, ch + 2 * border, this.W * 0.025);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.save();
    roundRect(ctx, -cw / 2, -ch / 2, cw, ch, this.W * 0.016);
    ctx.clip();
    this.cover(ctx, img, -cw / 2, -ch / 2, cw, ch, 1 + 0.08 * clamp01(ph.s / ph.d));
    ctx.restore();
    if (g.label) {
      const tagIn = ease("ease-out-back", clamp01((ph.s - 0.15) / 0.3));
      // Under the card, or on its top edge when the card sits in the lower half of the frame.
      const tagY = g.y > 0.5 ? -(ch / 2 + border) : ch / 2 + border;
      if (tagIn > 0) this.tag(ctx, g, g.label, 0, tagY, tagIn);
    }
    if (g.credit)
      this.credit(ctx, g.credit, cw / 2 - border * 0.5, ch / 2 - border * 1.6, "right", cw - border);
  }

  /**
   * « A vs B »: the first half slides in on its word, the second on its own, a
   * « VS » badge pops on the seam; side by side in a wide frame, stacked in a
   * vertical one. With a winner, its half lights up in the accent colour and
   * the other dims and is struck through. Both halves leave by their own edge.
   */
  private versus(ctx: CanvasRenderingContext2D, g: VersusGraphic, ph: GraphicPhase) {
    const { W, H } = this;
    const wide = W >= H;
    const rightS = ph.s - ((g.rightFrame ?? g.fromFrame) - g.fromFrame) / this.fps;
    const verdict = g.winner ? ease("ease-out-cubic", (rightS - VS_VERDICT_S) / 0.3) : 0;
    const out = ease("ease-in-cubic", ph.exit);
    const base = Math.min(W, H) * (wide ? 0.12 : 0.13);
    const halves = [
      { side: "left" as const, text: g.left, src: g.leftSrc, s: ph.s, dir: -1 },
      { side: "right" as const, text: g.right, src: g.rightSrc, s: rightS, dir: 1 },
    ];
    for (const h of halves) {
      if (h.s < 0) continue;
      const inP = ease("ease-out-expo", h.s / VS_IN_S);
      const travel = (1 - inP + out) * h.dir;
      const [pw, ph2] = wide ? [W / 2, H] : [W, H / 2];
      const x0 = wide ? (h.side === "left" ? 0 : W / 2) + travel * pw : 0;
      const y0 = wide ? 0 : (h.side === "left" ? 0 : H / 2) + travel * ph2;
      const won = g.winner === h.side;
      const lost = g.winner !== undefined && !won;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, y0, pw, ph2);
      ctx.clip();
      const img = h.src ? this.images.get(h.src) : undefined;
      ctx.fillStyle = VS_PANEL;
      ctx.fillRect(x0, y0, pw, ph2);
      if (img) {
        this.cover(ctx, img, x0, y0, pw, ph2, 1.04 + 0.06 * clamp01(ph.s / ph.d));
        ctx.fillStyle = "rgba(0,0,0,0.45)";
        ctx.fillRect(x0, y0, pw, ph2);
      }
      if (won && verdict > 0) {
        ctx.globalAlpha = 0.88 * verdict;
        ctx.fillStyle = g.accent;
        ctx.fillRect(x0, y0, pw, ph2);
        ctx.globalAlpha = 1;
      }
      if (lost && verdict > 0) {
        ctx.fillStyle = `rgba(0,0,0,${(0.4 * verdict).toFixed(3)})`;
        ctx.fillRect(x0, y0, pw, ph2);
      }
      // Label: in the middle of its half; in a vertical frame, clear of the captions (≈ 2/3 down).
      const label = h.text.toUpperCase();
      let px = base;
      ctx.font = this.font(px);
      const tw = ctx.measureText(label).width;
      // Side by side, the « VS » badge on the seam takes room from each label.
      const room = wide ? Math.min(0.82 * pw, pw - 2.8 * Math.min(W, H) * 0.075) : 0.82 * pw;
      if (tw > room) px *= room / tw;
      const lx = x0 + pw / 2;
      const ly = wide ? H * 0.5 : h.side === "left" ? y0 + ph2 * 0.5 : y0 + ph2 * 0.62;
      const pop = 0.5 + 0.5 * ease("ease-out-back", (h.s - 0.08) / 0.3);
      const bump = won ? 1 + 0.12 * Math.sin(Math.PI * verdict) : 1;
      const lit = won && verdict > 0.5;
      this.text(ctx, label, lx, ly, px, lit ? inkOn(g.accent) : g.color, {
        alpha: (lost ? 1 - 0.45 * verdict : 1) * clamp01((h.s - 0.05) / 0.12),
        scale: pop * bump,
        outline: !lit || inkOn(g.accent) === "#FFFFFF",
      });
      if (lost && verdict > 0) {
        ctx.font = this.font(px);
        const half = ctx.measureText(label).width / 2 + px * 0.15;
        ctx.strokeStyle = VS_STRIKE;
        ctx.lineCap = "round";
        ctx.lineWidth = px * 0.13;
        ctx.beginPath();
        ctx.moveTo(lx - half, ly + px * 0.04);
        ctx.lineTo(lx - half + 2 * half * verdict, ly - px * 0.04);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (rightS < 0) return;
    // Seam and badge, with the second half.
    const badgeIn = ease("ease-out-back", (rightS - 0.12) / 0.3);
    if (badgeIn <= 0) return;
    const cx = W / 2;
    const cy = H / 2;
    ctx.save();
    ctx.globalAlpha = 1 - out;
    ctx.fillStyle = g.accent;
    const seam = Math.max(3, Math.min(W, H) * 0.006);
    if (wide) ctx.fillRect(cx - seam / 2, 0, seam, H * badgeIn);
    else ctx.fillRect(0, cy - seam / 2, W * badgeIn, seam);
    const r = Math.min(W, H) * 0.075;
    ctx.translate(cx, cy);
    ctx.rotate((-25 * (1 - badgeIn) * Math.PI) / 180);
    ctx.scale(badgeIn, badgeIn);
    ctx.shadowColor = "rgba(0,0,0,0.5)";
    ctx.shadowBlur = r * 0.4;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.lineWidth = r * 0.1;
    ctx.strokeStyle = "#FFFFFF";
    ctx.stroke();
    ctx.fillStyle = inkOn(g.accent);
    ctx.font = this.font(r * 0.8);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("VS", 0, r * 0.04);
    ctx.restore();
  }

  /**
   * Animated typography: stacked lines set to one width, so the short ones are the big
   * ones; each word rises into its line as it is said, the accented ones pop. A quantity
   * counts up, over as many blocks when they can be counted at a glance. "full": on a
   * panel that sweeps in and out over the shot; "side": on a shade over the half of the
   * frame the speaker leaves free. The whole block pushes in slowly: never a still.
   */
  private title(ctx: CanvasRenderingContext2D, g: TitleGraphic, ph: GraphicPhase) {
    const { W, H } = this;
    const wide = W > H;
    const side = g.style === "side" && wide;
    const inP = ease("ease-out-expo", ph.enter);
    const outP = ease("ease-in-cubic", ph.exit);
    const right = g.x >= 0.5;
    if (side) {
      ctx.globalAlpha = inP * (1 - outP);
      const [x0, x1] = right ? [0.38 * W, 0.6 * W] : [0.62 * W, 0.4 * W];
      const shade = ctx.createLinearGradient(x0, 0, x1, 0);
      shade.addColorStop(0, "rgba(11,13,20,0)");
      shade.addColorStop(1, "rgba(11,13,20,0.92)");
      ctx.fillStyle = shade;
      ctx.fillRect(right ? x0 : 0, 0, right ? W - x0 : x0, H);
    } else {
      const [sx, sy] = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] }[g.enter] as [
        number,
        number,
      ];
      const off = 1 - inP - outP;
      const [dx, dy] = [sx * off * W, sy * off * H];
      // A strip of the accent colour leads the panel in, and follows it out.
      const strip = Math.min(W, H) * 0.045;
      ctx.fillStyle = g.accent;
      ctx.fillRect(
        dx - Math.abs(sx) * strip,
        dy - Math.abs(sy) * strip,
        W + 2 * Math.abs(sx) * strip,
        H + 2 * Math.abs(sy) * strip,
      );
      ctx.beginPath();
      ctx.rect(dx, dy, W, H);
      ctx.clip();
      ctx.translate(dx, dy);
      const bg = ctx.createRadialGradient(0.5 * W, 0.45 * H, 0, 0.5 * W, 0.45 * H, 0.75 * Math.max(W, H));
      bg.addColorStop(0, TITLE_PANEL[0]);
      bg.addColorStop(1, TITLE_PANEL[1]);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);
      // Slanted light that drifts across: the panel lives while the words come in.
      const drift = (ph.s / ph.d - 0.5) * 0.35 * W;
      ctx.save();
      ctx.translate(0.5 * W + drift, 0.5 * H);
      ctx.rotate((-24 * Math.PI) / 180);
      const reach = Math.hypot(W, H);
      for (const [k, at] of [-0.34, 0.02, 0.3].entries()) {
        const band = (0.1 + 0.05 * k) * W;
        const light = ctx.createLinearGradient(at * W, 0, at * W + band, 0);
        light.addColorStop(0, withAlpha(g.accent, 0));
        light.addColorStop(0.5, withAlpha(g.accent, 0.07));
        light.addColorStop(1, withAlpha(g.accent, 0));
        ctx.fillStyle = light;
        ctx.fillRect(at * W, -reach, band, 2 * reach);
      }
      ctx.restore();
      // The accented words, huge and barely there, sliding behind.
      const key = (g.lines.find((l) => l.accent) ?? g.lines[0])?.words.map((w) => w.text).join(" ") ?? "";
      const ghost = Math.min(W, H) * 0.62;
      ctx.save();
      ctx.font = this.font(ghost);
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.lineWidth = Math.max(1, ghost * 0.008);
      ctx.strokeStyle = withAlpha(g.color, 0.09);
      const slide = (g.enter === "left" ? -1 : 1) * (0.5 - ph.s / ph.d) * 0.22 * W;
      const over = Math.max(0, ctx.measureText(key).width - W);
      ctx.strokeText(key, -over * 0.15 - 0.04 * W + slide, 0.5 * H);
      ctx.restore();
    }

    // Layout: every line fills the block's width, within what its weight allows.
    // A tall frame carries the platform's buttons on its right: the block stays clear of
    // them at its largest, centred when its lines allow it (as the captions are).
    const grown = TITLE_PUSH[0] + TITLE_PUSH[1];
    const { left: hidL, right: hidR } = this.hidden;
    const blockW = W * (side ? 0.36 : wide ? 0.68 : Math.min(0.84, (1 - hidL - hidR) / grown));
    const blockH = H * (side ? 0.66 : wide ? 0.76 : 0.5);
    const base = Math.min(W, H);
    ctx.font = this.font(100);
    const rows = g.lines.map((l) => {
      const text = l.words.map((w) => w.text).join(" ");
      const unit = ctx.measureText(text).width / 100;
      // A figure alone on its line is the picture: bigger still.
      const figure = l.accent && l.words.length === 1 && /^\d/.test(l.words[0]?.text ?? "");
      const cap = base * (l.accent ? (side ? 0.2 : 0.3) * (figure ? 1.4 : 1) : side ? 0.095 : 0.14);
      const blocks = l.words.find((w) => w.count !== undefined && w.count <= TITLE_BLOCKS);
      return { line: l, px: Math.min(cap, blockW / Math.max(unit, 0.01)), unit, blocks };
    });
    const lastAccent = g.lines.findLast((l) => l.accent);
    /** The underline of the accent stays off an accented capital on the line below. */
    const air = (r: (typeof rows)[number]) => {
      const below = r.line === lastAccent && !r.blocks ? rows[rows.indexOf(r) + 1] : undefined;
      return below?.line.words.some((w) => /\p{Lu}\p{M}/u.test(w.text.normalize("NFD")))
        ? below.px * 0.16
        : 0;
    };
    const rowH = (r: (typeof rows)[number]) => r.px * (1.12 + (r.blocks ? 0.3 : 0)) + air(r);
    const height = rows.reduce((s, r) => s + rowH(r), 0);
    const fit = Math.min(1, blockH / height);
    const halfW = (Math.max(...rows.map((r) => (r.blocks ? blockW : r.unit * r.px))) * fit * grown) / 2;
    const free = wide ? 0.5 * W : Math.min(Math.max(0.5 * W, hidL * W + halfW), (1 - hidR) * W - halfW);
    const cx = side ? (right ? 0.755 : 0.245) * W : free;
    const cy = side ? g.y * H : 0.5 * H;
    ctx.translate(cx, cy);
    const push = (TITLE_PUSH[0] + TITLE_PUSH[1] * (ph.s / ph.d)) * fit;
    ctx.scale(push, push);
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    const alpha = side ? 1 - outP : 1;
    let y = -height / 2;
    for (const r of rows) {
      const lineH = r.px * 1.12;
      const mid = y + lineH / 2;
      const w0 = r.unit * r.px;
      const left = side ? -blockW / 2 : -w0 / 2;
      ctx.font = this.font(r.px);
      const space = ctx.measureText(" ").width;
      let x = left;
      let lastS = 0;
      for (const w of r.line.words) {
        const width = ctx.measureText(w.text).width;
        const s = ph.s - (w.fromFrame - g.fromFrame) / this.fps;
        lastS = Math.max(lastS, (w.fromFrame - g.fromFrame) / this.fps);
        if (s > 0) {
          const p = s / TITLE_WORD_S;
          let label = w.text;
          if (w.count !== undefined) {
            const decimals = (String(w.count).split(".")[1] ?? "").length;
            const up = ease("ease-out-cubic", s / TITLE_COUNT_S);
            if (up < 1) label = formatCount(w.count * up, decimals);
          }
          ctx.save();
          ctx.globalAlpha = alpha * clamp01(p * 2.5);
          ctx.fillStyle = r.line.accent ? g.accent : g.color;
          if (side) {
            ctx.shadowColor = "rgba(0,0,0,0.6)";
            ctx.shadowBlur = r.px * 0.15;
          }
          if (r.line.accent) {
            const k = 0.6 + 0.4 * ease("ease-out-back", p);
            ctx.translate(x + width / 2, mid);
            ctx.scale(k, k);
            ctx.textAlign = w.count === undefined ? "center" : "right";
            ctx.fillText(label, w.count === undefined ? 0 : width / 2, 0);
          } else {
            // Rises from under its line, which hides what is still below it.
            ctx.beginPath();
            ctx.rect(x - r.px, y - r.px * 0.25, width + 2 * r.px, lineH + r.px * 0.25);
            ctx.clip();
            ctx.fillText(label, x, mid + (1 - ease("ease-out-expo", p)) * lineH);
          }
          ctx.restore();
        }
        x += width + space;
      }
      if (r.blocks) {
        const bw = Math.max(w0, blockW * 0.8);
        this.titleBlocks(ctx, g, r.blocks, ph, side ? left : -bw / 2, y + lineH, bw, r.px * 0.16, alpha);
      } else if (r.line === lastAccent) {
        // The accent is underlined in one stroke once it has been said.
        const bar = ease("ease-out-cubic", (ph.s - lastS - TITLE_WORD_S * 0.7) / 0.3);
        if (bar > 0) {
          ctx.globalAlpha = alpha;
          ctx.fillStyle = g.accent;
          ctx.fillRect(left, y + lineH * 0.93, w0 * bar, r.px * 0.06);
        }
      }
      y += rowH(r);
    }
  }

  /** « 8.5 »: nine blocks across `width`, filled as the figure climbs, the last one by half. */
  private titleBlocks(
    ctx: CanvasRenderingContext2D,
    g: TitleGraphic,
    w: TitleGraphic["lines"][number]["words"][number],
    ph: GraphicPhase,
    x: number,
    y: number,
    width: number,
    height: number,
    alpha: number,
  ) {
    const count = w.count ?? 0;
    const n = Math.ceil(count);
    const s = ph.s - (w.fromFrame - g.fromFrame) / this.fps;
    if (s <= 0) return;
    const value = count * ease("ease-out-cubic", s / TITLE_COUNT_S);
    const gap = Math.min(height * 0.45, (width / n) * 0.2);
    const bw = (width - gap * (n - 1)) / n;
    ctx.save();
    ctx.globalAlpha = alpha * clamp01(s / 0.15);
    for (let k = 0; k < n; k++) {
      const bx = x + k * (bw + gap);
      ctx.fillStyle = withAlpha(g.color, 0.16);
      roundRect(ctx, bx, y, bw, height, height * 0.25);
      ctx.fill();
      const full = clamp01(value - k);
      if (full <= 0) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(bx, y, bw * full, height);
      ctx.clip();
      ctx.fillStyle = g.accent;
      roundRect(ctx, bx, y, bw, height, height * 0.25);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  /** Keyword in an accent pill, popping in (`p` 0 → 1). */
  private tag(ctx: CanvasRenderingContext2D, g: ImageGraphic, text: string, x: number, y: number, p: number) {
    const px = this.H * 0.034;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(p, p);
    ctx.rotate((-2 * Math.PI) / 180);
    ctx.font = this.font(px);
    const w = ctx.measureText(text).width + px * 1.2;
    const h = px * 1.55;
    ctx.shadowColor = "rgba(0,0,0,0.35)";
    ctx.shadowBlur = px * 0.5;
    ctx.fillStyle = g.accent;
    roundRect(ctx, -w / 2, -h / 2, w, h, h / 2);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.fillStyle = inkOn(g.accent);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 0, px * 0.06);
    ctx.restore();
  }

  /** Author and licence, small, legible on any picture. */
  private credit(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    align: "left" | "right",
    maxWidth = this.W * 0.94,
  ) {
    const px = Math.max(10, this.H * 0.0105);
    ctx.save();
    ctx.font = `500 ${px.toFixed(1)}px sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "top";
    ctx.lineWidth = px * 0.25;
    ctx.strokeStyle = "rgba(0,0,0,0.6)";
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    // Cut with an ellipsis to the room it has (the card's width), not drawn past it.
    let t = text.length > 90 ? `${text.slice(0, 87)}…` : text;
    while (t.length > 8 && ctx.measureText(t).width > maxWidth) t = `${t.slice(0, -2)}…`;
    ctx.strokeText(t, x, y);
    ctx.fillText(t, x, y);
    ctx.restore();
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
