/**
 * Sets the strongest titles of an edit in the depth of the shot: the person is cut out of the
 * pictures (worker `matte`), and the words placed around their head as it is measured there.
 * Whatever is missing or in doubt, a title stays as it was: never an error.
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { runWorker } from "@cutkiller/analyze";
import {
  type Aside,
  type Box,
  cardOf,
  clipEnd,
  type Depth,
  type Edl,
  type Graphic,
  type In3d,
  motionText,
  type PassContext,
  profileSafeArea,
  sortedClips,
  type ThemeParams,
  tr,
  type VideoClip,
} from "@cutkiller/core";
import { confinePath } from "@cutkiller/media";
import {
  aloneAt,
  asideLines,
  CAMERA,
  CAPTION_GAP,
  captionZone,
  type DepthGraphic,
  depthLines,
  depthSpans,
  faceBoxes,
  isDepthGraphic,
  matteName,
  nearAtTail,
  onFeatures,
  placeIn,
  placeOf,
  repeated,
  resolveTransitions,
} from "@cutkiller/motion";
import { inkOfLine, PERSON_DRIFT } from "@cutkiller/render";
import { PresetRegistry, themeOf } from "@cutkiller/style";
import { panelsAround, type SpaceGraphic, swaps } from "./around";
import { heard, thingBox, things } from "./things";

/** What the worker `matte` measures. */
export interface Matte {
  frames: number;
  /** For some of the frames, where the person starts in each column of the source (1: not there). */
  profiles: { frame: number; top: number[] }[];
  cover: number;
  coverMin: number;
  doubt: number;
  flicker: number;
}

/** One title in this many, at most, and never two in a row: it is the strong moment of a stretch. */
const ONE_IN = 3;
/** No longer nor shorter than this (s): cutting a person out takes some 0.4 s a picture. */
const LENGTH_S = [1.2, 6] as const;
/** Longest drawing set in the shot (s), for the same reason. */
const ASIDE_S = 8;
/** Past these, the outline is not to be trusted. */
const DOUBT = 0.12;
const FLICKER = 0.02;
/** How much of the strong words the person hides: enough to be seen in front, never more than a quarter. */
const HIDDEN = { least: 0.07, wanted: 0.15, most: 0.24 };
/** In a view that comes nearer, no letter loses more of its height than this to the head: it is still read. */
const DEEPEST = 0.34;
/** Then a round head only touches the words. */
const TOUCHED = 0.03;
/** Most the person comes down, as a fraction of the frame's height. */
const DOWN = 0.26;
/** Most they come up, a face that fills the frame leaving no room for the captions under it. */
const UP = 0.13;
/** How far they step back for larger words; and, a face that fills the frame, for any room at all. */
const BACK = 0.72;
const FURTHEST = 0.54;
/** Sizes of the lines, as fractions of the frame's height: tall frame, wide frame. */
const SIZES = {
  tall: { hero: 0.17, lead: 0.042, tail: 0.1, least: 0.036 },
  wide: { hero: 0.34, lead: 0.06, tail: 0.13, least: 0.055 },
};
const HERO_WIDTH = 0.9;
const LINE_WIDTH = 0.7;
/** The end of a title moves to a cut this near (frames at 30 a second). */
const NEAR_CUT = 8;

const said = (g: Standing) =>
  g.type === "space"
    ? (g.why?.note ?? g.id)
    : g.type === "title"
      ? g.lines.flatMap((l) => l.words.map((w) => w.text)).join(" ")
      : g.content.model === "headline"
        ? g.content.lines.map((l) => l.text).join(" ")
        : motionText(g.content).join(" ");

/** What can be set in the shot with its person. */
type Drawn = Extract<Graphic, { type: "title" | "motion" }>;
type Span = Pick<Drawn, "fromFrame" | "toFrame">;
type Standing = Drawn | SpaceGraphic;
type Leave = NonNullable<Depth["leave"]>;

/**
 * A drawing that a cut can take away ends on it, when one comes about there; or, when a transition
 * plays there, as that begins, leaving the way the pictures go.
 */
export function toCut<G extends Standing>(edl: Edl, g: G, presets: PresetRegistry): G & { leave?: Leave } {
  const { fps } = edl.output;
  const near = (NEAR_CUT * fps) / 30;
  const passages = resolveTransitions(edl, presets);
  const ends = sortedClips(edl.video[0]?.clips ?? []).map((c) => {
    const at = clipEnd(c, fps);
    const passage = passages.find((t) => t.atFrame === at);
    const way = passage && "direction" in passage.params ? (passage.params.direction as Leave) : undefined;
    return { at: passage ? Math.min(at, passage.window[0]) : at, way };
  });
  const next = ends
    .filter((e) => Math.abs(e.at - g.toFrame) <= near)
    .sort((a, b) => Math.abs(a.at - g.toFrame) - Math.abs(b.at - g.toFrame))[0];
  if (!next) return g;
  const { at: cut, way } = next;
  const leave: { leave?: Leave } = way ? { leave: way } : {};
  if (cut === g.toFrame) return { ...g, ...leave };
  const taken = edl.graphics.some(
    (o) => o !== g && o.id !== g.id && o.fromFrame < cut && o.toFrame > g.fromFrame,
  );
  const longer = !taken && (cut > g.toFrame || cut - g.fromFrame >= 0.85 * (g.toFrame - g.fromFrame));
  return longer ? ({ ...g, ...leave, toFrame: cut } as G & { leave?: Leave }) : g;
}

