import { createRequire } from "node:module";
import type { GlShader } from "@cutkiller/style";

type Uniform = number | boolean | number[];

/** The few WebGL 1 calls used here (headless-gl implements the whole API). */
export interface Gl {
  [k: string]: unknown;
  createShader(type: number): object;
  shaderSource(s: object, src: string): void;
  compileShader(s: object): void;
  getShaderParameter(s: object, p: number): boolean;
  getShaderInfoLog(s: object): string;
  createProgram(): object;
  attachShader(p: object, s: object): void;
  linkProgram(p: object): void;
  getProgramParameter(p: object, k: number): boolean;
  getProgramInfoLog(p: object): string;
  useProgram(p: object): void;
  createBuffer(): object;
  bindBuffer(t: number, b: object): void;
  bufferData(t: number, d: Float32Array, u: number): void;
  getAttribLocation(p: object, n: string): number;
  enableVertexAttribArray(i: number): void;
  vertexAttribPointer(i: number, n: number, t: number, norm: boolean, stride: number, off: number): void;
  createTexture(): object;
  bindTexture(t: number, tex: object): void;
  activeTexture(u: number): void;
  texParameteri(t: number, k: number, v: number): void;
  texImage2D(...args: unknown[]): void;
  getUniformLocation(p: object, n: string): object | null;
  uniform1f(l: object | null, v: number): void;
  uniform1i(l: object | null, v: number): void;
  uniform2fv(l: object | null, v: number[]): void;
  uniform3fv(l: object | null, v: number[]): void;
  uniform4fv(l: object | null, v: number[]): void;
  uniform2iv(l: object | null, v: number[]): void;
  viewport(x: number, y: number, w: number, h: number): void;
  drawArrays(m: number, first: number, count: number): void;
  readPixels(x: number, y: number, w: number, h: number, f: number, t: number, out: Uint8Array): void;
  getExtension(n: string): { destroy(): void } | null;
}

const VERTEX = `attribute vec2 p; varying vec2 _uv;
void main() { _uv = 0.5 * (p + 1.0); gl_Position = vec4(p, 0.0, 1.0); }`;

/**
 * Fragment shader around a gl-transitions body. The frames arrive as Cairo's BGRA
 * rows, top first; gl-transitions expects RGBA with uv.y pointing up: both are
 * converted here (swizzle, vertical flip), and the result comes back as RGBA rows,
 * top first, as canvas ImageData expects.
 */
export function fragmentSource(glsl: string): string {
  // GLSL ES 1.0 sources are ASCII: a multi-byte character (an em dash in a comment)
  // made a shader fail to compile on some drivers.
  const ascii = glsl.replace(/[^\t\n\r -~]/g, "-");
  return `precision highp float;
varying vec2 _uv;
uniform sampler2D from, to;
uniform float progress, ratio;
vec4 getFromColor(vec2 uv) { return texture2D(from, vec2(uv.x, 1.0 - uv.y)).bgra; }
vec4 getToColor(vec2 uv) { return texture2D(to, vec2(uv.x, 1.0 - uv.y)).bgra; }
${ascii}
void main() { gl_FragColor = transition(vec2(_uv.x, 1.0 - _uv.y)); }`;
}

type CreateGl = (w: number, h: number, opts: Record<string, unknown>) => Gl | null;

let loader: CreateGl | null | undefined;
let loadError = "";

function createGl(): CreateGl | null {
  if (loader !== undefined) return loader;
  try {
    loader = createRequire(import.meta.url)("gl") as CreateGl;
  } catch (e) {
    loader = null;
    loadError = `module « gl » absent (${(e as Error).message.split("\n")[0]})`;
  }
  return loader;
}

/** A WebGL 1 context off screen of this size, or undefined where there is none. */
export function openGl(width: number, height: number): Gl | undefined {
  return (
    createGl()?.(width, height, { preserveDrawingBuffer: true, antialias: false, alpha: true }) ?? undefined
  );
}

/** Why shader transitions cannot run here, or undefined when they can. */
export function glUnavailableReason(): string | undefined {
  const create = createGl();
  if (!create) return loadError;
  const probe = create(2, 2, {});
  if (!probe) {
    return process.platform === "linux"
      ? "aucun contexte OpenGL (Linux sans écran : lancer sous `xvfb-run -a`)"
      : "aucun contexte OpenGL (pilote graphique ?)";
  }
  probe.getExtension("STACKGL_destroy_context")?.destroy();
  return undefined;
}

/**
 * Mixes two frames with a gl-transitions shader, off screen. One context per
 * render; programs are compiled once per shader.
 */
export class ShaderMixer {
  private readonly gl: Gl;
  private readonly programs = new Map<string, { program: object; types: Record<string, string> }>();
  private readonly textures: [object, object];
  private readonly out: Uint8Array;

