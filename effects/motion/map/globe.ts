/** The atlas as seen from above one point of the globe, near or far. */
import { readFileSync } from "node:fs";
import { type Canvas, type CanvasRenderingContext2D, createCanvas, Image } from "../kit";
import { atlas, walk } from "./atlas";

export type Vec = readonly [number, number, number];
/** The point looked at, and the radius of the globe (px). */
export interface View {
  centre: Vec;
  r: number;
}

const RAD = Math.PI / 180;
export const vec = (lon: number, lat: number): Vec => [
  Math.cos(lat * RAD) * Math.cos(lon * RAD),
  Math.cos(lat * RAD) * Math.sin(lon * RAD),
  Math.sin(lat * RAD),
];
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const unit = (v: Vec): Vec => {
  const n = Math.hypot(...v) || 1;
  return [v[0] / n, v[1] / n, v[2] / n];
};
/** Along the shortest way from one point to another. */
export function between(a: Vec, b: Vec, p: number): Vec {
  const angle = Math.acos(Math.min(1, Math.max(-1, dot(a, b))));
  if (angle < 1e-6) return a;
  const [u, v] = [Math.sin((1 - p) * angle) / Math.sin(angle), Math.sin(p * angle) / Math.sin(angle)];
  return unit([a[0] * u + b[0] * v, a[1] * u + b[1] * v, a[2] * u + b[2] * v]);
}

/** Right, up and towards us, for someone above a point, north up. */
function axes(centre: Vec): [Vec, Vec, Vec] {
  const flat = Math.hypot(centre[0], centre[1]);
  const right: Vec = flat < 1e-6 ? [0, 1, 0] : [-centre[1] / flat, centre[0] / flat, 0];
  const [x, y, z] = centre;
  const up: Vec = [y * right[2] - z * right[1], z * right[0] - x * right[2], x * right[1] - y * right[0]];
  return [right, up, centre];
}

/** Where a point falls from the middle of the view; `z` > 0 on the side we see. */
export function seen(view: View, p: Vec): { x: number; y: number; z: number } {
  const [right, up, front] = axes(view.centre);
  return { x: view.r * dot(p, right), y: -view.r * dot(p, up), z: dot(p, front) };
}

interface Ring {
  /** Its points, three numbers each. */
  points: Float32Array;
  middle: Vec;
  /** Cosine of the angle from its middle to its farthest point. */
  reach: number;
}
/** Outlines drawn with a point every so many steps of the grid: no finer than the screen shows. */
const LEVELS = [1, 3, 6, 12, 24];
/** Pixels between two points of an outline. */
const FINE = 2.2;

function ringOf(ring: readonly number[], grid: number, level: number): Ring | undefined {
  const step = grid * level;
  const out: number[] = [];
  let last = "";
  for (const [lon, lat] of walk(ring, grid)) {
    const [x, y] = [Math.round(lon / step), Math.round(lat / step)];
    if (`${x} ${y}` === last) continue;
    last = `${x} ${y}`;
    out.push(...vec(x * step, y * step));
  }
  if (out.length < 12) return undefined;
  const sum: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < out.length; i++) sum[i % 3] = (sum[i % 3] as number) + (out[i] as number);
  const middle = unit(sum);
  let reach = 1;
  for (let i = 0; i < out.length; i += 3)
    reach = Math.min(reach, dot(middle, [out[i], out[i + 1], out[i + 2]] as unknown as Vec));
  return { points: Float32Array.from(out), middle, reach };
}

interface Drawn {
  countries: Ring[][];
  lakes: Ring[];
}
const made = new Map<number, Drawn>();
function drawnAt(r: number): Drawn {
  const { grid, countries, lakes } = atlas();
  const px = grid * RAD * r;
  const level = LEVELS.findLast((l) => l * px < FINE) ?? 1;
  let one = made.get(level);
  if (!one) {
    const rings = (of: readonly number[][]) => of.flatMap((ring) => ringOf(ring, grid, level) ?? []);
    one = { countries: countries.map((c) => rings(c[3])), lakes: rings(lakes) };
    made.set(level, one);
  }
  return one;
}

