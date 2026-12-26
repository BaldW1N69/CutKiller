/**
 * Things of the 3D scenes: which one an edit speaks of, when it is said, and where it stands.
 */

import { timelineWords } from "@cutkiller/captions";
import {
  type Box,
  clipEnd,
  type Edl,
  type Graphic,
  type PassContext,
  profileSafeArea,
} from "@cutkiller/core";
import { busySpans, faceBoxes } from "@cutkiller/motion";
import { PERSON_DRIFT } from "@cutkiller/render";
import type { SpaceGraphic } from "./around";

type Kind = Extract<SpaceGraphic["scene"], { model: "object" }>["object"];
type Stand = Pick<SpaceGraphic["stand"], "shift" | "scale" | "x">;

/**
 * What is said of each thing, in French and in English: the thing itself, never a figure of speech
 * (« tout le monde », « par cœur », « three times »). Words apart by one space, in lower case.
 */
const SAID: Record<Kind, RegExp> = {
  earth:
    /(?<=^| )(la terre entière|la planète(?! (mars|vénus|jupiter|saturne))|planète terre|notre planète|globe terrestre|le monde entier|autour du monde|partout dans le monde|orbite terrestre|planet earth|our planet|the planet|the earth|earth orbit|the globe|around the world|the (whole|entire) world|all over the world)(?= |$)/g,
  rocket: /(?<=^| )((une|la|les|des|cette|notre|leur) fusées?|rockets?|rocket ship)(?= |$)/g,
  coin: /(?<=^| )((de |d'|l'|cet |son |mon |ton |votre |leur |notre )argent(?! de poche)|money|gagner de l'argent)(?= |$)/g,
  clock:
    /(?<=^| )((perdre|perdu|perdez|gagner|gagné|manque|manquer|plus|temps que tu perds) (de |du )?temps|compte à rebours|l'horloge|contre la montre|(wast(e|ed|ing)|sav(e|ed|ing)|los(e|ing)|lost|running out of|out of) (your |my |our |any |more |so much )?time|countdown|the clock)(?= |$)/g,
  heart:
    /(?<=^| )((mon|ton|son|le|votre|notre) cœur(?! (de|du|des) )|crise cardiaque|(my|your|his|her|our|the) heart(?! of )|heart attack)(?= |$)/g,
};
/** A word as it is looked for. */
const plain = (word: string) =>
  word
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[-‐]/g, " ")
    .replace(/oe/g, "œ")
    .replace(/[^\p{L}\p{N}' ]+/gu, "");

/** It comes in just before its word, and stays this long (s), less when something else comes. */
const EARLY_S = 0.15;
const STAY_S = 3.4;
const LEAST_S = 2.2;
/** How much sooner it may come when it would be too short (s). */
const SOONER_S = 0.8;
/** Air before what comes next (s). */
const APART_S = 0.3;

/** What the edit speaks of that can be shown, said the most first, each before it is placed. */
export function things(edl: Edl, ctx: PassContext): SpaceGraphic[] {
  const { fps } = edl.output;
  const words = timelineWords(edl, ctx.analysis?.transcripts);
  if (words.length === 0) return [];
  let text = "";
  const starts: number[] = [];
  for (const w of words) {
    starts.push(text.length);
    text += `${plain(w.text)} `;
  }
  text = text.trimEnd();
  const end = Math.max(0, ...(edl.video[0]?.clips ?? []).map((c) => clipEnd(c, fps)));
  const taken = [
    ...busySpans(edl, ctx),
    ...edl.graphics.map(({ fromFrame, toFrame }) => ({ fromFrame, toFrame })),
  ];
  const apart = Math.round(APART_S * fps);
  const found = (Object.keys(SAID) as Kind[]).flatMap((object) => {
    const said = [...text.matchAll(SAID[object])];
    for (const m of said) {
      const i = starts.findLastIndex((at) => at <= m.index);
      const last = starts.findLastIndex((at) => at < m.index + m[0].length);
      const word = words[last];
      if (!word || i < 0) continue;
      const due = Math.max(0, word.fromFrame - Math.round(EARLY_S * fps));
      if (taken.some((b) => b.fromFrame - apart <= due && due < b.toFrame + apart)) continue;
      const next = Math.min(end, ...taken.filter((b) => b.fromFrame > due).map((b) => b.fromFrame - apart));
      const before = Math.max(0, ...taken.filter((b) => b.toFrame <= due).map((b) => b.toFrame + apart));
      // Short of time, it comes a little sooner.
      const least = Math.ceil(LEAST_S * fps);
      const fromFrame = Math.max(before, due - Math.round(SOONER_S * fps), Math.min(due, next - least));
      const toFrame = Math.min(next, fromFrame + Math.round(STAY_S * fps));
      if (toFrame - fromFrame < least) continue;
      const graphic: SpaceGraphic = {
        id: `auto-space-${object}`,
        type: "space",
        fromFrame,
        toFrame,
        why: { kind: "said", note: m[0].trim() },
        stand: { matte: "-", shift: 0, scale: 1, x: 0 },
        scene: {
          model: "object",
          object,
          box: { x: 0, y: 0, w: 1, h: 1 },
          sign: /money/.test(m[0]) ? "$" : "€",
        },
      };
      return [{ graphic, times: said.length }];
    }
    return [];
  });
  return found
    .sort((a, b) => b.times - a.times || a.graphic.fromFrame - b.graphic.fromFrame)
    .map((f) => f.graphic);
}

/** Diameter of a thing in a tall frame, of its width: at most, and at least to be worth it. */
const LARGE = { most: 0.7, least: 0.4 };
/** How much of its height goes behind the head. */
const BEHIND: Record<Kind, number> = { earth: 0.34, rocket: 0.16, coin: 0.22, clock: 0.22, heart: 0.2 };

/** Where a thing stands: behind the head of a person who made room (`at`), or beside them; undefined when too small. */
export function thingBox(
  edl: Edl,
  ctx: PassContext,
  g: SpaceGraphic,
  object: Kind,
  at: Stand & { box: Box },
): Box | undefined {
  const { width: W, height: H } = edl.output;
  const { box, scale, shift, x } = at;
  if (W >= H) {
    const side = Math.min(box.w * W, box.h * H);
    const [w, h] = [side / W, side / H];
    return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
  }
  const last = scale * (1 + PERSON_DRIFT);
  const faces = faceBoxes(edl, ctx.analysis, g.fromFrame, g.toFrame) ?? [];
  if (faces.length === 0) return undefined;
  // The hair is over the face that was found.
  const head = Math.min(...faces.map((f) => 1 + (f.y - 0.12 * f.h - 1) * last + shift));
  const middle = faces.reduce((sum, f) => sum + 0.5 + (f.x + f.w / 2 - 0.5) * last + x, 0) / faces.length;
  const seen = 1 - BEHIND[object];
  const h = Math.min((LARGE.most * W) / H, (head - profileSafeArea(ctx.profile).top) / seen);
  const w = (h * H) / W;
  if (w < LARGE.least) return undefined;
  const left = Math.min(1 - w, Math.max(0, middle - w / 2));
  return { x: left, y: head - seen * h, w, h };
}

/**
 * The edit with the sound of a picture that sweeps in given to a thing too: an edit without any has
 * none to give, and nothing is added next to another sound.
 */
export function heard(edl: Edl, g: Graphic): Edl {
  const { fps } = edl.output;
  const track = edl.audio.find((t) => t.clips.some((c) => c.asset !== undefined && c.syncTo));
  const from = (to: string | undefined) => {
    const id = to?.replace(/^(graphic|cut):/, "");
    const drawn = edl.graphics.find(
      (x) => x.id === id && ["image", "title", "space", "versus", "decor"].includes(x.type),
    );
    return (
      drawn?.fromFrame ??
      edl.video
        .slice(1)
        .flatMap((t) => t.clips)
        .find((c) => c.id === id)?.at
    );
  };
  if (!track || track.clips.some((c) => Math.abs(c.at - g.fromFrame) < 1.5 * fps)) return edl;
  for (const c of track.clips) {
    const was = from(c.syncTo);
    if (was === undefined) continue;
    const clip = {
      ...c,
      id: `${c.id}-${g.id}`.slice(0, 64),
      at: Math.max(0, c.at + g.fromFrame - was),
      syncTo: `graphic:${g.id}`,
    };
    const clips = [...track.clips, clip].sort((a, b) => a.at - b.at);
    return { ...edl, audio: edl.audio.map((t) => (t === track ? { ...t, clips } : t)) };
  }
  return edl;
}
