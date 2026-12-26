/**
 * Room for the captions in the shot: never over the eyes or the mouth of who speaks, never
 * under the platform's interface. Captions stay where the profile puts them, as long as they
 * can: in a very close shot the picture goes up, so that they stand under the mouth, and what
 * it leaves empty is where the interface is. Short of that, they move.
 */
import {
  type Box,
  type Caption,
  cleanScale,
  clipEnd,
  type Diagnostic,
  type Edl,
  type Pass,
  type PassContext,
  sortedClips,
  tr,
  type VideoClip,
} from "@cutkiller/core";
import { captionZone, faceBoxes } from "./zone";

/** Where the eyes and the mouth are in a face box, from its top (measured on real shots, mouth open). */
const EYES = { from: 0.26, to: 0.5 };
const MOUTH = { from: 0.68, to: 0.86 };
/** Kept between a caption and them, as a fraction of the frame's height. */
const AIR = 0.008;
/** The eyes stay at least this far from the top of the frame. */
const EYES_TOP = 0.12;
/** Share of the height hidden by the interface that a picture may leave empty. */
const UNDER = 0.75;
/** A caption that would move less than this stays where it is. */
const LEAST = 0.004;
/** Who speaks: a face this large at least, and not much smaller than the largest. */
const SPEAKER = { h: 0.1, share: 0.6 };

const speakers = (faces: readonly Box[]): Box[] => {
  const largest = Math.max(0, ...faces.map((f) => f.h));
  return faces.filter((f) => f.h >= SPEAKER.h && f.h >= SPEAKER.share * largest);
};
const at = (face: Box, part: { from: number; to: number }) => ({
  top: face.y + part.from * face.h,
  bottom: face.y + part.to * face.h,
});
const meets = (zone: Box, face: Box) => face.x < zone.x + zone.w && face.x + face.w > zone.x;
const over = (zone: Box, face: Box, part: { from: number; to: number }) =>
  meets(zone, face) && zone.y < at(face, part).bottom && zone.y + zone.h > at(face, part).top;

/** A caption in a shot of the main track: where it is written, and who speaks behind it. */
interface Seen {
  caption: Caption;
  zone: Box;
  faces: Box[];
}

/** Whether what is written in a zone is on the eyes or the mouth of a face. */
export const onFeatures = (zone: Box, face: Box) => over(zone, face, MOUTH) || over(zone, face, EYES);

/** The captions of a shot, from its first frame to its last, where nothing else covers it. */
function seenIn(edl: Edl, ctx: PassContext, clip: VideoClip): Seen[] {
  const end = clipEnd(clip, edl.output.fps);
  const covers = edl.video.slice(1).flatMap((t) => t.clips);
  return edl.captions.flatMap((caption) => {
    const [from, to] = [Math.max(caption.fromFrame, clip.at), Math.min(caption.toFrame, end)];
    if (from >= to || covers.some((o) => o.at < to && clipEnd(o, edl.output.fps) > from)) return [];
    const zone = captionZone({ ...edl, captions: [caption] }, ctx, from, to);
    const faces = speakers(faceBoxes(edl, ctx.analysis, from, to) ?? []);
    return zone && faces.length > 0 ? [{ caption, zone, faces }] : [];
  });
}

/** The captions written over the eyes or the mouth of who speaks. */
export function captionsOnFace(edl: Edl, ctx: PassContext): Caption[] {
  const out = new Set<Caption>();
  for (const clip of edl.video[0]?.clips ?? [])
    for (const { caption, zone, faces } of seenIn(edl, ctx, clip))
      if (faces.some((f) => onFeatures(zone, f))) out.add(caption);
  return [...out];
}

/** How much higher the faces have to be for the captions of a shot to stand under every mouth. */
const wanted = (seen: readonly Seen[]) =>
  Math.max(
    0,
    ...seen.flatMap(({ zone, faces }) =>
      faces
        .filter((f) => meets(zone, f) && zone.y + zone.h > at(f, EYES).top)
        .map((f) => at(f, MOUTH).bottom + AIR - zone.y),
    ),
  );

