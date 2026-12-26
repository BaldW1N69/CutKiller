/**
 * Places the animations on the timeline: those asked for first, then what the rules found, the
 * strongest first, with the rhythm of the profile (`graphics.motion`), and never over a face, a
 * caption on screen, a transition or a picture.
 */
import {
  type Box,
  type ChoiceContent,
  cueCount,
  type Diagnostic,
  dominantLanguage,
  type Edl,
  edlDurationFrames,
  firstDrawn,
  type Graphic,
  GraphicSchema,
  type Moment,
  type MotionChoice,
  type MotionContent,
  motionText,
  type PassContext,
  profileSafeArea,
  tr,
} from "@cutkiller/core";
import { aboveEyes, EYES, EYES_SEEN } from "./free-side";
import { type TitleLine, titleLines } from "./phrases";
import {
  busySpans,
  crowded,
  cutHold,
  isAuto,
  LAST_WORD_S,
  motionOn,
  offBeat,
  overlap,
  passesBehind,
  readableFrom,
  readingS,
  type Span,
  sentenceEnd,
  sentenceLimit,
  sentenceStart,
  themed,
} from "./rhythm";
import { bare, readable } from "./spoken-numbers";
import { cuesFor, unspoken } from "./truth";
import { type SpokenWord, spokenWords } from "./versus";
import { boxesMeet, CAPTION_GAP, captionZone, faceBoxes, freeBox, fullBox, obstacles } from "./zone";

export { modelOf, readingS } from "./rhythm";

/** It comes in this long before its first word… */
const LEAD_S = 0.2;
/** (a counter climbs as its number is said) */
const COUNTER_LEAD_S = 0.1;
/** …no sooner than this before its first cue… */
const EARLY_S = 1;
/** …nor this long before the first thing it draws: a panel with nothing on it is a hole… */
const EMPTY_S = 0.35;
/** …and stays this long after its last word… */
const HOLD_S = 0.5;
/** …or its last cue: what is read is seen whole, a figure or a drawing comes in at once. */
const holdS = (content: MotionChoice["content"]): number =>
  isMotion(content) || content.model === "phrase" ? LAST_WORD_S : 0.8;
/** Longest time held for a long range of words with nothing new coming in. */
const LONGEST_S = 6;
/** Time on screen of what is asked for by hand without a duration. */
const MANUAL_S = 2;

/** The reason something is not placed. */
type No = { no: string };
const no = (en: string, fr: string): No => ({ no: tr(en, fr) });
const isNo = <T extends object>(x: T | No): x is No => "no" in x;

/** Models only drawn over the shot: they point at it, or name who is in it. */
const NEVER_FULL: ReadonlySet<string> = new Set(["annotate", "lower-third"]);

/** Shape (width / height) and least width and height of a drawing over the shot, in shorter sides. */
export function shape(c: MotionContent): { aspect: number; w: number; h: number } {
  switch (c.model) {
    case "swap":
      return { aspect: 2.4, w: 0.6, h: 0.16 };
    case "annotate":
      return { aspect: 2, w: 0.6, h: 0.25 };
    case "chart":
      return { aspect: 1.3, w: 0.55, h: 0.4 };
    case "ring":
      return { aspect: 1, w: 0.35, h: 0.35 };
    case "checklist": {
      const rows = c.items.length + (c.title ? 1 : 0);
      return { aspect: Math.max(1, 3.6 / rows), w: 0.5, h: 0.09 * rows };
    }
    case "quote":
      return { aspect: 1.5, w: 0.6, h: 0.36 };
    case "headline":
      return { aspect: 1.8, w: 0.6, h: 0.26 };
    case "lower-third":
      return { aspect: 3, w: 0.5, h: 0.12 };
  }
}

/** Whether a box is at least this large, in shorter sides of the frame. */
function largeEnough(edl: Edl, box: Box, least: { w: number; h: number }): boolean {
  const { width: W, height: H } = edl.output;
  const side = Math.min(W, H);
  return box.w * W >= least.w * side && box.h * H >= least.h * side;
}

/** A free box at least this large (in shorter sides of the frame). */
export function roomFor(
  edl: Edl,
  ctx: PassContext,
  at: Span,
  s: { aspect: number; w: number; h: number },
): Box | undefined {
  const box = freeBox(edl, ctx, at.fromFrame, at.toFrame, s.aspect);
  return box && largeEnough(edl, box, s) ? box : undefined;
}