  private constructor(
    gl: Gl,
    private readonly width: number,
    private readonly height: number,
    private readonly catalog: ReadonlyMap<string, GlShader>,
  ) {
    this.gl = gl;
    this.out = new Uint8Array(width * height * 4);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER as number, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER as number,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW as number,
    );
    this.textures = [this.texture(), this.texture()];
    gl.viewport(0, 0, width, height);
  }

  /** A mixer, or the reason it cannot be made (no `gl` module, no OpenGL context). */
  static create(
    width: number,
    height: number,
    catalog: readonly GlShader[],
  ): { mixer: ShaderMixer } | { error: string } {
    const create = createGl();
    if (!create) return { error: loadError };
    const gl = create(width, height, { preserveDrawingBuffer: true, antialias: false, alpha: true });
    if (!gl) return { error: glUnavailableReason() ?? "aucun contexte OpenGL" };
    return { mixer: new ShaderMixer(gl, width, height, new Map(catalog.map((s) => [s.name, s]))) };
  }

  private texture(): object {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D as number, t);
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D as number, k as number, v as number);
    return t;
  }

  private compile(type: number, src: string, name: string): object {
    const gl = this.gl;
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS as number))
      throw new Error(`shader ${name} : ${gl.getShaderInfoLog(s)}`);
    return s;
  }

  private program(name: string): { program: object; types: Record<string, string> } {
    const cached = this.programs.get(name);
    if (cached) return cached;
    const shader = this.catalog.get(name);
    if (!shader) throw new Error(`transition GL inconnue : ${name}`);
    const gl = this.gl;
    const program = gl.createProgram();
    gl.attachShader(program, this.compile(gl.VERTEX_SHADER as number, VERTEX, name));
    gl.attachShader(program, this.compile(gl.FRAGMENT_SHADER as number, fragmentSource(shader.glsl), name));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS as number))
      throw new Error(`shader ${name} : ${gl.getProgramInfoLog(program)}`);
    const entry = { program, types: { ...shader.paramsTypes } };
    this.programs.set(name, entry);
    return entry;
  }

  private setUniform(program: object, name: string, type: string, value: Uniform): void {
    const gl = this.gl;
    const at = gl.getUniformLocation(program, name);
    if (at === null) return;
    const list = Array.isArray(value) ? value : [Number(value)];
    switch (type) {
      case "float":
        gl.uniform1f(at, list[0] ?? 0);
        break;
      case "int":
      case "bool":
        gl.uniform1i(at, Math.round(list[0] ?? 0));
        break;
      case "vec2":
        gl.uniform2fv(at, list);
        break;
      case "vec3":
        gl.uniform3fv(at, list);
        break;
      case "vec4":
        gl.uniform4fv(at, list);
        break;
      case "ivec2":
        gl.uniform2iv(at, list.map(Math.round));
        break;
      default:
        throw new Error(`uniform ${name} : type ${type} non pris en charge`);
    }
  }

  /**
   * The mix of `from` and `to` (Cairo BGRA, rows top first, width × height) at
   * `progress`, written into `into` as RGBA (ImageData layout). Defaults for missing uniforms come from the catalog.
   */
  mix(
    shader: string,
    from: Uint8Array,
    to: Uint8Array,
    progress: number,
    uniforms: Record<string, Uniform>,
    into: Uint8Array,
  ): void {
    const gl = this.gl;
    const { program, types } = this.program(shader);
    gl.useProgram(program);
    const at = gl.getAttribLocation(program, "p");
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT as number, false, 0, 0);
    const defaults = this.catalog.get(shader)?.defaultParams ?? {};
    const inputs = [
      ["from", from],
      ["to", to],
    ] as const;
    for (const [i, [name, pixels]] of inputs.entries()) {
      gl.activeTexture((gl.TEXTURE0 as number) + i);
      gl.bindTexture(gl.TEXTURE_2D as number, this.textures[i] as object);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.width, this.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      gl.uniform1i(gl.getUniformLocation(program, name), i);
    }
    gl.uniform1f(gl.getUniformLocation(program, "progress"), progress);
    gl.uniform1f(gl.getUniformLocation(program, "ratio"), this.width / this.height);
    for (const [name, type] of Object.entries(types)) {
      const value = uniforms[name] ?? defaults[name];
      if (value !== undefined) this.setUniform(program, name, type, value);
    }
    gl.drawArrays(gl.TRIANGLES as number, 0, 6);
    gl.readPixels(0, 0, this.width, this.height, gl.RGBA as number, gl.UNSIGNED_BYTE as number, this.out);
    into.set(this.out);
    // Frames are opaque: some shaders leave alpha below 1 where nothing is drawn.
    for (let i = 3; i < into.length; i += 4) into[i] = 255;
  }

  dispose(): void {
    this.gl.getExtension("STACKGL_destroy_context")?.destroy();
  }
}
