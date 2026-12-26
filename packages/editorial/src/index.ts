/**
 * Editorial director: decides *what* to keep and in which order, before the cut
 * pass decides *how* to cut it. A long recording becomes N Shorts, each built
 * from whole sentences, opening on its strongest line.
 *
 * Two planners share one output shape:
 * - `heuristicShorts`: free, offline, deterministic — scores sentences on what
 *   retention research and editors agree on (a question or a number up front,
 *   direct address, intensifiers, complete thoughts, no rambling);
 * - `claudeShorts`: Claude reads the numbered transcript and picks the clips,
 *   their hook and title (needs Anthropic credentials; falls back to the
 *   heuristic when there are none or the call fails).
 *
 * The plan is a list of source time ranges (`Selection`): `applySelection` turns
 * it into the main track of an EDL, and every later pass — word-accurate cuts,
 * captions, sound, QA — works on it unchanged.
 */
import type { Edl, Transcript, Word } from "@cutkiller/core";
import { lexicon, metaTalkIn, openingStrength, saysNumber } from "@cutkiller/core";

export interface Sentence {
  id: number;
  source: string;
  start: number;
  end: number;
  text: string;
  words: Word[];
}

/** One kept passage of a source, in seconds. */
export interface Range {
  source: string;
  start: number;
  end: number;
  /**
   * « cold-open »: a teaser played before the edit (its line comes back later in its
   * place). « trim »: a passage of a full edit kept by `cleanupRanges`; the joins
   * between them are plain cuts, not changes of section.
   */
  role?: "cold-open" | "trim";
}

export interface ShortPlan {
  title: string;
  /** The opening line, what makes a viewer stay. */
  hook: string;
  sentenceIds: number[];
  ranges: Range[];
  durationS: number;
  /** 0–10 each. */
  scores: { hook: number; retention: number; clarity: number };
  why: string;
  planner: "heuristic" | "claude";
}

export interface ShortsOptions {
  count?: number;
  minS?: number;
  maxS?: number;
  language?: string;
}

