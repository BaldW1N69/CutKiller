/**
 * Where a graphic can stand: the faces as they are on the frame, the captions on screen,
 * the platform's interface, and the largest box left between them.
 */
import {
  type Analysis,
  type Box,
  clipEnd,
  clipRect,
  type Edl,
  type Face,
  type Margins,
  type PassContext,
  profileSafeArea,
  sortedClips,
  type VideoClip,
  type Window,
} from "@cutkiller/core";
import { MotionTimeline } from "./timeline";

/** Kept around a face, in sizes of it: hair, chin, and the movement between two samples. */
const FACE_MARGIN = 0.12;
/** Kept above and below the captions, as a fraction of the frame's height. */
export const CAPTION_GAP = 0.01;
/** Obstacles are rounded outwards to this: a still face is one obstacle, not one per sample. */
const GRID = 200;
/** Largest box, in shorter sides of the frame: a graphic over the shot leaves it visible. */
const LARGEST = { w: 1.2, h: 0.75 };

/** Built once per edit: a long edit asks for hundreds of boxes. */
const timelines = new WeakMap<Edl["video"], { of: Edl; timeline: MotionTimeline }>();
function timelineOf(edl: Edl): MotionTimeline {
  const kept = timelines.get(edl.video);
  if (kept && kept.of.keyframes === edl.keyframes && kept.of.sources === edl.sources) return kept.timeline;
  const timeline = new MotionTimeline(edl, []);
  timelines.set(edl.video, { of: edl, timeline });
  return timeline;
}

/** Position on the frame of a point of the source (both as fractions), at frame f. */
function projection(
  edl: Edl,
  timeline: MotionTimeline,
  clip: VideoClip,
  seen: { width: number; height: number },
  /** The layers are those of this frame, placed as they are at `t`. */
  f: number,
  t = f,
): (x: number, y: number) => [number, number] {
  const { width: W, height: H } = edl.output;
  const rect = clipRect(edl, clip);
  const source = edl.sources[clip.source];
  const [iw, ih] = source?.width && source.height ? [source.width, source.height] : [seen.width, seen.height];
  // What the decoder keeps of the source, and the size it is drawn at.
  let kept = { x: 0, y: 0, w: iw, h: ih };
  let drawn: [number, number] = [rect.w, rect.h];
  const framing = timeline.framing(clip);
  if (framing) {
    kept = framing.band;
    drawn = [kept.w * framing.outPerSrc, kept.h * framing.outPerSrc];
  } else if (clip.fit === "contain") {
    const k = Math.min(rect.w / iw, rect.h / ih);
    drawn = [iw * k, ih * k];
  } else {
    const { scale, x, y } = clip.transform;
    const [cw, ch] = [Math.min(iw, (ih * rect.w) / rect.h), Math.min(ih, (iw * rect.h) / rect.w)];
    const [w, h] = [cw / scale, ch / scale];
    const at = (middle: number, size: number, full: number) =>
      Math.min(Math.max(middle - size / 2, 0), full - size);
    kept = { x: at(iw / 2 + x * cw, w, iw), y: at(ih / 2 + y * ch, h, ih), w, h };
  }
  // Raised as it is decoded: before the animations, in shares of the picture.
  const raise = clip.fit === "cover" ? (clip.raise ?? 0) : 0;
  const state = timeline
    .layersAt(f)
    .find((l) => l.clip.id === clip.id)
    ?.state(t) ?? { x: 0, y: 0, scale: 1 };
  return (x, y) => [
    (rect.x + rect.w / 2) / W + state.x + (state.scale * drawn[0] * ((x * iw - kept.x) / kept.w - 0.5)) / W,
    (rect.y + rect.h / 2) / H +
      state.y +
      (state.scale * drawn[1] * ((y * ih - kept.y) / kept.h - 0.5 - raise)) / H,
  ];
}

/** Position on the frame of a point of a shot's source, at time `t` of frame `f` (see `projection`). */
export const placeOf = (edl: Edl, clip: VideoClip, f: number, t = f) =>
  projection(edl, timelineOf(edl), clip, { width: edl.output.width, height: edl.output.height }, f, t);

/** Position on the frame of a point of the source, when the picture stands in a window. */
export const placeIn =
  ({ box, view }: Window) =>
  (x: number, y: number): [number, number] => [
    box.x + ((x - view.x) / view.w) * box.w,
    box.y + ((y - view.y) / view.h) * box.h,
  ];

/** Whether a clip is alone on screen at frame `f`: no other picture over it, no transition. */
export const aloneAt = (edl: Edl, clip: VideoClip, f: number): boolean => {
  const layers = timelineOf(edl).layersAt(f);
  return layers.length === 1 && layers[0]?.clip.id === clip.id;
};

