import {
  cleanScale,
  clipEnd,
  type Diagnostic,
  type Edl,
  type EdlInput,
  EdlSchema,
  type Pass,
  type PassContext,
  type PresetResolver,
  profileAt,
  secondsToFrames,
  sortedClips,
  styleAt,
  tr,
  type VideoClip,
} from "@cutkiller/core";
import { emphasisScores } from "./emphasis";

/** Id of the cold-open clip (set by @cutkiller/editorial's applySelection, kept as a prefix by the cut pass). */
const COLD_OPEN_ID = "cold-open";

import { enlarged, type Join, joinOf } from "./joins";
import { MotionParamsSchema, TransitionParamsSchema } from "./presets";

/** Frames kept free at each end of a clip: a punch that late would land on the next cut. */
const EDGE_HEAD_FRAMES = 6;
const EDGE_TAIL_FRAMES = 9;
/** The punch starts slightly before the word so it lands on its stressed syllable. */
const LEAD_FRAMES = 2;

function resolver(ctx: PassContext): PresetResolver {
  if (!ctx.presets) throw new Error("la passe motion a besoin du registre de presets");
  return ctx.presets;
}

/**
 * Passe « motion » :
 * - punch-ins animés (preset zoom-punch) sur les mots d'emphase des plans larges,
 *   espacés, à un niveau toujours différent du punch-in précédent (statique ou animé) ;
 * - transitions aux ruptures (jump cuts qui ont retiré au moins `minRemovedS` de rush,
 *   ou changement de source), espacées, choisies selon ce qui bouge de chaque côté (`joins.ts`).
 */
const round = (v: number) => Math.round(v * 1e4) / 1e4;

export const motionPass: Pass = {
  id: "motion",
  run(edl: Edl, ctx: PassContext) {
    const presets = resolver(ctx);
    const fps = edl.output.fps;
    // Each passage punches in its own way (`profileAt`).
    const at = (frame: number) => profileAt(ctx.profile, edl, frame).motion;
    const diagnostics: Diagnostic[] = [];
    const clips = sortedClips(edl.video[0]?.clips ?? []);
    const keyframes: EdlInput["keyframes"] = [...edl.keyframes];
    const transitions: EdlInput["transitions"] = [...edl.transitions];

    // A cutaway (overlay) hides the speaker: no punch-in nor transition under it.
    const overlays = edl.video.slice(1).flatMap((t) => t.clips);
    const hidden = (from: number, to: number) => overlays.some((o) => o.at < to && clipEnd(o, fps) > from);

    // Punch-ins.
    const punchOf = (frame: number) => {
      const preset = presets.resolve(at(frame).punchPreset);
      const params = MotionParamsSchema.parse(preset.params);
      return { preset, params, frames: Math.max(1, secondsToFrames(params.durationMs / 1000, fps)) };
    };
    const scores = new Map<string, number[]>();
    let lastPunchLevel: number | undefined;
    let lastPunchFrame = Number.NEGATIVE_INFINITY;
    let levelIndex = 0;
    let punches = 0;
    // As wide as its rush allows, a shot is not a punch-in: it can still get one.
    const widest = (c: VideoClip) => cleanScale(ctx.analysis.sources[c.source]?.darkEdge);
    const tight = (c: VideoClip) => c.transform.scale > widest(c) + 1e-4;
    clips.forEach((clip, k) => {
      if (tight(clip)) {
        lastPunchLevel = clip.transform.scale;
        return;
      }
      const transcript = ctx.analysis.transcripts?.[clip.source];
      const ids = clip.why?.wordIds ?? [];
      if (!transcript || ids.length === 0) return;
      if (!scores.has(clip.source))
        scores.set(clip.source, emphasisScores(transcript, ctx.analysis.prosody?.[clip.source], ctx.profile));
      const sc = scores.get(clip.source) as number[];
      const end = clipEnd(clip, fps);
      let best: { id: number; frame: number; score: number } | undefined;
      for (const id of ids) {
        const w = transcript.words[id];
        const score = sc[id] ?? Number.NEGATIVE_INFINITY;
        if (!w) continue;
        const frame = clip.at + secondsToFrames(w.start - clip.in, fps) - LEAD_FRAMES;
        if (score < at(frame).emphasisMinScore) continue;
        const length = punchOf(frame).frames;
        if (frame < clip.at + EDGE_HEAD_FRAMES || frame + length > end - EDGE_TAIL_FRAMES) continue;
        if ((frame - lastPunchFrame) / fps < at(frame).punchMinSpacingS) continue;
        if (hidden(frame, frame + length)) continue;
        if (!best || score > best.score) best = { id, frame, score };
      }
      if (!best) return;
      // Never the level of the previous punch-in, nor of the next static one.
      const nextStatic = clips.slice(k + 1).find(tight)?.transform.scale;
      let level: number | undefined;
      const levels = at(best.frame).punchLevels;
      const { preset: punchPreset, params: punch, frames: punchFrames } = punchOf(best.frame);
      for (let tries = 0; tries < levels.length; tries++) {
        const candidate = levels[(levelIndex + tries) % levels.length] as number;
        if (candidate !== lastPunchLevel && candidate !== nextStatic) {
          level = candidate;
          levelIndex += tries + 1;
          break;
        }
      }
      if (level === undefined) return;
      const word = transcript.words[best.id] as { text: string };
      keyframes.push({
        target: `${clip.id}.scale`,
        role: punch.role,
        preset: `${punchPreset.name}@${punchPreset.version}`,
        keys: [
          { frame: best.frame, value: 1 },
          // The level is that of the whole picture, the framing it starts from included.
          { frame: best.frame + punchFrames, value: round(level / clip.transform.scale), ease: punch.ease },
        ],
        why: {
          kind: "emphasis",
          wordIds: [best.id],
          note: `« ${word.text} » (score ${best.score.toFixed(1)})`,
        },
      });
      lastPunchLevel = level;
      lastPunchFrame = best.frame;
      punches++;
    });

    // Transitions at section breaks.
    const passages = ctx.joins
      ? joinTransitions(
          { ...edl, transitions },
          ctx,
          joinCandidates(edl, ctx),
          ctx.profile.motion.transitions.minSpacingS,
        )
      : inTurn({ ...edl, transitions }, ctx, joinCandidates(edl, ctx));
    const placed = passages.length;
    transitions.push(...passages);

    diagnostics.push({
      level: "info",
      code: "motion.summary",
      message: tr(
        `${punches} punch-in(s) on emphasis, ${placed} transition(s)`,
        `${punches} punch-in(s) sur l'emphase, ${placed} transition(s)`,
      ),
    });
    return { edl: EdlSchema.parse({ ...edl, keyframes, transitions }), diagnostics };
  },
};

