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
  type Box,
  clipEnd,
  type Depth,
  type Edl,
  type Graphic,
  type PassContext,
  profileSafeArea,
  sortedClips,
  type ThemeParams,
  tr,
} from "@cutkiller/core";
import { confinePath } from "@cutkiller/media";
import {
  aloneAt,
  CAPTION_GAP,
  captionZone,
  type DepthGraphic,
  depthLines,
  depthSpans,
  faceBoxes,
  isDepthGraphic,
  matteName,
  placeOf,
  repeated,
} from "@cutkiller/motion";
import { inkOfLine, PERSON_DRIFT } from "@cutkiller/render";
import { PresetRegistry, themeOf } from "@cutkiller/style";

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
/** Past these, the outline is not to be trusted. */
const DOUBT = 0.12;
const FLICKER = 0.02;
/** How much of the strong words the person hides: enough to be seen in front, never more than a quarter. */
const HIDDEN = { least: 0.07, wanted: 0.15, most: 0.24 };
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

const said = (g: DepthGraphic) =>
  g.type === "title"
    ? g.lines.flatMap((l) => l.words.map((w) => w.text)).join(" ")
    : g.content.model === "headline"
      ? g.content.lines.map((l) => l.text).join(" ")
      : "";

/** A title that a cut can take away ends on it, when one comes about there. */
function toCut(edl: Edl, g: DepthGraphic): DepthGraphic {
  const { fps } = edl.output;
  const near = (NEAR_CUT * fps) / 30;
  const ends = sortedClips(edl.video[0]?.clips ?? []).map((c) => clipEnd(c, fps));
  const cut = ends
    .filter((f) => Math.abs(f - g.toFrame) <= near)
    .sort((a, b) => Math.abs(a - g.toFrame) - Math.abs(b - g.toFrame))[0];
  if (cut === undefined || cut === g.toFrame) return g;
  const taken = edl.graphics.some(
    (o) => o !== g && o.id !== g.id && o.fromFrame < cut && o.toFrame > g.fromFrame,
  );
  const longer = !taken && (cut > g.toFrame || cut - g.fromFrame >= 0.85 * (g.toFrame - g.fromFrame));
  return longer ? { ...g, toFrame: cut } : g;
}