/** Adds outlines to the path: what is behind the globe is brought to its edge. Whether any is in sight. `half`: half the picture's diagonal. */
function trace(ctx: CanvasRenderingContext2D, view: View, rings: readonly Ring[], half: number): boolean {
  const [right, up, front] = axes(view.centre);
  const { r } = view;
  const sight = Math.asin(Math.min(1, half / r));
  let any = false;
  for (const { points, middle, reach } of rings) {
    if (Math.acos(Math.min(1, dot(middle, front))) > sight + Math.acos(Math.max(-1, reach)) + 0.02) continue;
    let some = false;
    for (let i = 0; i < points.length && !some; i += 3)
      some =
        (points[i] as number) * front[0] +
          (points[i + 1] as number) * front[1] +
          (points[i + 2] as number) * front[2] >
        0;
    if (!some) continue;
    for (let i = 0; i < points.length; i += 3) {
      const p = [points[i], points[i + 1], points[i + 2]] as unknown as Vec;
      let [x, y] = [dot(p, right), -dot(p, up)];
      if (dot(p, front) < 0) {
        const n = Math.hypot(x, y) || 1;
        [x, y] = [x / n, y / n];
      }
      if (i === 0) ctx.moveTo(x * r, y * r);
      else ctx.lineTo(x * r, y * r);
    }
    ctx.closePath();
    any = true;
  }
  return any;
}

/** Heights and slopes of the land, lit from the upper left: grey, 0 to 255, the whole world in a sheet. */
interface Relief {
  grey: Uint8Array;
  w: number;
  h: number;
}
let sheet: Relief | undefined;
function relief(): Relief {
  if (sheet) return sheet;
  const image = new Image();
  // From memory, it is there at once.
  image.src = readFileSync(new URL("./relief.jpg", import.meta.url));
  const [w, h] = [image.width, image.height];
  const ctx = createCanvas(w, h).getContext("2d");
  ctx.drawImage(image, 0, 0);
  const { data } = ctx.getImageData(0, 0, w, h);
  const grey = new Uint8Array(w * h);
  for (let i = 0; i < grey.length; i++) grey[i] = data[4 * i] as number;
  sheet = { grey, w, h };
  return sheet;
}

type Rgb = readonly [number, number, number];
export interface Colours {
  sea: string;
  /** Of the land, from the shade of a slope to the top of a range. */
  low: Rgb;
  high: Rgb;
  border: string;
  grid: string;
  /** What is around the globe, and the light on its edge and along the coasts. */
  space: string;
  glow: string;
  coast: string;
}

/** The land is painted this many times smaller than the picture; its outlines are not. */
const COARSE = 2;

