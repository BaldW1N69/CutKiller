/** Pictures drawn from pictures on the graphics card: textures, targets, and one shader over each. */
import { CardError } from "./encoder";
import { type Gl, openGl } from "./gl";

const VERTEX = "attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }";

export interface Texture {
  id: object;
  w: number;
  h: number;
}
export interface Target extends Texture {
  frame: object;
}
/** Bytes, or floats: these are for what lies between two passes, and for tables. */
export type Depth = "byte" | "float";

type Calls = Gl & Record<string, (...a: unknown[]) => unknown>;

export class Passes {
  private readonly programs = new Map<string, object>();
  private readonly gl: Calls;

  private constructor(gl: Gl) {
    this.gl = gl as Calls;
    const square = new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]);
    gl.bindBuffer(gl.ARRAY_BUFFER as number, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER as number, square, gl.STATIC_DRAW as number);
    this.gl.pixelStorei?.(gl.UNPACK_ALIGNMENT, 1);
    if (!gl.getExtension("OES_texture_float") || !gl.getExtension("OES_texture_float_linear"))
      throw new CardError("la carte graphique ne calcule pas en flottant");
    gl.getExtension("WEBGL_color_buffer_float");
  }

  /** What `make` builds with a context of its own; undefined where there is none, or not enough of one. */
  static with<T>(make: (passes: Passes) => T): T | undefined {
    const gl = openGl(1, 1);
    if (!gl) return undefined;
    try {
      return make(new Passes(gl));
    } catch (e) {
      console.error(`⚠ [gl] ${(e as Error).message}`);
      gl.getExtension("STACKGL_destroy_context")?.destroy();
      return undefined;
    }
  }

  /** `channels`: 1 (red alone is read) or 4. `smooth`: read between two pixels, the mean of both. */
  texture(
    w: number,
    h: number,
    o: { channels?: 1 | 4; depth?: Depth; smooth?: boolean; data?: Uint8Array | Float32Array } = {},
  ): Texture {
    const { gl } = this;
    const id = gl.createTexture();
    const kind = gl.TEXTURE_2D as unknown as number;
    gl.bindTexture(kind, id);
    const filter = (o.smooth ? gl.LINEAR : gl.NEAREST) as unknown as number;
    const edge = gl.CLAMP_TO_EDGE as unknown as number;
    for (const k of ["TEXTURE_MIN_FILTER", "TEXTURE_MAG_FILTER"])
      gl.texParameteri(kind, gl[k] as unknown as number, filter);
    for (const k of ["TEXTURE_WRAP_S", "TEXTURE_WRAP_T"])
      gl.texParameteri(kind, gl[k] as unknown as number, edge);
    const format = o.channels === 1 ? gl.LUMINANCE : gl.RGBA;
    const type = o.depth === "float" ? gl.FLOAT : gl.UNSIGNED_BYTE;
    gl.texImage2D(kind, 0, format, w, h, 0, format, type, o.data ?? null);
    return { id, w, h };
  }

  /** Puts a picture of four bytes per pixel in a texture. */
  fill({ id, w, h }: Texture, data: Uint8Array): void {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 as unknown as number);
    gl.bindTexture(gl.TEXTURE_2D as unknown as number, id);
    gl.texSubImage2D?.(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data);
  }

  target(w: number, h: number, o: { depth?: Depth; smooth?: boolean } = {}): Target {
    const { gl } = this;
    const texture = this.texture(w, h, o);
    const frame = gl.createFramebuffer?.() as object;
    gl.bindFramebuffer?.(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D?.(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture.id, 0);
    if (gl.checkFramebufferStatus?.(gl.FRAMEBUFFER) !== (gl.FRAMEBUFFER_COMPLETE as unknown))
      throw new CardError("la carte graphique refuse de dessiner dans une image");
    return { ...texture, frame };
  }

  private program(source: string): object {
    const known = this.programs.get(source);
    if (known) return known;
    const { gl } = this;
    const program = gl.createProgram();
    for (const [type, src] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, source],
    ] as unknown as [number, string][]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS as unknown as number))
        throw new CardError(gl.getShaderInfoLog(s));
      gl.attachShader(program, s);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS as unknown as number))
      throw new CardError(gl.getProgramInfoLog(program));
    this.programs.set(source, program);
    return program;
  }

  /** One fragment shader over the whole of `to`; `size` is that of `to`, for the shaders that ask. */
  draw(
    source: string,
    to: Target,
    textures: Record<string, Texture | undefined>,
    values: Record<string, number | readonly number[]> = {},
  ): void {
    const { gl } = this;
    const program = this.program(source);
    gl.useProgram(program);
    gl.bindFramebuffer?.(gl.FRAMEBUFFER, to.frame);
    gl.viewport(0, 0, to.w, to.h);
    const at = gl.getAttribLocation(program, "p");
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT as unknown as number, false, 0, 0);
    let unit = 0;
    for (const [name, texture] of Object.entries(textures)) {
      if (!texture) continue;
      gl.activeTexture((gl.TEXTURE0 as unknown as number) + unit);
      gl.bindTexture(gl.TEXTURE_2D as unknown as number, texture.id);
      gl.uniform1i(gl.getUniformLocation(program, name), unit++);
    }
    for (const [name, v] of Object.entries({ size: [to.w, to.h], ...values })) {
      const u = gl.getUniformLocation(program, name);
      if (typeof v === "number") gl.uniform1f(u, v);
      else if (v.length === 2) gl.uniform2fv(u, [...v]);
      else gl.uniform3fv(u, [...v]);
    }
    gl.drawArrays(gl.TRIANGLES as unknown as number, 0, 6);
  }

  /** The bytes of a target, first row first. */
  read(from: Target, into: Uint8Array): void {
    const { gl } = this;
    gl.bindFramebuffer?.(gl.FRAMEBUFFER, from.frame);
    const [rgba, byte] = [gl.RGBA, gl.UNSIGNED_BYTE] as unknown as [number, number];
    gl.readPixels(0, 0, from.w, from.h, rgba, byte, into);
    // Its memory full, or its driver restarted: what was read is black, or anything.
    const error = gl.getError?.();
    if (error) throw new CardError(`la carte graphique s'est arrêtée (${error})`);
  }

  free(...textures: (Texture | Target)[]): void {
    for (const t of textures) {
      if ("frame" in t) this.gl.deleteFramebuffer?.(t.frame);
      this.gl.deleteTexture?.(t.id);
    }
  }

  dispose(): void {
    this.gl.getExtension("STACKGL_destroy_context")?.destroy();
  }
}
