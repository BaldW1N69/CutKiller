/** Edits cut on a song (`meta.kind: "music-montage"`): on the beat, faces whole, nothing twice, varied. */
import {
  type Analysis,
  clipEnd,
  clipFraming,
  clipRect,
  type Edl,
  edlDurationFrames,
  tr,
  type VideoClip,
} from "@cutkiller/core";
import { timelineBeats, timelineHits } from "@cutkiller/cut";
import { type CheckResult, graded, notEvaluated, type Violation } from "../report";

/** The rules about someone talking: they say nothing of an edit cut on a song, and do not count in it. */
export const SPEECH_RULES: ReadonlySet<string> = new Set([
  "montage.silences",
  "montage.fillers",
  "montage.whole-words",
  "montage.hook",
  "montage.tail",
  // Shots may land on a half beat: `montage.music-cues` judges them.
  "montage.beat-cuts",
  "montage.jl-cuts",
  "montage.punch-ins",
  "captions.sync",
  "captions.density",
  "captions.reading-time",
  "captions.safe-zones",
  "captions.contrast",
  // The left and the right of a song are its own.
  "audio.channel-balance",
  "audio.dialogue-balance",
  "audio.ducking",
  "editorial.illustrations",
  "editorial.ending",
  "editorial.hook",
  "editorial.meta-talk",
]);

/** The rules of these edits alone. */
export const MUSIC_RULES: ReadonlySet<string> = new Set([
  "montage.music-cues",
  "montage.cell-faces",
  "montage.no-repeat",
  "montage.variety",
  "montage.drop",
]);

const CUE_TOLERANCE = 1;
/** Faces that count, as when the shots are framed. */
const FACE = { score: 0.75, width: 0.03 };
/** Share of a face shown from which it is there, and up to which it is cut. */
const CUT = { from: 0.05, to: 0.95 };

const allClips = (edl: Edl) => edl.video.flatMap((t) => t.clips.map((clip) => ({ track: t.id, clip })));

/**
 * Every cut, cell and landing within a frame of a beat, a half beat or a stroke of the drums, or in an
 * even run faster than half beats: thirds, quarters. The ends of the run fall on the music, as the rest.
 */
export function checkMusicCues(edl: Edl, analysis: Analysis | undefined): CheckResult {
  const id = "montage.music-cues";
  const { fps } = edl.output;
  const beats = timelineBeats(edl, analysis ?? {});
  if (beats.length < 2) return notEvaluated(id, tr("no beat to cut on", "aucun temps sur lequel couper"));
  const total = edlDurationFrames(edl);
  const cues = [0, ...beats, ...beats.slice(1).map((b, i) => (b + (beats[i] as number)) / 2), total];
  cues.push(...timelineHits(edl, analysis ?? {}));
  const events = new Map<number, string>();
  for (const { track, clip } of allClips(edl)) {
    // What slides over the picture counts when it lands.
    if (track !== "cover") events.set(clip.at, clip.id);
    if (!events.has(clipEnd(clip, fps))) events.set(clipEnd(clip, fps), clip.id);
  }
  for (const t of edl.transitions) events.set(t.atFrame, t.id);
  events.delete(0);
  events.delete(total);
  const violations: Violation[] = [];
  const order = [...events.keys()].sort((a, b) => a - b);
  const beat = ((beats.at(-1) as number) - (beats[0] as number)) / (beats.length - 1);
  const inRun = (frame: number) => {
    const i = order.indexOf(frame);
    const [before, after] = [frame - (order[i - 1] ?? 0), (order[i + 1] ?? total) - frame];
    return Math.abs(before - after) <= CUE_TOLERANCE && Math.max(before, after) < beat / 2 - 1;
  };
  for (const [frame, what] of events) {
    const off = Math.min(...cues.map((c) => Math.abs(c - frame)));
    if (off > CUE_TOLERANCE + 1e-6 && !inRun(frame))
      violations.push({
        message: tr(
          `${what}: ${off.toFixed(1)} frames from the nearest beat or half beat`,
          `${what} : à ${off.toFixed(1)} images du temps ou demi-temps le plus proche`,
        ),
        frame,
      });
  }
  return graded(id, events.size, violations, { cues: events.size, beats: beats.length });
}

/** Seconds of quiet that make a drop felt, and longest held shot of a heavy song after it. */
const DROP = { waitS: 2, holdS: 1.8 };

