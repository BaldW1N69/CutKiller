/**
 * How two shots join: a straight cut, unless what is seen on each side carries the eye across.
 * Measured by the worker `joins`, half a second before the cut and half a second after.
 */

import type { VideoClip } from "@cutkiller/core";
import { clipEnd, type Edl, type JoinSeen, type JoinSide, type PassContext, tr } from "@cutkiller/core";

export type Heading = "left" | "right" | "up" | "down";

/** Frame widths per second: slower, the picture counts as still. */
const MOVES = 0.1;
/** Fast enough to sweep a still shot away on its own. */
const FAST = 0.35;

export interface Move {
  heading: Heading;
  speed: number;
  by: "camera" | "subject";
}

const headingOf = ([x, y]: readonly [number, number]): Heading =>
  Math.abs(x) >= Math.abs(y) ? (x > 0 ? "right" : "left") : y > 0 ? "down" : "up";

/** Where a side goes on screen: its camera, else a subject on its way out (before a cut) or in (after). */
export function moveOf(side: JoinSide, when: "before" | "after", zoomed = 1): Move | undefined {
  const camera = Math.hypot(...side.camera) * zoomed;
  if (camera >= MOVES) return { heading: headingOf(side.camera), speed: camera, by: "camera" };
  if (!side.subject) return undefined;
  const { move, at } = side.subject;
  const speed = Math.hypot(...move) * zoomed;
  if (speed < MOVES) return undefined;
  const heading = headingOf(move);
  const along =
    heading === "left" ? 1 - at[0] : heading === "right" ? at[0] : heading === "up" ? 1 - at[1] : at[1];
  // Swept off from the wrong half, it would be pulled back or run past its way in.
  return (when === "before" ? along >= 0.5 : along <= 0.5) ? { heading, speed, by: "subject" } : undefined;
}

export type Join =
  /** The eye is carried: pass by, in this direction. The strongest are kept when they are too close. */
  | { kind: "carry"; heading: Heading; strength: number; why: string }
  /** Nothing carries it, nothing stands in the way. */
  | { kind: "still"; why: string }
  /** The two sides pull apart: any passage would show it. */
  | { kind: "clash"; why: string };

const said: Record<Heading, () => string> = {
  left: () => tr("left", "gauche"),
  right: () => tr("right", "droite"),
  up: () => tr("up", "haut"),
  down: () => tr("down", "bas"),
};
const whose = (m: Move) => (m.by === "camera" ? tr("the picture", "l'image") : tr("the subject", "le sujet"));

export function joinOf(seen: JoinSeen, zoomed: readonly [number, number] = [1, 1]): Join {
  const a = moveOf(seen.before, "before", zoomed[0]);
  const b = moveOf(seen.after, "after", zoomed[1]);
  if (a && b) {
    if (a.heading === b.heading)
      return {
        kind: "carry",
        heading: a.heading,
        strength: 1 + Math.min(a.speed, b.speed),
        why: tr(`both go ${said[a.heading]()}`, `les deux plans vont vers : ${said[a.heading]()}`),
      };
    return {
      kind: "clash",
      why: tr(
        `one goes ${said[a.heading]()}, the other ${said[b.heading]()}`,
        `l'un va vers : ${said[a.heading]()}, l'autre vers : ${said[b.heading]()}`,
      ),
    };
  }
  const m = a ?? b;
  if (m && m.speed >= FAST)
    return {
      kind: "carry",
      heading: m.heading,
      strength: Math.min(1, m.speed),
      why: tr(
        `${whose(m)} goes fast to the ${said[m.heading]()}`,
        `${whose(m)} file vers : ${said[m.heading]()}`,
      ),
    };
  return {
    kind: "still",
    why: m
      ? tr("too slow to carry the eye", "trop lent pour porter le regard")
      : tr("nothing moves across the cut", "rien ne bouge de part et d'autre"),
  };
}

/** How much larger than in its source a clip shows a move: a wide rush cropped to a tall frame. */
export function enlarged(clip: VideoClip, edl: Edl, ctx: Pick<PassContext, "analysis">): number {
  const probe = ctx.analysis.sources[clip.source];
  if (!probe?.width || !probe.height || clip.fit !== "cover") return clip.transform.scale;
  const ratio = probe.width / probe.height / (edl.output.width / edl.output.height);
  return Math.max(1, ratio) * clip.transform.scale;
}

/** Cuts of the main track where one shot follows another without a hole. */
export function cutsOf(clips: readonly VideoClip[], fps: number): [VideoClip, VideoClip][] {
  return clips.flatMap((c, k) => {
    const prev = clips[k - 1];
    return prev && Math.abs(clipEnd(prev, fps) - c.at) <= 1 ? [[prev, c] as [VideoClip, VideoClip]] : [];
  });
}