/**
 * The person keeps their size under a drawing they stand in front of: the zoom that hides a jump cut
 * would throw their head over its words. A cut under it holds the framing it began with.
 */
export function steady(edl: Edl, g: Span): Edl {
  const [first, ...next] = (depthSpans(edl, g.fromFrame, g.toFrame) ?? []).map((s) => s.clip);
  if (!first) return edl;
  const { scale } = first.transform;
  const moved = new Set(
    next.filter((c) => c.source === first.source && c.transform.scale !== scale).map((c) => c.id),
  );
  if (moved.size === 0) return edl;
  const hold = (c: VideoClip): VideoClip =>
    moved.has(c.id) ? { ...c, transform: { ...c.transform, scale } } : c;
  return { ...edl, video: edl.video.map((t, i) => (i === 0 ? { ...t, clips: t.clips.map(hold) } : t)) };
}

/** One person, alone on screen in the main track, all along. */
export function onePerson(edl: Edl, ctx: PassContext, g: Span): boolean {
  const spans = depthSpans(edl, g.fromFrame, g.toFrame);
  if (!spans) return false;
  const sources = new Set(spans.map((s) => s.clip.source));
  if (sources.size !== 1) return false;
  for (const s of spans) {
    if (edl.sources[s.clip.source]?.still || edl.sources[s.clip.source]?.role === "broll") return false;
    for (let f = s.from; f < s.from + s.frames; f++) if (!aloneAt(edl, s.clip, f)) return false;
    const seen = ctx.analysis.subjects?.[s.clip.source]?.samples.filter(
      (x) => x.t >= s.start - 0.2 && x.t <= s.start + s.frames / edl.output.fps + 0.2,
    );
    if (!seen?.length || seen.some((x) => x.faces.length > 1)) return false;
    if (seen.filter((x) => x.faces.length === 1).length < 0.8 * seen.length) return false;
  }
  return true;
}

/** Whether a shot stands in a window: its person ends at its edge, they cannot stand in the frame. */
export const inWindow = (spans: readonly { clip: VideoClip }[]) => spans.some((s) => s.clip.surround);
const tooClose = () => tr("the face is too close", "le visage est trop près");

/** Where a height of the frame goes with the person. */
const down = (y: number, scale: number, shift: number) => 1 + (y - 1) * scale + shift;

/** Where the person is in the frame, column after column, and how small they can be made. */
function outlinesOf(
  edl: Edl,
  g: Span,
  spans: ReturnType<typeof depthSpans> & object,
  matte: Pick<Matte, "profiles">,
) {
  // Where the person starts from the top, at each point across the frame, in the shot as it is.
  const outlines = matte.profiles.map(({ frame, top }) => {
    const f = g.fromFrame + frame;
    const span = spans.find((s) => f >= s.from && f < s.from + s.frames) ?? spans.at(-1);
    const place = placeOf(edl, (span as (typeof spans)[number]).clip, f);
    return top.map((y, i) => ({ at: place((i + 0.5) / top.length, y), body: y < 1 }));
  });
  if (outlines.length === 0) return undefined;
  // What the rush holds on each side: no further back than what shows its edge through the person.
  const reach = Math.min(
    ...outlines.flatMap((o) => [0.5 - (o[0]?.at[0] ?? 0), (o.at(-1)?.at[0] ?? 1) - 0.5]),
  );
  const cutOff = outlines.some((o) => o[0]?.body || o.at(-1)?.body);
  return { outlines, furthest: cutOff ? Math.max(FURTHEST, 0.5 / reach) : FURTHEST };
}

/**
 * Where the words stand, how far the person steps back and comes down; or why it cannot be.
 * The person stays as large as they can.
 */