/** Where the song explodes: it is waited for, a picture lands on it, and a heavy song keeps hitting. */
export function checkDrop(edl: Edl, analysis: Analysis | undefined): CheckResult {
  const id = "montage.drop";
  const { fps } = edl.output;
  const song = edl.audio
    .flatMap((t) => t.clips)
    .find((c) => c.source !== undefined && analysis?.beats?.[c.source]?.drops);
  const total = edlDurationFrames(edl);
  if (!song?.source) return notEvaluated(id, tr("no drop heard", "aucune explosion entendue"));
  const drops = (analysis?.beats?.[song.source]?.drops ?? [])
    .map((d) => ({ at: song.at + (d.t - song.in) * fps, db: d.db }))
    // Heard at the very start: the edit cut off the wait. Too near the end: nothing follows.
    .filter((d) => d.at > -DROP.waitS * fps && d.at < total - 3 * fps);
  const drop = drops.sort((a, b) => b.db - a.db)[0];
  if (!drop) return notEvaluated(id, tr("no drop in the edit", "aucune explosion dans le montage"));
  const violations: Violation[] = [];
  const frame = Math.max(0, Math.round(drop.at));
  if (drop.at < DROP.waitS * fps)
    violations.push({
      message: tr(
        "the song explodes with nothing before it: the wait was cut off",
        "le morceau explose sans rien avant : l'attente a été coupée",
      ),
      frame,
    });
  const shots = allClips(edl)
    .filter(({ track }) => track !== "cover")
    .map(({ clip }) => clip);
  const near = Math.min(...shots.map((c) => Math.abs(c.at - drop.at)));
  // A take chosen for what it shows at that instant needs no cut there.
  const within = shots.some(
    (c) => c.why?.kind === "montage-reveal" && c.at < drop.at && clipEnd(c, fps) > drop.at,
  );
  if (!within && near > CUE_TOLERANCE + 1e-6)
    violations.push({
      message: tr("no picture lands where the song explodes", "aucune image n'arrive sur l'explosion"),
      frame,
    });
  const mood = analysis?.heard?.[song.source]?.mood;
  const after = (analysis?.beats?.[song.source]?.sections ?? []).find(
    (s) => s.end > song.in + drop.at / fps + 1,
  );
  // Drums that hit without a rest, on a dark or tense song.
  const heavy =
    mood &&
    Math.max(mood.dark, mood.intense) >= Math.max(...Object.values(mood)) &&
    after?.level === "strong" &&
    (after.attacks ?? 0) >= 4;
  if (heavy)
    for (const c of shots) {
      const end = clipEnd(c, fps);
      // The last picture may stay.
      if (c.at < drop.at - 1 || end >= total - 1 || end - c.at <= DROP.holdS * fps) continue;
      violations.push({
        message: tr(
          `${c.id}: held ${((end - c.at) / fps).toFixed(1)} s while the song hits hard`,
          `${c.id} : tenu ${((end - c.at) / fps).toFixed(1)} s alors que le morceau frappe fort`,
        ),
        frame: c.at,
      });
    }
  return graded(id, 2 + shots.length, violations, { at: Math.round((100 * drop.at) / fps) / 100 });
}

/** The part of the source a clip shows, in fractions of it (a slow push aside). */
function shown(edl: Edl, clip: VideoClip): { x: [number, number]; y: [number, number] } | undefined {
  const source = edl.sources[clip.source];
  if (!source?.width || !source.height) return undefined;
  const { w, h } = clipRect(edl, clip);
  const ratio = w / h / (source.width / source.height);
  const [sx, sy] = [Math.min(1, ratio), Math.min(1, 1 / ratio)];
  const framing = clipFraming(edl, clip);
  const centre = framing && framing.centreAt(clip.at) / (framing.axis === "x" ? source.width : source.height);
  const [cx, cy] = [framing?.axis === "x" ? centre : 0.5, framing?.axis === "y" ? centre : 0.5] as number[];
  const span = (c = 0.5, size: number): [number, number] => [c - size / 2, c + size / 2];
  return { x: span(cx, sx), y: span(cy, sy) };
}