/**
 * Room for a title over the shot; the captions step aside while it is on. In a tall frame, only
 * for one `marked` on purpose: what is left under the chin is too small to be read on a phone.
 */
export const titleRoom = (edl: Edl, ctx: PassContext, at: Span, lines: number, marked = false) =>
  marked || edl.output.width > edl.output.height
    ? roomFor({ ...edl, captions: [] }, ctx, at, { aspect: 1.9, w: 0.5, h: 0.05 + 0.08 * lines })
    : undefined;

/** The name of who is on screen: at the bottom left, above the captions when there are some. */
function lowerThird(edl: Edl, ctx: PassContext, at: Span): Box | undefined {
  const safe = profileSafeArea(ctx.profile);
  const wide = edl.output.width > edl.output.height;
  const h = wide ? 0.2 : 0.14;
  const box = { x: safe.left, y: 1 - safe.bottom - h, w: wide ? 0.5 : 1 - safe.left - safe.right, h };
  const captions = captionZone(edl, ctx, at.fromFrame, at.toFrame);
  if (captions && boxesMeet(box, captions)) box.y = captions.y - CAPTION_GAP - h;
  const blocks = obstacles(edl, ctx, at.fromFrame, at.toFrame);
  return blocks && box.y >= safe.top && !blocks.some((b) => boxesMeet(box, b)) ? box : undefined;
}

/** What to show, when, and since when each of its parts. */
interface Draft extends Span {
  content: ChoiceContent;
  origin: "rules" | "claude" | "manual";
  cues: number[];
  note: string;
}

/** Shape and least size of a Lottie animation, whose file is not read here. */
const LOTTIE_ROOM = { aspect: 1, w: 0.25, h: 0.25 };

const isMotion = (c: ChoiceContent): c is MotionContent =>
  c.model !== "phrase" && c.model !== "number" && c.model !== "lottie";
const split = (t: string) => t.split(/\s+/).filter(Boolean);

/** The texts a content shows. */
const shown = (c: ChoiceContent): string[] =>
  isMotion(c)
    ? motionText(c)
    : c.model === "phrase"
      ? [c.text]
      : c.model === "lottie"
        ? []
        : [`${c.prefix}${c.value}${c.suffix}`, ...(c.label ? [c.label] : [])];

/** Frame the first thing of a content is drawn, when it comes in at `from`. */
const firstShown = (c: ChoiceContent, from: number, cues: readonly number[]): number =>
  isMotion(c) ? firstDrawn(c, from, cues) : c.model === "phrase" ? (cues[0] ?? from) : from;

/**
 * When a content comes in and goes, from its words, or from the time asked for. What shows nothing
 * before its first word comes in just before it, over the shot as in full: one rule everywhere.
 */
