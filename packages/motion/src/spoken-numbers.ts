/**
 * The numbers in transcript words: value, unit, what is counted, and what the words around
 * make of them (a ratio, a time, the number of a name). A number that cannot be read for
 * sure has no value.
 */
import { exactNumberInWords, halfAfterUnit, lexicon } from "@cutkiller/core";
import { isCounted, isMonth } from "./phrases";

/** Languages whose numbers can be read in words. */
export const COVERED: readonly string[] = ["fr", "en"];

/** The languages to read words in: the one given if it is covered, all of them when it is not known. */
export const readable = (language: string | undefined): readonly string[] =>
  language === undefined ? COVERED : COVERED.filter((l) => language.toLowerCase().slice(0, 2) === l);

export type UnitSymbol = "%" | "€" | "$" | "£";

export interface ReadNumber {
  /** Undefined when it cannot be read for sure (« 24/7 », « five six », « 2 to 3 million »). */
  value: number | undefined;
  decimals: number;
  /** Written with a « + ». */
  plus: boolean;
  symbol?: UnitSymbol;
  /** The unit or the thing counted, right after it, when it is a known one (« clients »). */
  noun?: string;
  /** Its unit was said once for two values (« 20 à 65 % »), with the other one. */
  shared: boolean;
  /** Said with a multiplier (« 3 millions »). */
  multiplied: boolean;
  /** Digits written in groups (« 2 000 », « 10,000 »): never a year, and whole. */
  grouped: boolean;
  /** One of two values with a word between them (« 20 à 30 % », « 80 or 90 »). */
  range: boolean;
  /** Not a quantity: « 8 sur 10 », « 12 h 30 », « iPhone 15 », « 12 juin ». */
  role?: "ratio" | "time" | "name" | "date";
  /** Words that follow it (after its symbol and multiplier), without accents: what it counts. */
  after: string[];
  /** Words of the number and its unit, `to` excluded. */
  from: number;
  to: number;
}

/** Lower case, straight apostrophes, no punctuation around. */
export const bare = (t: string) =>
  t
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/^[^\p{L}\p{N}%€$£+−-]+|[^\p{L}\p{N}%€$£]+$/gu, "");

