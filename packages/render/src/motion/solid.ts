/**
 * The gags in three dimensions: real objects, pictures on slabs and thick words, in the light of
 * the place they are thrown in, and what flies off when they land.
 */
import type { Gag } from "@cutkiller/core";
import { type CanvasRenderingContext2D, createCanvas, type Image } from "canvas";
import type * as Three from "three";
import { type Around, modelSize, readModel, surrounded } from "../model";
import { type Area, type Space, settle, TURN_S } from "../space";
import { hashString } from "../texture";
import { blurred } from "./depth";
import { clamp01, ease } from "./kit";
import type { Stage } from "./title-over";

/** A gag comes in over this long (s), and leaves. */
export const GAG_IN_S = { rise: 0.6, side: 0.6, pop: 0.6, fly: 0.7, drop: 0.3 } as const;
export const GAG_OUT_S = 0.24;
/** After it has fallen, it bounces this long (s). */
const BOUNCE_S = 0.42;
/** The picture shakes this long once hit (s). */
const HIT_S = 0.4;

/** Where a thing is in its way: how far from its place (fractions of the frame), its angles and its size. */
export interface Pose {
  x: number;
  y: number;
  /** Towards the camera, in heights of the frame. */
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  scale: number;
  /** Its height once squashed. */
  tall: number;
}

/** Second at which a gag hits its place. */
export const landing = (gag: Pick<Gag, "enter">): number =>
  gag.enter === "drop" ? GAG_IN_S.drop : 0.55 * GAG_IN_S[gag.enter];

/** The way of a gag, `s` seconds after it came in and `left` before it is gone. */
export function poseAt(gag: Pick<Gag, "enter" | "box">, s: number, left: number): Pose {
  const { x, y, w, h } = gag.box;
  const middle = x + w / 2;
  const side = middle < 0.42 ? -1 : middle > 0.58 ? 1 : 0;
  const p = settle(s / GAG_IN_S[gag.enter]);
  const late = 1 - p;
  const out = ease("ease-in-cubic", clamp01(1 - left / GAG_OUT_S));
  const pose: Pose = {
    x: 0,
    // It floats a little, never quite still.
    y: 0.004 * Math.sin(1.6 * s + 9 * x),
    z: 0,
    yaw: 0,
    pitch: 0,
    roll: 0.02 * Math.sin(1.15 * s + 5 * y),
    scale: 1,
    tall: 1,
  };
  if (gag.enter === "pop") {
    pose.scale = Math.max(0, p);
    pose.yaw = -2.4 * late;
  } else if (gag.enter === "side") {
    pose.x = late * ((side || 1) > 0 ? 1.1 - x : -(x + w + 0.1));
    pose.yaw = 1.5 * (side || 1) * late;
    pose.roll += 0.12 * (side || 1) * late;
  } else if (gag.enter === "rise") {
    pose.y += late * (1.05 - y);
    pose.yaw = -1.6 * late;
  } else if (gag.enter === "fly") {
    // From beside the camera, turning over, to its place in the room.
    const far = 1 - ease("ease-out-cubic", s / GAG_IN_S.fly);
    pose.x = 0.5 * (side || 1) * far;
    pose.y += -0.35 * far;
    pose.z = 0.95 * far;
    pose.yaw = -4.4 * (side || 1) * late;
    pose.pitch = 0.9 * late;
    pose.roll += 0.5 * (side || 1) * late;
  } else {
    const fall = clamp01(s / GAG_IN_S.drop);
    const after = clamp01((s - GAG_IN_S.drop) / BOUNCE_S);
    const jump = after > 0 && after < 1 ? 0.045 * 4 * after * (1 - after) * (1 - 0.6 * after) : 0;
    pose.y += -(y + h + 0.1) * (1 - fall ** 2) - jump;
    pose.roll += 0.16 * (side || 1) * (1 - fall) - 0.05 * (side || 1) * Math.sin(6.3 * after) * (1 - after);
    pose.yaw = -0.7 * (1 - fall);
    // It gives a little under its weight.
    pose.tall = 1 - 0.13 * Math.exp(-(((s - GAG_IN_S.drop - 0.03) / 0.05) ** 2));
  }
  if (out > 0) {
    pose.scale *= 1 - 0.75 * out;
    pose.y -= 0.12 * out;
    pose.yaw += 1.6 * out;
  }
  return pose;
}

