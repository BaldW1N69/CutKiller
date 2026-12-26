/**
 * What a graphic shows against what was said. A number is compared by its value and its
 * unit, however it is written (« 65 % », « soixante-cinq pour cent »); a name or a quote
 * word for word, without accents, case or punctuation. A number that cannot be read for
 * sure counts as not said: a wrong graphic is worse than none.
 */
import { type ChoiceContent, lexicon } from "@cutkiller/core";
import {
  bare,
  COVERED,
  exact,
  isThing,
  isYear,
  look,
  plain,
  type ReadNumber,
  readable,
  readNumbers,
  SCALES,
  SYMBOLS,
  trend,
  type UnitSymbol,
} from "./spoken-numbers";
import type { SpokenWord } from "./versus";

const split = (t: string) => t.split(/[ \n\t]+/).filter(Boolean);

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

interface Unit {
  symbol?: UnitSymbol;
  scale: number;
  negative: boolean;
  plus: boolean;
  /** « ×2 » */
  times: boolean;
  /** The other words: what is counted. */
  rest: string;
}

/** The unit, multiplier and other words written next to a number (« M€ », « clients », «  km »). */
function unitOf(text: string): Unit {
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
    plus: /\+\s*[%€$£]?\s*$/.test(text),
    times: false,
    rest: rest.filter((w) => !/^(de|of)$/i.test(w)).join(" "),
  };
}

/** Singular or plural alike. */
const one = (w: string) => (w.length > 3 ? w.replace(/[sx]$/, "") : w);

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
  const stops = new Set(lexicon(language).stopWords.flatMap(plain));
  /** The quantities said with this value; a sign shown must be the direction said. */
  const values = (value: number, plus = false) =>
    numbers.filter((n) => {
      if (n.value === undefined || n.role) return false;
      const way = trend(words, n, language);
      if (n.value === exact(value)) return !plus || n.plus || way === "rise";
      return value < 0 && n.value === exact(-value) && !n.plus && way === "fall";
    });
  /** Whether `n` counts the thing named: its name follows, with no small word between. */
  const counts = (n: ReadNumber, thing: string) => {
    const end = n.after.findIndex((w) => stops.has(w));
    const near = n.noun ? plain(n.noun) : n.after.slice(0, end < 0 ? 3 : end);
    return [thing, ...(look(SHORT, thing) ?? []).flatMap(plain)].some((t) =>
      near.some((w) => one(w) === one(t)),
    );
  };
  const symbolOf = (n: ReadNumber, symbol?: UnitSymbol) => !symbol || n.symbol === symbol;
  /** Numbers written in a text. */
  const text = (t: string | undefined) => {
    const shown = split(t ?? "");
    const read = readNumbers(shown, language);
    read.forEach((n, k) => {
      // A ratio, a time, a name: the same words, with what makes it one.
      const pair = n.role === "ratio" && read[k - 1]?.role === "ratio" ? read[k - 1]?.from : undefined;
      const from = pair ?? Math.max(0, n.from - (n.role && n.role !== "time" ? 1 : 0));
      const thing = n.after[0];
      const bound = !n.symbol && thing !== undefined && !stops.has(thing) && !isYear(n);
      const same = n.value === undefined ? [] : values(n.value, n.plus);
      const exactly = same.filter((m) => symbolOf(m, n.symbol));
      const ratio = n.role === "ratio" && read[k + 1]?.role === "ratio" && pair === undefined;
      if (n.value === undefined || n.role) {
        // The first half is checked with the second.
        if (ratio || has(shown.slice(from, n.to).join(" "))) return;
      } else if (exactly.some((m) => !bound || counts(m, thing))) return;
      // The number and its symbol; the word it counts too when that is what is wrong.
      const wrong = exactly.length > 0 && bound;
      const end = wrong ? Math.max(n.to, n.from + 2) : n.noun ? Math.max(n.from + 1, n.to - 1) : n.to;
      out.push(
        shown
          .slice(n.from, end)
          .join(" ")
          .replace(/^[«"“(]+|[.,;:!?…»”")]+$/g, "")
          .trim(),
      );
    });
  };
  /** A name or a quote, word for word. */
  const verbatim = (t: string) => {
    if (!has(t)) out.push(t);
  };
  /** A value with the unit shown next to it: symbol, sign and what it counts go together. */
  const amount = (value: number, unit: Unit, shown: string, label = "") => {
    const v = value * unit.scale * (unit.negative ? -1 : 1);
    const any = numbers.filter(
      (n) => n.value !== undefined && !n.role && Math.abs(n.value) === Math.abs(exact(v)),
    );
    const signed = values(v, unit.plus);
    const exactly = signed.filter((n) => symbolOf(n, unit.symbol));
    if (signed.length === 0) out.push(any.length > 0 && (unit.plus || unit.negative) ? shown : String(value));
    else if (exactly.length === 0) out.push(shown);
    else {
      // « ×2 »: twice, not two of something.
      if (unit.times && !exactly.some((n) => counts(n, "fois") || counts(n, "times"))) out.push(shown);
      const [thing] = plain(unit.rest);
      const named = thing !== undefined && !stops.has(thing) && !unit.symbol && !unit.rest.startsWith("/");
      if (named && !exactly.some((n) => counts(n, thing))) out.push(unit.rest);
      else if (unit.rest && !has(unit.rest) && !look(SHORT, unit.rest.toLowerCase())) {
        // « clients par mois »: the words after what is counted.
        const more = named ? split(unit.rest).slice(1).join(" ") : unit.rest;
        if (more && !has(more)) out.push(unit.rest);
      }
      const [first] = plain(label);
      const counted = first !== undefined && isThing(first, language) && !unit.symbol;
      if (counted && !exactly.some((n) => counts(n, first))) out.push(label);
    }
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
      break;
    }
    case "ring":
      amount(
        c.percent,
        { symbol: "%", scale: 1, negative: false, plus: false, times: false, rest: "" },
        `${c.percent} %`,
      );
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
        plus: p.plus,
        times: /[x×]\s*$/i.test(c.prefix) || /^\s*[x×]/i.test(c.suffix),
        rest: s.rest,
      };
      // What is seen is the rounded value.
      const value = Number(c.value.toFixed(c.decimals));
      amount(value, unit, `${c.prefix}${value}${c.suffix}`.trim(), c.label);
      if (p.rest && !/^x$/i.test(p.rest) && !has(p.rest)) out.push(p.rest);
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
    case "lottie":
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
