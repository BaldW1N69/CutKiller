import type { Caption, PassContext, StyleProfile } from "@cutkiller/core";
import { emphasisScores } from "@cutkiller/motion";
import { punctuationAfter } from "./style";

/** Least emphasis (z-score, see `emphasisScores`) of a word written in the second voice. */
const LEAST = 0.2;
/** Two of them are at least this far apart (s): everywhere, they would stress nothing. */
const APART_S = 1.6;
/** A long sentence has one of them for each stretch of this length (s). */
const EACH_S = 3.5;
/** Shorter words do not carry the second voice, figures aside. */
const LETTERS = 4;
/** Said loud at times, but they carry nothing: the second voice would stress a filler. */
const LIGHT = new Set(
  (
    "about also well there here just really very then when where what which that this these those with from into over " +
    "have been were will would could should because some such still even back going want know like yeah okay " +
    "alors aussi bien donc voilà dans avec pour mais comme quand même était être avoir fait faire plus très tout tous " +
    "toute cette celui celle ceux leur leurs nous vous elle elles parce après avant encore déjà ainsi genre enfin sont " +
    "lors lorsque juste puis chez vers sans sous entre selon ici aller"
  ).split(" "),
);

/**
 * Marks the word each sentence leans on, as it is heard (louder, higher) and as it reads (figures,
 * intensifiers, never a function word): one a sentence, more in a long one, one a screen at most.
 */
export function markStrong<C extends { words: Partial<Caption["words"][number]>[] }>(
  captions: C[],
  analysis: Pick<PassContext["analysis"], "transcripts" | "prosody">,
  profile: StyleProfile,
  fps: number,
): C[] {
  const scores = new Map<string, number[]>();
  const heard = captions.flatMap((c, screen) =>
    c.words.map((w, i) => {
      const transcript = w.source === undefined ? undefined : analysis.transcripts?.[w.source];
      const said = transcript?.words[w.wordId ?? -1]?.text;
      if (w.source !== undefined && transcript && !scores.has(w.source))
        scores.set(w.source, emphasisScores(transcript, analysis.prosody?.[w.source], profile));
      const text = w.text ?? "";
      const letters = text.replace(/[^\p{L}\p{N}]/gu, "");
      const carries =
        /\p{N}/u.test(letters) || (letters.length >= LETTERS && !LIGHT.has(letters.toLowerCase()));
      const score =
        said !== undefined && carries ? scores.get(w.source as string)?.[w.wordId ?? -1] : undefined;
      const at = (w.fromFrame ?? 0) / fps;
      return {
        screen,
        i,
        at,
        score: score ?? Number.NEGATIVE_INFINITY,
        ends: punctuationAfter(said ?? text) === "strong",
      };
    }),
  );
  const chosen: typeof heard = [];
  let sentence: typeof heard = [];
  for (const [k, w] of heard.entries()) {
    sentence.push(w);
    if (!w.ends && k < heard.length - 1) continue;
    const most = Math.max(1, Math.round((w.at - (sentence[0]?.at ?? 0)) / EACH_S));
    let taken = 0;
    for (const best of [...sentence].sort((a, b) => b.score - a.score)) {
      if (taken >= most || best.score < LEAST) break;
      if (chosen.some((c) => c.screen === best.screen || Math.abs(c.at - best.at) < APART_S)) continue;
      chosen.push(best);
      taken++;
    }
    sentence = [];
  }
  const strong = new Set(chosen.map((c) => `${c.screen} ${c.i}`));
  return captions.map((c, screen) => ({
    ...c,
    words: c.words.map((w, i) => (strong.has(`${screen} ${i}`) ? { ...w, strong: true } : w)),
  }));
}