/** How the whole picture is shaken `s` seconds after a hit: px of its height, and how much nearer. */
export function hitAt(s: number): { x: number; y: number; near: number } {
  if (s < 0 || s >= HIT_S) return { x: 0, y: 0, near: 0 };
  const left = (1 - s / HIT_S) ** 2;
  return { x: 0.0035 * Math.sin(58 * s) * left, y: 0.0075 * Math.cos(47 * s) * left, near: 0.022 * left };
}

/** A gag in three dimensions, ready to be drawn. */
export interface Solid {
  scene: Three.Scene;
  root: Three.Group;
  /** Its own slow way of being looked at (radians): what it turns to, and how far around it. */
  look: { yaw: number; sway: number; pitch: number };
  /** The letters of a word come in one after the other. */
  letters?: { object: Three.Object3D; at: number }[];
  /** Its size in the frame at scale 1. */
  size: number;
}

/** Thickness of a panel and its rounded corners, of its shorter side; the edge around its picture. */
const FRAMES = {
  card: { thick: 0.05, corner: 0.08, rim: 0.03, body: "#EEF2F5" },
  photo: { thick: 0.018, corner: 0.012, rim: 0.06, body: "#F6F4EE" },
  phone: { thick: 0.07, corner: 0.13, rim: 0.032, body: "#15181D" },
} as const;
/** Longest side of the picture of a panel (px). */
const PICTURE = 1400;

function rounded(T: typeof Three, w: number, h: number, corner: number): Three.Shape {
  const shape = new T.Shape();
  const [x, y] = [w / 2, h / 2];
  shape.moveTo(-x + corner, -y);
  shape.lineTo(x - corner, -y).quadraticCurveTo(x, -y, x, -y + corner);
  shape.lineTo(x, y - corner).quadraticCurveTo(x, y, x - corner, y);
  shape.lineTo(-x + corner, y).quadraticCurveTo(-x, y, -x, y - corner);
  shape.lineTo(-x, -y + corner).quadraticCurveTo(-x, -y, -x + corner, -y);
  return shape;
}

/** A picture on a slab, `w` × `h`. */
function panelOf(T: typeof Three, image: Image, frame: Gag["frame"], w: number, h: number, light: Around) {
  const { thick, corner, rim, body } = FRAMES[frame];
  const small = Math.min(w, h);
  const [round, edge, deep] = [corner * small, rim * small, thick * small];
  const group = new T.Group();
  const slab = new T.ExtrudeGeometry(rounded(T, w, h, round), {
    depth: deep,
    curveSegments: 12,
    bevelThickness: deep * 0.25,
    bevelSize: deep * 0.25,
    bevelOffset: -deep * 0.25,
    bevelSegments: 4,
  });
  slab.translate(0, 0, -deep * 1.25);
  const solid = new T.MeshPhysicalMaterial({ color: body, roughness: frame === "phone" ? 0.25 : 0.5 });
  surrounded(solid, light);
  group.add(new T.Mesh(slab, solid));

  const [iw, ih] = [w - 2 * edge, h - 2 * edge];
  const k = Math.min(1, PICTURE / Math.max(image.width, image.height));
  const [pw, ph] = [Math.max(1, Math.round(image.width * k)), Math.max(1, Math.round(image.height * k))];
  const ctx = createCanvas(pw, ph).getContext("2d");
  ctx.quality = "best";
  // Rows come from the bottom.
  ctx.translate(0, ph);
  ctx.scale(1, -1);
  ctx.drawImage(image, 0, 0, pw, ph);
  const map = new T.DataTexture(
    new Uint8Array(ctx.getImageData(0, 0, pw, ph).data.buffer),
    pw,
    ph,
    T.RGBAFormat,
  );
  map.colorSpace = T.SRGBColorSpace;
  map.minFilter = T.LinearFilter;
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  const face = new T.ShapeGeometry(rounded(T, iw, ih, Math.max(0.004 * small, round - edge)), 12);
  const at = face.getAttribute("position");
  const uv = face.getAttribute("uv");
  for (let i = 0; i < at.count; i++) uv.setXY(i, at.getX(i) / iw + 0.5, at.getY(i) / ih + 0.5);
  // A picture shows as it is, whatever the light.
  const shown = new T.Mesh(face, new T.MeshBasicMaterial({ map, toneMapped: false }));
  shown.position.z = 0.012 * small;
  group.add(shown);
  return group;
}

