/**
 * What is drawn in three dimensions: Three.js on the headless OpenGL of the shader transitions.
 * One unit of its world is one pixel of the frame, and what stands at z = 0 is seen at its size.
 */
import { readFileSync } from "node:fs";
import { fontPath } from "@cutkiller/captions";
import type { FontRef } from "@cutkiller/core";
import { type Canvas, type CanvasRenderingContext2D, createCanvas } from "canvas";
import type * as Three from "three";
import { type Gl, openGl } from "./gl";
import { clamp01, ease } from "./motion/kit";
import { type Thing, type ThingKind, thing } from "./objects";

type Lib = typeof Three;

/** Opening of the lens (degrees, upwards): long enough for faces and letters to keep their shape. */
const LENS = 32;
/** Everything is drawn this many times larger, then reduced: the edges come out smooth. */
const FINER = 2;
/** Longest side of what is drawn at once (px). */
const LONGEST = 4096;

/** A part of the frame (px). */
export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A letter, where it is written: its left edge on the baseline (px). */
export interface Placed {
  text: string;
  x: number;
  /** When it comes in (s). */
  at: number;
}
/** Words in space, their letters apart. */
export interface Word {
  letters: { object: Three.Group; at: number }[];
  group: Three.Group;
  scene: Three.Scene;
  /** What it may be seen over. */
  area: Area;
  px: number;
}

/** Outline of a glyph, in units of its font. */
interface Command {
  type: "M" | "L" | "Q" | "C" | "Z";
  x: number;
  y: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
interface Outlines {
  unitsPerEm: number;
  stringToGlyphs(text: string): { index: number; path: { commands: Command[] } }[];
}

/** Letters this thick, of their size: solid ones, and those the view moves around. */
const THICK = { volume: 0.17, camera: 0.035 };
/** A thick letter turns into place over this long (s). */
export const TURN_S = 0.75;
const RISE_S = 0.6;
/** What a letter has turned by when it comes in (radians). */
const TURNED = -2.2;
/** How the whole word turns while it is on: from, to (radians). */
const SWING = { volume: [-0.3, 0.16], camera: [0.36, -0.36] } as const;

/** A move that goes a little too far, then settles. */
export function settle(p: number): number {
  const x = clamp01(p) - 1;
  return 1 + 2.4 * x ** 3 + 1.4 * x ** 2;
}

/** A screen of a scene: where it stands (px), and how large its picture is. */
export interface Panel {
  box: Area;
  /** Behind what it is (px): less than 0, further away. */
  z: number;
  /** Side it comes from, and turns away from: -1, the left. */
  side: -1 | 1;
  /** When it comes in (s). */
  at: number;
}
export interface Screens {
  scene: Three.Scene;
  root: Three.Group;
  panels: (Panel & {
    group: Three.Group;
    map: Three.DataTexture;
    /** The picture it was given last. */
    shown?: Uint8Array;
    /** Size its picture is to be given in (px). */
    size: { w: number; h: number };
    face: Three.ShaderMaterial;
  })[];
}

/** A screen slides in over this long (s), each a little after the one before. */
export const SLIDE_S = 0.9;
export const SLIDE_STEP_S = 0.14;
/** How much a screen faces the person rather than the camera (radians), and its thickness (of its height). */
const FACING = 0.36;
const SLAB = 0.045;
/** Rounded corners and rim, of the shorter side of a screen. */
const CORNER = 0.11;
const RIM = 0.018;

const PLAIN_VERTEX =
  "varying vec2 at; void main() { at = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }";
const ROUNDED =
  "varying vec2 at; uniform vec2 size; uniform float corner; float edge() { vec2 d = abs(at) - size / 2.0 + corner; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - corner; }";

/** A thing grows into place over this long (s), turning as it comes. */
export const GROW_S = 0.9;
/** One thing in space, ready to be drawn. */
export interface Set3D extends Thing {
  scene: Three.Scene;
  root: Three.Group;
  outer: Three.Group;
}

/** How far a screen has come in (0 → 1) `s` seconds after its turn. */
export const slideIn = (s: number): number => 1 - (1 - clamp01(s / SLIDE_S)) ** 4;

export class Space {
  private readonly fonts = new Map<string, Outlines>();
  readonly finer: number;
  private canvas: Canvas | undefined;
  private pixels = new Uint8Array(0);

