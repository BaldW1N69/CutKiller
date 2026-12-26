/**
 * Hand-off to professional editors: the EDL as an OpenTimelineIO timeline
 * (DaVinci Resolve, Avid, Nuke, Hiero, OTIO adapters for Premiere/FCP) and as a
 * Final Cut Pro 7 XML (xmeml v5: Premiere Pro, DaVinci Resolve, Final Cut Pro 7).
 *
 * What travels: every cut of every video track (source in/out at frame
 * accuracy), the rushes' own audio under the main track, music clips with their
 * gain and fades, static punch-ins (scale), and one marker per edit decision
 * (« cut before: « um » (filler) »). What does not: animated keyframes, grading,
 * captions (use the .srt written next to the render) and synthesized SFX
 * (markers at their impact frames): the editor finishes those by hand. Graphics
 * travel as transparent clips on their own tracks when they were rendered (`layers`).
 *
 * The shots of an edit cut on music, and any clip in a box, are also placed (.xml): cropped,
 * scaled and positioned as in the render, at rest. A frozen shot is a still picture when it was
 * written (`stills`). `leftOut` says what an edit loses on the way.
 */
import { basename, isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  type AudioClip,
  clipFraming,
  clipRect,
  clipUpscale,
  type Edl,
  graphicKeys,
  tr,
  type VideoClip,
} from "@cutkiller/core";

export interface ExportOptions {
  /** Directory the EDL's relative source paths are relative to. */
  baseDir: string;
  title?: string;
  /** Graphics rendered as transparent clips: key (see `graphicKeys`) → file (see `renderGraphicLayers`). */
  layers?: ReadonlyMap<string, string>;
  /** The picture a frozen clip holds: clip id → image file. */
  stills?: ReadonlyMap<string, string>;
}

/** Where the picture of a clip is on screen, from its own size. */
interface Placement {
  width: number;
  height: number;
  /** Output pixels per source pixel. */
  scale: number;
  /** Offset of its centre from the middle of the screen, in shares of its own size. */
  x: number;
  y: number;
  /** Shares of the source hidden on each side. */
  crop: { left: number; right: number; top: number; bottom: number };
}

interface Placed {
  name: string;
  /** Absolute path of the media, undefined for generated sounds. */
  path?: string;
  /** Timeline start and length, output frames. */
  at: number;
  frames: number;
  /** Source start, output frames (sources are conformed to the output rate). */
  inFrame: number;
  /** Total source length, output frames. */
  sourceFrames?: number;
  scale?: number;
  gainDb?: number;
  note?: string;
  /** A clip with a straight alpha and no sound. */
  alpha?: boolean;
  placement?: Placement;
  silent?: boolean;
}

const placedOnScreen = (edl: Edl, c: VideoClip) => !!c.box || !!c.raise || edl.meta.kind === "music-montage";

/** The framing of a clip at its first frame, slides and pushes at rest. */
function placementOf(edl: Edl, c: VideoClip): Placement | undefined {
  const src = edl.sources[c.source];
  const scale = clipUpscale(edl, c);
  if (!src?.width || !src.height || !scale) return undefined;
  const { width: sw, height: sh } = src;
  const rect = clipRect(edl, c);
  // The part of the source that shows, and its centre, in source pixels.
  const shown = { w: Math.min(sw, rect.w / scale), h: Math.min(sh, rect.h / scale) };
  const framing = clipFraming(edl, c);
  const cover = { w: Math.min(sw, (sh * rect.w) / rect.h), h: Math.min(sh, (sw * rect.h) / rect.w) };
  const inside = (v: number, size: number, all: number) => Math.min(all - size / 2, Math.max(size / 2, v));
  const [cx, cy] =
    c.fit === "contain"
      ? [sw / 2, sh / 2]
      : framing?.axis === "x"
        ? [framing.centreAt(c.at), sh / 2]
        : framing
          ? [sw / 2, framing.centreAt(c.at)]
          : [
              inside(sw / 2 + c.transform.x * cover.w, shown.w, sw),
              inside(sh / 2 + c.transform.y * cover.h, shown.h, sh),
            ];
  return {
    width: sw,
    height: sh,
    scale,
    x: (rect.x + rect.w / 2 + (sw / 2 - cx) * scale - edl.output.width / 2) / sw,
    y: (rect.y + rect.h * (0.5 - (c.raise ?? 0)) + (sh / 2 - cy) * scale - edl.output.height / 2) / sh,
    crop: {
      left: (cx - shown.w / 2) / sw,
      right: 1 - (cx + shown.w / 2) / sw,
      top: (cy - shown.h / 2) / sh,
      bottom: 1 - (cy + shown.h / 2) / sh,
    },
  };
}

