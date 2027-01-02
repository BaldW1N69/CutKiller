/**
 * Another place around the person, and gags in it. Never placed by the tool on its own: only what
 * was asked for, on the words it was asked for.
 */

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { runWorker } from "@cutkiller/analyze";
import {
  type Box,
  clipEnd,
  type Edl,
  type Gag,
  type Graphic,
  type PassContext,
  profileSafeArea,
  sortedClips,
  tr,
} from "@cutkiller/core";
import { confinePath } from "@cutkiller/media";
import {
  CAPTION_GAP,
  captionZone,
  depthSpans,
  faceBoxes,
  matteName,
  placeOf,
  spokenWords,
} from "@cutkiller/motion";
import { modelShape, pictureShape } from "@cutkiller/render";
import { z } from "zod";
import { cutPerson, inWindow, type Matte, onePerson, without } from "./depth";
import { heard } from "./things";

export type DecorGraphic = Extract<Graphic, { type: "decor" }>;

const Word = z.number().int().min(0);
const Src = z.string().min(1).max(1024);
/** A gag as it is asked for: a thing, on the words it goes with. */
export const GagAskSchema = z.strictObject({
  fromWord: Word.describe("Number of the word it comes in on"),
  toWord: Word.optional().describe("It leaves before this word. Left out: with the decor"),
  as: z
    .enum(["photo", "model", "panel", "words"])
    .default("photo")
    .describe(
      "model: a real object in 3D (.glb, from find_object), the best looking; panel: a picture or screenshot on a slab that stands in the place; words: one or two words in thick letters; photo: a thing cut out of its photo, flat, when there is no model of it",
    ),
  src: Src.optional().describe(
    "model: the .glb; panel: the picture; photo: photo of the thing (it is cut out of it) or transparent PNG. Path relative to the EDL, or absolute",
  ),
  text: z.string().min(1).max(16).optional().describe("words: what they say, in the language spoken"),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional()
    .describe("words: their colour; left out: that of the edit"),
  frame: z.enum(["card", "photo", "phone"]).default("card").describe("panel: what it looks like"),
  turn: z.number().min(-360).max(360).default(0).describe("model: degrees that show its good side"),
  side: z
    .enum(["left", "right", "top"])
    .describe("Side of the person, as seen on screen; top: above their head, partly behind it (words)"),
  front: z.boolean().default(false).describe("In front of the person rather than behind"),
  size: z.enum(["small", "medium", "large"]).default("medium"),
  enter: z
    .enum(["rise", "side", "pop", "fly", "drop"])
    .default("rise")
    .describe(
      "fly: thrown from beside the camera, turning over; drop: falls and bounces; both shake the picture: for the strong moments. pop: grows as it turns; side, rise: slides in",
    ),
  burst: z
    .enum(["none", "confetti", "sparks", "dust"])
    .default("none")
    .describe("What flies off as it arrives: once or twice in a video, dust with drop"),
  credit: z.string().max(300).optional().describe("Author and licence of the picture"),
});
export type GagAsk = z.infer<typeof GagAskSchema>;
export const DecorAskSchema = z.strictObject({
  fromWord: Word,
  toWord: Word.describe("The decor lasts until this word, left out; the number of words: until the end"),
  src: Src.describe(
    "Film (or picture) of the place, without anybody in front: path relative to the EDL, or absolute",
  ),
  inS: z.number().min(0).optional().describe("Second of the film it starts at"),
  enter: z
    .enum(["cut", "lift", "whip"])
    .default("cut")
    .describe(
      "lift: the place they were filmed in goes up like a stage set; whip: the camera swings fast to it, good from one decor to the next; cut: at once",
    ),
  credit: z.string().max(300).optional().describe("Author and licence of the film"),
  gags: z.array(GagAskSchema).max(8).default([]),
});
export type DecorAsk = z.infer<typeof DecorAskSchema>;

/** Longest and shortest decor (s): cutting a person out takes some 0.4 s a picture. */
const LENGTH_S = [1, 40] as const;
/** Shortest gag (s): it comes in, is seen, and leaves. */
const GAG_S = 1;
/** The ends of a decor move to a cut this near (s). */
const NEAR_CUT_S = 0.27;
/** Longer side of a gag, of the frame's shorter side. */
const SIZE = { small: 0.38, medium: 0.58, large: 0.85 };
/** Least part of a gag behind them that is seen. */
const SEEN = 0.55;
/** Words are read whole: at most the foot of a letter behind the head. */
const READ = 0.93;
/** Columns the frame is looked at in. */
const COLUMNS = 48;
const ID = "decor-";

