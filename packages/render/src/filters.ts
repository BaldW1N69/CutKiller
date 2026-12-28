/**
 * Filters of a picture: over all of it, on the person only, or on what is around them. Each one is a
 * fragment shader (`effects/filter/<name>/`) fed with the picture and the mask of the person.
 */
import { FILTERS, type Filter, type FilterOn, needsPerson, tr } from "@cutkiller/core";
import { type Canvas, createCanvas } from "canvas";
import { type Gl, openGl } from "./gl";

const PRELUDE = `precision highp float;
varying vec2 uv;
/* time: seconds of the video. age: seconds since the filter came. life: 0 to 1 over its stay. */
uniform sampler2D pic, mask;
uniform vec2 size;
uniform float amount, time, age, life, region;
uniform vec3 one, two;
#define PX (min(size.x, size.y) / 1080.0)
vec3 at(vec2 p) { return texture2D(pic, clamp(p, 0.0, 1.0)).rgb; }
float who(vec2 p) { return texture2D(mask, clamp(p, 0.0, 1.0)).a; }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
vec2 turn(vec2 p, float a) { return mat2(cos(a), -sin(a), sin(a), cos(a)) * p; }
vec3 vivid(vec3 c, float k) { return clamp(mix(vec3(luma(c)), c, k), 0.0, 1.0); }
/** Mean of the picture around a point, r in pixels of a 1080 frame. */
vec3 soft(vec2 p, float r) {
  vec3 s = at(p); float n = 1.0;
  for (int i = 0; i < 40; i++) {
    float k = float(i) + 0.5, a = k * 2.39996, d = sqrt(k / 40.0);
    s += at(p + vec2(cos(a), sin(a)) * d * r * PX / size); n += 1.0;
  }
  return s / n;
}
/** Mean of the mask around a point. */
float near(vec2 p, float r) {
  float s = who(p), n = 1.0;
  for (int i = 0; i < 40; i++) {
    float k = float(i) + 0.5, a = k * 2.39996, d = sqrt(k / 40.0);
    s += who(p + vec2(cos(a), sin(a)) * d * r * PX / size); n += 1.0;
  }
  return s / n;
}
/** The mask grown by r. */
float grown(vec2 p, float r) {
  float m = who(p);
  for (int i = 0; i < 48; i++) {
    float a = float(i) * 0.1309 ;
    m = max(m, max(who(p + vec2(cos(a), sin(a)) * r * PX / size), who(p + vec2(cos(a), sin(a)) * 0.55 * r * PX / size)));
  }
  return m;
}
/** Strength of the lines, on a picture a little smoothed. */
float line(vec2 p, float w) {
  vec2 d = w * PX / size;
  float a = luma(at(p + d * vec2(-1, -1))), b = luma(at(p + d * vec2(0, -1))), c = luma(at(p + d * vec2(1, -1)));
  float e = luma(at(p + d * vec2(-1, 0))), f = luma(at(p + d * vec2(1, 0)));
  float g = luma(at(p + d * vec2(-1, 1))), h = luma(at(p + d * vec2(0, 1))), i = luma(at(p + d * vec2(1, 1)));
  return length(vec2(c + 2.0 * f + i - a - 2.0 * e - g, g + 2.0 * h + i - a - 2.0 * b - c));
}
/** Flat strokes that keep the edges: of four squares around a point, the calmest gives its colour. */
vec3 paint(vec2 p, float step) {
  vec3 best = at(p); float calm = 1e9;
  for (int q = 0; q < 4; q++) {
    vec2 s = q == 0 ? vec2(-1, -1) : q == 1 ? vec2(1, -1) : q == 2 ? vec2(-1, 1) : vec2(1, 1);
    vec3 m = vec3(0.0), v = vec3(0.0);
    for (int i = 0; i < 5; i++) for (int j = 0; j < 5; j++) {
      vec3 c = at(p + s * vec2(float(i), float(j)) * step * PX / size); m += c; v += c * c;
    }
    m /= 25.0; v = abs(v / 25.0 - m * m); float d = v.r + v.g + v.b;
    if (d < calm) { calm = d; best = m; }
  }
  return best;
}
/** A screen of dots at an angle, as on a printed page: how much ink here. */
float dots(vec2 p, float cell, float a, float dark) {
  vec2 q = turn(p * size / (cell * PX), a); q = fract(q) - 0.5;
  float r = sqrt(clamp(dark, 0.0, 1.0)) * 0.6;
  return smoothstep(0.0, 0.06, dark) * (1.0 - smoothstep(r - 0.09, r + 0.09, length(q)));
}
`;

