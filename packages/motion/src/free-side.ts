import type { AnalyzerResults, Edl } from "@cutkiller/core";

/** Side of a wide frame where something can sit beside the speaker; undefined when there is no room. */
export type FreeSide = (fromFrame: number, toFrame: number) => "left" | "right" | undefined;

/** Share of the frame's width a card or a title needs beside the face. */
const ROOM = 0.45;

const quantile = (xs: readonly number[], q: number) =>
  [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))] as number;

/** The faces seen in the main shots under a span of the edit, with the scale of their shot. */
function* facesUnder(edl: Edl, subjects: AnalyzerResults["subjects"], fromFrame: number, toFrame: number) {
  const fps = edl.output.fps;
  for (const c of edl.video[0]?.clips ?? []) {
    const a = c.in + (Math.max(fromFrame, c.at) - c.at) / fps;
    const b = Math.min(c.out, c.in + (toFrame - c.at) / fps);
    if (b <= a) continue;
    for (const s of subjects?.[c.source]?.samples ?? []) {
      if (s.t < a - 0.5 || s.t > b + 0.5) continue;
      for (const f of s.faces) yield { f, scale: c.transform.scale };
    }
  }
}

/** Where the eyes are in a face box, from its top. */
const EYES = [0.2, 0.55] as const;

/**
 * Whether a line of text centred at `y`, `half` high on each side (fractions of the
 * frame), would cover the speaker's eyes under a span. The shots are as high as the
 * frame (a wide rush in a tall frame), zoomed about their centre.
 */
export function hidesEyes(
  edl: Edl,
  subjects: AnalyzerResults["subjects"],
  fromFrame: number,
  toFrame: number,
  y: number,
  half: number,
): boolean {
  const at = (v: number, scale: number) => 0.5 + (v - 0.5) * scale;
  const faces = [...facesUnder(edl, subjects, fromFrame, toFrame)];
  const hidden = faces.filter(
    ({ f, scale }) => y + half > at(f.y + EYES[0] * f.h, scale) && y - half < at(f.y + EYES[1] * f.h, scale),
  );
  return hidden.length > 0.2 * faces.length;
}

/**
 * Reads where the faces are in the shots under a span: the wider side of the face is
 * the free one. A face in the middle leaves no room on either side. Without a face
 * (voice over pictures, or no analysis), the right.
 */
export function freeSideOf(edl: Edl, subjects: AnalyzerResults["subjects"]): FreeSide {
  return (fromFrame, toFrame) => {
    const left: number[] = [];
    const right: number[] = [];
    for (const { f } of facesUnder(edl, subjects, fromFrame, toFrame)) {
      left.push(f.x);
      right.push(f.x + f.w);
    }
    if (left.length === 0) return "right";
    const roomLeft = quantile(left, 0.1);
    const roomRight = 1 - quantile(right, 0.9);
    if (Math.max(roomLeft, roomRight) < ROOM) return undefined;
    return roomRight >= roomLeft ? "right" : "left";
  };
}
