/**
 * The rhythm of the graphics over the speech: what counts as one, how long it is read, how far
 * apart they are, and where none may be. Shared by all that places graphics (`graphics.motion`).
 */
import {
  clipEnd,
  type Edl,
  type Graphic,
  type Pass,
  type PassContext,
  profileAt,
  type StyleProfile,
  styleAt,
  ThemeParamsSchema,
  tr,
} from "@cutkiller/core";
import { TransitionParamsSchema, transitionWindow } from "./presets";
import type { SpokenWord } from "./versus";

/** What is read on screen: 3 words a second, and 1.2 s at least. */
const WORDS_PER_S = 3;
const READING_MIN_S = 1.2;
/** A graphic is gone this long after the end of its sentence. */
const AFTER_SENTENCE_S = 0.6;
/** A silence this long ends a sentence too. */
const SENTENCE_PAUSE_S = 0.8;
/** It comes in this much sooner than usual when what it says is said faster than it is read. */
const EARLIER_S = 0.5;

/** The last word of a title comes in (0.3 s), then the title stays whole this long before it leaves (0.3 s). */
const WHOLE_S = 0.7;
/** From its last word to its end: never less, even with its hold cut short. */
export const LAST_WORD_S = 0.3 + WHOLE_S + 0.3;
/** The words of a title may be written this much before they are said, when it cannot stay longer. */
export const AHEAD_S = 0.5;
/** This much of the last word may be heard once the graphic has left for a transition. */
const LAST_SOUND_S = 0.1;

/** The first frame of a graphic gone by `to`, moved up a little when it takes `read` frames to read. */
export const readableFrom = (from: number, to: number, read: number, fps: number): number =>
  to - from < read ? Math.max(0, to - read, from - Math.round(EARLIER_S * fps)) : from;

export interface Span {
  fromFrame: number;
  toFrame: number;
}
export const overlap = (a: Span, b: Span) => a.fromFrame < b.toFrame && b.fromFrame < a.toFrame;

/** Whether the profile and the context want designed animations. */
export const motionOn = (ctx: PassContext): boolean => !!ctx.profile.graphics.motion.theme && !ctx.noMotion;

