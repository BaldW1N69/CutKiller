/**
 * Keywords worth a picture: what the viewer could see (« shuttle », « space
 * station », « Hurley »), not how the speaker feels (« really », « think »).
 * No part-of-speech tagger: stop words, fillers and intensifiers out, adverbs and
 * gerunds out, then proper nouns, two-word names and long rare words first.
 */
import { lexicon } from "@cutkiller/core";

export interface KeywordCandidate {
  /** Lower case, one or two words. */
  term: string;
  /** As first said (case kept), for the search query. */
  display: string;
  score: number;
  /** Index of the word where it is first said. */
  firstIndex: number;
}

/** Common words that name no picture (English and French). */
const ABSTRACT = new Set(
  `thing things something anything everything nothing people person time times way ways lot lots kind sort
  part point fact reason idea question answer moment year years day days today week month minute minutes
  second seconds hour hours first last next back again still also always never maybe really actually
  think thought know knew feel felt want wanted said says saying tell told talk talking look looking
  make made take took come came goes going gone give gave work working being doing getting having
  great good better best pretty little big huge whole different important same other another every
  start started end ended matter matters folks agree thinks thumbs name names stuff guys
  beyond both before after during while since because enough lucky cool nice fine okay
  course sure certainly obviously probably basically literally especially exactly definitely
  chose choses truc trucs gens personne fois temps moment année années jour jours aujourd'hui semaine
  question réponse raison idée façon manière vraiment toujours jamais peut-être aussi encore déjà
  pense pensé sais savoir veux voulu dire dit parler regarder faire fait prendre venir aller donner
  grand grande petit petite bien mieux meilleur autre autres même chaque`.split(/\s+/),
);

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

const SENTENCE_END = /[.!?…]["»”)]?$/;

/**
 * Ranked candidates from the words of an edit, in the order they are said for
 * equal scores. `max` caps the list.
 */
export function keywordCandidates(
  words: readonly { text: string }[],
  language?: string,
  max = 12,
): KeywordCandidate[] {
  const lex = lexicon(language);
  const blocked = new Set(
    [...lex.stopWords, ...lex.fillerWords, ...lex.emphasisWords, ...lex.contextualFillers].map((w) =>
      w.toLowerCase(),
    ),
  );
  const usable = (w: string) =>
    w.length >= 4 &&
    /^\p{L}[\p{L}'-]*$/u.test(w) &&
    !blocked.has(w) &&
    !ABSTRACT.has(w) &&
    !/ly$/.test(w) &&
    // « ten-year-old », « 3-day »: an age or a length, not a thing to show.
    !/^(\d|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b-/.test(w) &&
    !w.includes("'");
  const found = new Map<string, KeywordCandidate>();
  const add = (term: string, display: string, score: number, index: number) => {
    const c = found.get(term);
    if (c) c.score += 0.75;
    else found.set(term, { term, display, score, firstIndex: index });
  };
  words.forEach((w, i) => {
    const t = norm(w.text);
    if (!usable(t)) return;
    const raw = w.text.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
    const sentenceStart = i === 0 || SENTENCE_END.test(words[i - 1]?.text ?? "");
    const proper = !sentenceStart && /^\p{Lu}/u.test(raw) && raw !== raw.toUpperCase();
    // A gerund or a past participle is an action, rarely a picture, unless it is a name.
    if (!proper && /(ing|ed|ait|aient|ant)$/.test(t)) return;
    const score = 1 + (t.length >= 7 ? 1 : 0) + (proper ? 2.5 : 0);
    const next = words[i + 1];
    const t2 = next ? norm(next.text) : "";
    if (next && t2 !== t && !SENTENCE_END.test(w.text) && usable(t2) && !/(ing|ly|ed)$/.test(t2)) {
      const raw2 = next.text.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
      add(`${t} ${t2}`, `${raw} ${raw2}`, score + 2, i);
    }
    add(t, raw, score, i);
  });
  // A word inside a kept two-word term is that term, not a second picture.
  const all = [...found.values()];
  const pairs = all.filter((c) => c.term.includes(" ") && c.score >= 3);
  const out = all.filter((c) =>
    c.term.includes(" ") ? c.score >= 3 : !pairs.some((p) => p.term.split(" ").includes(c.term)),
  );
  return out.sort((a, b) => b.score - a.score || a.firstIndex - b.firstIndex).slice(0, max);
}