/** Where the person starts from the top in each column of the frame, at some moments of these frames. */
export function outlines(
  edl: Edl,
  g: Pick<DecorGraphic, "fromFrame" | "toFrame">,
  matte: Matte,
  from: number,
  to: number,
): number[][] {
  const spans = depthSpans(edl, g.fromFrame, g.toFrame) ?? [];
  return matte.profiles.flatMap(({ frame, top }) => {
    const f = g.fromFrame + frame;
    const span = spans.find((s) => f >= s.from && f < s.from + s.frames);
    if (!span || f < from || f >= to) return [];
    const place = placeOf(edl, span.clip, f, f);
    const [x0] = place(0, 0);
    const [x1] = place(1, 1);
    return [
      Array.from({ length: COLUMNS }, (_, c) => {
        const u = ((c + 0.5) / COLUMNS - x0) / (x1 - x0);
        const at = top[Math.floor(u * top.length)];
        return u < 0 || at === undefined || at >= 1 ? 1 : place(0, at)[1];
      }),
    ];
  });
}

/** How much of a box is on screen and not hidden by the person, at the worst moment. */
export function seenOf(b: Box, people: readonly number[][]): number {
  const [top, foot] = [Math.max(0, b.y), Math.min(1, b.y + b.h)];
  const share = (person: readonly number[]) => {
    let sum = 0;
    person.forEach((y, c) => {
      const w = Math.min(b.x + b.w, (c + 1) / COLUMNS) - Math.max(b.x, c / COLUMNS);
      if (w > 0) sum += w * Math.max(0, Math.min(foot, y) - top);
    });
    return sum / (b.w * b.h);
  };
  return Math.min(...people.map(share));
}

const meets = (a: Box, b: Box, air = 0) =>
  a.x < b.x + b.w + air && b.x < a.x + a.w + air && a.y < b.y + b.h + air && b.y < a.y + a.h + air;

/**
 * Where a gag stands: the largest it can be, up to what was asked, clear of the face and of the
 * captions in front, seen for the most part and standing behind them otherwise. A reason when nowhere.
 */
export function gagBox(
  edl: Edl,
  ctx: PassContext,
  gag: {
    side: "left" | "right" | "top";
    front: boolean;
    /** Things in 3D may hang in the air. */
    as?: GagAsk["as"];
    size: keyof typeof SIZE;
    fromFrame: number;
    toFrame: number;
  },
  /** Width / height of the thing. */
  shape: number,
  people: readonly number[][],
  taken: readonly Box[] = [],
): Box | string {
  const { width: W, height: H } = edl.output;
  const faces = faceBoxes(edl, ctx.analysis, gag.fromFrame, gag.toFrame);
  if (!faces?.length || people.length === 0) return tr("the face was not found", "visage non trouvé");
  const chin = Math.max(...faces.map((f) => f.y + f.h));
  const middle = faces.reduce((s, f) => s + f.x + f.w / 2, 0) / faces.length;
  const safe = profileSafeArea(ctx.profile);
  const zone = captionZone(edl, ctx, gag.fromFrame, gag.toFrame);
  const hangs = gag.as !== undefined && gag.as !== "photo";
  const large = SIZE[gag.size] * Math.min(W, H);
  const mine = (b: Box) =>
    gag.side === "top" || (gag.side === "left" ? b.x + b.w / 2 < middle : b.x + b.w / 2 > middle);
  for (let k = 1; k >= 0.45; k -= 0.05) {
    const w = (k * large * Math.min(1, shape)) / W;
    const h = (k * large * Math.min(1, 1 / shape)) / H;
    // From the edge inwards: a little out of the frame, as things in a room are.
    const xs =
      gag.side === "top"
        ? [Math.min(0.97 - w, Math.max(0.03, middle - w / 2)), (1 - w) / 2]
        : [-0.12, -0.06, 0, 0.05, 0.1, 0.15].map((out) => (gag.side === "left" ? out : 1 - w - out));
    let best: { b: Box; score: number } | undefined;
    for (const x of xs) {
      const feet = gag.front
        ? [zone ? zone.y - CAPTION_GAP : 1 - safe.bottom, 1 - safe.bottom, 1.04]
        : Array.from({ length: hangs ? 26 : 16 }, (_, i) => chin - (hangs ? 0.6 : 0.1) + 0.05 * i).filter(
            (y) => y <= 1.05,
          );
      for (const foot of feet) {
        const b = { x, y: foot - h, w, h };
        if (!mine(b) || b.y < safe.top || taken.some((o) => meets(b, o, -0.03))) continue;
        if (gag.front) {
          if (faces.some((f) => meets(b, f, 0.015)) || (zone && meets(b, zone))) continue;
          const score = Math.min(1, x + w) - Math.max(0, x) + (foot < 1 ? 0.1 : 0);
          if (!best || score > best.score) best = { b, score };
          continue;
        }
        // It stands behind them, or on the ground: never in the air.
        const c = Math.min(
          COLUMNS - 1,
          Math.max(0, Math.floor((gag.side === "left" ? b.x + 0.75 * w : b.x + 0.25 * w) * COLUMNS)),
        );
        const stands = hangs || foot >= 0.98 || people.every((p) => (p[c] as number) < foot - 0.02);
        const seen = seenOf(b, people);
        if (!stands || seen < (gag.as === "words" ? READ : SEEN)) continue;
        // The nearer to the face, the more it goes with what is said.
        const score = seen - 0.8 * Math.abs(b.y + h / 2 - (chin - 0.1));
        if (!best || score > best.score) best = { b, score };
      }
    }
    if (best) return best.b;
  }
  return gag.front
    ? tr(
        "no room in front without covering the face or the captions",
        "pas de place devant sans couvrir le visage ou les sous-titres",
      )
    : tr("it would be hidden behind the person", "il serait caché derrière la personne");
}

