/**
 * The moments of speech worth a graphic, found by rules: figures, changes from one value to
 * another, lists, strong lines, and what only Claude can judge (definitions, quotes, people,
 * new subjects). A figure is suggested only when its words mark a quantity (percent, money,
 * multiplier, or the thing counted right after it) and nothing around takes it back; every
 * suggestion is checked against the words (`unspoken`).
 */
import {
  type ChoiceContent,
  ChoiceContentSchema,
  type Lexicon,
  lexicon,
  type Moment,
  type MomentKind,
} from "@cutkiller/core";
import { isMonth, strongPhrases } from "./phrases";
import { bare, isThing, isYear, type ReadNumber, readable, readNumbers } from "./spoken-numbers";
import { addedLabels, unspoken } from "./truth";
import type { SpokenWord } from "./versus";

/** Pause that ends a clause (s). */
const PAUSE_S = 0.4;
/** Longest item of a list, in words and characters. */
const ITEM_WORDS = 5;
const ITEM_CHARS = 40;
/** Words of a clause looked at on each side of a figure: speech may have no punctuation. */
const REACH = 12;

/** Scores on the scale of the strong phrases (2.3 to about 7). */
export const SCORES = {
  chart: 6,
  checklist: 6,
  money: 5.5,
  ring: 5,
  amount: 4,
  number: 3,
  unsure: 1,
} as const;
/** An amount of money, the point of the story: it goes before any other figure. */
export const isMoney = (n: { prefix: string; suffix: string }): boolean => /[$€£]/.test(n.prefix + n.suffix);

const seq = (...phrases: string[]) => phrases.map((p) => p.split(" "));
/** Said before a value that is a limit or a frequency, not a measure. */
const BOUNDS = seq(
  ...[
    "moins de",
    "jusqu'à",
    "au plus",
    "au maximum",
    "maximum",
    "sous les",
    "sous",
    "toutes les",
    "tous les",
  ],
  ...["less than", "fewer than", "up to", "at most", "under", "below", "maximum", "every"],
);
/** « passera », « ferait »: the French future and conditional (not « caméra »). */
const FUTURE = /^(.*[eiud]|pour|ver|dev|cour|recev)r(ai|as|a|ons|ez|ont|ais|ait|aient)$/;
/** Said between a word and its number: « pendant environ 3 heures ». */
const ABOUT = seq(
  ...["plus de", "près de", "autour de", "environ", "presque"],
  ...["more than", "about", "around", "nearly", "almost", "over"],
);
/** May open a clause before its subject. */
const OPENERS = seq(
  ...["et", "mais", "donc", "alors", "or", "car", "parce que", "en fait", "du coup", "bref", "aujourd'hui"],
  ...["and", "but", "so", "because", "in fact", "actually", "today", "now", "well"],
);
/** Units that also tell the time (« il est 15 heures »). */
const CLOCK = /^(heures?|minutes?|secondes?|hours?|seconds?)$/;
/** « des gens », « de nos clients », « of the traffic »: a share of something definite. */
const SHARE: Readonly<Record<string, RegExp>> = {
  fr: /^(du|des|de (la|nos|mes|tes|vos|ses|leurs?|notre|votre|mon|ma|ton|ta|son|sa|ces|cet|cette|ce)|de l'.+)$/,
  en: /^of (the|our|my|your|his|her|its|their|these|those)$/,
};
/** Verbs a share may do, told from nouns by their form or listed. */
const DOES: Readonly<Record<string, RegExp>> = {
  fr: /^(?!(souvent|argent|absent|récent|présent)$)(sont|ont|font|.{2,}[^m]ent|(dor|ai|fer|for|consom|esti|affir|confir|expri)ment|est|a|était|avait|vient|reste|passe|part|fait|dépend|sert|disparaît)$/,
  en: /^(is|are|was|were|has|have|had|do|does|did|quit|leave|left|give|gave|fail|say|said|come|came|buy|bought|use|want|think|thought|believe|know|knew|live|work|works|go|went|start|stop|return|agree|love|loved|hate|prefer|watch|read|click|drop|make|made|get|got|spend|spent|pay|paid|see|saw|need|feel|felt|lose|lost|rent|own|skip|sleep|[a-z]{2,}ed)$/,
};

interface Tok {
  /** Lower case, accents kept: « d'abord ». */
  b: string;
  /** Index in the words. */
  i: number;
  /** Punctuation after it, a lone sign included (« choses : »). */
  stop: string;
  /** It ends a clause: punctuation, a pause, or the end. */
  ends: boolean;
  /** It ends a sentence. */
  full: boolean;
}

const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/** As said, without the punctuation around. */
const shown = (t: string) => t.replace(/^[«"“(\s]+|[.,;:!?…—–"»”)\s]+$/g, "");

