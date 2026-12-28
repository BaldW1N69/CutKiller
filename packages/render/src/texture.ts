import type { Output } from "@cutkiller/core";
import { type Canvas, type CanvasRenderingContext2D, createCanvas, type ImageData } from "canvas";
import { type Glow, GlTexture, type GrainPlace } from "./texture-gl";

type Texture = NonNullable<Output["texture"]>;

/** Side of a grain tile (px): not a power of two, so its repetition does not line up with the picture. */
const TILE = 389;
const TILES = 4;

/** Deterministic pseudo-random generator (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Grain tiles: grey (128) plus a Gaussian luma noise, generated at half
 * resolution and upscaled so the grain is a little coarser than one pixel, like
 * film rather than sensor noise. One byte per pixel: the noise has no colour.
 */
function grainTiles(): Uint8Array[] {
  return Array.from({ length: TILES }, (_, k) => {
    const half = Math.ceil(TILE / 2);
    const small = createCanvas(half, half);
    const sctx = small.getContext("2d");
    const img = sctx.createImageData(half, half);
    const rand = rng(0x9e3779b9 + k);
    for (let i = 0; i < half * half; i++) {
      // Box–Muller: one normal deviate per pixel, σ = 48 levels.
      const n = Math.sqrt(-2 * Math.log(rand() || 1e-12)) * Math.cos(2 * Math.PI * rand());
      const v = Math.max(0, Math.min(255, Math.round(128 + 48 * n)));
      img.data[4 * i] = v;
      img.data[4 * i + 1] = v;
      img.data[4 * i + 2] = v;
      img.data[4 * i + 3] = 255;
    }
    sctx.putImageData(img, 0, 0);
    const tile = createCanvas(TILE, TILE);
    const tctx = tile.getContext("2d");
    tctx.quality = "good";
    tctx.drawImage(small, 0, 0, TILE, TILE);
    const { data } = tctx.getImageData(0, 0, TILE, TILE);
    return Uint8Array.from({ length: TILE * TILE }, (_, i) => data[4 * i] as number);
  });
}

/** x / 255 rounded, for x in 0..65025: the division of 8-bit blends. */
function div255(x: number): number {
  return (x + 128 + ((x + 128) >> 8)) >> 8;
}

/**
 * Level of a picture channel under the grain, at [grain level × 256 + channel level].
 * Two blends of the same grain, in 8 bits like Cairo:
 * - overlay, σ ≈ 55 × grain levels on mid-grey, fading towards black and white;
 * - overlay leaves pure white untouched: a faint normal blend (σ ≈ 1–2 levels)
 *   dithers the highlights too, so that a bright sky stretched by the look does
 *   not show its 8-bit steps as rings.
 */
function grainTable(grain: number): Uint8Array {
  // Opacities cut down to 8 bits, not rounded: what Cairo does.
  const strong = Math.min(255, Math.floor(512 * grain));
  const faint = Math.floor(256 * Math.min(0.05, 0.4 * grain));
  const table = new Uint8Array(65536);
  for (let v = 0; v < 256; v++) {
    const s = div255(v * strong);
    const f = div255(v * faint);
    for (let d = 0; d < 256; d++) {
      const blend = 2 * d < 255 ? 2 * s * d : 255 * strong - 2 * (255 - d) * (strong - s);
      const o = Math.min(255, div255((255 - strong) * d + blend));
      table[256 * v + d] = Math.min(255, f + div255(o * (255 - faint)));
    }
  }
  return table;
}

/** Height of each letterbox bar (px) for a frame W×H cropped to `ratio`; 0 when the frame is already wider. */
export function letterboxBar(width: number, height: number, ratio: number | undefined): number {
  if (!ratio) return 0;
  return Math.max(0, Math.round((height - width / ratio) / 2));
}

/**
 * Film texture painter: glow of the highlights, grain (overlay blend, the tile and
 * its offset chosen by `seed`, so a repeated picture keeps the same grain and still
 * reads as a repeat), then vignette, then letterbox bars. Captions are drawn afterwards.
 *
 * Glow and grain work on the bytes of the picture, read and written once: full-frame
 * `screen` and `overlay` blends cost Cairo several times more. The picture is taken as
 * opaque.
 */
