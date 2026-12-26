import type { Edl, VideoClip } from "./edl";
import { framesToSeconds, secondsToFrames } from "./time";

/** Output frames covered by a clip: source duration quantized to whole frames. */
export function clipFrames(clip: { in: number; out: number }, fps: number): number {
  return secondsToFrames(clip.out - clip.in, fps);
}

export function clipEnd(clip: { in: number; out: number; at: number }, fps: number): number {
  return clip.at + clipFrames(clip, fps);
}

/**
 * Effective source out point: the renderer consumes exactly `clipFrames` frames,
 * so audio must stop at the same quantized point or A/V drifts by up to half a
 * frame per cut.
 */
export function effectiveOut(clip: { in: number; out: number }, fps: number): number {
  return clip.in + framesToSeconds(clipFrames(clip, fps), fps);
}

/** An arrival dies away, and a departure builds up, over about this long. */
const RAMP_S = { enter: 0.09, leave: 0.3 };

/** Seconds of source read at each output frame of a ramped clip, from its in point (one more than its frames). */
export function rampOffsets(clip: Pick<VideoClip, "in" | "out" | "ramp">, fps: number): number[] {
  const n = clipFrames(clip, fps);
  const { enter = 1, hold = 1, leave = 1 } = clip.ramp ?? {};
  const offsets = [0];
  for (let f = 0; f < n; f++) {
    const arriving = (enter - hold) * Math.exp(-f / fps / RAMP_S.enter);
    const gone = Math.min(1, Math.max(0, 1 - (n - f) / fps / RAMP_S.leave));
    const speed = hold + Math.max(clip.ramp ? arriving : 0, clip.ramp ? (leave - hold) * gone ** 2 : 0);
    offsets.push((offsets[f] as number) + speed / fps);
  }
  return offsets;
}

export function sortedClips<T extends { at: number }>(clips: readonly T[]): T[] {
  return [...clips].sort((a, b) => a.at - b.at);
}

export function edlDurationFrames(edl: Edl): number {
  const fps = edl.output.fps;
  let end = 0;
  for (const track of edl.video) for (const c of track.clips) end = Math.max(end, clipEnd(c, fps));
  return end;
}

export interface AudioSpan {
  clip: VideoClip;
  /** Timeline frames [start, end). */
  startFrame: number;
  endFrame: number;
  /** Source seconds matching the timeline span. */
  sourceIn: number;
  sourceOut: number;
  /** True when an audio edit point (not the timeline start/end) bounds the span. */
  cutAtStart: boolean;
  cutAtEnd: boolean;
  /** The span's audio continues the previous span's audio seamlessly (same source, abutting times): no audio edit there. */
  continuesPrev: boolean;
}

/** Source-time tolerance under which two spans are considered abutting. */
const CONTINUITY_S = 0.002;

/**
 * Audio spans of the main track once J/L splits are applied. The audio edit point
 * between clip i-1 and clip i sits at `clip_i.at + clip_i.audioSplitFrames`.
 */
export function mainAudioSpans(edl: Edl): AudioSpan[] {
  const fps = edl.output.fps;
  const clips = sortedClips(edl.video[0]?.clips ?? []);
  const spans = clips.map((clip, i): AudioSpan => {
    const prev = clips[i - 1];
    const next = clips[i + 1];
    const contiguousPrev = prev !== undefined && clipEnd(prev, fps) === clip.at;
    const contiguousNext = next !== undefined && clipEnd(clip, fps) === next.at;
    const headSplit = contiguousPrev ? clip.audioSplitFrames : 0;
    const tailSplit = contiguousNext ? next.audioSplitFrames : 0;
    const end = clipEnd(clip, fps);
    return {
      clip,
      startFrame: clip.at + headSplit,
      endFrame: end + tailSplit,
      sourceIn: clip.in + framesToSeconds(headSplit, fps),
      sourceOut: effectiveOut(clip, fps) + framesToSeconds(tailSplit, fps),
      cutAtStart: contiguousPrev,
      cutAtEnd: contiguousNext,
      continuesPrev: false,
    };
  });
  // A zoom cut changes the picture over continuous audio: that boundary is no audio edit.
  for (let i = 1; i < spans.length; i++) {
    const prev = spans[i - 1] as AudioSpan;
    const cur = spans[i] as AudioSpan;
    if (
      prev.cutAtEnd &&
      prev.clip.source === cur.clip.source &&
      prev.endFrame === cur.startFrame &&
      Math.abs(prev.sourceOut - cur.sourceIn) < CONTINUITY_S
    ) {
      cur.continuesPrev = true;
      cur.cutAtStart = false;
      prev.cutAtEnd = false;
    }
  }
  return spans;
}

/**
 * A key of its own for each graphic (the EDL does not require their ids to be unique): its id,
 * then `id#2`, `id#3`… for the next ones bearing it. No id holds a `#`.
 */
export function graphicKeys<G extends { id: string }>(graphics: readonly G[]): Map<G, string> {
  const seen = new Map<string, number>();
  return new Map(
    graphics.map((g) => {
      const n = (seen.get(g.id) ?? 0) + 1;
      seen.set(g.id, n);
      return [g, n === 1 ? g.id : `${g.id}#${n}`];
    }),
  );
}
