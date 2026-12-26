/**
 * The phrases worth a full screen of animated typography. A title must say something
 * on its own: a duration (« eight and a half years ago »), a date (« July of 2011 »),
 * or a short, complete statement with a strong word in it (« it's hard to believe »).
 * Never a lone word, never a scrap of a sentence: a title that adds nothing is worse
 * than the speaker's face.
 */
import { exactNumberInWords, halfAfterUnit, lexicon, metaTalkIn } from "@cutkiller/core";
import type { SpokenWord } from "./versus";

export interface PhraseWord {
  text: string;
  fromFrame: number;
  count?: number;
}

export interface Phrase {
  words: PhraseWord[];
  /** Range of `words` that carries the meaning (the accent). */
  key: readonly [number, number];
  fromFrame: number;
  /** Frame after its last word. */
  endFrame: number;
  /** How much it says (≥ `MIN_SCORE`). */
  score: number;
  kind: "quantity" | "date" | "statement";
}

interface Grammar {
  /** Units of time and things counted. */
  units: ReadonlySet<string>;
  /** Units of time: they make a statement concrete without a figure (« a few short weeks »). */
  time: ReadonlySet<string>;
  /** Said before a quantity, kept with it (« less than », « il y a »). */
  before: readonly (readonly string[])[];
  /** Said after it, kept with it (« ago », « plus tard »). */
  after: readonly (readonly string[])[];
  /** Months and seasons. */
  months: ReadonlySet<string>;
  /** A clause starts at these words. */
  clause: ReadonlySet<string>;
  /** Subjects that open a clause inside another one. */
  subject: ReadonlySet<string>;
  /** Dropped at the start of a phrase. */
  lead: ReadonlySet<string>;
  /** Prepositions: a phrase that starts on one hangs from what came before. */
  prepositions: ReadonlySet<string>;
  /** Words that carry a feeling or a stake. */
  strong: ReadonlySet<string>;
  /** Words that fill a sentence and tell nothing on a screen (« we've both talked about this before »). */
  weak: ReadonlySet<string>;
}

const set = (words: string) => new Set(words.split(/\s+/).filter(Boolean));
const seqs = (...phrases: string[]) => phrases.map((p) => p.split(" "));