/**
 * The faces of the shots on screen from frame `from` to `to` (excluded), where they are on
 * the frame at every sample, framing and camera moves included; what is out of the frame is
 * left out. Undefined when the faces of one of these shots are not known. `instead`: where a point
 * of the source is instead, whatever the framing of the shots.
 */
export function faceBoxes(
  edl: Edl,
  analysis: Analysis,
  from: number,
  to: number,
  instead?: (x: number, y: number) => [number, number],
): Box[] | undefined {
  const { fps } = edl.output;
  const timeline = timelineOf(edl);
  const out: Box[] = [];
  // The main track, and the cells the other tracks fill.
  const clips = edl.video.flatMap((track, i) =>
    sortedClips(track.clips).filter((c) => i === 0 || c.box !== undefined),
  );
  for (const clip of clips) {
    const [first, last] = [Math.max(from, clip.at), Math.min(to, clipEnd(clip, fps)) - 1];
    if (first > last) continue;
    const seen = analysis.subjects?.[clip.source];
    if (!seen) return undefined;
    const step = fps / seen.sampleFps;
    const placed = seen.samples.map((s) => ({ faces: s.faces, f: clip.at + (s.t - clip.in) * fps }));
    let samples = placed.filter((s) => s.f > first - step && s.f < last + step);
    if (clip.freeze) {
      // One picture, that of the in point, all along: its faces at every step of the window.
      const held = placed.find((s) => Math.abs(s.f - clip.at) <= step);
      const times = [last];
      for (let f = first; f < last; f += step) times.push(f);
      samples = held ? times.map((f) => ({ faces: held.faces, f })) : [];
    }
    if (samples.length === 0) return undefined;
    for (const { faces, f } of samples) {
      if (faces.length === 0) continue;
      // The picture moves between two samples too.
      for (const at of new Set(
        [f - step / 2, f, f + step / 2].map((x) => Math.min(last, Math.max(first, x))),
      )) {
        const place = instead ?? projection(edl, timeline, clip, seen, at);
        for (const face of faces) {
          const box = onFrame(place, face, clip.box ? clipRect(edl, clip) : undefined, edl.output);
          if (box) out.push(box);
        }
      }
    }
  }
  return out;
}

/** A face as it shows: what is out of the frame, or of its cell, is cut off. */
function onFrame(
  place: (x: number, y: number) => [number, number],
  face: Face,
  cell: { x: number; y: number; w: number; h: number } | undefined,
  { width: W, height: H }: { width: number; height: number },
): Box | undefined {
  const [left, top] = cell ? [cell.x / W, cell.y / H] : [0, 0];
  const [right, bottom] = cell ? [(cell.x + cell.w) / W, (cell.y + cell.h) / H] : [1, 1];
  const [ax, ay] = place(face.x, face.y);
  const [bx, by] = place(face.x + face.w, face.y + face.h);
  const [x0, y0] = [Math.max(left, ax), Math.max(top, ay)];
  const [x1, y1] = [Math.min(right, bx), Math.min(bottom, by)];
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : undefined;
}

/**
 * The band of the frame the captions on screen from `from` to `to` may take: as wide as they
 * can be, as high as their style makes them. Undefined when there is none.
 */
export function captionZone(edl: Edl, ctx: PassContext, from: number, to: number): Box | undefined {
  const { safeArea, placement } = edl.output.captions;
  let [top, bottom] = [1, 0];
  for (const c of edl.captions) {
    if (c.fromFrame >= to || c.toFrame <= from) continue;
    const style = (ctx.presets?.resolve(c.style).params ?? {}) as {
      sizeRel?: number;
      lineHeight?: number;
      stroke?: { widthRel?: number };
    };
    const lines = Math.max(...c.words.map((w) => w.line)) + 1;
    // Accents and descenders take 1.25 em; an entry springs a little past its size.
    const ems = (lines - 1) * (style.lineHeight ?? 1.25) + 1.25 + (style.stroke?.widthRel ?? 0.2);
    const h = (style.sizeRel ?? 0.05) * ems;
    const half = (h * 1.08) / 2;
    const y = c.y ?? (placement.anchor === "center" ? placement.y : placement.y - h / 2);
    const middle = Math.min(Math.max(y, safeArea.top + half), 1 - safeArea.bottom - half);
    top = Math.min(top, middle - half);
    bottom = Math.max(bottom, middle + half);
  }
  if (bottom <= top) return undefined;
  [top, bottom] = [Math.max(0, top), Math.min(1, bottom)];
  return { x: safeArea.left, y: top, w: 1 - safeArea.left - safeArea.right, h: bottom - top };
}

