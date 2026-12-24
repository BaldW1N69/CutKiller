/**
 * Screens around the person: which illustration of the edit becomes several, and where they stand.
 */
import {
  type Box,
  clipEnd,
  type Edl,
  type Graphic,
  type PassContext,
  profileSafeArea,
} from "@cutkiller/core";
import { CAPTION_GAP, captionZone, faceBoxes } from "@cutkiller/motion";
import { PERSON_DRIFT } from "@cutkiller/render";

export type SpaceGraphic = Extract<Graphic, { type: "space" }>;
type Panel = Extract<SpaceGraphic["scene"], { model: "screens" }>["panels"][number];
type Picture = NonNullable<PassContext["illustrations"]>[number];
type Stand = Pick<SpaceGraphic["stand"], "shift" | "scale" | "x">;

/** Screens take this long to come in and be seen (s). */
const LEAST_S = 2;
/** No longer than what a person is cut out of (s). */
const MOST_S = 6;
/** Most screens at once. */
const MOST = 3;

/** The edit where an illustration gives way to screens with the same thing in them, before they are placed. */
export interface Swap {
  edl: Edl;
  graphic: SpaceGraphic;
  pictures: Picture[];
}

/**
 * The illustrations worth several screens, the best first: full-frame ones with other pictures of
 * the same thing, or, for the subject of the edit, of the subject. Each is already where it is said.
 */
export function swaps(edl: Edl, ctx: PassContext): Swap[] {
  const { fps } = edl.output;
  const known = ctx.illustrations ?? [];
  const placed = [
    ...edl.graphics.flatMap((g) =>
      g.type === "image" && g.style === "full"
        ? [{ id: g.id, src: g.src, from: g.fromFrame, to: g.toFrame, why: g.why, clip: false }]
        : [],
    ),
    ...edl.video.slice(1).flatMap((track) =>
      track.clips.map((c) => ({
        id: c.id,
        src: edl.sources[c.source]?.path ?? "",
        from: c.at,
        to: clipEnd(c, fps),
        why: c.why,
        clip: true,
      })),
    ),
  ];
  const shown = new Set(placed.map((p) => p.src));
  return placed
    .flatMap((slot) => {
      const seconds = (slot.to - slot.from) / fps;
      const own = known.find((i) => i.file === slot.src);
      if (!own || seconds < LEAST_S || seconds > MOST_S) return [];
      // What is shown elsewhere stays there.
      const others = known.filter((i) => i !== own && !shown.has(i.file));
      const same = others.filter((i) => i.term === own.term);
      const subject = own.topic ? others.filter((i) => i.topic && i.term !== own.term) : [];
      const pictures = [own, ...same, ...subject].slice(0, MOST);
      if (pictures.length < 2) return [];
      const id = `auto-space-${slot.id.replace(/^auto-/, "")}`;
      const graphic: SpaceGraphic = {
        id,
        type: "space",
        fromFrame: slot.from,
        toFrame: slot.to,
        ...(slot.why && { why: slot.why }),
        stand: { matte: "-", shift: 0, scale: 1, x: 0 },
        scene: { model: "screens", panels: [] },
      };
      return [{ edl: instead(edl, slot, graphic), graphic, pictures, topic: own.topic ?? 0, seconds }];
    })
    .sort((a, b) => b.pictures.length - a.pictures.length || b.topic - a.topic || b.seconds - a.seconds)
    .map(({ edl: swapped, graphic, pictures }) => ({ edl: swapped, graphic, pictures }));
}

/** The edit with a graphic in place of an illustration; the sound of the one goes with the other. */
function instead(edl: Edl, slot: { id: string; clip: boolean }, graphic: SpaceGraphic): Edl {
  const gone = slot.clip ? `cut:${slot.id}` : `graphic:${slot.id}`;
  const video = edl.video
    .map((t, i) => (i === 0 ? t : { ...t, clips: t.clips.filter((c) => c.id !== slot.id) }))
    .filter((t, i) => i === 0 || t.clips.length > 0);
  const used = new Set([
    ...video.flatMap((t) => t.clips.map((c) => c.source)),
    ...edl.audio.flatMap((t) => t.clips.map((c) => c.source)),
  ]);
  const own = edl.video.flatMap((t) => t.clips).find((c) => c.id === slot.id)?.source;
  return {
    ...edl,
    video,
    // The film of the illustration is in a screen now, not on the timeline.
    sources: Object.fromEntries(Object.entries(edl.sources).filter(([id]) => id !== own || used.has(id))),
    graphics: [...edl.graphics.filter((g) => slot.clip || g.id !== slot.id), graphic].sort(
      (a, b) => a.fromFrame - b.fromFrame,
    ),
    audio: edl.audio.map((t) => ({
      ...t,
      clips: t.clips.map((c) => (c.syncTo === gone ? { ...c, syncTo: `graphic:${graphic.id}` } : c)),
    })),
  };
}