const GRAMMARS: Readonly<Record<string, Grammar>> = {
  en: {
    units: set(
      `year years month months week weeks day days hour hours minute minutes second seconds decade decades
       century centuries times people person percent dollars euros miles feet meters kilometers pounds kilos
       videos views subscribers customers countries companies employees`,
    ),
    time: set(
      "year years month months week weeks day days hour hours minutes decade decades century centuries",
    ),
    before: seqs(
      "less than",
      "more than",
      "nearly",
      "almost",
      "only",
      "over",
      "about",
      "around",
      "at least",
      "just",
      "the last",
      "the next",
      "the first",
      "the same",
    ),
    after: seqs("ago", "later", "away", "in a row", "straight", "old", "long"),
    months: set(
      `january february march april may june july august september october november december
       spring summer fall autumn winter`,
    ),
    clause: set("and but so because that which when where if while although though or as"),
    subject: set("i we you he she they it there that"),
    lead: set("and but so well oh yeah yes also then now because okay ok actually like or as that"),
    prepositions: set(
      "to with from of for by into onto in on at about than been being be is are was were has have had",
    ),
    weak: set(
      `both before after thing things something anything someone people folks guys way ways lot lots kind sort bit
       talk talked talking say said saying tell told look looked looking see seen seeing get gets getting got gotten
       go goes going gone come comes came coming make makes made making take takes took taken put puts do does did
       done doing give gave given start started starting try tried trying use used using want wanted think thought
       know known knew mean means guess feel felt work worked working help helped helping turn turned here there
       today tomorrow yesterday everybody everyone anybody many much more most other another same such own back
       still again around part parts able certainly probably maybe basically obviously essentially officially
       actually personally pretty very quite even little big good great nice sure`,
    ),
    strong: set(
      `dream dreams hard believe believed surreal excited exciting honor honour proud challenge challenging
       incredible incredibly unbelievable whirlwind innovative long fast faster slow huge scared afraid fear love
       loved hate hated died dead death alive lost lose win won failed fail failure broke broken impossible
       dangerous risk risky money free rich poor secret truth lie wrong mistake crazy insane perfect worst best
       biggest smallest last first never always nobody everything nothing lucky wholeheartedly cool amazing
       beautiful terrible brutal beyond matters alone together history new`,
    ),
  },
  fr: {
    units: set(
      `an ans année années mois semaine semaines jour jours heure heures minute minutes seconde secondes
       décennie décennies siècle siècles fois personnes personne pourcent euros dollars kilomètres mètres kilos
       vidéos vues abonnés clients pays entreprises employés`,
    ),
    time: set(
      "an ans année années mois semaine semaines jour jours heure heures minutes décennie décennies siècle siècles",
    ),
    before: seqs(
      "il y a",
      "moins de",
      "moins d'un",
      "moins d'une",
      "plus de",
      "plus d'un",
      "plus d'une",
      "près de",
      "presque",
      "environ",
      "à peine",
      "seulement",
      "au moins",
      "les mêmes",
      "les",
      "ces",
    ),
    after: seqs("plus tard", "plus tôt", "d'affilée", "de suite", "avant", "après"),
    months: set(
      `janvier février mars avril mai juin juillet août septembre octobre novembre décembre
       printemps été automne hiver`,
    ),
    clause: set("et mais donc parce car que qu' qui quand où si alors comme ou puis"),
    subject: set("je j on nous vous tu il elle ils elles c ça"),
    lead: set("et mais donc alors bon ben bah euh oui ouais ok puis après aussi car parce que voilà ou"),
    // A relative clause hangs from what came before, like a preposition (« qui était important »).
    prepositions: set(
      `à de du des avec pour par dans en sur sous chez vers sans qui dont que où si tandis lorsque
       quand comme pendant avant`,
    ),
    weak: set(
      `avant après chose choses truc trucs gens façon manière fois parler parlé dit dire voir vu regarder aller allé
       vais venir venu faire fait prendre pris mettre mis donner donné commencer commencé essayer essayé vouloir
       voulu demander demandé penser pensé savoir croire sentir travailler travaillé aider aidé ici aujourd'hui demain hier autre
       autres même mêmes encore autour partie capable sûrement probablement peut-être simplement vraiment
       personnellement très assez bien bon bonne petit petite grand grande plein tellement`,
    ),
    strong: set(
      `rêve rêves dur difficile croire incroyable fou folle dingue fier fière honneur défi long longue vite rapide
       énorme peur aime adore déteste mort morte vivant perdu perdre gagné gagner échec échoué cassé impossible
       dangereux risque risqué argent gratuit riche pauvre secret vérité mensonge faux erreur parfait pire meilleur
       meilleure dernier dernière premier première jamais toujours personne tout rien chance génial magnifique
       terrible brutal seul seule ensemble histoire nouveau nouvelle`,
    ),
  },
};

/** Whether a word is a unit of time or a thing counted (« clients », « years »). */
export const isCounted = (word: string, language: string | undefined): boolean =>
  GRAMMARS[(language ?? "").slice(0, 2).toLowerCase()]?.units.has(word) ?? false;

/** Whether a word is a month or a season. */
export const isMonth = (word: string, language: string | undefined): boolean =>
  GRAMMARS[(language ?? "").slice(0, 2).toLowerCase()]?.months.has(word) ?? false;