/** Thick letters, `w` wide at most; their size. */
function wordsOf(space: Space, text: string, fill: string, stage: Stage, box: Area, light: Around) {
  const { T } = space;
  const font = stage.theme.display;
  const group = new T.Group();
  const letters: { object: Three.Object3D; at: number }[] = [];
  const material = new T.MeshPhysicalMaterial({ color: fill, roughness: 0.32, clearcoat: 0.4 });
  surrounded(material, light);
  const ruler = createCanvas(8, 8).getContext("2d");
  ruler.font = `${font.weight ?? 700} 200px "${font.family}"`;
  const shown = text;
  const wide = ruler.measureText(shown).width / 200;
  for (const [i, c] of [...shown].entries()) {
    const shapes = space.shapes(font, c);
    if (!shapes) return undefined;
    if (shapes.length === 0) continue;
    const geometry = new T.ExtrudeGeometry(shapes, {
      depth: 0.2,
      curveSegments: 14,
      bevelThickness: 0.028,
      bevelSize: 0.017,
      bevelOffset: -0.008,
      bevelSegments: 5,
    });
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox as Three.Box3;
    const middle = (min.x + max.x) / 2;
    geometry.translate(-middle, -0.35, -0.1);
    const object = new T.Mesh(geometry, material);
    const before = ruler.measureText([...shown].slice(0, i).join("")).width / 200;
    object.position.x = before + middle - wide / 2;
    object.userData = { x: object.position.x };
    group.add(object);
    letters.push({ object, at: 0.035 * letters.length });
  }
  return { group, letters, size: Math.min((0.94 * box.w) / wide, box.h / 0.78) };
}

/** Makes the solid of a gag; undefined when it is to be left out. */
export async function solidOf(
  gag: Gag,
  path: string | undefined,
  image: Image | undefined,
  stage: Stage,
  light: Around,
): Promise<Solid | undefined> {
  const { space, W, H } = stage;
  if (!space) return undefined;
  const { T } = space;
  const box = { x: gag.box.x * W, y: gag.box.y * H, w: gag.box.w * W, h: gag.box.h * H };
  const inwards = gag.box.x + gag.box.w / 2 < 0.42 ? 1 : gag.box.x + gag.box.w / 2 > 0.58 ? -1 : 0;
  const root = new T.Group();
  const scene = new T.Scene();
  const key = new T.DirectionalLight(0xffffff, 1.5);
  key.position.set(-0.45, 0.7, 0.9);
  scene.add(key, root);
  const solid = { scene, root, size: 1, look: { yaw: 0, sway: 0.16, pitch: 0.06 } };
  if (gag.as === "model" && path) {
    const model = await readModel(T, path, light);
    const { w, h } = modelSize(model, gag.turn);
    root.add(model);
    const yaw = (gag.turn * Math.PI) / 180;
    return { ...solid, size: Math.min(box.w / w, box.h / h), look: { yaw, sway: 0.4, pitch: 0.13 } };
  }
  if (gag.as === "panel" && image) {
    root.add(panelOf(T, image, gag.frame, box.w, box.h, light));
    return { ...solid, look: { yaw: 0.34 * inwards, sway: 0.1, pitch: 0.03 } };
  }
  if (gag.as === "words" && gag.text) {
    const fill = gag.color ?? stage.palette?.accent ?? stage.theme.accent;
    const made = wordsOf(space, gag.text, fill, stage, box, light);
    if (!made) return undefined;
    root.add(made.group);
    return {
      ...solid,
      size: made.size,
      letters: made.letters,
      look: { yaw: 0.2 * inwards, sway: 0.24, pitch: -0.08 },
    };
  }
  return undefined;
}

