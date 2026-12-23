import {
  clipEnd,
  type Diagnostic,
  dominantLanguage,
  type Edl,
  type EdlInput,
  EdlSchema,
  edlDurationFrames,
  type Graphic,
  type Illustration,
  type Pass,
  type PassContext,
  type StyleProfile,
  tr,
} from "@cutkiller/core";
import { type FreeSide, freeSideOf, hidesEyes } from "./free-side";
import { type Phrase, strongPhrases, titleLines } from "./phrases";
import { oppositions, type SpokenWord } from "./versus";

/** A number said aloud, ready to count up on screen. */
export interface SpokenNumber {
  value: number;
  decimals: number;
  prefix: string;
  suffix: string;
  /** Timeline frame of the word that carries the number. */
  frame: number;
  /** The words it was read from, for the EDL's `why`. */
  text: string;
}

const MULTIPLIERS: Record<string, number> = {
  THOUSAND: 1e3,
  MILLE: 1e3,
  K: 1e3,
  MILLION: 1e6,
  MILLIONS: 1e6,
  BILLION: 1e9,
  BILLIONS: 1e9,
  MILLIARD: 1e9,
  MILLIARDS: 1e9,
};
const PREFIX_UNITS: Record<string, string> = { DOLLAR: "$", DOLLARS: "$", BUCKS: "$" };
const SUFFIX_UNITS: Record<string, string> = {
  EURO: " €",
  EUROS: " €",
  PERCENT: "%",
  "%": "%",
  KM: " km",
  KILOMETERS: " km",
  KILOMÈTRES: " km",
  MILES: " miles",
};

/** Said after a number, shown with it (« 31 minutes »): a bare « 31 » tells nothing. */
const COUNTED =
  /^(ANS?|ANNÉES?|MOIS|SEMAINES?|JOURS?|HEURES?|MINUTES?|SECONDES?|PERSONNES|FOIS|YEARS?|MONTHS?|WEEKS?|DAYS?|HOURS?|SECONDS?|PEOPLE|TIMES)$/;

const clean = (w: string) =>
  w
    .toUpperCase()
    .replace(/[^\p{L}\p{N}$€£%.,-]/gu, "")
    .replace(/[.,]+$/, "");

/** "1,000" / "1 000" / "2.5" / "2,5" → value and decimals; undefined when not a number. */
export function parseAmount(text: string): { value: number; decimals: number } | undefined {
  if (!/^\d[\d,.]*$/.test(text)) return undefined;
  let t = text;
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, "");
  else if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else t = t.replace(",", ".");
  const value = Number(t);
  if (!Number.isFinite(value)) return undefined;
  const decimals = Math.min(2, (t.split(".")[1] ?? "").length);
  return { value, decimals };
}

/**
 * Numbers worth a counter in the captioned words: an amount ($, €), a percentage,
 * a unit, a multiplier (2 million), or any plain number of 10 and up — but not a
 * year (1900–2100 said alone), nor the number of a name (« STS 135 », « Apollo 11 »),
 * read from `said`, the transcript words behind captions styled for display.
 */
