/**
 * Numbers said in words. Speech recognition writes small ones out (« nine-year »,
 * « huit ans et demi »): they weigh as much as digits in an opening line, and an
 * animated title shows them as a figure that counts up.
 */

interface NumberGrammar {
  /** Words that are a number of their own. « one » / « un » are left out: mostly articles. */
  units: Readonly<Record<string, number>>;
  /** Words that multiply what comes before. */
  scales: Readonly<Record<string, number>>;
  /** Word between the parts (« two hundred and ten »). */
  and: string;
  /** « and a half » after the number (en) or after its unit (fr). */
  half: readonly (readonly string[])[];
}

const GRAMMARS: Readonly<Record<string, NumberGrammar>> = {
  en: {
    units: {
      two: 2,
      three: 3,
      four: 4,
      five: 5,
      six: 6,
      seven: 7,
      eight: 8,
      nine: 9,
      ten: 10,
      eleven: 11,
      twelve: 12,
      thirteen: 13,
      fourteen: 14,
      fifteen: 15,
      sixteen: 16,
      seventeen: 17,
      eighteen: 18,
      nineteen: 19,
      twenty: 20,
      thirty: 30,
      forty: 40,
      fifty: 50,
      sixty: 60,
      seventy: 70,
      eighty: 80,
      ninety: 90,
    },
    scales: { hundred: 100, thousand: 1e3, million: 1e6, billion: 1e9 },
    and: "and",
    half: [["and", "a", "half"]],
  },
  fr: {
    units: {
      deux: 2,
      trois: 3,
      quatre: 4,
      cinq: 5,
      six: 6,
      sept: 7,
      huit: 8,
      neuf: 9,
      dix: 10,
      onze: 11,
      douze: 12,
      treize: 13,
      quatorze: 14,
      quinze: 15,
      seize: 16,
      vingt: 20,
      trente: 30,
      quarante: 40,
      cinquante: 50,
      soixante: 60,
      cent: 100,
      mille: 1e3,
    },
    scales: { cent: 100, cents: 100, mille: 1e3, million: 1e6, millions: 1e6, milliard: 1e9, milliards: 1e9 },
    and: "et",
    half: [
      ["et", "demi"],
      ["et", "demie"],
    ],
  },
};

