/**
 * Ready-made Lottie animations (JSON), drawn by the dotLottie player without a browser. The
 * files come from anywhere: they are checked before the player sees them, and nothing in them
 * is ever fetched.
 */
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { buffer } from "node:stream/consumers";
import { Worker } from "node:worker_threads";
import { tr } from "@cutkiller/core";
import { DotLottie } from "@lottiefiles/dotlottie-web";
import { type Canvas, type CanvasRenderingContext2D, createCanvas, ImageData } from "canvas";

const MAX_BYTES = 5 * 1024 * 1024;
/** Ten minutes at 30 images a second. */
const MAX_FRAMES = 18_000;
/** What one picture may hold (see `Load`), once compositions and copies are unfolded. */
const MAX_ITEMS = 10_000;
/** Sum of the squared lengths of its paths, and largest number, in larger sides of the animation. */
const MAX_CROSSINGS = 1_000_000;
const MAX_REACH = 1000;
/** Fields that count images or name a layer, and are not sizes. */
const NOT_SIZES = new Set(["ip", "op", "st", "t", "ind", "parent"]);
/** Pictures drawn as a trial before the render, first and last included, and the time they may take. */
const TRIAL_PICTURES = 12;
const TRIAL_MS = 5000;

type Json = Record<string, unknown>;
const isObject = (x: unknown): x is Json => typeof x === "object" && x !== null && !Array.isArray(x);
const objects = (x: unknown): Json[] => (Array.isArray(x) ? x.filter(isObject) : []);

/** The numbers an animated property goes through; one filled from elsewhere (`sid`) may be anything. */
function numbers(prop: unknown): number[] {
  if (typeof prop === "number") return [Math.abs(prop)];
  if (Array.isArray(prop)) return prop.flatMap(numbers);
  if (!isObject(prop)) return [];
  if (prop.sid !== undefined) return [Number.POSITIVE_INFINITY];
  return [prop.k, prop.s, prop.e].flatMap(numbers);
}
const largest = (prop: unknown) => numbers(prop).reduce((m, x) => Math.max(m, x), 0);
/** What a transform multiplies sizes by. */
const scaleOf = (transform: unknown) =>
  isObject(transform) && transform.s !== undefined ? largest(transform.s) / 100 : 1;

/** What a part of the animation asks of the player, once compositions and copies are unfolded. */
interface Load {
  /** Shapes, layers and letters, plus one for every `POINTS_PER_ITEM` points or dashes. */
  items: number;
  points: number;
  /** Outline to follow, and its square summed over the paths: lines that cross cost that much. */
  length: number;
  crossings: number;
  /** Largest size. */
  reach: number;
}
const POINTS_PER_ITEM = 50;
const load = (l: Partial<Load> = {}): Load => ({
  items: 0,
  points: 0,
  length: 0,
  crossings: 0,
  reach: 0,
  ...l,
});
const add = (a: Load, b: Load): Load => ({
  items: a.items + b.items,
  points: a.points + b.points,
  length: a.length + b.length,
  crossings: a.crossings + b.crossings,
  reach: Math.max(a.reach, b.reach),
});
const times = (l: Load, copies: number, scale: number): Load => ({
  items: l.items * copies,
  points: l.points * copies,
  length: l.length * copies * scale,
  crossings: l.crossings * copies * scale ** 2,
  reach: l.reach * scale,
});

/** A drawn path, at its heaviest when it changes shape. */
function pathOf(ks: unknown): Load {
  if (!isObject(ks)) return load();
  if (ks.sid !== undefined) return load({ points: Number.POSITIVE_INFINITY });
  const outlines = Array.isArray(ks.k)
    ? objects(ks.k).flatMap((key) => [...objects(key.s), ...objects(key.e)])
    : objects([ks.k]);
  const pairs = (x: unknown) =>
    (Array.isArray(x) ? x : []).map((p) => [Number(p?.[0]) || 0, Number(p?.[1]) || 0] as const);
  let most = load();
  for (const o of outlines) {
    const [v, i, out] = [pairs(o.v), pairs(o.i), pairs(o.o)];
    const own = load({ points: v.length });
    for (const [n, [x, y]] of v.entries()) {
      const [x0, y0] = v.at(n - 1) as readonly [number, number];
      own.length += Math.hypot(x - x0, y - y0);
      own.reach = Math.max(own.reach, Math.abs(x), Math.abs(y));
    }
    // A curve is never longer than the lines through its handles.
    for (const [x, y] of [...i, ...out]) {
      own.length += 2 * Math.hypot(x, y);
      own.reach = Math.max(own.reach, Math.abs(x), Math.abs(y));
    }
    most = {
      ...most,
      points: Math.max(most.points, own.points),
      length: Math.max(most.length, own.length),
      reach: Math.max(most.reach, own.reach),
    };
  }
  return most;
}