export function spokenNumbers(
  words: readonly { text: string; fromFrame: number }[],
  said: readonly { text: string }[] = words,
  language?: string,
): SpokenNumber[] {
  // A text all in capitals tells nothing about names.
  const cased = said.some((w) => /\p{Ll}/u.test(w.text));
  const named = (i: number) => {
    const prev = said[i - 1]?.text ?? "";
    if (!cased || !/^\p{L}[\p{L}\p{N}-]*$/u.test(prev)) return false;
    if (/^[bcdfghjklmnpqrstvwxz]{2,}$/i.test(prev)) return true;
    const opens = i < 2 || /[.!?…]["»”)]?$/.test(said[i - 2]?.text ?? "");
    return !opens && /^\p{Lu}/u.test(prev) && prev !== "I";
  };
  const out: SpokenNumber[] = [];
  for (let i = 0; i < words.length; i++) {
    const raw = clean(words[i]?.text ?? "");
    const m = /^([$€£]?)(\d[\d,.]*)(%|€|\$|K|M)?$/.exec(raw);
    if (!m) continue;
    const amount = parseAmount(m[2] as string);
    if (!amount) continue;
    let { value, decimals } = amount;
    let prefix = m[1] === "€" ? "" : (m[1] ?? "");
    let suffix = m[1] === "€" || m[3] === "€" ? " €" : m[3] === "%" ? "%" : "";
    if (m[3] === "$") prefix = "$";
    if (m[3] === "K") value *= 1e3;
    if (m[3] === "M") value *= 1e6;
    let used = 1;
    const next = (k: number) => clean(words[i + k]?.text ?? "");
    const mult = MULTIPLIERS[next(1)];
    if (mult) {
      value *= mult;
      decimals = 0;
      used++;
    }
    // « 780 quelques dollars ».
    if (next(used) === "QUELQUES") used++;
    const unit = next(used);
    if (PREFIX_UNITS[unit]) {
      prefix = PREFIX_UNITS[unit] as string;
      used++;
    } else if (SUFFIX_UNITS[unit]) {
      suffix = SUFFIX_UNITS[unit] as string;
      used++;
    } else if (unit === "POUR" && next(used + 1) === "CENT") {
      suffix = "%";
      used += 2;
    }
    const hasUnit = prefix !== "" || suffix !== "" || mult !== undefined || m[3] !== undefined;
    if (!hasUnit) {
      // « les années 70 » is a time; « 700, 780 dollars »: the first figure is taken back.
      const takenBack = /[,…]$/.test(words[i]?.text ?? "") && /^\d/.test(next(1));
      if (/^ANNÉES?$/.test(clean(words[i - 1]?.text ?? "")) || takenBack) continue;
      if (COUNTED.test(unit) && value >= 10) {
        suffix = ` ${(words[i + used]?.text ?? "").replace(/[^\p{L}]/gu, "").toLowerCase()}`;
        used++;
      }
    }
    const year = !hasUnit && suffix === "" && Number.isInteger(value) && value >= 1900 && value <= 2100;
    if (year || (!hasUnit && (value < 10 || named(i))) || value > 1e12) continue;
    // « 780 $ » in French, « $780 » in English.
    if (prefix !== "" && language?.startsWith("fr")) {
      suffix = `\u00a0${prefix}`;
      prefix = "";
    }
    out.push({
      value,
      decimals,
      prefix,
      suffix,
      frame: words[i]?.fromFrame ?? 0,
      text: words
        .slice(i, i + used)
        .map((w) => w.text)
        .join(" "),
    });
    i += used - 1;
  }
  return out;
}

/** The counter starts a little before the word, so the number is climbing as it is said. */
const LEAD_FRAMES = 3;
/** Least time between a figure and an amount of money after it (s). */
const MONEY_AFTER_S = 0.7;

/**
 * Passe « graphics » : chaque nombre prononcé avec du poids (montant, pourcentage,
 * 10 et plus) devient un compteur qui monte et se pose dans la couleur d'accent,
 * entre le visage et les sous-titres. Espacés de `minSpacingS`, jamais au-delà de la fin.
 */
export const graphicsPass: Pass = {
  id: "graphics",
  run(edl: Edl, ctx: PassContext) {
    const g = ctx.profile.graphics;
    const diagnostics: Diagnostic[] = [];
    if (!g.enabled) return { edl, diagnostics };
    const fps = edl.output.fps;
    const total = edlDurationFrames(edl);
    const span = Math.round(g.durationS * fps);
    const spacing = Math.round(g.minSpacingS * fps);
    const words = edl.captions.flatMap((c) => c.words).sort((a, b) => a.fromFrame - b.fromFrame);
    const graphics: Graphic[] = edl.graphics.filter((x) => !x.id.startsWith("auto-"));
    let lastEnd = Number.NEGATIVE_INFINITY;
    let n = 0;
    const said = spokenWords(words, ctx);
    const freeSide = freeSideOf(edl, ctx.analysis.subjects);
    // Beside the speaker in a wide frame, when a face was seen on one side: never on the hair.
    const wide = edl.output.width > edl.output.height;
    const seen = Object.values(ctx.analysis.subjects ?? {}).some((x) =>
      x.samples.some((y) => y.faces.length),
    );
    const counterX = (from: number, to: number) => {
      const side = wide && seen ? freeSide(from, to) : undefined;
      return side === "left" ? 0.27 : side === "right" ? 0.73 : 0.5;
    };
    // In a tall frame the face fills the middle: a counter that would cover the eyes goes above them.
    const counterY = (from: number, to: number) =>
      !wide && hidesEyes(edl, ctx.analysis.subjects, from, to, g.y, g.sizeRel / 2)
        ? edl.output.captions.safeArea.top + g.sizeRel * 0.8
        : g.y;
    if (g.numbers)
      for (const num of spokenNumbers(words, said, dominantLanguage(ctx.analysis.transcripts))) {
        const from = Math.max(0, num.frame - LEAD_FRAMES);
        const to = Math.min(total, from + span);
        // An amount of money is the point of the story: it may follow another figure closely.
        const near = /[$€£]/.test(num.prefix + num.suffix) ? Math.round(MONEY_AFTER_S * fps) : spacing;
        if (from < lastEnd + near || to - from < Math.round(0.8 * fps)) continue;
        graphics.push({
          id: `auto-counter-${String(++n).padStart(3, "0")}`,
          type: "counter",
          fromFrame: from,
          toFrame: to,
          x: counterX(from, to),
          y: counterY(from, to),
          color: g.color,
          accent: g.accent,
          sizeRel: g.sizeRel,
          from: 0,
          to: num.value,
          decimals: num.decimals,
          prefix: num.prefix,
          suffix: num.suffix,
          why: { kind: "spoken-number", note: num.text },
        });
        lastEnd = to;
      }
    const versus = g.versus.enabled ? placeVersus(edl, ctx, words, graphics, g) : [];
    graphics.push(...versus);
    const language = dominantLanguage(ctx.analysis.transcripts);
    const opens = g.titles.enabled && titleOpens(said, graphics, language, g, fps);
    const placed = g.images.enabled
      ? placeImages(
          edl,
          words,
          graphics,
          ctx.illustrations ?? [],
          g,
          ctx.profile.montage.maxVisualGapS,
          freeSide,
          opens,
        )
      : { pictures: [], footage: [], sources: {} };
    graphics.push(...placed.pictures);
    const titles = g.titles.enabled
      ? placeTitles(
          edl,
          said,
          [...graphics, ...placed.footage.map((c) => ({ fromFrame: c.at, toFrame: clipFrames(c, fps) }))],
          language,
          g,
          ctx.profile.montage.maxVisualGapS,
          freeSide,
        )
      : [];
    graphics.push(...titles);
    diagnostics.push({
      level: "info",
      code: "graphics.summary",
      message: tr(
        `${n} counter(s) on spoken numbers, ${versus.length} A-vs-B screen(s), ${placed.pictures.length} picture(s) and ${placed.footage.length} piece(s) of footage on keywords, ${titles.length} animated title(s)`,
        `${n} compteur(s) sur des nombres prononcés, ${versus.length} écran(s) A vs B, ${placed.pictures.length} image(s) et ${placed.footage.length} vidéo(s) sur des mots-clés, ${titles.length} titre(s) animé(s)`,
      ),
    });
    const video =
      placed.footage.length > 0
        ? [...edl.video.filter((t) => t.id !== FOOTAGE_TRACK), { id: FOOTAGE_TRACK, clips: placed.footage }]
        : edl.video;
    return {
      edl: EdlSchema.parse({ ...edl, sources: { ...edl.sources, ...placed.sources }, video, graphics }),
      diagnostics,
    };
  },
};

/** Overlay track of the footage placed on keywords. */
const FOOTAGE_TRACK = "footage";

type CaptionWord = Edl["captions"][number]["words"][number];

/**
 * The transcript words behind the captions: captions are styled for display (no
 * punctuation, capitals), so what was said is read back from the transcript when
 * the caption says where from.
 */
function spokenWords(words: readonly CaptionWord[], ctx: PassContext): (SpokenWord & { prob?: number })[] {
  return words.map((w) => {
    const t =
      w.source !== undefined && w.wordId !== undefined
        ? ctx.analysis.transcripts?.[w.source]?.words[w.wordId]
        : undefined;
    return {
      text: t?.text ?? w.text,
      fromFrame: w.fromFrame,
      toFrame: w.toFrame,
      ...(t?.prob !== undefined ? { prob: t.prob } : {}),
    };
  });
}

/** Frame after a footage clip (`at` + its length). */
const clipFrames = (c: PlacedImages["footage"][number], fps: number) =>
  c.at + Math.round((c.out - c.in) * fps);

/** A title starts this long before its first word: the panel is in when the word lands. */
const TITLE_LEAD_S = 0.2;
/** …and at most this much sooner when the edit ends right after its words. */
const TITLE_EARLY_S = 0.4;
/** It stays this long after its last word. */
const TITLE_HOLD_S = 0.5;
/** Said sooner than that after a picture, a title sweeps over its last instants (s). */
const TITLE_OVER_S = 0.3;
/** Speaker's face kept between a title and the picture before or after it. */
const TITLE_MARGIN_S = 0.7;
/** At this score a phrase is worth its place even in a stretch that is not too long. */
const TITLE_WORTH = 4;
/** Most titles tried together in one stretch, and phrases looked at. */
const TITLES_PER_GAP = 5;
const PHRASES_PER_GAP = 16;

/** Whether a figure or a date said in the first seconds can open the edit as a title. */
function titleOpens(
  words: readonly (SpokenWord & { prob?: number })[],
  taken: readonly { fromFrame: number; toFrame: number }[],
  language: string | undefined,
  g: StyleProfile["graphics"],
  fps: number,
): boolean {
  return strongPhrases(words, language, fps).some((p) => {
    const from = p.fromFrame - Math.round(TITLE_LEAD_S * fps);
    const to = p.endFrame + Math.round(TITLE_HOLD_S * fps);
    return (
      p.score > TITLE_WORTH &&
      p.fromFrame <= HOOK_LATE_S * fps &&
      to - from <= g.titles.maxDurationS * fps &&
      !taken.some((t) => from < t.toFrame + TITLE_MARGIN_S * fps && t.fromFrame < to + TITLE_MARGIN_S * fps)
    );
  });
}

/**
 * Animated typography in the stretches still longer than `maxGapS` once pictures are
 * placed: the phrases that leave the least dead time, then those that say the most.
 * Never under another picture, never the same words twice, at most `maxPerMin`. The last
 * stretch is looked at whatever its length: the line the edit ends on is the punch line. A
 * stretch where nothing worth a title is said keeps the speaker.
 */
export function placeTitles(
  edl: Edl,
  words: readonly (SpokenWord & { prob?: number })[],
  taken: readonly { fromFrame: number; toFrame: number }[],
  language: string | undefined,
  g: StyleProfile["graphics"],
  maxGapS: number,
  freeSide: FreeSide = () => "right",
): Graphic[] {
  const fps = edl.output.fps;
  const total = edlDurationFrames(edl);
  const t = g.titles;
  const max = Math.ceil((t.maxPerMin * total) / fps / 60);
  const maxGap = maxGapS * fps;
  const margin = Math.round(TITLE_MARGIN_S * fps);
  const minSpan = Math.round(t.minDurationS * fps);
  const maxSpan = Math.round(t.maxDurationS * fps);
  interface Slot {
    phrase: Phrase;
    fromFrame: number;
    toFrame: number;
    key: string;
    /** It covers the end of the picture before it: full frame. */
    over?: boolean;
  }
  const slots: Slot[] = strongPhrases(words, language, fps).flatMap((phrase) => {
    let fromFrame = Math.max(0, phrase.fromFrame - Math.round(TITLE_LEAD_S * fps));
    const wanted = phrase.endFrame + Math.round(TITLE_HOLD_S * fps);
    const toFrame = Math.min(total, Math.max(fromFrame + minSpan, wanted));
    // On the last words, the panel comes in a little earlier to have its time on screen.
    if (toFrame === total && toFrame - fromFrame < minSpan)
      fromFrame = Math.max(0, fromFrame - Math.round(TITLE_EARLY_S * fps), total - minSpan);
    // A phrase said too slowly for a title would be cut before its last word.
    if (toFrame - fromFrame > maxSpan) return [];
    const key = phrase.words
      .slice(...phrase.key)
      .map((w) => bare(w.text))
      .join(" ");
    return [{ phrase, fromFrame, toFrame, key }];
  });
  // Footage and pictures already there, those of the EDL's own overlay tracks included.
  const busy = [
    ...taken,
    ...edl.video
      .slice(1)
      .filter((x) => x.id !== FOOTAGE_TRACK)
      .flatMap((x) => x.clips.map((c) => ({ fromFrame: c.at, toFrame: clipEnd(c, fps) }))),
  ].sort((x, y) => x.fromFrame - y.fromFrame);
  const gaps: { from: number; to: number }[] = [];
  let end = 0;
  for (const b of [...busy, { fromFrame: total, toFrame: total }]) {
    if (b.fromFrame - end > maxGap || (b.fromFrame === total && end < total))
      gaps.push({ from: end, to: b.fromFrame });
    end = Math.max(end, b.toFrame);
  }
  const dead = (points: readonly number[]) => {
    let d = 0;
    for (let k = 1; k < points.length; k++)
      d += Math.max(0, (points[k] as number) - (points[k - 1] as number) - maxGap);
    return d / fps;
  };
  const fill = (order: readonly (typeof gaps)[number][]) => {
    const chosen: Slot[] = [];
    const used = new Set<string>();
    let value = 0;
    for (const gap of order) {
      const inside = slots
        .map((s): Slot => {
          const overFrom = gap.from - Math.round(TITLE_OVER_S * fps);
          const near = gap.from > 0 && s.phrase.fromFrame >= overFrom && s.fromFrame < gap.from + margin;
          if (!near) return s;
          return {
            ...s,
            over: true,
            fromFrame: overFrom,
            toFrame: Math.min(total, Math.max(s.toFrame, overFrom + minSpan)),
          };
        })
        // On the last words, it stays to the end: no flash of the speaker after it.
        .map((s): Slot => (s.toFrame > total - margin ? { ...s, toFrame: total } : s))
        .filter(
          (s) =>
            (s.over || s.fromFrame >= gap.from + margin) &&
            s.toFrame - s.fromFrame <= maxSpan &&
            s.toFrame - s.fromFrame >= minSpan &&
            (s.toFrame === total || s.toFrame <= gap.to - margin) &&
            !used.has(s.key),
        )
        .sort((x, y) => y.phrase.score - x.phrase.score)
        .slice(0, PHRASES_PER_GAP)
        .sort((x, y) => x.fromFrame - y.fromFrame);
      const room = Math.min(TITLES_PER_GAP, max - chosen.length);
      let best: { slots: Slot[]; value: number } = { slots: [], value: -10 * dead([gap.from, gap.to]) };
      const search = (from: number, picked: Slot[]) => {
        if (picked.length > 0) {
          const worth =
            -10 * dead([gap.from, ...picked.flatMap((s) => [s.fromFrame, s.toFrame]), gap.to]) +
            // A figure or a date is worth its place; a plain statement only if it fills a hole.
            picked.reduce((v, s) => v + s.phrase.score - TITLE_WORTH, 0);
          if (worth > best.value) best = { slots: picked, value: worth };
        }
        if (picked.length >= room) return;
        const last = picked.at(-1);
        for (let k = from; k < inside.length; k++) {
          const s = inside[k] as Slot;
          if (last && s.fromFrame < last.toFrame + margin) continue;
          if (picked.some((p) => p.key === s.key)) continue;
          search(k + 1, [...picked, s]);
        }
      };
      search(0, []);
      value += best.value;
      for (const s of best.slots) {
        chosen.push(s);
        used.add(s.key);
      }
    }
    return { chosen, value };
  };
  // Words said twice go to the stretch that needs them: the longest first, or the last.
  const long = [...gaps].sort((x, y) => y.to - y.from - (x.to - x.from));
  const [one, other] = [fill(long), fill([...long].reverse())];
  const { chosen } = other.value > one.value ? other : one;
  const wide = edl.output.width > edl.output.height;
  let lastSide = true;
  return chosen
    .sort((x, y) => x.fromFrame - y.fromFrame)
    .map((s, n): Graphic => {
      // Full frame and beside the speaker in turn; what counts up gets the frame.
      const full = s.over || s.phrase.kind === "quantity" || t.style === "full";
      const free =
        wide && !full && (t.style === "side" || !lastSide) ? freeSide(s.fromFrame, s.toFrame) : undefined;
      const side = free !== undefined;
      lastSide = side;
      return {
        id: `auto-title-${String(n + 1).padStart(3, "0")}`,
        type: "title",
        style: side ? "side" : "full",
        fromFrame: s.fromFrame,
        toFrame: s.toFrame,
        x: free === "left" ? 0.24 : side ? 0.76 : 0.5,
        y: side ? 0.45 : 0.5,
        color: g.color,
        accent: g.accent,
        sizeRel: g.sizeRel,
        enter: free ?? (n % 4 < 2 ? "right" : "left"),
        lines: titleLines(s.phrase, language).map((l) => ({
          accent: l.accent,
          words: l.words.map((w) => ({
            ...w,
            text: w.text.toUpperCase(),
            fromFrame: Math.max(s.fromFrame, w.fromFrame),
          })),
        })),
        why: { kind: `title-${s.phrase.kind}`, note: s.phrase.words.map((w) => w.text).join(" ") },
      };
    });
}

/**
 * « A vs B » screens where the speaker sets two things against each other
 * (`oppositions`): the left half comes in on the first side, the right half on
 * the second, and the screen stays a beat after it. Never over another graphic,
 * at most `maxPerMin`. Captions are styled for display (no punctuation), so the
 * words are read back from the transcript when the caption says where from.
 */
export function placeVersus(
  edl: Edl,
  ctx: PassContext,
  words: readonly CaptionWord[],
  taken: readonly Graphic[],
  g: StyleProfile["graphics"],
): Graphic[] {
  const fps = edl.output.fps;
  const total = edlDurationFrames(edl);
  const v = g.versus;
  const spoken = spokenWords(words, ctx);
  const language = dominantLanguage(ctx.analysis.transcripts);
  const max = Math.max(1, Math.floor((v.maxPerMin * total) / fps / 60));
  const minSpan = Math.round(v.minDurationS * fps);
  const maxSpan = Math.round(v.maxDurationS * fps);
  const out: Graphic[] = [];
  for (const o of oppositions(spoken, language, fps)) {
    if (out.length >= max) break;
    const from = Math.max(0, o.leftFrame - 2);
    const to = Math.min(total, from + maxSpan, Math.max(from + minSpan, o.endFrame + Math.round(1.2 * fps)));
    if (to - from < minSpan || o.rightFrame >= to) continue;
    if ([...taken, ...out].some((x) => from < x.toFrame && x.fromFrame < to)) continue;
    out.push({
      id: `auto-versus-${String(out.length + 1).padStart(3, "0")}`,
      type: "versus",
      fromFrame: from,
      toFrame: to,
      x: 0.5,
      y: 0.5,
      color: g.color,
      accent: g.accent,
      sizeRel: g.sizeRel,
      left: o.left.slice(0, 32),
      right: o.right.slice(0, 32),
      rightFrame: Math.max(from, o.rightFrame),
      ...(o.winner ? { winner: o.winner } : {}),
      why: { kind: "opposition", note: `${o.left} vs ${o.right}` },
    });
  }
  return out;
}

const bare = (t: string) =>
  t
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[^\p{L}\p{N}' -]+/gu, "")
    .trim();

/** Least time between two pictures of the subject, when the speaker names it again (s). */
const SAME_AGAIN_S = 8;
/** The subject fills a gap where one of its words is said this close (s)… */
const ABOUT_S = 3;
/** …or anywhere, when the gap is this many times too long. */
const LONG_GAPS = 3;
/** A blocked picture may come this long after its word, no later. */
const LATE_S = 1.2;
/** The hook picture starts here… */
const HOOK_AT_S = 0.6;
/** …when no keyword picture would come before this. */
const HOOK_LATE_S = 4;

/** « SpaceX's », « spacecrafts » → the term they are a mention of. */
const mention = (t: string) =>
  bare(t)
    .split(" ")
    .map((w) => w.replace(/'s?$/, "").replace(/s$/, ""))
    .join(" ");

export interface PlacedImages {
  pictures: Graphic[];
  /** Overlay clips: footage that replaces the speaker, the voice going on underneath. */
  footage: EdlInput["video"][number]["clips"];
  sources: Edl["sources"];
}

/**
 * Pictures on their keyword: when a term with a picture is said, the picture comes
 * in two frames before the word; a term with several (footage, then a photo) shows
 * the next one each time it is said again. Never over another graphic or cutaway,
 * never closer than `minSpacingS`, at most `maxPerMin`; with style "mix", full
 * frames (footage included) and cards alternate, and entries alternate sides.
 * What shows the subject of the edit (`topic`) also comes in when the subject is
 * named alone, then in the stretches still longer than `maxGapS`.
 */
export function placeImages(
  edl: Edl,
  words: readonly { text: string; fromFrame: number; toFrame: number }[],
  taken: readonly Graphic[],
  illustrations: readonly Illustration[],
  g: StyleProfile["graphics"],
  maxGapS = Number.POSITIVE_INFINITY,
  freeSide: FreeSide = () => "right",
  /** A title opens the edit: no picture is needed under the hook. */
  opens = false,
): PlacedImages {
  const fps = edl.output.fps;
  const total = edlDurationFrames(edl);
  const spacing = Math.round(g.images.minSpacingS * fps);
  const max = Math.max(1, Math.floor((g.images.maxPerMin * total) / fps / 60));
  const byTerm = new Map<string, Illustration[]>();
  for (const i of illustrations) {
    const key = mention(i.term);
    byTerm.set(key, [...(byTerm.get(key) ?? []), i]);
  }
  const busy = [
    ...taken,
    ...edl.video
      .slice(1)
      .filter((t) => t.id !== FOOTAGE_TRACK)
      .flatMap((t) => t.clips.map((c) => ({ fromFrame: c.at, toFrame: clipEnd(c, fps) }))),
  ];
  const spanOf = (pic: Illustration) =>
    pic.video
      ? Math.floor(Math.min(g.images.videoS, pic.video.out - pic.video.in) * fps + 1e-6)
      : Math.round(g.images.durationS * fps);
  const late = Math.round(LATE_S * fps);
  // A card never hides the face: in a wide frame, beside the speaker; a speaker in the middle
  // leaves no room, and the picture takes the frame. In a vertical frame the face fills the
  // middle and the platforms' interface covers the bottom: a picture always takes the frame,
  // unless the profile asks for cards.
  const vertical = edl.output.height > edl.output.width;
  interface Slot {
    pic: Illustration;
    fromFrame: number;
    toFrame: number;
    note: string;
  }
  const subjectSaid = Math.max(0, ...illustrations.map((i) => i.topic ?? 0));
  const plan = (hook: Illustration | undefined): Slot[] => {
    const left = new Map([...byTerm].map(([k, v]) => [k, [...v]]));
    const slots: Slot[] = [];
    let lastStart = Number.NEGATIVE_INFINITY;
    const busyUntil = (from: number, to: number) =>
      [...busy, ...slots]
        .filter((o) => from < o.toFrame && o.fromFrame < to)
        .reduce((m, o) => Math.max(m, o.toFrame), -1);
    const push = (pic: Illustration, from: number, why = "") => {
      const key = mention(pic.term);
      left.set(
        key,
        (left.get(key) ?? []).filter((p) => p !== pic),
      );
      lastStart = from;
      const toFrame = Math.min(total, from + spanOf(pic));
      slots.push({ pic, fromFrame: from, toFrame, note: `${pic.term}${why}` });
    };
    /**
     * What is left of the subject, the most talked about first; about `word` when given.
     * Without a word, the subject alone: a side topic (a phone) would come from nowhere.
     */
    const onTopic = (word?: string) =>
      [...left]
        .filter(([k]) => !word || k.split(" ").includes(word))
        .flatMap(([, v]) => v.filter((p) => p.topic && (word || p.topic >= 0.75 * subjectSaid)))
        .sort((x, y) => (y.topic ?? 0) - (x.topic ?? 0))[0];
    if (hook) {
      const from = Math.round(HOOK_AT_S * fps);
      const span = spanOf(hook);
      if (busyUntil(from, from + span) < 0 && total - from >= span) push(hook, from, " (hook)");
    }
    for (let k = 0; k < words.length && slots.length < max; k++) {
      const w = words[k] as (typeof words)[number];
      const next = words[k + 1];
      const one = mention(w.text);
      const pair = next ? left.get(`${one} ${mention(next.text)}`)?.[0] : undefined;
      const pic = pair ?? left.get(one)?.[0] ?? (one ? onTopic(one) : undefined);
      if (!pic) continue;
      // Just shown: its next picture is worth more where nothing else comes.
      const same = slots.findLast((s) => mention(s.pic.term) === mention(pic.term));
      if (pic.topic && same && w.fromFrame - same.toFrame < SAME_AGAIN_S * fps) continue;
      const span = spanOf(pic);
      // On the word; if the previous picture is still too close, a little later, while the
      // sentence is still about it (at most LATE_S after the word ends), never skipped outright.
      const said = (pair && next ? next : w).toFrame;
      let from = Math.max(0, w.fromFrame - 2, lastStart + spacing);
      for (let guard = 0; guard < 4; guard++) {
        const until = busyUntil(from, from + span);
        if (until < 0) break;
        from = until + 1;
      }
      if (from > said + late || total - from < Math.round(1 * fps) || busyUntil(from, from + span) >= 0)
        continue;
      push(pic, from);
    }
    // Long stretches of face-cam: the subject again, at the start of a phrase near the middle.
    const maxGap = maxGapS * fps;
    const skipped = new Set<number>();
    while (slots.length < max) {
      const shown = [...busy, ...slots].sort((x, y) => x.fromFrame - y.fromFrame);
      let end = 0;
      let gap: { from: number; to: number } | undefined;
      for (const s of [...shown, { fromFrame: total, toFrame: total }]) {
        const size = s.fromFrame - end;
        if (size > maxGap && !skipped.has(end) && size > (gap ? gap.to - gap.from : 0))
          gap = { from: end, to: s.fromFrame };
        end = Math.max(end, s.toFrame);
      }
      const pic = onTopic();
      if (!gap || !pic) break;
      const { from: a, to: b } = gap;
      const span = spanOf(pic);
      const middle = (a + b - span) / 2;
      // Where the speaker is on the subject: a boat over a line about his father says nothing.
      const about = new Set((pic.about ?? []).map((w) => mention(w)));
      const related = words.filter((w) => about.has(mention(w.text))).map((w) => w.fromFrame);
      const near = (frame: number) =>
        related.some((r) => r >= frame - ABOUT_S * fps && r <= frame + span + ABOUT_S * fps);
      const anywhere = about.size === 0 || b - a > LONG_GAPS * maxGap;
      const at = words
        .map((w, k) => ({ frame: w.fromFrame - 2, pause: w.fromFrame - (words[k - 1]?.toFrame ?? 0) }))
        .filter((w) => w.frame >= a + spacing / 3 && w.frame + span <= b - spacing / 3)
        .map((w) => ({ ...w, near: near(w.frame) }))
        .filter((w) => anywhere || w.near)
        // A pause of half a second is worth two seconds away from the middle.
        .map((w) => ({
          ...w,
          cost: Math.abs(w.frame - middle) - 4 * Math.min(w.pause, fps / 2) - (w.near ? b - a : 0),
        }))
        .sort((x, y) => x.cost - y.cost)[0];
      if (at) push(pic, at.frame, " (subject)");
      else skipped.add(a);
    }
    return slots.sort((x, y) => x.fromFrame - y.fromFrame);
  };
  let slots = plan(undefined);
  // A Short that opens on a talking head for seconds loses the viewer: when the first picture
  // comes late, the subject of the edit (else the best-ranked term) is shown under the hook.
  // Not the only picture of its word when another subject has one to spare: it would be missing
  // when the word is said.
  const ranked = [...illustrations].sort((x, y) => (y.topic ?? 0) - (x.topic ?? 0));
  const spare = ranked.find(
    (i) => (byTerm.get(mention(i.term))?.length ?? 0) > 1 && (i.topic ?? 0) >= 0.75 * (ranked[0]?.topic ?? 0),
  );
  const subject = spare ?? ranked[0];
  if (!opens && (slots[0]?.fromFrame ?? total) > Math.round(HOOK_LATE_S * fps) && subject)
    slots = plan(subject);

  const out: PlacedImages = { pictures: [], footage: [], sources: {} };
  let lastFull = false;
  for (const [n, { pic, fromFrame, toFrame, note }] of slots.entries()) {
    if (pic.video) {
      lastFull = true;
      const id = `footage-${String(out.footage.length + 1).padStart(3, "0")}`;
      const { in: start, durationS, width, height, fps: rate } = pic.video;
      out.sources[id] = {
        path: pic.file,
        durationS,
        width,
        height,
        ...(rate ? { fps: rate } : {}),
        hasAudio: false,
        role: "broll",
      };
      out.footage.push({
        id,
        source: id,
        in: start,
        out: Math.round((start + (toFrame - fromFrame) / fps) * 1e6) / 1e6,
        at: fromFrame,
        why: { kind: "broll", note },
      });
      continue;
    }
    const label = pic.label ?? (pic.term.includes(" ") ? pic.term : undefined);
    const wanted: "full" | "card" =
      g.images.style !== "mix" ? g.images.style : lastFull && !vertical ? "card" : "full";
    const free: ReturnType<FreeSide> =
      wanted === "card" && !vertical ? freeSide(fromFrame, toFrame) : undefined;
    const style: "full" | "card" = wanted === "card" && !vertical && !free ? "full" : wanted;
    const spot =
      style === "full"
        ? { x: 0.5, y: 0.5 }
        : vertical
          ? { x: 0.5, y: 0.85 }
          : { x: free === "left" ? 0.24 : 0.76, y: 0.4 };
    lastFull = style === "full";
    out.pictures.push({
      id: `auto-image-${String(out.pictures.length + 1).padStart(3, "0")}`,
      type: "image",
      fromFrame,
      toFrame,
      ...spot,
      color: g.color,
      accent: g.accent,
      sizeRel: 0.08,
      src: pic.file,
      style,
      // A card slides in from its own side, never across the face.
      enter: free ?? (n % 2 === 0 ? "right" : "left"),
      ...(label ? { label: label.toUpperCase().slice(0, 40) } : {}),
      ...(pic.credit ? { credit: pic.credit.slice(0, 300) } : {}),
      why: { kind: "keyword-image", note },
    });
  }
  return out;
}