export function depthPlace(
  edl: Edl,
  ctx: PassContext,
  g: DepthGraphic,
  theme: ThemeParams,
  matte: Pick<Matte, "profiles">,
  /** The view goes around the person: they come nearer, and to each side. */
  camera = false,
): Omit<Depth, "matte"> | string {
  const { width: W, height: H, fps } = edl.output;
  const lines = depthLines(g, fps);
  const spans = depthSpans(edl, g.fromFrame, g.toFrame);
  const faces = faceBoxes(edl, ctx.analysis, g.fromFrame, g.toFrame);
  const nobody = tr("nobody is seen", "personne à l'image");
  if (!lines || !spans || !faces?.length) return nobody;
  if (inWindow(spans)) return tooClose();
  const size = SIZES[W < H ? "tall" : "wide"];
  const safe = profileSafeArea(ctx.profile);
  const seen = outlinesOf(edl, g, spans, matte);
  if (!seen) return nobody;
  const { outlines } = seen;
  // Seen from the side, they show no more of the edge of the rush.
  const furthest = Math.max(
    seen.furthest,
    camera && seen.furthest > FURTHEST ? seen.furthest * (1 + 2 * CAMERA.side) : 0,
  );
  const grown = 1 + PERSON_DRIFT + (camera ? CAMERA.near : 0);
  const met = camera ? 1 + nearAtTail(g, fps) : grown;

  const ink = inkOfLine(lines.hero.text, theme.accentFont, theme.tracking);
  const small = (text: string, most: number) => {
    const i = inkOfLine(text, theme.display, theme.tracking);
    const px = Math.min((LINE_WIDTH * W) / i.w, (most * H) / i.h);
    return { x: 0.5 - (i.w * px) / W / 2, w: (i.w * px) / W, h: (i.h * px) / H, px };
  };
  const px = Math.min((HERO_WIDTH * W) / ink.w, (size.hero * H) / ink.h);
  const hero = { x: 0.5 - (ink.w * px) / W / 2, w: (ink.w * px) / W, h: (ink.h * px) / H };
  const lead = lines.lead && small(lines.lead.text, size.lead);
  const air = 0.014;
  const top = safe.top + 0.012 + (lead ? lead.h + air : 0);
  const again = repeats(edl, g);
  const shown = { ...edl, captions: edl.captions.filter((c) => !again.includes(c.id)) };
  // The captions step aside for a title, not for an animation.
  const captions = g.type === "motion" ? captionZone(shown, ctx, g.fromFrame, g.toFrame) : undefined;
  const floor = captions ? captions.y - CAPTION_GAP : 1 - safe.bottom;
  const chin = Math.max(...faces.map((f) => f.y + f.h));

  /** Share of the strong words behind the person, at worst, with their top at `y`. */
  const hidden = (y: number, scale: number, shift: number) =>
    Math.max(
      ...outlines.map((points) => {
        const across = points.filter(({ at: [x] }) => Math.abs((x - 0.5) * scale) < hero.w / 2);
        const covered = across.reduce((sum, { at, body }) => {
          const from = body ? down(at[1], scale, shift) : 1;
          return sum + Math.min(1, Math.max(0, (y + hero.h - from) / hero.h));
        }, 0);
        return covered / Math.max(1, across.length);
      }),
    );
  /** Whether a letter is lost behind the head, once the view has come to them. */
  const lost = (y: number, scale: number, shift: number) =>
    camera &&
    outlines.some((points) =>
      points.some(
        ({ at: [x, head], body }) =>
          body &&
          Math.abs((x - 0.5) * scale) < hero.w / 2 &&
          y + hero.h - down(head, scale, shift) > DEEPEST * hero.h,
      ),
    );
  let best: { room: number; scale: number; shift: number; y: number; px: number } | undefined;
  for (let scale = 1; scale >= furthest - 1e-9; scale -= 0.02) {
    if (best && scale < BACK - 1e-9) break;
    // As large as at its end.
    const last = scale * grown;
    let shift = 0;
    while ((hidden(top, last, shift) > HIDDEN.wanted || lost(top, last, shift)) && shift < DOWN)
      shift += 0.005;
    // The face stays above the captions: no lower than that, higher if need be.
    shift = Math.min(shift, Math.max(-UP, floor - air - down(chin, scale * met, 0)));
    const room = floor - air - down(chin, scale * met, shift);
    if (room < -1e-9 || hidden(top, last, shift) > HIDDEN.most || lost(top, last, shift)) continue;
    // A head low in the frame: the words come down to it.
    let y = top;
    const reads = (at: number) => hidden(at, last, shift) < HIDDEN.wanted && !lost(at, last, shift);
    while (shift <= 0 && y < 0.45 && reads(y + 0.005)) y += 0.005;
    if (hidden(y, last, shift) < (camera ? TOUCHED : HIDDEN.least)) continue;
    const tail = lines.tail ? small(lines.tail.text, Math.min(size.tail, room)) : undefined;
    const found = { room, scale, shift, y, px: tail?.px ?? 0 };
    if (!best || found.px > best.px) best = found;
    // Large enough to read at once: no need to step back further.
    if (!lines.tail || (tail as { h: number }).h >= 0.75 * size.tail) break;
  }
  if (!best) return tr("no room around the face", "pas de place autour du visage");
  const { room, scale, shift, y } = best;
  const round = (b: { x: number; w: number; h: number }, at: number): Box => ({
    x: b.x,
    y: at,
    w: b.w,
    h: b.h,
  });
  const placed = {
    shift,
    scale,
    hero: round(hero, y),
    ...(lead && { lead: round(lead, y - air - lead.h) }),
  };
  if (!lines.tail) return placed;
  const tail = small(lines.tail.text, Math.min(size.tail, room));
  if (tail.px < size.least * H) return tr("no room under the face", "pas de place sous le visage");
  return { ...placed, tail: round(tail, floor - tail.h - 0.4 * (room - tail.h)) };
}

