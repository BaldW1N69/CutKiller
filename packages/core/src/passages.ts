import type { StyleProfile } from "./profile";

/** A stretch of the edit that behaves otherwise than the rest of the video. */
export interface Passage {
  fromFrame: number;
  toFrame: number;
  style: string;
}

type Passages = { passages?: readonly Passage[] | undefined };

/** The behaviour of the passage this frame is in, if it is in one. */
export const styleAt = (edl: Passages, frame: number): string | undefined =>
  edl.passages?.find((p) => frame >= p.fromFrame && frame < p.toFrame)?.style;

/** The profile as it applies at this frame: that of the video, with what its passage changes. */
export function profileAt(profile: StyleProfile, edl: Passages, frame: number): StyleProfile {
  const name = styleAt(edl, frame);
  const style = name === undefined ? undefined : profile.styles[name];
  if (!style) return profile;
  const { transitions, ...motion } = style.motion;
  const levels = [...(style.motion.punchLevels ?? []), ...(style.montage.zoomCutLevels ?? [])];
  const [low, high] = profile.montage.punchInScale;
  const [margin, widest] = profile.montage.wordMarginMs;
  return {
    ...profile,
    // Its cuts and punch-ins are judged by its own limits, and by those of the video where
    // it keeps what was already there.
    montage: {
      ...profile.montage,
      ...(style.montage as Partial<StyleProfile["montage"]>),
      punchInScale: [Math.min(low, ...levels), Math.max(high, ...levels)],
      wordMarginMs: [Math.min(margin, style.montage.wordMarginMs?.[0] ?? margin), widest],
    },
    motion: {
      ...profile.motion,
      ...(motion as Partial<StyleProfile["motion"]>),
      transitions: {
        ...profile.motion.transitions,
        ...(transitions as Partial<StyleProfile["motion"]["transitions"]>),
      },
    },
    graphics: {
      ...profile.graphics,
      motion: {
        ...profile.graphics.motion,
        ...(style.graphics as Partial<StyleProfile["graphics"]["motion"]>),
      },
    },
  };
}

const seconds = (text: string): number =>
  /^(\d+:)?\d+(\.\d+)?$/.test(text)
    ? text.split(":").reduce((total, part) => total * 60 + Number(part), 0)
    : Number.NaN;

/**
 * `12-20=dynamic` or `0:12-0:20=dynamic`, times of the finished video, into frames.
 * Passages must be known behaviours and must not overlap.
 */
export function readPassages(texts: readonly string[], profile: StyleProfile, fps: number): Passage[] {
  const names = Object.keys(profile.styles).join(", ");
  const passages = texts.map((text) => {
    const [, from = "", to = "", style = ""] = /^([\d:.]+)-([\d:.]+)=([a-z0-9-]+)$/.exec(text.trim()) ?? [];
    const fromFrame = Math.round(seconds(from) * fps);
    const toFrame = Math.round(seconds(to) * fps);
    if (!(toFrame > fromFrame) || !profile.styles[style])
      throw new Error(`passage "${text}" : attendu début-fin=style (secondes ou m:ss), style parmi ${names}`);
    return { fromFrame, toFrame, style };
  });
  passages.sort((a, b) => a.fromFrame - b.fromFrame);
  if (passages.some((p, k) => k > 0 && p.fromFrame < (passages[k - 1] as Passage).toFrame))
    throw new Error("deux passages se chevauchent");
  return passages;
}
