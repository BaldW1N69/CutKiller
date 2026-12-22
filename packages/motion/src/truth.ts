/**
 * What a graphic shows against what was said. A number is compared by its value and its
 * unit, however it is written (« 65 % », « soixante-cinq pour cent »); a name or a quote
 * word for word, without accents, case or punctuation. A number that cannot be read for
 * sure counts as not said: a wrong graphic is worse than none.
 */
import { type ChoiceContent, exactNumberInWords, halfAfterUnit, lexicon } from "@cutkiller/core";
import { isCounted } from "./phrases";
import type { SpokenWord } from "./versus";

/** Languages whose numbers can be read in words. */
const COVERED = ["fr", "en"];

/** The languages to read words in: the one given if it is covered, all of them when it is not known. */
export const readable = (language: string | undefined): readonly string[] =>
  language === undefined ? COVERED : COVERED.filter((l) => language.toLowerCase().slice(0, 2) === l);

export type UnitSymbol = "%" | "€" | "$" | "£";

export interface ReadNumber {
  /** Undefined when it cannot be read for sure (« 24/7 », « five six », « 4K »). */
  value: number | undefined;
  decimals: number;
  symbol?: UnitSymbol;
  /** The word that says what is counted, as said (« clients »). */
  noun?: string;
  /** Said with a multiplier (« 3 millions ») or grouped digits (« 2 000 »): never a year. */
  scaled: boolean;
  /** One of two values with a word between them (« 20 à 30 % », « 80 or 90 »). */
  range: boolean;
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
/** A comma or a full stop after a word ends the number. */
const closed = (t: string) => /[.,;:!?…]["»”)]*$/.test(t.trim());

const SYMBOLS: Readonly<Record<string, UnitSymbol>> = {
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
const SCALES: Readonly<Record<string, number>> = {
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
const look = <T>(table: Readonly<Record<string, T>>, k: string): T | undefined =>
  Object.hasOwn(table, k) ? table[k] : undefined;
const exact = (v: number) => Number(v.toPrecision(12));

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

/** Every number in the words, in order, read as `language` (a covered one) writes them. */
export function readNumbers(words: readonly string[], language: string): ReadNumber[] {
  const out: ReadNumber[] = [];
  const b = words.map((w) => bare(w).replace(/[\u00a0\u2009\u202f]/g, " "));
  const open = (i: number) => i < words.length && !closed(words[i] as string);
  const read = (i: number): ReadNumber | undefined => {
    let value: number | undefined;
    let decimals = 0;
    let symbol: UnitSymbol | undefined;
    let noun: string | undefined;
    let scale = 1;
    let grouped = false;
    let to = i + 1;
    const word = b[i] as string;
    const unread = (end: number): ReadNumber => ({
      value: undefined,
      decimals: 0,
      scaled: false,
      range: false,
      from: i,
      to: end,
    });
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
      grouped = /\s/.test(m[3] as string);
      const n = digits(m[3] as string, language);
      // « 5 virgule 2 »
      if (/^(virgule|point)$/.test(b[to] ?? "") && /^\d/.test(b[to + 1] ?? "")) return unread(to + 2);
      if (!n) return unread(to);
      symbol = look(SYMBOLS, m[2] || m[5] || "");
      if (m[4]) {
        // « 5m » is a length.
        if (/^[mb]$/.test(m[4]) && !/[MB]/.test(words[to - 1] as string)) return unread(to);
        // « 4K » is a definition, « 5K » a race.
        if (m[4] === "k" && n.value < 10 && !symbol) return unread(to);
        scale = look(SCALES, m[4]) as number;
      }
      value = m[1] === "-" || m[1] === "−" ? -n.value : n.value;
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
      const half = open(to - 1) ? halfAfterUnit(words, to, language) : 0;
      if (half > 0) {
        value += 0.5 * Math.sign(value || 1);
        decimals = 1;
        to += half;
      }
    } else {
      // « 65 pour cent » does not say 100.
      if (word === "cent" && /^(pour|per)$/.test(b[i - 1] ?? "")) return undefined;
      const n = glued ? exactNumberInWords([body], 0, language) : exactNumberInWords(words, i, language);
      if (!n) return undefined;
      to = i + n.used;
      if (n.value === undefined) return unread(to);
      value = n.value;
      decimals = n.decimals;
    }
    value = exact(value * scale);
    if (scale > 1) decimals = 0;
    // « moins 20 % » (not « au moins », « plus ou moins », nor « 10 moins 3 »)
    if (
      /^(moins|minus|negative)$/.test(b[i - 1] ?? "") &&
      !/^(au|du|ou|or|de)$|\d/.test(b[i - 2] ?? "") &&
      !closed(words[i - 1] as string)
    )
      value = -value;
    const end = to;
    if (glued) noun = glued;
    else if (open(to - 1) && !symbol) {
      // « 3 millions d'euros », « 2 millions de vues »
      let k = to;
      let unit = b[k] ?? "";
      if (Math.abs(value) >= 1e6 && unit === "de") unit = b[++k] ?? "";
      else if (Math.abs(value) >= 1e6) unit = unit.replace(/^d'/, "");
      const two = /^(pour|per)$/.test(unit) && b[k + 1] === "cent" && open(k);
      symbol = two ? "%" : look(SYMBOLS, unit);
      if (symbol) to = k + (two ? 2 : 1);
      else if (isCounted(unit, language)) {
        noun = unit;
        to = k + 1;
      }
    }
    // « neuf » alone is more often « new » than nine.
    if (word === "neuf" && end === i + 1 && !symbol && !noun) return undefined;
    // « huit ans et demi »
    const half = noun && open(to - 1) ? halfAfterUnit(words, to, language) : 0;
    if (half > 0) {
      value += 0.5;
      decimals = 1;
      to += half;
    }
    return {
      value,
      decimals,
      ...(symbol ? { symbol } : {}),
      ...(noun ? { noun } : {}),
      scaled: scale > 1 || grouped,
      range: false,
      from: i,
      to,
    };
  };
  for (let i = 0; i < words.length; i++) {
    const n = read(i);
    if (!n) continue;
    out.push(n);
    i = n.to - 1;
  }

  out.forEach((x, k) => {
    const y = out[k + 1];
    if (!y || !open(x.to - 1)) return;
    const money = x.symbol === "€" || x.symbol === "$" || x.symbol === "£";
    // Side by side, « 5 6 » or « 5 euros 50 »: which number is it?
    if (y.from === x.to && ((!x.symbol && !x.noun) || (money && !y.symbol && !y.noun))) {
      x.value = undefined;
      y.value = undefined;
    }
    const joint = b[x.to] ?? "";
    const between = /^(entre|between)$/.test(b[x.from - 1] ?? "") && /^(et|and)$/.test(joint);
    // « en 2019 à 65 % »: a year, not a first value.
    if (/^(en|in)$/.test(b[x.from - 1] ?? "") && /^(19|20)\d\d$/.test(String(x.value))) return;
    if (y.from !== x.to + 1 || !(between || /^(à|to|ou|or|-|–)$/.test(joint))) return;
    const bareX = !x.symbol && !x.noun;
    if (!bareX && (x.symbol !== y.symbol || x.noun !== y.noun)) return;
    // « de 20 à 65 % »: the unit goes for both.
    if (bareX && y.symbol) x.symbol = y.symbol;
    if (bareX && y.noun) x.noun = y.noun;
    x.range = true;
    y.range = true;
  });
  return out;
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

const split = (t: string) => t.split(/[ \n\t]+/).filter(Boolean);
/** Words of a text without accents, case or punctuation. */
const plain = (t: string) =>
  t
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

interface Token {
  text: string;
  /** Word it comes from. */
  word: number;
}

/** The words to compare: numbers as values, hesitations left out. */
function tokens(words: readonly string[], language: string, numbers = readNumbers(words, language)): Token[] {
  const fillers = new Set(lexicon(language).fillerWords);
  const out: Token[] = [];
  const at = new Map(numbers.filter((n) => n.value !== undefined).map((n) => [n.from, n]));
  for (let i = 0; i < words.length; i++) {
    const n = at.get(i);
    if (n) {
      out.push({ text: `#${n.value}${n.symbol ?? ""}`, word: i });
      if (n.noun) out.push(...plain(n.noun).map((text) => ({ text, word: n.to - 1 })));
      i = n.to - 1;
    } else if (!fillers.has(bare(words[i] as string)))
      out.push(...plain(words[i] as string).map((text) => ({ text, word: i })));
  }
  return out;
}

/** Index in `said` where `wanted` starts, from token `from` on; -1 when it is not there in a row. */
function indexOf(said: readonly Token[], wanted: readonly Token[], from = 0): number {
  if (wanted.length === 0) return -1;
  for (let i = from; i + wanted.length <= said.length; i++)
    if (wanted.every((t, k) => said[i + k]?.text === t.text)) return i;
  return -1;
}

/** The unit, multiplier and other words written next to a number (« M€ », « clients », «  km »). */
function unitOf(text: string): { symbol?: UnitSymbol; scale: number; negative: boolean; rest: string } {
  let symbol: UnitSymbol | undefined;
  let scale = 1;
  const rest: string[] = [];
  const parts = text
    .replace(/pour cent|per cent/gi, "%")
    .replace(/([%€$£])/g, " $1 ")
    .split(/\s+/)
    .filter(Boolean);
  for (const p of parts) {
    const w = bare(p).replace(/^d'/, "");
    const s = look(SYMBOLS, w);
    // « m » is a metre, « M » a million.
    const by = p === "m" || p === "b" ? undefined : look(SCALES, w);
    if (s && !symbol) symbol = s;
    else if (by) scale *= by;
    else if (/\p{L}|\p{N}|[%€$£]/u.test(p)) rest.push(p);
  }
  return {
    ...(symbol ? { symbol } : {}),
    scale,
    negative: /[-−]\s*[%€$£]?\s*$/.test(text),
    rest: rest.filter((w) => !/^(de|of)$/i.test(w)).join(" "),
  };
}

/** Short forms of units, and how they are said. */
const SHORT: Readonly<Record<string, readonly string[]>> = {
  km: ["kilomètre", "kilomètres", "kilometer", "kilometers"],
  kg: ["kilo", "kilos", "kilogrammes", "kilograms"],
  h: ["heure", "heures", "hour", "hours"],
  min: ["minute", "minutes"],
};

/** The only labels a chart may add, in the language spoken. */
const ADDED_LABELS: Readonly<Record<string, readonly [string, string]>> = {
  fr: ["avant", "après"],
  en: ["before", "after"],
};
export const addedLabels = (language: string) => ADDED_LABELS[language.slice(0, 2).toLowerCase()];

function unspokenIn(c: ChoiceContent, words: readonly string[], language: string): string[] {
  const numbers = readNumbers(words, language);
  const said = tokens(words, language, numbers);
  const out: string[] = [];
  const has = (text: string) => indexOf(said, tokens(split(text), language)) >= 0;
  const values = (value: number, symbol?: UnitSymbol) =>
    numbers.filter((n) => n.value === exact(value) && (!symbol || n.symbol === symbol));
  /** Numbers written in a text. */
  const text = (t: string | undefined) => {
    const shown = split(t ?? "");
    for (const n of readNumbers(shown, language)) {
      if (
        n.value !== undefined
          ? values(n.value, n.symbol).length > 0
          : has(shown.slice(n.from, n.to).join(" "))
      )
        continue;
      // The number and its symbol, not the word it counts.
      const end = n.noun ? Math.max(n.from + 1, n.to - 1) : n.to;
      out.push(
        shown
          .slice(n.from, end)
          .join(" ")
          .replace(/^[«"“(]+|[.,;:!?…»”")]+$/g, "")
          .trim(),
      );
    }
  };
  /** A name or a quote, word for word. */
  const verbatim = (t: string) => {
    if (!has(t)) out.push(t);
  };
  /** What a number counts, or its short form. */
  const counted = (t: string) => {
    if (t && !has(t) && !(look(SHORT, t.toLowerCase()) ?? []).some(has)) out.push(t);
  };
  /** A value with the unit shown next to it. */
  const amount = (value: number, unit: ReturnType<typeof unitOf>, shown: string) => {
    const v = value * unit.scale * (unit.negative ? -1 : 1);
    if (values(v).length === 0) out.push(String(value));
    else if (values(v, unit.symbol).length === 0) out.push(shown);
  };

  switch (c.model) {
    case "swap":
      for (const o of c.options) text(`${c.prefix} ${o} ${c.suffix}`);
      break;
    case "annotate":
      text(c.text);
      text(c.note);
      break;
    case "chart": {
      const unit = unitOf(c.unit);
      const added = addedLabels(language)?.map((l) => plain(l).join(" ")) ?? [];
      const role = c.items.map((i) => added.indexOf(plain(i.label).join(" ")));
      const [before, after] = [role.indexOf(0), role.indexOf(1)];
      const spots = (k: number) => values((c.items[k]?.value ?? 0) * unit.scale).map((n) => n.from);
      // « avant » and « après » go together, in the order the values were said.
      const [old, recent] = [spots(before), spots(after)];
      const reversed = old.length > 0 && recent.length > 0 && Math.min(...old) >= Math.max(...recent);
      const paired = before >= 0 && after >= 0 && !reversed;
      c.items.forEach((item, k) => {
        if (!has(item.label) && !(paired && (role[k] as number) >= 0)) out.push(item.label);
        amount(item.value, unit, `${item.value} ${c.unit.trim()}`);
      });
      counted(unit.rest);
      break;
    }
    case "ring":
      amount(c.percent, { symbol: "%", scale: 1, negative: false, rest: "" }, `${c.percent} %`);
      text(c.label);
      break;
    case "checklist":
      text(c.title);
      c.items.forEach(text);
      break;
    case "quote":
      verbatim(c.quote);
      verbatim(c.name);
      text(c.role);
      break;
    case "lower-third":
      verbatim(c.name);
      text(c.role);
      break;
    case "headline":
      text(c.kicker);
      for (const l of c.lines) text(l.text);
      text(c.caption);
      break;
    case "phrase":
      text(c.text);
      break;
    case "number": {
      const [p, s] = [unitOf(c.prefix), unitOf(c.suffix)];
      const symbol = p.symbol ?? s.symbol;
      const unit = {
        ...(symbol ? { symbol } : {}),
        scale: p.scale * s.scale,
        negative: p.negative,
        rest: "",
      };
      // What is seen is the rounded value.
      const value = Number(c.value.toFixed(c.decimals));
      amount(value, unit, `${c.prefix}${value}${c.suffix}`.trim());
      counted(p.rest);
      counted(s.rest);
      text(c.label);
      break;
    }
  }
  return [...new Set(out)];
}

/**
 * What the content shows and the words do not say: numbers (in any text), names, quotes and
 * chart labels, as shown; [] when all of it was said. Nothing is checked without words or in
 * a language whose numbers are not read (only fr and en are). Without a language, what either
 * of them says counts.
 */
export function unspoken(c: ChoiceContent, words: readonly SpokenWord[], language?: string): string[] {
  if (words.length === 0) return [];
  const texts = words.map((w) => w.text);
  return (
    readable(language)
      .map((l) => unspokenIn(c, texts, l))
      .reduce<string[] | undefined>((a, b) => (a && a.length <= b.length ? a : b), undefined) ?? []
  );
}

/** What comes on screen one after the other: a text, or a value. */
function steps(c: ChoiceContent): (string | number)[] {
  switch (c.model) {
    case "swap":
      return c.options;
    case "annotate":
      return [c.emphasis];
    case "chart":
      return c.items.map((i) => i.value * unitOf(c.unit).scale);
    case "ring":
      return [c.percent];
    case "checklist":
      return c.items;
    case "headline":
      return c.lines.map((l) => l.text);
    case "number":
      return [c.value * unitOf(c.prefix).scale * unitOf(c.suffix).scale];
    case "phrase":
      return split(c.text);
    case "quote":
    case "lower-third":
      return [];
  }
}

/**
 * Timeline frames of what comes on screen, inside words `wordFrom` to `wordTo` (excluded):
 * as many as `cueCount`, one for a number, one per word for a phrase. Each falls on the
 * words that say it; what was not said comes evenly between its neighbours. Strictly
 * increasing; [] without words.
 */
export function cuesFor(
  c: ChoiceContent,
  words: readonly SpokenWord[],
  wordFrom: number,
  wordTo: number,
): number[] {
  const inside = words.slice(Math.max(0, wordFrom), Math.max(0, wordTo));
  const [head, tail] = [inside[0], inside.at(-1)];
  if (!head || !tail) return [];
  const texts = inside.map((w) => w.text);
  const wanted = steps(c);
  const place = (language: string) => {
    const numbers = readNumbers(texts, language);
    const said = tokens(texts, language, numbers);
    let after = -1;
    return wanted.map((s) => {
      let word: number | undefined;
      if (typeof s === "number")
        word = numbers.find(
          (n) => n.from > after && Math.abs(n.value ?? Number.NaN) === Math.abs(exact(s)),
        )?.from;
      else {
        const from = said.findIndex((t) => t.word > after);
        const at = from < 0 ? -1 : indexOf(said, tokens(split(s), language), from);
        word = at < 0 ? undefined : said[at]?.word;
      }
      if (word !== undefined) after = word;
      return word === undefined ? undefined : inside[word]?.fromFrame;
    });
  };
  const count = (a: readonly unknown[]) => a.filter((x) => x !== undefined).length;
  const found = COVERED.map(place).reduce((a, b) => (count(b) > count(a) ? b : a));
  const out: number[] = [];
  for (let i = 0; i < found.length; i++) {
    let frame = found[i];
    if (frame === undefined) {
      let next = i;
      while (next < found.length && found[next] === undefined) next++;
      const prev = out[i - 1];
      const end = found[next] ?? tail.toFrame;
      frame = prev === undefined ? head.fromFrame : prev + Math.round((end - prev) / (next - i + 1));
    }
    out.push(i > 0 ? Math.max(frame, (out[i - 1] as number) + 1) : frame);
  }
  return out;
}
