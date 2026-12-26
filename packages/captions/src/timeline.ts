import {
  type Box,
  type Caption,
  type Edl,
  easeProgress,
  framesToSeconds,
  type MotionGraphic,
  type PresetResolver,
  secondsToFrames,
} from "@cutkiller/core";
import { type MotionParams, MotionParamsSchema, writtenBy } from "@cutkiller/motion";
import { type Canvas, type CanvasRenderingContext2D, createCanvas } from "canvas";
import { type CaptionLayout, layoutCaption, type PlacedWord } from "./layout";
import { type CaptionStyle, editCaptionStyle, fontCss } from "./style";

export interface CaptionState {
  scale: number;
  opacity: number;
}

interface Entry {
  params: MotionParams;
  frames: number;
  ref: string;
}

export interface PlacedCaption {
  caption: Caption;
  style: CaptionStyle;
  layout: CaptionLayout;
  entry?: Entry;
  /** Largest scale the entry animation reaches (overshoot included): the layout keeps room for it. */
  maxScale: number;
}

/** A word and its shade, their left edge at `pad` and their baseline at `up`. */
interface WordBitmap {
  shade: Canvas;
  text: Canvas;
  pad: number;
  up: number;
}

type Paints = { fill: string; activeFill: string; stroke: string; shadow: boolean };

/** A word that comes when it is said: how long it takes (s), and from how low, in sizes of its letters. */
const REVEAL_S = 0.16;
const REVEAL_RISE = 0.16;
/** Outline standing for the shade in a measure of what surrounds the letters, in sizes of them. */
const RING = 0.14;
/** Backdrop, in relative luminance, from which the shade is at its lightest, then at its darkest. */
const SHADE = { from: 0.02, to: 0.3, least: 0.5 };

/** Entry animation state `dt` frames after the caption appears. */
function entryState(entry: Entry | undefined, dt: number, fps: number): CaptionState {
  const state = { scale: 1, opacity: 1 };
  if (!entry) return state;
  const { params, frames } = entry;
  const progress = easeProgress(params.ease, Math.max(0, dt / frames), framesToSeconds(frames, fps));
  const from = params.from ?? 0;
  const to = params.to ?? 1;
  const value = from + (to - from) * progress;
  if (params.property === "scale") state.scale = value;
  else if (params.property === "opacity") state.opacity = value;
  return state;
}