/** `graphics` of the profile, in the colours of the edit, else of its theme. */
export function themed(edl: Edl, ctx: PassContext): StyleProfile["graphics"] {
  const g = ctx.profile.graphics;
  const preset = g.motion.theme ? ctx.presets?.resolve(g.motion.theme) : undefined;
  if (!preset) return g;
  const { text, accent } = edl.output.palette ?? ThemeParamsSchema.parse(preset.params);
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
 * animation, the file of a Lottie one, « counter », « versus », and the three ways of showing
 * a title. Undefined for the others (pictures, arrows…).
 */
export function modelOf(g: Graphic): string | undefined {
  if (g.type === "motion") return g.content.model;
  if (g.type === "title") return `title-${g.style}`;
  if (g.type === "lottie") return `lottie-${g.src}`;
  return g.type === "counter" || g.type === "versus" ? g.type : undefined;
}

/**
 * What the rhythm of the profile says against one more graphic among these: too close to
 * another, too many in some minute, the same model as the one before or after (see `repeats`).
 * Undefined when it fits.
 */
export function offBeat(
  edl: Edl,
  ctx: PassContext,
  g: Graphic,
  among: readonly Graphic[],
): string | undefined {
  const [prev, next] = around(g, among);
  const close = crowded(edl, ctx, g, among);
  const far = ctx.profile.montage.maxVisualGapS * edl.output.fps;
  if (close || !((prev && repeats(prev, g, far)) || (next && repeats(g, next, far)))) return close;
  return tr("the same model twice in a row", "deux fois le même modèle à la suite");
}

/**
 * Whether a graphic does again what the one before it did. A title says other words each time:
 * it only repeats when it comes within `far` frames, the longest stretch without a new picture.
 */
export const repeats = (prev: Graphic, g: Graphic, far: number): boolean =>
  modelOf(prev) === modelOf(g) && (g.type !== "title" || g.fromFrame - prev.toFrame <= far);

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
  // A passage has its own rhythm, counted among the graphics of passages that behave like it.
  const { maxPerMin, minSpacingS } = profileAt(ctx.profile, edl, at.fromFrame).graphics.motion;
  const style = styleAt(edl, at.fromFrame);
  const fps = edl.output.fps;
  const [prev, next] = around(at, among);
  const least = Math.round(minSpacingS * fps);
  if ((prev && at.fromFrame - prev.toFrame < least) || (next && next.fromFrame - at.toFrame < least))
    return tr(
      `less than ${minSpacingS} s from another graphic`,
      `à moins de ${minSpacingS} s d'un autre graphisme`,
    );
  const alike = among.filter((x) => modelOf(x) && styleAt(edl, x.fromFrame) === style);
  const starts = [...alike, at].map((x) => x.fromFrame).sort((a, b) => a - b);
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

/** A title comes in, then goes out: the shot is still seen meanwhile. */
const TITLE_IN_S = 0.35;
const TITLE_OUT_S = 0.25;
/**
 * Whether a transition goes by behind a title held over these frames. In a Short the title takes the
 * frame: a transition that starts and ends behind it does not disturb it.
 */
export const passesBehind = (edl: Edl, b: Span & { what: string }, s: Span): boolean =>
  b.what === "transition" &&
  edl.output.height >= edl.output.width &&
  s.fromFrame + TITLE_IN_S * edl.output.fps <= b.fromFrame &&
  b.toFrame <= s.toFrame - TITLE_OUT_S * edl.output.fps;

/**
 * The edit without the transitions its titles are held over: behind them only the background
 * would move, as a smear. The shot changes on a plain cut.
 */
export function withoutCovered(edl: Edl, ctx: PassContext): Edl {
  const titles = edl.graphics.filter((g) => g.type === "title");
  const covered = busySpans({ ...edl, video: [] }, ctx).map((b) =>
    titles.some((g) => passesBehind(edl, b, g)),
  );
  return covered.includes(true)
    ? { ...edl, transitions: edl.transitions.filter((_, i) => !covered[i]) }
    : edl;
}

/** After the graphics, before the sounds: a transition nobody sees has no whoosh. */
export const coveredPass: Pass = {
  id: "covered-transitions",
  run: (edl, ctx) => ({ edl: motionOn(ctx) ? withoutCovered(edl, ctx) : edl, diagnostics: [] }),
};

/**
 * The end of a graphic held until `to`, moved up to what comes next: its last word has been said
 * by then (`said`), and what it shows last has been seen (`seen`). When it cannot be, `to`: it
 * stays over what comes next, and is refused for it.
 */
export function cutHold(
  to: number,
  { said, seen }: { said: number; seen: number },
  next: readonly { fromFrame: number; what?: string }[],
  fps: number,
): number {
  const sound = Math.floor(LAST_SOUND_S * fps);
  const starts = next.flatMap((n) =>
    n.fromFrame >= said - (n.what === "transition" ? sound : 0) ? [n.fromFrame] : [],
  );
  const cut = Math.min(to, ...starts);
  return cut >= seen ? cut : to;
}

/** Last word of the sentence of word `i`. */
export function sentenceEnd(words: readonly SpokenWord[], i: number, fps: number): number {
  let k = Math.max(0, i);
  while (k < words.length - 1) {
    const [w, next] = [words[k] as SpokenWord, words[k + 1] as SpokenWord];
    if (/[.!?…]["»”)]*$/.test(w.text.trim()) || next.fromFrame - w.toFrame > SENTENCE_PAUSE_S * fps) break;
    k++;
  }
  return k;
}
export function sentenceStart(words: readonly SpokenWord[], i: number, fps: number): number {
  let k = i;
  while (k > 0 && sentenceEnd(words, k - 1, fps) !== k - 1) k--;
  return k;
}
/** Frame a graphic on the word `i` is gone by: soon after the end of its sentence. */
export const sentenceLimit = (words: readonly SpokenWord[], i: number, fps: number): number =>
  (words[sentenceEnd(words, i, fps)]?.toFrame ?? 0) + Math.floor(AFTER_SENTENCE_S * fps);

/**
 * Whether the rules placed it: placed again at each pass, and it gives way to what is asked for.
 * What is made by hand is not, whatever its id.
 */
export const isAuto = (g: Graphic): boolean =>
  g.id.startsWith("auto-") && !(g.type === "motion" && g.origin === "manual");
