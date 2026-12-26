import type { Analysis, AnalyzerResults, Box, Edl } from "@cutkiller/core";
import { faceBoxes } from "./zone";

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
export const EYES = [0.2, 0.55] as const;

/** Share of the samples where they may be covered: a head that goes past. */
export const EYES_SEEN = 0.2;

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
  return hidden.length > EYES_SEEN * faces.length;
}

/**
 * Reads where the faces are in the shots under a span: the wider side of the face is
 * the free one. A face in the middle leaves no room on either side. Without a face
 * (voice over pictures, or no analysis), the right.
 */
export function freeSideOf(edl: Edl, subjects: AnalyzerResults["subjects"]): FreeSide {
  return (fromFrame, toFrame) => {
    const faces = [...facesUnder(edl, subjects, fromFrame, toFrame)].map(({ f }) => f);
    return widerSide(faces);
  };
}

function widerSide(faces: readonly Pick<Box, "x" | "w">[]): ReturnType<FreeSide> {
  if (faces.length === 0) return "right";
  const roomLeft = quantile(
    faces.map((f) => f.x),
    0.1,
  );
  const roomRight =
    1 -
    quantile(
      faces.map((f) => f.x + f.w),
      0.9,
    );
  if (Math.max(roomLeft, roomRight) < ROOM) return undefined;
  return roomRight >= roomLeft ? "right" : "left";
}

/** The same with a theme: from the faces as they are on the frame, framing and camera moves included. */
export const framedSideOf =
  (edl: Edl, analysis: Analysis): FreeSide =>
  (fromFrame, toFrame) =>
    widerSide(faceBoxes(edl, analysis, fromFrame, toFrame) ?? []);

/** Middle of a counter above the eyes: under the interface, `sizeRel` high (fractions of the frame). */
export const aboveEyes = (top: number, sizeRel: number): number => top + sizeRel * 0.8;

/**
 * Where a counter goes without a theme: beside the speaker in a wide frame, when a face was seen
 * on one side (never on the hair); in a tall frame, where the face fills the middle, above the
 * eyes when it would cover them.
 */
export function counterPlace(
  edl: Edl,
  subjects: AnalyzerResults["subjects"],
  g: { y: number; sizeRel: number },
): (fromFrame: number, toFrame: number) => { x: number; y: number } {
  const freeSide = freeSideOf(edl, subjects);
  const wide = edl.output.width > edl.output.height;
  const seen = Object.values(subjects ?? {}).some((x) => x.samples.some((y) => y.faces.length));
  return (from, to) => {
    const side = wide && seen ? freeSide(from, to) : undefined;
    const covers = !wide && hidesEyes(edl, subjects, from, to, g.y, g.sizeRel / 2);
    return {
      x: side === "left" ? 0.27 : side === "right" ? 0.73 : 0.5,
      y: covers ? aboveEyes(edl.output.captions.safeArea.top, g.sizeRel) : g.y,
    };
  };
}
