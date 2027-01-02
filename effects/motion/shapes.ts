/** Letters as shapes: how far each point is from their edge. */
import { type CanvasRenderingContext2D, createCanvas, type FontRef, fontCss } from "./kit";

const FAR = 1e12;

/** Squared distance to the nearest zero along each row, then column (Felzenszwalb and Huttenlocher). */
function spread(f: Float64Array, w: number, h: number): void {
  const n = Math.max(w, h);
  const [line, out, z, v] = [
    new Float64Array(n),
    new Float64Array(n),
    new Float64Array(n + 1),
    new Int32Array(n),
  ];
  const pass = (start: number, step: number, length: number) => {
    for (let i = 0; i < length; i++) line[i] = f[start + i * step] as number;
    let k = 0;
    v[0] = 0;
    z[0] = -FAR;
    z[1] = FAR;
    for (let q = 1; q < length; q++) {
      let s: number;
      do {
        const p = v[k] as number;
        s = ((line[q] as number) + q * q - (line[p] as number) - p * p) / (2 * (q - p));
      } while (s <= (z[k] as number) && --k >= 0);
      v[++k] = q;
      z[k] = s;
      z[k + 1] = FAR;
    }
    k = 0;
    for (let q = 0; q < length; q++) {
      while ((z[k + 1] as number) < q) k++;
      const p = v[k] as number;
      out[q] = (q - p) ** 2 + (line[p] as number);
    }
    for (let i = 0; i < length; i++) f[start + i * step] = out[i] as number;
  };
  for (let y = 0; y < h; y++) pass(y * w, 1, w);
  for (let x = 0; x < w; x++) pass(x, w, h);
}

/** How far each pixel is inside the ink (above 0) or outside it (below), in pixels. */
export function depthOf(alpha: Uint8ClampedArray | Uint8Array, w: number, h: number): Float32Array {
  const [inside, outside] = [new Float64Array(w * h), new Float64Array(w * h)];
  for (let i = 0; i < w * h; i++) {
    // The edge goes through the pixels half covered.
    const a = (alpha[i] as number) / 255;
    inside[i] = a <= 0 ? 0 : a >= 1 ? FAR : Math.max(0, a - 0.5) ** 2;
    outside[i] = a >= 1 ? 0 : a <= 0 ? FAR : Math.max(0, 0.5 - a) ** 2;
  }
  spread(inside, w, h);
  spread(outside, w, h);
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = Math.sqrt(inside[i] as number) - Math.sqrt(outside[i] as number);
  return out;
}

/** The alpha of what is drawn on a canvas of this size. */
export function alphaOf(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): Uint8ClampedArray {
  const ctx = createCanvas(w, h).getContext("2d");
  draw(ctx);
  const { data } = ctx.getImageData(0, 0, w, h);
  const out = new Uint8ClampedArray(w * h);
  for (let i = 0; i < w * h; i++) out[i] = data[i * 4 + 3] as number;
  return out;
}

/** One letter in a cell, its pen `x` from the left and its baseline `y` from the top. */
export const letterDepth = (
  letter: string,
  font: FontRef,
  px: number,
  cell: { w: number; h: number; x: number; y: number },
): Float32Array =>
  depthOf(
    alphaOf(cell.w, cell.h, (ctx) => {
      ctx.font = fontCss(font, px);
      ctx.fillText(letter, cell.x, cell.y);
    }),
    cell.w,
    cell.h,
  );
