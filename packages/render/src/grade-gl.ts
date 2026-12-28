/**
 * The colours, the size and the sharpness of a filmed picture, on the graphics card: what `lut3d`, `scale`
 * and `cas` do in FFmpeg (video.ts, `decoderChain`), which there take most of the processor.
 */
import { Passes, type Target, type Texture } from "./gl-passes";

export interface Finishing {
  /** What comes in, and what goes out. */
  from: { w: number; h: number };
  to: { w: number; h: number };
  /** Reads the text of the `.cube` file. */
  cube: () => string;
  /** Strength of the sharpening, 0 to 1. */
  sharpen: number;
}

const HEAD = "precision highp float; uniform sampler2D pic, table; uniform vec2 size;";

/** Edge of a `.cube` table and its colours, red first and quickest. */
export function readCube(text: string): { n: number; colours: Float32Array } {
  const n = Number(/^LUT_3D_SIZE\s+(\d+)/m.exec(text)?.[1]);
  const rows = text.split("\n").filter((l) => /^\s*[-\d.]/.test(l));
  if (!(n >= 2) || rows.length !== n ** 3) throw new Error("table de couleurs illisible");
  const colours = new Float32Array(4 * n ** 3);
  for (const [i, row] of rows.entries()) colours.set(row.trim().split(/\s+/).map(Number), 4 * i);
  return { n, colours };
}

/** Tetrahedral interpolation, then the level cut to a whole one: as FFmpeg does. */
const grade = (n: number) => `${HEAD}
vec3 at(vec3 c) { return texture2D(table, (vec2(c.r + ${n}.0 * c.g, c.b) + 0.5) / vec2(${n * n}.0, ${n}.0)).rgb; }
void main() {
  vec3 s = floor(255.0 * texture2D(pic, gl_FragCoord.xy / size).rgb + 0.5) * ${(n - 1).toFixed(1)} / 255.0;
  vec3 a = floor(s), b = min(a + 1.0, ${(n - 1).toFixed(1)}), d = s - a;
  // The corners on the way from a to b, the axis with the most to go first.
  vec3 hi, mid;
  if (d.r > d.g) {
    if (d.g > d.b) { hi = vec3(1, 0, 0); mid = vec3(1, 1, 0); }
    else if (d.r > d.b) { hi = vec3(1, 0, 0); mid = vec3(1, 0, 1); }
    else { hi = vec3(0, 0, 1); mid = vec3(1, 0, 1); }
  } else {
    if (d.b > d.g) { hi = vec3(0, 0, 1); mid = vec3(0, 1, 1); }
    else if (d.b > d.r) { hi = vec3(0, 1, 0); mid = vec3(0, 1, 1); }
    else { hi = vec3(0, 1, 0); mid = vec3(1, 1, 0); }
  }
  float x = dot(d, hi), z = dot(d, 1.0 - mid), y = dot(d, mid - hi);
  vec3 c = (1.0 - x) * at(a) + (x - y) * at(mix(a, b, hi)) + (y - z) * at(mix(a, b, mid)) + z * at(b);
  gl_FragColor = vec4(floor(clamp(255.0 * c, 0.0, 255.0) + 0.002) / 255.0, 1.0);
}`;

/** One axis of the resize: at each pixel, where its samples start and what each one weighs. */
const resize = (taps: number, axis: "x" | "y") => `${HEAD}
uniform float span;
void main() {
  vec2 here = gl_FragCoord.xy / size;
  float line = gl_FragCoord.${axis} / size.${axis};
  float first = texture2D(table, vec2(line, 0.5 / ${taps + 1}.0)).r;
  vec3 c = vec3(0.0);
  for (int i = 0; i < ${taps}; i++) {
    here.${axis} = (first + float(i) + 0.5) / span;
    c += texture2D(table, vec2(line, (float(i) + 1.5) / ${taps + 1}.0)).r * texture2D(pic, here).rgb;
  }
  gl_FragColor = vec4(c, 1.0);
}`;

