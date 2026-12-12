import {
  type Diagnostic,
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
    const pictures = g.images.enabled ? placeImages(edl, words, graphics, ctx.illustrations ?? [], g) : [];
    graphics.push(...pictures);
    diagnostics.push({
      level: "info",
      code: "graphics.summary",
      message: tr(
        `${n} counter(s) on spoken numbers, ${pictures.length} picture(s) on keywords`,
        `${n} compteur(s) sur des nombres prononcés, ${pictures.length} image(s) sur des mots-clés`,
      ),
    });
    return { edl: EdlSchema.parse({ ...edl, graphics }), diagnostics };
  },
};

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
  const used = new Set<string>();
  const out: Graphic[] = [];
  let lastStart = Number.NEGATIVE_INFINITY;
  const busy = (from: number, to: number) =>
    [...taken, ...out].some((o) => from < o.toFrame && o.fromFrame < to);
  for (let k = 0; k < words.length && out.length < max; k++) {
    const w = words[k] as (typeof words)[number];
    const one = bare(w.text);
    const two = words[k + 1] ? `${one} ${bare((words[k + 1] as (typeof words)[number]).text)}` : "";
    const term = byTerm.has(two) && !used.has(two) ? two : byTerm.has(one) && !used.has(one) ? one : "";
    const pic = term ? byTerm.get(term) : undefined;
    if (!pic) continue;
    const from = Math.max(0, w.fromFrame - 2);
    const to = Math.min(total, from + span);
    if (from < lastStart + spacing || to - from < Math.round(1 * fps) || busy(from, to)) continue;
    used.add(term);
    const n = out.length;
    const style = g.images.style === "mix" ? (n % 2 === 0 ? "full" : "card") : g.images.style;
    out.push({
      id: `auto-image-${String(n + 1).padStart(3, "0")}`,
      type: "image",
      fromFrame: from,
      toFrame: to,
      x: 0.5,
      y: style === "card" ? 0.3 : 0.5,
      color: g.color,
      accent: g.accent,
      sizeRel: 0.08,
      src: pic.file,
      style,
      enter: n % 2 === 0 ? "right" : "left",
      label: term.toUpperCase().slice(0, 40),
      ...(pic.credit ? { credit: pic.credit.slice(0, 300) } : {}),
      why: { kind: "keyword-image", note: term },
    });
    lastStart = from;
  }
  return out;
}