/** One person, alone on screen in the main track, all along. */
function onePerson(edl: Edl, ctx: PassContext, g: DepthGraphic): boolean {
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
): Omit<Depth, "matte"> | string {
  const { width: W, height: H, fps } = edl.output;
  const lines = depthLines(g, fps);
  const spans = depthSpans(edl, g.fromFrame, g.toFrame);
  const faces = faceBoxes(edl, ctx.analysis, g.fromFrame, g.toFrame);
  const nobody = tr("nobody is seen", "personne à l'image");
  if (!lines || !spans || !faces?.length) return nobody;
  const size = SIZES[W < H ? "tall" : "wide"];
  const safe = profileSafeArea(ctx.profile);
  // Where the person starts from the top, at each point across the frame, in the shot as it is.
  const outlines = matte.profiles.map(({ frame, top }) => {
    const f = g.fromFrame + frame;
    const span = spans.find((s) => f >= s.from && f < s.from + s.frames) ?? spans.at(-1);
    const place = placeOf(edl, (span as (typeof spans)[number]).clip, f);
    return top.map((y, i) => ({ at: place((i + 0.5) / top.length, y), body: y < 1 }));
  });
  if (outlines.length === 0) return nobody;
  // What the rush holds on each side: no further back than what shows its edge through the person.
  const reach = Math.min(
    ...outlines.flatMap((o) => [0.5 - (o[0]?.at[0] ?? 0), (o.at(-1)?.at[0] ?? 1) - 0.5]),
  );
  const cutOff = outlines.some((o) => o[0]?.body || o.at(-1)?.body);
  const furthest = cutOff ? Math.max(FURTHEST, 0.5 / reach) : FURTHEST;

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

  const down = (y: number, scale: number, shift: number) => 1 + (y - 1) * scale + shift;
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
  let best: { room: number; scale: number; shift: number; y: number; px: number } | undefined;
  for (let scale = 1; scale >= furthest - 1e-9; scale -= 0.02) {
    if (best && scale < BACK - 1e-9) break;
    // As large as at its end.
    const last = scale * (1 + PERSON_DRIFT);
    let shift = 0;
    while (hidden(top, last, shift) > HIDDEN.wanted && shift < DOWN) shift += 0.005;
    // The face stays above the captions: no lower than that, higher if need be.
    shift = Math.min(shift, Math.max(-UP, floor - air - down(chin, last, 0)));
    const room = floor - air - down(chin, last, shift);
    if (room < -1e-9 || hidden(top, last, shift) > HIDDEN.most) continue;
    // A head low in the frame: the words come down to it.
    let y = top;
    while (shift <= 0 && y < 0.45 && hidden(y + 0.005, last, shift) < HIDDEN.wanted) y += 0.005;
    if (hidden(y, last, shift) < HIDDEN.least) continue;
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

/** The measures of a matte already made, kept beside it. */
async function kept(file: string, make: () => Promise<Matte>): Promise<Matte> {
  const notes = `${file}.json`;
  if (existsSync(file) && existsSync(notes)) return JSON.parse(await readFile(notes, "utf8")) as Matte;
  const made = await make();
  await writeFile(notes, `${JSON.stringify(made)}\n`);
  return made;
}

export async function setInDepth(
  edl: Edl,
  ctx: PassContext,
  edlPath: string,
  cut: (request: unknown) => Promise<Matte> = (request) => runWorker<Matte>("matte", request),
): Promise<Edl> {
  if (!edl.output.theme || ctx.noMotion) return edl;
  if (candidates(edl).length === 0) return edl;
  const theme = themeOf(await PresetRegistry.load(), edl.output.theme);
  const base = dirname(resolve(edlPath));
  const { fps } = edl.output;
  const drawn = edl.graphics.filter((g) => g.type === "title" || g.type === "motion");
  const most = Math.ceil(drawn.length / ONE_IN);
  const inOrder = [...drawn].sort((a, b) => a.fromFrame - b.fromFrame).map((g) => g.id);
  let out = edl;
  for (const g of candidates(edl)) {
    const deep = out.graphics.filter((x) => isDepthGraphic(x) && x.depth).map((x) => inOrder.indexOf(x.id));
    if (deep.length >= most) break;
    if (deep.some((i) => Math.abs(i - inOrder.indexOf(g.id)) === 1)) continue;
    const ending = toCut(out, g);
    const name = matteName(out, ending.fromFrame, ending.toFrame);
    const spans = depthSpans(out, ending.fromFrame, ending.toFrame);
    if (!name || !spans || !onePerson(out, ctx, ending)) continue;
    const file = join(base, "mattes", name);
    const left = (why: string) =>
      console.error(
        tr(
          `ℹ [title.depth] « ${said(g)} » stays flat: ${why}`,
          `ℹ [title.depth] « ${said(g)} » reste à plat : ${why}`,
        ),
      );
    try {
      console.error(tr(`… cutting the person out for « ${said(g)} »`, `… détourage pour « ${said(g)} »`));
      const request = {
        spans: spans.map((s) => ({
          path: confinePath(resolve(base, out.sources[s.clip.source]?.path ?? "")),
          start: s.start,
          frames: s.frames,
          ...(s.clip.freeze ? { freeze: true } : {}),
        })),
        fps,
        out: file,
      };
      const matte = await kept(file, () => cut(request));
      if (matte.doubt > DOUBT || matte.flicker > FLICKER || matte.coverMin < 0.5 * matte.cover) {
        left(tr("the outline is not sure enough", "contour trop incertain"));
        continue;
      }
      const at = depthPlace(out, ctx, ending, theme, matte);
      if (typeof at === "string") {
        left(at);
        continue;
      }
      if (!existsSync(file)) continue;
      const depth: Depth = { matte: `mattes/${name}`, ...at };
      const set: DepthGraphic =
        ending.type === "motion" ? { ...ending, depth, hides: repeats(out, ending) } : { ...ending, depth };
      out = { ...out, graphics: out.graphics.map((x) => (x.id === g.id ? set : x)) };
    } catch (e) {
      left((e as Error).message.split("\n")[0] ?? "");
    }
  }
  return out;
}
