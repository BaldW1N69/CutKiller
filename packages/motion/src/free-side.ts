import type { AnalyzerResults, Edl } from "@cutkiller/core";

/** Side of a wide frame where something can sit beside the speaker; undefined when there is no room. */
export type FreeSide = (fromFrame: number, toFrame: number) => "left" | "right" | undefined;

/** Share of the frame's width a card or a title needs beside the face. */
const ROOM = 0.45;

const quantile = (xs: readonly number[], q: number) =>
  [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))] as number;

/**
 * Reads where the faces are in the shots under a span: the wider side of the face is
 * the free one. A face in the middle leaves no room on either side. Without a face
 * (voice over pictures, or no analysis), the right.
 */
export function freeSideOf(edl: Edl, subjects: AnalyzerResults["subjects"]): FreeSide {
  const fps = edl.output.fps;
  const clips = edl.video[0]?.clips ?? [];
  return (fromFrame, toFrame) => {
    const left: number[] = [];
    const right: number[] = [];
    for (const c of clips) {
      const a = c.in + (Math.max(fromFrame, c.at) - c.at) / fps;
      const b = Math.min(c.out, c.in + (toFrame - c.at) / fps);
      if (b <= a) continue;
      for (const s of subjects?.[c.source]?.samples ?? []) {
        if (s.t < a - 0.5 || s.t > b + 0.5) continue;
        for (const f of s.faces) {
          left.push(f.x);
          right.push(f.x + f.w);
        }
      }
    }
    if (left.length === 0) return "right";
    const roomLeft = quantile(left, 0.1);
    const roomRight = 1 - quantile(right, 0.9);
    if (Math.max(roomLeft, roomRight) < ROOM) return undefined;
    return roomRight >= roomLeft ? "right" : "left";
  };
}