/** « qu'on » is « on », « j'ai » is « ai ». */
const unelided = (w: string) => w.replace(/^(l|d|j|t|c|s|qu)'/, "");

type Found = Omit<Moment, "id">;
type MomentWords = NonNullable<Lexicon["moments"]>;

/** The words, cut in clauses and sentences, and the moments found so far. */
class Speech {
  readonly texts: string[];
  readonly numbers: ReadNumber[];
  readonly toks: Tok[] = [];
  readonly found: Found[] = [];
  private readonly tokOf = new Map<number, number>();

  constructor(
    readonly words: readonly SpokenWord[],
    readonly lang: string,
    readonly lex: MomentWords,
    readonly fps: number,
  ) {
    this.texts = words.map((w) => w.text);
    this.numbers = readNumbers(this.texts, lang);
    const { toks } = this;
    words.forEach((w, i) => {
      const last = toks.at(-1);
      const sign = /^[.,;:!?…—–-]+$/.test(w.text.trim());
      if (sign && last) last.stop += w.text.trim();
      else if (!sign)
        toks.push({
          b: bare(w.text),
          i,
          stop: /([.,;:!?…—–]+)["»”)]*$/.exec(w.text.trim())?.[1] ?? "",
          ends: false,
          full: false,
        });
    });
    toks.forEach((t, k) => {
      const next = toks[k + 1];
      const pause = next
        ? (words[next.i] as SpokenWord).fromFrame - (words[t.i] as SpokenWord).toFrame
        : Number.POSITIVE_INFINITY;
      t.full = /[.!?…]/.test(t.stop) || !next;
      t.ends = t.stop !== "" || pause > PAUSE_S * fps;
    });
    for (let k = toks.length - 1, i = words.length; i >= 0; i--) {
      while (k > 0 && (toks[k - 1] as Tok).i >= i) k--;
      this.tokOf.set(i, (toks[k]?.i ?? -1) >= i ? k : toks.length);
    }
  }

  /** Token of a word, or the one after it. */
  tok(i: number) {
    return this.tokOf.get(i) ?? this.toks.length;
  }
  b(k: number) {
    return this.toks[k]?.b ?? "";
  }
  /** First word of a token. */
  word(k: number) {
    return this.toks[k]?.i ?? 0;
  }
  at(k: number, s: readonly string[]) {
    return s.every((w, n) => this.b(k + n) === w);
  }
  /** First and last token (excluded) of the sentence or the clause around a token. */
  around(k: number, end: "full" | "ends"): [number, number] {
    let from = k;
    let to = k;
    while (from > 0 && !this.toks[from - 1]?.[end]) from--;
    while (to < this.toks.length - 1 && !this.toks[to]?.[end]) to++;
    return [from, to + 1];
  }
  /** Words of a range of tokens, as said, without the punctuation around. */
  said(from: number, to: number) {
    return shown(this.texts.slice(this.word(from), (this.toks[to - 1]?.i ?? -1) + 1).join(" "));
  }
  /** Length of the marker said at token `k`, 0 when there is none. */
  marker(k: number, list: readonly string[]) {
    for (const m of list) {
      const s = m.replace(/,$/, "").split(" ");
      if (this.at(k, s) && (!m.endsWith(",") || /,/.test(this.toks[k + s.length - 1]?.stop ?? "")))
        return s.length;
    }
    return 0;
  }

  /** Whether token `k` denies: « ne », « jamais », « nobody », « personne (n'a) ». */
  private denies(k: number) {
    const w = this.b(k);
    if (w === "personne") return !/^(une|la|cette|chaque|par|autre|seule|en)$/.test(this.b(k - 1));
    return this.lex.denial.includes(w) || /^n'|n't$/.test(w);
  }
  private asked(k: number) {
    const [, end] = this.around(k, "full");
    return /\?/.test(this.toks[end - 1]?.stop ?? "");
  }
  /** Denied just before, or asked: not something to list. */
  doubtful(k: number) {
    const [clause] = this.around(k, "ends");
    for (let j = Math.max(clause, k - 5); j < k; j++)
      if (this.denies(j) || /^(sans|without|no)$/.test(this.b(j))) return true;
    return this.asked(k);
  }
  /**
   * The token that takes back the figure at token `k`: its clause denies it, or it is a wish,
   * a future, a supposition; -1 when it is asked, undefined when nothing does.
   */
  rejection(k: number): number | undefined {
    // « … dans la salle, mais personne n'a acheté »
    const stops = (j: number) => (this.toks[j]?.stop ?? "") !== "" || /^(mais|but)$/.test(this.b(j + 1));
    for (let j = k - 1; j >= Math.max(0, k - REACH) && !stops(j); j--) {
      const w = unelided(this.b(j));
      if (this.denies(j) || /^(sans|without|no)$/.test(w) || this.lex.unreal.includes(w)) return j;
      if (this.lang === "fr" ? FUTURE.test(w) : /'(ll|d)$/.test(w)) return j;
    }
    for (let j = k; j < Math.min(this.toks.length, k + REACH); j++) {
      if (this.denies(j)) return j;
      if (stops(j)) break;
    }
    return this.asked(k) ? -1 : undefined;
  }

  /** Token where a sequence that ends before token `k` starts; `k` when none does. */
  back(k: number, list: readonly (readonly string[])[]) {
    const s = list.find((p) => p.length <= k && this.at(k - p.length, p));
    return s ? k - s.length : k;
  }
  /** Token of the clause or sentence start as written: a mere pause does not count. */
  opens(k: number) {
    return k <= 0 || (this.toks[k - 1]?.stop ?? "") !== "";
  }

  add(
    kind: MomentKind,
    wordFrom: number,
    wordTo: number,
    score: number,
    suggestion?: ChoiceContent,
  ): boolean {
    const checked = suggestion ? ChoiceContentSchema.safeParse(suggestion) : undefined;
    const ok =
      checked?.success && unspoken(checked.data, this.words.slice(wordFrom, wordTo), this.lang).length === 0;
    this.found.push({
      kind,
      wordFrom,
      wordTo,
      score: suggestion && !ok ? SCORES.unsure : score,
      ...(ok ? { suggestion: checked.data } : {}),
    });
    return ok ?? false;
  }
}

/** Moments in the words, in time order; they may overlap (the caller picks). */
export function findMoments(
  words: readonly SpokenWord[],
  language: string | undefined,
  fps: number,
): Moment[] {
  const lang = language === undefined ? undefined : readable(language)[0];
  const lex = lang ? lexicon(lang).moments : undefined;
  if (!lang || !lex || words.length === 0) return [];
  const s = new Speech(words, lang, lex, fps);
  figures(s, changes(s));
  const listed = orderedLists(s);
  announcedLists(s, listed);
  strongLines(s);
  markers(s);
  people(s);
  return s.found
    .sort((x, y) => x.wordFrom - y.wordFrom || x.wordTo - y.wordTo || (x.kind < y.kind ? -1 : 1))
    .map((m, n) => ({ id: `moment-${String(n + 1).padStart(3, "0")}`, ...m }));
}

type Range = [number, number];
const inside = (ranges: readonly Range[], i: number) => ranges.some(([from, to]) => i >= from && i < to);
/** Whether the words around the number say what it measures. */
const isQuantity = (n: ReadNumber) => n.symbol !== undefined || n.noun !== undefined || n.multiplied;

// ── Changes ──────────────────────────────────────────────────────────────────────────────
/** « on est passés de 20 % à 65 % »: the word ranges drawn. */
function changes(s: Speech): Range[] {
  const told: Range[] = [];
  for (const x of s.numbers) {
    if (inside(told, x.from)) continue;
    const change = changeFrom(s, x);
    if (!change) continue;
    const { y, wordFrom, wordTo, labels, sure } = change;
    const content: ChoiceContent | undefined =
      sure && x.value !== undefined && y.value !== undefined
        ? {
            model: "chart",
            kind: "bars",
            items: [
              { label: labels[0], value: x.value },
              { label: labels[1], value: y.value },
            ],
            unit: y.symbol ?? y.noun ?? "",
            emphasize: 1,
          }
        : undefined;
    if (s.add("series", wordFrom, wordTo, content ? SCORES.chart : SCORES.unsure, content))
      told.push([x.from, wordTo]);
  }
  return told;
}

/** « de 20 % (en 2019) à 65 % (en 2021) », and whether the words around say it is a change. */
function changeFrom(s: Speech, x: ReadNumber) {
  const { numbers } = s;
  const k = s.tok(x.from);
  if (!/^(de|from)$/.test(s.b(k - 1))) return undefined;
  const year = (i: number) => {
    const n = /^(en|in)$/.test(s.b(s.tok(i))) && numbers.find((m) => m.from === i + 1);
    return n && isYear(n) ? n : undefined;
  };
  const y0 = year(x.to);
  const link = y0?.to ?? x.to;
  if (!/^(à|to)$/.test(s.b(s.tok(link)))) return undefined;
  const y = numbers.find((n) => n.from === link + 1);
  if (!y || isYear(y) || x.symbol !== y.symbol || x.noun !== y.noun) return undefined;
  const y1 = year(y.to);
  const [from] = s.around(k, "ends");
  const [first, last] = s.around(k, "full");
  // « … à 65 % puis à 80 % »: two bars would leave one value out.
  const others = numbers.some(
    (n) =>
      n !== x &&
      n !== y &&
      s.tok(n.from) >= first &&
      s.tok(n.from) < last &&
      (n.value === undefined || (!isYear(n) && n.symbol === y.symbol && n.noun === y.noun)),
  );
  return {
    y,
    wordFrom: s.word(Math.max(from, k - 4)),
    wordTo: y1?.to ?? y.to,
    labels: (y0 && y1 ? [String(y0.value), String(y1.value)] : (addedLabels(s.lang) ?? ["", ""])) as [
      string,
      string,
    ],
    sure:
      accomplished(s, k - 2, from, x.shared) &&
      !others &&
      isQuantity(y) &&
      !/^(heures?|hours?)$/.test(y.noun ?? "") &&
      !x.role &&
      !y.role &&
      s.rejection(k) === undefined &&
      !supposed(s, k),
  };
}

/** Whether the word at token `k`, or before one adverb there, is a change that took place. */
function accomplished(s: Speech, k: number, from: number, shared: boolean): boolean {
  const adverb = (j: number) => /^(up|down|back|vite|déjà|already|.+ment|.+ly)$/.test(s.b(j));
  const by = adverb(k) ? k - 1 : k;
  const before = adverb(by - 1) ? by - 2 : by - 1;
  const aux = before < from ? "" : s.b(before);
  return s.lex.change.some((f) => {
    if (by < from || !f.verbs.includes(s.b(by)) || (f.unitTwice && shared)) return false;
    // « to have gone » is no more done than « to go ».
    return f.aux
      ? s.b(before - 1) !== "to" &&
          f.aux.some((a) => unelided(aux) === a || (a[0] === "'" && aux.endsWith(a)))
      : true;
  });
}

/** « … if you count », in what follows. */
function supposed(s: Speech, k: number): boolean {
  const [, end] = s.around(k, "ends");
  for (let j = k; j < end; j++) if (/^(si|s'ils?|if)$/.test(s.b(j))) return true;
  return false;
}

/** « pendant (environ) 3 heures », not « il est 15 heures ». */
const isDuration = (s: Speech, n: ReadNumber) =>
  s.lex.duration.includes(s.b(s.back(s.tok(n.from), ABOUT) - 1));

// ── Figures ──────────────────────────────────────────────────────────────────────────────
/** One value: a ring for a share of a whole, a counter for an amount. */
function figures(s: Speech, told: readonly Range[]) {
  const worth: ReadNumber[] = [];
  for (const n of s.numbers) {
    const { value } = n;
    if (value === undefined || isYear(n) || Math.abs(value) > 1e12 || inside(told, n.from)) continue;
    // A ratio is worth a look; a time, a date or the number of a name is not.
    if (n.role && n.role !== "ratio") continue;
    const k = s.tok(n.from);
    const ratio = n.role === "ratio" || ratioOf(s, n) !== undefined;
    const clock = CLOCK.test(n.noun ?? "");
    // « 31 minutes » is a length by itself; « 15 heures » is mostly a time of day.
    const lasts = clock && (isDuration(s, n) || (value >= 10 && !/^(heures?|hours?)$/.test(n.noun ?? "")));
    const measured = n.symbol !== undefined || n.multiplied || n.grouped;
    if (!measured && !lasts && value < 10 && !ratio) continue;
    worth.push(n);
    const kind = n.symbol === "%" ? "percent" : "number";
    const limit = s.back(k, BOUNDS) < k || n.range || n.decimals > 3;
    if (!isQuantity(n) || ratio || (clock && !lasts) || limit || s.rejection(k) !== undefined) {
      s.add(kind, n.from, n.to, SCORES.unsure);
      continue;
    }
    const content = ring(s, n) ?? counter(s, n);
    s.add(
      kind,
      n.from,
      n.to,
      content.model === "ring"
        ? SCORES.ring
        : content.model === "number" && isMoney(content)
          ? SCORES.money
          : measured
            ? SCORES.amount
            : SCORES.number,
      content,
    );
  }

  // Several values of one kind in a sentence: Claude may see what they compare.
  for (let i = 0; i < worth.length; i++) {
    const n = worth[i] as ReadNumber;
    const [, end] = s.around(s.tok(n.from), "full");
    let j = i;
    const alike = (m: ReadNumber | undefined) =>
      m && s.tok(m.from) < end && m.symbol === n.symbol && m.noun === n.noun && (n.symbol || n.noun);
    while (alike(worth[j + 1])) j++;
    if (j > i) s.add("series", n.from, (worth[j] as ReadNumber).to, 2);
    i = j;
  }
}

/**
 * The words of the ratio a number is in, if any: « 8 personnes sur les 10 », « 3 out of every
 * 10 », « sur 100 clients, 80 ». A year is no part of one (« 5 million in 2021 »).
 */
function ratioOf(s: Speech, n: ReadNumber): Range | undefined {
  const i = s.numbers.indexOf(n);
  for (const [x, y] of [
    [s.numbers[i - 1], n],
    [n, s.numbers[i + 1]],
  ]) {
    if (!x || !y || isYear(x) || isYear(y)) continue;
    const [start, a, b] = [s.tok(x.from), s.tok(x.to), s.tok(y.from)];
    if (s.toks.slice(a - 1, b).some((t) => t.full)) continue;
    for (let j = a; j < b; j++)
      if (/^(sur|parmi|of|out|in|among)$/.test(s.b(j)) && j - a <= 3 && b - j <= 4) return [x.from, y.to];
    // « of the 10 users we lost 8 »
    const link = /^(les|nos|mes|the|our|my|every)$/.test(s.b(start - 1)) ? start - 2 : start - 1;
    if (/^(sur|parmi|of|among)$/.test(s.b(link)) && b - a <= 3) {
      const first = s.b(link - 1) === "out" ? link - 1 : link;
      if (s.opens(first)) return [s.word(first), y.to];
    }
  }
  return undefined;
}

/**
 * « 80 % des gens abandonnent »: a share of something definite that opens its clause and does
 * something. After a verb it may be a gain or a loss (« on a perdu 40 % de nos clients »).
 */
function ring(s: Speech, n: ReadNumber): ChoiceContent | undefined {
  const value = n.value as number;
  if (n.symbol !== "%" || value < 0 || value > 100 || n.plus) return undefined;
  let k = s.back(s.tok(n.from), ABOUT);
  while (!s.opens(k)) {
    const before = s.back(k, OPENERS);
    if (before === k) return undefined;
    k = before;
  }
  const e = s.tok(n.to);
  const [, end] = s.around(e, "ends");
  if (s.toks[e - 1]?.ends ?? true) return undefined;
  const share = SHARE[s.lang] as RegExp;
  // « of people », « of users »: a thing counted needs no article in English.
  const named = s.lang === "en" && s.b(e) === "of" && isThing(s.b(e + 1), s.lang);
  const one = share.test(s.b(e));
  if (!one && !named && !share.test(`${s.b(e)} ${s.b(e + 1)}`)) return undefined;
  // The thing itself, then its verb: « des gens | abandonnent ».
  const thing = one || named || /^l'/.test(s.b(e + 1)) ? e + 1 : e + 2;
  const does = s.toks.slice(thing + 1, end).findIndex((t) => (DOES[s.lang] as RegExp).test(unelided(t.b)));
  const rest = s.toks.slice(thing, end).map((t) => t.b);
  // « 95 % du travail, c'est la préparation »
  const isIt = does < 0 && end > thing && /^(c'est|c'était|it's|that's)$/.test(s.b(end));
  if (
    !isIt &&
    (does < 0 || rest.slice(0, does + 1).some((w) => /^(qui|que|qu'.+|dont|où|who|that|which)$/.test(w)))
  )
    return undefined;
  if (rest.some((w, i) => /^(en|de)$/.test(w) && /^(moins|plus)$/.test(rest[i + 1] ?? ""))) return undefined;
  const label = s.said(e, end);
  const stops = lexicon(s.lang).stopWords.map((w) => w.toLowerCase());
  const whole =
    !stops.includes(s.b(end - 1)) &&
    end - e <= 6 &&
    label.length <= 40 &&
    !s.numbers.some((m) => m.from >= n.to && s.tok(m.from) < end);
  return { model: "ring", percent: value, ...(whole ? { label } : {}) };
}

function counter(s: Speech, n: ReadNumber): ChoiceContent {
  const label = n.noun ? shown(s.texts[n.to - 1] ?? "").replace(/^d['’]/i, "") : "";
  const money = n.symbol === "$" || n.symbol === "£" ? n.symbol : "";
  // « 780 $ » in French, « $780 » in English.
  const after = money && s.lang === "fr" ? `\u00a0${money}` : "";
  return {
    model: "number",
    value: n.value as number,
    decimals: n.decimals,
    prefix: `${n.plus ? "+" : ""}${after ? "" : money}`,
    suffix: n.symbol === "%" ? "%" : n.symbol === "€" ? " €" : after,
    ...(label ? { label } : {}),
  };
}

// ── Lists ────────────────────────────────────────────────────────────────────────────────
const isJoin = (s: Speech, k: number) => /^(et|and)$/.test(s.b(k));

function listItem(s: Speech, from: number, to: number): string | undefined {
  const text = s.said(from, to);
  return to > from && to - from <= ITEM_WORDS && text.length <= ITEM_CHARS && text !== ""
    ? capital(text)
    : undefined;
}

function checklist(s: Speech, from: number, to: number, items: readonly (string | undefined)[]) {
  const whole = items.filter((t): t is string => t !== undefined);
  const sure = whole.length === items.length && items.length <= 5 && !s.doubtful(s.tok(from));
  s.add(
    "enumeration",
    from,
    to,
    sure ? SCORES.checklist : 2,
    sure ? { model: "checklist", items: whole } : undefined,
  );
}

/** « d'abord filmer, ensuite monter, enfin publier »: the word ranges listed. */
function orderedLists(s: Speech): Range[] {
  const listed: Range[] = [];
  for (let k = 0; k < s.toks.length; k++) {
    let size = s.marker(k, s.lex.first);
    // « the first video », « at first »
    if (
      size === 0 ||
      (k > 0 &&
        !s.toks[k - 1]?.ends &&
        /^(the|my|our|your|his|her|their|its|this|a|at|very)$/.test(s.b(k - 1)))
    )
      continue;
    const from = k;
    const items: (string | undefined)[] = [];
    let j = k;
    let done = false;
    while (size > 0) {
      const start = j + size;
      let end = start;
      const follows = (e: number) => {
        const e1 = isJoin(s, e) ? e + 1 : e;
        const next = s.marker(e1, s.lex.next);
        const last = next > 0 ? 0 : s.marker(e1, s.lex.last);
        return next + last > 0 ? { at: e1, size: next + last, last: last > 0 } : undefined;
      };
      while (end < s.toks.length && !(end > start && follows(end))) {
        end++;
        if (s.toks[end - 1]?.ends) break;
      }
      items.push(listItem(s, start, end));
      j = end;
      const next: ReturnType<typeof follows> = done || end >= s.toks.length ? undefined : follows(end);
      if (!next) break;
      ({ at: j, size, last: done } = next);
    }
    if (items.length < 2) continue;
    const range: [number, number] = [s.toks[from]?.i ?? 0, (s.toks[j - 1]?.i ?? 0) + 1];
    listed.push(range);
    // Two steps and no last one (« first you film, then you go »): maybe just a story.
    checklist(s, ...range, done || items.length > 2 ? items : [undefined]);
    k = j - 1;
  }
  return listed;
}

/** « three things: price, speed and trust » */
function announcedLists(s: Speech, listed: readonly Range[]) {
  for (const n of s.numbers) {
    if (!Number.isInteger(n.value) || (n.value as number) < 2 || (n.value as number) > 5) continue;
    if (n.symbol || n.range || inside(listed, n.from)) continue;
    const k = s.tok(n.from);
    // Up to 3 s.words name what is listed.
    const h = [k + 1, k + 2, k + 3].find(
      (j) => s.toks[j - 1] && s.toks[j] && !s.toks[j - 1]?.stop && s.toks[j]?.stop,
    );
    if (h === undefined) continue;
    const stop = s.toks[h]?.stop ?? "";
    if (!stop.includes(":") && !(s.lex.listed.includes(s.b(h)) && /^[,.—–]$/.test(stop))) continue;
    if (!s.toks[h + 1]) continue;
    const [, end] = s.around(h + 1, "full");
    const parts: [number, number][] = [];
    for (let a = h + 1, e = a; e < end; e++)
      if (e === end - 1 || /[,;]/.test(s.toks[e]?.stop ?? "")) {
        parts.push([a, e + 1]);
        a = e + 1;
      }
    const last = parts.at(-1);
    if (last && isJoin(s, last[0])) last[0]++;
    else if (last && parts.length === (n.value as number) - 1) {
      const joins = s.toks.map((_, j) => j).filter((j) => j > last[0] && j < last[1] - 1 && isJoin(s, j));
      const j = joins[0];
      if (j !== undefined && joins.length === 1) parts.splice(-1, 1, [last[0], j], [j + 1, last[1]]);
    }
    if (parts.length < 2) continue;
    const size = parts.map(([a, e]) => e - a);
    // « … and trust matter most »: the sentence goes on after the last item.
    const runsOn = (size.at(-1) as number) > Math.max(...size.slice(0, -1)) + 1;
    const markers = parts.some(([a]) => s.marker(a, [...s.lex.first, ...s.lex.next, ...s.lex.last]) > 0);
    const whole = parts.length === n.value && !runsOn && !markers;
    checklist(
      s,
      n.from,
      (s.toks[end - 1]?.i ?? 0) + 1,
      whole ? parts.map(([a, e]) => listItem(s, a, e)) : [undefined],
    );
  }
}

// ── Strong lines ─────────────────────────────────────────────────────────────────────────
/** The strong phrases as they are; no suggestion when the cut makes a figure untrue. */
function strongLines(s: Speech) {
  for (const p of strongPhrases(s.words, s.lang, s.fps)) {
    const from = s.words.findIndex((w) => w.fromFrame >= p.fromFrame);
    let to = from;
    while (to < s.words.length && (s.words[to] as SpokenWord).toFrame <= p.endFrame) to++;
    if (from < 0 || to <= from) continue;
    const text = p.words.map((w) =>
      w.count !== undefined && s.lang === "fr" ? w.text.replace(".", ",") : w.text,
    );
    // The recognition may cut a decimal: « 1 ,5 million ».
    const joined = (t: string[]) => t.join(" ").replace(/(\d) (?=[.,]\d)/g, "$1");
    const emphasis = joined(text.slice(...p.key));
    if (!holds(s, from, to)) {
      s.add("strong-line", from, to, p.score);
      continue;
    }
    s.add("strong-line", from, to, p.score, {
      model: "phrase",
      text: joined(text),
      ...(emphasis && emphasis.length <= 40 ? { emphasis } : {}),
    });
  }
}

/** Whether words `from` to `to` hold each of their numbers whole, with what gives it its sense. */
function holds(s: Speech, from: number, to: number): boolean {
  return s.numbers.every((n, i) => {
    if (n.to <= from || n.from >= to) return true;
    if (n.from < from || n.to > to || n.value === undefined) return false;
    // « iPhone | 15 », « one in | 20 people »
    if (
      n.from === from &&
      (n.role === "name" || (n.role === "ratio" && /^(sur|in|of)$/.test(bare(s.texts[from - 1] ?? ""))))
    )
      return false;
    // « il est | 15 heures »
    const hours = /^(heures?|hours?)$/.test(n.noun ?? "") && !isDuration(s, n);
    if (hours && !s.opens(s.tok(from))) return false;
    // « 8 personnes | sur 10 »
    const ratio = ratioOf(s, n);
    if (ratio && (ratio[0] < from || ratio[1] > to)) return false;
    // « 20 | à 30 % »
    const partner = (m: ReadNumber | undefined) =>
      m !== undefined &&
      n.range &&
      m.range &&
      Math.min(Math.abs(m.from - n.to), Math.abs(n.from - m.to)) <= 3;
    if ([s.numbers[i - 1], s.numbers[i + 1]].some((m) => partner(m) && m && (m.from < from || m.to > to)))
      return false;
    const by = s.rejection(s.tok(n.from));
    return by === undefined || by < 0 || (s.word(by) >= from && s.word(by) < to);
  });
}

// ── For Claude to judge ──────────────────────────────────────────────────────────────────
/** Definitions, quotes and new subjects, by what announces them. */
function markers(s: Speech) {
  for (const [kind, list, score] of [
    ["definition", s.lex.definition, 2],
    ["quote", s.lex.quotation, 2],
    ["topic", s.lex.topic, 1.5],
  ] as const)
    for (let k = 0; k < s.toks.length; k++) {
      if (s.marker(k, list) === 0) continue;
      const [from, to] = s.around(k, "full");
      // Speech without punctuation is one long sentence: only what is near the marker.
      const [f, t] = [Math.max(from, k - 12), Math.min(to, k + 25)];
      s.add(kind, s.toks[f]?.i ?? 0, (s.toks[t - 1]?.i ?? 0) + 1, score);
      k = to - 1;
    }
}

/** A name of two or three words, the first time it is said. */
function people(s: Speech) {
  const stopWords = lexicon(s.lang).stopWords.map((w) => w.toLowerCase());
  // A name of two or three s.words, the first time it is said.
  const cased = s.words.some((w) => /^[^\p{L}]*\p{Ll}/u.test(w.text));
  const seen = new Set<string>();
  const name = (k: number) =>
    /^["«“(]?\p{Lu}[\p{Ll}\p{M}]+([-'’]\p{L}+)*[^\p{L}]*$/u.test(s.texts[s.toks[k]?.i ?? -1] ?? "") &&
    !stopWords.includes(s.b(k)) &&
    !isMonth(s.b(k), s.lang);
  for (let k = 0; cased && k < s.toks.length; k++) {
    if (!name(k)) continue;
    let e = k + 1;
    while (e < s.toks.length && e - k < 3 && !s.toks[e - 1]?.ends && name(e)) e++;
    if (e - k >= 2) {
      const who = s
        .said(k, e)
        .toLowerCase()
        .replace(/['’]s$/, "");
      if (!seen.has(who)) s.add("person", s.toks[k]?.i ?? 0, (s.toks[e - 1]?.i ?? 0) + 1, 1.5);
      seen.add(who);
    }
    k = e - 1;
  }
}