export class TexturePainter {
  private readonly tiles: Uint8Array[];
  private readonly grain: Uint8Array;
  private readonly vignette?: Canvas;
  private readonly bar: number;
  private readonly bloom: Glow | undefined;
  private readonly halation: Glow | undefined;
  private readonly card: { gl: GlTexture; image: ImageData } | undefined;

  constructor(
    private readonly texture: Texture,
    private readonly width: number,
    private readonly height: number,
    /** On the graphics card, where it can. */
    onCard = false,
  ) {
    this.tiles = texture.grain > 0 ? grainTiles() : [];
    this.grain = grainTable(texture.grain);
    if (texture.vignette > 0) this.vignette = vignetteLayer(width, height, texture.vignette);
    this.bar = letterboxBar(width, height, texture.letterbox);
    const { bloom, halation, grain } = texture;
    // Bloom works at 1/4 resolution so that thin lights (a neon tube) still pass the threshold.
    if (bloom > 0) this.bloom = { strength: bloom * 3, threshold: 0.62, scale: 4, radius: 6 };
    if (halation > 0)
      this.halation = {
        ...{ strength: halation, threshold: 0.75, scale: 8, radius: 2 },
        tint: [1, 90 / 255, 40 / 255],
      };
    if (onCard && (grain > 0 || halation > 0 || bloom > 0)) {
      const dark = this.vignette?.getContext("2d").getImageData(0, 0, width, height).data;
      const gl = GlTexture.create(width, height, {
        ...{ bloom: this.bloom, halation: this.halation, bar: this.bar },
        ...{ tiles: this.tiles, tileSide: TILE, grain: this.grain },
        vignette: dark && Uint8Array.from({ length: width * height }, (_, i) => dark[4 * i + 3] as number),
      });
      if (gl) this.card = { gl, image: createCanvas(1, 1).getContext("2d").createImageData(width, height) };
    }
  }

  dispose(): void {
    this.card?.gl.dispose();
  }

  get active(): boolean {
    const t = this.texture;
    return t.grain > 0 || t.vignette > 0 || t.halation > 0 || t.bloom > 0 || this.bar > 0;
  }

  /**
   * Glow of the highlights, taken at a fraction of the resolution, blurred and added
   * back in `screen` mode:
   * - halation: luma above 0,75, tinted red-orange: the warm bleed of film around
   *   bright edges (a window, a lamp), absent from shadows and midtones;
   * - bloom: luma above 0,62, in the highlights' own colours, wider: the neon glow.
   */
  private glowPass(px: Int32Array, { strength, threshold, scale, radius, tint }: Glow): void {
    const { width: W, height: H } = this;
    const w = Math.max(8, Math.round(W / scale));
    const h = Math.max(8, Math.round(H / scale));
    // A tinted glow has one shape for its three channels: one plane to blur.
    let planes: Float32Array[] = Array.from({ length: tint ? 1 : 3 }, () => new Float32Array(w * h));
    let lit = false;
    // Column edges of the cells, and the sums of their pixels: two channels in one integer
    // (16 bits each hold 257 pixels, a cell has 81 at most).
    const edge = Int32Array.from({ length: w + 1 }, (_, x) => Math.round((x * W) / w));
    const rb = new Int32Array(w);
    const g = new Int32Array(w);
    for (let y = 0; y < h; y++) {
      const top = Math.round((y * H) / h);
      const bottom = Math.round(((y + 1) * H) / h);
      rb.fill(0);
      g.fill(0);
      for (let row = top; row < bottom; row++) addCells(px, row * W, edge, rb, g);
      for (let x = 0; x < w; x++) {
        const n = 255 * (bottom - top) * ((edge[x + 1] as number) - (edge[x] as number));
        const red = ((rb[x] as number) & 0xffff) / n;
        const green = (g[x] as number) / n;
        const blue = ((rb[x] as number) >>> 16) / n;
        const m = (0.2126 * red + 0.7152 * green + 0.0722 * blue - threshold) / (1 - threshold);
        if (m <= 0) continue;
        lit = true;
        const i = y * w + x;
        if (tint) (planes[0] as Float32Array)[i] = m;
        else {
          (planes[0] as Float32Array)[i] = m * red;
          (planes[1] as Float32Array)[i] = m * green;
          (planes[2] as Float32Array)[i] = m * blue;
        }
      }
    }
    if (!lit) return;
    // Two box blurs (halation: radius 2 at 1/8 ≈ 16 px; bloom: radius 6 at 1/4 ≈ 24 px).
    for (let pass = 0; pass < 2; pass++) planes = planes.map((p) => boxBlur(p, w, h, radius));
    const glow = new Uint8Array(3 * w * h);
    for (let k = 0; k < 3; k++) {
      const plane = planes[tint ? 0 : k] as Float32Array;
      const gain = strength * (tint?.[k] ?? 1);
      for (let i = 0; i < w * h; i++)
        glow[3 * i + k] = Math.round(255 * Math.min(1, (plane[i] as number) * gain));
    }
    // Halation is the last to read the whole picture: it can skip the rows under the bars.
    screenUpscaled(px, W, H, glow, w, h, tint ? this.bar : 0);
  }