/** « 20-25 personnes »: a range counts as a figure… */
const RANGE = /^\d+-\d+$/;
/** …unless it hangs on what follows (« 10-15 minutes à dire "je m'ennuie" »). */
const HANGS = /^(à|de|d'.*|to|of)$/;
/** An amount of money: a stake by itself. */
const MONEY = /^([$€£]\d[\d.,]*|\d[\d.,]*[$€£])$/;
/** « à cinq heures » is a time of day, not a length. */
const CLOCK = /^(à|vers|dès|jusqu'à)$/;
/** « deux fois », « three times »: of what? The whole clause says it (« on l'a payé deux fois »). */
const TIMES = /^(fois|times?)$/;
/** What is said is still to come: « 10 minutes à dire | je m'ennuie » is not over. */
const SAYING = /^(dire|dis|dit|disait|disais|say|says|said|saying)$/;

/** What a noun has to follow. */
const DETERMINER =
  /^(the|a|an|my|your|our|their|le|la|les|un|une|l'|d'|ce|cet|cette|ces|mon|ma|mes|ton|ta|tes|son|sa|ses|notre|nos|votre|vos|leurs?)$/;
/** « pour que le capitaine soit au courant »: what follows is said for something else, and in a mood of its own. */
const PURPOSE = /^(pour|afin|avant|sans|bien|faut|fallait|faudrait|veux|veut|voulait|jusqu'à)$/;
/** An infinitive that a participle has to follow, whatever the pause. */
const AUXILIARY = /^d'(avoir|être)$/;

/** Longest phrase shown, in words and characters: more is a sentence to read, not a title. */
const MAX_WORDS = 10;
const MAX_CHARS = 54;
const MIN_CHARS = 9;
/** Pause that ends a phrase (s). */
const PAUSE_S = 0.4;
/** Under this, a phrase does not say enough. */
const MIN_SCORE = 2.3;

const norm = (t: string) =>
  t
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[^\p{L}\p{N}'%$€.,-]+/gu, "")
    .replace(/^[-'.,]+|[-'.,]+$/g, "");
const ends = (t: string) => /[.!?…,;:—–]["»”)]?$/.test(t.trim());
/** Shown as said, without the punctuation of the transcript. */
const shown = (t: string) =>
  t
    .replace(/[«»“”"]/g, "")
    .replace(/^[«"“(]+|[.,;:…—–"»”)]+$/g, "")
    .trim();
/** A quotation opened and not closed. */
const openQuote = (span: readonly SpokenWord[]) => {
  const text = span.map((t) => t.text).join(" ");
  const count = (re: RegExp) => text.match(re)?.length ?? 0;
  return count(/[«“]/g) > count(/[»”]/g) || count(/"/g) % 2 === 1;
};
const isYear = (w: string) => /^(19|20)\d\d$/.test(w);

interface Token extends SpokenWord {
  b: string;
  /** Probability given by the speech recognition (1 when unknown). */
  prob: number;
}

/** Phrases in the words, in time order; they may overlap (the caller picks). */
export function strongPhrases(
  words: readonly (SpokenWord & { prob?: number })[],
  language: string | undefined,
  fps: number,
): Phrase[] {
  const g = GRAMMARS[(language ?? "").slice(0, 2).toLowerCase()];
  if (!g) return [];
  const lex = lexicon(language);
  const stop = new Set(lex.stopWords.map((w) => w.toLowerCase()));
  const emphasis = new Set(lex.emphasisWords.map((w) => w.toLowerCase()));
  const fillers = [...lex.fillerWords, ...lex.contextualFillers.filter((f) => f.includes(" "))].map((f) =>
    f.toLowerCase().split(/\s+/),
  );
  const toks: Token[] = words.map((w) => ({ ...w, b: norm(w.text), prob: w.prob ?? 1 }));
  const texts = toks.map((t) => t.text);
  const at = (i: number, seq: readonly string[]) => seq.every((s, k) => toks[i + k]?.b === s);
  const fillerAt = (i: number) => fillers.find((f) => at(i, f))?.length ?? 0;

  // The words that go on with a number: « et » of « vingt et un » does not start a clause.
  const inNumber = new Set<number>();
  for (let i = 0; i < texts.length; i++) {
    const used = exactNumberInWords(texts, i, language)?.used ?? 1;
    for (let k = 1; k < used; k++) inNumber.add(i + k);
    i += used - 1;
  }

  // Clauses: between punctuation, pauses, fillers and joining words.
  const clauses: [number, number][] = [];
  let start = 0;
  const cut = (end: number, next: number) => {
    if (end > start) clauses.push([start, end]);
    start = next;
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i] as Token;
    const filler = fillerAt(i);
    if (filler > 0 || t.b === "") {
      cut(i, i + Math.max(1, filler));
      i += Math.max(1, filler) - 1;
      continue;
    }
    // « half » of « eight and a half » does not start a clause.
    if (i > start && g.clause.has(t.b) && !inNumber.has(i) && halfAfterUnit(texts, i, language) === 0)
      cut(i, i);
    const next = toks[i + 1];
    if (ends(t.text) || !next || next.fromFrame - t.toFrame > PAUSE_S * fps) cut(i + 1, i + 1);
  }

  // « we've », « it's », « c'est » are function words whatever they contract.
  const content = (t: Token) =>
    t.b.length > 2 &&
    !stop.has(t.b) &&
    !/^(i|you|he|she|it|we|they|that|there|what|who|here|c|j|qu|n|s|t|m)'/.test(t.b);
  const strong = (t: Token) => g.strong.has(t.b) || emphasis.has(t.b);
  /** Content that tells something on its own. */
  const telling = (t: Token) => strong(t) || (content(t) && !g.weak.has(t.b));
  const subjectAt = (i: number) => g.subject.has((toks[i] as Token).b.split("'")[0] ?? "");
  const out: Phrase[] = [];

  for (const [a0, b0] of clauses) {
    let a = a0;
    let b = b0;
    if (/^qu(e|'.*)$/.test(toks[a]?.b ?? "") && PURPOSE.test(toks[a - 1]?.b ?? "")) continue;
    while (a < b && g.lead.has((toks[a] as Token).b)) a++;
    // « the way they can be, » is whole; « one of the » before a pause is not, nor « chez nous d'avoir, ».
    const hung = ({ b: w, text }: Token) =>
      (AUXILIARY.test(w) && !/[.!?]/.test(text)) ||
      (!ends(text) && (g.prepositions.has(w) || DETERMINER.test(w)));
    while (b > a && hung(toks[b - 1] as Token)) b--;
    if (b <= a) continue;

    // What the clause counts or dates, if anything.
    let core: { from: number; to: number; kind: "quantity" | "date"; count?: PhraseWord } | undefined;
    for (let i = a; i < b && !core; i++) {
      const t = toks[i] as Token;
      if (g.months.has(t.b)) {
        const y = [1, 2].map((k) => i + k).find((k) => k < b && isYear((toks[k] as Token).b));
        if (y !== undefined) core = { from: i, to: y + 1, kind: "date" };
        continue;
      }
      // « nine-year » is a number and its unit in one word.
      if (RANGE.test(t.b)) {
        const unit = toks[i + 1]?.b ?? "";
        if (i + 1 < b && g.units.has(unit) && !HANGS.test(toks[i + 2]?.b ?? ""))
          core = { from: i, to: i + 2, kind: "quantity" };
        continue;
      }
      const [head = "", tail = ""] = t.b.split(/-(?=[^-]+$)/);
      const glued = tail !== "" && g.units.has(tail);
      const digits = /^\d+([.,]\d+)?$/.exec(glued ? head : t.b);
      const n = digits
        ? { value: Number(digits[0].replace(",", ".")), used: 1 }
        : glued
          ? exactNumberInWords([head], 0, language)
          : exactNumberInWords(texts, i, language);
      if (!n) continue;
      if (n.value === undefined) {
        // Not read for sure: nor is any part of it.
        i += n.used - 1;
        continue;
      }
      if (n.value <= 0) continue;
      const unitAt = glued ? i : i + n.used;
      const unit = glued ? tail : (toks[unitAt]?.b ?? "");
      if (unitAt >= b || !g.units.has(unit)) continue;
      if (/^heures?$/.test(unit) && CLOCK.test(toks[i - 1]?.b ?? "")) continue;
      const half = halfAfterUnit(texts, unitAt + 1, language);
      const value = n.value + (half > 0 ? 0.5 : 0);
      core = {
        from: i,
        to: unitAt + 1 + half,
        kind: "quantity",
        count: { text: String(value), fromFrame: t.fromFrame, count: value },
      };
    }

    const build = (from: number, to: number): { words: PhraseWord[]; key: [number, number] } => {
      const list: PhraseWord[] = [];
      let key: [number, number] | undefined;
      for (let i = from; i < to; i++) {
        const t = toks[i] as Token;
        if (core && i === core.from) {
          const k0 = list.length;
          if (core.count) {
            const glued = core.to - core.from === 1;
            list.push(core.count);
            const unitTok = glued ? undefined : toks.slice(core.from, core.to).find((x) => g.units.has(x.b));
            const unit = glued ? (t.b.split("-").pop() ?? "") : shown(unitTok?.text ?? "");
            const plural =
              (core.count.count ?? 0) >= 2 &&
              glued &&
              /^(year|month|week|day|hour|minute|decade)$/.test(unit);
            list.push({ text: `${unit}${plural ? "s" : ""}`, fromFrame: unitTok?.fromFrame ?? t.fromFrame });
          } else
            for (let k = core.from; k < core.to; k++)
              list.push({ text: shown((toks[k] as Token).text), fromFrame: (toks[k] as Token).fromFrame });
          key = [k0, list.length];
          i = core.to - 1;
          continue;
        }
        list.push({ text: shown(t.text), fromFrame: t.fromFrame });
      }
      if (!key) {
        // The strong word, with what qualifies it (« long road », « beyond excited »); else a unit of time.
        const rank = (i: number) => {
          const t = toks[from + i] as Token;
          return (strong(t) ? 3 : 0) + (g.time.has(t.b) ? 4 : 0) + (content(t) ? 1 : 0) + t.b.length / 100;
        };
        let k = 0;
        for (let i = 1; i < list.length; i++) if (rank(i) > rank(k)) k = i;
        let k1 = k + 1;
        let k0 = k;
        while (k1 < list.length && k1 - k0 < 3 && content(toks[from + k1] as Token)) k1++;
        while (k0 > 0 && k1 - k0 < 3 && content(toks[from + k0 - 1] as Token)) k0--;
        // « less than a month », « a few short weeks »: the unit with its measure.
        if (g.time.has((toks[from + k] as Token).b)) {
          k1 = k + 1;
          const article = k0 > 0 && /^(a|an|un|une)$/.test((toks[from + k0 - 1] as Token).b) ? 1 : 0;
          const s = g.before.find(
            (seq) => k0 - article - seq.length >= 0 && at(from + k0 - article - seq.length, seq),
          );
          k0 -= article + (s?.length ?? 0);
        }
        key = [k0, k1];
      }
      return { words: list, key };
    };

    const push = (from: number, end: number, kind: Phrase["kind"]) => {
      // Words quoted are kept whole: « dire "je m'ennuie, je t'aime" » is not « je m'ennuie ».
      let to = end;
      while (to < toks.length && openQuote(toks.slice(from, to))) to++;
      const span = toks.slice(from, to);
      const text = span.map((t) => shown(t.text)).join(" ");
      if (span.length < 2 || span.length > MAX_WORDS || text.length > MAX_CHARS || text.length < MIN_CHARS)
        return;
      // Set in big letters, a misheard word shows: only words the recognition is sure of.
      if (span.some((t) => t.prob < (content(t) ? 0.5 : 0.25))) return;
      if (metaTalkIn(text, language)) return;
      const full = from === a && to === b;
      const last = toks[to - 1] as Token;
      if (SAYING.test(last.b) && !ends(last.text)) return;
      // « 16-17 ans ? »: a figure the speaker is not sure of tells nothing.
      if (kind !== "statement" && /[?]["»”)]?$/.test(last.text.trim())) return;
      const contents = span.filter(telling).length;
      let score = kind === "quantity" ? 4 : kind === "date" ? 4 : 0;
      if (kind === "statement") {
        const s = span.filter(strong).length;
        const time = span.some((t) => g.time.has(t.b));
        // A word with weight, or three that tell something in one whole clause (« you're
        // looking to fly those sleek fighters »).
        const whole = full && contents >= 3 && !span.some((_, k) => k > 0 && subjectAt(from + k));
        if (s === 0 && !time && !whole) return;
        if (span.filter(content).length < 2) return;
        score += Math.min(2, s) * 1.5 + (time ? 2 : 0) + Math.min(3, contents) * 0.4;
        if (s === 0 && !time) score += 1.2;
        if (span.some((t) => MONEY.test(t.b))) score += 1.5;
        // « less than a month », « a few short weeks »: a measure, as good as a figure.
        const measured = (i: number) =>
          [1, 2].some((k) =>
            g.before.some((seq) => i - k - seq.length + 1 >= from && at(i - k - seq.length + 1, seq)),
          );
        if (span.some((t, k) => g.time.has(t.b) && measured(from + k))) score += 1.3;
      }
      if (/[.!?]["»”)]?$/.test(last.text.trim())) score += 0.5;
      if (/[?]["»”)]?$/.test(last.text.trim())) score -= 1.5;
      if (span.length >= 3 && span.length <= 7) score += 0.5;
      if (span.length > 8) score -= 0.5;
      const opening = (span[0] as Token).b;
      if (kind === "statement" && (g.prepositions.has(opening) || /^d'/.test(opening))) score -= 1.5;
      if (score < MIN_SCORE) return;
      const { words: list, key } = build(from, to);
      // « (c'est) qu'on quitte la maison »: the joining word goes, the clause stays.
      const first = list[0];
      if (first && language?.startsWith("fr")) first.text = first.text.replace(/^qu['’](?=\p{L})/iu, "");
      out.push({
        words: list.map((w) => ({ ...w, text: w.text.slice(0, 32) })).filter((w) => w.text !== ""),
        key,
        fromFrame: (span[0] as Token).fromFrame,
        endFrame: last.toFrame,
        score,
        kind,
      });
    };

    if (core) {
      const before = Math.max(
        0,
        ...g.before.map((s) =>
          core && core.from - s.length >= a && at(core.from - s.length, s) ? s.length : 0,
        ),
      );
      const after = Math.max(
        0,
        ...g.after.map((s) => (core && core.to + s.length <= b && at(core.to, s) ? s.length : 0)),
      );
      const times = TIMES.test((toks[core.to - 1] as Token).b);
      if (times && b - a > core.to - core.from) push(a, b - a > MAX_WORDS ? core.to : b, core.kind);
      else push(core.from - before, core.to + after, core.kind);
    } else {
      // « it's hard to believe | we've gotten to the point where… »: the main clause stands
      // alone, and the whole one too when it is finished.
      let inner: number | undefined;
      for (let i = a + 3; i < b - 1 && inner === undefined; i++)
        if (subjectAt(i) && content(toks[i - 1] as Token) && !SAYING.test((toks[i - 1] as Token).b))
          inner = i;
      if (inner !== undefined) push(a, inner, "statement");
      if (inner === undefined || ends((toks[b - 1] as Token).text)) push(a, b, "statement");
      // « it's a little surreal | based on everything that's going on in the world »: too long
      // for a title, but it opens on what matters.
      const s = toks.findIndex((t, i) => i > a && i < b && strong(t));
      if (b - a > MAX_WORDS && s > 0) {
        let to = s + 1;
        while (to < b && to - s < 3) {
          const next = toks[to + 1];
          const hangs =
            next !== undefined && g.prepositions.has(next.b) && /(ed|és?|ées?)$/.test((toks[to] as Token).b);
          if (hangs || !content(toks[to] as Token)) break;
          to++;
        }
        push(a, to, "statement");
      }
    }
  }
  return out.sort((x, y) => x.fromFrame - y.fromFrame);
}

export interface TitleLine {
  accent: boolean;
  words: PhraseWord[];
}

/**
 * The phrase broken into stacked lines: the accented words on lines of their own when
 * they are long enough to stand there, no line ending on an article or a preposition,
 * lines of similar length.
 */
export function titleLines(phrase: Phrase, language: string | undefined): TitleLine[] {
  const stop = new Set(lexicon(language).stopWords.map((w) => w.toLowerCase()));
  const subject = GRAMMARS[(language ?? "").slice(0, 2).toLowerCase()]?.subject;
  const { words, key } = phrase;
  const n = words.length;
  const [k0, k1] = key;
  // A figure or a year stands alone, as big as the frame allows: « about / 8.5 / years ago ».
  const figure = words.findIndex(
    (w) =>
      w.count !== undefined ||
      (phrase.kind === "date" && isYear(w.text)) ||
      (phrase.kind === "quantity" && RANGE.test(w.text)),
  );
  if (figure >= 0)
    return [words.slice(0, figure), words.slice(figure, figure + 1), words.slice(figure + 1)]
      .filter((l) => l.length > 0)
      .map((l) => ({ accent: l[0] === words[figure], words: l }));
  const width = (i: number, j: number) => words.slice(i, j).reduce((s, w) => s + w.text.length + 1, -1);
  const lineCost = (i: number, j: number): number => {
    const w = width(i, j);
    const inside = i >= k0 && j <= k1;
    const overlaps = i < k1 && j > k0;
    let c = Math.abs(w - 9) * 0.4;
    if (w > 16) c += (w - 16) * 1.5;
    if (w < 4) c += 3;
    if (overlaps && !inside) c += 3;
    // The accented words stay together unless too long for one line.
    if (inside && (i > k0 || j < k1) && width(k0, k1) <= 12) c += 5;
    if (j < n && stop.has(norm(words[j - 1]?.text ?? ""))) c += 1.5;
    // « à dire je | m'ennuie »: the subject goes with its verb.
    if (j < n && subject?.has(norm(words[j - 1]?.text ?? ""))) c += 2.5;
    return c + 1.2;
  };
  const best: { cost: number; from: number; lines: number }[] = [{ cost: 0, from: 0, lines: 0 }];
  for (let j = 1; j <= n; j++) {
    let b = { cost: Number.POSITIVE_INFINITY, from: 0, lines: 0 };
    for (let i = Math.max(0, j - 8); i < j; i++) {
      const p = best[i] as (typeof best)[number];
      if (p.lines >= 5) continue;
      const cost = p.cost + lineCost(i, j);
      if (cost < b.cost) b = { cost, from: i, lines: p.lines + 1 };
    }
    best.push(b);
  }
  const lines: TitleLine[] = [];
  for (let j = n; j > 0; j = (best[j] as (typeof best)[number]).from) {
    const i = (best[j] as (typeof best)[number]).from;
    lines.unshift({ accent: false, words: words.slice(i, j) });
  }
  // One accent: the lines the key words are on (all of them when it runs over two).
  let i = 0;
  for (const l of lines) {
    const j = i + l.words.length;
    const inKey = Math.min(j, k1) - Math.max(i, k0);
    l.accent = inKey > 0 && inKey >= l.words.length / 2;
    i = j;
  }
  if (!lines.some((l) => l.accent)) {
    let i2 = 0;
    for (const l of lines) {
      l.accent ||= i2 <= k0 && k0 < i2 + l.words.length;
      i2 += l.words.length;
    }
  }
  if (lines.length > 1 && lines.every((l) => l.accent)) (lines[0] as TitleLine).accent = false;
  return lines;
}