const bare = (t: string) =>
  t
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[^\p{L}\p{N}'.,-]+/gu, "")
    .replace(/^[-',.]+|[-',.]+$/g, "");

const grammar = (language?: string) => GRAMMARS[(language ?? "").slice(0, 2).toLowerCase()];

/** « twenty-five » → 25, « dix-sept » → 17, « nine » → 9; undefined when the word is not a number. */
function wordValue(w: string, g: NumberGrammar): number | undefined {
  const own = (k: string) => (Object.hasOwn(g.units, k) ? g.units[k] : undefined);
  const direct = own(w);
  if (direct !== undefined) return direct;
  const parts = w.split("-");
  if (parts.length < 2) return undefined;
  let total = 0;
  for (const p of parts) {
    // « quatre-vingts » and what follows it.
    if ((p === "vingt" || p === "vingts") && total === 4) total = 80;
    else {
      const v = own(p) ?? (p === "one" || p === "un" ? 1 : undefined);
      if (v === undefined) return undefined;
      total += v;
    }
  }
  return total;
}

export interface NumberInWords {
  value: number;
  /** Words it takes, from `at`. */
  used: number;
}

/**
 * The number that starts at word `at` (« eight and a half » → 8.5, « two hundred » → 200),
 * undefined when that word is not one or the language is not covered (en, fr).
 */
export function numberInWords(
  words: readonly string[],
  at: number,
  language?: string,
): NumberInWords | undefined {
  const g = grammar(language);
  if (!g) return undefined;
  const w = (k: number) => bare(words[at + k] ?? "");
  // A comma or a full stop after a word ends the number (« five, six »).
  const open = (k: number) => !/[,.;:!?…]$/.test((words[at + k] ?? "").trim());
  const first = wordValue(w(0), g);
  if (first === undefined) return undefined;
  let value = first;
  let used = 1;
  let group = first;
  let total = 0;
  while (open(used - 1)) {
    const next = w(used);
    const scale = Object.hasOwn(g.scales, next) ? g.scales[next] : undefined;
    if (scale !== undefined) {
      if (scale === 100) group *= 100;
      else {
        total += group * scale;
        group = 0;
      }
      used++;
    } else {
      const joined = next === g.and && open(used) ? 1 : 0;
      const more = wordValue(w(used + joined), g);
      // « twenty five », « two hundred and ten »; not « five six ».
      const fits =
        more !== undefined &&
        ((group >= 100 && more < 100) || (group >= 20 && group % 10 === 0 && more < 10));
      if (!fits) break;
      group += more;
      used += joined + 1;
    }
    value = total + group;
  }
  for (const h of g.half)
    if (open(used - 1) && h.every((p, k) => w(used + k) === p))
      return { value: value + 0.5, used: used + h.length };
  return { value, used };
}

/** Words of « and a half » said after the unit (« deux ans et demi »), 0 when there are none at `at`. */
export function halfAfterUnit(words: readonly string[], at: number, language?: string): number {
  const h = grammar(language)?.half.find((seq) => seq.every((p, k) => bare(words[at + k] ?? "") === p));
  return h?.length ?? 0;
}

/** Whether a line says a number, in digits (« 9 ») or in words (« nine-year »). */
export function saysNumber(words: readonly string[], language?: string): boolean {
  const g = grammar(language);
  return words.some((t) => {
    if (/\d/.test(t)) return true;
    if (!g) return false;
    const w = bare(t);
    return wordValue(w, g) !== undefined || w.split("-").some((p) => Object.hasOwn(g.units, p));
  });
}

/** What `exactNumberInWords` reads on top of the grammars above. */
const EXACT: Readonly<
  Record<
    string,
    { units: Readonly<Record<string, number>>; point: string; hundreds: ReadonlySet<string>; part: RegExp }
  >
> = {
  en: {
    units: { zero: 0, one: 1, a: 1 },
    point: "point",
    hundreds: new Set(["hundred"]),
    // « twenty third », « two thirds »: an order or a part, not the number alone.
    part: /^(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|halves|thirds|quarters|fifths|tenths)$/,
  },
  fr: {
    units: { zéro: 0, un: 1, une: 1, septante: 70, huitante: 80, octante: 80, nonante: 90 },
    point: "virgule",
    hundreds: new Set(["cent", "cents"]),
    part: /^(tiers|quarts?|cinquièmes?|dixièmes?|centièmes?)$/,
  },
};

type Part =
  | { kind: "unit"; v: number; word: string }
  | { kind: "hundred" }
  | { kind: "scale"; v: number }
  | { kind: "and" }
  | { kind: "point" };

export interface ExactNumber {
  /** Undefined when the words say a number that cannot be read for sure (« five six »). */
  value: number | undefined;
  decimals: number;
  /** Words it takes, from `at`. */
  used: number;
}

/** Value of whole-number parts read as one number, undefined when they do not make one. */
function wholeValue(parts: readonly Part[], fr: boolean): number | undefined {
  let sum = 0;
  let group = 0;
  let last = Number.POSITIVE_INFINITY;
  if (parts.length === 0) return undefined;
  for (const p of parts) {
    if (p.kind === "and") continue;
    if (p.kind === "point") return undefined;
    if (p.kind === "hundred") {
      const times = group === 0 && fr ? 1 : group;
      if (times < 1 || times >= (fr ? 10 : 100) || (!fr && times % 10 === 0)) return undefined;
      group = times * 100;
    } else if (p.kind === "scale") {
      // « mille » stands alone; « million » needs a number before it.
      const times = group === 0 && fr && p.v === 1e3 ? 1 : group;
      if (times === 0 || p.v >= last) return undefined;
      sum += times * p.v;
      last = p.v;
      group = 0;
    } else {
      const rest = group % 100;
      if (p.v === 0) return parts.length === 1 ? 0 : undefined;
      if (fr && p.v === 20 && rest === 4) group += 76;
      else if (
        rest === 0 ||
        (rest >= 20 && rest % 10 === 0 && p.v < 10) ||
        // « soixante-dix », « quatre-vingt-dix-sept »
        (fr && (rest === 60 || rest === 80) && p.v < 20) ||
        (fr && (rest === 10 || rest === 70 || rest === 90) && p.v >= 7 && p.v < 10)
      )
        group += p.v;
      else return undefined;
    }
  }
  return sum + group;
}

/**
 * The number that starts at word `at`, compounds included (« vingt et un », « mille deux
 * cents », « two and a half million », « trois virgule cinq »), for checking data against
 * speech. Stricter than `numberInWords`, which titles rest on: what follows is never left
 * out, so a number that cannot be read for sure has no value. Undefined when no number
 * starts there (« one » and « un » alone are articles) or the language is not covered.
 */
export function exactNumberInWords(
  words: readonly string[],
  at: number,
  language?: string,
): ExactNumber | undefined {
  const lang = (language ?? "").slice(0, 2).toLowerCase();
  const g = grammar(language);
  const x = EXACT[lang];
  if (!g || !x) return undefined;
  const fr = lang === "fr";
  const w = (k: number) => bare(words[at + k] ?? "");
  const open = (k: number) => !/[,.;:!?…]["»”)]?$/.test((words[at + k] ?? "").trim());
  const own = (table: Readonly<Record<string, number>>, k: string) =>
    Object.hasOwn(table, k) ? table[k] : undefined;
  const partsOf = (word: string): Part[] | undefined => {
    const out: Part[] = [];
    for (const p of word.split("-")) {
      const scale = own(g.scales, p);
      const unit = own(x.units, p) ?? own(g.units, p === "vingts" ? "vingt" : p);
      if (x.hundreds.has(p)) out.push({ kind: "hundred" });
      else if (scale !== undefined) out.push({ kind: "scale", v: scale });
      else if (unit !== undefined) out.push({ kind: "unit", v: unit, word: p });
      else if (p === g.and && out.length > 0) out.push({ kind: "and" });
      else return undefined;
    }
    return out.at(-1)?.kind === "and" ? undefined : out;
  };

  // All the number words in a row: read together, or not at all.
  const parts = partsOf(w(0));
  if (!parts) return undefined;
  let used = 1;
  while (open(used - 1)) {
    const lastPart = parts.at(-1) as Part;
    const next = partsOf(w(used));
    if (next && !(!fr && w(used) === "a")) {
      parts.push(...next);
      used++;
      continue;
    }
    const after = open(used) ? partsOf(w(used + 1)) : undefined;
    const head = after?.[0];
    const joins =
      w(used) === g.and &&
      head?.kind === "unit" &&
      (fr
        ? lastPart.kind === "unit" && lastPart.v >= 20 && (head.v === 1 || head.v === 11)
        : lastPart.kind !== "unit" && head.v > 0 && head.word !== "a");
    if (!after || !(joins || w(used) === x.point)) break;
    parts.push({ kind: joins ? "and" : "point" }, ...after);
    used += 2;
  }
  const unread = (n: number): ExactNumber => ({ value: undefined, decimals: 0, used: n });
  const first = parts[0] as Part;
  const half = open(used - 1) ? (g.half.find((h) => h.every((p, k) => w(used + k) === p))?.length ?? 0) : 0;
  if (parts.length === 1 && first.kind === "unit" && first.v === 1 && (half === 0 || first.word === "a"))
    return undefined;
  if (!fr && first.kind !== "unit") return undefined;
  // « a five percent rise »
  if (first.kind === "unit" && first.word === "a" && parts[1]?.kind === "unit") return undefined;
  // « half a million », « a quarter of a million »
  if (first.kind === "unit" && first.word === "a" && /^(half|of)$/.test(bare(words[at - 1] ?? "")))
    return unread(used);

  const dot = parts.findIndex((p) => p.kind === "point");
  let value: number | undefined;
  let decimals = 0;
  if (dot >= 0) {
    const tail = parts.slice(dot + 1);
    const scale = tail.at(-1)?.kind === "scale" ? (tail.pop() as { v: number }).v : 1;
    let zeros = "";
    while (tail[0]?.kind === "unit" && tail[0].v === 0) {
      zeros += "0";
      tail.shift();
    }
    const digits = tail.every((p) => p.kind === "unit" && p.v < 10)
      ? tail.map((p) => (p as { v: number }).v).join("")
      : wholeValue(tail, fr);
    const whole = wholeValue(parts.slice(0, dot), fr);
    if (whole === undefined || digits === undefined || zeros + digits === "") return unread(used);
    value = Number(`${whole}.${zeros}${digits}`) * scale;
    if (scale === 1) decimals = `${zeros}${digits}`.length;
  } else {
    value = wholeValue(parts, fr);
    // « nineteen ninety-nine », « twenty twenty-five »: a year.
    if (value === undefined && !fr && first.kind === "unit" && (first.v === 19 || first.v === 20)) {
      const rest = parts.every((p) => p.kind === "unit") ? wholeValue(parts.slice(1), fr) : undefined;
      if (rest !== undefined && rest >= 10 && rest < 100) value = first.v * 100 + rest;
    }
  }
  if (value === undefined) return unread(used);
  if (half > 0) {
    used += half;
    const lastPart = parts.at(-1) as Part;
    const scale = open(used - 1) ? own(g.scales, w(used)) : undefined;
    if (scale !== undefined && scale >= 1e3 && lastPart.kind === "unit") {
      value = (value + 0.5) * scale;
      used++;
    } else if (lastPart.kind === "scale" && lastPart.v >= 1e6) value += lastPart.v / 2;
    else if (lastPart.kind === "unit" && dot < 0) {
      value += 0.5;
      decimals = 1;
    } else return unread(used);
  }
  if (open(used - 1) && x.part.test(w(used))) return unread(used + 1);
  return { value: Number(value.toPrecision(12)), decimals, used };
}
