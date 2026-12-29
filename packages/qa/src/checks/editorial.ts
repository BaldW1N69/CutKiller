/**
 * Editorial checks: what a viewer feels, not what a meter reads. A technically
 * perfect talking head with captions only is a monotonous edit; an edit that
 * ends on the next interviewer question has no payoff. Measured on the EDL and
 * the words it keeps, so they explain themselves (frame, word, phrase).
 */
import { type TimelineWord, timelineWords } from "@cutkiller/captions";
import {
  type Analysis,
  clipEnd,
  type Edl,
  type Graphic,
  metaTalkIn,
  openingStrength,
  profileAt,
  type StyleProfile,
  sortedClips,
  styleAt,
  tr,
} from "@cutkiller/core";
import { modelOf } from "@cutkiller/motion";
import { type CheckResult, notEvaluated, pass, type Violation } from "../report";

/**
 * Graphics that bring something new. With a profile, an animation beyond its rhythm
 * (`graphics.motion`: spacing, density) does not: piling them up never scores better.
 */
function counted(edl: Edl, profile: StyleProfile | undefined): Graphic[] {
  if (!profile) return edl.graphics;
  const fps = edl.output.fps;
  const kept: Graphic[] = [];
  return [...edl.graphics]
    .sort((a, b) => a.fromFrame - b.fromFrame)
    .filter((g) => {
      if (!modelOf(g)) return true;
      const { maxPerMin, minSpacingS } = profileAt(profile, edl, g.fromFrame).graphics.motion;
      const style = styleAt(edl, g.fromFrame);
      const prev = kept.at(-1);
      const back = kept
        .filter((x) => styleAt(edl, x.fromFrame) === style)
        .at(-Math.max(1, Math.floor(maxPerMin)));
      const extra =
        g.type === "motion" &&
        ((prev !== undefined && g.fromFrame - prev.toFrame < Math.round(minSpacingS * fps)) ||
          (back !== undefined && g.fromFrame - back.fromFrame < 60 * fps));
      if (!extra) kept.push(g);
      return !extra;
    });
}

/** Frames where the picture shows something new (not a punch-in, not a caption). */
export function visualEvents(edl: Edl, profile?: StyleProfile): { frames: number[]; illustrations: number } {
  const fps = edl.output.fps;
  const frames = new Set<number>();
  let illustrations = 0;
  for (const g of counted(edl, profile)) {
    frames.add(g.fromFrame);
    // A "full" animation takes the frame: the shot it gives back is a new picture too.
    const covers =
      g.type === "image" ||
      g.type === "versus" ||
      g.type === "title" ||
      g.type === "space" ||
      g.type === "decor";
    if (covers || (g.type === "motion" && g.zone === "full")) frames.add(g.toFrame);
    if (g.type === "versus" && g.rightFrame !== undefined) frames.add(g.rightFrame);
    if (g.type === "decor") for (const gag of g.gags) frames.add(gag.fromFrame);
    illustrations++;
  }
  for (const track of edl.video.slice(1))
    for (const c of track.clips) {
      frames.add(c.at);
      frames.add(clipEnd(c, fps));
      illustrations++;
    }
  const main = sortedClips(edl.video[0]?.clips ?? []);
  main.forEach((c, k) => {
    const prev = main[k - 1];
    const source = edl.sources[c.source];
    const illustration = source?.still === true || source?.role === "broll";
    if (illustration) illustrations++;
    if (k > 0 && (prev?.source !== c.source || illustration)) frames.add(c.at);
  });
  return { frames: [...frames].sort((a, b) => a - b), illustrations };
}

const timelineEnd = (edl: Edl) => {
  const fps = edl.output.fps;
  return Math.max(0, ...edl.video.flatMap((t) => t.clips.map((c) => clipEnd(c, fps))));
};

/**
 * Longest stretch without a new picture ≤ `maxVisualGapS`. Score: share of the
 * edit that is not dead time (every second beyond the limit counts against it),
 * so a 40 s face-cam with nothing scores close to 0.
 */
export function checkVisualRhythm(edl: Edl, profile: StyleProfile): CheckResult {
  const id = "editorial.visual-rhythm";
  const fps = edl.output.fps;
  const end = timelineEnd(edl);
  if (end === 0) return notEvaluated(id, tr("empty timeline", "timeline vide"));
  const max = profile.montage.maxVisualGapS * fps;
  const points = [0, ...visualEvents(edl, profile).frames.filter((f) => f > 0 && f < end), end];
  const violations: Violation[] = [];
  let dead = 0;
  let longest = 0;
  for (let k = 1; k < points.length; k++) {
    const gap = (points[k] as number) - (points[k - 1] as number);
    longest = Math.max(longest, gap);
    if (gap <= max) continue;
    dead += gap - max;
    violations.push({
      message: tr(
        `${(gap / fps).toFixed(1)} s without a new picture (limit ${profile.montage.maxVisualGapS} s): add an illustration, a B-roll or a graphic`,
        `${(gap / fps).toFixed(1)} s sans nouvelle image (limite ${profile.montage.maxVisualGapS} s) : ajouter une illustration, un plan de coupe ou un graphisme`,
      ),
      frame: points[k - 1] as number,
    });
  }
  const measured = { longestGapS: Math.round((longest / fps) * 10) / 10, events: points.length - 2 };
  if (violations.length === 0) return pass(id, measured);
  return { ruleId: id, status: "fail", score: Math.max(0, 1 - dead / end), violations, measured };
}

