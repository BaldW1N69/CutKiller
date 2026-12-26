/**
 * « A vs B »: where the speaker sets two things against each other. Read from the
 * transcript words (punctuation included), in time order:
 *
 * - « not X, but Y », « isn't X. It's Y », « pas X, mais Y », « ce n'est pas X, c'est Y »:
 *   the speaker settles on Y (winner: right);
 * - « X instead of Y », « X rather than Y », « X au lieu de Y », « X plutôt que Y »:
 *   the speaker settles on X (winner: left);
 * - « X vs Y », « X versus Y »: two sides, no winner.
 *
 * Each side is a short noun phrase (1 to 3 words, at least one that is not a
 * function word): a long clause after « not » is a sentence, not a side.
 */
import { type Edl, lexicon, type PassContext } from "@cutkiller/core";

export interface SpokenWord {
  /** Transcript text, punctuation included. */
  text: string;
  fromFrame: number;
  toFrame: number;
}

export type CaptionWord = Edl["captions"][number]["words"][number];

/**
 * The transcript words behind the captions: captions are styled for display (no
 * punctuation, capitals), so what was said is read back from the transcript when
 * the caption says where from.
 */
export function spokenWords(
  words: readonly CaptionWord[],
  ctx: PassContext,
): (SpokenWord & { prob?: number })[] {
  return words.map((w) => {
    const t =
      w.source !== undefined && w.wordId !== undefined
        ? ctx.analysis.transcripts?.[w.source]?.words[w.wordId]
        : undefined;
    return {
      text: t?.text ?? w.text,
      fromFrame: w.fromFrame,
      toFrame: w.toFrame,
      ...(t?.prob !== undefined ? { prob: t.prob } : {}),
    };
  });
}

export interface Opposition {
  left: string;
  right: string;
  winner?: "left" | "right";
  /** First frame of the first side, first frame of the second, frame after the second. */
  leftFrame: number;
  rightFrame: number;
  endFrame: number;
}

interface Grammar {
  /** Words that negate the first side (« not », « n'est pas » ends on « pas »). */
  negations: ReadonlySet<string>;
  /** Words that bring the side the speaker settles on, after a negation (multi-word allowed). */
  turns: readonly string[][];
  /** « X <word(s)> Y » where the speaker keeps X. */
  insteadOf: readonly string[][];
  /** Skipped at the start of a side (articles, softeners). */
  lead: ReadonlySet<string>;
}