  private constructor(
    readonly T: Lib,
    private readonly parse: (font: ArrayBuffer) => Outlines,
    private readonly gl: Gl,
    private readonly renderer: Three.WebGLRenderer,
    private readonly W: number,
    private readonly H: number,
  ) {
    this.finer = Math.min(FINER, LONGEST / Math.max(W, H));
  }

  /** Undefined where there is no OpenGL: what would be drawn here stays flat. */
  static async open(W: number, H: number): Promise<Space | undefined> {
    const finer = Math.min(FINER, LONGEST / Math.max(W, H));
    const [width, height] = [Math.ceil(W * finer), Math.ceil(H * finer)];
    const gl = openGl(width, height);
    if (!gl) return undefined;
    const T = await import("three");
    const { default: opentype } = await import("three/examples/jsm/libs/opentype.module.js");
    const canvas = { width, height, style: {}, addEventListener() {}, removeEventListener() {} };
    const renderer = new T.WebGLRenderer({
      canvas: canvas as never,
      context: gl as never,
      alpha: true,
    });
    renderer.setClearColor(0, 0);
    return new Space(T, (b) => opentype.parse(b) as Outlines, gl, renderer, W, H);
  }

  /**
   * Light from above on the left, as in a studio: a face turned to the camera keeps its own colour.
   * What comes back from below is in the colour of the object: its sides go deeper, not grey.
   */
  private lit(colour: string): Three.Scene {
    const { T } = this;
    const scene = new T.Scene();
    const from = (colour: number | string, power: number, x: number, y: number, z: number) => {
      const light = new T.DirectionalLight(colour, power);
      light.position.set(x, y, z);
      scene.add(light);
    };
    scene.add(new T.HemisphereLight(0xffffff, colour, 1.2));
    from(0xffffff, 2.9, -0.45, 0.7, 0.9);
    from(colour, 0.9, 0.9, -0.1, 0.5);
    return scene;
  }

  private outlines(font: FontRef): Outlines {
    const path = fontPath(font.file);
    let known = this.fonts.get(path);
    if (!known) {
      const file = readFileSync(path);
      known = this.parse(
        file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer,
      );
      this.fonts.set(path, known);
    }
    return known;
  }

  /** The shapes of a letter 1 px high in its font, or undefined when it does not have it. */
  shapes(font: FontRef, text: string): Three.Shape[] | undefined {
    const { T } = this;
    const file = this.outlines(font);
    const path = new T.ShapePath();
    const k = 1 / file.unitsPerEm;
    const glyphs = file.stringToGlyphs(text);
    // Accents laid on their letter come as one glyph in all these fonts.
    const [glyph] = glyphs;
    if (glyphs.length !== 1 || !glyph || glyph.index === 0) return undefined;
    for (const c of glyph.path.commands) {
      if (c.type === "M") path.moveTo(c.x * k, c.y * k);
      else if (c.type === "L") path.lineTo(c.x * k, c.y * k);
      else if (c.type === "Q") path.quadraticCurveTo(c.x1 * k, c.y1 * k, c.x * k, c.y * k);
      else if (c.type === "C") path.bezierCurveTo(c.x1 * k, c.y1 * k, c.x2 * k, c.y2 * k, c.x * k, c.y * k);
    }
    return path.toShapes(false);
  }

  /** Words in this font, ready to be drawn; undefined when one of their letters is missing from it. */
  word(
    letters: readonly Placed[],
    o: { font: FontRef; px: number; baseline: number; box: Area; fill: string; as: "volume" | "camera" },
  ): Word | undefined {
    const { T, W, H } = this;
    const { px, box } = o;
    const scene = this.lit(o.fill);
    const group = new T.Group();
    const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
    group.position.set(cx - W / 2, H / 2 - cy, 0);
    const solid = o.as === "volume";
    const bevel = solid ? 0.016 : 0.004;
    const thick = THICK[o.as];
    const made: Word["letters"] = [];
    for (const l of letters) {
      const shapes = this.shapes(o.font, l.text);
      if (!shapes) return undefined;
      if (shapes.length === 0) continue;
      const geometry = new T.ExtrudeGeometry(shapes, {
        depth: thick,
        curveSegments: 14,
        bevelEnabled: true,
        bevelThickness: bevel * 1.6,
        bevelSize: bevel,
        bevelOffset: -bevel / 2,
        bevelSegments: solid ? 5 : 1,
      });
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox as Three.Box3;
      const mid = [(min.x + max.x) / 2, (min.y + max.y) / 2] as const;
      geometry.translate(-mid[0], -mid[1], -thick / 2);
      const material = new T.MeshPhysicalMaterial({
        color: o.fill,
        roughness: 0.5,
        clearcoat: solid ? 0.25 : 0,
        clearcoatRoughness: 0.4,
        transparent: !solid,
      });
      const object = new T.Group();
      object.add(new T.Mesh(geometry, material));
      object.scale.setScalar(px);
      object.position.set(l.x + mid[0] * px - cx, cy - o.baseline + mid[1] * px, 0);
      object.userData = { x: object.position.x, y: object.position.y };
      group.add(object);
      made.push({ object, at: l.at });
    }
    scene.add(group);
    const air = 0.45 * px;
    const [x, y] = [Math.max(0, box.x - air), Math.max(0, box.y - air)];
    const area = {
      x: Math.floor(x),
      y: Math.floor(y),
      w: Math.ceil(Math.min(W, box.x + box.w + air)) - Math.floor(x),
      h: Math.ceil(Math.min(H, box.y + box.h + air)) - Math.floor(y),
    };
    return { letters: made, group, scene, area, px };
  }

