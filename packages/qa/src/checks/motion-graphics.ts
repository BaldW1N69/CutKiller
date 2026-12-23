/**
 * The designed animations (`motion` graphics and titles over the shot), checked on the EDL:
 * what they show was said, they leave the face, the captions and the platform's interface
 * free, they stay long enough to be read, and they come at the profile's rhythm. An edit
 * without any of them is not concerned.
 */
import { timelineWords } from "@cutkiller/captions";
import {
  type Analysis,
  type Box,
  type ChoiceContent,
  dominantLanguage,
  type Edl,
  type Graphic,
  motionText,
  type PassContext,
  profileSafeArea,
  type StyleProfile,
  TITLE_OVER_BOX,
  tr,
} from "@cutkiller/core";
import { captionZone, faceBoxes, modelOf, readingS, unspoken } from "@cutkiller/motion";
import type { PresetRegistry } from "@cutkiller/style";
import { type CheckResult, graded, notEvaluated, type Violation } from "../report";
import { spokenSentences } from "./editorial";

type Drawn = Extract<Graphic, { type: "motion" | "title" }>;

const drawn = (edl: Edl): Drawn[] =>
  edl.graphics.filter((g): g is Drawn => g.type === "motion" || (g.type === "title" && g.style === "over"));

const none = (id: string) => notEvaluated(id, tr("no designed animation", "aucune animation dessinée"));

const titleText = (g: Extract<Graphic, { type: "title" }>) =>
  g.lines.flatMap((l) => l.words.map((w) => w.text)).join(" ");

/** One violation per faulty graphic, all its problems together. */
const violation = (g: Graphic, problems: string[]): Violation => ({
  message: `${g.id} : ${problems.join(", ")}`,
  frame: g.fromFrame,
});

/**
 * Numbers, names and quotes shown were said around the graphic (a name or a quote: anywhere).
 * What was added by hand is reported but does not count against the score.
 */
export function checkMotionTruth(edl: Edl, _profile: StyleProfile, analysis?: Analysis): CheckResult {
  const id = "editorial.motion-truth";
  const items = drawn(edl);
  if (items.length === 0) return none(id);
  const fps = edl.output.fps;
  const words = timelineWords(edl, analysis?.transcripts);
  if (words.length === 0) return notEvaluated(id, tr("no speech", "aucune parole"));
  const language = edl.output.language ?? dominantLanguage(analysis?.transcripts);
  const sentences = spokenSentences(words, fps);
  const bad: Violation[] = [];
  const byHand: Violation[] = [];
  for (const g of items) {
    const content: ChoiceContent = g.type === "motion" ? g.content : { model: "phrase", text: titleText(g) };
    const anywhere = content.model === "quote" || content.model === "lower-third";
    const near = anywhere
      ? words
      : sentences
          .filter((s) => s.words.some((w) => w.fromFrame < g.toFrame + fps && w.toFrame > g.fromFrame - fps))
          .flatMap((s) => s.words);
    // Nothing said there: nothing confirms it (without any word, `unspoken` would check nothing).
    const silence = [{ text: "…", fromFrame: g.fromFrame, toFrame: g.toFrame }];
    const missing = unspoken(content, near.length > 0 ? near : silence, language);
    if (missing.length === 0) continue;
    const list = missing.map((m) => `« ${m} »`).join(", ");
    const manual = g.type === "motion" ? g.origin === "manual" : !/^(auto|claude)-/.test(g.id);
    const found = violation(g, [tr(`not said: ${list}`, `non dit : ${list}`)]);
    if (manual)
      byHand.push({
        ...found,
        message: `${found.message} ${tr("(added by hand: not counted)", "(ajouté à la main : non compté)")}`,
      });
    else bad.push(found);
  }
  const result = graded(id, items.length, bad, { graphics: items.length, byHand: byHand.length });
  return { ...result, violations: [...result.violations, ...byHand] };
}

const meets = (a: Box, b: Box) =>
  a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;

/**
 * The box of each graphic stays in the frame and out of the platform's interface; over the
 * shot, it also leaves the faces and the captions on screen free. `registry` gives the
 * captions their real height.
 */