/** Shape of a screen, of the picture it shows as near as can be (width / height). */
const SHAPE = { least: 0.75, most: 1.6, unknown: 1.5 };
const shapeOf = ({ video }: Picture) =>
  video ? Math.min(SHAPE.most, Math.max(SHAPE.least, video.width / video.height)) : SHAPE.unknown;

const meets = (a: Box, b: Box, air = 0) =>
  a.x < b.x + b.w + air && b.x < a.x + a.w + air && a.y < b.y + b.h + air && b.y < a.y + a.h + air;

/** The head around a face, hair and ears. */
const headOf = (f: Box): Box => ({ x: f.x - 0.12 * f.w, y: f.y - 0.3 * f.h, w: 1.24 * f.w, h: 1.3 * f.h });
/** How much of a box another one hides (0 → 1). */
const hiddenBy = (b: Box, by: Box): number => {
  const w = Math.min(b.x + b.w, by.x + by.w) - Math.max(b.x, by.x);
  const h = Math.min(b.y + b.h, by.y + by.h) - Math.max(b.y, by.y);
  return (Math.max(0, w) * Math.max(0, h)) / (b.w * b.h);
};

/** Largest box of this shape in w × h (fractions of the frame `ratio` times as wide as high). */
function within(w: number, h: number, shape: number, ratio: number): { w: number; h: number } {
  const wide = Math.min(w, (h * shape) / ratio);
  return { w: wide, h: (wide * ratio) / shape };
}

/** Most of a screen that the head hides; its largest width and height in a tall frame. */
const HIDDEN = 0.4;
const LARGEST = { w: 0.48, h: 0.27 };
/** How much lower the screen on the right stands than the one on the left, of the frame's height. */
const LOWER = 0.07;
const MARGIN = 0.04;
/** Least height of a screen in front of the shoulder, of the frame. */
const FRONT_LEAST = 0.1;

/**
 * Where the screens stand around a person who made room (`at`): over their head, on the right partly
 * behind it; and in a tall frame one in front of a shoulder, clear of the face and the captions.
 */
export function panelsAround(
  edl: Edl,
  ctx: PassContext,
  g: SpaceGraphic,
  pictures: readonly Picture[],
  at: Stand & { box: Box },
): Panel[] {
  const { width: W, height: H } = edl.output;
  const ratio = W / H;
  const { box, scale, shift, x } = at;
  const panel = (p: Picture, b: Box, front: boolean): Panel => ({
    src: p.file,
    ...(p.video && { in: p.video.in }),
    box: b,
    front,
    ...(p.credit && { credit: p.credit.slice(0, 300) }),
  });
  const tall = W < H;
  const last = scale * (1 + PERSON_DRIFT);
  const faces = (faceBoxes(edl, ctx.analysis, g.fromFrame, g.toFrame) ?? []).map((f) => ({
    x: 0.5 + (f.x - 0.5) * last + x,
    y: 1 + (f.y - 1) * last + shift,
    w: f.w * last,
    h: f.h * last,
  }));
  const over = (p: Picture, on: "left" | "right") => {
    if (!tall) {
      const size = within(0.6 * box.w, 0.72 * box.h, shapeOf(p), ratio);
      return panel(
        p,
        on === "left"
          ? { ...size, x: box.x, y: box.y }
          : { ...size, x: box.x + box.w - size.w, y: box.y + box.h - size.h },
        false,
      );
    }
    // The head goes in front: a part of it, never the most of the picture.
    const at = (w: number, lower: number): Box => {
      const size = within(w, LARGEST.h, shapeOf(p), ratio);
      return { ...size, x: on === "left" ? MARGIN : 1 - MARGIN - size.w, y: box.y + lower };
    };
    for (const lower of on === "right" ? [LOWER, LOWER / 2, 0] : [0])
      for (let w = LARGEST.w; w > 0.36; w -= 0.02) {
        const b = at(w, lower);
        if (Math.max(0, ...faces.map((f) => hiddenBy(b, headOf(f)))) <= HIDDEN) return panel(p, b, false);
      }
    return panel(p, at(0.3, 0), false);
  };
  const both = () => pictures.slice(0, 2).map((p, i) => over(p, i === 0 ? "left" : "right"));
  if (!tall) return both();
  const zone = captionZone(edl, ctx, g.fromFrame, g.toFrame);
  const floor = zone ? zone.y - CAPTION_GAP : 1 - profileSafeArea(ctx.profile).bottom - 0.02;
  // In front of the shoulder on the left: the platforms put their buttons on the right.
  const nearest = pictures.at(-1) as Picture;
  // Two pictures: one on each side of the person, and of the depth.
  const behind = pictures.length > 2 ? both() : pictures.slice(0, 1).map((p) => over(p, "right"));
  for (let w = 0.42; w >= 0.26; w -= 0.02) {
    const b = within(w, 1, shapeOf(nearest), ratio);
    const front = { ...b, x: MARGIN, y: floor - b.h };
    if (b.h < FRONT_LEAST) break;
    if (faces.some((f) => meets(front, f, 0.015)) || behind.some((p) => meets(front, p.box))) continue;
    return [...behind, panel(nearest, front, true)];
  }
  return both();
}