/** « avoir », before « pas de ». */
const HAVE = /^(n')?(ai|as|a|avons|avez|ont|avais|avait|avions|aviez|avaient|aura|auront)$/;
const VERSUS = new Set(["vs", "vs.", "versus"]);
const ADDITIVE = new Set(["only", "seulement", "que"]);

const GRAMMARS: Record<string, Grammar> = {
  en: {
    negations: new Set(["not", "isn't", "aren't", "wasn't", "weren't", "ain't"]),
    turns: [
      ["but"],
      ["it's"],
      ["they're"],
      ["it", "is"],
      ["they", "are"],
      ["it", "was"],
      ["they", "were"],
      ["that's"],
      ["we're"],
      ["you're"],
      ["i'm"],
    ],
    insteadOf: [
      ["instead", "of"],
      ["rather", "than"],
    ],
    lead: new Set([
      "a",
      "an",
      "the",
      "just",
      "really",
      "necessarily",
      "even",
      "only",
      "like",
      "some",
      "actually",
      "more",
      "simply",
      "about",
      "also",
    ]),
  },
  fr: {
    negations: new Set(["pas"]),
    turns: [["mais"], ["c'est"], ["ce", "sont"], ["c'était"], ["ça", "c'est"], ["plutôt"]],
    insteadOf: [
      ["au", "lieu", "de"],
      ["au", "lieu", "d'"],
      ["plutôt", "que"],
    ],
    lead: new Set([
      "un",
      "une",
      "des",
      "le",
      "la",
      "les",
      "l'",
      "de",
      "du",
      "d'",
      "juste",
      "vraiment",
      "forcément",
      "même",
      "seulement",
      "simplement",
      "plutôt",
      "aussi",
    ]),
  },
};

const norm = (t: string) =>
  t
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[^\p{L}\p{N}'.-]+/gu, "")
    .replace(/^'+|'+$/g, "");
const bare = (t: string) => norm(t).replace(/\.+$/, "");
const ends = (t: string) => /[.!?…,;:—–]["»”)]?$/.test(t.trim());

const MAX_SIDE_WORDS = 3;
const MAX_CHARS = 32;
/** A pair whose second side comes later than this after the first is two thoughts, not one. */
const MAX_GAP_S = 2.5;

/** Opposed pairs in the words, in time order, never overlapping. */
export function oppositions(
  words: readonly SpokenWord[],
  language: string | undefined,
  fps: number,
): Opposition[] {
  const g = GRAMMARS[(language ?? "").slice(0, 2).toLowerCase()];
  if (!g) return [];
  const stop = new Set(lexicon(language).stopWords.map((w) => w.toLowerCase()));
  const toks = words.map((w) => ({ ...w, b: bare(w.text) }));
  const matchAt = (i: number, seq: readonly string[]) => seq.every((s, k) => toks[i + k]?.b === s);
  const turnAt = (i: number) => g.turns.find((t) => matchAt(i, t))?.length ?? 0;
  const insteadAt = (i: number) => g.insteadOf.find((t) => matchAt(i, t))?.length ?? 0;
  const isBoundary = (i: number) =>
    VERSUS.has(toks[i]?.b ?? "") || g.negations.has(toks[i]?.b ?? "") || turnAt(i) > 0 || insteadAt(i) > 0;

  /** A side read forward from `i`: up to 3 words, stopping on punctuation or a structure word. */
  const capital = (k: number) => /^[«"“(]?\p{Lu}/u.test(toks[k]?.text ?? "");
  /**
   * A side read forward from `i`: up to 3 words, stopping on punctuation or a structure
   * word, without its trailing function words (« lo-fi for my » → « lo-fi »); a name
   * (capitalised words) stops where the name stops (« Android today » → « Android »).
   */
  const forward = (i: number): { from: number; to: number } | undefined => {
    let a = i;
    while (a < toks.length && g.lead.has(toks[a]?.b ?? "")) a++;
    let b = a;
    const name = capital(a);
    while (b < toks.length && b - a < MAX_SIDE_WORDS) {
      if (b > a && (isBoundary(b) || (name && !capital(b)))) break;
      b++;
      if (ends(toks[b - 1]?.text ?? "")) break;
    }
    while (b > a && stop.has(toks[b - 1]?.b ?? "")) b--;
    return side(a, b);
  };
  /**
   * A side read backward from `i` (exclusive): the word just before, or the name
   * (up to 3 capitalised words) that ends there (« use jazz instead of » → « jazz »).
   */
  const backward = (i: number): { from: number; to: number } | undefined => {
    let a = i - 1;
    if (a < 0 || isBoundary(a)) return undefined;
    while (a > 0 && i - a < MAX_SIDE_WORDS && capital(a) && capital(a - 1) && !ends(toks[a - 1]?.text ?? ""))
      a--;
    return side(a, i);
  };
  const side = (a: number, b: number) => {
    if (b <= a) return undefined;
    const ws = toks.slice(a, b);
    // At least one word that carries meaning, and never ending on a function word.
    if (ws.some((w) => w.b.length === 0)) return undefined;
    if (!ws.some((w) => !stop.has(w.b) && !g.lead.has(w.b)) || stop.has(ws[ws.length - 1]?.b ?? ""))
      return undefined;
    return { from: a, to: b };
  };
  const label = (s: { from: number; to: number }) =>
    toks
      .slice(s.from, s.to)
      .map((w) => w.b)
      .join(" ");

  const out: Opposition[] = [];
  let after = 0;
  const push = (
    l: { from: number; to: number },
    r: { from: number; to: number },
    winner?: "left" | "right",
  ) => {
    const left = label(l);
    const right = label(r);
    if (left === right || left.length > MAX_CHARS || right.length > MAX_CHARS) return false;
    const leftFrame = toks[l.from]?.fromFrame ?? 0;
    const rightFrame = toks[r.from]?.fromFrame ?? 0;
    if (rightFrame - leftFrame > MAX_GAP_S * fps) return false;
    out.push({
      left,
      right,
      ...(winner ? { winner } : {}),
      leftFrame,
      rightFrame,
      endFrame: toks[r.to - 1]?.toFrame ?? rightFrame + 1,
    });
    after = r.to;
    return true;
  };

  for (let i = 0; i < toks.length; i++) {
    if (i < after) continue;
    const b = toks[i]?.b ?? "";
    if (VERSUS.has(b)) {
      const l = backward(i);
      const r = forward(i + 1);
      if (l && r && push(l, r)) continue;
    }
    const io = insteadAt(i);
    if (io > 0 && i > 0) {
      const l = backward(i);
      const r = forward(i + io);
      if (l && r && push(l, r, "left")) continue;
    }
    // « not only X but also Y » adds, it does not oppose.
    // « ils n'ont pas de connexion. C'est coupé »: what is missing, then what follows from it.
    const lacks = /^(de$|d')/.test(toks[i + 1]?.b ?? "") && HAVE.test(toks[i - 1]?.b ?? "");
    if (g.negations.has(b) && !ADDITIVE.has(toks[i + 1]?.b ?? "") && !lacks) {
      const l = forward(i + 1);
      if (!l) continue;
      // The turn comes right after the first side (« not cars, but boats », « not cars. They're boats »).
      const t = turnAt(l.to);
      if (t === 0) continue;
      const r = forward(l.to + t);
      if (r && push(l, r, "right")) i = l.to + t;
    }
  }
  return out;
}
