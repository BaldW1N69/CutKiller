/**
 * Another place around the person: its film a little out of focus behind them, their colours
 * brought near its light, and gags set behind and in front of them.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { resolve } from "node:path";
import type { Gag, Graphic } from "@cutkiller/core";
import { confinePath, ffmpegBin, mediaInput } from "@cutkiller/media";
import { type Canvas, type CanvasRenderingContext2D, createCanvas, type Image, loadImage } from "canvas";
import { FrameReader } from "../frames";
import { around } from "../model";
import { settle } from "../space";
import { type Behind, blurred, type DepthFilms, fillBehind } from "./depth";
import { clamp01, ease } from "./kit";
import {
  drawBurst,
  drawSolid,
  GAG_IN_S,
  GAG_OUT_S,
  hitAt,
  landing,
  poseAt,
  type Solid,
  solidOf,
} from "./solid";
import type { Stage } from "./title-over";

export type DecorGraphic = Extract<Graphic, { type: "decor" }>;
type Person = NonNullable<ReturnType<DepthFilms["of"]>>;

/** The place they were filmed in goes up over this long (s). */
const LIFT_S = 0.45;
/** The place is drawn this much larger, and slowly more so: the camera goes forward. */
const NEAR = { from: 1.06, more: 0.08 };
/** Its blur, of the frame's shorter side; and what is left of its light. */
const BLUR = 0.0046;
const LIGHT = 0.92;
/** How much of the colour of the place the person and the things take, and of its light on their edges. */
const TINT = 0.35;
const WRAP = 0.35;
/** The camera swings to a place, or away from it, over this long (s) and this far (of the width). */
const WHIP_S = 0.26;
const WHIP = 1.1;

const inOf = (g: DecorGraphic, t: number, fps: number) =>
  g.enter === "lift" ? ease("ease-out-cubic", clamp01((t - g.fromFrame) / fps / LIFT_S)) : 1;

/** How far the camera still has to swing at time `t`, in widths of the frame: out of the last place, into the next. */
function whipAt(g: DecorGraphic, t: number, fps: number): number {
  const [s, left] = [(t - g.fromFrame) / fps, (g.toFrame - t) / fps];
  if (g.enter === "whip" && s < WHIP_S) return WHIP * (1 - ease("ease-out-cubic", s / WHIP_S));
  if (g.leave === "whip" && left < WHIP_S) return -WHIP * ease("ease-in-cubic", 1 - left / WHIP_S);
  return 0;
}

/** Where a photo is at time `t`: how far from its place, in fractions of the frame, its size and its angle. */
export function gagAt(
  gag: Gag,
  t: number,
  fps: number,
): { x: number; y: number; scale: number; angle: number; alpha: number } {
  const s = (t - gag.fromFrame) / fps;
  const p = settle(s / GAG_IN_S.rise);
  const out = ease("ease-in-cubic", clamp01(1 - (gag.toFrame - t) / fps / GAG_OUT_S));
  const away = 1 - p + out;
  const { x, y, w } = gag.box;
  const left = x + w / 2 < 0.5;
  // Alive, not nailed there: a slow sway of a degree.
  const sway = 0.018 * Math.sin(1.7 * s + 9 * x);
  if (gag.enter === "pop")
    return {
      x: 0,
      y: 0,
      scale: Math.max(0, 0.4 + 0.6 * p) * (1 - 0.6 * out),
      angle: sway,
      alpha: clamp01(s / 0.1) * (1 - out),
    };
  if (gag.enter === "side")
    return {
      x: away * (left ? -(x + w) : 1 - x),
      y: 0,
      scale: 1,
      angle: sway + (left ? -0.1 : 0.1) * away,
      alpha: 1,
    };
  return { x: 0, y: away * (1 - y), scale: 1, angle: sway + (left ? -0.08 : 0.08) * away, alpha: 1 };
}