interface Cutout {
  width: number;
  height: number;
  cut: boolean;
}

export interface DecorResult {
  edl: Edl;
  placed: DecorGraphic[];
  /** What could not be done, in the words of the user's language. */
  refused: string[];
  /** Drawings that were taken out or set flat for a decor. */
  changed: string[];
}

/** Sets the decors asked for, in place of those of the call before. */
export async function setDecors(
  before: Edl,
  ctx: PassContext,
  edlPath: string,
  asks: readonly DecorAsk[],
  work: <T>(task: string, request: unknown) => Promise<T> = (task, request) =>
    runWorker(task as "matte", request),
): Promise<DecorResult> {
  const base = dirname(resolve(edlPath));
  const { fps } = before.output;
  let edl = before.graphics
    .filter((g) => g.type === "decor" && g.id.startsWith(ID))
    .reduce((e, g) => without(e, g.id), before);
  const words = spokenWords(
    edl.captions.flatMap((c) => c.words).sort((a, b) => a.fromFrame - b.fromFrame),
    ctx,
  );
  const clips = sortedClips(edl.video[0]?.clips ?? []);
  const last = Math.max(0, ...clips.map((c) => clipEnd(c, fps)));
  const cuts = [0, ...clips.map((c) => clipEnd(c, fps))];
  const near = (f: number) => {
    const cut = cuts.reduce((a, b) => (Math.abs(b - f) < Math.abs(a - f) ? b : a));
    return Math.abs(cut - f) <= NEAR_CUT_S * fps ? cut : f;
  };
  const at = (word: number) => words[word]?.fromFrame ?? last;
  const placed: DecorGraphic[] = [];
  const refused: string[] = [];
  const changed: string[] = [];
  const file = (src: string) => {
    const path = confinePath(resolve(base, src));
    if (!existsSync(path)) throw new Error(tr(`file not found: ${src}`, `fichier introuvable : ${src}`));
    return path;
  };

  /** The file a gag is drawn from, relative to the EDL, and its shape; none when it is cut by its photo. */
  const thingOf = async (gag: GagAsk): Promise<{ src?: string; shape?: number }> => {
    // Capitals and small letters, one with the other: near enough to look for a place.
    if (gag.as === "words") return { shape: (0.62 * (gag.text ?? "").length) / 0.95 };
    const src = file(gag.src ?? "");
    if (gag.as === "model") return { src: gag.src ?? "", shape: await modelShape(src, gag.turn) };
    if (gag.as === "panel") return { src: gag.src ?? "", shape: await pictureShape(src) };
    const key = createHash("sha256").update(src).digest("hex").slice(0, 12);
    const name = basename(src)
      .replace(/\.\w+$/, "")
      .slice(0, 40);
    const out = `gags/${name}-${key}.png`;
    const thing = await work<Cutout>("cutout", { path: src, out: confinePath(join(base, out)) });
    return { src: out, ...(!thing.cut && { shape: thing.width / thing.height }) };
  };

  for (const [i, ask] of [...asks].sort((a, b) => a.fromWord - b.fromWord).entries()) {
    const name = `${ID}${String(i + 1).padStart(2, "0")}`;
    const no = (why: string) => refused.push(`${name} (${basename(ask.src)}) : ${why}`);
    try {
      if (ask.fromWord >= words.length || ask.toWord <= ask.fromWord) {
        no(tr(`the edit has ${words.length} words`, `le montage a ${words.length} mots`));
        continue;
      }
      const span = { fromFrame: near(at(ask.fromWord)), toFrame: near(at(ask.toWord)) };
      const seconds = (span.toFrame - span.fromFrame) / fps;
      if (seconds < LENGTH_S[0] || seconds > LENGTH_S[1]) {
        no(
          tr(
            `${seconds.toFixed(1)} s: between ${LENGTH_S.join(" and ")} s`,
            `${seconds.toFixed(1)} s : entre ${LENGTH_S.join(" et ")} s`,
          ),
        );
        continue;
      }
      if (placed.some((p) => p.fromFrame < span.toFrame && span.fromFrame < p.toFrame)) {
        no(tr("another decor is there", "un autre décor est déjà là"));
        continue;
      }
      if (inWindow(depthSpans(edl, span.fromFrame, span.toFrame) ?? [])) {
        no(
          tr("the face is too close to stand in a decor", "le visage est trop près pour tenir dans un décor"),
        );
        continue;
      }
      const matteFile = matteName(edl, span.fromFrame, span.toFrame);
      if (!matteFile || !onePerson(edl, ctx, span)) {
        no(tr("one person, and only one, must be on screen", "il faut une personne à l'écran, et une seule"));
        continue;
      }
      file(ask.src);
      console.error(tr(`… cutting the person out for ${name}`, `… détourage pour ${name}`));
      const matte = await cutPerson(edl, span, join(base, "mattes", matteFile), base, (r) =>
        work<Matte>("matte", r),
      );
      if (typeof matte === "string") {
        no(matte);
        continue;
      }
      const g: DecorGraphic = {
        id: name,
        type: "decor",
        ...span,
        stand: { matte: `mattes/${matteFile}`, shift: 0, scale: 1, x: 0 },
        src: ask.src,
        ...(ask.inS !== undefined && { in: ask.inS }),
        enter: ask.enter,
        leave: "cut",
        gags: [],
        ...(ask.credit && { credit: ask.credit }),
        why: {
          kind: "asked",
          note: words
            .slice(ask.fromWord, ask.toWord)
            .map((w) => w.text)
            .join(" ")
            .slice(0, 300),
        },
      };
      // A drawing with its own cut-out would show them twice, in two lights; and one the tool put in
      // place of the shot would hide what was asked for.
      const freed = freeShot(
        edl,
        g,
        (x) =>
          x.id.startsWith("auto-") &&
          ((x.type === "title" && x.style === "full") || (x.type === "motion" && x.zone === "full")),
      );
      edl = freed.edl;
      changed.push(...freed.changed);
      for (const [n, gag] of ask.gags.entries()) {
        const not = (why: string) =>
          refused.push(`${name}, gag ${n + 1} (${basename(gag.src ?? gag.text ?? gag.as)}) : ${why}`);
        try {
          if (gag.as === "words" ? !gag.text : !gag.src) {
            not(
              gag.as === "words"
                ? tr("« text » is missing", "« text » manque")
                : tr("« src » is missing", "« src » manque"),
            );
            continue;
          }
          const fromFrame = Math.max(g.fromFrame, at(gag.fromWord));
          const toFrame = Math.min(g.toFrame, gag.toWord === undefined ? g.toFrame : at(gag.toWord));
          if (toFrame - fromFrame < GAG_S * fps) {
            not(tr("less than a second inside its decor", "moins d'une seconde pendant son décor"));
            continue;
          }
          const { src, shape } = await thingOf(gag);
          if (shape === undefined) {
            not(tr("the thing is cut by the edge of its photo", "l'objet est coupé par le bord de sa photo"));
            continue;
          }
          const timed = { ...gag, fromFrame, toFrame };
          const others = g.gags.filter(
            (x) => x.fromFrame < toFrame && fromFrame < x.toFrame && x.front === gag.front,
          );
          const box = gagBox(
            edl,
            ctx,
            timed,
            shape,
            outlines(edl, g, matte, fromFrame, toFrame),
            others.map((x) => x.box),
          );
          if (typeof box === "string") {
            not(box);
            continue;
          }
          const says = words
            .filter((w) => w.fromFrame >= fromFrame && w.fromFrame < toFrame)
            .map((w) => w.text);
          const made: Gag = {
            as: gag.as,
            ...(src && { src }),
            ...(gag.as === "words" && { text: gag.text, ...(gag.color && { color: gag.color }) }),
            frame: gag.frame,
            turn: gag.turn,
            says: says.join(" ").slice(0, 300),
            box,
            front: gag.front,
            enter: gag.enter,
            burst: gag.burst,
            fromFrame,
            toFrame,
            ...(gag.credit && { credit: gag.credit }),
          };
          g.gags.push(made);
        } catch (e) {
          not((e as Error).message.split("\n")[0] ?? "");
        }
      }
      // The camera leaves a place as it comes to the next.
      const before = placed.at(-1);
      if (g.enter === "whip" && before && before.toFrame === g.fromFrame) before.leave = "whip";
      edl = { ...edl, graphics: [...edl.graphics, g].sort((a, b) => a.fromFrame - b.fromFrame) };
      // A change of place is a strong moment: one soft sound, that of the edit; the gags make none.
      if (g.fromFrame > 0) edl = heard(edl, g);
      placed.push(g);
    } catch (e) {
      no((e as Error).message.split("\n")[0] ?? "");
    }
  }
  return { edl, placed, refused, changed };
}