/** What the timeline does not say of the edit, for the person who opens it. */
export function leftOut(edl: Edl, kind: "xml" | "otio"): string[] {
  const clips = edl.video.flatMap((t) => t.clips);
  const out: string[] = [];
  if (kind === "otio" && clips.some((c) => c.box))
    out.push(
      tr(
        "the shots of the mosaics are full frame: .otio has no position nor crop; export to .xml to keep them",
        "les plans des mosaïques sont en plein écran : .otio ne connaît ni position ni recadrage ; exportez en .xml pour les garder",
      ),
    );
  if (clips.some((c) => c.raise))
    out.push(
      tr(
        "very close shots are raised to clear the captions: the strip this leaves at the bottom is black in your editor",
        "les très gros plans sont remontés pour dégager les sous-titres : la bande laissée en bas est noire dans votre logiciel",
      ),
    );
  if (edl.meta.kind !== "music-montage") return out;
  if (clips.some((c) => c.ramp))
    out.push(
      tr(
        "the shots that rush into the cuts play at their own speed",
        "les plans qui accélèrent vers les coupes sont à leur vitesse normale",
      ),
    );
  const moves = new Set(edl.keyframes.map((k) => k.target.split(".").at(-1)));
  if (moves.has("x") || moves.has("y"))
    out.push(
      tr(
        "shots that slide in are at rest from their first frame",
        "les plans qui arrivent en glissant sont en place dès leur première image",
      ),
    );
  if (moves.has("scale"))
    out.push(tr("the slow pushes in are not exported", "les poussées lentes ne sont pas exportées"));
  if (edl.output.texture?.letterbox)
    out.push(
      tr(
        `the black bars are not exported: add them at ${edl.output.texture.letterbox}:1, the mosaics stop at their edge`,
        `les bandes noires ne sont pas exportées : ajoutez-les en ${edl.output.texture.letterbox}:1, les mosaïques s'arrêtent à leur bord`,
      ),
    );
  if (edl.transitions.length > 0)
    out.push(
      tr(
        `${edl.transitions.length} animated passage(s) are plain cuts`,
        `${edl.transitions.length} passage(s) animé(s) deviennent des coupes franches`,
      ),
    );
  return out;
}

const clipFrames = (c: { in: number; out: number }, fps: number) => Math.round((c.out - c.in) * fps);

function placedVideo(edl: Edl, opts: ExportOptions, c: VideoClip): Placed {
  const fps = edl.output.fps;
  const src = edl.sources[c.source];
  const still = opts.stills?.get(c.id);
  const file = still ?? src?.path;
  const path = file ? (isAbsolute(file) ? file : resolve(opts.baseDir, file)) : undefined;
  const placement = placedOnScreen(edl, c) ? placementOf(edl, c) : undefined;
  const sourceFrames = still ? clipFrames(c, fps) : Math.round((src?.durationS ?? 0) * fps);
  return {
    name: c.id,
    ...(path ? { path } : {}),
    at: c.at,
    frames: clipFrames(c, fps),
    inFrame: still ? 0 : Math.round(c.in * fps),
    ...(sourceFrames ? { sourceFrames } : {}),
    ...(placement ? { placement, silent: !!still || !src?.hasAudio } : {}),
    scale: c.transform?.scale ?? 1,
    gainDb: c.gainDb ?? 0,
    ...(c.why?.note ? { note: c.why.note } : {}),
  };
}

function placedAudio(edl: Edl, opts: ExportOptions, c: AudioClip): Placed | undefined {
  if (!c.source) return undefined;
  const fps = edl.output.fps;
  const src = edl.sources[c.source];
  if (!src) return undefined;
  return {
    name: c.id,
    path: isAbsolute(src.path) ? src.path : resolve(opts.baseDir, src.path),
    at: c.at,
    frames: clipFrames(c, fps),
    inFrame: Math.round(c.in * fps),
    ...(src.durationS ? { sourceFrames: Math.round(src.durationS * fps) } : {}),
    gainDb: c.gainDb ?? 0,
  };
}