  /** Draws words `s` seconds after they started, `turn` (0 → 1) of the way through. */
  drawWord(
    ctx: CanvasRenderingContext2D,
    word: Word,
    as: "volume" | "camera",
    s: number,
    turn: number,
    o: { alpha: number; grow: number },
  ): void {
    for (const { object, at } of word.letters) {
      const [mesh] = object.children as Three.Mesh<Three.BufferGeometry, Three.MeshPhysicalMaterial>[];
      const { x, y } = object.userData as { x: number; y: number };
      object.visible = s > at;
      if (!object.visible || !mesh) continue;
      if (as === "volume") {
        const p = settle((s - at) / TURN_S);
        object.rotation.set(0.6 * (1 - p), TURNED * (1 - p), 0);
        object.position.set(x, y, -1.4 * word.px * (1 - p));
        // Out of nothing: seen through, it would show its other sides.
        object.scale.setScalar(word.px * ease("ease-out-cubic", (s - at) / 0.2));
      } else {
        const p = ease("ease-out-expo", (s - at) / RISE_S);
        object.rotation.set(1.1 * (1 - p), 0, 0);
        object.position.set(x, y - 0.6 * word.px * (1 - p), 0);
        mesh.material.opacity = clamp01((s - at) / 0.12);
      }
    }
    const [from, to] = SWING[as];
    word.group.rotation.set(as === "volume" ? -0.05 : 0, from + (to - from) * turn, 0);
    word.group.scale.setScalar(o.grow);
    this.lay(ctx, word.scene, word.area, o.alpha);
  }