/** How fast the quickest thing of a decor goes at frame `f` (px a frame). */
export function decorSpeed(
  g: DecorGraphic,
  f: number,
  { W, H, fps }: Pick<Stage, "W" | "H" | "fps">,
): number {
  const lift = H * Math.abs(inOf(g, f + 0.5, fps) - inOf(g, f - 0.5, fps));
  const gags = g.gags
    .filter((x) => f >= x.fromFrame && f < x.toFrame)
    .map((x) => {
      if (x.as !== "photo") {
        const at = (t: number) => poseAt(x, (t - x.fromFrame) / fps, (x.toFrame - t) / fps);
        const [a, b] = [at(f - 0.5), at(f + 0.5)];
        const turned = 0.35 * Math.max(x.box.w * W, x.box.h * H) * Math.abs(b.yaw - a.yaw);
        return Math.hypot((b.x - a.x) * W, (b.y - a.y) * H, (b.z - a.z) * H) + turned;
      }
      const [a, b] = [gagAt(x, f - 0.5, fps), gagAt(x, f + 0.5, fps)];
      return Math.hypot((b.x - a.x) * W, (b.y - a.y) * H);
    });
  const whip = W * Math.abs(whipAt(g, f + 0.4, fps) - whipAt(g, f - 0.4, fps));
  return Math.max(lift, whip, ...gags);
}

/** The mean colour of a picture as gains around 1, of the same light. */
function castOf(rgba: Uint8Array): [number, number, number] {
  const sum: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < rgba.length; i += 4 * 97)
    for (const k of [0, 1, 2] as const) sum[k] += rgba[i + k] as number;
  const grey = Math.max(1, (sum[0] + sum[1] + sum[2]) / 3);
  return sum.map((v) => 1 + TINT * (Math.min(2, v / grey) - 1)) as [number, number, number];
}

interface Thing {
  picture: Canvas;
  shadow: Canvas;
}
/** Room around a thing in its shadow, of its longer side. */
const PAD = 0.12;
/** Longer side of the picture a shadow is made of (px). */
const SHADOW = 160;

/** A gag in the light of the place, and its soft shadow. */
function thingOf(image: Image, w: number, h: number, cast: readonly number[]): Thing {
  const picture = createCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
  const ctx = picture.getContext("2d");
  ctx.quality = "best";
  // Whole, in the middle of its box, on its foot.
  const k = Math.min(picture.width / image.width, picture.height / image.height);
  const [iw, ih] = [image.width * k, image.height * k];
  ctx.drawImage(image, (picture.width - iw) / 2, picture.height - ih, iw, ih);
  const data = ctx.getImageData(0, 0, picture.width, picture.height);
  for (let i = 0; i < data.data.length; i += 4)
    for (const c of [0, 1, 2])
      data.data[i + c] = Math.min(255, (data.data[i + c] as number) * (cast[c] as number));
  ctx.putImageData(data, 0, 0);

  const small = SHADOW / Math.max(w, h);
  const pad = Math.round(PAD * SHADOW);
  const shadow = createCanvas(Math.ceil(w * small) + 2 * pad, Math.ceil(h * small) + 2 * pad);
  const dark = shadow.getContext("2d");
  dark.drawImage(picture, pad, pad, w * small, h * small);
  const ink = dark.getImageData(0, 0, shadow.width, shadow.height);
  const alpha = Float32Array.from(
    { length: shadow.width * shadow.height },
    (_, i) => (ink.data[4 * i + 3] as number) / 255,
  );
  const soft = blurred(alpha, shadow.width, shadow.height, 4, 2);
  for (let i = 0; i < alpha.length; i++) {
    ink.data.fill(0, 4 * i, 4 * i + 3);
    ink.data[4 * i + 3] = 255 * (soft[i] as number);
  }
  dark.putImageData(ink, 0, 0);
  return { picture, shadow };
}

/** The film of the place, read along with the edit, and the things of its gags. */
export class DecorParts {
  private process: ChildProcess | undefined;
  private reader: FrameReader | undefined;
  private read = 0;
  private readonly place: Canvas;
  /** Something of the place was read. */
  seen = false;
  /** Its colour, on whoever stands in it: the same all along, or it would flicker. */
  cast: [number, number, number] = [1, 1, 1];
  private readonly things = new Map<Gag, Thing>();
  readonly solids = new Map<Gag, Solid>();
  /** The person in the light of the place. */
  readonly lit: Canvas;
  readonly shot: Canvas;
  readonly wrap: Canvas;
  readonly shade: Canvas;
  /** Frame `wrap` and `shade` were made for. */
  made = -1;
  /** The place, then the person and their shadow, as frame `still` shows them: a shutter sees no more. */
  readonly ground: Canvas;
  still = -1;