function timed(
  edl: Edl,
  ctx: PassContext,
  words: readonly SpokenWord[],
  asked: Omit<MotionChoice, "origin"> & { origin: Draft["origin"] },
): (Draft & { range: [number, number] | undefined }) | No {
  const { content, origin, atS, durationS } = asked;
  const fps = edl.output.fps;
  const total = edlDurationFrames(edl);
  const manual = origin === "manual";
  const frames = (s: number) => Math.round(s * fps);
  const read = Math.ceil(readingS(shown(content)) * fps);
  let range: [number, number] | undefined;
  if (asked.wordFrom !== undefined) {
    range = [asked.wordFrom, asked.wordTo ?? asked.wordFrom + 1];
    if (range[0] < 0 || range[1] <= range[0] || range[1] > words.length)
      return no("no such words in the edit", "ces mots ne sont pas dans le montage");
  } else if (atS === undefined) return no("neither words nor time", "ni mots ni instant");
  else {
    const at = { fromFrame: frames(atS), toFrame: frames(atS + (durationS ?? read / fps)) };
    const inside = words.flatMap((w, i) => (overlap(w, at) ? [i] : []));
    range = inside.length > 0 ? [inside[0] as number, (inside.at(-1) as number) + 1] : undefined;
  }
  const count = isMotion(content)
    ? cueCount(content)
    : content.model === "phrase"
      ? split(content.text).length
      : content.model === "lottie"
        ? 0
        : 1;
  let cues = range ? cuesFor(content, words, ...range) : [];

  let from = frames(atS ?? 0);
  if (atS === undefined && range) {
    const first = (words[range[0]] as SpokenWord).fromFrame;
    const cue = cues[0] ?? first;
    from = isMotion(content)
      ? Math.max(first, cue - frames(EARLY_S)) - frames(LEAD_S)
      : cue - frames(content.model === "number" ? COUNTER_LEAD_S : LEAD_S);
    from = Math.max(0, from, firstShown(content, from, cues) - frames(LEAD_S));
  }
  let to = from + frames(MANUAL_S);
  if (durationS !== undefined) to = from + frames(durationS);
  else if (content.model === "number") to = from + frames(ctx.profile.graphics.durationS);
  else if (range && atS === undefined)
    to = Math.max(
      (cues.at(-1) ?? from) + frames(holdS(content)),
      Math.min((words[range[1] - 1] as SpokenWord).toFrame + frames(HOLD_S), from + frames(LONGEST_S)),
    );
  if (durationS === undefined) to = Math.max(to, from + read);
  // By hand, a duration is an order, and what is asked for stays long enough to be read.
  // The last word of a title is seen, then the whole of it.
  const seen = content.model === "phrase" && range ? (cues.at(-1) ?? from) + frames(LAST_WORD_S) : 0;
  if (durationS === undefined) to = Math.max(to, seen);
  const limit = range ? Math.max(seen, sentenceLimit(words, range[1] - 1, fps)) : total;
  to = Math.min(
    total,
    to,
    manual ? (durationS === undefined && atS === undefined ? Math.max(limit, from + read) : total) : limit,
  );
  if (range && atS === undefined && durationS === undefined) {
    // What comes next cuts the hold short, when there is still the time to see it all.
    const next = busySpans(edl, ctx).filter((b) => !manual || b.what !== "teaser");
    const last = frames(holdS(content));
    const at = { said: (words[range[1] - 1] as SpokenWord).toFrame, seen: (cues.at(-1) ?? from) + last };
    const cut = cutHold(to, at, next, fps);
    if (cut - (manual ? from : readableFrom(from, cut, read, fps)) >= read) to = cut;
  }
  if (!manual && atS === undefined) from = readableFrom(from, to, read, fps);
  if (to <= from) return no("outside of the edit", "hors du montage");
  if (!manual && to - from < read)
    return no("not on screen long enough to be read", "pas assez longtemps à l'écran pour être lu");

  const fits = cues.length === count && cues.every((f) => f >= from && f < to);
  if (!fits) {
    if (atS === undefined && !manual)
      return no("its last words come too late", "ses derniers mots arrivent trop tard");
    // Not on its words: one after the other.
    const lead = Math.min(frames(LEAD_S), Math.floor((to - from) / 4));
    const step = Math.max(
      1,
      Math.min(frames(0.5), Math.floor(((to - from - lead) * 0.7) / Math.max(1, count))),
    );
    cues = Array.from({ length: count }, (_, i) => from + lead + i * step);
    if ((cues.at(-1) ?? from) >= to)
      return no("too short for what it shows", "trop court pour ce qu'elle montre");
  }
  // In sooner to be read, or at a time asked for: its first part does not wait for its word.
  const empty = Math.floor(EMPTY_S * fps);
  if (firstShown(content, from, cues) - from > empty) cues[0] = from + empty;
  const note =
    asked.note ??
    (range
      ? words
          .slice(...range)
          .map((w) => w.text)
          .join(" ")
          .slice(0, 200)
      : "");
  return { content, origin, fromFrame: from, toFrame: to, cues, note, range };
}

/** Whether a content shows a number, a name or a quote. */
const toCheck = (c: ChoiceContent): boolean =>
  ["ring", "chart", "number", "quote", "lower-third"].includes(c.model) || /\p{N}/u.test(shown(c).join(" "));