/** Contrast-adaptive sharpening, the levels cut to whole ones as FFmpeg does. */
const SHARPEN = `${HEAD}
uniform float strength;
vec3 at(float x, float y) { return floor(255.0 * texture2D(pic, (gl_FragCoord.xy + vec2(x, y)) / size).rgb + 0.5); }
void main() {
  vec3 a = at(-1.0, -1.0), b = at(0.0, -1.0), c = at(1.0, -1.0), d = at(-1.0, 0.0), e = at(0.0, 0.0);
  vec3 f = at(1.0, 0.0), g = at(-1.0, 1.0), h = at(0.0, 1.0), i = at(1.0, 1.0);
  vec3 low = min(min(min(d, e), min(f, b)), h), high = max(max(max(d, e), max(f, b)), h);
  low += min(min(low, min(a, c)), min(g, i));
  high += max(max(high, max(a, c)), max(g, i));
  vec3 w = sqrt(clamp(min(low, 511.0 - high) / max(high, 1.0), 0.0, 1.0)) / strength;
  gl_FragColor = vec4(floor(clamp(((b + d + f + h) * w + e) / (1.0 + 4.0 * w), 0.0, 255.0) + 0.002) / 255.0, 1.0);
}`;

/** Lanczos (3 lobes) from `from` pixels to `to`: for each, its first sample then the weight of each of them. */
export function lanczos(from: number, to: number): { taps: number; table: Float32Array } {
  const wide = Math.max(1, from / to);
  const taps = Math.ceil(6 * wide) + 1;
  const table = new Float32Array(to * (taps + 1));
  const sinc = (x: number) => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));
  for (let x = 0; x < to; x++) {
    const centre = ((x + 0.5) * from) / to - 0.5;
    const first = Math.ceil(centre - 3 * wide);
    const weights = Array.from({ length: taps }, (_, i) => {
      const d = (first + i - centre) / wide;
      return Math.abs(d) < 3 ? sinc(d) * sinc(d / 3) : 0;
    });
    const sum = weights.reduce((a, b) => a + b, 0);
    table[x] = first;
    for (const [i, w] of weights.entries()) table[(i + 1) * to + x] = w / sum;
  }
  return { taps, table };
}

/** What finishes the pictures of one clip. */
export interface Finisher {
  /** RGBA in, RGBA out. */
  run(picture: Uint8Array, into: Uint8Array): void;
  dispose(): void;
}

/** One OpenGL context for all the clips of a render. */
export class GlGrader {
  private constructor(private readonly gl: Passes) {}

  static create(): GlGrader | undefined {
    return Passes.with((gl) => new GlGrader(gl));
  }

  open({ from, to, cube, sharpen }: Finishing): Finisher {
    const { gl } = this;
    const { n, colours } = readCube(cube());
    // Red then green along a row, blue down.
    const table = gl.texture(n * n, n, { depth: "float", data: colours });
    const picture = gl.texture(from.w, from.h);
    const graded = gl.target(from.w, from.h);
    const own: Texture[] = [table, picture, graded];
    const steps: [string, Target, Record<string, Texture>, Record<string, number>][] = [
      [grade(n), graded, { pic: picture, table }, {}],
    ];
    let last = graded;
    const then = (
      source: string,
      to: Target,
      maps: Record<string, Texture>,
      values: Record<string, number>,
    ) => {
      steps.push([source, to, { ...maps, pic: last }, values]);
      own.push(to);
      last = to;
    };
    if (from.w !== to.w || from.h !== to.h)
      for (const axis of ["x", "y"] as const) {
        const [a, b] = axis === "x" ? [from.w, to.w] : [from.h, to.h];
        const { taps, table } = lanczos(a, b);
        const weights = gl.texture(b, taps + 1, { channels: 1, depth: "float", data: table });
        own.push(weights);
        const out = axis === "x" ? gl.target(to.w, from.h, { depth: "float" }) : gl.target(to.w, to.h);
        then(resize(taps, axis), out, { table: weights }, { span: a });
      }
    if (sharpen > 0) then(SHARPEN, gl.target(to.w, to.h), {}, { strength: -(16 + (4.01 - 16) * sharpen) });
    return {
      run: (bytes, into) => {
        gl.fill(picture, bytes);
        for (const [source, target, maps, values] of steps) gl.draw(source, target, maps, values);
        gl.read(last, into);
      },
      dispose: () => gl.free(...own),
    };
  }

  dispose(): void {
    this.gl.dispose();
  }
}