  private constructor(
    private readonly g: DecorGraphic,
    private readonly stills: ReadonlyMap<Gag, Image>,
    private readonly baseDir: string,
    private readonly stage: Stage,
    private readonly fail: (src: string, e: unknown) => void,
  ) {
    const { W, H } = stage;
    const half = (v: number) => 2 * Math.round(v / 4);
    this.place = createCanvas(half(W), half(H));
    this.lit = createCanvas(W, H);
    this.shot = createCanvas(W, H);
    this.ground = createCanvas(W, H);
    const small = () => createCanvas(Math.ceil(W / 6), Math.ceil(H / 6));
    this.wrap = small();
    this.shade = small();
  }

  /** Reads its things; `fail` is told of one that cannot be, which is left out. */
  static async open(
    g: DecorGraphic,
    baseDir: string,
    stage: Stage,
    fail: (src: string, e: unknown) => void,
  ): Promise<DecorParts> {
    const stills = new Map<Gag, Image>();
    for (const gag of g.gags)
      try {
        if (gag.src !== undefined && gag.as !== "model")
          stills.set(gag, await loadImage(confinePath(resolve(baseDir, gag.src))));
      } catch (e) {
        fail(gag.src ?? "", e);
      }
    return new DecorParts(g, stills, baseDir, stage, fail);
  }

  /** Reads the place at frame `f`, in time order. */
  async prepare(f: number): Promise<void> {
    const { g, stage, place } = this;
    if (f >= g.toFrame) this.close();
    if (f < g.fromFrame || f >= g.toFrame) return;
    const { width: w, height: h } = place;
    if (!this.reader) {
      const film = g.in !== undefined;
      const args = ["-v", "error", "-nostdin"];
      if (film) args.push("-stream_loop", "-1", "-ss", String(g.in));
      args.push(...mediaInput(confinePath(resolve(this.baseDir, g.src))), "-an");
      const looks = [
        ...(film ? [`fps=${stage.fps}`] : []),
        `scale=${w}:${h}:force_original_aspect_ratio=increase:flags=area`,
        `crop=${w}:${h}`,
        "format=gbrp",
        `gblur=sigma=${(BLUR * Math.min(w, h)).toFixed(2)}`,
        `colorchannelmixer=rr=${LIGHT}:gg=${LIGHT}:bb=${LIGHT}`,
      ];
      args.push("-vf", looks.join(","), "-pix_fmt", "rgba", "-f", "rawvideo", "-");
      this.process = spawn(ffmpegBin(), args, { stdio: ["ignore", "pipe", "ignore"] });
      // It then gives no picture: the shot stays as it is.
      this.process.on("error", () => {});
      this.reader = new FrameReader(this.process.stdout as NonNullable<ChildProcess["stdout"]>, 4 * w * h);
    }
    let last: Uint8Array | undefined;
    // A picture, or a film that ends: the last one stays.
    for (; this.read <= f - g.fromFrame; this.read++) last = (await this.reader.next()) ?? last;
    if (!last) return;
    const ctx = place.getContext("2d");
    const data = ctx.createImageData(w, h);
    data.data.set(last);
    ctx.putImageData(data, 0, 0);
    if (!this.seen) {
      this.cast = castOf(last);
      // What is in three dimensions takes its light from the place.
      const light = this.stage.space && around(this.stage.space.T, last, w, h);
      for (const gag of g.gags) {
        if (gag.as === "photo" || !light) continue;
        try {
          const path = gag.src && confinePath(resolve(this.baseDir, gag.src));
          const solid = await solidOf(gag, path, this.stills.get(gag), this.stage, light);
          if (solid) this.solids.set(gag, solid);
        } catch (e) {
          this.fail(gag.src ?? "", e);
        }
      }
    }
    this.seen = true;
  }