/** Whether two boxes share some of the frame. */
export const boxesMeet = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w - 1e-9 && b.x < a.x + a.w - 1e-9 && a.y < b.y + b.h - 1e-9 && b.y < a.y + a.h - 1e-9;

/** What a graphic must not touch from `from` to `to`, margins included; undefined without the faces. */
export function obstacles(edl: Edl, ctx: PassContext, from: number, to: number): Box[] | undefined {
  const faces = faceBoxes(edl, ctx.analysis, from, to);
  if (!faces) return undefined;
  const found = new Map<string, Box>();
  for (const f of faces) {
    const [mx, my] = [FACE_MARGIN * f.w, FACE_MARGIN * f.h];
    const x = Math.floor((f.x - mx) * GRID) / GRID;
    const y = Math.floor((f.y - my) * GRID) / GRID;
    const w = Math.ceil((f.x + f.w + mx) * GRID) / GRID - x;
    const h = Math.ceil((f.y + f.h + my) * GRID) / GRID - y;
    found.set([x, y, w, h].join(), { x, y, w, h });
  }
  const captions = captionZone(edl, ctx, from, to);
  return [
    ...found.values(),
    ...(captions ? [{ ...captions, y: captions.y - CAPTION_GAP, h: captions.h + 2 * CAPTION_GAP }] : []),
  ];
}

/** Whether nothing that matters is behind this box from `from` to `to`: no known face, caption or interface. */
export function clearOf(edl: Edl, ctx: PassContext, from: number, to: number, box: Box): boolean {
  return obstacles(edl, ctx, from, to)?.every((b) => !boxesMeet(b, box)) ?? false;
}

/**
 * The largest box of this shape (`aspect`: width / height, in pixels) that touches no face, no
 * caption of `edl` and none of the platform's interface from `from` to `to`, in the middle of
 * the room it has. Undefined when there is no room, or when the faces are not known.
 */
export function freeBox(
  edl: Edl,
  ctx: PassContext,
  from: number,
  to: number,
  aspect: number,
): Box | undefined {
  const blocks = obstacles(edl, ctx, from, to);
  if (!blocks) return undefined;
  const { width: W, height: H } = edl.output;
  const side = Math.min(W, H);
  const safe: Margins = profileSafeArea(ctx.profile);
  const [left, right] = [safe.left, 1 - safe.right];
  const [top, bottom] = [safe.top, 1 - safe.bottom];
  const xs = [...new Set([left, right, ...blocks.flatMap((b) => [b.x, b.x + b.w])])]
    .filter((x) => x >= left && x <= right)
    .sort((a, b) => a - b);
  let best: Box | undefined;
  const offer = (x0: number, x1: number, y0: number, y1: number) => {
    const w = Math.min((x1 - x0) * W, (y1 - y0) * H * aspect, LARGEST.w * side, LARGEST.h * side * aspect);
    if (w <= (best?.w ?? 0) * W + 1e-6) return;
    const [bw, bh] = [w / W, w / aspect / H];
    best = { x: (x0 + x1 - bw) / 2, y: (y0 + y1 - bh) / 2, w: bw, h: bh };
  };
  for (const [i, x0] of xs.entries())
    for (const x1 of xs.slice(i + 1)) {
      let y = top;
      const between = blocks
        .filter((b) => b.x < x1 - 1e-9 && b.x + b.w > x0 + 1e-9)
        .sort((a, b) => a.y - b.y);
      for (const b of between) {
        if (b.y > y) offer(x0, x1, y, Math.min(b.y, bottom));
        y = Math.max(y, b.y + b.h);
      }
      if (y < bottom) offer(x0, x1, y, bottom);
    }
  return best;
}

/** Share of the width free of the interface that a graphic in full takes: its longest line fills it. */
const FULL_WIDTH = 0.88;

/**
 * Where a graphic that takes the frame is: all of it inside the interface's margins, as near the
 * middle of the frame as they allow, or the larger side of the captions that stay on screen
 * meanwhile (`captionZone`).
 */
export function fullBox(profile: PassContext["profile"], captions?: Box): Box {
  const safe = profileSafeArea(profile);
  const w = FULL_WIDTH * (1 - safe.left - safe.right);
  const x = Math.min(Math.max((1 - w) / 2, safe.left), 1 - safe.right - w);
  const box = { x, y: safe.top, w, h: 1 - safe.top - safe.bottom };
  if (!captions) return box;
  const bottom = box.y + box.h;
  const above = Math.min(bottom, captions.y - CAPTION_GAP);
  const below = Math.max(box.y, captions.y + captions.h + CAPTION_GAP);
  return above - box.y >= bottom - below
    ? { ...box, h: Math.max(0, above - box.y) }
    : { ...box, y: below, h: bottom - below };
}