  /** Screens ready to be given their pictures; those behind the person and those in front are two scenes. */
  screens(panels: readonly Panel[]): Screens {
    const { T, W, H } = this;
    const scene = this.lit("#C9D6E2");
    const root = new T.Group();
    scene.add(root);
    const away = H / 2 / Math.tan((LENS * Math.PI) / 360);
    const made = panels.map((p) => {
      // Seen from here it has the size of its box, wherever it is.
      const k = (away - p.z) / away;
      const [w, h] = [p.box.w * k, p.box.h * k];
      const small = Math.min(w, h);
      const corner = CORNER * small;
      const thick = SLAB * small;
      const size = {
        w: 2 * Math.round((p.box.w * this.finer) / 2),
        h: 2 * Math.round((p.box.h * this.finer) / 2),
      };
      const map = new T.DataTexture(new Uint8Array(4 * size.w * size.h), size.w, size.h, T.RGBAFormat);
      map.minFilter = T.LinearFilter;
      map.magFilter = T.LinearFilter;
      const shape = new T.Shape();
      const [x, y] = [w / 2, h / 2];
      shape.moveTo(-x + corner, -y);
      shape.lineTo(x - corner, -y).quadraticCurveTo(x, -y, x, -y + corner);
      shape.lineTo(x, y - corner).quadraticCurveTo(x, y, x - corner, y);
      shape.lineTo(-x + corner, y).quadraticCurveTo(-x, y, -x, y - corner);
      shape.lineTo(-x, -y + corner).quadraticCurveTo(-x, -y, -x + corner, -y);
      const slab = new T.ExtrudeGeometry(shape, {
        depth: thick,
        curveSegments: 10,
        bevelThickness: thick * 0.3,
        bevelSize: thick * 0.3,
        bevelSegments: 4,
      });
      slab.translate(0, 0, -thick * 1.3);
      const body = new T.Mesh(slab, new T.MeshPhysicalMaterial({ color: "#EDF2F6", roughness: 0.45 }));
      const uniforms = {
        size: { value: new T.Vector2(w, h) },
        corner: { value: corner },
        rim: { value: RIM * small },
        map: { value: map },
        near: { value: 1 },
      };
      const face = new T.ShaderMaterial({
        uniforms,
        transparent: true,
        vertexShader: PLAIN_VERTEX,
        // Rows come from the top.
        fragmentShader: `${ROUNDED} uniform sampler2D map; uniform float rim; uniform float near; void main() { float e = edge() + rim; vec2 uv = at / size / near; gl_FragColor = vec4(texture2D(map, vec2(uv.x + 0.5, 0.5 - uv.y)).rgb, 1.0 - smoothstep(-0.75, 0.75, e)); }`,
      });
      const front = new T.Mesh(new T.PlaneGeometry(w, h), face);
      front.position.z = 0.5;
      // Its shadow on what is behind, soft and a little lower.
      const spread = 0.28 * small;
      const under = new T.Mesh(
        new T.PlaneGeometry(w + 2 * spread, h + 2 * spread),
        new T.ShaderMaterial({
          uniforms: { ...uniforms, spread: { value: spread } },
          transparent: true,
          depthWrite: false,
          vertexShader: PLAIN_VERTEX,
          fragmentShader: `${ROUNDED} uniform float spread; void main() { float a = 1.0 - smoothstep(-0.6 * spread, spread, edge()); gl_FragColor = vec4(0.0, 0.01, 0.03, 0.42 * a * a); }`,
        }),
      );
      under.position.set(0, -0.09 * small, -2 * thick);
      const group = new T.Group();
      group.add(under, body, front);
      group.position.set((p.box.x + p.box.w / 2 - W / 2) * k, (H / 2 - p.box.y - p.box.h / 2) * k, p.z);
      group.userData = { x: group.position.x, y: group.position.y };
      root.add(group);
      return { ...p, group, map, size, face };
    });
    return { scene, root, panels: made };
  }

  /** Draws screens `s` seconds after they started, `turn` (0 → 1) of the way through, `out` (0 → 1) on their way out. */
  drawScreens(
    ctx: CanvasRenderingContext2D,
    screens: Screens,
    s: number,
    turn: number,
    out: number,
    pictures: readonly (Uint8Array | undefined)[],
  ): void {
    const { W, H } = this;
    for (const [i, p] of screens.panels.entries()) {
      const { x, y } = p.group.userData as { x: number; y: number };
      const late = 1 - slideIn(s - p.at);
      const gone = ease("ease-in-cubic", out);
      const picture = pictures[i];
      p.group.visible = s >= p.at && !!picture;
      if (!picture) continue;
      if (p.shown !== picture) {
        p.shown = picture;
        p.map.image = { data: picture as never, width: p.size.w, height: p.size.h };
        p.map.needsUpdate = true;
      }
      (p.face.uniforms.near as { value: number }).value = 1 + 0.05 * turn;
      // Each floats a little, in its own time.
      const [a, b, c] = [1.5, 1.1, 0.8].map((v, k) => Math.sin(s * v + i * (2 - 0.4 * k)));
      const off = late + gone;
      p.group.position.set(x + p.side * W * 0.95 * off, y + 0.004 * H * (a as number), p.z);
      p.group.rotation.set(
        0.03 * (b as number),
        -p.side * (FACING + 0.03 * (a as number)) + p.side * 1.1 * late,
        0.018 * (c as number),
      );
    }
    // The view goes from one side to the other.
    screens.root.rotation.y = 0.07 - 0.14 * turn;
    const area = this.taken(
      screens.root,
      screens.panels.map((p) => p.group),
    );
    if (area) this.lay(ctx, screens.scene, area);
  }

  /** One thing as large as its box, in the colour of the edit. */
  thing(kind: ThingKind, box: Area, o: { tint: string; sign: string; font: FontRef }): Set3D {
    const { T, W, H } = this;
    const made = thing(kind, o.sign, { T, tint: o.tint, sign: (text) => this.shapes(o.font, text) });
    const scene = this.lit(made.glow);
    const [root, outer] = [new T.Group(), new T.Group()];
    outer.add(made.group);
    root.add(outer);
    scene.add(root);
    root.position.set(box.x + box.w / 2 - W / 2, H / 2 - box.y - box.h / 2, 0);
    root.userData = { size: Math.min(box.w, box.h) / 2 };
    return { ...made, scene, root, outer };
  }