  /** How the person takes the colour of the place at frame `f`. */
  tint(f: number): [number, number, number] {
    const q = inOf(this.g, f, this.stage.fps);
    return this.cast.map((v) => 1 + (v - 1) * q) as [number, number, number];
  }

  /** Draws the place over the whole frame (or a small one of it). */
  drawPlace(ctx: CanvasRenderingContext2D, t: number): void {
    const { width: W, height: H } = ctx.canvas;
    const { fromFrame, toFrame } = this.g;
    const k = NEAR.from + (NEAR.more * (t - fromFrame)) / (toFrame - fromFrame);
    // It is out of focus: the quickest way of making it larger shows no less.
    ctx.quality = "bilinear";
    ctx.drawImage(this.place, (W * (1 - k)) / 2, (H * (1 - k)) / 2, W * k, H * k);
  }

  thing(gag: Gag): Thing | undefined {
    const still = this.stills.get(gag);
    if (!still) return undefined;
    let thing = this.things.get(gag);
    if (!thing) {
      thing = thingOf(still, gag.box.w * this.stage.W, gag.box.h * this.stage.H, this.cast);
      this.things.set(gag, thing);
    }
    return thing;
  }

  close(): void {
    // Its film starts again for ever: waiting to write, it would not hear a gentler word.
    if (this.process?.exitCode === null) this.process.kill("SIGKILL");
  }
}

function drawGag(ctx: CanvasRenderingContext2D, gag: Gag, t: number, stage: Stage, parts: DecorParts): void {
  if (t < gag.fromFrame || t >= gag.toFrame) return;
  const [s, left] = [(t - gag.fromFrame) / stage.fps, (gag.toFrame - t) / stage.fps];
  const solid = parts.solids.get(gag);
  if (gag.burst === "dust") drawBurst(ctx, gag, s - landing(gag), stage);
  if (solid) drawSolid(ctx, gag, solid, s, left, stage);
  if (gag.burst !== "dust") drawBurst(ctx, gag, s - landing(gag), stage);
  if (gag.as !== "photo") return;
  const { W, H, fps } = stage;
  const thing = parts.thing(gag);
  if (!thing) return;
  const { box } = gag;
  const at = gagAt(gag, t, fps);
  if (at.alpha <= 0 || at.scale <= 0) return;
  const [w, h] = [box.w * W, box.h * H];
  ctx.save();
  // It turns on its foot.
  ctx.translate((box.x + at.x + box.w / 2) * W, (box.y + at.y + box.h) * H);
  ctx.rotate(at.angle);
  ctx.scale(at.scale, at.scale);
  const pad = Math.round(PAD * SHADOW) * (Math.max(w, h) / SHADOW);
  const deep = gag.front ? 0.024 : 0.012;
  ctx.globalAlpha *= 0.45 * at.alpha;
  ctx.drawImage(thing.shadow, -w / 2 - pad + 0.4 * deep * H, -h - pad + deep * H, w + 2 * pad, h + 2 * pad);
  ctx.globalAlpha *= 1 / 0.45;
  ctx.drawImage(thing.picture, -w / 2, -h, w, h);
  ctx.restore();
}

