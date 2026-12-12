import {
  type Diagnostic,
  dominantLanguage,
  type Edl,
  EdlSchema,
  edlDurationFrames,
  type Graphic,
  type Illustration,
  type Pass,
  type PassContext,
  type StyleProfile,
  tr,
} from "@cutkiller/core";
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
 * year (1900–2100 said alone).
 */
export function spokenNumbers(words: readonly { text: string; fromFrame: number }[]): SpokenNumber[] {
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
    const year = !hasUnit && Number.isInteger(value) && value >= 1900 && value <= 2100;
    if (year || (!hasUnit && value < 10) || value > 1e12) continue;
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
    if (g.numbers)
      for (const num of spokenNumbers(words)) {
        const from = Math.max(0, num.frame - LEAD_FRAMES);
        const to = Math.min(total, from + span);
        if (from < lastEnd + spacing || to - from < Math.round(0.8 * fps)) continue;
        graphics.push({
          id: `auto-counter-${String(++n).padStart(3, "0")}`,
          type: "counter",
          fromFrame: from,
          toFrame: to,
          x: 0.5,
          y: g.y,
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
    const pictures = g.images.enabled ? placeImages(edl, words, graphics, ctx.illustrations ?? [], g) : [];
    graphics.push(...pictures);
    diagnostics.push({
      level: "info",
      code: "graphics.summary",
      message: tr(
        `${n} counter(s) on spoken numbers, ${versus.length} A-vs-B screen(s), ${pictures.length} picture(s) on keywords`,
        `${n} compteur(s) sur des nombres prononcés, ${versus.length} écran(s) A vs B, ${pictures.length} image(s) sur des mots-clés`,
      ),
    });
    return { edl: EdlSchema.parse({ ...edl, graphics }), diagnostics };
  },
};

type CaptionWord = Edl["captions"][number]["words"][number];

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
  const transcripts = ctx.analysis.transcripts;
  const spoken: SpokenWord[] = words.map((w) => {
    const t =
      w.source !== undefined && w.wordId !== undefined ? transcripts?.[w.source]?.words[w.wordId] : undefined;
    return { text: t?.text ?? w.text, fromFrame: w.fromFrame, toFrame: w.toFrame };
  });
  const language = dominantLanguage(transcripts);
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

/**
 * Pictures on their keyword: the first time a term with a picture is said, the
 * picture comes in two frames before the word. Never over another graphic,
 * never closer than `minSpacingS`, at most `maxPerMin`; with style "mix",
 * cutaways (full frame) and cards alternate, and entries alternate sides.
 */
/** A blocked picture may come this long after its word, no later. */
const LATE_S = 1.2;
/** The hook picture starts here… */
const HOOK_AT_S = 0.6;
/** …when no keyword picture would come before this. */
const HOOK_LATE_S = 4;

export function placeImages(
  edl: Edl,
  words: readonly { text: string; fromFrame: number; toFrame: number }[],
  taken: readonly Graphic[],
  illustrations: readonly Illustration[],
  g: StyleProfile["graphics"],
): Graphic[] {
  const fps = edl.output.fps;
  const total = edlDurationFrames(edl);
  const span = Math.round(g.images.durationS * fps);
  const spacing = Math.round(g.images.minSpacingS * fps);
  const max = Math.max(1, Math.floor((g.images.maxPerMin * total) / fps / 60));
  const byTerm = new Map(illustrations.map((i) => [bare(i.term), i]));
  const late = Math.round(LATE_S * fps);
  // A card never hides the face: in a vertical frame the face fills the upper half and the
  // captions sit around 2/3, so the card goes under them; in a wide frame, to the right.
  const cardSpot = edl.output.height > edl.output.width ? { x: 0.5, y: 0.85 } : { x: 0.76, y: 0.4 };
  const place = (hook: Illustration | undefined): Graphic[] => {
    const used = new Set<string>();
    const out: Graphic[] = [];
    let lastStart = Number.NEGATIVE_INFINITY;
    const busyUntil = (from: number, to: number) =>
      [...taken, ...out]
        .filter((o) => from < o.toFrame && o.fromFrame < to)
        .reduce((m, o) => Math.max(m, o.toFrame), -1);
    const push = (pic: Illustration, term: string, from: number) => {
      const n = out.length;
      const label = pic.label ?? (term.includes(" ") ? term : undefined);
      const style = g.images.style === "mix" ? (n % 2 === 0 ? "full" : "card") : g.images.style;
      used.add(term);
      lastStart = from;
      out.push({
        id: `auto-image-${String(n + 1).padStart(3, "0")}`,
        type: "image",
        fromFrame: from,
        toFrame: Math.min(total, from + span),
        ...(style === "card" ? cardSpot : { x: 0.5, y: 0.5 }),
        color: g.color,
        accent: g.accent,
        sizeRel: 0.08,
        src: pic.file,
        style,
        enter: n % 2 === 0 ? "right" : "left",
        ...(label ? { label: label.toUpperCase().slice(0, 40) } : {}),
        ...(pic.credit ? { credit: pic.credit.slice(0, 300) } : {}),
        why: { kind: "keyword-image", note: hook && n === 0 ? `${term} (hook)` : term },
      });
    };
    if (hook) {
      const from = Math.round(HOOK_AT_S * fps);
      if (busyUntil(from, from + span) < 0 && total - from >= span) push(hook, bare(hook.term), from);
    }
    for (let k = 0; k < words.length && out.length < max; k++) {
      const w = words[k] as (typeof words)[number];
      const one = bare(w.text);
      const two = words[k + 1] ? `${one} ${bare((words[k + 1] as (typeof words)[number]).text)}` : "";
      const term = byTerm.has(two) && !used.has(two) ? two : byTerm.has(one) && !used.has(one) ? one : "";
      const pic = term ? byTerm.get(term) : undefined;
      if (!pic) continue;
      // On the word; if the previous picture is still too close, a little later, while the
      // sentence is still about it (at most LATE_S after the word ends), never skipped outright.
      const said = (term === two ? (words[k + 1] as (typeof words)[number]) : w).toFrame;
      let from = Math.max(0, w.fromFrame - 2, lastStart + spacing);
      for (let guard = 0; guard < 4; guard++) {
        const until = busyUntil(from, from + span);
        if (until < 0) break;
        from = until + 1;
      }
      if (from > said + late || total - from < Math.round(1 * fps) || busyUntil(from, from + span) >= 0)
        continue;
      push(pic, term, from);
    }
    return out;
  };
  const out = place(undefined);
  // A Short that opens on a talking head for seconds loses the viewer: when the first picture
  // comes late, the main subject (the best-ranked term) is shown under the hook instead.
  const first = out[0]?.fromFrame ?? total;
  if (first > Math.round(HOOK_LATE_S * fps) && illustrations[0]) return place(illustrations[0]);
  return out;
}