/** Shapes of one group: its copies and its transform apply to all of it, its paints to every path in it. */
function shapesOf(items: unknown): Load {
  let sum = load();
  let [copies, scale] = [1, 1];
  const paints: Json[] = [];
  for (const it of objects(items)) {
    if (it.ty !== "gr") sum.items++;
    if (it.ty === "gr") sum = add(sum, shapesOf(it.it));
    else if (it.ty === "sh") sum = add(sum, pathOf(it.ks));
    else if (it.ty === "el" || it.ty === "rc") {
      const size = largest(it.s);
      sum = add(sum, load({ points: 4, length: 4 * size, reach: size }));
    } else if (it.ty === "sr") {
      const [points, size] = [2 * largest(it.pt), largest(it.or) + largest(it.ir)];
      sum = add(sum, load({ points, length: points * size, reach: size }));
    } else if (it.ty === "rp") {
      const n = Math.max(1, largest(it.c));
      copies *= n;
      scale *= Math.max(1, scaleOf(it.tr)) ** n;
    } else if (it.ty === "tr") scale *= scaleOf(it);
    else if (["fl", "gf", "st", "gs"].includes(it.ty as string)) paints.push(it);
  }
  sum.items += sum.points / POINTS_PER_ITEM;
  for (const paint of paints) {
    // The shortest dash and gap, on the longest outline.
    const dashes = objects(paint.d).filter((d) => d.n !== "o");
    const period = dashes.reduce((n, d) => n + Math.min(...numbers(d.v)), 0);
    const cuts = dashes.length > 0 ? sum.length / period : 0;
    sum.items += (sum.points + cuts) / POINTS_PER_ITEM;
    sum.crossings += sum.length ** 2;
  }
  return times(sum, copies, scale);
}

/** By name: several may bear the same one (1 and "1" too), and the player picks one of them. */
function byName(list: Json[], field: string): Map<string, Json[]> {
  const groups = new Map<string, Json[]>();
  for (const x of list) {
    const name = String(x[field]);
    const group = groups.get(name);
    if (group) group.push(x);
    else groups.set(name, [x]);
  }
  return groups;
}

/** The whole animation. */
function loadOf(doc: Json): Load {
  const assets = byName(objects(doc.assets), "id");
  const known = new Map<string, Load>();
  const heaviest = (all: Load[]) =>
    all.reduce(
      (m, l) =>
        load({
          items: Math.max(m.items, l.items),
          points: Math.max(m.points, l.points),
          length: Math.max(m.length, l.length),
          crossings: Math.max(m.crossings, l.crossings),
          reach: Math.max(m.reach, l.reach),
        }),
      load({ items: 1 }),
    );
  const glyph = heaviest(
    objects(doc.chars).map((c) => {
      const drawn = shapesOf(isObject(c.data) ? c.data.shapes : undefined);
      // The paint is that of the text.
      return { ...drawn, crossings: drawn.crossings + drawn.length ** 2 };
    }),
  );
  const text = (t: unknown): Load => {
    if (!isObject(t)) return load();
    const styles = stylesOf(t);
    const letters = styles.reduce((m, s) => Math.max(m, String(s.t ?? "").length), 0);
    return times(glyph, letters * (1 + objects(t.a).length), 1);
  };
  const layers = (value: unknown): Load => {
    const list = objects(value);
    const byIndex = byName(list, "ind");
    const scales = new Map<Json, number>();
    const scale = (l: Json): number => {
      const seen = scales.get(l);
      if (seen !== undefined) return seen;
      // Met again before it is known: its own parent, which adds nothing.
      scales.set(l, 1);
      const parents = l.parent === undefined ? [] : (byIndex.get(String(l.parent)) ?? []);
      const s = scaleOf(l.ks) * (parents.length > 0 ? parents.reduce((m, p) => Math.max(m, scale(p)), 0) : 1);
      scales.set(l, s);
      return s;
    };
    return list.reduce((sum: Load, l) => {
      const masks = objects(l.masksProperties).map((m) => {
        const mask = pathOf(m.pt);
        return { ...mask, items: 1 + mask.points / POINTS_PER_ITEM, crossings: mask.length ** 2 };
      });
      const parts = [shapesOf(l.shapes), text(l.t), ...masks];
      if (l.refId !== undefined) parts.push(asset(String(l.refId)));
      return add(sum, times(parts.reduce(add, load({ items: 1 })), 1, scale(l)));
    }, load());
  };
  const asset = (id: string): Load => {
    const seen = known.get(id);
    if (seen) return seen;
    // Met again before it is counted: it holds itself.
    known.set(id, load({ items: Number.POSITIVE_INFINITY }));
    const own = (assets.get(id) ?? []).map((a) => layers(a.layers)).reduce(add, load());
    known.set(id, own);
    return own;
  };
  return layers(doc.layers);
}