/** Longer side of the picture a shadow is made of (px). */
const SHADOW = 120;

/** Draws a solid `s` seconds after it came in, `left` before it is gone. */
export function drawSolid(
  ctx: CanvasRenderingContext2D,
  gag: Gag,
  solid: Solid,
  s: number,
  left: number,
  { W, H, space }: Stage,
): void {
  if (!space || s <= 0) return;
  const pose = poseAt(gag, s, left);
  if (pose.scale <= 0.01) return;
  const { root, look } = solid;
  const { box } = gag;
  root.position.set(
    (box.x + pose.x + box.w / 2 - 0.5) * W,
    // Squashed, it stays on its foot.
    (0.5 - box.y - pose.y - box.h / 2 - ((1 - pose.tall) * box.h) / 2) * H,
    pose.z * H,
  );
  // The letters of a word turn one by one: the whole of it does not on top.
  if (solid.letters && gag.enter === "pop") pose.yaw = left < GAG_OUT_S ? pose.yaw : 0;
  root.rotation.set(
    look.pitch + pose.pitch,
    look.yaw + look.sway * Math.sin(1.05 * s - 0.9) + pose.yaw,
    pose.roll,
    "YXZ",
  );
  const size = solid.size * pose.scale;
  root.scale.set(size * (2 - pose.tall), size * pose.tall, size * (2 - pose.tall));
  for (const { object, at } of solid.letters ?? []) {
    const p = settle((s - at) / TURN_S);
    object.visible = s > at;
    object.rotation.set(0.5 * (1 - p), -2 * (1 - p), 0);
    object.position.z = -0.9 * (1 - p);
  }
  const area = space.taken(root, [root]);
  if (!area) return;
  const picture = space.picture(solid.scene, area, space.T.NeutralToneMapping);

  // Its shadow on what is behind it, wider and lighter the nearer it is to the camera.
  const k = SHADOW / Math.max(area.w, area.h);
  const pad = 16;
  const [w, h] = [Math.ceil(area.w * k) + 2 * pad, Math.ceil(area.h * k) + 2 * pad];
  const small = createCanvas(w, h);
  const dark = small.getContext("2d");
  dark.drawImage(picture, pad, pad, area.w * k, area.h * k);
  const ink = dark.getImageData(0, 0, w, h);
  const alpha = Float32Array.from({ length: w * h }, (_, i) => (ink.data[4 * i + 3] as number) / 255);
  const soft = blurred(alpha, w, h, 4, 2);
  for (let i = 0; i < alpha.length; i++) {
    ink.data.fill(0, 4 * i, 4 * i + 3);
    ink.data[4 * i + 3] = 255 * (soft[i] as number);
  }
  dark.putImageData(ink, 0, 0);
  const deep = (gag.front ? 0.02 : 0.012) * (1 + 3 * pose.z) * H;
  ctx.save();
  ctx.globalAlpha *= 0.42 / (1 + 2 * pose.z);
  ctx.drawImage(small, area.x - pad / k + 0.5 * deep, area.y - pad / k + deep, w / k, h / k);
  ctx.restore();
  ctx.drawImage(picture, area.x, area.y, area.w, area.h);
}