export function checkMotionPlacement(
  edl: Edl,
  profile: StyleProfile,
  analysis?: Analysis,
  registry?: PresetRegistry,
): CheckResult {
  const id = "motion.graphic-placement";
  const items = drawn(edl);
  if (items.length === 0) return none(id);
  const safe = profileSafeArea(profile);
  const ctx = { profile, presets: registry } as PassContext;
  const violations: Violation[] = [];
  let unknownFaces = 0;
  for (const g of items) {
    const box = g.box ?? TITLE_OVER_BOX;
    const [right, bottom] = [box.x + box.w, box.y + box.h];
    const problems: string[] = [];
    if (right > 1 + 1e-6 || bottom > 1 + 1e-6) problems.push(tr("out of the frame", "hors de l'image"));
    else if (
      box.x < safe.left - 1e-6 ||
      box.y < safe.top - 1e-6 ||
      right > 1 - safe.right + 1e-6 ||
      bottom > 1 - safe.bottom + 1e-6
    )
      problems.push(tr("under the platform's interface", "sous l'interface de la plateforme"));
    // A "full" animation takes the frame on purpose.
    if (g.type === "title" || g.zone === "over") {
      const faces = analysis ? faceBoxes(edl, analysis, g.fromFrame, g.toFrame) : undefined;
      if (!faces) unknownFaces++;
      else if (faces.some((f) => meets(box, f))) problems.push(tr("on a face", "sur un visage"));
      // Captions step aside for a title, and for what an animation hides.
      if (g.type === "motion") {
        const seen = { ...edl, captions: edl.captions.filter((c) => !g.hides.includes(c.id)) };
        const zone = captionZone(seen, ctx, g.fromFrame, g.toFrame);
        if (zone && meets(box, zone)) problems.push(tr("on a caption", "sur un sous-titre"));
      }
    }
    if (problems.length > 0) violations.push(violation(g, problems));
  }
  const result = graded(id, items.length, violations, { graphics: items.length });
  return unknownFaces > 0
    ? { ...result, note: tr("faces not analysed: not checked", "visages non analysés : non vérifiés") }
    : result;
}

/** On screen long enough to be read: 3 words a second at most, 1.2 s at least. */
export function checkMotionReading(edl: Edl, _profile: StyleProfile, _analysis?: Analysis): CheckResult {
  const id = "motion.graphic-reading";
  const items = drawn(edl);
  if (items.length === 0) return none(id);
  const fps = edl.output.fps;
  const violations = items.flatMap((g) => {
    const need = readingS(g.type === "motion" ? motionText(g.content) : [titleText(g)]);
    if (g.toFrame - g.fromFrame >= Math.ceil(need * fps)) return [];
    const on = ((g.toFrame - g.fromFrame) / fps).toFixed(1);
    return [
      violation(g, [
        tr(
          `on screen ${on} s, ${need.toFixed(1)} s to read`,
          `${on} s à l'écran, ${need.toFixed(1)} s pour lire`,
        ),
      ]),
    ];
  });
  return graded(id, items.length, violations, { graphics: items.length });
}

/** Spacing, density and variety of `graphics.motion`, counters, « A vs B » and titles included. */
export function checkMotionRhythm(edl: Edl, profile: StyleProfile, _analysis?: Analysis): CheckResult {
  const id = "motion.graphic-rhythm";
  if (drawn(edl).length === 0) return none(id);
  const { maxPerMin, minSpacingS } = profile.graphics.motion;
  const fps = edl.output.fps;
  const items = edl.graphics.filter((g) => modelOf(g)).sort((a, b) => a.fromFrame - b.fromFrame);
  const most = Math.max(1, Math.floor(maxPerMin));
  const violations = items.flatMap((g, k) => {
    const prev = items[k - 1];
    const problems: string[] = [];
    if (prev && g.fromFrame - prev.toFrame < Math.round(minSpacingS * fps))
      problems.push(
        tr(`less than ${minSpacingS} s after ${prev.id}`, `moins de ${minSpacingS} s après ${prev.id}`),
      );
    if (prev && modelOf(prev) === modelOf(g))
      problems.push(tr("same model as the one before", "même modèle que le précédent"));
    const back = items[k - most];
    if (back && g.fromFrame - back.fromFrame < 60 * fps)
      problems.push(
        tr(`more than ${maxPerMin} graphics a minute`, `plus de ${maxPerMin} graphismes par minute`),
      );
    return problems.length > 0 ? [violation(g, problems)] : [];
  });
  return graded(id, items.length, violations, { graphics: items.length });
}