/** No face cut by the edge of a mosaic's cell. */
export function checkCellFaces(edl: Edl, analysis: Analysis | undefined): CheckResult {
  const id = "montage.cell-faces";
  const cells = allClips(edl).filter(({ clip }) => clip.box);
  if (cells.length === 0) return notEvaluated(id, tr("no mosaic", "aucune mosaïque"));
  const overlap = ([a, b]: [number, number], from: number, size: number) =>
    Math.max(0, Math.min(b, from + size) - Math.max(a, from)) / size;
  const violations: Violation[] = [];
  let withFaces = 0;
  for (const { clip } of cells) {
    const subjects = analysis?.subjects?.[clip.source];
    const crop = shown(edl, clip);
    if (!subjects || !crop) continue;
    const still = edl.sources[clip.source]?.still;
    const faces = subjects.samples
      .filter((s) => still || (s.t >= clip.in - 1e-6 && s.t <= clip.out + 1e-6))
      .flatMap((s) => s.faces.filter((f) => f.score >= FACE.score && f.w >= FACE.width));
    if (faces.length === 0) continue;
    withFaces++;
    const cut = faces.some((f) => {
      const share = overlap(crop.x, f.x, f.w) * overlap(crop.y, f.y, f.h);
      return share > CUT.from && share < CUT.to;
    });
    if (cut)
      violations.push({
        message: tr(
          `${clip.id}: a face of « ${clip.source} » is cut by the edge of its cell`,
          `${clip.id} : un visage de « ${clip.source} » est coupé par le bord de sa case`,
        ),
        frame: clip.at,
      });
  }
  if (withFaces === 0) return notEvaluated(id, tr("no face in the cells", "aucun visage dans les cases"));
  return graded(id, withFaces, violations, { cells: cells.length, withFaces });
}

/** No instant of a shot seen twice; a held picture and what slides in before landing are the same shot. */
export function checkNoRepeat(edl: Edl): CheckResult {
  const { fps } = edl.output;
  // Black all along: never seen.
  const unseen = new Set(
    edl.keyframes.filter((k) => k.keys.every((key) => key.value === 0)).map((k) => k.target),
  );
  const clips = allClips(edl)
    .filter(({ track, clip }) => track !== "cover" && !clip.freeze && !unseen.has(`${clip.id}.opacity`))
    .map(({ clip }) => clip)
    .sort((a, b) => a.at - b.at);
  const violations: Violation[] = [];
  clips.forEach((clip, i) => {
    const still = edl.sources[clip.source]?.still;
    const twice = clips
      .slice(0, i)
      .find(
        (c) =>
          c.source === clip.source &&
          (still
            ? clipEnd(c, fps) !== clip.at
            : Math.min(c.out, clip.out) - Math.max(c.in, clip.in) > 1.5 / fps),
      );
    if (twice)
      violations.push({
        message: tr(
          `${clip.id}: this instant of « ${clip.source} » is already in ${twice.id}`,
          `${clip.id} : cet instant de « ${clip.source} » est déjà dans ${twice.id}`,
        ),
        frame: clip.at,
      });
  });
  return graded("montage.no-repeat", clips.length, violations, { shots: clips.length });
}

/** Never the same effect twice in a row, nor two mosaics of the same shape; held shots may follow each other. */
export function checkVariety(edl: Edl): CheckResult {
  const steps = new Map<string, { recipe: string; at: number; boxes: string[] }>();
  for (const { track, clip } of allClips(edl)) {
    const { kind, note } = clip.why ?? {};
    if (!kind?.startsWith("montage-") || !note) continue;
    const at = track === "cover" ? clipEnd(clip, edl.output.fps) : clip.at;
    const step = steps.get(note) ?? { recipe: kind.slice("montage-".length), at, boxes: [] };
    step.at = Math.min(step.at, at);
    if (clip.box)
      step.boxes.push([clip.box.x, clip.box.y, clip.box.w, clip.box.h].map((v) => v.toFixed(3)).join());
    steps.set(note, step);
  }
  const order = [...steps.values()].sort((a, b) => a.at - b.at);
  if (order.length < 2) return notEvaluated("montage.variety", tr("a single step", "une seule étape"));
  const shape = (s: { boxes: string[] }) => [...s.boxes].sort().join(" ");
  const violations: Violation[] = [];
  order.slice(1).forEach((step, i) => {
    const before = order[i] as typeof step;
    if (step.recipe !== before.recipe || ["long", "passing"].includes(step.recipe)) return;
    if (step.recipe === "mosaic" && shape(step) !== shape(before)) return;
    // A landscape, then people: two takes under other skies are one passage.
    if (step.recipe === "sky" && order[i - 1]?.recipe !== "sky") return;
    violations.push({
      message:
        step.recipe === "mosaic"
          ? tr("two mosaics of the same shape in a row", "deux mosaïques de même forme de suite")
          : tr(`« ${step.recipe} » twice in a row`, `« ${step.recipe} » deux fois de suite`),
      frame: step.at,
    });
  });
  return graded("montage.variety", order.length - 1, violations, {
    recipes: [...new Set(order.map((s) => s.recipe))].join(", "),
  });
}