/** What Claude asks to show and nobody says, or a form it may not use here; undefined when all is well. */
function untrue(
  ctx: PassContext,
  words: readonly SpokenWord[],
  c: ChoiceContent,
  range: [number, number] | undefined,
  language: string | undefined,
  fps: number,
): string | undefined {
  // It shows nothing that could be said.
  if (c.model === "lottie") return undefined;
  if (c.model === "headline" && c.kicker && ctx.profile.format.kind === "short")
    return tr("no « kicker » in a Short", "pas de « kicker » dans un Short");
  if (language !== undefined && readable(language).length === 0 && toCheck(c))
    return tr(
      `numbers, names and quotes cannot be checked in this language (« ${language} »): ask for it by hand`,
      `chiffres, noms et citations ne peuvent pas être vérifiés dans cette langue (« ${language} ») : à demander à la main`,
    );
  if (!range)
    return tr("nothing is said there to check it against", "rien n'est dit à cet instant pour la vérifier");
  // A name may be said once, long before the quote or the person comes on screen.
  const anywhere = c.model === "quote" || c.model === "lower-third";
  const said = anywhere
    ? words
    : words.slice(sentenceStart(words, range[0], fps), sentenceEnd(words, range[1] - 1, fps) + 1);
  const missing = unspoken(c, said, language);
  if (missing.length === 0) return undefined;
  const list = missing.map((m) => `« ${m} »`).join(", ");
  return tr(`not said: ${list}`, `non dit : ${list}`);
}

/**
 * Captions on screen meanwhile that say nothing more than what is shown; or little more
 * (half their words at most) when most of their time is under the animation: the same words twice, in two
 * sizes, is the first thing one sees.
 */
export function repeated(edl: Edl, at: Span, texts: readonly string[]): string[] {
  const words = (t: string) =>
    t
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
  const all = new Set(texts.flatMap(words));
  return edl.captions
    .filter((c) => overlap(c, at))
    .filter((c) => {
      const said = c.words.flatMap((w) => words(w.text));
      const shown = said.filter((w) => all.has(w)).length;
      const under = Math.min(c.toFrame, at.toFrame) - Math.max(c.fromFrame, at.fromFrame);
      return shown > 0 && shown >= said.length * (under >= (c.toFrame - c.fromFrame) / 2 ? 0.5 : 1);
    })
    .map((c) => c.id);
}

/** Width of a figure, and of a letter of the label under it, in sizes of the number. */
const DIGIT_W = 0.62;
const LABEL_W = 0.32;
/** Smallest counter, in shorter sides of the frame. */
const COUNTER_MIN = 0.07;

/** What a counter shows. */
type Figure = Pick<
  Extract<ChoiceContent, { model: "number" }>,
  "value" | "decimals" | "prefix" | "suffix" | "label"
>;

/**
 * Where a counter stands and its size: beside the face, or above the eyes when a tall frame has
 * no room beside it; its usual place when the faces are not known.
 */
export function counterSpot(
  edl: Edl,
  ctx: PassContext,
  at: Span,
  c: Figure,
): { x: number; y: number; sizeRel: number } | undefined {
  const g = ctx.profile.graphics;
  const { width: W, height: H } = edl.output;
  if (!obstacles(edl, ctx, at.fromFrame, at.toFrame)) return { x: 0.5, y: g.y, sizeRel: g.sizeRel };
  const digits = `${c.prefix}${formatCount(c.value, c.decimals)}${c.suffix}`.length;
  // The label goes under the number, on two lines at most.
  const wide = Math.max(digits * DIGIT_W, (c.label?.length ?? 0) * LABEL_W);
  const high = c.label ? 2.5 : 1.2;
  const least = COUNTER_MIN * Math.min(W, H);
  const box = freeBox(edl, ctx, at.fromFrame, at.toFrame, wide / high);
  const px = Math.min(g.sizeRel * H, ((box?.h ?? 0) * H) / high);
  if (box && px >= least) {
    const middle = box.y + box.h / 2;
    return { x: box.x + box.w / 2, y: c.label ? middle - (0.7 * px) / H : middle, sizeRel: px / H };
  }
  if (W > H) return undefined;
  const safe = profileSafeArea(ctx.profile);
  const across = (2 * Math.min(0.5 - safe.left, 0.5 - safe.right) * W) / wide;
  const faces = faceBoxes(edl, ctx.analysis, at.fromFrame, at.toFrame) ?? [];
  const captions = captionZone(edl, ctx, at.fromFrame, at.toFrame);
  for (let size = Math.min(g.sizeRel * H, across); size >= least; size *= 0.9) {
    const sizeRel = size / H;
    const y = aboveEyes(safe.top, sizeRel);
    const bottom = y + (c.label ? 1.9 : 0.5) * sizeRel;
    const hidden = faces.filter((f) => bottom > f.y + EYES[0] * f.h && y - sizeRel / 2 < f.y + EYES[1] * f.h);
    if (hidden.length > EYES_SEEN * faces.length) continue;
    if (!captions || bottom <= captions.y - CAPTION_GAP) return { x: 0.5, y, sizeRel };
  }
  return undefined;
}
const formatCount = (value: number, decimals: number) =>
  value.toFixed(decimals).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