const CONFETTI = ["#F94144", "#F9C74F", "#43AA8B", "#577590", "#F3F6F8", "#F8961E"];
/** How long what flies off is seen (s). */
const BURST_S = { none: 0, confetti: 1.9, sparks: 0.7, dust: 0.8 } as const;

/** What flies off a gag, `s` seconds after it landed. */
export function drawBurst(ctx: CanvasRenderingContext2D, gag: Gag, s: number, { W, H }: Stage): void {
  const lasts = BURST_S[gag.burst];
  if (s <= 0 || s >= lasts) return;
  const { box } = gag;
  const seed = hashString(`${gag.src ?? gag.text}${gag.fromFrame}`);
  const chance = (i: number, k: number) => {
    const v = Math.sin((seed % 997) + i * 127.1 + k * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const [cx, cy] = [(box.x + box.w / 2) * W, (box.y + box.h / 2) * H];
  const u = Math.min(W, H);
  const gone = s / lasts;
  ctx.save();
  if (gag.burst === "confetti")
    for (let i = 0; i < 70; i++) {
      const a = -Math.PI * (0.08 + 0.84 * chance(i, 0));
      const push = u * (0.75 + 1.35 * chance(i, 1));
      // Thrown up, held back by the air, then falling as paper does.
      const run = (1 - Math.exp(-3.2 * s)) / 3.2;
      const x = cx + Math.cos(a) * push * run + 0.02 * u * Math.sin(6 * s + 7 * chance(i, 2));
      const y = cy + Math.sin(a) * push * run + 0.42 * u * s * s;
      const [w, h] = [u * (0.012 + 0.012 * chance(i, 3)), u * (0.016 + 0.018 * chance(i, 4))];
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(6.28 * chance(i, 5) + 5 * s * (chance(i, 6) - 0.5));
      ctx.scale(1, Math.cos(9 * s * (0.5 + chance(i, 7)) + 6 * chance(i, 8)));
      ctx.globalAlpha = 1 - clamp01((gone - 0.7) / 0.3);
      ctx.fillStyle = CONFETTI[i % CONFETTI.length] as string;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.restore();
    }
  else if (gag.burst === "sparks") {
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    for (let i = 0; i < 46; i++) {
      const a = 6.283 * chance(i, 0);
      const push = u * (0.9 + 2.1 * chance(i, 1));
      const at = (t: number) => {
        const run = (1 - Math.exp(-5 * t)) / 5;
        return [
          cx + 0.32 * box.w * W * Math.cos(a) + Math.cos(a) * push * run,
          cy + 0.32 * box.h * H * Math.sin(a) + Math.sin(a) * push * run + 0.7 * u * t * t,
        ] as const;
      };
      const [from, to] = [at(Math.max(0, s - 0.045)), at(s)];
      ctx.globalAlpha = (1 - gone) ** 1.5;
      ctx.strokeStyle = i % 3 === 0 ? "#FFF3D0" : "#FFB238";
      ctx.lineWidth = u * (0.0022 + 0.003 * chance(i, 2)) * (1 - 0.6 * gone);
      ctx.beginPath();
      ctx.moveTo(...from);
      ctx.lineTo(...to);
      ctx.stroke();
    }
  } else
    for (let i = 0; i < 18; i++) {
      const way = i % 2 ? 1 : -1;
      const run = ease("ease-out-cubic", gone);
      const x = cx + way * box.w * W * (0.3 + (0.2 + 0.4 * chance(i, 0)) * run);
      const y = (box.y + box.h) * H - 0.035 * u * chance(i, 1) * (1 + run);
      const r = u * (0.03 + 0.07 * chance(i, 2)) * (0.4 + run);
      const puff = ctx.createRadialGradient(x, y, 0, x, y, r);
      const a = 0.34 * (1 - gone) ** 1.4;
      puff.addColorStop(0, `rgba(226,220,210,${a})`);
      puff.addColorStop(1, "rgba(226,220,210,0)");
      ctx.fillStyle = puff;
      ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
  ctx.restore();
}