export const captionRoomPass: Pass = {
  id: "caption-room",
  run(edl: Edl, ctx: PassContext) {
    const diagnostics: Diagnostic[] = [];
    if (edl.captions.length === 0 || !ctx.presets) return { edl, diagnostics };
    const { safeArea } = edl.output.captions;
    const raises = new Map<string, number>();
    const moves = new Map<string, number>();
    const eased = new Map<string, number>();
    const measure = (clip: VideoClip, scale = clip.transform.scale) => {
      const zoomed = (c: VideoClip) =>
        c.id === clip.id ? { ...c, transform: { ...c.transform, scale } } : c;
      const as =
        scale === clip.transform.scale
          ? edl
          : { ...edl, video: edl.video.map((t, i) => (i > 0 ? t : { ...t, clips: t.clips.map(zoomed) })) };
      const seen = seenIn(as, ctx, zoomed(clip));
      const need = wanted(seen);
      if (need < LEAST) return [];
      const low = Math.max(...seen.map(({ zone }) => zone.y + zone.h));
      const eyes = Math.min(...seen.flatMap(({ faces }) => faces.map((f) => at(f, EYES).top)));
      // What can be raised: a picture that fills the frame, up to where its eyes are still well in it.
      const fills = clip.fit === "cover" && !clip.box && clip.reframe?.axis !== "y";
      const most = fills ? Math.min(UNDER * safeArea.bottom, eyes - EYES_TOP) : 0;
      return [{ clip, seen, need, below: 1 - safeArea.bottom - low, most, eyes }];
    };
    const shots = sortedClips(edl.video[0]?.clips ?? []).flatMap((clip) => {
      const tight = (m: ReturnType<typeof measure>) => m.some((o) => o.need > Math.max(o.below, o.most));
      const found = measure(clip);
      if (!tight(found)) return found;
      // Punched in, the face takes the room of its captions: the shot comes in less, or not at all.
      for (const share of [0.5, 0]) {
        const least = cleanScale(ctx.analysis.sources[clip.source]?.darkEdge);
        const scale = Math.max(least, 1 + share * (clip.transform.scale - 1));
        if (scale >= clip.transform.scale) break;
        const less = measure(clip, scale);
        if (tight(less)) continue;
        eased.set(clip.id, scale);
        return less;
      }
      return found;
    });
    for (const { clip, seen, need, below, most, eyes } of shots) {
      const move = (y: (zone: Box) => number) => {
        for (const { caption, zone } of seen) moves.set(caption.id, y(zone));
      };
      if (need <= below) move((z) => z.y + z.h / 2 + need);
      else if (need <= most) {
        // The shots of one rush that go up go up together: the framing does not jump at each cut.
        const same = shots.filter(
          (o) => o.clip.source === clip.source && o.need > o.below && o.need <= o.most,
        );
        raises.set(clip.id, Math.min(most, Math.max(...same.map((o) => o.need))));
      } else {
        const h = Math.max(...seen.map(({ zone }) => zone.h));
        const above = eyes - AIR - h / 2;
        if (above - h / 2 >= safeArea.top) move(() => above);
        else {
          if (most > LEAST) raises.set(clip.id, most);
          diagnostics.push({
            level: "warning",
            code: "captions.face",
            message: tr(
              `${clip.id}: a face this close leaves no room for the captions, between it and the platform's interface`,
              `${clip.id} : un visage aussi près ne laisse pas de place aux sous-titres, entre lui et l'interface de la plateforme`,
            ),
          });
        }
      }
    }
    if (raises.size + moves.size + eased.size === 0) return { edl, diagnostics };
    diagnostics.push({
      level: "info",
      code: "captions.room",
      message: tr(
        `${raises.size} close shot(s) raised and ${moves.size} caption(s) moved, clear of the mouth and the interface`,
        `${raises.size} gros plan(s) remonté(s) et ${moves.size} sous-titre(s) déplacé(s), hors de la bouche et de l'interface`,
      ),
    });
    const round = (v: number) => Math.round(v * 1000) / 1000;
    const video = edl.video.map((track, i) =>
      i > 0
        ? track
        : {
            ...track,
            clips: track.clips.map((c) => {
              const raise = raises.get(c.id);
              const scale = eased.get(c.id);
              return {
                ...c,
                ...(scale && { transform: { ...c.transform, scale: round(scale) } }),
                ...(raise && { raise: Math.ceil(raise * 1000) / 1000 }),
              };
            }),
          },
    );
    const captions = edl.captions.map((c) => {
      const y = moves.get(c.id);
      return y === undefined ? c : { ...c, y: round(y) };
    });
    return { edl: { ...edl, video, captions }, diagnostics };
  },
};