/** Air between the person and what stands beside them; room it is given past the least it needs. */
const ASIDE_AIR = 0.02;
const EASE = 1.6;
/** Side margin of what stands over the head, and height under which the platforms put their buttons. */
const ASIDE_MARGIN = 0.07;
const BUTTONS = 0.42;
/** Where the person's face goes across a wide frame, from its nearest edge. */
const THIRD = 0.27;

/** Shape and least size (in shorter sides) of what goes beside the person. */
const needs = (g: Standing) =>
  g.type === "space"
    ? // Screens go behind the head: they need less over it.
      { aspect: 1.6, w: 0.7, h: 0.13 }
    : g.type === "title"
      ? { aspect: 1.9, w: 0.5, h: 0.14 + 0.07 * asideLines(g.lines).length }
      : cardOf(g.content).room(g.content);

/**
 * Where a drawing stands in the shot: over the head of a person who steps back and comes down in
 * a tall frame, beside one who steps aside in a wide one; or why it cannot be.
 */
export function asidePlace(
  edl: Edl,
  ctx: PassContext,
  g: Standing,
  matte: Pick<Matte, "profiles">,
): Pick<Aside, "shift" | "scale" | "x" | "box"> | string {
  const { width: W, height: H } = edl.output;
  const spans = depthSpans(edl, g.fromFrame, g.toFrame);
  const faces = faceBoxes(edl, ctx.analysis, g.fromFrame, g.toFrame);
  if (spans && inWindow(spans)) return tooClose();
  const seen = spans && outlinesOf(edl, g, spans, matte);
  if (!faces?.length || !seen) return tr("nobody is seen", "personne à l'image");
  const { outlines, furthest } = seen;
  const safe = profileSafeArea(ctx.profile);
  const hides = g.type === "motion" ? g.hides : g.type === "space" ? [] : edl.captions.map((c) => c.id);
  const shown = { ...edl, captions: edl.captions.filter((c) => !hides.includes(c.id)) };
  const captions = captionZone(shown, ctx, g.fromFrame, g.toFrame);
  const floor = captions ? captions.y - CAPTION_GAP : 1 - safe.bottom;
  const least = needs(g);
  const side = Math.min(W, H);
  const wanted = { w: (least.w * side) / W, h: (least.h * side) / H };
  const chin = Math.max(...faces.map((f) => f.y + f.h));
  const points = outlines.flatMap((o) => o.filter((p) => p.body));
  if (W < H) {
    const top = safe.top + 0.012;
    // A thing is better large: the person goes further back for it when they can.
    const ease = g.type === "space" && g.scene.model === "object" ? 2.4 : EASE;
    const head = Math.min(...points.map((p) => p.at[1]));
    let best: { shift: number; scale: number; h: number } | undefined;
    for (let scale = 1; scale >= furthest - 1e-9; scale -= 0.02) {
      const last = scale * (1 + PERSON_DRIFT);
      const lowest = Math.min(DOWN, floor - 0.014 - down(chin, last, 0));
      // Around someone, nothing is worth the emptiness under a raised picture.
      if (lowest < (g.type === "space" ? 0 : -UP)) continue;
      // No lower than what it takes.
      const enough = top + ease * wanted.h + ASIDE_AIR - down(head, last, 0);
      const shift = Math.min(lowest, Math.max(0, enough));
      const h = down(head, last, shift) - ASIDE_AIR - top;
      if (h > (best?.h ?? 0)) best = { shift, scale, h };
      if (h >= ease * wanted.h - 1e-6) break;
    }
    if (!best || best.h < wanted.h) return tr("no room over the head", "pas de place au-dessus de la tête");
    const { shift, scale } = best;
    const h = Math.min(best.h, 1.8 * wanted.h);
    const y = top + 0.6 * (best.h - h);
    // The buttons of the platforms are lower, on the right: over them, the whole width serves.
    const w = 1 - 2 * (y + h < BUTTONS ? ASIDE_MARGIN : Math.max(safe.left, safe.right, ASIDE_MARGIN));
    // Near the head rather than against the top of the frame.
    return { shift, scale, x: 0, box: { x: (1 - w) / 2, y, w, h } };
  }
  const middle = faces.reduce((sum, f) => sum + f.x + f.w / 2, 0) / faces.length;
  const [y0, y1] = [safe.top + 0.02, floor - 0.02];
  const cut = [outlines.some((o) => o[0]?.body), outlines.some((o) => o.at(-1)?.body)];
  let found: Pick<Aside, "shift" | "scale" | "x" | "box"> | undefined;
  for (const right of middle >= 0.5 ? [true, false] : [false, true]) {
    // Moved away from the side the picture cuts them on, that cut would show.
    if (cut[right ? 0 : 1]) continue;
    for (let scale = 1; scale >= Math.max(furthest, 0.7) - 1e-9 && !found; scale -= 0.03) {
      const x = (right ? 1 - THIRD : THIRD) - (0.5 + (middle - 0.5) * scale);
      if (Math.abs(x) > 0.4 || (right ? x < 0 : x > 0)) continue;
      const last = scale * (1 + PERSON_DRIFT);
      const beside = points
        .filter((p) => down(p.at[1], last, 0) < y1)
        .map((p) => 0.5 + (p.at[0] - 0.5) * last + x);
      const from = right ? safe.left + 0.02 : Math.max(...beside) + ASIDE_AIR;
      const to = right ? Math.min(...beside) - ASIDE_AIR : 1 - safe.right - 0.02;
      if (to - from < 1.1 * wanted.w || y1 - y0 < wanted.h) continue;
      found = { shift: 0, scale, x, box: { x: from, y: y0, w: to - from, h: y1 - y0 } };
    }
    if (found) break;
  }
  return found ?? tr("no room beside the person", "pas de place à côté de la personne");
}