/** The person in the place, over the shot they were cut out of. */
export function drawDecor(
  ctx: CanvasRenderingContext2D,
  g: DecorGraphic,
  t: number,
  stage: Stage,
  person: Person,
  made: Behind,
  parts: DecorParts,
  /** How far the shot was raised to clear its captions: it ends that much above the foot of the frame. */
  raise: number,
): void {
  const { W, H, fps } = stage;
  const q = inOf(g, t, fps);
  const { shift, scale, x } = g.stand;
  const stood = (to: CanvasRenderingContext2D) => {
    const k = 1 + (scale - 1) * q;
    to.save();
    to.scale(to.canvas.width / W, to.canvas.height / H);
    to.translate(W / 2 + x * W * q, H + shift * H * q);
    to.scale(k, k);
    to.translate(-W / 2, -H);
    person(to, t);
    to.restore();
  };
  if (q < 1) {
    // What goes up is the place alone: they stay where they are.
    fillBehind(ctx, (c) => person(c, t), made);
    delete made.made;
    parts.still = -1;
    const shot = parts.shot.getContext("2d");
    shot.drawImage(ctx.canvas as Canvas, 0, 0, W, H);
    shot.drawImage(made.near.canvas, 0, 0, W, H);
  }
  const f = Math.round(t);
  if (parts.still !== f) parts.drawPlace(parts.ground.getContext("2d"), f);
  ctx.drawImage(parts.ground, 0, 0);

  // The light of the place on their edges, and their shadow on it, from the same outline.
  const [wrap, shade] = [parts.wrap.getContext("2d"), parts.shade.getContext("2d")];
  const { width: w, height: h } = parts.wrap;
  if (parts.made !== f) {
    parts.made = f;
    parts.drawPlace(wrap, t);
    shade.clearRect(0, 0, w, h);
    stood(shade);
    const [light, dark] = [wrap.getImageData(0, 0, w, h), shade.getImageData(0, 0, w, h)];
    const alpha = Float32Array.from({ length: w * h }, (_, i) => (dark.data[4 * i + 3] as number) / 255);
    const near = blurred(alpha, w, h, 1, 2);
    const far = blurred(alpha, w, h, 7, 3);
    for (let i = 0; i < alpha.length; i++) {
      light.data[4 * i + 3] = 255 * (1 - (near[i] as number));
      dark.data.fill(0, 4 * i, 4 * i + 3);
      dark.data[4 * i + 3] = 255 * (far[i] as number);
    }
    wrap.putImageData(light, 0, 0);
    shade.putImageData(dark, 0, 0);
  }

  for (const gag of g.gags) if (!gag.front) drawGag(ctx, gag, t, stage, parts);
  if (q < 1) ctx.drawImage(parts.shot, 0, -H * q);
  if (parts.still !== f) {
    parts.still = f;
    const lit = parts.lit.getContext("2d");
    lit.clearRect(0, 0, W, H);
    stood(lit);
    lit.save();
    lit.quality = "bilinear";
    lit.globalCompositeOperation = "source-atop";
    lit.globalAlpha = WRAP * q;
    lit.drawImage(parts.wrap, 0, 0, W, H);
    // Their shadow goes under them.
    lit.globalCompositeOperation = "destination-over";
    lit.globalAlpha = 0.35 * q;
    lit.drawImage(parts.shade, 0.024 * W, 0.01 * H, W, H);
    lit.restore();
  }
  ctx.drawImage(parts.lit, 0, 0);
  if (raise) {
    const edge = H * (1 + shift * q - raise * (1 + (scale - 1) * q));
    const from = edge - 0.22 * H;
    const foot = ctx.createLinearGradient(0, from, 0, edge);
    for (const k of [0, 0.25, 0.5, 0.75, 1])
      foot.addColorStop(k, `rgba(5,7,10,${0.93 * ease("ease-in-out", k)})`);
    ctx.fillStyle = foot;
    ctx.fillRect(0, from, W, H - from);
  }
  for (const gag of g.gags) if (gag.front) drawGag(ctx, gag, t, stage, parts);

  // Hit, the picture shakes; swung, it goes by, turned over at its edges as if the room went on.
  const swing = whipAt(g, t, fps);
  const hits = g.gags
    .filter((x) => (x.enter === "drop" || x.enter === "fly") && t < x.toFrame)
    .map((x) => hitAt((t - x.fromFrame) / fps - landing(x)));
  const near = 1 + Math.max(0, ...hits.map((h) => h.near));
  if (swing === 0 && near === 1) return;
  const dx = hits.reduce((sum, h) => sum + h.x, 0);
  const dy = hits.reduce((sum, h) => sum + h.y, 0);
  const whole = parts.shot.getContext("2d");
  whole.drawImage(ctx.canvas as Canvas, 0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2 + (swing + dx) * W, H / 2 + dy * H);
  ctx.scale(near, near);
  ctx.translate(-W / 2, -H / 2);
  ctx.drawImage(parts.shot, 0, 0);
  if (swing)
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * W + W, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(parts.shot, 0, 0);
      ctx.restore();
    }
  ctx.restore();
}
