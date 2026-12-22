/**
 * The moments of speech worth a graphic, found by rules: figures, changes from one value to
 * another, lists, strong lines, and what only Claude can judge (definitions, quotes, people,
 * new subjects). A content is suggested only when the words leave no doubt; every suggestion
 * is checked against them (`unspoken`).
 */
import {
  type ChoiceContent,
  ChoiceContentSchema,
  lexicon,
  type Moment,
  type MomentKind,
} from "@cutkiller/core";
import { isMonth, strongPhrases } from "./phrases";
import { addedLabels, bare, numbersOfNames, type ReadNumber, readable, readNumbers, unspoken } from "./truth";
import type { SpokenWord } from "./versus";

/** Pause that ends a clause (s). */
const PAUSE_S = 0.4;
/** Longest item of a list, in words and characters. */
const ITEM_WORDS = 5;
const ITEM_CHARS = 40;

/** Scores on the scale of the strong phrases (2.3 to about 7). */
const SCORES = { chart: 6, checklist: 6, ring: 5, amount: 4, number: 3, unsure: 1 } as const;

const seq = (...phrases: string[]) => phrases.map((p) => p.split(" "));
const NEGATIONS = new Set([
  ...["pas", "jamais", "ni", "sans", "aucun", "aucune"],
  ...["not", "never", "isn't", "aren't", "wasn't", "weren't", "don't", "doesn't", "didn't", "without", "no"],
]);
/** Said before a value that is a limit, not a measure. */
const BOUNDS = seq(
  ...["moins de", "jusqu'à", "au plus", "au maximum", "maximum", "sous les", "sous"],
  ...["less than", "fewer than", "up to", "at most", "under", "below", "maximum"],
);
/** A number after these names something. */
const REFERENCES = new Set([
  ...["numéro", "page", "chapitre", "épisode", "article", "étape", "niveau", "top", "version", "route"],
  ...[
    "chambre",
    "salle",
    "number",
    "chapter",
    "episode",
    "step",
    "level",
    "room",
    "section",
    "season",
    "saison",
  ],
]);
/** A percentage of these is a change or a price cut, not a share of a whole. */
const NOT_A_SHARE =
  /^(plus|moins|more|less|hausse|baisse|réduction|remise|rabais|croissance|augmentation|marge|growth|discount)$/;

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