/** Words of a text without accents, case or punctuation. */
export const plain = (t: string) =>
  t
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** A comma or a full stop after a word ends the number. */
const closed = (t: string) => /[.,;:!?…]["»”)]*$/.test(t.trim());

export const SYMBOLS: Readonly<Record<string, UnitSymbol>> = {
  "%": "%",
  percent: "%",
  pourcent: "%",
  pourcents: "%",
  "€": "€",
  euro: "€",
  euros: "€",
  $: "$",
  dollar: "$",
  dollars: "$",
  bucks: "$",
  "£": "£",
};
export const SCALES: Readonly<Record<string, number>> = {
  k: 1e3,
  thousand: 1e3,
  mille: 1e3,
  m: 1e6,
  million: 1e6,
  millions: 1e6,
  b: 1e9,
  bn: 1e9,
  md: 1e9,
  mds: 1e9,
  billion: 1e9,
  billions: 1e9,
  milliard: 1e9,
  milliards: 1e9,
};
export const look = <T>(table: Readonly<Record<string, T>>, k: string): T | undefined =>
  Object.hasOwn(table, k) ? table[k] : undefined;
export const exact = (v: number) => Number(v.toPrecision(12));

/** Said before a number that names something rather than counts. */
const REFERENCES = new Set([
  ...[
    "numéro",
    "page",
    "chapitre",
    "épisode",
    "article",
    "alinéa",
    "étape",
    "niveau",
    "top",
    "version",
    "route",
  ],
  ...["chambre", "salle", "saison", "années", "bus", "ligne", "vol", "covid", "number", "chapter", "episode"],
  ...["step", "level", "room", "section", "season", "flight", "phase"],
]);
const STREETS = /^(rue|avenue|boulevard|place|chemin|street|avenue|road)$/;
/** Between a number and what it counts (« 20 nouveaux clients »). */
const ADJECTIVES =
  /^(nouveau|nouveaux|nouvelle|nouvelles|petits?|petites?|grands?|grandes?|autres?|bons?|bonnes?|new|more|other|full|different|extra)$/;
const SPANS =
  /^(an|ans|année|années|mois|semaines?|jours?|heures?|minutes?|secondes?|years?|months?|weeks?|days?|hours?|seconds?)$/;

/** Digits as written in `language`; undefined when they can be read two ways (« 2,250 » in French). */
function digits(text: string, language: string): { value: number; decimals: number } | undefined {
  let t = text;
  if (/\s/.test(t)) {
    if (!/^\d{1,3}(\s\d{3})+([.,]\d+)?$/.test(t)) return undefined;
    t = t.replace(/\s/g, "");
  }
  const marks = t.replace(/\d/g, "");
  let whole = t;
  let frac = "";
  if (marks !== "") {
    const mark = marks.at(-1) as string;
    const at = t.lastIndexOf(mark);
    const tail = t.slice(at + 1);
    const grouped = /^\d{1,3}([.,]\d{3})+$/.test(t);
    if (marks.length === 1 && grouped) {
      // « 1,234 » is English for 1234; « 10,000 » is no decimal anywhere.
      if (!(language === "en" && mark === ",") && tail !== "000") return undefined;
      whole = t.replace(mark, "");
    } else if (grouped && new Set(marks).size === 1) whole = t.replace(/[.,]/g, "");
    else {
      const head = t.slice(0, at);
      if (!/^(\d+|\d{1,3}([.,]\d{3})+)$/.test(head) || head.includes(mark) || tail === "") return undefined;
      whole = head.replace(/[.,]/g, "");
      frac = tail;
    }
  }
  const value = Number(frac ? `${whole}.${frac}` : whole);
  return Number.isFinite(value) ? { value, decimals: frac.length } : undefined;
}

const DIGITS = /^([-−+]?)([$€£]?)(\d[\d.,\s]*?)\s?(k|m|md|mds|b|bn)?\s?([%€$£]?)$/;
const FRACTIONS: Readonly<Record<string, string>> = { "½": ".5", "¼": ".25", "¾": ".75" };

/** A word made of one or more of the words given. */
interface Piece {
  text: string;
  from: number;
  to: number;
}

/**
 * The numbers the recognition splits put back together: « 3 ,5% », « 3, 5 % », « 10 ,000 »,
 * « soixante -dix ».
 */
function pieces(words: readonly string[], language: string): Piece[] {
  const out: Piece[] = [];
  const unit = (t: string | undefined) => {
    const u = bare(t ?? "");
    return u === "pour" || u === "per" || look(SYMBOLS, u) !== undefined || (look(SCALES, u) ?? 0) > 0;
  };
  /** Whether the digits at word `i` end the number `head`, written up to its comma or point. */
  const ends = (head: string, i: number, alone = false) => {
    const next = words[i]?.trim() ?? "";
    if (/^000(?!\d)/.test(next)) return true;
    const m = /^(\d)\s?([%€$£]|[kM](?=$|\W))?/.exec(next);
    if (!m || /^\d\d/.test(next) || !/\d{1,3}[.,]$/.test(head)) return false;
    if (language === "en" && !head.endsWith(".")) return false;
    // « 5, 6 % » is five or six.
    if (Number(head.slice(0, -1).replace(/\D/g, "")) + 1 === Number(m[1])) return false;
    if (m[2] !== undefined) return true;
    // « 3 , 5 secondes », « 0, 5 seconde »; « 3, 5 kilos » may be three, then five.
    const counted = (alone || /^0\D/.test(head)) && isThing(bare(words[i + 1] ?? ""), language);
    return /^\d$/.test(next) && (counted || unit(words[i + 1]));
  };
  const number = (t: string) => /^\p{L}+$/u.test(t) && exactNumberInWords([t, "", ""], 0, language);
  for (let i = 0; i < words.length; i++) {
    const t = (words[i] as string).trim();
    const last = out.at(-1);
    const p = last?.text ?? "";
    const next = words[i + 1]?.trim() ?? "";
    const joins =
      (/\d$/.test(p) && (/^[.,]\d/.test(t) || (/^[.,]$/.test(t) && ends(p + t, i + 1, true)))) ||
      (/\d[.,]$/.test(p) && ends(p, i, /^[.,]$/.test(words[i - 1] as string))) ||
      (/\p{L}$/u.test(p) && /^-\p{L}/u.test(t)) ||
      (t === "-" && number(p) && number(bare(next))) ||
      (/\p{L}-$/u.test(p) && /^\p{L}/u.test(t));
    if (last && joins) {
      last.text += t;
      last.to = i + 1;
    } else out.push({ text: t, from: i, to: i + 1 });
  }
  return out;
}

/** The number that starts at word `i`, read on its own; undefined when none does. */
function readAt(
  words: readonly string[],
  b: readonly string[],
  i: number,
  language: string,
): ReadNumber | undefined {
  const open = (k: number) => k < words.length && !closed(words[k] as string);
  const word = b[i] as string;
  const base = { decimals: 0, plus: false, shared: false, multiplied: false, grouped: false, range: false };
  const unread = (to: number): ReadNumber => ({ ...base, value: undefined, after: [], from: i, to });
  // « ×2 », « x 10 »: a factor, not a quantity.
  if (/^[x×]$/i.test(words[i] as string) && /^\d/.test(words[i + 1] ?? "")) return unread(i + 2);
  if (/^[^\p{L}\p{N}]*[x×]\s?\d/iu.test(words[i] as string)) return unread(i + 1);

  let value: number;
  let decimals = 0;
  let symbol: UnitSymbol | undefined;
  let noun: string | undefined;
  let plus = false;
  let multiplied = false;
  let grouped = false;
  let to = i + 1;
  // « nine-year », « 9-year »: a number and what it counts in one word.
  const cut = word.lastIndexOf("-");
  const glued = cut > 0 && isCounted(word.slice(cut + 1), language) ? word.slice(cut + 1) : undefined;
  const body = glued ? word.slice(0, cut) : word;
  if (/\d/.test(word)) {
    let m = DIGITS.exec(body);
    if (!m) return unread(to);
    // « 1 234,5 € » in several words.
    while (
      language === "fr" &&
      /^[1-9]\d{0,2}(\s\d{3})*$/.test(m[3] as string) &&
      !m[4] &&
      !m[5] &&
      open(to - 1) &&
      /^\d{3}([.,]\d+)?\s?(k|m|md|mds|b|bn)?\s?[%€$£]?$/.test(b[to] ?? "")
    ) {
      m = DIGITS.exec(`${m[1]}${m[2]}${m[3]} ${b[to]}`) as RegExpExecArray;
      to++;
    }
    const n = digits(m[3] as string, language);
    grouped = /\d[\s.,]\d{3}$/.test(m[3] as string) && n?.decimals === 0;
    // « 5 virgule 2 »
    if (/^(virgule|point)$/.test(b[to] ?? "") && /^\d/.test(b[to + 1] ?? "")) return unread(to + 2);
    if (!n) return unread(to);
    symbol = look(SYMBOLS, m[2] || m[5] || "");
    let scale = 1;
    if (m[4]) {
      // « 5m » is a length.
      if (/^[mb]$/.test(m[4]) && !/[MB]/.test(words[to - 1] as string)) return unread(to);
      // « 4K » is a definition, « 5K » a race.
      if (m[4] === "k" && n.value < 10 && !symbol) return unread(to);
      scale = look(SCALES, m[4]) as number;
    }
    value = m[1] === "-" || m[1] === "−" ? -n.value : n.value;
    plus = m[1] === "+";
    decimals = n.decimals;
    if (open(to - 1) && language === "en" && b[to] === "hundred") {
      scale *= 100;
      to++;
    }
    const s = open(to - 1) && (b[to] ?? "").length > 2 ? look(SCALES, b[to] as string) : undefined;
    if (s) {
      scale *= s;
      to++;
    }
    // « 2 k€ », « 5 M€ »
    const short = open(to - 1) && !s && /^(k|m|md|mds)([€$£])$/.exec(b[to] ?? "");
    if (short && (short[1] !== "m" || /M/.test(words[to] as string))) {
      scale *= look(SCALES, short[1] as string) as number;
      symbol = look(SYMBOLS, short[2] as string);
      to++;
    }
    const half = open(to - 1) ? halfAfterUnit(words, to, language) : 0;
    if (half > 0) {
      value += 0.5 * Math.sign(value || 1);
      decimals = 1;
      to += half;
    }
    value = exact(value * scale);
    multiplied = scale > 1;
    if (multiplied) decimals = 0;
  } else {
    // « 65 pour cent » does not say 100.
    if (word === "cent" && /^(pour|per)$/.test(b[i - 1] ?? "")) return undefined;
    const n = glued ? exactNumberInWords([body], 0, language) : exactNumberInWords(words, i, language);
    if (!n) return undefined;
    to = i + n.used;
    if (n.value === undefined) return unread(to);
    value = n.value;
    decimals = n.decimals;
    // « two million », « trois cents », « deux millions et demi »; « mille » alone is a number.
    const said = b.slice(i, to).flatMap((w) => w.split("-"));
    while (/^(et|demie?)$/.test(said.at(-1) ?? "")) said.pop();
    const end = said.at(-1) ?? "";
    multiplied = said.length > 1 && (look(SCALES, end) !== undefined || /^(hundred|cents?)$/.test(end));
  }
  if (words[i - 1] === "+") plus = true;
  // « moins 20 % » (not « au moins », « plus ou moins », nor « 10 moins 3 »)
  if (
    /^(moins|minus|negative)$/.test(b[i - 1] ?? "") &&
    !/^(au|du|ou|or)$|\d/.test(b[i - 2] ?? "") &&
    open(i - 1)
  )
    value = -value;

  // What follows: its symbol, or what it counts.
  const end = to;
  let next = to;
  let hour = false;
  if (glued) noun = glued;
  else if (open(to - 1)) {
    // « 3 millions d'euros », « 2 millions de vues »
    // « 780 quelques dollars »
    if (language === "fr" && b[next] === "quelques" && open(next)) next++;
    const many = Math.abs(value) >= 1e6;
    if (many && b[next] === "de") next++;
    const unit = many ? (b[next] ?? "").replace(/^d'/, "") : (b[next] ?? "");
    const two = /^(pour|per)$/.test(unit) && b[next + 1] === "cent" && open(next);
    const mark = symbol ? undefined : two ? "%" : look(SYMBOLS, unit);
    if (mark) {
      symbol = mark;
      next += two ? 2 : 1;
      to = next;
    } else if (!symbol && /^(h|heures?)$/.test(unit)) {
      noun = "heures";
      to = next + 1;
      // « 12 h 30 », « 14 heures 30 »
      hour = open(next) && /^\d{1,2}$/.test(b[to] ?? "");
      if (hour) to++;
    } else if (!symbol && isThing(unit, language)) {
      noun = unit;
      to = next + 1;
    } else next = to;
  }
  // « neuf » alone is more often « new » than nine.
  if (word === "neuf" && end === i + 1 && !symbol && !noun) return undefined;
  const after = glued ? [glued] : [];
  for (let k = next; k < words.length && after.length < 4 && open(k - 1); k++)
    after.push(...plain(b[k] as string));
  if (/^(de|d|of)$/.test(after[0] ?? "") && multiplied) after.shift();
  while (ADJECTIVES.test(after[0] ?? "")) after.shift();
  // « huit ans et demi »
  const half = noun && open(to - 1) ? halfAfterUnit(words, to, language) : 0;
  if (half > 0) {
    value += 0.5;
    decimals = 1;
    to += half;
  }
  return {
    ...base,
    value,
    decimals,
    plus,
    ...(symbol ? { symbol } : {}),
    ...(noun ? { noun } : {}),
    ...(hour ? { role: "time" as const } : {}),
    multiplied,
    grouped,
    after,
    from: i,
    to,
  };
}

/** Whether a word names something counted: a unit, or a thing of the lexicon. */
export function isThing(word: string, language: string): boolean {
  const known = lexicon(language).moments?.counted ?? [];
  return isCounted(word, language) || known.includes(word) || known.includes(`${word}s`);
}

/** Whether the words around say that the value itself was gained, or lost. */
export function trend(
  words: readonly string[],
  n: ReadNumber,
  language: string,
): "rise" | "fall" | undefined {
  const lex = lexicon(language).moments;
  if (!lex) return undefined;
  const b = (i: number) => bare(words[i] ?? "").replace(/^(d|l|qu)'/, "");
  const way = (w: string) => (lex.rise.includes(w) ? "rise" : lex.fall.includes(w) ? "fall" : undefined);
  // « 20 % de plus », « 20 % off »
  for (let i = n.to; i < Math.min(words.length, n.to + 3) && !closed(words[i - 1] as string); i++) {
    const w = way(b(i));
    if (w) return w;
  }
  // « monté à 20 % » is where it stands now; « plus de 20 % » a limit.
  if (/^(à|to|at)$/.test(b(n.from - 1))) return undefined;
  for (let i = n.from - 1; i >= Math.max(0, n.from - 6) && !closed(words[i] as string); i--) {
    const w = /^(plus|moins|more|less|off)$/.test(b(i)) ? undefined : way(b(i));
    if (w) return w;
  }
  return undefined;
}

const yearLike = (n: ReadNumber) =>
  !n.symbol &&
  !n.noun &&
  !n.multiplied &&
  !n.grouped &&
  Number.isInteger(n.value) &&
  between(n.value, 1900, 2100);
const between = (v: number | undefined, a: number, b: number) => v !== undefined && v >= a && v <= b;
/** A year said alone (« en 2019 »). */
export const isYear = yearLike;

/** « 3, 5 kilos », « 3 , 75 % »: one number in two pieces, or two? */
function cutDecimal(words: readonly string[], x: ReadNumber, y: ReadNumber): boolean {
  const lone = y.from === x.to + 1 && words[x.to] === ",";
  if (!lone && y.from !== x.to) return false;
  if (!/^\d{1,3},?$/.test(words[x.from] as string) || x.to !== x.from + 1) return false;
  return (lone || /,$/.test(words[x.from] as string)) && /^\d(?!\d{2})/.test(words[y.from] as string);
}

/** Between two values said together (« 2 to maybe 3 million »). */
const ABOUT =
  /^(presque|environ|près|de|plus|quasiment|quasi|peut-être|au|moins|about|nearly|almost|around|over|maybe|perhaps|probably|like|as|much|many|more|than|up|to|roughly)$/;

/**
 * « 700, 780 quelques dollars »: the first figure is taken back for a closer one, where
 * « 20, 30 euros » and « 100, 120 euros » say about how much.
 */
function takenBack(x: ReadNumber, y: ReadNumber, b: readonly string[]): boolean {
  if (x.value === undefined || y.value === undefined || y.from !== x.to) return false;
  if (b.slice(y.from, y.to).includes("quelques")) return true;
  const unit = 10 ** Math.floor(Math.log10(Math.max(1, x.value)));
  const more = y.value - x.value;
  return unit >= 100 && x.value % unit === 0 && more > unit / 2 && more < unit;
}

/** Two values said together: the unit goes for both, a multiplier leaves doubt on the other one. */
function pair(out: readonly ReadNumber[], words: readonly string[], b: readonly string[]) {
  const open = (i: number) => !closed(words[i] as string);
  const dated = (n: ReadNumber | undefined) => n && yearLike(n) && /^(en|in)$/.test(b[n.from - 1] ?? "");
  out.forEach((x, k) => {
    let y = out[k + 1];
    // « 5 6 », « 5 euros 50 »: which number is it?
    const money = x.symbol !== undefined && x.symbol !== "%";
    if (
      y &&
      y.from === x.to &&
      open(x.to - 1) &&
      ((!x.symbol && !x.noun) || (money && !y.symbol && !y.noun))
    ) {
      x.value = undefined;
      y.value = undefined;
      return;
    }
    if (y && cutDecimal(words, x, y)) {
      x.value = undefined;
      y.value = undefined;
      return;
    }
    if (dated(x)) return;
    // « de 2 en 2019 à 3 millions »
    let link = x.to;
    if (y && dated(y) && y.from === x.to + 1) {
      link = y.to;
      y = out[k + 2];
    }
    if (!y) return;
    const gap = b.slice(link, y.from);
    const both = /^(entre|between)$/.test(b[x.from - 1] ?? "") && /^(et|and)$/.test(gap[0] ?? "");
    const linked =
      open(link - 1) &&
      (both || /^(à|to|ou|or|-|–)$/.test(words[link] === "-" ? "-" : (gap[0] ?? ""))) &&
      gap.slice(1).every((w) => ABOUT.test(w));
    // « dans les 20, 30 euros », « 2, maybe 3 million »
    const loose = /,$/.test(words[x.to - 1] ?? "") && !x.symbol && !x.noun && gap.every((w) => ABOUT.test(w));
    if (!linked && !loose) return;
    if (loose && !linked && takenBack(x, y, b)) {
      x.value = undefined;
      return;
    }
    x.range = true;
    y.range = true;
    const alone = !x.symbol && !x.noun;
    // « $2 to $3 million »: 2, or 2 million? Zero is zero either way.
    const single = x.multiplied ? y : x;
    if (x.multiplied !== y.multiplied && single.value !== 0) {
      single.value = undefined;
      return;
    }
    if (gap.length > 1 || link !== x.to) return;
    if (!alone && (x.symbol !== y.symbol || x.noun !== y.noun)) return;
    if (alone) {
      // « de 20 à 65 % »
      if (y.symbol) x.symbol = y.symbol;
      if (y.noun) x.noun = y.noun;
      x.after = y.after;
      x.shared = y.symbol !== undefined || y.noun !== undefined;
    }
  });
}

/** What is no quantity: ratios, times, dates and the numbers of names. */
function assignRoles(
  out: readonly ReadNumber[],
  words: readonly string[],
  b: readonly string[],
  language: string,
) {
  const open = (i: number) => !closed(words[i] as string);
  const names = numbersOfNames(words.map((text) => ({ text })));
  out.forEach((n, k) => {
    if (n.symbol || n.role) return;
    const prev = b[n.from - 1] ?? "";
    const next = open(n.to - 1) ? (b[n.to] ?? "") : "";
    // « 8 personnes sur 10 », « one in 20 people », « eight out of 10 »
    const out2 = prev === "of" && b[n.from - 2] === "out";
    const start = out2 ? n.from - 2 : n.from - 1;
    if (out2 || prev === "sur" || prev === "in") {
      const x = out[k - 1];
      const near = prev === "in" ? 0 : 2;
      const counted =
        x &&
        !x.symbol &&
        start - x.to >= 0 &&
        start - x.to <= near &&
        open(x.to - 1) &&
        !yearLike(x) &&
        !(prev === "in" && (x.noun || x.multiplied))
          ? x
          : undefined;
      const one = b.slice(Math.max(0, start - 1 - near), start).some((w) => /^(un|une|one)$/.test(w));
      const spans = SPANS.test(n.noun ?? "");
      const things = prev === "sur" && !counted && n.noun;
      // « sur 100 clients, 80 reviennent », « out of 100 people »
      const base = out2 || (prev === "sur" && (start === 0 || !open(start - 1)));
      if (base || ((counted || one) && !spans && !things && !yearLike(n))) {
        n.role = "ratio";
        if (counted) counted.role = "ratio";
        return;
      }
    }
    const hours = /^(heures?|hours?)$/.test(n.noun ?? "");
    const lasting = /^(par|de|d'.*|per|of|a|each)$/.test(next);
    if (/^(o'clock|am|pm|a\.m|p\.m)$/.test(next)) n.role = "time";
    // « à 18 heures », « de 9 à 18 heures », not « 10 à 20 heures par semaine »
    else if (
      hours &&
      !(lasting && b[n.to + 1] !== "l'après-midi") &&
      !n.shared &&
      (n.range || /^(à|vers|dès|avant|après|at)$/.test(prev))
    ) {
      n.role = "time";
      if (n.range && out[k - 1]?.shared) (out[k - 1] as ReadNumber).role = "time";
    } else if (!n.noun && (isMonth(prev, language) || isMonth(next, language))) n.role = "date";
    else if (
      !n.noun &&
      (names(n.from) ||
        REFERENCES.has(prev) ||
        STREETS.test(next) ||
        /\p{Ll}\p{Lu}/u.test(words[n.from - 1] ?? ""))
    )
      n.role = "name";
  });
}

/** Every number in the words, in order, read as `language` (a covered one) writes them. */
export function readNumbers(words: readonly string[], language: string): ReadNumber[] {
  const parts = pieces(words, language);
  const texts = parts.map((p) => p.text);
  const b = texts.map((t) =>
    bare(t)
      .replace(/[\u00a0\u2009\u202f]/g, " ")
      .replace(/(\d*)([½¼¾])/, (_, n: string, f: string) => `${n || "0"}${FRACTIONS[f]}`)
      .replace(/[⅓⅔⅛⅜⅝⅞]/, "/0"),
  );
  const out: ReadNumber[] = [];
  for (let i = 0; i < texts.length; i++) {
    const n = readAt(texts, b, i, language);
    if (!n) continue;
    out.push(n);
    i = n.to - 1;
  }
  pair(out, texts, b);
  assignRoles(out, texts, b, language);
  return out.map((n) => ({
    ...n,
    from: (parts[n.from] as Piece).from,
    to: (parts[n.to - 1] as Piece).to,
  }));
}

/** Whether the number at word `i` belongs to a name (« STS 135 », « Apollo 11 ») rather than counts. */
export function numbersOfNames(said: readonly { text: string }[]): (i: number) => boolean {
  // A text all in capitals tells nothing about names.
  const cased = said.some((w) => /\p{Ll}/u.test(w.text));
  return (i) => {
    const prev = said[i - 1]?.text ?? "";
    if (!cased || !/^\p{L}[\p{L}\p{N}-]*$/u.test(prev)) return false;
    if (/^[bcdfghjklmnpqrstvwxz]{2,}$/i.test(prev)) return true;
    const opens = i < 2 || /[.!?…]["»”)]?$/.test(said[i - 2]?.text ?? "");
    return !opens && /^\p{Lu}/u.test(prev) && prev !== "I";
  };
}