  /** Draws it `s` seconds after it came in, `out` gone (0 → 1). */
  drawThing(ctx: CanvasRenderingContext2D, set: Set3D, s: number, out: number): void {
    const grown = settle(s / GROW_S) * (1 - ease("ease-in-cubic", out));
    if (s <= 0 || grown <= 0.01) return;
    set.live(s);
    set.root.scale.setScalar((set.root.userData as { size: number }).size * grown);
    set.outer.rotation.y = -1.8 * (1 - ease("ease-out-cubic", clamp01(s / (1.2 * GROW_S)))) + 0.6 * out;
    const area = this.taken(set.root, [set.outer]);
    if (area) this.lay(ctx, set.scene, area);
  }

  /** The part of the frame things take, their shadows with them: reading the whole of it back is slow. */
  taken(root: Three.Group, groups: readonly Three.Group[]): Area | undefined {
    const { T, W, H } = this;
    root.updateMatrixWorld(true);
    const lens = this.lens();
    lens.updateMatrixWorld(true);
    const [xs, ys]: [number[], number[]] = [[], []];
    for (const group of groups) {
      if (!group.visible) continue;
      const { min, max } = new T.Box3().setFromObject(group);
      for (let k = 0; k < 8; k++) {
        const at = new T.Vector3(k & 1 ? max.x : min.x, k & 2 ? max.y : min.y, k & 4 ? max.z : min.z);
        at.project(lens);
        xs.push(((at.x + 1) / 2) * W);
        ys.push(((1 - at.y) / 2) * H);
      }
    }
    const x = Math.max(0, Math.floor(Math.min(...xs)) - 2);
    const y = Math.max(0, Math.floor(Math.min(...ys)) - 2);
    const w = Math.min(W, Math.ceil(Math.max(...xs)) + 2) - x;
    const h = Math.min(H, Math.ceil(Math.max(...ys)) + 2) - y;
    return w > 0 && h > 0 ? { x, y, w, h } : undefined;
  }

  /** What the scenes are seen through: at z = 0, a unit is a pixel. */
  private lens(): Three.PerspectiveCamera {
    const { T, W, H } = this;
    const away = H / 2 / Math.tan((LENS * Math.PI) / 360);
    const lens = new T.PerspectiveCamera(LENS, W / H, away / 20, away * 4);
    lens.position.z = away;
    return lens;
  }

  /** Draws a scene over a part of the frame. */
  lay(ctx: CanvasRenderingContext2D, scene: Three.Scene, area: Area, alpha = 1): void {
    const picture = this.picture(scene, area);
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.drawImage(picture, area.x, area.y, area.w, area.h);
    ctx.restore();
  }

  /** A scene as it is seen in a part of the frame, until the next one is asked for. */
  picture(scene: Three.Scene, area: Area, tone: Three.ToneMapping = this.T.NoToneMapping): Canvas {
    const { W, H, finer, gl, renderer } = this;
    renderer.toneMapping = tone;
    const [w, h] = [Math.round(area.w * finer), Math.round(area.h * finer)];
    const lens = this.lens();
    lens.setViewOffset(W, H, area.x, area.y, area.w, area.h);
    renderer.setViewport(0, 0, w, h);
    renderer.setScissor(0, 0, w, h);
    renderer.setScissorTest(true);
    renderer.render(scene, lens);
    if (this.canvas?.width !== w || this.canvas.height !== h) {
      this.canvas = createCanvas(w, h);
      this.pixels = new Uint8Array(w * h * 4);
    }
    gl.readPixels(0, 0, w, h, gl.RGBA as number, gl.UNSIGNED_BYTE as number, this.pixels);
    const to = this.canvas.getContext("2d");
    const image = to.createImageData(w, h);
    // Its colours come multiplied by what is seen of them; rows from the bottom.
    for (let y = 0; y < h; y++)
      image.data.set(this.pixels.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    for (let i = 3; i < image.data.length; i += 4) {
      const a = image.data[i] as number;
      if (a > 0 && a < 255)
        for (let k = i - 3; k < i; k++) image.data[k] = ((image.data[k] as number) * 255) / a;
    }
    to.putImageData(image, 0, 0);
    return this.canvas;
  }

  dispose(): void {
    // Its own way of closing asks the window of a browser to stop: the context goes, and all with it.
    this.gl.getExtension("STACKGL_destroy_context")?.destroy();
  }
}
