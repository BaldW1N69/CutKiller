/**
 * The designed animations (`motion` graphics and titles over the shot), checked on the EDL:
 * what they show was said, they leave the face, the captions and the platform's interface
 * free, they stay long enough to be read, and they come at the profile's rhythm. An edit
 * without any of them is not concerned.
 */
import { timelineWords } from "@cutkiller/captions";
import {
  type Analysis,
  type Aside,
  type Box,
  type ChoiceContent,
  cardOf,
  type Depth,
  dominantLanguage,
  type Edl,
  firstDrawn,
  type Graphic,
  type PassContext,
  profileAt,
  profileSafeArea,
  type Stand,
  type StyleProfile,
  styleAt,
  titleOverBox,
  tr,
} from "@cutkiller/core";
import {
  CAMERA,
  captionZone,
  faceBoxes,
  isDepthGraphic,
  modelOf,
  nearAtTail,
  onFeatures,
  placeIn,
  readingS,
  repeats,
  unspoken,
  writtenBy,
} from "@cutkiller/motion";
import type { PresetRegistry } from "@cutkiller/style";
import { type CheckResult, graded, notEvaluated, type Violation } from "../report";
import { spokenSentences } from "./editorial";

type Drawn = Extract<Graphic, { type: "motion" | "title" }>;
type Placed = Drawn | Extract<Graphic, { type: "lottie" }>;
/** Things in space around a person. */
type Around = Extract<Graphic, { type: "space" | "decor" }>;

/** Graphics with words: what truth and reading time are about. */
const drawn = (edl: Edl): Drawn[] =>
  edl.graphics.filter(
    (g): g is Drawn =>
      g.type === "motion" ||
      (g.type === "title" && (g.style === "over" || g.depth !== undefined || g.aside !== undefined)),
  );

/** Those with a box: a Lottie animation shows nothing that could be said, but takes room. */
const placed = (edl: Edl): Placed[] =>
  edl.graphics.filter(
    (g): g is Placed =>
      g.type === "motion" ||
      g.type === "lottie" ||
      (g.type === "title" && (g.style === "over" || g.depth !== undefined || g.aside !== undefined)),
  );

/** Placed by hand: the author decides. */
const byAuthor = (g: Graphic) => (g.type === "motion" ? g.origin === "manual" : g.id.startsWith("manual-"));

/** A figure announced this long before the list it counts is still what the list is about. */
const ANNOUNCED_S = 10;
/** The last thing to come on screen stays at least this long. */
const LAST_CUE_S = 1;
/** Smallest ink of a line set in the shot, as a fraction of the frame's shorter side: under it, nobody reads it on a phone. */
const LEAST_INK = 0.022;
/** What takes the frame shows something by then. */
const EMPTY_S = 0.5;

const wordsIn = (texts: readonly string[]) =>
  texts
    .join(" ")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/**
 * The captions still drawn during a graphic: not named in its `hides`, and, over a full frame,
 * not made only of words the graphic shows.
 */