/** What a text layer writes over time: words (`t`), font (`f`), size. */
const stylesOf = (t: Json): Json[] =>
  objects(isObject(t.d) ? t.d.k : undefined).flatMap((key) => objects([key.s]));

/** Whether a text is written in a font that is not in the file: neither the font itself nor its letters. */
function missesFont(doc: Json): boolean {
  const fonts = new Map(
    objects(isObject(doc.fonts) ? doc.fonts.list : undefined).map((f) => [f.fName, f] as const),
  );
  const drawn = new Set(objects(doc.chars).map((c) => `${c.fFamily} ${c.ch}`));
  const layers = [doc, ...objects(doc.assets)].flatMap((x) => objects(x.layers));
  return layers.some(
    (l) =>
      isObject(l.t) &&
      stylesOf(l.t).some(({ f, t }) => {
        const font = fonts.get(f);
        if (font?.fPath) return false;
        return [...String(t ?? "").replace(/\s/g, "")].some((c) => !drawn.has(`${font?.fFamily} ${c}`));
      }),
  );
}

const tooHeavy = () => new Error(tr("too heavy to draw", "elle est trop lourde à dessiner"));
const unreadable = () => new Error(tr("the player cannot draw it", "le lecteur n'arrive pas à la dessiner"));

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
  let largestNumber = 0;
  const rest: unknown[] = [doc];
  while (rest.length > 0) {
    const x = rest.pop();
    if (typeof x !== "object" || x === null) continue;
    for (const [key, v] of Object.entries(x)) {
      if (typeof v === "number" && !NOT_SIZES.has(key)) largestNumber = Math.max(largestNumber, Math.abs(v));
      rest.push(v);
    }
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
  const { items, crossings, reach } = loadOf(doc);
  const side = Math.max(doc.w as number, doc.h as number);
  const tooLarge = () =>
    new Error(tr("it holds sizes out of all proportion", "elle contient des tailles démesurées"));
  // Written so that « not a number » is refused as well.
  if (!(reach <= MAX_REACH * side)) throw tooLarge();
  if (!(items <= MAX_ITEMS && crossings <= MAX_CROSSINGS * side ** 2)) throw tooHeavy();
  if (!(largestNumber <= MAX_REACH * side)) throw tooLarge();
}

/** Reads a small JSON file and checks it. */
async function read(path: string): Promise<Json> {
  const info = await stat(path);
  if (!info.isFile()) throw new Error(tr("not a file", "ce n'est pas un fichier"));
  const tooBig = () => new Error(tr("over 5 MB", "plus de 5 Mo"));
  if (info.size > MAX_BYTES) throw tooBig();
  // What is read may be longer than what was announced: never more than one byte too many.
  const bytes = await buffer(createReadStream(path, { end: MAX_BYTES }));
  if (bytes.length > MAX_BYTES) throw tooBig();
  let doc: unknown;
  try {
    doc = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new Error(tr("not valid JSON", "ce n'est pas du JSON valide"));
  }
  check(doc);
  return doc as Json;
}

/** The module of the player comes from the package on disk: by default it would be downloaded. */
let engine: Promise<string> | undefined;
const localEngine = () => {
  engine ??= readFile(
    createRequire(import.meta.url).resolve("@lottiefiles/dotlottie-web/dotlottie-player.wasm"),
  ).then((wasm) => {
    const url = `data:application/wasm;base64,${wasm.toString("base64")}`;
    DotLottie.setWasmUrl(url);
    return url;
  });
  return engine;
};