type Cut = [VideoClip, VideoClip];
type Passage = NonNullable<EdlInput["transitions"]>[number];

const coldOpen = (c: VideoClip) => c.id === COLD_OPEN_ID || c.id.startsWith(`${COLD_OPEN_ID}-`);
const isBack = ([prev, cur]: Cut) => coldOpen(prev) && !coldOpen(cur);
const removedS = ([prev, cur]: Cut) =>
  prev.source === cur.source ? cur.in - prev.out : Number.POSITIVE_INFINITY;

/** Cuts that change something: the end of the cold open, another source, a good part of the rush left out. */
export function joinCandidates(edl: Edl, ctx: PassContext): Cut[] {
  const clips = sortedClips(edl.video[0]?.clips ?? []);
  const cuts = clips.slice(1).map((c, k) => [clips[k] as VideoClip, c] as Cut);
  const least = (c: Cut) => profileAt(ctx.profile, edl, c[1].at).motion.transitions.minRemovedS;
  return cuts.filter((c) => isBack(c) || removedS(c) >= least(c));
}

/** The preset as a transition on this cut; undefined where there is no room, or it would not be seen. */
function passage(edl: Edl, ctx: PassContext, [prev, cur]: Cut, ref: string): Passage | undefined {
  const fps = edl.output.fps;
  const preset = resolver(ctx).resolve(ref);
  const params = TransitionParamsSchema.parse(preset.params);
  const durationFrames = Math.max(2, secondsToFrames(params.durationMs / 1000, fps));
  const half = Math.ceil(durationFrames / 2);
  const back = isBack([prev, cur]);
  // A picture in a window is cut straight: the window does not move.
  if (prev.box || cur.box) return undefined;
  if (!back && (half > cur.at - prev.at || half > clipEnd(cur, fps) - cur.at)) return undefined;
  // A cutaway (overlay) hides the main track.
  const over = edl.video.slice(1).flatMap((t) => t.clips);
  if (!back && over.some((o) => o.at < cur.at + half && clipEnd(o, fps) > cur.at - half)) return undefined;
  return { id: "", atFrame: cur.at, preset: `${preset.name}@${preset.version}`, durationFrames };
}