/** The relief as this view sees it, `w` x `h` around the middle of the globe. */
function painted(view: View, w: number, h: number, cx: number, cy: number, { low, high }: Colours): Canvas {
  const { grey, w: W, h: H } = relief();
  const [right, up, front] = axes(view.centre);
  const made = createCanvas(w, h);
  const ctx = made.getContext("2d");
  const image = ctx.createImageData(w, h);
  const { data } = image;
  const step = COARSE / view.r;
  // Between two pixels of the sheet: seen from near, one covers several of the screen.
  const at = (x: number, y: number) => grey[Math.min(H - 1, Math.max(0, y)) * W + ((x + W) % W)] as number;
  for (let j = 0; j < h; j++) {
    const v = (j + 0.5 - cy) * step;
    for (let i = 0; i < w; i++) {
      const u = (i + 0.5 - cx) * step;
      const left = 1 - u * u - v * v;
      if (left <= 0) continue;
      const z = Math.sqrt(left);
      const x3 = right[0] * u - up[0] * v + front[0] * z;
      const y3 = right[1] * u - up[1] * v + front[1] * z;
      const z3 = right[2] * u - up[2] * v + front[2] * z;
      const x = ((Math.atan2(y3, x3) / Math.PI + 1) / 2) * W - 0.5;
      const y = (0.5 - Math.asin(Math.min(1, Math.max(-1, z3))) / Math.PI) * H - 0.5;
      const [x0, y0] = [Math.floor(x), Math.floor(y)];
      const [fx, fy] = [x - x0, y - y0];
      const g =
        (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) +
        (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
      const p = Math.min(1, Math.max(0, (g - 80) / 135));
      const k = 4 * (j * w + i);
      data[k] = low[0] + (high[0] - low[0]) * p;
      data[k + 1] = low[1] + (high[1] - low[1]) * p;
      data[k + 2] = low[2] + (high[2] - low[2]) * p;
      data[k + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return made;
}

/** The globe, its middle at (cx, cy) of a picture of its own. `marked`: countries in a colour of their own. */
export function globe(
  view: View,
  size: { w: number; h: number; cx: number; cy: number },
  colours: Colours,
  line: number,
  marked: readonly { country: number; fill: string }[],
): Canvas {
  const { r } = view;
  const { w, h, cx, cy } = size;
  const half = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy));
  const { countries } = drawnAt(r);
  // As coarse as the picture it fills; the border drawn over it hides the difference.
  const under = drawnAt(r / COARSE);
  // Piece by piece: a path of the whole world at once takes seconds to draw.
  const fillAll = (on: CanvasRenderingContext2D) => {
    for (const rings of under.countries) {
      on.beginPath();
      if (trace(on, view, rings, half)) on.fill("evenodd");
    }
  };
  const strokeAll = (on: CanvasRenderingContext2D) => {
    for (const rings of countries)
      for (const ring of rings) {
        // An islet smaller than its own outline is there already, as land.
        if (r * Math.acos(Math.min(1, ring.reach)) < 1.5 * line) continue;
        on.beginPath();
        if (trace(on, view, [ring], half)) on.stroke();
      }
  };

  const [lw, lh] = [Math.ceil(w / COARSE), Math.ceil(h / COARSE)];
  const land = createCanvas(lw, lh);
  const on = land.getContext("2d");
  on.scale(1 / COARSE, 1 / COARSE);
  on.translate(cx, cy);
  fillAll(on);
  const shallows = createCanvas(lw, lh);
  const wet = shallows.getContext("2d");
  wet.drawImage(land, 0, 0);
  wet.globalCompositeOperation = "source-in";
  wet.fillStyle = colours.coast;
  wet.fillRect(0, 0, lw, lh);
  on.save();
  on.setTransform(1, 0, 0, 1, 0, 0);
  on.globalCompositeOperation = "source-atop";
  on.drawImage(painted(view, lw, lh, cx / COARSE, cy / COARSE, colours), 0, 0);
  on.restore();
  on.beginPath();
  trace(on, view, under.lakes, half);
  on.globalCompositeOperation = "destination-out";
  on.fill("evenodd");
  // Shallow water: the coasts stand out of the sea.
  on.setTransform(1, 0, 0, 1, 0, 0);
  on.globalCompositeOperation = "destination-over";
  for (let k = 0; k < 8; k++) {
    const [x, y] = [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)];
    on.drawImage(shallows, (3.2 * line * x) / COARSE, (3.2 * line * y) / COARSE);
  }

  const made = createCanvas(w, h);
  const ctx = made.getContext("2d");
  ctx.fillStyle = colours.space;
  ctx.fillRect(0, 0, w, h);
  ctx.translate(cx, cy);
  if (r < half) {
    const halo = ctx.createRadialGradient(0, 0, 0.98 * r, 0, 0, 1.18 * r);
    halo.addColorStop(0, colours.glow);
    halo.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, 1.18 * r, 0, 2 * Math.PI);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, 2 * Math.PI);
  ctx.fillStyle = colours.sea;
  ctx.fill();
  ctx.clip();
  ctx.lineWidth = line;
  ctx.strokeStyle = colours.grid;
  meridians(ctx, view);
  ctx.drawImage(land, -cx, -cy, lw * COARSE, lh * COARSE);
  for (const { country, fill } of marked) {
    ctx.beginPath();
    trace(ctx, view, countries[country] ?? [], half);
    ctx.fillStyle = fill;
    ctx.fill("evenodd");
  }
  ctx.strokeStyle = colours.border;
  ctx.lineWidth = line;
  strokeAll(ctx);
  // Lit from the upper left: a ball, not a disc.
  const lit = ctx.createRadialGradient(-0.3 * r, -0.35 * r, 0.35 * r, 0, 0, r);
  lit.addColorStop(0, "rgba(0,0,0,0)");
  lit.addColorStop(0.75, "rgba(0,0,0,0.12)");
  lit.addColorStop(1, "rgba(0,0,0,0.6)");
  ctx.fillStyle = lit;
  ctx.fillRect(-cx, -cy, w, h);
  return made;
}

function meridians(ctx: CanvasRenderingContext2D, view: View): void {
  ctx.beginPath();
  const run = (at: (u: number) => Vec) => {
    let on = false;
    for (let u = 0; u <= 360; u += 4) {
      const p = seen(view, at(u));
      if (p.z > 0 && on) ctx.lineTo(p.x, p.y);
      else if (p.z > 0) ctx.moveTo(p.x, p.y);
      on = p.z > 0;
    }
  };
  for (let lon = 0; lon < 180; lon += 15)
    run((u) => vec(u <= 180 ? lon : lon + 180, u <= 180 ? u - 90 : 270 - u));
  for (let lat = -75; lat <= 75; lat += 15) run((u) => vec(u, lat));
  ctx.stroke();
}