/** Heights of the picture in its window, of the frame: as large as can be. */
const WINDOW = { most: 0.62 };
/** What is at the very edge of a rush was not meant to be seen: a window frame, a stand. */
const RUSH_EDGE = 0.025;
/** Where the mouth ends in a face, from its top. */
const MOUTH_END = 0.88;
/** How far their head comes out of the window over its top edge, of the frame. */
const POP_OUT = 0.022;

/**
 * A face that fills a tall frame: the picture shrinks to a window that shows more of the rush, the
 * drawing stands over it; or why it cannot be.
 */
export function windowPlace(
  edl: Edl,
  ctx: PassContext,
  g: Drawn,
  matte: Pick<Matte, "profiles">,
): Pick<Aside, "shift" | "scale" | "x" | "box" | "window"> | string {
  const { width: W, height: H } = edl.output;
  const spans = depthSpans(edl, g.fromFrame, g.toFrame);
  const source = edl.sources[spans?.[0]?.clip.source ?? ""];
  // The same all along, whatever the shots do: where the faces are in the rush.
  const faces = faceBoxes(edl, ctx.analysis, g.fromFrame, g.toFrame, (x, y) => [x, y]);
  if (!source?.width || !source.height || !faces?.length) return tr("nobody is seen", "personne à l'image");
  const least = needs(g);
  const side = Math.min(W, H);
  const wanted = (least.h * side) / H;
  const safe = profileSafeArea(ctx.profile);
  const top = safe.top + 0.012;
  const hides = g.type === "motion" ? g.hides : edl.captions.map((c) => c.id);
  const shown = { ...edl, captions: edl.captions.filter((c) => !hides.includes(c.id)) };
  const captions = captionZone(shown, ctx, g.fromFrame, g.toFrame);
  const head = Math.min(...matte.profiles.flatMap((p) => p.top));
  const left = Math.min(...faces.map((f) => f.x));
  const right = Math.max(...faces.map((f) => f.x + f.w));
  const heights = Array.from({ length: 12 }, (_, i) => WINDOW.most - 0.02 * i);
  // Room for the words to stand large, if the picture stays large enough; else what they need.
  for (const [h, share] of [1.25, 1].flatMap((share) => heights.map((h) => [h, share] as const))) {
    // From a little under the top of their head to the bottom of the rush.
    const out = Math.min(POP_OUT, (head * h) / Math.max(1e-6, 1 - head));
    const from = (out + head * h) / (h + out);
    const view = { x: 0, y: from, w: 0, h: 1 - from };
    view.w = ((W / (h * H)) * view.h * source.height) / source.width;
    if (view.w > 1 - 2 * RUSH_EDGE || right - left > 0.92 * view.w) continue;
    view.x = Math.min(1 - RUSH_EDGE - view.w, Math.max(RUSH_EDGE, (left + right - view.w) / 2));
    // Nothing said is hidden: the mouth stays over the interface.
    const mouth = Math.max(...faces.map((f) => f.y + MOUTH_END * f.h));
    const lowest = 1 - safe.bottom - ((mouth - from) / view.h) * h;
    const y = Math.min(1 - h, lowest, top + EASE * wanted + ASIDE_AIR + out);
    const window = { box: { x: 0, y, w: 1, h }, view };
    const room = y - out - ASIDE_AIR - top;
    if (room < share * wanted) continue;
    const place = placeIn(window);
    const seen = faces.map((f) => {
      const [[x0, y0], [x1, y1]] = [place(f.x, f.y), place(f.x + f.w, f.y + f.h)];
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    });
    if (captions && seen.some((f) => onFeatures(captions, f))) continue;
    const box = { x: ASIDE_MARGIN, y: top, w: 1 - 2 * ASIDE_MARGIN, h: room };
    if (box.y + box.h > BUTTONS) {
      box.x = Math.max(safe.left, safe.right);
      box.w = 1 - 2 * box.x;
    }
    return { shift: 0, scale: 1, x: 0, box, window };
  }
  return tr("no room over the face, even smaller", "pas de place au-dessus du visage, même plus petit");
}