/** Words to compare: case, punctuation and the shape of apostrophes aside. */
const wordsIn = (texts: readonly string[]) =>
  texts
    .flatMap((t) => t.split(/\s+/))
    .map((w) =>
      w
        .toLowerCase()
        .replace(/’/g, "'")
        .replace(/[^\p{L}\p{N}'-]+/gu, ""),
    )
    .filter((w) => w !== "");

/** The captions an animation writes itself: those it names, and in place of the shot those whose every word it shows. */
function replacedBy(g: MotionGraphic, captions: readonly Caption[]): Caption[] {
  const named = new Set(g.hides);
  const shown = new Set(g.zone === "full" ? wordsIn(writtenBy(g)) : []);
  return captions.filter((c) => {
    if (named.has(c.id)) return true;
    const words = wordsIn(c.words.map((w) => w.text));
    return words.length > 0 && words.every((w) => shown.has(w));
  });
}

/**
 * When captions step aside: under a title, as long as it lasts; a caption an animation
 * replaces, from its first frame to its last when they meet (cut in the middle, it would
 * flash). Only the drawing: the captions stay in the EDL and the `.srt`.
 */
function hiddenSpans(edl: Edl): [number, number][] {
  return edl.graphics.flatMap((g): [number, number][] => {
    if (g.type === "title") return [[g.fromFrame, g.toFrame]];
    // Written large around the person, a word is not written again below.
    if (g.type === "decor")
      return g.gags.flatMap((gag) => {
        const large = gag.as === "words" ? wordsIn([gag.text ?? ""]) : [];
        return edl.captions
          .filter((c) => c.fromFrame < gag.toFrame && c.toFrame > gag.fromFrame)
          .filter((c) => {
            const said = new Set(wordsIn(c.words.map((w) => w.text)));
            return large.length > 0 && large.every((w) => said.has(w));
          })
          .map((c): [number, number] => [c.fromFrame, c.toFrame]);
      });
    if (g.type !== "motion") return [];
    return replacedBy(g, edl.captions)
      .filter((c) => c.words.some((w) => w.fromFrame < g.toFrame && w.toFrame > g.fromFrame))
      .map((c) => [c.fromFrame, c.toFrame]);
  });
}

/** What a caption still has to say when a title leaves it: not again the words the title showed. */
function afterTitles(edl: Edl, c: Caption): Caption[] {
  const title = edl.graphics.find(
    (g) =>
      g.type === "title" && g.fromFrame <= c.fromFrame && g.toFrame > c.fromFrame && g.toFrame < c.toFrame,
  );
  if (title?.type !== "title") return [c];
  const shown = new Set(wordsIn(title.lines.flatMap((l) => l.words.map((w) => w.text))));
  const left = c.words.filter(
    (w) => w.fromFrame >= title.toFrame || !wordsIn([w.text]).every((x) => shown.has(x)),
  );
  if (left.length === c.words.length) return [c];
  const lines = [...new Set(left.map((w) => w.line))];
  const words = left.map((w) => ({ ...w, line: lines.indexOf(w.line) }));
  return words.length > 0 ? [{ ...c, words }] : [];
}

/**
 * Captions on screen over time: which one is visible, how far its entry
 * animation is, which word is being spoken. Shared by the renderer (draw,
 * motion blur) and the QA (safe zones, contrast masks, speeds).
 */
export class CaptionTimeline {
  readonly placed: PlacedCaption[];
  private readonly fps: number;
  private readonly height: number;
  private readonly width: number;
  /** Spans where a graphic says the words itself: no caption under it. */
  private readonly hidden: readonly (readonly [number, number])[];
  /** Rasterised caption (outline, shadow, text) per active word, for the caption on screen. */
  private cache: {
    caption?: PlacedCaption;
    bitmaps: Map<number, { canvas: Canvas; x: number; y: number }>;
    /** The words drawn one by one, highlighted or not. */
    words: Map<number, WordBitmap>;
  } = { bitmaps: new Map(), words: new Map() };
  private probe: CanvasRenderingContext2D | undefined;

  constructor(edl: Edl, presets: PresetResolver) {
    const fps = edl.output.fps;
    this.fps = fps;
    this.width = edl.output.width;
    this.height = edl.output.height;
    this.hidden = hiddenSpans(edl);
    const styles = new Map<string, CaptionStyle>();
    const entries = new Map<string, Entry>();
    // One accent at a time: under an animation or a title, the captions keep to their first voice.
    const drawn = edl.graphics.filter((g) => ["motion", "title", "counter", "versus"].includes(g.type));
    const plain = (c: Caption): Caption =>
      c.words.some((w) => w.strong) && drawn.some((g) => g.fromFrame < c.toFrame && g.toFrame > c.fromFrame)
        ? { ...c, words: c.words.map(({ strong: _, ...w }) => w) }
        : c;
    const written = edl.captions.flatMap((c) => afterTitles(edl, plain(c)));
    this.placed = written.map((caption) => {
      let style = styles.get(caption.style);
      if (!style) {
        style = editCaptionStyle(presets, caption.style, edl.output);
        styles.set(caption.style, style);
      }
      let entry: Entry | undefined;
      if (style.entry) {
        entry = entries.get(style.entry);
        if (!entry) {
          const preset = presets.resolve(style.entry);
          const params = MotionParamsSchema.parse(preset.params);
          const frames = Math.max(1, secondsToFrames(params.durationMs / 1000, fps));
          entry = { params, frames, ref: `${preset.name}@${preset.version}` };
          entries.set(style.entry, entry);
        }
      }
      let maxScale = 1;
      if (entry?.params.property === "scale")
        for (let dt = 0; dt <= entry.frames; dt += 0.05)
          maxScale = Math.max(maxScale, entryState(entry, dt, fps).scale);
      const layout = layoutCaption(caption, style, edl.output, maxScale);
      return { caption, style, layout, maxScale, ...(entry ? { entry } : {}) };
    });
  }

  /** Whether the captions step aside at frame f (a graphic says the words). */
  hiddenAt(f: number): boolean {
    return this.hidden.some(([a, b]) => f >= a && f < b);
  }

  /** Caption visible at frame f. */
  at(f: number): PlacedCaption | undefined {
    if (this.hiddenAt(f)) return undefined;
    let lo = 0;
    let hi = this.placed.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const p = this.placed[mid] as PlacedCaption;
      if (f < p.caption.fromFrame) hi = mid - 1;
      else if (f >= p.caption.toFrame) lo = mid + 1;
      else return p;
    }
    return undefined;
  }

  /**
   * Where captions are written from frame `from` to `to` (excluded), in fractions of the frame:
   * a graphic in place of the shot leaves it free. Undefined when none is on screen.
   */
  band(from: number, to: number): Box | undefined {
    let [x0, y0, x1, y1] = [1, 1, 0, 0];
    for (const p of this.placed) {
      const [a, b] = [Math.max(from, p.caption.fromFrame), Math.min(to, p.caption.toFrame)];
      let seen = false;
      for (let f = a; f < b && !seen; f++) seen = !this.hiddenAt(f);
      if (!seen) continue;
      const { cx, cy, box } = p.layout;
      const [halfW, halfH] = [(box.w / 2) * p.maxScale, (box.h / 2) * p.maxScale];
      x0 = Math.min(x0, (cx - halfW) / this.width);
      x1 = Math.max(x1, (cx + halfW) / this.width);
      y0 = Math.min(y0, (cy - halfH) / this.height);
      y1 = Math.max(y1, (cy + halfH) / this.height);
    }
    return y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : undefined;
  }

  /** Entry animation state at a fractional frame t. */
  stateAt(p: PlacedCaption, t: number): CaptionState {
    return entryState(p.entry, t - p.caption.fromFrame, this.fps);
  }

  /** Fastest movement of the visible caption's outline at frame f, in px/frame. */
  velocityAt(f: number): number {
    const p = this.at(f);
    if (p === undefined) return 0;
    if (p.style.reveal === "word") {
      const rise = REVEAL_RISE * p.layout.fontPx;
      const at = (t: number, i: number) => this.reveal(p, i, t);
      const moved = p.caption.words.map((_, i) =>
        at(f - 0.5, i) > 0 ? rise * Math.abs(at(f + 0.5, i) - at(f - 0.5, i)) : 0,
      );
      return Math.max(0, ...moved);
    }
    if (p.entry?.params.property !== "scale") return 0;
    const halfDiagonal = Math.hypot(p.layout.box.w, p.layout.box.h) / 2;
    const a = this.stateAt(p, Math.max(p.caption.fromFrame, f - 0.5)).scale;
    const b = this.stateAt(p, f + 0.5).scale;
    return halfDiagonal * Math.abs(b - a);
  }

  /** Pixels the caption can touch (largest scale, outline and shadow), whole pixels inside the frame. */
  extent(p: PlacedCaption, width: number, height: number): { x: number; y: number; w: number; h: number } {
    const { layout, style, maxScale } = p;
    const shadow = style.halo
      ? 1.3 * (style.strong?.scale ?? 1) * layout.fontPx
      : style.shadow
        ? (style.shadow.blurRel * 2 + Math.abs(style.shadow.offsetYRel)) * layout.fontPx
        : 0;
    const halfW = (layout.box.w / 2) * maxScale + shadow + 2;
    const halfH = (layout.box.h / 2) * maxScale + shadow + 2;
    const x = Math.max(0, Math.floor(layout.cx - halfW));
    const y = Math.max(0, Math.floor(layout.cy - halfH));
    return {
      x,
      y,
      w: Math.min(width, Math.ceil(layout.cx + halfW)) - x,
      h: Math.min(height, Math.ceil(layout.cy + halfH)) - y,
    };
  }

  /** Index of the word highlighted at frame f: spoken now, or the last one until the next starts. */
  activeWord(p: PlacedCaption, f: number): number {
    const words = p.caption.words;
    for (let i = words.length - 1; i >= 0; i--) {
      const w = words[i] as Caption["words"][number];
      if (f < w.fromFrame) continue;
      return i < words.length - 1 || f < w.toFrame ? i : -1;
    }
    return -1;
  }

  /** How far word `i` has come at time t: 0 before it is said, 1 once in place. */
  private reveal(p: PlacedCaption, i: number, t: number): number {
    if (p.style.reveal !== "word") return 1;
    const from = p.caption.words[i]?.fromFrame ?? 0;
    // Its first frame already shows it.
    const along = (t - from + 1) / (REVEAL_S * this.fps);
    return easeProgress("ease-out-cubic", Math.min(1, Math.max(0, along)), REVEAL_S);
  }

  /** First frame where all of a caption is in its place: its entry over, its last word risen. */
  settledAt({ caption: c, style, entry }: PlacedCaption): number {
    const last = style.reveal === "word" ? Math.max(...c.words.map((w) => w.fromFrame)) : c.fromFrame;
    const comes = style.reveal === "word" ? Math.ceil(REVEAL_S * this.fps) : (entry?.frames ?? 0);
    return last + comes + 1;
  }

  /** How dark the shade of the letters has to be over what is drawn behind them, 0 to 1. */
  private shade(ctx: CanvasRenderingContext2D, p: PlacedCaption): number {
    const { box } = p.layout;
    const [w, h] = [32, 8];
    this.probe ??= createCanvas(w, h).getContext("2d");
    this.probe.clearRect(0, 0, w, h);
    this.probe.drawImage(ctx.canvas as Canvas, box.x, box.y, box.w, box.h, 0, 0, w, h);
    const { data } = this.probe.getImageData(0, 0, w, h);
    const seen: number[] = [];
    for (let i = 0; i < data.length; i += 4) {
      // Nothing behind (a layer apart): it may be anything.
      if ((data[i + 3] as number) < 128) return 1;
      const lin = (k: number) => ((data[i + k] as number) / 255) ** 2.2;
      seen.push(0.2126 * lin(0) + 0.7152 * lin(1) + 0.0722 * lin(2));
    }
    // The bright part of it is what the letters would be lost on.
    const bright = seen.sort((a, b) => a - b)[Math.floor(0.85 * seen.length)] as number;
    const need = Math.min(1, Math.max(0, (bright - SHADE.from) / (SHADE.to - SHADE.from)));
    return SHADE.least + (1 - SHADE.least) * need;
  }

  /** The words said so far, each over its shade, those just said still rising. */
  private drawWords(ctx: CanvasRenderingContext2D, p: PlacedCaption, t: number, active: number): void {
    const { layout, style } = p;
    const dark = style.halo ? this.shade(ctx, p) : 1;
    const said = layout.words.flatMap((w) => {
      const q = this.reveal(p, w.index, t);
      return q > 0 ? [{ w, q, bitmap: this.wordBitmap(p, w, w.index === active) }] : [];
    });
    for (const layer of ["shade", "text"] as const)
      for (const { w, q, bitmap } of said) {
        ctx.globalAlpha = Math.min(1, q * 1.4) * (layer === "shade" ? dark : 1);
        const y = layout.cy + w.baseline + (1 - q) * REVEAL_RISE * layout.fontPx;
        // Whole pixels once in place: sharp letters.
        const put = q === 1 ? Math.round : (v: number) => v;
        ctx.drawImage(bitmap[layer], put(layout.cx + w.x) - bitmap.pad, put(y) - bitmap.up);
      }
  }

  private wordBitmap(p: PlacedCaption, w: PlacedWord, active: boolean): WordBitmap {
    if (this.cache.caption !== p) this.cache = { caption: p, bitmaps: new Map(), words: new Map() };
    const key = 2 * w.index + Number(active);
    const known = this.cache.words.get(key);
    if (known) return known;
    const { style } = p;
    const px = w.strong?.px ?? p.layout.fontPx;
    const [pad, up] = [Math.ceil(0.9 * px), Math.ceil(2 * px)];
    const make = (paint: (ctx: CanvasRenderingContext2D) => void) => {
      const canvas = createCanvas(Math.ceil(w.width) + 2 * pad, up + Math.ceil(1.3 * px));
      const ctx = canvas.getContext("2d");
      ctx.font = w.strong && style.strong ? fontCss(style, px, style.strong.font) : fontCss(style, px);
      ctx.textBaseline = "alphabetic";
      ctx.lineJoin = "round";
      paint(ctx);
      return canvas;
    };
    const { halo } = style;
    const shade = make((ctx) => {
      if (!halo) return;
      // The dark letters that cast it stay under the light ones.
      ctx.shadowColor = halo.color;
      ctx.fillStyle = halo.color;
      ctx.strokeStyle = halo.color;
      ctx.lineWidth = 0.05 * px;
      for (const [blur, times] of [
        [0.5, 2],
        [0.14, 2],
      ] as const)
        for (let k = 0; k < times; k++) {
          ctx.shadowBlur = blur * px;
          ctx.globalAlpha = 0.6;
          ctx.strokeText(w.text, pad, up);
        }
    });
    const text = make((ctx) => {
      ctx.fillStyle = w.strong && style.strong ? style.strong.fill : active ? style.activeFill : style.fill;
      ctx.fillText(w.text, pad, up);
    });
    const made = { shade, text, pad, up };
    this.cache.words.set(key, made);
    return made;
  }

  /** Paints the caption's words around (0, 0) = the caption centre. */
  private paint(ctx: CanvasRenderingContext2D, p: PlacedCaption, active: number, paints?: Paints): void {
    const { style, layout } = p;
    const voice = (w: PlacedWord) => {
      ctx.font =
        w.strong && style.strong
          ? fontCss(style, w.strong.px, style.strong.font)
          : fontCss(style, layout.fontPx);
    };
    // A shade has no edge: what is measured in its place is a ring around the letters.
    const strokePx = style.halo && paints ? RING * layout.fontPx : layout.strokePx;
    ctx.textBaseline = "alphabetic";
    ctx.lineJoin = "round";
    ctx.miterLimit = 2;
    // Outlines (and their shadow) first, so no outline overlaps a neighbouring word's fill.
    if (strokePx > 0) {
      ctx.strokeStyle = paints?.stroke ?? style.stroke.color;
      ctx.lineWidth = strokePx;
      if (style.shadow && (paints?.shadow ?? true)) {
        ctx.shadowColor = style.shadow.color;
        ctx.shadowBlur = style.shadow.blurRel * layout.fontPx;
        ctx.shadowOffsetY = style.shadow.offsetYRel * layout.fontPx;
      }
      for (const w of layout.words) {
        voice(w);
        ctx.strokeText(w.text, w.x, w.baseline);
      }
      ctx.shadowColor = "rgba(0,0,0,0)";
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
    }
    for (const w of layout.words) {
      voice(w);
      ctx.fillStyle =
        w.index === active || w.strong
          ? (paints?.activeFill ?? style.activeFill)
          : (paints?.fill ?? style.fill);
      ctx.fillText(w.text, w.x, w.baseline);
    }
  }

  /** Caption rasterised once per highlighted word (shadow blur is costly), placed on whole pixels. */
  private bitmap(p: PlacedCaption, active: number) {
    if (this.cache.caption !== p) this.cache = { caption: p, bitmaps: new Map(), words: new Map() };
    let entry = this.cache.bitmaps.get(active);
    if (!entry) {
      const { layout, style } = p;
      const shadow = style.shadow
        ? (style.shadow.blurRel * 2 + Math.abs(style.shadow.offsetYRel)) * layout.fontPx
        : 0;
      const pad = Math.ceil(layout.strokePx + shadow + 2);
      const x = Math.floor(layout.box.x) - pad;
      const y = Math.floor(layout.box.y) - pad;
      const canvas = createCanvas(
        Math.ceil(layout.box.x + layout.box.w) + pad - x,
        Math.ceil(layout.box.y + layout.box.h) + pad - y,
      );
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
      ctx.translate(layout.cx - x, layout.cy - y);
      this.paint(ctx, p, active);
      entry = { canvas, x, y };
      this.cache.bitmaps.set(active, entry);
    }
    return entry;
  }

  /**
   * Draws the caption of frame f with its animation state at t (t ≠ f for motion
   * blur sub-samples). `paints` overrides the colours (QA masks) and draws directly.
   */
  draw(ctx: CanvasRenderingContext2D, f: number, t = f, paints?: Paints): void {
    const p = this.at(f);
    if (!p) return;
    const state = this.stateAt(p, t);
    if (state.opacity <= 0 || state.scale <= 0) return;
    const active = this.activeWord(p, f);
    const { cx, cy } = p.layout;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = Math.min(1, state.opacity);
    if (paints) {
      ctx.translate(cx, cy);
      ctx.scale(state.scale, state.scale);
      this.paint(ctx, p, active, paints);
    } else if (p.style.halo || p.style.strong || p.style.reveal === "word") {
      this.drawWords(ctx, p, t, active);
    } else {
      const b = this.bitmap(p, active);
      if (Math.abs(state.scale - 1) > 1e-4) {
        ctx.translate(cx, cy);
        ctx.scale(state.scale, state.scale);
        ctx.translate(-cx, -cy);
      }
      ctx.drawImage(b.canvas, b.x, b.y);
    }
    ctx.restore();
  }
}