/** By time, numbered after those already there. */
const numbered = (edl: Edl, placed: Passage[]) =>
  placed
    .sort((a, b) => a.atFrame - b.atFrame)
    .map((t, k) => ({ ...t, id: `t${String(edl.transitions.length + k + 1).padStart(3, "0")}` }));

/**
 * The end of a cold open always gets its transition (a glitch « rewind » back to the start),
 * whatever the spacing: it tells the viewer that what they just saw comes later.
 */
function backToStart(edl: Edl, ctx: PassContext, cuts: readonly Cut[]): Passage[] {
  const cut = cuts.find(isBack);
  const t = cut && passage(edl, ctx, cut, ctx.profile.montage.coldOpen.transition);
  return t ? [{ ...t, why: { kind: "cold-open", note: "back to the start after the teaser" } }] : [];
}

const breakNote = (cut: Cut) =>
  Number.isFinite(removedS(cut)) ? `${removedS(cut).toFixed(1)} s de rush retirées` : "changement de source";

/** Without a look at the pictures: the presets of the profile, one after the other. */
function inTurn(edl: Edl, ctx: PassContext, cuts: readonly Cut[]): Passage[] {
  const placed = backToStart(edl, ctx, cuts);
  let last = placed[0]?.atFrame ?? Number.NEGATIVE_INFINITY;
  const used = { same: 0, cross: 0 };
  for (const cut of cuts) {
    const { sameSource, crossSource, minSpacingS } = profileAt(ctx.profile, edl, cut[1].at).motion
      .transitions;
    if (isBack(cut) || (cut[1].at - last) / edl.output.fps < minSpacingS) continue;
    const same = cut[0].source === cut[1].source;
    const list = same ? sameSource : crossSource;
    if (list.length === 0) continue;
    const ref = list[(same ? used.same : used.cross) % list.length] as string;
    const t = passage(edl, ctx, cut, ref);
    if (!t) continue;
    placed.push({ ...t, why: { kind: "section-break", note: breakNote(cut) } });
    last = t.atFrame;
    if (same) used.same++;
    else used.cross++;
  }
  return numbered(edl, placed);
}

/**
 * From what is seen on each side: a move carried across the cut passes by in its own direction; two moves
 * that clash, or a cut nothing carries, stay straight cuts. A profile that blends its section breaks
 * (cinema) still does, unless they clash.
 */
export function joinTransitions(
  edl: Edl,
  ctx: PassContext,
  cuts: readonly Cut[],
  minSpacingS: number,
  report?: (cut: Cut, join: Join) => void,
): Passage[] {
  const typeOf = (ref: string) => TransitionParamsSchema.parse(resolver(ctx).resolve(ref).params).type;
  const placed = backToStart(edl, ctx, cuts);
  const wanted: { t: Passage; strength: number }[] = [];
  let blended = 0;
  for (const cut of cuts) {
    const seen = ctx.joins?.get(cut[1].at);
    if (isBack(cut) || !seen) continue;
    const join = joinOf(seen, [enlarged(cut[0], edl, ctx), enlarged(cut[1], edl, ctx)]);
    report?.(cut, join);
    if (join.kind === "clash") continue;
    const { sameSource, crossSource } = profileAt(ctx.profile, edl, cut[1].at).motion.transitions;
    const list = cut[0].source === cut[1].source ? sameSource : crossSource;
    const travels =
      join.kind === "carry"
        ? (list.find((r) => typeOf(r) === "push") ?? list.find((r) => typeOf(r) === "slide"))
        : undefined;
    const blends = list.filter((r) => ["dissolve", "gl", "invert"].includes(typeOf(r)));
    const ref = travels ?? blends[blended % (blends.length || 1)];
    const t = ref && passage(edl, ctx, cut, ref);
    if (!t) continue;
    if (travels && join.kind === "carry")
      wanted.push({
        t: { ...t, direction: join.heading, why: { kind: "join", note: join.why } },
        strength: join.strength,
      });
    else {
      blended++;
      wanted.push({ t: { ...t, why: { kind: "section-break", note: breakNote(cut) } }, strength: 0 });
    }
  }
  // The best carried first: the others make room for them.
  const apart = (frame: number) =>
    (styleAt(edl, frame) ? profileAt(ctx.profile, edl, frame).motion.transitions.minSpacingS : minSpacingS) *
    edl.output.fps;
  for (const { t } of wanted.sort((a, b) => b.strength - a.strength))
    if ([...edl.transitions, ...placed].every((o) => Math.abs(o.atFrame - t.atFrame) >= apart(t.atFrame)))
      placed.push(t);
  return numbered(edl, placed);
}