/**
 * The graphic layers as video tracks above the shots, one per level of overlap: a graphic goes
 * above those on screen with it that the render draws before it.
 */
function layerTracks(edl: Edl, opts: ExportOptions): Placed[][] {
  const tracks: Placed[][] = [];
  for (const [g, key] of graphicKeys(edl.graphics)) {
    const file = opts.layers?.get(key);
    if (!file) continue;
    const [at, end] = [g.fromFrame, g.toFrame];
    const level = tracks.findLastIndex((t) => t.some((p) => p.at < end && at < p.at + p.frames)) + 1;
    tracks[level] ??= [];
    tracks[level].push({
      name: g.id,
      path: resolve(opts.baseDir, file),
      at,
      frames: end - at,
      inFrame: 0,
      sourceFrames: end - at,
      alpha: true,
    });
  }
  return tracks.map((t) => t.sort((a, b) => a.at - b.at));
}

/** Timeline markers: one per edit decision with a reason, one per generated sound effect. */
export function editMarkers(edl: Edl): { frame: number; name: string }[] {
  const out: { frame: number; name: string }[] = [];
  for (const c of edl.video[0]?.clips ?? []) if (c.why?.note) out.push({ frame: c.at, name: c.why.note });
  for (const t of edl.audio)
    for (const c of t.clips) if (c.asset) out.push({ frame: c.at, name: `SFX ${c.asset}` });
  return out.sort((a, b) => a.frame - b.frame);
}

/** Total timeline length in frames. */
export function timelineFrames(edl: Edl): number {
  let end = 0;
  for (const t of edl.video)
    for (const c of t.clips) end = Math.max(end, c.at + clipFrames(c, edl.output.fps));
  return end;
}

// ───────────────────────────── OpenTimelineIO ─────────────────────────────

const rt = (value: number, rate: number) => ({ OTIO_SCHEMA: "RationalTime.1", rate, value });
const range = (start: number, duration: number, rate: number) => ({
  OTIO_SCHEMA: "TimeRange.1",
  start_time: rt(start, rate),
  duration: rt(duration, rate),
});

function otioTrack(name: string, kind: "Video" | "Audio", clips: Placed[], rate: number) {
  const children: unknown[] = [];
  let cursor = 0;
  for (const p of [...clips].sort((a, b) => a.at - b.at)) {
    if (p.at > cursor)
      children.push({
        OTIO_SCHEMA: "Gap.1",
        name: "",
        source_range: range(0, p.at - cursor, rate),
        effects: [],
        markers: [],
        metadata: {},
      });
    children.push({
      OTIO_SCHEMA: "Clip.2",
      name: p.name,
      source_range: range(p.inFrame, p.frames, rate),
      media_references: {
        DEFAULT_MEDIA: p.path
          ? {
              OTIO_SCHEMA: "ExternalReference.1",
              name: basename(p.path),
              target_url: pathToFileURL(p.path).href,
              available_range: p.sourceFrames ? range(0, p.sourceFrames, rate) : null,
              available_image_bounds: null,
              metadata: {},
            }
          : {
              OTIO_SCHEMA: "MissingReference.1",
              name: p.name,
              available_range: null,
              available_image_bounds: null,
              metadata: {},
            },
      },
      active_media_reference_key: "DEFAULT_MEDIA",
      effects: [],
      markers: [],
      enabled: true,
      metadata: { cutkiller: { scale: p.scale, gainDb: p.gainDb, ...(p.note ? { note: p.note } : {}) } },
    });
    cursor = Math.max(cursor, p.at + p.frames);
  }
  return {
    OTIO_SCHEMA: "Track.1",
    name,
    kind,
    source_range: null,
    children,
    effects: [],
    markers: [],
    enabled: true,
    metadata: {},
  };
}