const MAIN = `
void main() {
  vec3 c = at(uv); float m = who(uv);
  float here = region < 0.5 ? 1.0 : region < 1.5 ? m : 1.0 - m;
  gl_FragColor = vec4(clamp(mix(c, drawn(uv, c, m), amount * here), 0.0, 1.0), 1.0);
}`;

const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);

function canvasOf(rgba: Uint8Array, w: number, h: number): Canvas {
  const canvas = createCanvas(w, h);
  const image = canvas.getContext("2d").createImageData(w, h);
  image.data.set(rgba);
  canvas.getContext("2d").putImageData(image, 0, 0);
  return canvas;
}

/** RGBA rows as a PNG, or a JPEG. */
export function pictureFile(rgba: Uint8Array, w: number, h: number, jpeg = false): Buffer {
  const canvas = canvasOf(rgba, w, h);
  return jpeg ? canvas.toBuffer("image/jpeg", { quality: 0.95 }) : canvas.toBuffer("image/png");
}

export interface FilterAsk {
  filter: string;
  on?: FilterOn | undefined;
  /** From 0 (nothing) to 1. */
  amount?: number | undefined;
  /** Seconds: what moves in the filter (tape, aura). */
  time?: number | undefined;
  /** Seconds since the filter came, and how much of its stay is gone (0 to 1): what bursts then fades. */
  age?: number | undefined;
  life?: number | undefined;
  colours?: [string, string] | undefined;
}

/** Draws filters off screen, one size at a time. Pictures come and go as RGBA rows, top first. */
export class FilterPainter {
  private readonly programs = new Map<string, object>();
  private readonly textures: [object, object];
  private readonly none: Uint8Array;

  private constructor(
    private readonly gl: Gl,
    readonly width: number,
    readonly height: number,
  ) {
    const n = (k: string) => gl[k] as number;
    gl.bindBuffer(n("ARRAY_BUFFER"), gl.createBuffer());
    gl.bufferData(
      n("ARRAY_BUFFER"),
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      n("STATIC_DRAW"),
    );
    const texture = () => {
      const t = gl.createTexture();
      gl.bindTexture(n("TEXTURE_2D"), t);
      for (const k of ["TEXTURE_MIN_FILTER", "TEXTURE_MAG_FILTER"])
        gl.texParameteri(n("TEXTURE_2D"), n(k), n("LINEAR"));
      for (const k of ["TEXTURE_WRAP_S", "TEXTURE_WRAP_T"])
        gl.texParameteri(n("TEXTURE_2D"), n(k), n("CLAMP_TO_EDGE"));
      return t;
    };
    this.textures = [texture(), texture()];
    this.none = new Uint8Array(width * height * 4).fill(255);
    gl.viewport(0, 0, width, height);
  }

  /** Undefined where there is no OpenGL (`glUnavailableReason` says why). */
  static open(width: number, height: number): FilterPainter | undefined {
    const gl = openGl(width, height);
    return gl && new FilterPainter(gl, width, height);
  }

