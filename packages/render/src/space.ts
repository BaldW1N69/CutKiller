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

type Lib = typeof Three;

/** Opening of the lens (degrees, upwards): long enough for faces and letters to keep their shape. */
const LENS = 32;
/** Everything is drawn this many times larger, then reduced: the edges come out smooth. */
const FINER = 2;
/** Longest side of what is drawn at once (px). */
const LONGEST = 4096;

/** A part of the frame (px). */
interface Area {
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
const THICK = { volume: 0.22, camera: 0.035 };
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

export class Space {
  private readonly fonts = new Map<string, Outlines>();
  private readonly finer: number;
  private canvas: Canvas | undefined;
  private pixels = new Uint8Array(0);

  private constructor(
    private readonly T: Lib,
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
  private shapes(font: FontRef, text: string): Three.Shape[] | undefined {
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

  /** Draws a scene over a part of the frame. */
  lay(ctx: CanvasRenderingContext2D, scene: Three.Scene, area: Area, alpha = 1): void {
    const { T, W, H, finer, gl, renderer } = this;
    const [w, h] = [Math.round(area.w * finer), Math.round(area.h * finer)];
    const away = H / 2 / Math.tan((LENS * Math.PI) / 360);
    const lens = new T.PerspectiveCamera(LENS, W / H, away / 20, away * 4);
    lens.position.z = away;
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
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.drawImage(this.canvas, area.x, area.y, area.w, area.h);
    ctx.restore();
  }

  dispose(): void {
    // Its own way of closing asks the window of a browser to stop: the context goes, and all with it.
    this.gl.getExtension("STACKGL_destroy_context")?.destroy();
  }
}
