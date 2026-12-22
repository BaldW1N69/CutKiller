/**
 * Places the animations on the timeline: those asked for first, then what the rules found, the
 * strongest first, with the rhythm of the profile (`graphics.motion`), and never over a face, a
 * caption on screen, a transition or a picture.
 */
import {
  type Box,
  type ChoiceContent,
  clipEnd,
  cueCount,
  type Diagnostic,
  dominantLanguage,
  type Edl,
  edlDurationFrames,
  type Graphic,
  GraphicSchema,
  type Moment,
  type MotionChoice,
  type MotionContent,
  motionText,
  type PassContext,
  profileSafeArea,
  type StyleProfile,
  ThemeParamsSchema,
  tr,
} from "@cutkiller/core";
import { type TitleLine, titleLines } from "./phrases";
import { TransitionParamsSchema, transitionWindow } from "./presets";
import { bare } from "./spoken-numbers";
import { cuesFor, unspoken } from "./truth";
import { type SpokenWord, spokenWords } from "./versus";
import { boxesMeet, CAPTION_GAP, captionZone, freeBox, fullBox, obstacles } from "./zone";

/** What is read on screen: 3 words a second, and 1.2 s at least. */
const WORDS_PER_S = 3;
const READING_MIN_S = 1.2;
/** A graphic is gone this long after the end of its sentence. */
const AFTER_SENTENCE_S = 0.6;
/** A silence this long ends a sentence too. */
const SENTENCE_PAUSE_S = 0.8;
/** It comes in this long before its first word… */
const LEAD_S = 0.2;
/** (a counter climbs as its number is said) */
const COUNTER_LEAD_S = 0.1;
/** …no sooner than this before its first cue… */
const EARLY_S = 1;
/** (or this much sooner than usual, when what it says is said faster than it is read) */
const EARLIER_S = 0.5;
/** …and stays this long after its last word, or its last cue. */
const HOLD_S = 0.5;
const CUE_HOLD_S = 0.8;
/** Longest time held for a long range of words with nothing new coming in. */
const LONGEST_S = 6;
/** Time on screen of what is asked for by hand without a duration. */
const MANUAL_S = 2;

/** The first frame of a graphic gone by `to`, moved up a little when it takes `read` frames to read. */
export const readableFrom = (from: number, to: number, read: number, fps: number): number =>
  to - from < read ? Math.max(0, to - read, from - Math.round(EARLIER_S * fps)) : from;

export interface Span {
  fromFrame: number;
  toFrame: number;
}
export const overlap = (a: Span, b: Span) => a.fromFrame < b.toFrame && b.fromFrame < a.toFrame;

/** The reason something is not placed. */
type No = { no: string };
const no = (en: string, fr: string): No => ({ no: tr(en, fr) });
const isNo = <T extends object>(x: T | No): x is No => "no" in x;

/** Whether the profile and the context want designed animations. */
export const motionOn = (ctx: PassContext): boolean => !!ctx.profile.graphics.motion.theme && !ctx.noMotion;

/** `graphics` of the profile, in the colours of its theme. */
export function themed(ctx: PassContext): StyleProfile["graphics"] {
  const g = ctx.profile.graphics;
  const preset = g.motion.theme ? ctx.presets?.resolve(g.motion.theme) : undefined;
  if (!preset) return g;
  const { text, accent } = ThemeParamsSchema.parse(preset.params);
  return { ...g, color: text, accent };
}

/** Time to read these texts, in seconds. */
export function readingS(texts: readonly string[]): number {
  const words = texts
    .join(" ")
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  return Math.max(READING_MIN_S, words / WORDS_PER_S);
}

/**
 * What must not come twice in a row, for the graphics the rhythm counts: the model of an
 * animation, « counter », « versus », and the three ways of showing a title. Undefined for the
 * others (pictures, arrows…).
 */
export function modelOf(g: Graphic): string | undefined {
  if (g.type === "motion") return g.content.model;
  if (g.type === "title") return `title-${g.style}`;
  return g.type === "counter" || g.type === "versus" ? g.type : undefined;
}