/** The ways a draft can be drawn, the best first. */
function drawings(edl: Edl, ctx: PassContext, d: Draft, language: string | undefined): Graphic[] | No {
  const g = themed(edl, ctx);
  const base = {
    id: d.origin === "rules" ? "auto" : d.origin,
    fromFrame: d.fromFrame,
    toFrame: d.toFrame,
    why: { kind: `motion-${d.content.model}`, note: d.note },
  };
  const colours = { color: g.color, accent: g.accent };
  const parse = (graphics: unknown[]): Graphic[] | No => {
    const parsed = graphics.map((x) => GraphicSchema.safeParse(x));
    return parsed.every((p) => p.success)
      ? parsed.map((p) => p.data as Graphic)
      : no("it does not fit the format", "elle ne tient pas dans le format");
  };
  const c = d.content;
  if (c.model === "number") {
    const spot = counterSpot(edl, ctx, d, c);
    if (!spot) return no("no room beside the face", "pas de place à côté du visage");
    const { value: to, decimals, prefix, suffix, label } = c;
    return parse([
      { ...base, ...colours, ...spot, type: "counter", from: 0, to, decimals, prefix, suffix, label },
    ]);
  }
  if (c.model === "phrase") {
    const words = split(c.text).map((text, i) => ({ text, fromFrame: d.cues[i] as number }));
    if (words.length > 20) return no("too long for a title", "trop long pour un titre");
    const key = split(c.emphasis ?? "").map(bare);
    const at = words.findIndex(
      (_, i) => key.length > 0 && key.every((k, n) => bare(words[i + n]?.text ?? "") === k),
    );
    const lines = titleLines(
      {
        words,
        key: at < 0 ? [Math.max(0, words.length - 1), words.length] : [at, at + key.length],
        fromFrame: d.fromFrame,
        endFrame: d.toFrame,
        score: 0,
        kind: "statement",
      },
      language,
    );
    const title = {
      ...base,
      ...colours,
      type: "title",
      sizeRel: g.sizeRel,
      lines: upperCase(lines, d.fromFrame),
    };
    const box = titleRoom(edl, ctx, d, lines.length, c.mark !== undefined);
    return parse([
      ...(box ? [{ ...title, style: "over", box, ...(c.mark ? { mark: c.mark } : {}) }] : []),
      { ...title, style: "full" },
    ]);
  }
  const noRoom = no(
    "no room beside the face, or faces not analysed",
    "pas de place à côté du visage, ou visages non analysés",
  );
  if (c.model === "lottie") {
    const box = roomFor(edl, ctx, d, LOTTIE_ROOM);
    return box ? parse([{ ...base, type: "lottie", src: c.src, box }]) : noRoom;
  }
  const hides = repeated(edl, d, motionText(c));
  const seen = { ...edl, captions: edl.captions.filter((x) => !hides.includes(x.id)) };
  const motion = { ...base, type: "motion", content: c, cues: d.cues, origin: d.origin, hides };
  const box = c.model === "lower-third" ? lowerThird(seen, ctx, d) : roomFor(seen, ctx, d, shape(c));
  if (box) return parse([{ ...motion, zone: "over", box }]);
  if (NEVER_FULL.has(c.model)) return noRoom;
  const captions = captionZone(seen, ctx, d.fromFrame, d.toFrame);
  const whole = fullBox(ctx.profile, captions);
  if (captions && !largeEnough(edl, whole, shape(c)))
    return no("no room beside the captions", "pas de place à côté des sous-titres");
  const background = subjectPicture(ctx);
  return parse([{ ...motion, zone: "full", box: whole, ...(background ? { background } : {}) }]);
}

/** Lines of a title as they are shown. */
export const upperCase = (lines: readonly TitleLine[], from: number) =>
  lines.map((l) => ({
    accent: l.accent,
    words: l.words.map((w) => ({ ...w, text: w.text.toUpperCase(), fromFrame: Math.max(from, w.fromFrame) })),
  }));