/** Illustrations per minute ≥ the profile's target (score: rate / target). */
export function checkIllustrations(edl: Edl, profile: StyleProfile): CheckResult {
  const id = "editorial.illustrations";
  const target = profile.montage.illustrationsPerMin;
  const end = timelineEnd(edl);
  if (target <= 0 || end === 0)
    return notEvaluated(id, tr("no target for this profile", "pas d'objectif pour ce profil"));
  const minutes = end / edl.output.fps / 60;
  const { illustrations } = visualEvents(edl, profile);
  const rate = illustrations / minutes;
  const measured = { illustrations, perMinute: Math.round(rate * 10) / 10 };
  if (rate >= target) return pass(id, measured);
  return {
    ruleId: id,
    status: "fail",
    score: rate / target,
    measured,
    violations: [
      {
        message: tr(
          `${illustrations} illustration(s), ${measured.perMinute}/min (target ${target}/min): show what is talked about`,
          `${illustrations} illustration(s), ${measured.perMinute}/min (objectif ${target}/min) : montrer ce dont on parle`,
        ),
      },
    ],
  };
}

interface SpokenSentence {
  text: string;
  words: TimelineWord[];
}

/** The kept words as sentences (final punctuation or a pause of 0.7 s). */
export function spokenSentences(words: readonly TimelineWord[], fps: number): SpokenSentence[] {
  const out: SpokenSentence[] = [];
  let cur: TimelineWord[] = [];
  const flush = () => {
    if (cur.length) out.push({ text: cur.map((w) => w.text).join(" "), words: cur });
    cur = [];
  };
  words.forEach((w, k) => {
    cur.push(w);
    const next = words[k + 1];
    if (/[.!?…]["»”)]?$/.test(w.text) || !next || next.fromFrame - w.toFrame > 0.7 * fps) flush();
  });
  flush();
  return out;
}

/**
 * The edit ends on its payoff: not on a question (the interviewer's next one),
 * not on talk about the recording, not mid-sentence.
 */
export function checkEnding(edl: Edl, analysis: Analysis | undefined, language?: string): CheckResult {
  const id = "editorial.ending";
  const words = timelineWords(edl, analysis?.transcripts);
  const ss = spokenSentences(words, edl.output.fps);
  const last = ss.at(-1);
  if (!last) return notEvaluated(id, tr("no speech", "aucune parole"));
  const frame = last.words[0]?.fromFrame;
  const at = frame === undefined ? {} : { frame };
  const violations: Violation[] = [];
  let score = 1;
  for (const s of ss.slice(-2)) {
    const meta = metaTalkIn(s.text, language);
    if (meta) {
      score = 0;
      violations.push({
        message: tr(
          `ends on talk about the recording (« ${meta} »): cut before it`,
          `finit sur un échange technique (« ${meta} ») : couper avant`,
        ),
        frame: s.words[0]?.fromFrame ?? 0,
      });
    }
  }
  if (/\?["»”)]?$/.test(last.text)) {
    score = 0;
    violations.push({
      message: tr(
        `ends on a question (« ${last.text.slice(-60)} »): end on the answer`,
        `finit sur une question (« ${last.text.slice(-60)} ») : finir sur la réponse`,
      ),
      ...at,
    });
  } else if (!/[.!…]["»”)]?$/.test(last.text)) {
    score = Math.min(score, 0.5);
    violations.push({
      message: tr("ends mid-sentence", "finit au milieu d'une phrase"),
      ...at,
    });
  }
  const measured = { lastSentence: last.text.slice(-80) };
  if (violations.length === 0) return pass(id, measured);
  return { ruleId: id, status: "fail", score, violations, measured };
}

/** The opening sentence hooks (question, number, stake, direct address): strength ≥ 7/10. */
export function checkOpening(edl: Edl, analysis: Analysis | undefined, language?: string): CheckResult {
  const id = "editorial.hook";
  const first = spokenSentences(timelineWords(edl, analysis?.transcripts), edl.output.fps)[0];
  if (!first) return notEvaluated(id, tr("no speech", "aucune parole"));
  const strength = openingStrength(
    first.text,
    first.words.map((w) => w.text),
    language,
  );
  const measured = { strength: Math.round(strength * 10) / 10, opening: first.text.slice(0, 80) };
  if (strength >= 7) return pass(id, measured);
  return {
    ruleId: id,
    status: "fail",
    score: strength / 7,
    measured,
    violations: [
      {
        message: tr(
          `weak opening (${measured.strength}/10): « ${measured.opening} »; open on a question, a number or the stake`,
          `accroche faible (${measured.strength}/10) : « ${measured.opening} » ; ouvrir sur une question, un chiffre ou l'enjeu`,
        ),
        frame: first.words[0]?.fromFrame ?? 0,
      },
    ],
  };
}

/** No talk about the recording anywhere in the edit. */
export function checkMetaTalk(edl: Edl, analysis: Analysis | undefined, language?: string): CheckResult {
  const id = "editorial.meta-talk";
  const ss = spokenSentences(timelineWords(edl, analysis?.transcripts), edl.output.fps);
  if (ss.length === 0) return notEvaluated(id, tr("no speech", "aucune parole"));
  const violations: Violation[] = [];
  for (const s of ss) {
    const meta = metaTalkIn(s.text, language);
    if (meta)
      violations.push({
        message: tr(`talk about the recording: « ${meta} »`, `échange technique : « ${meta} »`),
        frame: s.words[0]?.fromFrame ?? 0,
      });
  }
  if (violations.length === 0) return pass(id, { sentences: ss.length });
  return {
    ruleId: id,
    status: "fail",
    score: Math.max(0, 1 - violations.length / 2),
    violations,
    measured: { sentences: ss.length },
  };
}
