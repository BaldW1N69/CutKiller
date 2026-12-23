/**
 * Ready-made Lottie animations (JSON), drawn by the dotLottie player without a browser. The
 * files come from anywhere: they are checked before the player sees them, and nothing in them
 * is ever fetched.
 */
import { readFile, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { tr } from "@cutkiller/core";
import { DotLottie } from "@lottiefiles/dotlottie-web";
import { type Canvas, type CanvasRenderingContext2D, createCanvas, ImageData } from "canvas";

const MAX_BYTES = 5 * 1024 * 1024;
/** Ten minutes at 30 images a second. */
const MAX_FRAMES = 18_000;
/** Shapes and layers drawn in one picture, once compositions and copies are unfolded. */
const MAX_ITEMS = 10_000;

type Json = Record<string, unknown>;
const isObject = (x: unknown): x is Json => typeof x === "object" && x !== null && !Array.isArray(x);
const objects = (x: unknown): Json[] => (Array.isArray(x) ? x.filter(isObject) : []);

/** The largest number an animated property holds; one filled from elsewhere (`sid`) may be anything. */
function largest(prop: unknown): number {
  if (isObject(prop) && prop.sid !== undefined) return Number.POSITIVE_INFINITY;
  if (typeof prop === "number") return Math.abs(prop);
  if (Array.isArray(prop)) return prop.reduce((m: number, x) => Math.max(m, largest(x)), 0);
  return isObject(prop) ? Math.max(largest(prop.k), largest(prop.s), largest(prop.e)) : 0;
}

/** How much there is to draw: copies multiply what is beside them, compositions what is in them. */
function itemsOf(doc: Json): number {
  const assets = new Map(objects(doc.assets).map((a) => [a.id, a]));
  const known = new Map<unknown, number>();
  const shapes = (items: unknown): number => {
    let [n, times] = [0, 1];
    for (const it of objects(items)) {
      if (it.ty === "rp") times *= Math.max(1, largest(it.c));
      else n += it.ty === "gr" ? shapes(it.it) : it.ty === "sr" ? 1 + largest(it.pt) : 1;
    }
    return n * times;
  };
  const layers = (list: unknown): number =>
    objects(list).reduce(
      (n, l) => n + 1 + shapes(l.shapes) + (l.refId === undefined ? 0 : asset(l.refId)),
      0,
    );
  const asset = (id: unknown): number => {
    const seen = known.get(id);
    if (seen !== undefined) return seen;
    // Met again before it is counted: it holds itself.
    known.set(id, Number.POSITIVE_INFINITY);
    const n = layers(assets.get(id)?.layers);
    known.set(id, n);
    return n;
  };
  return layers(doc.layers);
}

/** Throws when a file is not an animation that can be drawn alone, safely and in reasonable time. */
function check(doc: unknown): void {
  const positive = (x: unknown) => typeof x === "number" && Number.isFinite(x) && x > 0;
  if (
    !isObject(doc) ||
    !Array.isArray(doc.layers) ||
    !doc.layers.every(isObject) ||
    ![doc.w, doc.h, doc.fr].every(positive)
  )
    throw new Error(tr("not a Lottie animation", "ce n'est pas une animation Lottie"));
  const frames = Number(doc.op) - Number(doc.ip ?? 0);
  if (!(frames >= 1 && frames <= MAX_FRAMES))
    throw new Error(
      tr(`its length must be 1 to ${MAX_FRAMES} frames`, `sa durée doit être de 1 à ${MAX_FRAMES} images`),
    );
  const rest: unknown[] = [doc];
  while (rest.length > 0) {
    const x = rest.pop();
    if (typeof x !== "object" || x === null) continue;
    for (const v of Object.values(x)) rest.push(v);
    if (Array.isArray(x)) continue;
    const { x: expression, p: picture, fPath: font } = x as Json;
    if (typeof expression === "string")
      throw new Error(tr("it holds an expression (code)", "elle contient une expression (du code)"));
    // Everywhere else, `p` is a position or a number.
    if (
      (typeof picture === "string" && !/^data:image\/(png|jpe?g|webp);base64,/i.test(picture)) ||
      (typeof font === "string" && font !== "" && !font.startsWith("data:"))
    )
      throw new Error(
        tr(
          "it calls an external picture or font: only what is inside the file is drawn",
          "elle appelle une image ou une police externe : seul le contenu du fichier est dessiné",
        ),
      );
  }
  if (!(itemsOf(doc) <= MAX_ITEMS))
    throw new Error(tr("too heavy to draw", "elle est trop lourde à dessiner"));
}

/** The module of the player comes from the package on disk: by default it would be downloaded. */
let engine: Promise<void> | undefined;
const localEngine = () => {
  engine ??= readFile(
    createRequire(import.meta.url).resolve("@lottiefiles/dotlottie-web/dotlottie-player.wasm"),
  ).then((wasm) => DotLottie.setWasmUrl(`data:application/wasm;base64,${wasm.toString("base64")}`));
  return engine;
};

const NOTHING = JSON.stringify({ v: "5.7.0", fr: 1, ip: 0, op: 1, w: 1, h: 1, layers: [] });

/** One animation, fitted in the middle of `w` × `h` pixels on a transparent background. */
export class LottieLayer {
  /** What it is drawn on while it is open, and the frame that is on it. */
  private open: { canvas: Canvas; pixels: ImageData; frame?: number } | undefined;

  private constructor(
    private readonly player: DotLottie,
    /** Size of the player's own picture. */
    private readonly surface: { width: number; height: number },
    private readonly data: string,
    private readonly w: number,
    private readonly h: number,
    private readonly fps: number,
    /** Length of one run, in seconds. */
    readonly duration: number,
  ) {}

  /** Checks the file and tries it. It takes memory from the first `draw` on only. */
  static async load(path: string, w: number, h: number): Promise<LottieLayer> {
    const info = await stat(path);
    if (!info.isFile()) throw new Error(tr("not a file", "ce n'est pas un fichier"));
    if (info.size > MAX_BYTES) throw new Error(tr("over 5 MB", "plus de 5 Mo"));
    const data = await readFile(path, "utf8");
    const doc = JSON.parse(data) as Json;
    check(doc);
    await localEngine();
    const surface = { width: 1, height: 1 };
    const player = new DotLottie({ canvas: surface, autoplay: false, useFrameInterpolation: true });
    await new Promise<void>((done, fail) => {
      player.addEventListener("ready", () => done());
      player.addEventListener("loadError", (e) => fail(e.error));
    });
    const fps = doc.fr as number;
    const duration = ((doc.op as number) - ((doc.ip as number | undefined) ?? 0)) / fps;
    const layer = new LottieLayer(player, surface, data, Math.round(w), Math.round(h), fps, duration);
    layer.picture(0);
    layer.close();
    return layer;
  }

  /** Draws it as it is `seconds` after its start, its box at (x, y); the last picture stays. */
  draw(ctx: CanvasRenderingContext2D, seconds: number, x: number, y: number): void {
    ctx.drawImage(this.picture(seconds), x, y);
  }

  /** Gives back its memory. Drawing it again opens it again. */
  close(): void {
    if (!this.open) return;
    this.open = undefined;
    this.show(NOTHING, 1, 1);
  }

  private show(data: string, width: number, height: number): void {
    Object.assign(this.surface, { width, height });
    this.player.load({ data, autoplay: false, useFrameInterpolation: true });
  }

  private picture(seconds: number): Canvas {
    if (!this.open) {
      this.show(this.data, this.w, this.h);
      if (!this.player.isLoaded)
        throw new Error(tr("the player cannot read it", "le lecteur ne sait pas la lire"));
      this.open = { canvas: createCanvas(this.w, this.h), pixels: new ImageData(this.w, this.h) };
    }
    const { open, player } = this;
    const frame = Math.min(Math.max(0, seconds * this.fps), Math.max(0, player.totalFrames - 1));
    if (open.frame !== frame) {
      player.setFrame(frame);
      const drawn = player.buffer;
      if (drawn?.length !== open.pixels.data.length)
        throw new Error(tr("the player drew nothing", "le lecteur n'a rien dessiné"));
      open.pixels.data.set(drawn);
      open.canvas.getContext("2d").putImageData(open.pixels, 0, 0);
      open.frame = frame;
    }
    return open.canvas;
  }
}