function visibleCaptions(edl: Edl, g: Placed | Around): Edl["captions"] {
  if (g.type !== "motion") return edl.captions;
  const shown = new Set(g.zone === "full" ? wordsIn(writtenBy(g)) : []);
  return edl.captions.filter((c) => {
    if (g.hides.includes(c.id)) return false;
    const words = wordsIn(c.words.map((w) => w.text));
    return words.length === 0 || !words.every((w) => shown.has(w));
  });
}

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
  // A language the tool cannot read: it would find nothing missing, whatever is shown.
  const probe = [{ text: "…", fromFrame: 0, toFrame: 1 }];
  if (unspoken({ model: "ring", percent: 97 }, probe, language).length === 0)
    return notEvaluated(
      id,
      tr(
        `numbers, names and quotes cannot be checked in this language (« ${language} »)`,
        `chiffres, noms et citations ne peuvent pas être vérifiés dans cette langue (« ${language} »)`,
      ),
    );
  const sentences = spokenSentences(words, fps);
  const bad: Violation[] = [];
  const byHand: Violation[] = [];
  for (const g of items) {
    const content: ChoiceContent = g.type === "motion" ? g.content : { model: "phrase", text: titleText(g) };
    const anywhere = g.type === "motion" && cardOf(g.content).anywhere;
    const near = anywhere
      ? words
      : sentences
          .filter((s) => {
            const start = s.words[0]?.fromFrame ?? 0;
            const announced = start >= g.fromFrame - ANNOUNCED_S * fps && start <= g.fromFrame;
            return (
              announced || s.words.some((w) => w.fromFrame < g.toFrame + fps && w.toFrame > g.fromFrame - fps)
            );
          })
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

/** A title behind the person: nothing in front of their face, nor under a caption; undefined without the faces. */
function depthProblems(
  edl: Edl,
  ctx: PassContext,
  g: Drawn | Around,
  set: Depth | Aside | Stand,
  analysis?: Analysis,
): string[] | undefined {
  const problems: string[] = [];
  const window = "box" in set ? set.window : undefined;
  const faces = analysis
    ? faceBoxes(edl, analysis, g.fromFrame, g.toFrame, window && placeIn(window))
    : undefined;
  if (!faces) return undefined;
  // A view that moves around them has come nearer when the line in front arrives, and shows them on each side.
  const camera =
    "hero" in set && set.space === "camera" && isDepthGraphic(g)
      ? { near: nearAtTail(g, edl.output.fps), side: CAMERA.side }
      : { near: 0, side: 0 };
  const scale = set.scale * (1 + camera.near);
  const { shift } = set;
  const x = "x" in set ? set.x : 0;
  const screens =
    g.type === "space" && g.scene.model === "screens"
      ? g.scene.panels.filter((p) => p.front).map((p) => p.box)
      : g.type === "decor"
        ? g.gags.filter((x) => x.front).map((x) => x.box)
        : [];
  // What stands in front of them, or beside.
  const front = "box" in set ? [set.box] : "hero" in set ? [set.tail] : screens;
  const written = "box" in set ? [set.box] : "hero" in set ? [set.lead, set.tail] : screens;
  // Where the person is once they have stepped back.
  const moved = faces.map((f) => ({
    x: 0.5 + (f.x - 0.5) * scale + x - camera.side,
    y: 1 + (f.y - 1) * scale + shift,
    w: f.w * scale + 2 * camera.side,
    h: f.h * scale,
  }));
  if (front.some((b) => b && moved.some((f) => meets(b, f)))) problems.push(tr("on a face", "sur un visage"));
  if (g.type !== "title") {
    const zone = captionZone({ ...edl, captions: visibleCaptions(edl, g) }, ctx, g.fromFrame, g.toFrame);
    if (zone && written.some((b) => b && meets(b, zone)))
      problems.push(tr("on a caption", "sur un sous-titre"));
    // The picture is no longer where room was made for the captions.
    if (zone && window && moved.some((f) => onFeatures(zone, f)))
      problems.push(tr("a caption on the eyes or the mouth", "un sous-titre sur les yeux ou la bouche"));
  }
  return problems;
}

/**
 * The box of each graphic stays in the frame and out of the platform's interface; over the
 * shot, it also leaves the faces free. No caption still on screen runs into it. `registry`
 * gives the captions their real height.
 */
export function checkMotionPlacement(
  edl: Edl,
  profile: StyleProfile,
  analysis?: Analysis,
  registry?: PresetRegistry,
): CheckResult {
  const id = "motion.graphic-placement";
  const items = [
    ...placed(edl),
    ...edl.graphics.filter((g): g is Around => g.type === "space" || g.type === "decor"),
  ];
  if (items.length === 0) return none(id);
  const safe = profileSafeArea(profile);
  const ctx = { profile, presets: registry } as PassContext;
  const violations: Violation[] = [];
  let unchecked = 0;
  for (const g of items) {
    const set =
      g.type === "lottie"
        ? undefined
        : g.type === "space" || g.type === "decor"
          ? g.stand
          : (g.depth ?? g.aside);
    if (set && g.type !== "lottie") {
      const problems = depthProblems(edl, ctx, g, set, analysis);
      if (!problems) unchecked++;
      else if (problems.length > 0) violations.push(violation(g, problems));
      continue;
    }
    if (g.type === "space" || g.type === "decor") continue;
    const box = g.type === "title" ? titleOverBox(g, edl.output.captions.safeArea) : g.box;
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
    // A "full" animation takes the frame on purpose; one the shot is seen through would cut the face.
    const through = g.type === "motion" && cardOf(g.content).ownGround === true;
    if (g.type !== "motion" || g.zone === "over" || through) {
      const faces = analysis ? faceBoxes(edl, analysis, g.fromFrame, g.toFrame) : undefined;
      if (!faces) unchecked++;
      else if (through ? faces.length > 0 : faces.some((f) => meets(box, f)))
        problems.push(tr("on a face", "sur un visage"));
    }
    // Captions step aside for a title.
    if (g.type !== "title") {
      const seen = { ...edl, captions: visibleCaptions(edl, g) };
      const zone = captionZone(seen, ctx, g.fromFrame, g.toFrame);
      if (zone && meets(box, zone)) problems.push(tr("on a caption", "sur un sous-titre"));
    }
    if (problems.length > 0) violations.push(violation(g, problems));
  }
  const result = graded(id, items.length, violations, { graphics: items.length, unchecked });
  if (unchecked === 0) return result;
  // Said next to the other violations too: a note alone would be hidden by them.
  const note = tr(
    `${unchecked} graphic(s) not checked against faces: faces not analysed`,
    `${unchecked} graphisme(s) non vérifié(s) face aux visages : visages non analysés`,
  );
  return { ...result, note, violations: [...result.violations, { message: note }] };
}

/** On screen long enough to be read (3 words a second at most, 1.2 s at least), and never empty. */
export function checkMotionReading(edl: Edl, _profile: StyleProfile, _analysis?: Analysis): CheckResult {
  const id = "motion.graphic-reading";
  const items = drawn(edl);
  if (items.length === 0) return none(id);
  const fps = edl.output.fps;
  const violations = items.flatMap((g) => {
    const need = readingS(g.type === "motion" ? writtenBy(g) : [titleText(g)]);
    const problems: string[] = [];
    if (g.toFrame - g.fromFrame < Math.ceil(need * fps)) {
      const on = ((g.toFrame - g.fromFrame) / fps).toFixed(1);
      problems.push(
        tr(
          `on screen ${on} s, ${need.toFixed(1)} s to read`,
          `${on} s à l'écran, ${need.toFixed(1)} s pour lire`,
        ),
      );
    }
    const last =
      g.type === "motion"
        ? g.cues.at(-1)
        : Math.max(...g.lines.flatMap((l) => l.words.map((w) => w.fromFrame)));
    if (last !== undefined && g.toFrame - last < Math.ceil(LAST_CUE_S * fps))
      problems.push(
        tr(
          `its last element stays less than ${LAST_CUE_S} s`,
          `son dernier élément reste moins de ${LAST_CUE_S} s`,
        ),
      );
    // Its own picture behind it, if it has one, is there from the start.
    const empty =
      g.type === "motion" && g.zone === "full" && !g.background && !g.depth && !g.aside
        ? (firstDrawn(g.content, g.fromFrame, g.cues) - g.fromFrame) / fps
        : 0;
    if (empty > EMPTY_S)
      problems.push(tr(`empty screen for ${empty.toFixed(2)} s`, `écran vide pendant ${empty.toFixed(2)} s`));
    if (g.depth) {
      const { hero, lead, tail } = g.depth;
      const tall = Math.max(1, edl.output.height / edl.output.width);
      if ([hero, lead, tail].some((b) => b && b.h * tall < LEAST_INK))
        problems.push(tr("a line too small to be read", "une ligne trop petite pour être lue"));
    }
    return problems.length > 0 ? [violation(g, problems)] : [];
  });
  return graded(id, items.length, violations, { graphics: items.length });
}

/** How a drawing set in the shot comes in; undefined for the others. */
const entryOf = (g: Graphic): string | undefined =>
  g.type !== "motion" && g.type !== "title"
    ? undefined
    : g.depth
      ? (g.depth.space ?? g.depth.enter ?? "letters")
      : g.aside?.enter;

/** Spacing, density and variety of `graphics.motion`, counters, « A vs B » and titles included. */
export function checkMotionRhythm(edl: Edl, profile: StyleProfile, _analysis?: Analysis): CheckResult {
  const id = "motion.graphic-rhythm";
  if (placed(edl).length === 0) return none(id);
  const fps = edl.output.fps;
  const items = edl.graphics
    .filter((g) => modelOf(g) && !byAuthor(g))
    .sort((a, b) => a.fromFrame - b.fromFrame);
  if (items.length === 0)
    return notEvaluated(id, tr("only graphics added by hand", "seulement des graphismes ajoutés à la main"));
  const violations = items.flatMap((g, k) => {
    const { maxPerMin, minSpacingS } = profileAt(profile, edl, g.fromFrame).graphics.motion;
    const most = Math.max(1, Math.floor(maxPerMin));
    const prev = items[k - 1];
    const problems: string[] = [];
    if (prev && g.fromFrame - prev.toFrame < Math.round(minSpacingS * fps))
      problems.push(
        tr(`less than ${minSpacingS} s after ${prev.id}`, `moins de ${minSpacingS} s après ${prev.id}`),
      );
    if (prev && repeats(prev, g, profile.montage.maxVisualGapS * fps))
      problems.push(tr("same model as the one before", "même modèle que le précédent"));
    if (prev && entryOf(g) && entryOf(g) === entryOf(prev))
      problems.push(tr("comes in as the one before", "même entrée que le précédent"));
    const style = styleAt(edl, g.fromFrame);
    const back = items
      .slice(0, k)
      .filter((x) => styleAt(edl, x.fromFrame) === style)
      .at(-most);
    if (back && g.fromFrame - back.fromFrame < 60 * fps)
      problems.push(
        tr(`more than ${maxPerMin} graphics a minute`, `plus de ${maxPerMin} graphismes par minute`),
      );
    return problems.length > 0 ? [violation(g, problems)] : [];
  });
  return graded(id, items.length, violations, { graphics: items.length });
}