const TERMINAL = /[.!?…]["»”)]?$/;
/** « Before we go on, I'll… »: the line trails off or was cut there. */
const TRAILS = /(…|\.{2,})["»”)]?$/;
const PAUSE_S = 0.7;

/** Sentences of each transcript, in time order: split on final punctuation or a long pause. */
export function sentences(transcripts: Readonly<Record<string, Transcript>>): Sentence[] {
  const out: Sentence[] = [];
  for (const [source, t] of Object.entries(transcripts)) {
    let cur: Word[] = [];
    const flush = () => {
      if (cur.length === 0) return;
      const first = cur[0] as Word;
      const last = cur[cur.length - 1] as Word;
      out.push({
        id: out.length,
        source,
        start: first.start,
        end: last.end,
        text: cur.map((w) => w.text).join(" "),
        words: cur,
      });
      cur = [];
    };
    for (const [i, w] of t.words.entries()) {
      const next = t.words[i + 1];
      cur.push(w);
      if (TERMINAL.test(w.text) || !next || next.start - w.end > PAUSE_S) flush();
    }
    flush();
  }
  return out;
}

/** 0–10: how well a sentence opens a Short. */
export function hookScore(s: Sentence, language?: string): number {
  return openingStrength(
    s.text,
    s.words.map((w) => w.text),
    language,
  );
}

/** Openers of a conclusion: the line that lands. */
const CONCLUSIVE =
  /^(and )?(in the end|at the end of the day|that's (all|why|what)|so that's|finally|ultimately|bottom line|au final|à la fin|finalement|c'est (pour ça|ça)|voilà pourquoi|bref)\b/i;

/**
 * 0–10: how well a sentence ends a Short. 0 for a question (the next one is
 * coming), for talk about the recording, for an interjection (« Yeah. »).
 */
export function payoffScore(s: Sentence, language?: string): number {
  const text = s.text.trim();
  const words = s.words.length;
  if (/\?["»”)]?$/.test(text) || metaTalkIn(text, language) || words < 3) return 0;
  // Cut mid-thought (« and then of course »): no landing.
  if (!TERMINAL.test(text) || TRAILS.test(text)) return 1;
  let score = 5;
  if (/!["»”)]?$/.test(text)) score += 1;
  if (words >= 4 && words <= 16) score += 1;
  if (words > 25) score -= 2;
  if (CONCLUSIVE.test(text.replace(/^[«"“\s]+/, ""))) score += 2;
  if (
    openingStrength(
      text,
      s.words.map((w) => w.text),
      language,
    ) >= 6
  )
    score += 1;
  return Math.max(0, Math.min(10, score));
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/** Air kept before and after the speech of a selection, when the neighbours leave room. */
const LEAD_S = 0.25;
const TAIL_S = 0.35;
/** Distance kept from a neighbouring word that is not selected (half the gap if tighter). */
const GUARD_S = 0.04;

/**
 * Sentences as source ranges with a little air around speech; neighbours of one
 * source merge. With `all` (every sentence of the rushes), the air stops short of
 * the words that are not selected: in fast speech, a fixed 350 ms tail kept the
 * first syllable of the next sentence, clipped at the very end of the edit.
 */
export function toRanges(chosen: Sentence[], all: readonly Sentence[] = chosen): Range[] {
  const ranges: Range[] = [];
  for (const s of chosen) {
    let prevEnd = Number.NEGATIVE_INFINITY;
    let nextStart = Number.POSITIVE_INFINITY;
    for (const o of all) {
      if (o.source !== s.source || o === s || o.id === s.id) continue;
      if (o.end <= s.start + 1e-3) prevEnd = Math.max(prevEnd, o.end);
      if (o.start >= s.end - 1e-3) nextStart = Math.min(nextStart, o.start);
    }
    const start = Math.max(0, s.start - LEAD_S, prevEnd + Math.min(GUARD_S, (s.start - prevEnd) / 2));
    const end = Math.min(s.end + TAIL_S, nextStart - Math.min(GUARD_S, (nextStart - s.end) / 2));
    const last = ranges[ranges.length - 1];
    if (last && last.source === s.source && start - last.end < 1.5) last.end = Math.max(last.end, end);
    else ranges.push({ source: s.source, start, end });
  }
  return ranges;
}

const duration = (ss: Sentence[]) => ss.reduce((d, s) => d + (s.end - s.start), 0);

/** Offline planner: the best windows of consecutive sentences, never overlapping. */
export function heuristicShorts(all: readonly Sentence[], opts: ShortsOptions = {}): ShortPlan[] {
  const { count = 5, minS = 15, maxS = 60, language } = opts;
  const hook = all.map((s) => hookScore(s, language));
  const payoff = all.map((s) => payoffScore(s, language));
  const meta = all.map((s) => metaTalkIn(s.text, language) !== undefined);
  const candidates: { from: number; to: number; score: number; hook: number; mean: number }[] = [];
  for (let i = 0; i < all.length; i++) {
    for (let j = i; j < all.length; j++) {
      const span = all.slice(i, j + 1);
      if ((all[j] as Sentence).source !== (all[i] as Sentence).source) break;
      // Talk about the recording is never part of a Short.
      if (meta[j]) break;
      const d = duration(span);
      if (d > maxS) break;
      if (d < minS) continue;
      // A Short ends on its payoff, never on a question or an interjection.
      if ((payoff[j] as number) === 0) continue;
      const mean = span.reduce((m, _, k) => m + (hook[i + k] as number), 0) / span.length;
      const ends = TERMINAL.test((all[j] as Sentence).text) ? 1 : 0;
      candidates.push({
        from: i,
        to: j,
        hook: hook[i] as number,
        mean,
        score: 2 * (hook[i] as number) + mean + ends + 0.6 * (payoff[j] as number),
      });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const used = new Set<number>();
  const plans: ShortPlan[] = [];
  for (const c of candidates) {
    if (plans.length >= count) break;
    const ids = Array.from({ length: c.to - c.from + 1 }, (_, k) => c.from + k);
    if (ids.some((id) => used.has(id))) continue;
    for (const id of ids) used.add(id);
    const span = ids.map((id) => all[id] as Sentence);
    const first = span[0] as Sentence;
    plans.push({
      title: titleFrom(first.text, language),
      hook: first.text,
      sentenceIds: ids,
      ranges: toRanges(span, all),
      durationS: round1(duration(span)),
      scores: {
        hook: round1(c.hook),
        retention: round1(c.mean),
        clarity: round1(TERMINAL.test(span[span.length - 1]?.text ?? "") ? 8 : 5),
      },
      why: "heuristic: strongest opening line, complete sentences, dense in emphasis",
      planner: "heuristic",
    });
  }
  return plans;
}

/**
 * Cut-down to a target duration (a 60 s version of a 10 min video): the best
 * sentences until the target is reached, in their original order, except the
 * strongest hook, which opens the edit. Sentences that are mostly hesitation
 * or shorter than three words are never picked.
 */
export function heuristicCutdown(
  all: readonly Sentence[],
  targetS: number,
  opts: { language?: string } = {},
): ShortPlan {
  const scored = all
    .map((s) => ({ s, score: hookScore(s, opts.language) }))
    .filter(({ s }) => s.words.length >= 3 && !metaTalkIn(s.text, opts.language));
  const ranked = [...scored].sort((a, b) => b.score - a.score);
  const chosen: Sentence[] = [];
  let total = 0;
  for (const { s } of ranked) {
    const d = s.end - s.start;
    if (total + d > targetS) continue;
    chosen.push(s);
    total += d;
    if (total > targetS * 0.95) break;
  }
  const hook = ranked[0]?.s;
  const ordered = chosen.filter((s) => s !== hook).sort((a, b) => a.id - b.id);
  const span = hook && chosen.includes(hook) ? [hook, ...ordered] : ordered;
  const first = span[0];
  return {
    title: first ? titleFrom(first.text, opts.language) : "",
    hook: first?.text ?? "",
    sentenceIds: span.map((s) => s.id),
    ranges: toRanges(span, all),
    durationS: round1(duration(span)),
    scores: {
      hook: round1(first ? hookScore(first, opts.language) : 0),
      retention: round1(span.reduce((m, s) => m + hookScore(s, opts.language), 0) / Math.max(1, span.length)),
      clarity: 6,
    },
    why: `heuristic cut-down: the ${span.length} strongest sentences within ${targetS} s, strongest hook first`,
    planner: "heuristic",
  };
}

/** An amount of money: « $5 million », « 780 quelques dollars », « deux mille euros ». */
const MONEY =
  /[$€£]\s?\d|(\d|\b(cents?|mille|millions?|milliards?|hundred|thousand|billion))\s?([$€£]|((quelques|de|d') ?)?(dollars?|euros?|pounds?|bucks)\b)/i;

/** 0–10: how well a line teases a whole video when played first, out of context. */
export function teaserScore(s: Sentence, language?: string): number {
  const text = s.text.trim();
  const n = s.words.length;
  // A question asks for its answer (often the interviewer's), an unfinished line
  // or talk about the recording teases nothing.
  if (n < 4 || /\?["»”)]?$/.test(text) || !TERMINAL.test(text) || metaTalkIn(text, language)) return 0;
  const lex = lexicon(language);
  const emphasis = new Set(lex.emphasisWords.map((w) => w.toLowerCase()));
  const bare = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}'’-]/gu, "");
  const fillers = new Set(lex.fillerWords.map((w) => w.toLowerCase()));
  let score = 4;
  if (/!["»”)]?$/.test(text)) score += 2;
  if (s.words.some((w) => emphasis.has(bare(w.text)))) score += 1.5;
  if (
    saysNumber(
      s.words.map((w) => w.text),
      language,
    )
  )
    score += 1;
  // What it cost, what it earned: nothing makes one want to know more.
  if (MONEY.test(text)) score += 2;
  if (n >= 5 && n <= 16) score += 1.5;
  if (n > 22) score -= 2;
  // A line that starts by pointing back (« And that's why… », « So this is… ») needs no context
  // only when it is the payoff: kept, but behind self-contained statements.
  if (/^(and|but|so|because|et|mais|donc|parce)\b/i.test(text)) score -= 1;
  // A relative clause has lost what it is about (« qui était une polyvalente »).
  if (/^(qui|que|dont|où|which|who|whose)\b/i.test(text)) score -= 2;
  score -= 4 * (s.words.filter((w) => fillers.has(bare(w.text))).length / n);
  return Math.max(0, Math.min(10, score));
}

/**
 * The cold-open line of a long edit: the best teaser of at least `minScore`, of
 * `durationS` seconds, taken after `skipS` and after the first 15 % of its source
 * (a line from the first seconds is already the opening). Ties go to the shorter.
 */
export function coldOpenPick(
  all: readonly Sentence[],
  opts: { language?: string; durationS: readonly [number, number]; skipS: number; minScore?: number },
): Sentence | undefined {
  const minScore = opts.minScore ?? 7;
  const sourceEnd = new Map<string, number>();
  for (const s of all) sourceEnd.set(s.source, Math.max(sourceEnd.get(s.source) ?? 0, s.end));
  let best: { s: Sentence; score: number } | undefined;
  for (const s of all) {
    const d = s.end - s.start;
    if (d < opts.durationS[0] || d > opts.durationS[1]) continue;
    if (s.start < Math.max(opts.skipS, 0.15 * (sourceEnd.get(s.source) ?? 0))) continue;
    const score = teaserScore(s, opts.language);
    if (score < minScore) continue;
    if (!best || score > best.score || (score === best.score && d < best.s.end - best.s.start))
      best = { s, score };
  }
  return best?.s;
}

/**
 * A title from the opening sentence: its first clause when that clause is 3–10
 * words long, otherwise its first 8 words without the function words they may
 * end on (« … on a toujours un » → « … on a toujours »).
 */
export function titleFrom(text: string, language?: string): string {
  const clean = text.replace(/[«»"“”]/g, "").trim();
  const clause = clean.split(/[,;:—–]|\.\.\.|…/)[0]?.trim() ?? "";
  const clauseWords = clause.split(/\s+/).filter(Boolean);
  if (clauseWords.length >= 3 && clauseWords.length <= 10) return clause.replace(/[.!?]+$/, "");
  const stop = new Set(lexicon(language).stopWords.map((w) => w.toLowerCase()));
  const words = clean.split(/\s+/).slice(0, 8);
  const bare = (w: string) => w.toLowerCase().replace(/[^\p{L}'’-]/gu, "");
  while (words.length > 3 && stop.has(bare(words[words.length - 1] ?? ""))) words.pop();
  return words.join(" ").replace(/[,;:.…!?]+$/, "");
}

/** Builds a plan from sentence ids chosen elsewhere (Claude), keeping only valid, in-range ids. */
export function planFromIds(
  all: readonly Sentence[],
  pick: { title: string; hook: string; sentence_ids: number[]; why: string; scores: ShortPlan["scores"] },
  opts: ShortsOptions = {},
): ShortPlan | undefined {
  const ids = [...new Set(pick.sentence_ids)].filter(
    (id) => Number.isInteger(id) && id >= 0 && id < all.length,
  );
  if (ids.length === 0) return undefined;
  const span = ids.map((id) => all[id] as Sentence);
  const d = duration(span);
  if (d > (opts.maxS ?? 60) * 1.25) return undefined;
  return {
    title: pick.title,
    hook: pick.hook,
    sentenceIds: ids,
    ranges: toRanges(span, all),
    durationS: round1(d),
    scores: pick.scores,
    why: pick.why,
    planner: "claude",
  };
}

/** Talk around a breakdown of the recording, cut with it (« louder », « testing », « hang tight »). */
const TROUBLE =
  /\b(testing|one,? two,? three|audible|louder|volume|mic|microphone|equipment|hang tight|keep talking|hold on|perfect now|that's better|connection|frozen|echo|lag|un,? deux,? trois|micro|on t'entend|on vous entend|connexion|coupé|plus fort)\b/i;
/** Small talk that opens an interview: greetings, thanks, « how are you ». */
const SMALL_TALK =
  /\b(hi|hey|hello|good (morning|afternoon|evening)|thanks?|thank you|appreciate|how are you|doing (great|good|well|fine)|nice to (meet|see)|bonjour|salut|coucou|merci|ça va|comment (vas-tu|allez-vous))\b/i;

/** What a speaker says to start a sentence over. */
const RESTART: readonly (readonly string[])[] = [
  ["i", "mean"],
  ["je", "veux", "dire"],
  ["enfin", "je"],
];

/**
 * The abandoned start of an opening line: « After all of this time, I mean, you've had
 * this nine-year wait. » opens on « you've had this nine-year wait ». Only near the
 * start of the line, set off by commas, when a whole clause follows.
 */
export function restartIn(
  s: Sentence | undefined,
  language?: string,
): { start: number; end: number; text: string } | undefined {
  if (!s) return undefined;
  const bare = (k: number) => (s.words[k]?.text ?? "").toLowerCase().replace(/[^\p{L}'’]/gu, "");
  for (let i = 2; i < Math.min(9, s.words.length); i++) {
    const seq = RESTART.find((r) => r.every((w, k) => bare(i + k) === w));
    if (!seq) continue;
    const from = i + seq.length;
    const rest = s.words.slice(from);
    if (!/,$/.test(s.words[i - 1]?.text ?? "") || !/,$/.test(s.words[from - 1]?.text ?? "")) return undefined;
    const whole = { ...s, words: rest, text: rest.map((w) => w.text).join(" ") };
    // The line must hold without its start: long enough, and no weaker as an opening.
    if (rest.length < 5 || hookScore(whole, language) < hookScore(s, language)) return undefined;
    const last = s.words[from - 1] as Word;
    const next = rest[0] as Word;
    return {
      start: s.start,
      end: next.start - Math.min(LEAD_S, Math.max(0, (next.start - last.end) / 2)),
      text: s.words
        .slice(0, from)
        .map((w) => w.text)
        .join(" "),
    };
  }
  return undefined;
}

export interface CleanupCut {
  source: string;
  start: number;
  end: number;
  reason: "opening" | "false-start" | "meta-talk" | "ending";
  /** The first words cut, for the log. */
  text: string;
}

export interface CleanupOptions {
  language?: string;
  /** The opening line is looked for within this many seconds (and the first 20 % of the source). */
  openingS?: number;
  /** Talk about the recording this close together is one breakdown. */
  breakdownGapS?: number;
  /** The ending may move back this far to land on a conclusion. */
  endingS?: number;
}

/**
 * Clean-up of a full edit, before the cut pass: the sentences to drop, as cuts of
 * the source, and the passages kept (`trim` ranges, in order).
 *
 * - **Breakdowns**: sentences that talk about the recording (`metaTalkIn`) less
 *   than `breakdownGapS` apart are one breakdown; it is cut whole, with the talk
 *   around it (« louder », « testing », « that's perfect now », short replies).
 * - **Opening**: in the first `openingS` (and 20 %) of the first source, the edit
 *   starts on the first line that hooks (≥ 6/10) and is not small talk; without
 *   one, only the leading small talk goes.
 * - **Ending**: when the last line kept lands poorly and a line that concludes
 *   (payoff ≥ 7, two points better) was said in the last `endingS`, the edit ends on it.
 *   A last line left unfinished (the host's next question, cut) goes: any whole line will do.
 *
 * `undefined` when there is nothing to cut.
 */
export function cleanupRanges(
  whole: readonly Range[],
  all: readonly Sentence[],
  opts: CleanupOptions = {},
): { ranges: Range[]; cuts: CleanupCut[] } | undefined {
  const { language } = opts;
  const gapS = opts.breakdownGapS ?? 20;
  const inside = (s: Sentence) =>
    whole.some((r) => r.source === s.source && s.start >= r.start - 0.05 && s.end <= r.end + 0.05);
  const cuts: CleanupCut[] = [];
  const sources = [...new Set(whole.map((r) => r.source))];
  for (const [k, source] of sources.entries()) {
    const ss = all.filter((s) => s.source === source && inside(s)).sort((a, b) => a.start - b.start);
    if (ss.length === 0) continue;
    const reason = new Map<number, CleanupCut["reason"]>();
    const short = (s: Sentence) => s.words.length < 4;
    // Breakdowns of the recording.
    const meta = ss.map((s, i) => (metaTalkIn(s.text, language) ? i : -1)).filter((i) => i >= 0);
    for (let m = 0; m < meta.length; ) {
      let a = meta[m] as number;
      let b = a;
      while (
        m + 1 < meta.length &&
        (ss[meta[m + 1] as number] as Sentence).start - (ss[b] as Sentence).end <= gapS
      ) {
        b = meta[++m] as number;
      }
      m++;
      const near = (i: number, j: number) =>
        Math.abs((ss[i] as Sentence).start - (ss[j] as Sentence).end) <= 5;
      while (
        b + 1 < ss.length &&
        near(b + 1, b) &&
        (TROUBLE.test((ss[b + 1] as Sentence).text) || short(ss[b + 1] as Sentence))
      )
        b++;
      while (
        a > 0 &&
        near(a, a - 1) &&
        (TROUBLE.test((ss[a - 1] as Sentence).text) || short(ss[a - 1] as Sentence))
      )
        a--;
      for (let i = a; i <= b; i++) reason.set(i, "meta-talk");
    }
    // Ending: on the last line that concludes, when only weaker talk follows it.
    const kept = ss.map((_, i) => i).filter((i) => !reason.has(i));
    const lastI = kept.at(-1);
    if (lastI !== undefined && k === sources.length - 1) {
      const last = ss[lastI] as Sentence;
      const lastScore = payoffScore(last, language);
      const landing = kept
        .filter((i) => i !== lastI && (ss[i] as Sentence).end >= last.end - (opts.endingS ?? 30))
        .reverse()
        .find((i) => {
          const p = payoffScore(ss[i] as Sentence, language);
          return p >= (lastScore <= 1 ? 5 : 7) && p >= lastScore + 2;
        });
      if (landing !== undefined) for (const i of kept) if (i > landing) reason.set(i, "ending");
    }
    let falseStart: { start: number; end: number; text: string } | undefined;
    // Opening: skip the small talk up to the first line that hooks (first source only).
    if (k === 0) {
      const first = ss[0] as Sentence;
      const until =
        first.start + Math.min(opts.openingS ?? 60, 0.2 * ((ss.at(-1) as Sentence).end - first.start));
      const smallTalk = (s: Sentence) =>
        short(s) || SMALL_TALK.test(s.text) || metaTalkIn(s.text, language) !== undefined;
      const open = ss.findIndex(
        (s, i) => !reason.has(i) && s.start <= until && !smallTalk(s) && hookScore(s, language) >= 6,
      );
      let skip = open > 0 ? open : 0;
      if (open < 0) while (skip < ss.length && smallTalk(ss[skip] as Sentence)) skip++;
      for (let i = 0; i < skip; i++) if (!reason.has(i)) reason.set(i, "opening");
      falseStart = restartIn(ss[skip], language);
    }
    if (falseStart)
      cuts.push({
        source,
        start: falseStart.start - 0.001,
        end: falseStart.end,
        reason: "false-start",
        text: falseStart.text.slice(0, 60),
      });
    // Groups of dropped sentences → cuts of the source, the air around kept speech preserved.
    for (let i = 0; i < ss.length; i++) {
      const why = reason.get(i);
      if (!why) continue;
      let j = i;
      while (j + 1 < ss.length && reason.get(j + 1) === why) j++;
      const prev = ss[i - 1];
      const next = ss[j + 1];
      const a = ss[i] as Sentence;
      const b = ss[j] as Sentence;
      cuts.push({
        source,
        start: prev ? prev.end + Math.min(TAIL_S, (a.start - prev.end) / 2) : Number.NEGATIVE_INFINITY,
        end: next ? next.start - Math.min(LEAD_S, (next.start - b.end) / 2) : Number.POSITIVE_INFINITY,
        reason: why,
        text: a.text.slice(0, 60),
      });
      i = j;
    }
  }
  if (cuts.length === 0) return undefined;
  const ranges: Range[] = [];
  for (const r of whole) {
    let pieces: [number, number][] = [[r.start, r.end]];
    for (const c of cuts.filter((x) => x.source === r.source))
      pieces = pieces.flatMap(([a, b]) =>
        c.end <= a || c.start >= b
          ? [[a, b] as [number, number]]
          : (
              [
                [a, Math.max(a, c.start)],
                [Math.min(b, c.end), b],
              ] as [number, number][]
            ).filter(([x, y]) => y - x > 0.3),
      );
    for (const [start, end] of pieces) ranges.push({ source: r.source, start, end, role: "trim" });
  }
  return { ranges, cuts };
}

/** Id of the cold-open clip; the cut pass keeps it as the prefix of its pieces. */
export const COLD_OPEN_ID = "cold-open";

/**
 * The EDL with its main track replaced by the selected ranges, in order. Each range
 * becomes one clip; the cut pass then removes silences and hesitations inside it.
 */
export function applySelection(edl: Edl, ranges: readonly Range[]): Edl {
  const fps = edl.output.fps;
  const main = edl.video[0];
  if (!main || ranges.length === 0) return edl;
  let at = 0;
  const clips = ranges.map((r, i) => {
    const template = main.clips.find((c) => c.source === r.source) ?? main.clips[0];
    if (!template) throw new Error(`selection: no clip of source « ${r.source} » on the main track`);
    const durationS = edl.sources[r.source]?.durationS ?? r.end;
    const clip = {
      ...template,
      id:
        r.role === "cold-open"
          ? COLD_OPEN_ID
          : `${r.role === "trim" ? "t" : "s"}${String(i + 1).padStart(2, "0")}`,
      source: r.source,
      in: Math.max(0, Math.round(r.start * 1000) / 1000),
      out: Math.min(durationS, Math.round(r.end * 1000) / 1000),
      at,
      why:
        r.role === "cold-open"
          ? { kind: "cold-open", note: "teaser line, heard again in its place" }
          : r.role === "trim"
            ? { kind: "cleanup", note: `passage ${i + 1}/${ranges.length} kept by the clean-up` }
            : { kind: "selection", note: `editorial selection ${i + 1}/${ranges.length}` },
    };
    at += Math.round((clip.out - clip.in) * fps);
    return clip;
  });
  return { ...edl, video: [{ ...main, clips }, ...edl.video.slice(1)] };
}

export { type ClaudeLike, claudeShorts, hasAnthropicCredentials, MODEL } from "./claude";
export {
  type KeywordCandidate,
  keywordCandidates,
  type TopicWord,
  topicWords,
  usableWord,
  vocatives,
} from "./keywords";
export { claudeMotion } from "./motion-director";