/** The edit without the drawings that show the person of these frames again, nor `also`; which ones they were. */
export function freeShot(
  before: Edl,
  span: { fromFrame: number; toFrame: number },
  also: (g: Graphic) => boolean = () => false,
): { edl: Edl; changed: string[] } {
  let edl = before;
  const changed: string[] = [];
  for (const x of before.graphics) {
    if (x.fromFrame >= span.toFrame || span.fromFrame >= x.toFrame) continue;
    const own = x.type === "space" || ((x.type === "title" || x.type === "motion") && (x.depth ?? x.aside));
    if (!own && !also(x)) continue;
    changed.push(x.id);
    if (x.type === "space" || x.id.startsWith("auto-")) edl = without(edl, x.id);
    else edl = { ...edl, graphics: edl.graphics.map((y) => (y.id === x.id ? flat(y) : y)) };
  }
  return { edl, changed };
}

/** A drawing as it is without its person. */
function flat(g: Graphic): Graphic {
  if (g.type !== "title" && g.type !== "motion") return g;
  const { depth: _, aside: __, ...rest } = g;
  return rest as Graphic;
}

/** What `place_decor` did, for whoever asked. */
export function decorText(
  { edl, placed, refused, changed }: DecorResult,
  asked: number,
  path: string,
): string {
  const s = (f: number) => (f / edl.output.fps).toFixed(1);
  return [
    `${placed.length} decor(s) placed of the ${asked} asked for: ${path}`,
    ...(asked > 0 && placed.length === 0 ? ["Nothing was changed in the EDL."] : []),
    ...placed.flatMap((g) => [
      `- ${g.id} ${s(g.fromFrame)}–${s(g.toFrame)} s, ${g.src}`,
      ...g.gags.map(
        (x) =>
          `  - ${x.front ? "in front" : "behind"} ${s(x.fromFrame)}–${s(x.toFrame)} s, ${x.text ?? x.src}: « ${x.says ?? ""} »`,
      ),
    ]),
    ...(changed.length > 0
      ? [`Taken out, or drawn flat when made by hand (they had their own cut-out): ${changed.join(", ")}`]
      : []),
    ...(refused.length > 0 ? ["Refused:", ...refused.map((r) => `- ${r}`)] : []),
  ].join("\n");
}

/** The decors asked for in a JSON file, for the command line. */
export async function readAsks(path: string): Promise<DecorAsk[]> {
  return z
    .array(DecorAskSchema)
    .max(20)
    .parse(JSON.parse(await readFile(path, "utf8")));
}