/** A title set in the shot is written as it is said, in small letters: as the captions write it. */
export function asSaid(edl: Edl, g: Extract<Graphic, { type: "title" }>): typeof g {
  const letters = (t: string) => t.toLocaleLowerCase("fr").replace(/[^\p{L}\p{N}]+/gu, "");
  const near = edl.output.fps / 2;
  const heard = edl.captions.flatMap((c) => c.words);
  let first = true;
  let known = true;
  const lines = g.lines.map((l) => ({
    ...l,
    words: l.words.map((w) => {
      const said = heard.find(
        (x) => Math.abs(x.fromFrame - w.fromFrame) <= near && letters(x.text) === letters(w.text),
      );
      if (!said) known = false;
      const text = said ? said.text.replace(/[^\p{L}\p{N}%€$’']+$/u, "") : w.text;
      const shown = first ? text.charAt(0).toLocaleUpperCase("fr") + text.slice(1) : text;
      first = false;
      return { ...w, text: shown || w.text };
    }),
  }));
  // All of it, or nothing: a word in capitals among the others would shout.
  return known ? { ...g, lines } : g;
}

/** The captions that say again what is written in depth: only those, the others go on. */
function repeats(edl: Edl, g: DepthGraphic): string[] {
  const lines = depthLines(g, edl.output.fps);
  const texts = [lines?.lead, lines?.hero, lines?.tail].flatMap((l) => (l ? [l.text] : []));
  return repeated(edl, g, texts);
}

/** The titles worth it, the strongest first: those that would take the place of the shot before the others. */
function candidates(edl: Edl): DepthGraphic[] {
  const { fps } = edl.output;
  const covers = (g: DepthGraphic) => (g.type === "title" ? g.style === "full" : g.zone === "full");
  const chosen = (g: Graphic) => (/^(claude|manual)-/.test(g.id) ? 1 : 0);
  return edl.graphics
    .filter(isDepthGraphic)
    .filter((g) => !g.depth && depthLines(g, fps) !== undefined)
    .filter((g) => {
      const s = (g.toFrame - g.fromFrame) / fps;
      return s >= LENGTH_S[0] && s <= LENGTH_S[1];
    })
    .sort(
      (a, b) => Number(covers(b)) - Number(covers(a)) || chosen(b) - chosen(a) || a.fromFrame - b.fromFrame,
    );
}

/** Drawings that would take the place of the shot, in time order. */
const slides = (edl: Edl): Drawn[] =>
  edl.graphics
    .filter((g): g is Drawn => g.type === "title" || g.type === "motion")
    .filter((g) => !g.depth && !g.aside && (g.type === "title" ? g.style : g.zone) === "full")
    .filter((g) => (g.toFrame - g.fromFrame) / edl.output.fps <= ASIDE_S)
    .sort((a, b) => a.fromFrame - b.fromFrame);
const ENTERS = ["rise", "depth", "side"] as const;

/** The measures of a matte already made, kept beside it. */
export async function kept(file: string, make: () => Promise<Matte>): Promise<Matte> {
  const notes = `${file}.json`;
  if (existsSync(file) && existsSync(notes)) return JSON.parse(await readFile(notes, "utf8")) as Matte;
  const made = await make();
  await writeFile(notes, `${JSON.stringify(made)}\n`);
  return made;
}

/** Cuts the person of these frames out into `file`; why not, when the outline is not to be trusted. */
export async function cutPerson(
  edl: Edl,
  span: Span,
  file: string,
  base: string,
  cut: (request: unknown) => Promise<Matte>,
): Promise<Matte | string> {
  const spans = depthSpans(edl, span.fromFrame, span.toFrame) ?? [];
  const request = {
    spans: spans.map((s) => ({
      path: confinePath(resolve(base, edl.sources[s.clip.source]?.path ?? "")),
      start: s.start,
      frames: s.frames,
      ...(s.clip.freeze ? { freeze: true } : {}),
    })),
    fps: edl.output.fps,
    out: file,
  };
  const matte = await kept(file, () => cut(request));
  return matte.doubt > DOUBT || matte.flicker > FLICKER || matte.coverMin < 0.5 * matte.cover
    ? tr("the outline is not sure enough", "contour trop incertain")
    : matte;
}

/** The edit without a drawing, nor the sounds that went with it. */
export const without = (edl: Edl, id: string): Edl => ({
  ...edl,
  graphics: edl.graphics.filter((g) => g.id !== id),
  audio: edl.audio.map((track) => ({
    ...track,
    clips: track.clips.filter((c) => c.syncTo?.split("#")[0] !== `graphic:${id}`),
  })),
});

/** One title in 3D for this many seconds of a short, and of a longer video past its first minute. */
const SPACE_S = { short: 25, long: 60 };
/** Longest strong line whose letters are large enough to be thick. */
const THICK_LETTERS = 9;
/** How many of its strong moments an edit shows in 3D: one or two in a short. */
export function spaceBudget(seconds: number): number {
  const minute = Math.max(1, Math.round(Math.min(60, seconds) / SPACE_S.short));
  return minute + Math.floor(Math.max(0, seconds - 60) / SPACE_S.long);
}

export async function setInDepth(
  edl: Edl,
  ctx: PassContext,
  edlPath: string,
  cut: (request: unknown) => Promise<Matte> = (request) => runWorker<Matte>("matte", request),
  /** What was asked of a title, by its id: it goes before what is chosen here. */
  in3d: ReadonlyMap<string, In3d> = new Map(),
): Promise<Edl> {
  if (!edl.output.theme || ctx.noMotion) return edl;
  const around = swaps(edl, ctx);
  const spoken = things(edl, ctx);
  if ([candidates(edl), slides(edl), around, spoken].every((found) => found.length === 0)) return edl;
  const presets = await PresetRegistry.load();
  const theme = themeOf(presets, edl.output.theme);
  const base = dirname(resolve(edlPath));
  const { fps } = edl.output;
  const drawn = edl.graphics.filter((g) => g.type === "title" || g.type === "motion");
  const most = Math.ceil(drawn.length / ONE_IN);
  const inOrder = [...drawn].sort((a, b) => a.fromFrame - b.fromFrame).map((g) => g.id);
  let out = edl;

  /** Cuts out the person of a drawing, then sets it as `place` says; false when it stays as it was. */
  const set = async <G extends Standing>(
    { leave, ...rest }: G & { leave?: Leave },
    place: (g: G, matte: Matte) => string | ((film: { matte: string; leave?: Leave }) => G),
  ): Promise<boolean> => {
    const drawing = rest as unknown as G;
    const g = drawing.type === "title" ? (asSaid(out, drawing) as G) : drawing;
    const name = matteName(out, g.fromFrame, g.toFrame);
    if (!name || !onePerson(out, ctx, g)) return false;
    // In another place, they are cut out already, in its light.
    if (out.graphics.some((x) => x.type === "decor" && x.fromFrame < g.toFrame && g.fromFrame < x.toFrame))
      return false;
    const file = join(base, "mattes", name);
    const flat = (why: string) => {
      console.error(
        tr(
          `ℹ [title.depth] « ${said(g)} » stays flat: ${why}`,
          `ℹ [title.depth] « ${said(g)} » reste à plat : ${why}`,
        ),
      );
      return false;
    };
    try {
      console.error(tr(`… cutting the person out for « ${said(g)} »`, `… détourage pour « ${said(g)} »`));
      const matte = await cutPerson(out, g, file, base, cut);
      if (typeof matte === "string") return flat(matte);
      const placed = place(g, matte);
      if (typeof placed === "string") return flat(placed);
      if (!existsSync(file)) return false;
      const made = placed({ matte: `mattes/${name}`, ...(leave && { leave }) });
      out = { ...out, graphics: out.graphics.map((x) => (x.id === g.id ? made : x)) };
      return true;
    } catch (e) {
      return flat((e as Error).message.split("\n")[0] ?? "");
    }
  };

  /** Whether a title may come out of a line drawn by hand: in a theme that draws, never twice in a row. */
  const strokes = (g: DepthGraphic) => {
    if (!theme.marker || (g.type === "title" && g.mark && g.mark !== "underline")) return false;
    const i = inOrder.indexOf(g.id);
    return !out.graphics.some(
      (x) =>
        (x.type === "title" || x.type === "motion") &&
        (x.depth ?? x.aside)?.enter === "stroke" &&
        Math.abs(inOrder.indexOf(x.id) - i) === 1,
    );
  };

  const clips = edl.video[0]?.clips ?? [];
  const seconds = Math.max(0, ...clips.map((c) => clipEnd(c, fps))) / fps;
  const inSpace =
    ctx.profile.graphics.motion.space !== false && theme.pace !== "still" ? spaceBudget(seconds) : 0;
  const wants3d = (g: Graphic) => ["volume", "camera"].includes(in3d.get(g.id) ?? "");
  const titles = candidates(edl).sort((a, b) => Number(wants3d(b)) - Number(wants3d(a)));
  const asked3d = titles.filter(wants3d).length;
  /** Left to choose here, once the titles asked for in 3D have theirs. */
  const free = inSpace - asked3d;
  /** What is in 3D already, from an earlier pass. */
  const inside = (g: Graphic) => g.type === "space" || (isDepthGraphic(g) && g.depth?.space !== undefined);
  let solid = edl.graphics.filter(inside).length;
  // One asked for takes the place of one the tool chose, which goes back to letters without 3D.
  if (inSpace > 0 && asked3d > 0)
    out = {
      ...out,
      graphics: out.graphics.map((g) => {
        if (solid + asked3d <= inSpace || !g.id.startsWith("auto-") || !isDepthGraphic(g) || !g.depth?.space)
          return g;
        solid--;
        const { space: _, ...depth } = g.depth;
        return { ...g, depth };
      }),
    };
  let last: Depth["space"];
  /**
   * What the next title in depth is in 3D, the strongest first: a short word in thick letters, large
   * enough for their sides to show, a longer one in a view that moves; never the same twice in a row.
   */
  const spaceOf = (g: DepthGraphic): Depth["space"] => {
    const asked = in3d.get(g.id);
    if (asked === "none" || solid >= inSpace) return undefined;
    // A figure counts up: its letters are not the same all along.
    const words = depthLines(g, fps)?.hero.words ?? [];
    if (words.some((w) => w.count !== undefined)) return undefined;
    if (asked) return asked;
    if (last) return last === "volume" ? "camera" : "volume";
    return words.map((w) => w.text).join(" ").length <= THICK_LETTERS ? "volume" : "camera";
  };

  // One of them at most in a short: an illustration that has several pictures becomes screens around them.
  for (const { edl: swapped, graphic, pictures } of free > 0 ? around : []) {
    const before = out;
    out = swapped;
    const done = await set(toCut(out, graphic, presets), (ending, matte) => {
      const at = asidePlace(out, ctx, ending, matte);
      if (typeof at === "string") return at;
      const { box, ...stand } = at;
      const panels = panelsAround(out, ctx, ending, pictures, at);
      return (film) => ({ ...ending, stand: { ...film, ...stand }, scene: { model: "screens", panels } });
    });
    if (done) {
      solid++;
      break;
    }
    out = before;
  }

  // Then one thing that is spoken of.
  for (const g of spoken) {
    const { scene } = g;
    if (solid >= free) break;
    if (
      scene.model !== "object" ||
      out.graphics.some((x) => x.fromFrame < g.toFrame && g.fromFrame < x.toFrame)
    )
      continue;
    const before = out;
    out = { ...out, graphics: [...out.graphics, g].sort((a, b) => a.fromFrame - b.fromFrame) };
    const done = await set(toCut(out, g, presets), (ending, matte) => {
      const at = asidePlace(out, ctx, ending, matte);
      if (typeof at === "string") return at;
      const standing = thingBox(out, ctx, ending, scene.object, at);
      if (!standing) return tr("no room over the head", "pas de place au-dessus de la tête");
      const { box: _, ...stand } = at;
      return (film) => ({ ...ending, stand: { ...film, ...stand }, scene: { ...scene, box: standing } });
    });
    if (done) {
      out = heard(out, g);
      solid++;
      break;
    }
    out = before;
  }

  for (const g of titles) {
    const deep = out.graphics.filter((x) => isDepthGraphic(x) && x.depth).map((x) => inOrder.indexOf(x.id));
    // Those asked for come first, and are not held to the measure of the others.
    const own = wants3d(g);
    if (!own && deep.length >= most) break;
    if (!own && deep.some((i) => Math.abs(i - inOrder.indexOf(g.id)) === 1)) continue;
    const before = out;
    const ended = toCut(out, g, presets);
    out = steady(out, ended);
    const done = await set(ended, (ending, matte) => {
      let space = spaceOf(ending);
      let at = depthPlace(out, ctx, ending, theme, matte, space === "camera");
      if (typeof at === "string" && space === "camera") {
        space = "volume";
        at = depthPlace(out, ctx, ending, theme, matte);
      }
      if (typeof at === "string") return at;
      const placed = at;
      return (film) => {
        if (space) {
          solid++;
          last = space;
        }
        const enter = space ? { space } : strokes(g) ? { enter: "stroke" as const } : {};
        const depth: Depth = { ...film, ...placed, ...enter };
        return ending.type === "motion"
          ? { ...ending, depth, hides: repeats(out, ending) }
          : { ...ending, depth };
      };
    });
    if (!done) out = before;
  }
  // The others that would hide the shot stand in it too, beside the person.
  let n = 0;
  for (const g of slides(out)) {
    const drawn = g.type === "title" && strokes(g);
    const enter = drawn ? "stroke" : (ENTERS[n % ENTERS.length] as Aside["enter"]);
    let tight = false;
    const done = await set(toCut(out, g, presets), (ending, matte) => {
      let at: ReturnType<typeof windowPlace> = asidePlace(out, ctx, ending, matte);
      if (typeof at === "string" && out.output.width < out.output.height)
        at = windowPlace(out, ctx, ending, matte);
      tight = typeof at === "string";
      return typeof at === "string" ? at : (film) => ({ ...ending, aside: { ...film, ...at, enter } });
    });
    if (done && !drawn) n++;
    // A face this close is worth more than a title nobody asked for: the captions say it.
    if (tight && g.type === "title" && g.id.startsWith("auto-")) {
      out = without(out, g.id);
      console.error(tr("  left out: the captions say it", "  retiré : les sous-titres le disent"));
    }
  }
  return out;
}