/**
 * What the rhythm of the profile says against one more graphic among these: too close to
 * another, too many in some minute, the same model as the one before or after. Undefined when
 * it fits.
 */
export function offBeat(
  edl: Edl,
  ctx: PassContext,
  g: Graphic,
  among: readonly Graphic[],
): string | undefined {
  const [prev, next] = around(g, among);
  const close = crowded(edl, ctx, g, among);
  if (close || ![prev, next].some((x) => x && modelOf(x) === modelOf(g))) return close;
  return tr("the same model twice in a row", "deux fois le même modèle à la suite");
}

/** The counted graphics just before and just after a span. */
function around(at: Span, among: readonly Graphic[]): [Graphic | undefined, Graphic | undefined] {
  const others = among.filter((x) => modelOf(x)).sort((a, b) => a.fromFrame - b.fromFrame);
  return [
    others.filter((x) => x.fromFrame <= at.fromFrame).at(-1),
    others.find((x) => x.fromFrame > at.fromFrame),
  ];
}

/** `offBeat`, whatever the models. */
export function crowded(edl: Edl, ctx: PassContext, at: Span, among: readonly Graphic[]): string | undefined {
  const { maxPerMin, minSpacingS } = ctx.profile.graphics.motion;
  const fps = edl.output.fps;
  const [prev, next] = around(at, among);
  const least = Math.round(minSpacingS * fps);
  if ((prev && at.fromFrame - prev.toFrame < least) || (next && next.fromFrame - at.toFrame < least))
    return tr(
      `less than ${minSpacingS} s from another graphic`,
      `à moins de ${minSpacingS} s d'un autre graphisme`,
    );
  const starts = [...among.filter((x) => modelOf(x)), at].map((x) => x.fromFrame).sort((a, b) => a - b);
  const most = Math.max(1, Math.floor(maxPerMin));
  if (starts.some((f, k) => (starts[k + most] ?? Number.POSITIVE_INFINITY) - f < 60 * fps))
    return tr(`more than ${maxPerMin} graphics a minute`, `plus de ${maxPerMin} graphismes par minute`);
  return undefined;
}

/** Spans of the timeline no graphic may cover: transitions, footage over the main track, the teaser. */
export function busySpans(
  edl: Edl,
  ctx: PassContext,
): (Span & { what: "transition" | "footage" | "teaser" })[] {
  const fps = edl.output.fps;
  const span = (c: Edl["video"][number]["clips"][number]) => ({ fromFrame: c.at, toFrame: clipEnd(c, fps) });
  return [
    ...edl.transitions.map((t) => {
      const [a, b] = ctx.presets
        ? transitionWindow(t, TransitionParamsSchema.parse(ctx.presets.resolve(t.preset).params))
        : [t.atFrame - t.durationFrames, t.atFrame + t.durationFrames];
      return { fromFrame: a, toFrame: b, what: "transition" as const };
    }),
    ...edl.video.slice(1).flatMap((t) => t.clips.map((c) => ({ ...span(c), what: "footage" as const }))),
    ...(edl.video[0]?.clips ?? [])
      .filter((c) => c.id === "cold-open" || c.id.startsWith("cold-open-"))
      .map((c) => ({ ...span(c), what: "teaser" as const })),
  ];
}

