import { execFile } from "node:child_process";
import { ffmpegBin, mediaInput } from "@cutkiller/media";

const LOOK = { fps: 8, w: 32, h: 18 };
/** The pictures of this long before an instant against those of as long after it. */
const AROUND_S = 1;
/** Within this share of the biggest lasting change, the instant is the one where the picture changes fastest. */
const LASTING = 0.8;

/**
 * The instant a shot shows something else: where the pictures before and after differ for good and,
 * around there, where they change fastest. `rgb`: small pictures in a row. A passer-by changes
 * little; a door that opens on a city, everything.
 */
export function biggestChange(rgb: Uint8Array, fps: number, size: number, from: number, to: number): number {
  const count = Math.floor(rgb.length / size);
  const mean = (a: number, b: number) => {
    const out = new Float64Array(size);
    for (let f = a; f < b; f++)
      for (let i = 0; i < size; i++) out[i] = (out[i] as number) + (rgb[f * size + i] as number) / (b - a);
    return out;
  };
  const change = (f: number, span: number) => {
    const after = mean(f, Math.min(count, f + span));
    return mean(Math.max(0, f - span), f).reduce((n, v, i) => n + Math.abs(v - (after[i] as number)), 0);
  };
  const first = Math.ceil(from * fps);
  const last = Math.min(count - 1, Math.floor(to * fps));
  if (last < first) return from;
  const span = Math.round(AROUND_S * fps);
  const spots = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const lasting = new Map(spots.map((f) => [f, change(f, span)]));
  const top = spots.reduce((a, b) => ((lasting.get(b) as number) > (lasting.get(a) as number) ? b : a));
  const near = spots.filter(
    (f) => Math.abs(f - top) <= span && (lasting.get(f) as number) >= LASTING * (lasting.get(top) as number),
  );
  return near.reduce((a, b) => (change(b, 2) > change(a, 2) ? b : a)) / fps;
}

/** `biggestChange` of a film between two of its instants, seconds. */
export async function revealOf(path: string, range: { from: number; to: number }): Promise<number> {
  const { fps, w, h } = LOOK;
  const args = ["-v", "error", "-nostdin", ...mediaInput(path), "-t", String(range.to + AROUND_S), "-an"];
  const rgb = await new Promise<Buffer>((done, fail) =>
    execFile(
      ffmpegBin(),
      [...args, "-vf", `fps=${fps},scale=${w}:${h}:flags=area`, "-pix_fmt", "rgb24", "-f", "rawvideo", "-"],
      { encoding: "buffer", maxBuffer: 1 << 28 },
      (error, out) => (error ? fail(error) : done(out)),
    ),
  );
  return biggestChange(rgb, fps, w * h * 3, range.from, range.to);
}