/** Moments in the words, in time order; they may overlap (the caller picks). */
export function findMoments(
  words: readonly SpokenWord[],
  language: string | undefined,
  fps: number,
): Moment[] {
  const lang = language === undefined ? undefined : readable(language)[0];
  const lex = lang ? lexicon(lang).moments : undefined;
  if (!lang || !lex || words.length === 0) return [];
  const texts = words.map((w) => w.text);
  const numbers = readNumbers(texts, lang);
  const stopWords = new Set(lexicon(lang).stopWords.map((w) => w.toLowerCase()));

  const toks: Tok[] = [];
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
  /** Token of a word, or the one after it. */
  const tokOf = new Map<number, number>();
  for (let k = toks.length - 1, i = words.length; i >= 0; i--) {
    while (k > 0 && (toks[k - 1] as Tok).i >= i) k--;
    tokOf.set(i, (toks[k]?.i ?? -1) >= i ? k : toks.length);
  }
  const tok = (i: number) => tokOf.get(i) ?? toks.length;
  const b = (k: number) => toks[k]?.b ?? "";
  const starts = (k: number) => k === 0 || (toks[k - 1]?.ends ?? false);
  const at = (k: number, s: readonly string[]) => s.every((w, n) => b(k + n) === w);
  /** First and last token (excluded) of the sentence or the clause around a token. */
  const around = (k: number, end: "full" | "ends"): [number, number] => {
    let from = k;
    let to = k;
    while (from > 0 && !toks[from - 1]?.[end]) from--;
    while (to < toks.length - 1 && !toks[to]?.[end]) to++;
    return [from, to + 1];
  };
  /** Words of a range of tokens, as said, without the punctuation around. */
  const said = (from: number, to: number) =>
    shown(texts.slice(toks[from]?.i ?? 0, (toks[to - 1]?.i ?? -1) + 1).join(" "));

  const found: Omit<Moment, "id">[] = [];
  /** Word ranges already told by a chart. */
  const told: [number, number][] = [];
  const add = (
    kind: MomentKind,
    wordFrom: number,
    wordTo: number,
    score: number,
    suggestion?: ChoiceContent,
  ): boolean => {
    const checked = suggestion ? ChoiceContentSchema.safeParse(suggestion) : undefined;
    const ok = checked?.success && unspoken(checked.data, words.slice(wordFrom, wordTo), lang).length === 0;
    found.push({
      kind,
      wordFrom,
      wordTo,
      score: suggestion && !ok ? SCORES.unsure : score,
      ...(ok ? { suggestion: checked.data } : {}),
    });
    return ok ?? false;
  };

  // ── Figures ────────────────────────────────────────────────────────────────────────────
  const isYear = (n: ReadNumber) =>
    !n.symbol &&
    !n.noun &&
    !n.scaled &&
    Number.isInteger(n.value) &&
    (n.value as number) >= 1900 &&
    (n.value as number) <= 2100;
  /** Denied, asked or left as a limit: not a fact to show. */
  const doubtful = (k: number) => {
    const [clause] = around(k, "ends");
    const [, end] = around(k, "full");
    for (let j = Math.max(clause, k - 5); j < k; j++) if (NEGATIONS.has(b(j))) return true;
    return /\?/.test(toks[end - 1]?.stop ?? "");
  };

  numbers.forEach((x) => {
    const value = x.value;
    if (value === undefined || told.some(([from, to]) => x.from >= from && x.from < to)) return;
    const k = tok(x.from);
    const change = changeFrom(x);
    if (!change) return;
    const { y, wordFrom, labels, sure } = change;
    const unit = x.symbol ?? x.noun ?? "";
    const content: ChoiceContent = {
      model: "chart",
      kind: "bars",
      items: [
        { label: labels[0], value },
        { label: labels[1], value: y.value as number },
      ],
      unit,
      emphasize: 1,
    };
    const ok = sure && !doubtful(k);
    if (add("series", wordFrom, change.wordTo, ok ? SCORES.chart : SCORES.unsure, ok ? content : undefined))
      told.push([x.from, change.wordTo]);
  });

  /** « de 20 % (en 2019) à 65 % (en 2021) », and whether the words before say it is a change. */
  function changeFrom(x: ReadNumber) {
    const k = tok(x.from);
    if (!/^(de|from)$/.test(b(k - 1))) return undefined;
    const year = (i: number) => {
      const n = /^(en|in)$/.test(b(tok(i))) && numbers.find((m) => m.from === i + 1);
      return n && isYear(n) ? n : undefined;
    };
    const y0 = year(x.to);
    const link = y0?.to ?? x.to;
    if (!/^(à|to)$/.test(b(tok(link)))) return undefined;
    const y = numbers.find((n) => n.from === link + 1);
    if (!y || y.value === undefined || isYear(y)) return undefined;
    if (x.symbol !== y.symbol || x.noun !== y.noun) return undefined;
    const y1 = year(y.to);
    const [from] = around(k, "ends");
    const [first, last] = around(k, "full");
    // Right before (« went from »), or with one adverb between (« went up from »).
    const by = /^(up|down|back|vite|.+ment|.+ly)$/.test(b(k - 2)) ? k - 3 : k - 2;
    const verb = by >= from && (lex as NonNullable<typeof lex>).change.includes(b(by));
    // « … à 65 % puis à 80 % »: two bars would leave one value out.
    const others = numbers.some(
      (n) =>
        n !== x &&
        n !== y &&
        tok(n.from) >= first &&
        tok(n.from) < last &&
        (n.value === undefined || (!isYear(n) && n.symbol === y.symbol && n.noun === y.noun)),
    );
    const labels =
      y0 && y1 ? [String(y0.value), String(y1.value)] : [...(addedLabels(lang as string) ?? ["", ""])];
    return {
      y,
      wordFrom: toks[Math.max(from, k - 4)]?.i ?? x.from,
      wordTo: y1?.to ?? y.to,
      labels: labels as [string, string],
      sure: verb && !others,
    };
  }

  const named = numbersOfNames(words);
  const worth: ReadNumber[] = [];
  for (const n of numbers) {
    const { value } = n;
    if (value === undefined || isYear(n) || Math.abs(value) > 1e12) continue;
    if (told.some(([from, to]) => n.from >= from && n.from < to)) continue;
    const k = tok(n.from);
    const prev = b(k - 1);
    const next = b(tok(n.to));
    const measured = n.symbol !== undefined || n.scaled;
    if (!measured && (value < 10 || named(n.from))) continue;
    // A date, a time of day, the number of a page: nothing is counted.
    if (!measured && (isMonth(next, lang) || isMonth(prev, lang) || REFERENCES.has(prev))) continue;
    if (
      !measured &&
      (/^(o'clock|am|pm|a\.m|p\.m)$/.test(next) || (/^heures?$/.test(n.noun ?? "") && prev === "à"))
    )
      continue;
    worth.push(n);
    const limit = BOUNDS.some((s) => at(k - s.length, s));
    const kind = n.symbol === "%" ? "percent" : "number";
    if (n.range || limit || n.decimals > 3 || doubtful(k)) {
      add(kind, n.from, n.to, SCORES.unsure);
      continue;
    }
    // « 80 % des gens »: a share of a whole; « une hausse de 80 % des ventes » is not one.
    const before = b(k - 2);
    const grown = /^(de|d'|by)$/.test(prev) && !/^(près|plus|autour)$/.test(before);
    const e = tok(n.to);
    const share =
      n.symbol === "%" &&
      value >= 0 &&
      value <= 100 &&
      !(toks[e - 1]?.ends ?? true) &&
      !grown &&
      /^(de|du|des|of|d'.+)$/.test(next) &&
      !NOT_A_SHARE.test(b(e + 1)) &&
      !NOT_A_SHARE.test(next.replace(/^d'/, ""));
    if (share) {
      const [, end] = around(e, "ends");
      const label = said(e, end);
      const whole =
        !stopWords.has(b(end - 1)) &&
        end - e <= 6 &&
        label.length <= 40 &&
        !numbers.some((m) => m.from >= n.to && tok(m.from) < end);
      add("percent", n.from, n.to, SCORES.ring, {
        model: "ring",
        percent: value,
        ...(whole ? { label } : {}),
      });
      continue;
    }
    const label = n.noun ? shown(texts[n.to - 1] ?? "") : "";
    add(kind, n.from, n.to, measured ? SCORES.amount : SCORES.number, {
      model: "number",
      value,
      decimals: n.decimals,
      prefix: n.symbol === "$" || n.symbol === "£" ? n.symbol : "",
      suffix: n.symbol === "%" ? "%" : n.symbol === "€" ? " €" : "",
      ...(label ? { label } : {}),
    });
  }

  // Several values of one kind in a sentence: Claude may see what they compare.
  for (let i = 0; i < worth.length; i++) {
    const n = worth[i] as ReadNumber;
    const [, end] = around(tok(n.from), "full");
    let j = i;
    const alike = (m: ReadNumber | undefined) =>
      m && tok(m.from) < end && m.symbol === n.symbol && m.noun === n.noun && (n.symbol || n.noun);
    while (alike(worth[j + 1])) j++;
    if (j > i) add("series", n.from, (worth[j] as ReadNumber).to, 2);
    i = j;
  }

  // ── Lists ──────────────────────────────────────────────────────────────────────────────
  /** Length of the marker said at token `k`, 0 when there is none. */
  const marker = (k: number, list: readonly string[]) => {
    for (const m of list) {
      const s = m.replace(/,$/, "").split(" ");
      if (at(k, s) && (!m.endsWith(",") || /,/.test(toks[k + s.length - 1]?.stop ?? ""))) return s.length;
    }
    return 0;
  };
  const isJoin = (k: number) => /^(et|and)$/.test(b(k));
  const item = (from: number, to: number) => {
    const text = said(from, to);
    return to > from && to - from <= ITEM_WORDS && text.length <= ITEM_CHARS && text !== ""
      ? capital(text)
      : undefined;
  };
  const checklist = (from: number, to: number, items: readonly (string | undefined)[]) => {
    const whole = items.filter((t): t is string => t !== undefined);
    const k = tok(from);
    const sure = whole.length === items.length && items.length <= 5 && !doubtful(k);
    add(
      "enumeration",
      from,
      to,
      sure ? SCORES.checklist : 2,
      sure ? { model: "checklist", items: whole } : undefined,
    );
  };

  // « d'abord filmer, ensuite monter, enfin publier »
  const listed: [number, number][] = [];
  for (let k = 0; k < toks.length; k++) {
    let size = marker(k, lex.first);
    // « the first video », « at first »
    if (size === 0 || (!starts(k) && /^(the|my|our|your|his|her|their|its|this|a|at|very)$/.test(b(k - 1))))
      continue;
    const from = k;
    const items: (string | undefined)[] = [];
    let j = k;
    let done = false;
    while (size > 0) {
      const start = j + size;
      let end = start;
      const follows = (e: number) => {
        const e1 = isJoin(e) ? e + 1 : e;
        const next = marker(e1, lex.next);
        const last = next > 0 ? 0 : marker(e1, lex.last);
        return next + last > 0 ? { at: e1, size: next + last, last: last > 0 } : undefined;
      };
      while (end < toks.length && !(end > start && follows(end))) {
        end++;
        if (toks[end - 1]?.ends) break;
      }
      items.push(item(start, end));
      j = end;
      const next: ReturnType<typeof follows> = done || end >= toks.length ? undefined : follows(end);
      if (!next) break;
      ({ at: j, size, last: done } = next);
    }
    if (items.length < 2) continue;
    const range: [number, number] = [toks[from]?.i ?? 0, (toks[j - 1]?.i ?? 0) + 1];
    listed.push(range);
    // Two steps and no last one (« first you film, then you go »): maybe just a story.
    checklist(...range, done || items.length > 2 ? items : [undefined]);
    k = j - 1;
  }

  // « three things: price, speed and trust »
  for (const n of numbers) {
    if (!Number.isInteger(n.value) || (n.value as number) < 2 || (n.value as number) > 5) continue;
    if (n.symbol || n.range || listed.some(([from, to]) => n.from >= from && n.from < to)) continue;
    const k = tok(n.from);
    // Up to 3 words name what is listed.
    const h = [k + 1, k + 2, k + 3].find(
      (j) => toks[j - 1] && toks[j] && !toks[j - 1]?.stop && toks[j]?.stop,
    );
    if (h === undefined) continue;
    const stop = toks[h]?.stop ?? "";
    if (!stop.includes(":") && !(lex.listed.includes(b(h)) && /^[,.—–]$/.test(stop))) continue;
    if (!toks[h + 1]) continue;
    const [, end] = around(h + 1, "full");
    const parts: [number, number][] = [];
    for (let s = h + 1, e = s; e < end; e++)
      if (e === end - 1 || /[,;]/.test(toks[e]?.stop ?? "")) {
        parts.push([s, e + 1]);
        s = e + 1;
      }
    const last = parts.at(-1);
    if (last && isJoin(last[0])) last[0]++;
    else if (last && parts.length === (n.value as number) - 1) {
      const joins = toks.map((_, j) => j).filter((j) => j > last[0] && j < last[1] - 1 && isJoin(j));
      const j = joins[0];
      if (j !== undefined && joins.length === 1) parts.splice(-1, 1, [last[0], j], [j + 1, last[1]]);
    }
    if (parts.length < 2) continue;
    const size = parts.map(([s, e]) => e - s);
    // « … and trust matter most »: the sentence goes on after the last item.
    const runsOn = (size.at(-1) as number) > Math.max(...size.slice(0, -1)) + 1;
    const markers = parts.some(([s]) => marker(s, [...lex.first, ...lex.next, ...lex.last]) > 0);
    const whole = parts.length === n.value && !runsOn && !markers;
    checklist(n.from, (toks[end - 1]?.i ?? 0) + 1, whole ? parts.map(([s, e]) => item(s, e)) : [undefined]);
  }

  // ── Strong lines ───────────────────────────────────────────────────────────────────────
  for (const p of strongPhrases(words, lang, fps)) {
    const from = words.findIndex((w) => w.fromFrame >= p.fromFrame);
    let to = from;
    while (to < words.length && (words[to] as SpokenWord).toFrame <= p.endFrame) to++;
    if (from < 0 || to <= from) continue;
    const text = p.words.map((w) =>
      w.count !== undefined && lang === "fr" ? w.text.replace(".", ",") : w.text,
    );
    const emphasis = text.slice(...p.key).join(" ");
    add("strong-line", from, to, p.score, {
      model: "phrase",
      text: text.join(" "),
      ...(emphasis && emphasis.length <= 40 ? { emphasis } : {}),
    });
  }

  // ── For Claude to judge ────────────────────────────────────────────────────────────────
  for (const [kind, list, score] of [
    ["definition", lex.definition, 2],
    ["quote", lex.quotation, 2],
    ["topic", lex.topic, 1.5],
  ] as const)
    for (let k = 0; k < toks.length; k++) {
      if (marker(k, list) === 0) continue;
      const [from, to] = around(k, "full");
      // Speech without punctuation is one long sentence: only what is near the marker.
      const [f, t] = [Math.max(from, k - 12), Math.min(to, k + 25)];
      add(kind, toks[f]?.i ?? 0, (toks[t - 1]?.i ?? 0) + 1, score);
      k = to - 1;
    }

  // A name of two or three words, the first time it is said.
  const cased = words.some((w) => /^[^\p{L}]*\p{Ll}/u.test(w.text));
  const seen = new Set<string>();
  const name = (k: number) =>
    /^["«“(]?\p{Lu}[\p{Ll}\p{M}]+([-'’]\p{L}+)*[^\p{L}]*$/u.test(texts[toks[k]?.i ?? -1] ?? "") &&
    !stopWords.has(b(k)) &&
    !isMonth(b(k), lang);
  for (let k = 0; cased && k < toks.length; k++) {
    if (!name(k)) continue;
    let e = k + 1;
    while (e < toks.length && e - k < 3 && !toks[e - 1]?.ends && name(e)) e++;
    if (e - k >= 2) {
      const who = said(k, e)
        .toLowerCase()
        .replace(/['’]s$/, "");
      if (!seen.has(who)) add("person", toks[k]?.i ?? 0, (toks[e - 1]?.i ?? 0) + 1, 1.5);
      seen.add(who);
    }
    k = e - 1;
  }

  return found
    .sort((x, y) => x.wordFrom - y.wordFrom || x.wordTo - y.wordTo || (x.kind < y.kind ? -1 : 1))
    .map((m, n) => ({ id: `moment-${String(n + 1).padStart(3, "0")}`, ...m }));
}