/**
 * Draws a few pictures in another thread, stopped when they take too long: no count made
 * beforehand foresees every file, and here nothing could interrupt the player.
 */
async function tryOut(wasm: string, data: string, width: number, height: number): Promise<void> {
  const trial = new Worker(new URL("./lottie-trial.mjs", import.meta.url), {
    workerData: { wasm, data, width, height, pictures: TRIAL_PICTURES },
    execArgv: [],
    // What the player says of a bad file is not for the user.
    stdout: true,
    stderr: true,
  });
  let timer: NodeJS.Timeout | undefined;
  try {
    await new Promise<void>((done, fail) => {
      trial.on("message", (step) => {
        if (step === "drawn") return done();
        const tooSlow = () => fail(new Error(tr("too slow to draw", "elle est trop longue à dessiner")));
        timer = setTimeout(tooSlow, TRIAL_MS);
      });
      trial.on("error", () => fail(unreadable()));
      trial.on("exit", () => fail(unreadable()));
    });
  } finally {
    clearTimeout(timer);
    await trial.terminate();
  }
}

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
    /** What to know about a file that is drawn all the same. */
    readonly warning?: string,
  ) {}

  /** Checks the file and tries it. It takes memory from the first `draw` on only. */
  static async load(path: string, w: number, h: number): Promise<LottieLayer> {
    let doc: Json;
    let data: string;
    try {
      doc = await read(path);
      // The document that was checked, not the text it comes from: where a key is given twice,
      // the player would act on the first value, and the check saw the second.
      data = JSON.stringify(doc);
    } catch (e) {
      // Nested too deep to be walked through.
      throw e instanceof RangeError ? tooHeavy() : e;
    }
    const [width, height] = [Math.round(w), Math.round(h)];
    await tryOut(await localEngine(), data, width, height);
    const surface = { width: 1, height: 1 };
    const player = new DotLottie({ canvas: surface, autoplay: false, useFrameInterpolation: true });
    const fps = doc.fr as number;
    const duration = ((doc.op as number) - ((doc.ip as number | undefined) ?? 0)) / fps;
    const warning = missesFont(doc)
      ? tr(
          "its text has no font in the file: it is drawn with another one, and letters may be missing",
          "son texte n'a pas sa police dans le fichier : il est dessiné avec une autre, et des lettres peuvent manquer",
        )
      : undefined;
    const layer = new LottieLayer(player, surface, data, width, height, fps, duration, warning);
    try {
      await new Promise<void>((done, fail) => {
        player.addEventListener("ready", () => done());
        player.addEventListener("loadError", () => fail(unreadable()));
      });
      layer.picture(0);
      layer.close();
    } catch (e) {
      layer.destroy();
      throw e;
    }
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

  /** Lets the player go, for good. */
  destroy(): void {
    try {
      this.close();
      this.player.destroy();
    } catch {
      // A player that failed may refuse: there is nothing left to save.
    }
  }

  private show(data: string, width: number, height: number): void {
    Object.assign(this.surface, { width, height });
    this.player.load({ data, autoplay: false, useFrameInterpolation: true });
  }

  private picture(seconds: number): Canvas {
    try {
      return this.drawn(seconds);
    } catch {
      // The player's own words (« unreachable ») say nothing to the user.
      throw unreadable();
    }
  }

  private drawn(seconds: number): Canvas {
    if (!this.open) {
      this.show(this.data, this.w, this.h);
      if (!this.player.isLoaded) throw new Error("not loaded");
      this.open = { canvas: createCanvas(this.w, this.h), pixels: new ImageData(this.w, this.h) };
    }
    const { open, player } = this;
    const frame = Math.min(Math.max(0, seconds * this.fps), Math.max(0, player.totalFrames - 1));
    if (open.frame !== frame) {
      player.setFrame(frame);
      const drawn = player.buffer;
      if (drawn?.length !== open.pixels.data.length) throw new Error("nothing drawn");
      open.pixels.data.set(drawn);
      open.canvas.getContext("2d").putImageData(open.pixels, 0, 0);
      open.frame = frame;
    }
    return open.canvas;
  }
}