/** The still picture of what the edit is most about. */
const subjectPicture = (ctx: PassContext): string | undefined =>
  (ctx.illustrations ?? [])
    .filter((i) => i.topic !== undefined && !i.video)
    .sort((a, b) => (b.topic ?? 0) - (a.topic ?? 0))[0]?.file;

/** Placed here, rather than drawn by hand in the EDL. */
const OURS = /^(auto|claude|manual)-/;

/** Graphics in time order, those of the EDL's author first and in theirs (they may overlap on purpose). */
export const inOrder = (graphics: readonly Graphic[]): Graphic[] => [
  ...graphics.filter((g) => !OURS.test(g.id)),
  ...graphics.filter((g) => OURS.test(g.id)).sort((a, b) => a.fromFrame - b.fromFrame),
];

/** `auto-motion-003`: the first number not taken. */
function nextId(prefix: string, among: readonly Graphic[]): string {
  const ids = new Set(among.map((g) => g.id));
  let n = 1;
  const id = () => `${prefix}-${String(n).padStart(3, "0")}`;
  while (ids.has(id())) n++;
  return id();
}

/** What a graphic says and when, wherever it stands: two with the same are one choice, given twice. */
function sayings(g: Graphic): string {
  const at = [g.id.split("-")[0], g.type, g.fromFrame, g.toFrame];
  if (g.type === "motion") return JSON.stringify([...at, g.content]);
  if (g.type === "counter") return JSON.stringify([...at, g.to, g.decimals, g.prefix, g.suffix, g.label]);
  return JSON.stringify([...at, g.type === "title" && g.lines, g.type === "lottie" && g.src]);
}

/**
 * The graphics of an edit without those its choices (`ctx.motionChoices`) put there: the pass
 * places them again, among the same others as the first time.
 */
export function withoutChoices(edl: Edl, ctx: PassContext, graphics: readonly Graphic[]): Graphic[] {
  if (!ctx.motionChoices?.length) return [...graphics];
  const { words, language } = speech(edl, ctx);
  const asked = new Set(
    ctx.motionChoices.flatMap((choice) => {
      const d = timed(edl, ctx, words, choice);
      const ways = isNo(d) ? d : drawings(edl, ctx, d, language);
      return isNo(ways) ? [] : ways.map(sayings);
    }),
  );
  return graphics.filter((g) => !asked.has(sayings(g)));
}

/** The words of the edit as said, in time order, and their language. */
const speech = (edl: Edl, ctx: PassContext) => ({
  words: spokenWords(
    edl.captions.flatMap((c) => c.words).sort((a, b) => a.fromFrame - b.fromFrame),
    ctx,
  ),
  language: dominantLanguage(ctx.analysis.transcripts),
});

/**
 * Adds to the graphics already there (`taken`) the animations asked for (`ctx.motionChoices`),
 * then those of the moments that suggest one, the strongest first; as strong, those that fall
 * in a stretch longer than `montage.maxVisualGapS` with nothing new to see. A choice replaces
 * the `auto-*` graphics it covers and no other; one that cannot be placed is refused, with a
 * diagnostic on `motionChoices.<index>`. Returns all the graphics of the edit.
 */