/** Last word of the sentence of word `i`. */
function sentenceEnd(words: readonly SpokenWord[], i: number, fps: number): number {
  let k = Math.max(0, i);
  while (k < words.length - 1) {
    const [w, next] = [words[k] as SpokenWord, words[k + 1] as SpokenWord];
    if (/[.!?…]["»”)]*$/.test(w.text.trim()) || next.fromFrame - w.toFrame > SENTENCE_PAUSE_S * fps) break;
    k++;
  }
  return k;
}
function sentenceStart(words: readonly SpokenWord[], i: number, fps: number): number {
  let k = i;
  while (k > 0 && sentenceEnd(words, k - 1, fps) !== k - 1) k--;
  return k;
}
/** Frame a graphic on the word `i` is gone by: soon after the end of its sentence. */
export const sentenceLimit = (words: readonly SpokenWord[], i: number, fps: number): number =>
  (words[sentenceEnd(words, i, fps)]?.toFrame ?? 0) + Math.floor(AFTER_SENTENCE_S * fps);

/** Models only drawn over the shot: they point at it, or name who is in it. */
const NEVER_FULL: ReadonlySet<string> = new Set(["annotate", "lower-third"]);

/** Shape (width / height) and least width and height of a drawing over the shot, in shorter sides. */
function shape(c: MotionContent): { aspect: number; w: number; h: number } {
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

/** A free box at least this large (in shorter sides of the frame). */
export function roomFor(
  edl: Edl,
  ctx: PassContext,
  at: Span,
  s: { aspect: number; w: number; h: number },
): Box | undefined {
  const { width: W, height: H } = edl.output;
  const side = Math.min(W, H);
  const box = freeBox(edl, ctx, at.fromFrame, at.toFrame, s.aspect);
  return box && box.w * W >= s.w * side && box.h * H >= s.h * side ? box : undefined;
}

/** Room for a title over the shot; the captions step aside while it is on. */
export const titleRoom = (edl: Edl, ctx: PassContext, at: Span, lines: number): Box | undefined =>
  roomFor({ ...edl, captions: [] }, ctx, at, { aspect: 1.9, w: 0.5, h: 0.05 + 0.08 * lines });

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

const isMotion = (c: ChoiceContent): c is MotionContent => c.model !== "phrase" && c.model !== "number";
const split = (t: string) => t.split(/\s+/).filter(Boolean);

/** The texts a content shows. */
const shown = (c: ChoiceContent): string[] =>
  isMotion(c)
    ? motionText(c)
    : c.model === "phrase"
      ? [c.text]
      : [`${c.prefix}${c.value}${c.suffix}`, ...(c.label ? [c.label] : [])];

/** When a content comes in and goes, from its words, or from the time asked for. */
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
      : 1;
  let cues = range ? cuesFor(content, words, ...range) : [];

  let from = frames(atS ?? 0);
  if (atS === undefined && range) {
    const first = (words[range[0]] as SpokenWord).fromFrame;
    const cue = cues[0] ?? first;
    from = isMotion(content)
      ? Math.max(first, cue - frames(EARLY_S)) - frames(LEAD_S)
      : cue - frames(content.model === "number" ? COUNTER_LEAD_S : LEAD_S);
    from = Math.max(0, from);
  }
  let to = from + frames(MANUAL_S);
  if (durationS !== undefined) to = from + frames(durationS);
  else if (content.model === "number") to = from + frames(ctx.profile.graphics.durationS);
  else if (range && atS === undefined)
    to = Math.max(
      (cues.at(-1) ?? from) + frames(CUE_HOLD_S),
      Math.min((words[range[1] - 1] as SpokenWord).toFrame + frames(HOLD_S), from + frames(LONGEST_S)),
    );
  if (durationS === undefined) to = Math.max(to, from + read);
  // By hand, a duration is an order, and what is asked for stays long enough to be read.
  const limit = range ? sentenceLimit(words, range[1] - 1, fps) : total;
  to = Math.min(
    total,
    to,
    manual ? (durationS === undefined && atS === undefined ? Math.max(limit, from + read) : total) : limit,
  );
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

/** What Claude asks to show and nobody says, or a form it may not use here; undefined when all is well. */
function untrue(
  ctx: PassContext,
  words: readonly SpokenWord[],
  c: ChoiceContent,
  range: [number, number] | undefined,
  language: string | undefined,
  fps: number,
): string | undefined {
  if (c.model === "headline" && c.kicker && ctx.profile.format.kind === "short")
    return tr("no « kicker » in a Short", "pas de « kicker » dans un Short");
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

/** Captions on screen meanwhile that say nothing more than what is shown. */
function repeated(edl: Edl, at: Span, texts: readonly string[]): string[] {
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
      return said.length > 0 && said.every((w) => all.has(w));
    })
    .map((c) => c.id);
}

/** Width of a figure, and of a letter of the label under it, in sizes of the number. */
const DIGIT_W = 0.62;
const LABEL_W = 0.32;
/** Smallest counter, in shorter sides of the frame. */
const COUNTER_MIN = 0.07;

/** Where a counter stands and its size: its usual place when the faces are not known. */
function counterSpot(
  edl: Edl,
  ctx: PassContext,
  at: Span,
  c: Extract<ChoiceContent, { model: "number" }>,
): { x: number; y: number; sizeRel: number } | undefined {
  const g = ctx.profile.graphics;
  const { width: W, height: H } = edl.output;
  if (!obstacles(edl, ctx, at.fromFrame, at.toFrame)) return { x: 0.5, y: g.y, sizeRel: g.sizeRel };
  const digits = `${c.prefix}${formatCount(c.value, c.decimals)}${c.suffix}`.length;
  // The label goes under the number, on two lines at most.
  const wide = Math.max(digits * DIGIT_W, (c.label?.length ?? 0) * LABEL_W);
  const high = c.label ? 2.5 : 1.2;
  const box = freeBox(edl, ctx, at.fromFrame, at.toFrame, wide / high);
  const px = Math.min(g.sizeRel * H, ((box?.h ?? 0) * H) / high);
  if (!box || px < COUNTER_MIN * Math.min(W, H)) return undefined;
  const middle = box.y + box.h / 2;
  return { x: box.x + box.w / 2, y: c.label ? middle - (0.7 * px) / H : middle, sizeRel: px / H };
}
const formatCount = (value: number, decimals: number) =>
  value.toFixed(decimals).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

/** The ways a draft can be drawn, the best first. */
function drawings(edl: Edl, ctx: PassContext, d: Draft, language: string | undefined): Graphic[] | No {
  const g = themed(ctx);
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
    const box = titleRoom(edl, ctx, d, lines.length);
    return parse([
      ...(box ? [{ ...title, style: "over", box, ...(c.mark ? { mark: c.mark } : {}) }] : []),
      { ...title, style: "full" },
    ]);
  }
  const hides = repeated(edl, d, motionText(c));
  const seen = { ...edl, captions: edl.captions.filter((x) => !hides.includes(x.id)) };
  const motion = { ...base, type: "motion", content: c, cues: d.cues, origin: d.origin, hides };
  const box = c.model === "lower-third" ? lowerThird(seen, ctx, d) : roomFor(seen, ctx, d, shape(c));
  if (box) return parse([{ ...motion, zone: "over", box }]);
  if (NEVER_FULL.has(c.model))
    return no(
      "no room beside the face, or faces not analysed",
      "pas de place à côté du visage, ou visages non analysés",
    );
  const background = subjectPicture(ctx);
  return parse([
    { ...motion, zone: "full", box: fullBox(ctx.profile), ...(background ? { background } : {}) },
  ]);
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
const isAuto = (g: Graphic) => g.id.startsWith("auto-");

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
  return JSON.stringify([...at, g.type === "title" && g.lines]);
}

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
  const words = spokenWords(
    edl.captions.flatMap((c) => c.words).sort((a, b) => a.fromFrame - b.fromFrame),
    ctx,
  );
  const language = dominantLanguage(ctx.analysis.transcripts);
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
    if (!isNo(ways) && placed.some((g) => ways.some((w) => sayings(w) === sayings(g)))) return undefined;
    const under = busy.find((b) => overlap(b, d) && !(origin === "manual" && b.what === "teaser"));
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
  for (const [i, choice] of (ctx.motionChoices ?? []).entries()) {
    const refusal = place(choice);
    if (refusal)
      diagnostics.push({
        level: "warning",
        code: "graphics.motion-refused",
        path: `motionChoices.${i}`,
        message: tr(
          `animation ${i + 1} (${choice.content.model}) not placed: ${refusal}`,
          `animation ${i + 1} (${choice.content.model}) non posée : ${refusal}`,
        ),
      });
  }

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