export function toOtio(edl: Edl, opts: ExportOptions): string {
  const rate = edl.output.fps;
  const video = edl.video.map((t, i) =>
    otioTrack(
      `V${i + 1}`,
      "Video",
      t.clips.map((c) => placedVideo(edl, opts, c)),
      rate,
    ),
  );
  const motion = layerTracks(edl, opts).map((clips, i) => otioTrack(`Motion ${i + 1}`, "Video", clips, rate));
  const sourceAudio = otioTrack(
    "A1",
    "Audio",
    (edl.video[0]?.clips ?? [])
      .filter((c) => edl.sources[c.source]?.hasAudio && !opts.stills?.has(c.id))
      .map((c) => placedVideo(edl, opts, c)),
    rate,
  );
  const extra = edl.audio
    .map((t) => ({ t, clips: t.clips.flatMap((c) => placedAudio(edl, opts, c) ?? []) }))
    .filter((x) => x.clips.length > 0)
    .map((x, i) => otioTrack(`A${i + 2} ${x.t.id}`, "Audio", x.clips, rate));
  const markers = editMarkers(edl).map((m) => ({
    OTIO_SCHEMA: "Marker.2",
    name: m.name,
    marked_range: range(m.frame, 0, rate),
    color: "RED",
    comment: "",
    metadata: {},
  }));
  const timeline = {
    OTIO_SCHEMA: "Timeline.1",
    name: opts.title ?? edl.meta.title ?? "CutKiller edit",
    global_start_time: rt(0, rate),
    tracks: {
      OTIO_SCHEMA: "Stack.1",
      name: "tracks",
      source_range: null,
      children: [...video, ...motion, sourceAudio, ...extra],
      effects: [],
      markers,
      enabled: true,
      metadata: {},
    },
    metadata: { cutkiller: { edlVersion: edl.version, profile: edl.meta.profile ?? null } },
  };
  return `${JSON.stringify(timeline, null, 2)}\n`;
}

// ───────────────────────── Final Cut Pro 7 XML (xmeml) ─────────────────────────

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** xmeml rate: integer timebase plus NTSC flag (29.97 → 30 + TRUE). */
function xRate(fps: number): string {
  const timebase = Math.round(fps);
  const ntsc = Math.abs(fps - timebase) > 0.001 ? "TRUE" : "FALSE";
  return `<rate><timebase>${timebase}</timebase><ntsc>${ntsc}</ntsc></rate>`;
}

