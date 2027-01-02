/** What is around a picture that stands in a window: itself, filling the frame, out of focus and darker. */
import { type Canvas, type CanvasRenderingContext2D, createCanvas } from "canvas";

/** Where a picture is read, in its pixels. */
export interface Part {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Shorter side it is blurred at: small enough to cost nothing, large enough to fade without steps. */
const SIDE = 54;
/** Radius of the blur there, and how many times it goes over. */
const RADIUS = 5;
const PASSES = 3;
/** Light kept: a white caption reads on it, even in front of a window (5:1). */
const LIGHT = 0.42;

/** Mean over a sliding window along one axis of an RGBA picture, its edges held. */
function slide(from: Uint8ClampedArray, to: Uint8ClampedArray, w: number, h: number, along: "x" | "y") {
  const [length, lines, step, next] = along === "x" ? [w, h, 4, 4 * w] : [h, w, 4 * w, 4];
  const n = 2 * RADIUS + 1;
  for (let line = 0; line < lines; line++)
    for (let c = 0; c < 3; c++) {
      const at = (i: number) => from[line * next + Math.min(length - 1, Math.max(0, i)) * step + c] as number;
      let sum = 0;
      for (let i = -RADIUS; i <= RADIUS; i++) sum += at(i);
      for (let i = 0; i < length; i++) {
        to[line * next + i * step + c] = sum / n;
        sum += at(i + RADIUS + 1) - at(i - RADIUS);
      }
    }
}

/** Fills the frame (`W` × `H`) with the middle of `part` of a picture, out of focus and darker. */
export function paintSurround(
  ctx: CanvasRenderingContext2D,
  picture: Canvas,
  part: Part,
  W: number,
  H: number,
): void {
  const k = SIDE / Math.min(W, H);
  const [w, h] = [Math.round(W * k), Math.round(H * k)];
  const cw = Math.min(part.w, (part.h * W) / H);
  const ch = (cw * H) / W;
  const small = createCanvas(w, h);
  const s = small.getContext("2d");
  s.quality = "good";
  s.drawImage(picture, part.x + (part.w - cw) / 2, part.y + (part.h - ch) / 2, cw, ch, 0, 0, w, h);
  const seen = s.getImageData(0, 0, w, h);
  const other = new Uint8ClampedArray(seen.data);
  for (let i = 0; i < PASSES; i++) {
    slide(seen.data, other, w, h, "x");
    slide(other, seen.data, w, h, "y");
  }
  for (let i = 0; i < seen.data.length; i++)
    seen.data[i] = i % 4 === 3 ? 255 : (seen.data[i] as number) * LIGHT;
  s.putImageData(seen, 0, 0);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = true;
  // A little larger than the frame: smoothed, its very edge fades to nothing.
  const over = 1 / k;
  ctx.drawImage(small, -over, -over, W + 2 * over, H + 2 * over);
  ctx.restore();
}