  private program(filter: Filter): object {
    const known = this.programs.get(filter.name);
    if (known) return known;
    const { gl } = this;
    const n = (k: string) => gl[k] as number;
    const program = gl.createProgram();
    for (const [type, source] of [
      [
        "VERTEX_SHADER",
        "attribute vec2 p; varying vec2 uv; void main() { uv = 0.5 * (p + 1.0); gl_Position = vec4(p, 0.0, 1.0); }",
      ],
      ["FRAGMENT_SHADER", PRELUDE + filter.glsl + MAIN],
    ] as const) {
      const shader = gl.createShader(n(type));
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, n("COMPILE_STATUS")))
        throw new Error(`filter « ${filter.name} »: ${gl.getShaderInfoLog(shader)}`);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, n("LINK_STATUS")))
      throw new Error(`filter « ${filter.name} »: ${gl.getProgramInfoLog(program)}`);
    this.programs.set(filter.name, program);
    return program;
  }

  /** The picture through a filter; `mask`: the person, in the alpha channel. */
  paint(picture: Uint8Array, ask: FilterAsk, mask?: Uint8Array): Uint8Array {
    const filter = FILTERS.find((x) => x.name === ask.filter) as Filter;
    const on = needsPerson(ask.filter, "all") ? "all" : (ask.on ?? "all");
    if (!mask && needsPerson(ask.filter, on))
      throw new Error(
        tr(
          `filter « ${ask.filter} »: the person must be cut out`,
          `filtre « ${ask.filter} » : il faut le détourage de la personne`,
        ),
      );
    const { gl, width, height } = this;
    const n = (k: string) => gl[k] as number;
    const program = this.program(filter);
    gl.useProgram(program);
    for (const [i, pixels] of [picture, mask ?? this.none].entries()) {
      gl.activeTexture(n("TEXTURE0") + i);
      gl.bindTexture(n("TEXTURE_2D"), this.textures[i] as object);
      gl.texImage2D(n("TEXTURE_2D"), 0, n("RGBA"), width, height, 0, n("RGBA"), n("UNSIGNED_BYTE"), pixels);
    }
    const at = (name: string) => gl.getUniformLocation(program, name);
    const [one, two] = ask.colours ?? filter.colours ?? ["#000000", "#FFFFFF"];
    gl.uniform1i(at("pic"), 0);
    gl.uniform1i(at("mask"), 1);
    gl.uniform2fv(at("size"), [width, height]);
    gl.uniform1f(at("amount"), ask.amount ?? 1);
    gl.uniform1f(at("time"), ask.time ?? 0);
    gl.uniform1f(at("age"), ask.age ?? filter.still);
    gl.uniform1f(at("life"), ask.life ?? 0.5);
    gl.uniform1f(at("region"), ["all", "person", "background"].indexOf(on));
    gl.uniform3fv(at("one"), rgb(one));
    gl.uniform3fv(at("two"), rgb(two));
    const place = gl.getAttribLocation(program, "p");
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, 2, n("FLOAT"), false, 0, 0);
    gl.drawArrays(n("TRIANGLES"), 0, 6);
    // The rows go in top first and are read back in the same order: nothing to turn over.
    const out = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, n("RGBA"), n("UNSIGNED_BYTE"), out);
    return out;
  }

  /** Every filter over one picture, side by side with their names (PNG). */
  board(picture: Uint8Array, mask?: Uint8Array): Buffer {
    const { width: w, height: h } = this;
    const cells: [string, Uint8Array][] = [["original", picture]];
    for (const { name } of FILTERS)
      if (mask || !needsPerson(name, "all"))
        cells.push([name, this.paint(picture, { filter: name, time: 1.3 }, mask)]);
    const cols = w > h ? 4 : 6;
    const cw = 480;
    const ch = Math.round((cw * h) / w);
    const sheet = createCanvas(cols * (cw + 8) + 8, Math.ceil(cells.length / cols) * (ch + 44) + 8);
    const ctx = sheet.getContext("2d");
    ctx.fillStyle = "#111";
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    ctx.fillStyle = "#fff";
    ctx.font = "24px sans-serif";
    for (const [i, [name, pixels]] of cells.entries()) {
      const [x, y] = [8 + (i % cols) * (cw + 8), 8 + Math.floor(i / cols) * (ch + 44)];
      ctx.drawImage(canvasOf(pixels, w, h), x, y, cw, ch);
      ctx.fillText(name, x + 4, y + ch + 28);
    }
    return sheet.toBuffer("image/png");
  }

  close(): void {
    this.gl.getExtension("STACKGL_destroy_context")?.destroy();
  }
}
