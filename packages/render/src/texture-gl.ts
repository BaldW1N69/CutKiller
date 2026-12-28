/**
 * The film texture (texture.ts) on the graphics card: glow, grain, vignette and bars in a few passes, the
 * picture sent and read back once. The same tables and the same 8-bit steps: within a level of the other.
 */
import { Passes, type Target, type Texture } from "./gl-passes";

export interface Glow {
  strength: number;
  threshold: number;
  /** Working resolution divisor and blur radius at that resolution. */
  scale: number;
  radius: number;
  /** Colour of the glow, or that of the highlights themselves. */
  tint?: readonly [number, number, number];
}

export interface TextureLayers {
  bloom?: Glow | undefined;
  halation?: Glow | undefined;
  /** Grain tiles (one byte per pixel), and the level under the grain at [grain level × 256 + channel level]. */
  tiles: readonly Uint8Array[];
  tileSide: number;
  grain: Uint8Array;
  /** Opacity of the black vignette, one byte per pixel. */
  vignette?: Uint8Array | undefined;
  bar: number;
}

/** Which tile a picture takes, and where it starts in it. */
export interface GrainPlace {
  tile: number;
  x: number;
  y: number;
}

const HEAD = "precision highp float; uniform sampler2D pic, glow; uniform vec2 size;";

/** Highlights of the mean of each cell: `n` × `n` samples, each the mean of four pixels. Blue first. */
const bright = (scale: number, tinted: boolean) => `${HEAD}
uniform float threshold;
void main() {
  vec3 c = vec3(0.0);
  for (int i = 0; i < ${scale / 2}; i++) for (int j = 0; j < ${scale / 2}; j++)
    c += texture2D(pic, (gl_FragCoord.xy - 0.5 + (vec2(float(i), float(j)) + 0.5) / ${(scale / 2).toFixed(1)}) / size).rgb;
  c /= ${((scale / 2) ** 2).toFixed(1)};
  float m = max(0.0, (dot(c, vec3(0.0722, 0.7152, 0.2126)) - threshold) / (1.0 - threshold));
  gl_FragColor = vec4(${tinted ? "vec3(m)" : "m * c"}, 1.0);
}`;

/** Two box blurs of radius r, one after the other: one with triangular weights. */
const blur = (r: number) => `${HEAD}
uniform vec2 along; uniform vec3 gain;
void main() {
  vec3 c = vec3(0.0);
  for (int i = ${-2 * r}; i <= ${2 * r}; i++)
    c += (${(2 * r + 1).toFixed(1)} - abs(float(i))) * texture2D(pic, (gl_FragCoord.xy + float(i) * along) / size).rgb;
  gl_FragColor = vec4(min(vec3(1.0), gain * c / ${((2 * r + 1) ** 2).toFixed(1)}), 1.0);
}`;

/** `screen`: the product of what each leaves to white, in whole levels. */
const SCREEN = `
vec3 lit() {
  vec3 left = 255.0 - floor(255.0 * texture2D(pic, gl_FragCoord.xy / size).rgb + 0.5);
  vec3 g = floor(255.0 * texture2D(glow, gl_FragCoord.xy / size).rgb + 0.002);
  return 255.0 - floor(left * (255.0 - g) / 255.0 + 0.5);
}`;

const screenOnly = `${HEAD}${SCREEN}
void main() { gl_FragColor = vec4(lit() / 255.0, 1.0); }`;

/** Glow, grain, vignette and bars; red first on the way out. */
const finish = (l: TextureLayers) => `${HEAD}${SCREEN}
uniform sampler2D tile, table, vignette; uniform vec2 place;
void main() {
  if (gl_FragCoord.y < ${l.bar.toFixed(1)} || gl_FragCoord.y > size.y - ${l.bar.toFixed(1)}) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec3 c = ${l.halation ? "lit()" : "floor(255.0 * texture2D(pic, gl_FragCoord.xy / size).rgb + 0.5)"};
  ${
    l.tiles.length > 0
      ? `float v = texture2D(tile, (mod(gl_FragCoord.xy - 0.5 + place, ${l.tileSide.toFixed(1)}) + 0.5) / ${l.tileSide.toFixed(1)}).r;
  v = (floor(255.0 * v + 0.5) + 0.5) / 256.0;
  c = floor(255.0 * vec3(texture2D(table, vec2((c.r + 0.5) / 256.0, v)).r, texture2D(table, vec2((c.g + 0.5) / 256.0, v)).r, texture2D(table, vec2((c.b + 0.5) / 256.0, v)).r) + 0.5);`
      : ""
  }
  ${l.vignette ? "c = floor(c * (1.0 - texture2D(vignette, gl_FragCoord.xy / size).r) + 0.5);" : ""}
  gl_FragColor = vec4(c.bgr / 255.0, 1.0);
}`;