  /** Grain of the rows that no letterbox bar covers. */
  private grainPass(px: Int32Array, place: GrainPlace): void {
    const { width: W, height: H, bar, grain } = this;
    const tile = this.tiles[place.tile] as Uint8Array;
    for (let y = bar; y < H - bar; y++) {
      const line = ((y + place.y) % TILE) * TILE;
      let u = place.x;
      for (let i = y * W; i < (y + 1) * W; i++) {
        const p = px[i] as number;
        const v = (tile[line + u] as number) << 8;
        px[i] =
          0xff000000 |
          ((grain[v | ((p >>> 16) & 0xff)] as number) << 16) |
          ((grain[v | ((p >>> 8) & 0xff)] as number) << 8) |
          (grain[v | (p & 0xff)] as number);
        if (++u === TILE) u = 0;
      }
    }
  }

  paint(ctx: CanvasRenderingContext2D, seed: number): void {
    const { width: W, height: H, bar } = this;
    const { grain, halation, bloom } = this.texture;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const s = Math.abs(Math.imul(seed | 0, 2654435761)) >>> 0;
    const place = { tile: s % TILES, x: (s >>> 3) % TILE, y: (s >>> 13) % TILE };
    if (this.card) {
      const { gl, image } = this.card;
      gl.paint(ctx.canvas.toBuffer("raw"), place, new Uint8Array(image.data.buffer, image.data.byteOffset));
      ctx.putImageData(image, 0, 0);
      return;
    }
    if (grain > 0 || halation > 0 || bloom > 0) {
      const image = ctx.getImageData(0, 0, W, H);
      // One integer per pixel: alpha, blue, green, red from the highest byte (little-endian).
      const px = new Int32Array(image.data.buffer, image.data.byteOffset, W * H);
      if (this.bloom) this.glowPass(px, this.bloom);
      if (this.halation) this.glowPass(px, this.halation);
      if (grain > 0) this.grainPass(px, place);
      ctx.putImageData(image, 0, 0, 0, bar, W, H - 2 * bar);
    }
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, bar);
    ctx.fillRect(0, H - bar, W, bar);
    if (this.vignette) {
      ctx.beginPath();
      ctx.rect(0, bar, W, H - 2 * bar);
      ctx.clip();
      ctx.drawImage(this.vignette, 0, 0);
    }
    ctx.restore();
  }
}

/**
 * Black layer whose opacity rises from 45 % of the half-diagonal to the corners
 * (smoothstep, up to 65 % × strength). Its 8-bit alpha is dithered: a plain canvas
 * gradient steps by whole levels and draws visible rings on bright skies.
 */
function vignetteLayer(W: number, H: number, strength: number): Canvas {
  const layer = createCanvas(W, H);
  const lctx = layer.getContext("2d");
  const img = lctx.createImageData(W, H);
  const rand = rng(0x5eed);
  const r = Math.hypot(W, H) / 2;
  const top = 0.65 * strength * 255;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const u = Math.min(1, Math.max(0, (Math.hypot(x + 0.5 - W / 2, y + 0.5 - H / 2) / r - 0.45) / 0.55));
      const a = top * u * u * (3 - 2 * u);
      const i = 4 * (y * W + x);
      img.data[i + 3] = Math.max(0, Math.min(255, Math.floor(a + rand())));
    }
  lctx.putImageData(img, 0, 0);
  return layer;
}