export function toFcp7Xml(edl: Edl, opts: ExportOptions): string {
  const fps = edl.output.fps;
  const { width, height } = edl.output;
  const total = timelineFrames(edl);
  const files = new Map<string, string>();
  const fileRef = (p: Placed, kind: "video" | "audio"): string => {
    if (!p.path) return "";
    const known = files.get(p.path);
    if (known) return `<file id="${known}"/>`;
    const id = `file-${files.size + 1}`;
    files.set(p.path, id);
    const media =
      kind === "video" && p.alpha
        ? `<media><video><samplecharacteristics>${xRate(fps)}<width>${width}</width><height>${height}</height></samplecharacteristics></video></media>`
        : kind === "video" && p.placement
          ? `<media><video><samplecharacteristics>${xRate(fps)}<width>${p.placement.width}</width><height>${p.placement.height}</height></samplecharacteristics></video>${p.silent ? "" : "<audio><channelcount>2</channelcount></audio>"}</media>`
          : kind === "video"
            ? `<media><video><samplecharacteristics>${xRate(fps)}<width>${width}</width><height>${height}</height></samplecharacteristics></video><audio><channelcount>2</channelcount></audio></media>`
            : "<media><audio><channelcount>2</channelcount></audio></media>";
    return `<file id="${id}"><name>${esc(basename(p.path))}</name><pathurl>${esc(pathToFileURL(p.path).href)}</pathurl>${xRate(fps)}${p.sourceFrames ? `<duration>${p.sourceFrames}</duration>` : ""}${media}</file>`;
  };
  const filter = (name: string, id: string, parameters: string) =>
    `<filter><effect><name>${name}</name><effectid>${id}</effectid><effectcategory>motion</effectcategory><effecttype>motion</effecttype><mediatype>video</mediatype>${parameters}</effect></filter>`;
  /** Scale in % of the source, centre in shares of its size (as Premiere writes it), crop in %. */
  const placed = ({ scale, x, y, crop }: Placement) =>
    filter(
      "Basic Motion",
      "basic",
      `<parameter><parameterid>scale</parameterid><name>Scale</name><value>${(scale * 100).toFixed(3)}</value></parameter><parameter><parameterid>center</parameterid><name>Center</name><value><horiz>${x.toFixed(6)}</horiz><vert>${y.toFixed(6)}</vert></value></parameter>`,
    ) +
    (Object.values(crop).some((v) => v > 1e-4)
      ? filter(
          "Crop",
          "crop",
          Object.entries(crop)
            .map(
              ([side, v]) =>
                `<parameter><parameterid>${side}</parameterid><name>${side}</name><valuemin>0</valuemin><valuemax>100</valuemax><value>${Math.max(0, v * 100).toFixed(3)}</value></parameter>`,
            )
            .join(""),
        )
      : "");
  let n = 0;
  const clipitem = (p: Placed, kind: "video" | "audio") => {
    n++;
    const motion =
      kind === "video" && p.placement
        ? placed(p.placement)
        : kind === "video" && p.scale && p.scale !== 1
          ? `<filter><effect><name>Basic Motion</name><effectid>basic</effectid><effectcategory>motion</effectcategory><effecttype>motion</effecttype><mediatype>video</mediatype><parameter><parameterid>scale</parameterid><name>Scale</name><value>${(p.scale * 100).toFixed(2)}</value></parameter></effect></filter>`
          : "";
    const level =
      kind === "audio" && p.gainDb
        ? `<filter><effect><name>Audio Levels</name><effectid>audiolevels</effectid><effectcategory>audiolevels</effectcategory><effecttype>audiolevels</effecttype><mediatype>audio</mediatype><parameter><parameterid>level</parameterid><name>Level</name><value>${(10 ** (p.gainDb / 20)).toFixed(4)}</value></parameter></effect></filter>`
        : "";
    return `<clipitem id="clipitem-${n}"><name>${esc(p.name)}</name><enabled>TRUE</enabled><duration>${p.sourceFrames ?? p.inFrame + p.frames}</duration>${xRate(fps)}<start>${p.at}</start><end>${p.at + p.frames}</end><in>${p.inFrame}</in><out>${p.inFrame + p.frames}</out>${p.alpha ? "<alphatype>straight</alphatype>" : ""}${fileRef(p, kind)}${motion}${level}</clipitem>`;
  };
  const vtracks = edl.video
    .map((t) => `<track>${t.clips.map((c) => clipitem(placedVideo(edl, opts, c), "video")).join("")}</track>`)
    .join("");
  const layers = layerTracks(edl, opts)
    .map(
      (t, i) =>
        `<track MZ.TrackName="Motion ${i + 1}">${t.map((p) => clipitem(p, "video")).join("")}</track>`,
    )
    .join("");
  const main = (edl.video[0]?.clips ?? [])
    .filter((c) => edl.sources[c.source]?.hasAudio && !opts.stills?.has(c.id))
    .map((c) => placedVideo(edl, opts, c));
  const atracks = [
    `<track>${main.map((p) => clipitem(p, "audio")).join("")}</track>`,
    ...edl.audio
      .map((t) => t.clips.flatMap((c) => placedAudio(edl, opts, c) ?? []))
      .filter((clips) => clips.length > 0)
      .map((clips) => `<track>${clips.map((p) => clipitem(p, "audio")).join("")}</track>`),
  ].join("");
  const markers = editMarkers(edl)
    .map((m) => `<marker><name>${esc(m.name)}</name><comment/><in>${m.frame}</in><out>-1</out></marker>`)
    .join("");
  const name = esc(opts.title ?? edl.meta.title ?? "CutKiller edit");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="5"><sequence id="sequence-1"><name>${name}</name><duration>${total}</duration>${xRate(fps)}<timecode>${xRate(fps)}<string>00:00:00:00</string><frame>0</frame><displayformat>NDF</displayformat></timecode><media><video><format><samplecharacteristics>${xRate(fps)}<width>${width}</width><height>${height}</height><pixelaspectratio>square</pixelaspectratio></samplecharacteristics></format>${vtracks}${layers}</video><audio>${atracks}</audio></media>${markers}</sequence></xmeml>
`;
}