export class GlTexture {
  private readonly picture: Texture;
  private readonly tiles: Texture[];
  private readonly table: Texture | undefined;
  private readonly vignette: Texture | undefined;
  private readonly bloomed: Target | undefined;
  private readonly out: Target;
  private readonly small = new Map<Glow, [Target, Target, Target]>();

  private constructor(
    private readonly gl: Passes,
    private readonly layers: TextureLayers,
    width: number,
    height: number,
  ) {
    const { tiles, tileSide, grain, vignette, bloom, halation } = layers;
    this.picture = gl.texture(width, height, { smooth: true });
    this.tiles = tiles.map((data) => gl.texture(tileSide, tileSide, { channels: 1, data }));
    if (tiles.length > 0) this.table = gl.texture(256, 256, { channels: 1, data: grain });
    if (vignette) this.vignette = gl.texture(width, height, { channels: 1, data: vignette });
    for (const glow of [bloom, halation])
      if (glow) {
        const w = Math.max(8, Math.round(width / glow.scale));
        const h = Math.max(8, Math.round(height / glow.scale));
        const between = () => gl.target(w, h, { depth: "float" });
        // The glow itself is in whole levels, like the other's.
        this.small.set(glow, [between(), between(), gl.target(w, h, { smooth: true })]);
      }
    if (bloom) this.bloomed = gl.target(width, height, { smooth: true });
    this.out = gl.target(width, height);
    // Every shader is compiled now: a card that cannot is known before the first picture.
    const black = new Uint8Array(4 * width * height);
    this.paint(black, { tile: 0, x: 0, y: 0 }, black);
  }

  /** Undefined where there is no OpenGL, or not enough of it. */
  static create(width: number, height: number, layers: TextureLayers): GlTexture | undefined {
    return Passes.with((gl) => new GlTexture(gl, layers, width, height));
  }

  /** The blurred highlights of a picture. */
  private glow(pic: Texture, glow: Glow): Texture {
    const { gl } = this;
    const [a, b, out] = this.small.get(glow) as [Target, Target, Target];
    const { threshold, scale, radius, strength, tint } = glow;
    gl.draw(bright(scale, tint !== undefined), a, { pic }, { threshold });
    gl.draw(blur(radius), b, { pic: a }, { along: [1, 0], gain: [1, 1, 1] });
    // Blue first, like the picture.
    const gain = [...(tint ?? [1, 1, 1])].reverse().map((t) => t * strength);
    gl.draw(blur(radius), out, { pic: b }, { along: [0, 1], gain });
    return out;
  }

  /** The picture (Cairo's BGRA, rows top first) under its texture, written in `into` as RGBA. */
  paint(picture: Uint8Array, place: GrainPlace, into: Uint8Array): void {
    const { gl, layers } = this;
    gl.fill(this.picture, picture);
    let pic: Texture = this.picture;
    if (layers.bloom && this.bloomed) {
      gl.draw(screenOnly, this.bloomed, { pic, glow: this.glow(pic, layers.bloom) });
      pic = this.bloomed;
    }
    const glow = layers.halation && this.glow(pic, layers.halation);
    const maps = { pic, glow, tile: this.tiles[place.tile], table: this.table, vignette: this.vignette };
    gl.draw(finish(layers), this.out, maps, { place: [place.x, place.y] });
    gl.read(this.out, into);
  }

  dispose(): void {
    this.gl.dispose();
  }
}