/** Adds a row of pixels (from index `at`) to the sums of the cells between `edge`s: red and blue, green. */
function addCells(px: Int32Array, at: number, edge: Int32Array, rb: Int32Array, g: Int32Array): void {
  for (let x = 0; x < rb.length; x++) {
    const end = at + (edge[x + 1] as number);
    let sumRb = 0;
    let sumG = 0;
    for (let i = at + (edge[x] as number); i < end; i++) {
      const p = px[i] as number;
      sumRb += p & 0xff00ff;
      sumG += (p >>> 8) & 0xff;
    }
    rb[x] = (rb[x] as number) + sumRb;
    g[x] = (g[x] as number) + sumG;
  }
}

/** Adds a w×h RGB glow to a W×H picture in `screen` mode, upscaled bilinearly (edges clamped). */
function screenUpscaled(
  px: Int32Array,
  W: number,
  H: number,
  glow: Uint8Array,
  w: number,
  h: number,
  /** Rows left out at the top and at the bottom. */
  margin: number,
): void {
  // Pixels start[k]..start[k+1] lie between the centres of columns k−1 and k; the first is `into[k]` of the way.
  const start = new Int32Array(w + 2).fill(W);
  const into = new Float64Array(w + 1);
  for (let x = W - 1; x >= 0; x--) {
    const u = ((x + 0.5) * w) / W + 0.5;
    start[Math.floor(u)] = x;
    into[Math.floor(u)] = u % 1;
  }
  const line = new Uint16Array(3 * w);
  for (let y = margin; y < H - margin; y++) {
    const v = ((y + 0.5) * h) / H + 0.5;
    const above = 3 * w * Math.max(0, Math.floor(v) - 1);
    const below = 3 * w * Math.min(h - 1, Math.floor(v));
    const f = Math.floor(256 * (v % 1));
    for (let i = 0; i < line.length; i++)
      line[i] = (glow[above + i] as number) * (256 - f) + (glow[below + i] as number) * f;
    for (let k = 0; k <= w; k++) {
      const a = 3 * Math.max(0, k - 1);
      const b = 3 * Math.min(w - 1, k);
      const r0 = line[a] as number;
      const g0 = line[a + 1] as number;
      const b0 = line[a + 2] as number;
      const r1 = line[b] as number;
      const g1 = line[b + 1] as number;
      const b1 = line[b + 2] as number;
      // No glow over most of the picture.
      if ((r0 | g0 | b0 | r1 | g1 | b1) === 0) continue;
      // Levels in 16.16 fixed point, then their step from one pixel to the next.
      const t = 256 * (into[k] as number);
      let r = (256 * r0 + (r1 - r0) * t) | 0;
      let g = (256 * g0 + (g1 - g0) * t) | 0;
      let bl = (256 * b0 + (b1 - b0) * t) | 0;
      const step = (256 * w) / W;
      const dr = ((r1 - r0) * step) | 0;
      const dg = ((g1 - g0) * step) | 0;
      const db = ((b1 - b0) * step) | 0;
      const end = y * W + (start[k + 1] as number);
      for (let i = y * W + (start[k] as number); i < end; i++) {
        // screen: the product of what each leaves to white.
        const left = ~(px[i] as number);
        px[i] = ~(
          (div255(((left >>> 16) & 0xff) * (255 - (bl >> 16))) << 16) |
          (div255(((left >>> 8) & 0xff) * (255 - (g >> 16))) << 8) |
          div255((left & 0xff) * (255 - (r >> 16)))
        );
        r += dr;
        g += dg;
        bl += db;
      }
    }
  }
}

/** FNV-1a hash of a string, for grain seeds. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Separable box blur of a w×h scalar field (radius r, edges clamped). */
function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) blurLine(src, tmp, y * w, 1, w, r);
  for (let x = 0; x < w; x++) blurLine(tmp, out, x, w, h, r);
  return out;
}

/** Box blur of n values, `step` apart from `at`: a running sum, whatever the radius. */
function blurLine(
  src: Float32Array,
  out: Float32Array,
  at: number,
  step: number,
  n: number,
  r: number,
): void {
  const value = (i: number) => src[at + step * Math.min(n - 1, Math.max(0, i))] as number;
  let sum = 0;
  for (let k = -r; k <= r; k++) sum += value(k);
  for (let i = 0; i < n; i++) {
    out[at + step * i] = sum / (2 * r + 1);
    sum += value(i + r + 1) - value(i - r);
  }
}
