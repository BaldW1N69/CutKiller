/**
 * Filters of a picture: over all of it, on the person only, or on what is around them. Each one is a
 * fragment shader fed with the picture and the mask of the person (white where they are).
 */
import { type FilterName, type FilterOn, needsPerson, tr } from "@cutkiller/core";
import { type Canvas, createCanvas } from "canvas";
import { type Gl, openGl } from "./gl";

export interface Filter {
  name: FilterName;
  /** What it does, for whoever chooses one. */
  title: string;
  glsl: string;
  /** Its two colours when none are given. */
  colours?: [string, string];
}

const PRELUDE = `precision highp float;
varying vec2 uv;
uniform sampler2D pic, mask;
uniform vec2 size;
uniform float amount, time, region;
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

const f = (name: FilterName, title: string, body: string, colours?: [string, string]): Filter => ({
  name,
  title,
  glsl: `vec3 drawn(vec2 p, vec3 c, float m) {${body}}`,
  ...(colours && { colours }),
});

export const FILTERS: readonly Filter[] = [
  f(
    "comic",
    "bande dessinée : aplats, encre noire et trame de points dans les ombres",
    `
    vec3 q = paint(p, 2.8); float l = luma(q), k = pow(l, 0.85) * 4.0; float step_ = (floor(k) + smoothstep(0.42, 0.58, fract(k))) / 4.0;
    vec3 flat_ = vivid(q * (0.35 + 0.65 * (step_ * 1.05 + 0.08) / max(pow(l, 0.85), 0.06)), 1.32);
    float ink = smoothstep(0.36, 0.66, line(p, 2.0));
    float shade = dots(p, 8.0, 0.6, smoothstep(0.34, 0.08, l) * 0.8);
    return mix(mix(flat_ * 1.04, flat_ * 0.45, shade), vec3(0.05, 0.04, 0.08), ink);`,
  ),
  f(
    "paint",
    "peinture à l'huile : touches épaisses, couleurs riches",
    `
    vec2 w = (vec2(noise(p * size / (16.0 * PX)), noise(p * size / (16.0 * PX) + 40.0)) - 0.5) * 9.0 * PX / size;
    vec3 q = paint(p + w, 4.2); float d = luma(paint(p + w + vec2(2.2) * PX / size, 4.2)) - luma(q);
    float g = 1.2 * noise(turn(p * size / PX, 0.5 + 2.5 * luma(q)) * vec2(0.34, 0.05)) - 0.6;
    q = (q - 0.5) * 1.12 + 0.5; return vivid(q, 1.5) * (1.0 + 2.4 * d + 0.13 * g);`,
  ),
  f(
    "sketch",
    "crayon sur papier : traits et hachures",
    `
    float l = luma(soft(p, 1.5)), b = luma(soft(p, 16.0)); float ink = clamp((b - l) * 3.2 + line(p, 1.2) * 0.75 - 0.05, 0.0, 1.0);
    vec2 h = turn(p * size / PX, 0.8); float hatch = smoothstep(0.35, 0.65, noise(vec2(h.x * 0.42, h.y * 0.022)));
    vec2 k = turn(p * size / PX, -0.7); float cross_ = smoothstep(0.35, 0.65, noise(vec2(k.x * 0.42, k.y * 0.022)));
    ink = max(ink, smoothstep(0.46, 0.12, l) * hatch * 0.72); ink = max(ink, smoothstep(0.24, 0.04, l) * cross_ * 0.8);
    vec3 paper = vec3(0.965, 0.95, 0.915) - 0.05 * noise(p * size / (3.0 * PX));
    return mix(paper, vec3(0.13, 0.13, 0.16), ink * 0.92);`,
  ),
  f(
    "print",
    "affiche imprimée : points cyan, magenta, jaune et noir",
    `
    vec3 q = pow(vivid(soft(p, 2.5), 1.35), vec3(0.62)); float k = 1.0 - max(q.r, max(q.g, q.b)); vec3 i = (1.0 - q - k) / max(0.02, 1.0 - k);
    vec3 paper = vec3(0.97, 0.95, 0.9);
    paper *= mix(vec3(1.0), vec3(0.0, 0.66, 0.91), dots(p, 8.0, 0.26, i.r)); paper *= mix(vec3(1.0), vec3(0.9, 0.08, 0.48), dots(p, 8.0, 1.31, i.g));
    paper *= mix(vec3(1.0), vec3(1.0, 0.89, 0.06), dots(p, 8.0, 0.0, i.b)); return paper * mix(vec3(1.0), vec3(0.09), dots(p, 8.0, 0.785, k * 0.8));`,
  ),
  f(
    "pixel",
    "jeu vidéo rétro : gros pixels, peu de couleurs",
    `
    vec2 g = floor(p * size / (9.0 * PX)); vec2 o = (g + 0.5) * 9.0 * PX / size; vec3 q = vivid((soft(o, 4.0) - 0.5) * 1.15 + 0.5, 1.5);
    vec2 h = floor(g * 0.5); float t = fract(h.x * 0.5 + h.y * h.y * 0.75) * 0.25 + fract(g.x * 0.5 + g.y * g.y * 0.75) - 0.47;
    float l = luma(q), n = floor(pow(l, 0.9) * 6.0 + 0.5 + t * 0.6) / 6.0; vec3 tone = floor((q / max(l, 0.05)) * 5.0 + 0.5) / 5.0;
    return clamp(tone * pow(n, 1.1), 0.0, 1.0);`,
  ),
  f(
    "vhs",
    "cassette des années 90 : couleurs qui bavent, lignes, bande abîmée",
    `
    float y = p.y * size.y / (3.0 * PX); float row = floor(y);
    float bad = smoothstep(0.035, 0.0, abs(p.y - 0.9 + 0.03 * sin(time))); float x = (hash(vec2(row, floor(time * 24.0))) - 0.5) * (0.0016 + 0.05 * bad) + 0.0011 * sin(p.y * 34.0 + time * 3.0);
    vec2 q = p + vec2(x, 0.0); float l = luma(soft(q, 1.6)); vec3 r = soft(q + vec2(0.0055, 0.0), 7.0), b = soft(q - vec2(0.0045, 0.0), 9.0);
    vec3 v = vec3(l) + vec3(r.r - luma(r), (r.g - luma(r)) * 0.6 + (b.g - luma(b)) * 0.4, b.b - luma(b)) * 1.45;
    v = v * 0.9 + vec3(0.055, 0.035, 0.075); v *= 0.9 + 0.1 * sin(y * 3.14159);
    return v + (hash(vec2(p.x * size.x, row + floor(time * 24.0))) - 0.5) * (0.07 + 0.5 * bad);`,
  ),
  f(
    "neon",
    "contours de néon sur la nuit",
    `
    float a = line(p, 1.4), g = 0.0; for (int i = 0; i < 24; i++) { float k = float(i) + 0.5, t = k * 2.39996, d = sqrt(k / 24.0) * 15.0; g += line(p + vec2(cos(t), sin(t)) * d * PX / size, 1.8); } g /= 24.0;
    float side = smoothstep(0.25, 0.75, p.x * 0.75 + (1.0 - p.y) * 0.25); vec3 tube = mix(one, two, side);
    return at(p) * vec3(0.1, 0.08, 0.2) + tube * smoothstep(0.14, 0.42, g) * 0.75 + mix(tube, vec3(1.0), 0.72) * smoothstep(0.4, 0.95, a);`,
    ["#FF2E9A", "#1FE0FF"],
  ),
  f(
    "duotone",
    "deux encres, comme une affiche de concert",
    `
    float l = luma(c); l = clamp((l - 0.5) * 1.3 + 0.52, 0.0, 1.0); return mix(one, two, smoothstep(0.0, 1.0, l));`,
    ["#2A0D6E", "#FFB84D"],
  ),
  f(
    "thermal",
    "caméra thermique",
    `
    float l = clamp(luma(soft(p, 6.0)) * 1.12, 0.0, 1.0); l = max(l, 0.0);
    vec3 r = mix(vec3(0.02, 0.0, 0.16), vec3(0.42, 0.0, 0.62), smoothstep(0.0, 0.25, l)); r = mix(r, vec3(0.93, 0.13, 0.33), smoothstep(0.22, 0.48, l));
    r = mix(r, vec3(1.0, 0.62, 0.05), smoothstep(0.45, 0.7, l)); return mix(r, vec3(1.0, 0.98, 0.75), smoothstep(0.68, 0.96, l));`,
  ),
  f(
    "prism",
    "franges de couleur sur les bords, comme un vieil objectif",
    `
    vec2 d = p - 0.5; float k = 0.006 + 0.03 * dot(d, d); vec3 r = vec3(0.0);
    for (int i = 0; i < 6; i++) { float t = float(i) / 5.0; r.r += at(p + d * k * (0.4 + t)).r; r.g += at(p + d * k * (t - 0.5) * 0.5).g; r.b += at(p - d * k * (0.4 + t)).b; }
    return r / 6.0;`,
  ),
  f(
    "dream",
    "rêve : lumière douce qui déborde, tons pastel",
    `
    vec3 b = soft(p, 34.0); vec3 s = 1.0 - (1.0 - c) * (1.0 - b * 0.62); s = mix(s, vec3(luma(s)), 0.12); return s * vec3(1.03, 0.97, 1.02) * 0.93 + vec3(0.035, 0.02, 0.05);`,
  ),
  f(
    "sticker",
    "autocollant : la personne découpée, bord blanc et ombre, sur une couleur",
    `
    float edge = grown(p, 11.0); float shade = near(p - vec2(9.0, 13.0) * PX / size, 26.0);
    vec2 g = p * size / (46.0 * PX); g.x += 0.5 * mod(floor(g.y), 2.0); float dot_ = 1.0 - smoothstep(0.13, 0.16, length(fract(g) - 0.5));
    vec3 ground = mix(one, two, dot_ * 0.55); ground *= 1.0 - 0.45 * smoothstep(0.1, 0.9, shade);
    return mix(mix(ground, vec3(1.0), smoothstep(0.35, 0.65, edge)), vivid(c, 1.12), m);`,
    ["#FFC928", "#FF8A1F"],
  ),
  f(
    "outline",
    "trait lumineux autour de la personne, dans son vrai décor",
    `
    float a = grown(p, 12.0), b = grown(p, 5.0), g = near(p, 60.0);
    vec3 back = c * (1.0 - 0.38) ; back += one * g * 0.75; return mix(mix(back, vec3(1.0), smoothstep(0.3, 0.7, a) * (1.0 - smoothstep(0.3, 0.7, b))), c, m);`,
    ["#FF3B6B", "#FFFFFF"],
  ),
  f(
    "aura",
    "la personne rayonne : halo coloré qui ondule derrière elle",
    `
    vec2 q = p + (vec2(noise(p * 7.0 + vec2(0.0, time)), noise(p * 7.0 + vec2(9.0, -time))) - 0.5) * 0.05;
    float g = near(q, 150.0), h = near(q, 62.0); vec3 back = c * vec3(0.33, 0.3, 0.42);
    back += mix(one, two, smoothstep(0.15, 0.75, g + 0.25 * (noise(p * 5.0 + time) - 0.5))) * (smoothstep(0.02, 0.7, g) * 0.8 + smoothstep(0.1, 0.8, h) * 0.5);
    float rim = clamp(1.0 - near(p, 16.0), 0.0, 1.0); return mix(back, c + two * rim * 0.65, m);`,
    ["#6A2BFF", "#33E1FF"],
  ),
  f(
    "color-pop",
    "la personne en couleurs, le reste en noir et blanc",
    `
    float l = luma(c); l = clamp((l - 0.45) * 1.12 + 0.42, 0.0, 1.0); return mix(vec3(l) * 0.9, vivid(c, 1.18), m);`,
  ),
  f(
    "portrait",
    "mode portrait : décor flou, personne nette",
    `
    vec3 s = vec3(0.0); float n = 0.0;
    for (int i = 0; i < 90; i++) { float k = float(i) + 0.5, a = k * 2.39996; vec2 q = p + vec2(cos(a), sin(a)) * sqrt(k / 90.0) * 30.0 * PX / size; float w = (1.0 - 0.97 * who(q)) * (1.0 + 5.0 * pow(luma(at(q)), 5.0)); s += at(q) * w; n += w; }
    return mix(s / max(n, 0.001), c, smoothstep(0.1, 0.9, m));`,
  ),
  f(
    "clones",
    "doubles colorés de la personne de chaque côté",
    `
    vec3 r = c * 0.5; float l;
    for (int i = 3; i >= 1; i--) { float k = float(i) * 0.085; vec2 a = p + vec2(k, 0.0), b = p - vec2(k, 0.0); float s = 1.0 - 0.2 * float(i - 1);
      r = mix(r, mix(one * 0.18, one, luma(at(a)) * 1.25), who(a) * s); r = mix(r, mix(two * 0.18, two, luma(at(b)) * 1.25), who(b) * s * (1.0 - who(a) * step(p.x, 0.5) * 0.0)); }
    return mix(r, c, m);`,
    ["#FF2E63", "#12D6DF"],
  ),
  f(
    "silhouette",
    "personne en ombre sur un fond de couleur",
    `
    vec3 ground = mix(one, two, smoothstep(0.95, 0.1, length((p - vec2(0.5, 0.52)) * vec2(size.x / size.y, 1.0)))); float rim = clamp(1.0 - near(p, 9.0), 0.0, 1.0);
    return mix(ground, vec3(0.03, 0.025, 0.05) + luma(c) * 0.07 + two * rim * 0.35, m);`,
    ["#D81E5B", "#FFB03A"],
  ),
];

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
  filter: FilterName;
  on?: FilterOn | undefined;
  /** From 0 (nothing) to 1. */
  amount?: number | undefined;
  /** Seconds: what moves in the filter (tape, aura). */
  time?: number | undefined;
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