export function choreograph(
  edl: Edl,
  ctx: PassContext,
  moments: readonly Moment[],
  taken: readonly Graphic[],
): { graphics: Graphic[]; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  if (!motionOn(ctx)) return { graphics: [...taken], diagnostics };
  const fps = edl.output.fps;
  const { words, language } = speech(edl, ctx);
  const busy = busySpans(edl, ctx);
  let placed: Graphic[] = [...taken];

  const place = (choice: MotionChoice): string | undefined => {
    const { origin } = choice;
    const d = timed(edl, ctx, words, choice);
    if (isNo(d)) return d.no;
    if (origin === "claude") {
      const wrong = untrue(ctx, words, d.content, d.range, language, fps);
      if (wrong) return wrong;
    }
    const ways = drawings(edl, ctx, d, language);
    const there = isNo(ways) ? undefined : placed.find((g) => ways.some((w) => sayings(w) === sayings(g)));
    if (there) {
      placed = placed.filter((g) => !isAuto(g) || !overlap(g, there));
      return undefined;
    }
    const under = busy.find(
      (b) =>
        overlap(b, d) &&
        !(origin === "manual" && b.what === "teaser") &&
        !(d.content.model === "phrase" && passesBehind(edl, b, d)),
    );
    if (under)
      return {
        transition: tr("during a transition", "pendant une transition"),
        footage: tr("over footage", "par-dessus un plan de coupe"),
        teaser: tr("during the teaser", "pendant l'accroche"),
      }[under.what];
    if (placed.some((g) => overlap(g, d) && !isAuto(g)))
      return tr("another graphic is there", "un autre graphisme est déjà là");
    const rest = placed.filter((g) => !overlap(g, d));
    if (isNo(ways)) return ways.no;
    const off = ways.map((g) => (origin === "manual" ? undefined : offBeat(edl, ctx, g, rest)));
    const best = ways[off.indexOf(undefined)];
    if (!best) return off[0];
    placed = [...rest, { ...best, id: nextId(origin, placed) }];
    return undefined;
  };
  // One refused because of a graphic that another one then replaced has its chance again.
  const refusals = new Map((ctx.motionChoices ?? []).map((choice, i) => [i, { choice, why: "" }]));
  for (let before = Number.POSITIVE_INFINITY; refusals.size < before; ) {
    before = refusals.size;
    for (const [i, r] of refusals) {
      r.why = place(r.choice) ?? "";
      if (!r.why) refusals.delete(i);
    }
  }
  for (const [i, { choice, why }] of refusals)
    diagnostics.push({
      level: "warning",
      code: "graphics.motion-refused",
      path: `motionChoices.${i}`,
      message: tr(
        `animation ${i + 1} (${choice.content.model}) not placed: ${why}`,
        `animation ${i + 1} (${choice.content.model}) non posée : ${why}`,
      ),
    });

  // Stretches with nothing new to see: what they hold goes first.
  const maxGap = ctx.profile.montage.maxVisualGapS * fps;
  const holes: Span[] = [];
  let end = 0;
  for (const s of [...placed, ...busy.filter((b) => b.what === "footage")].sort(
    (a, b) => a.fromFrame - b.fromFrame,
  )) {
    holes.push({ fromFrame: end, toFrame: s.fromFrame });
    end = Math.max(end, s.toFrame);
  }
  holes.push({ fromFrame: end, toFrame: edlDurationFrames(edl) });
  const inHole = (f: number) =>
    holes.some((h) => h.toFrame - h.fromFrame > maxGap && f >= h.fromFrame && f < h.toFrame);
  const added: Graphic[] = [];
  const drafts = moments.flatMap((m) => {
    if (!m.suggestion) return [];
    const d = timed(edl, ctx, words, {
      content: m.suggestion,
      wordFrom: m.wordFrom,
      wordTo: m.wordTo,
      origin: "rules",
    });
    return isNo(d) ? [] : [{ d, score: m.score, hole: inHole(d.fromFrame) }];
  });
  drafts.sort(
    (a, b) => b.score - a.score || Number(b.hole) - Number(a.hole) || a.d.fromFrame - b.d.fromFrame,
  );
  // What came twice in a row may not any more, once something else is between: until nothing moves.
  let left = drafts.map((x) => x.d);
  for (let before = Number.POSITIVE_INFINITY; left.length < before; ) {
    before = left.length;
    left = left.filter((d) => {
      const there = [...placed, ...added];
      if ([...busy, ...there].some((x) => overlap(x, d))) return false;
      if (crowded(edl, ctx, d, there)) return false;
      const ways = drawings(edl, ctx, d, language);
      if (isNo(ways)) {
        const what = `« ${d.note} » (${d.content.model})`;
        diagnostics.push({
          level: "info",
          code: "graphics.motion-dropped",
          message: tr(`${what} not shown: ${ways.no}`, `${what} non montré : ${ways.no}`),
        });
        return false;
      }
      const best = ways.find((g) => !offBeat(edl, ctx, g, there));
      if (best) added.push(best);
      return !best;
    });
  }
  for (const g of added.sort((a, b) => a.fromFrame - b.fromFrame))
    placed.push({ ...g, id: nextId(`auto-${g.type}`, placed) });
  return { graphics: inOrder(placed), diagnostics };
}
