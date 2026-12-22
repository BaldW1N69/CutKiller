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
