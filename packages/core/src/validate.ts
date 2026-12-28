import type { z } from "zod";
import { isLinearEase } from "./ease";
import { type Edl, EdlSchema, LIMITS, needsPerson, SPATIAL_PROPERTIES } from "./edl";
import { clipRect } from "./framing";
import { tr } from "./i18n";
import { cardOf, cueCount } from "./motion-graphic";
import { clipEnd, clipFrames, mainAudioSpans, rampOffsets, sortedClips } from "./timeline";

export interface Diagnostic {
  level: "error" | "warning" | "info";
  code: string;
  message: string;
  path?: string;
}

export type ParseResult =
  | { ok: true; edl: Edl; diagnostics: Diagnostic[] }
  | { ok: false; diagnostics: Diagnostic[] };

/** Schema parse + semantic invariants. An EDL with any error must not be rendered. */
export function parseEdl(input: unknown): ParseResult {
  const parsed = EdlSchema.safeParse(input);
  if (!parsed.success) return { ok: false, diagnostics: zodDiagnostics(parsed.error) };
  const diagnostics = validateEdl(parsed.data);
  if (diagnostics.some((d) => d.level === "error")) return { ok: false, diagnostics };
  return { ok: true, edl: parsed.data, diagnostics };
}

function zodDiagnostics(error: z.ZodError): Diagnostic[] {
  return error.issues.map((issue) => ({
    level: "error",
    code: `schema.${issue.code}`,
    message: issue.message,
    path: issue.path.join("."),
  }));
}

export function validateEdl(edl: Edl): Diagnostic[] {
  const out: Diagnostic[] = [];
  const err = (code: string, message: string, path?: string) =>
    out.push({ level: "error", code, message, ...(path ? { path } : {}) });
  const fps = edl.output.fps;
  const clipIds = new Map<string, string>();
  const lastFrame = edl.video.reduce((m, t) => t.clips.reduce((n, c) => Math.max(n, clipEnd(c, fps)), m), 0);
  if (lastFrame > LIMITS.durationS * fps)
    err(
      "edl.too-long",
      tr(
        `timeline of ${Math.round(lastFrame / fps)} s, over the ${LIMITS.durationS / 3600} h limit`,
        `timeline de ${Math.round(lastFrame / fps)} s, au-delà de la limite de ${LIMITS.durationS / 3600} h`,
      ),
    );

  const checkId = (id: string, path: string) => {
    if (clipIds.has(id))
      err("id.duplicate", tr(`duplicate clip id « ${id} »`, `identifiant de clip dupliqué « ${id} »`), path);
    clipIds.set(id, path);
  };

  const checkSourceRange = (sourceId: string, inS: number, outS: number, path: string) => {
    const source = edl.sources[sourceId];
    if (!source)
      return err(
        "source.unknown",
        tr(`unknown source « ${sourceId} »`, `source inconnue « ${sourceId} »`),
        path,
      );
    if (inS < 0)
      err(
        "source.range",
        tr(`negative in point (${inS.toFixed(3)} s)`, `point d'entrée négatif (${inS.toFixed(3)} s)`),
        path,
      );
    if (source.durationS !== undefined && !source.still && outS > source.durationS + 1e-3)
      err(
        "source.range",
        tr(
          `out point ${outS.toFixed(3)} s beyond the source (${source.durationS} s)`,
          `point de sortie ${outS.toFixed(3)} s au-delà de la source (${source.durationS} s)`,
        ),
        path,
      );
  };

  edl.video.forEach((track, t) => {
    const clips = sortedClips(track.clips);
    clips.forEach((clip, i) => {
      const path = `video.${t}.${clip.id}`;
      checkId(clip.id, path);
      if (clip.out <= clip.in) err("clip.empty", tr("out must be > in", "out doit être > in"), path);
      else if (clipFrames(clip, fps) < 1) err("clip.empty", "clip plus court qu'une frame", path);
      // A frozen clip reads the picture of its in point only.
      const read = clip.ramp ? clip.in + (rampOffsets(clip, fps).at(-1) as number) : clip.out;
      checkSourceRange(clip.source, clip.in, clip.freeze ? clip.in + 1 / fps : read, path);
      if (clip.box) {
        const { x, y, w, h } = clip.box;
        const rect = clipRect(edl, clip);
        if (x + w > 1 + 1e-9 || y + h > 1 + 1e-9)
          err(
            "clip.box",
            tr(`clip « ${clip.id} »: box outside the frame`, `plan « ${clip.id} » : case hors de l'image`),
            path,
          );
        else if (rect.w < 2 || rect.h < 2)
          err(
            "clip.box",
            tr(`clip « ${clip.id} »: box of no pixel`, `plan « ${clip.id} » : case sans aucun pixel`),
            path,
          );
      }
      if (clip.freeze && clip.audioSplitFrames !== 0)
        err(
          "clip.freeze",
          tr(
            `clip « ${clip.id} »: a frozen clip takes no J/L cut`,
            `plan « ${clip.id} » : un plan figé n'admet pas de J/L cut`,
          ),
          path,
        );
      const prev = clips[i - 1];
      if (prev && clipEnd(prev, fps) > clip.at)
        err(
          "track.overlap",
          tr(
            `overlaps « ${prev.id} » on track ${track.id}`,
            `chevauche « ${prev.id} » sur la piste ${track.id}`,
          ),
          path,
        );
      if (t === 0) {
        const expectedStart = prev ? clipEnd(prev, fps) : 0;
        if (clip.at > expectedStart)
          err(
            "track.gap",
            `trou de ${clip.at - expectedStart} frame(s) sur la piste principale (frames noires)`,
            path,
          );
      }
      if (clip.audioSplitFrames !== 0 && (t !== 0 || !prev || clipEnd(prev, fps) !== clip.at))
        err(
          "split.orphan",
          tr(
            "a J/L cut needs a contiguous previous clip on the main track",
            "un J/L cut exige un clip précédent contigu sur la piste principale",
          ),
          path,
        );
    });
  });

  for (const span of mainAudioSpans(edl)) {
    const path = `video.0.${span.clip.id}`;
    if (span.endFrame <= span.startFrame) err("split.range", "J/L cut plus long que le clip", path);
    // Nothing is heard of a silent source, and a held picture may outlast the sound of its file.
    if (edl.sources[span.clip.source]?.hasAudio === false || span.clip.freeze) continue;
    checkSourceRange(span.clip.source, span.sourceIn, span.sourceOut, `${path}.audio`);
  }

  edl.audio.forEach((track, t) => {
    const clips = sortedClips(track.clips);
    clips.forEach((clip, i) => {
      const path = `audio.${t}.${clip.id}`;
      checkId(clip.id, path);
      if (clip.out <= clip.in) err("clip.empty", tr("out must be > in", "out doit être > in"), path);
      if ((clip.source === undefined) === (clip.asset === undefined))
        err("audio.source", "un clip audio a soit une source, soit un asset (SFX)", path);
      if (clip.source !== undefined) checkSourceRange(clip.source, clip.in, clip.out, path);
      const prev = clips[i - 1];
      if (prev && clipEnd(prev, fps) > clip.at)
        err(
          "track.overlap",
          tr(
            `overlaps « ${prev.id} » on track ${track.id}`,
            `chevauche « ${prev.id} » sur la piste ${track.id}`,
          ),
          path,
        );
      for (const d of clip.duck)
        if (d.toFrame < d.fromFrame) err("audio.duck", "ducking : toFrame < fromFrame", path);
    });
  });

  const spans = new Map<string, { at: number; end: number }>();
  for (const track of edl.video)
    for (const c of track.clips) spans.set(c.id, { at: c.at, end: clipEnd(c, fps) });

  edl.keyframes.forEach((track, k) => {
    const path = `keyframes.${k}`;
    const dot = track.target.lastIndexOf(".");
    const clipId = track.target.slice(0, dot);
    const prop = track.target.slice(dot + 1);
    if (!clipIds.has(clipId))
      err(
        "keyframes.target",
        tr(`unknown target clip « ${clipId} »`, `clip cible inconnu « ${clipId} »`),
        path,
      );
    const span = spans.get(clipId);
    const first = track.keys[0]?.frame ?? 0;
    const last = track.keys.at(-1)?.frame ?? 0;
    if (span && (first < span.at || last > span.end))
      err(
        "keyframes.range",
        tr(
          `animation outside clip « ${clipId} » (frames ${span.at}–${span.end})`,
          `animation hors du clip « ${clipId} » (frames ${span.at}–${span.end})`,
        ),
        path,
      );
    track.keys.forEach((key, i) => {
      const prev = track.keys[i - 1];
      if (prev && key.frame <= prev.frame)
        err("keyframes.order", "frames de keyframes non croissantes", path);
      if (i > 0 && SPATIAL_PROPERTIES.has(prop) && isLinearEase(key.ease))
        err(
          "motion.linear",
          tr(
            `linear interpolation not allowed on « ${prop} » (key ${i}): use an easing or a spring`,
            `interpolation linéaire interdite sur « ${prop} » (clé ${i}) : utiliser un easing ou un spring`,
          ),
          `${path}.keys.${i}`,
        );
    });
  });

  // Transitions sit on a cut of the main track and fit inside both clips.
  const main = sortedClips(edl.video[0]?.clips ?? []);
  let lastEnd = -1;
  for (const [k, t] of [...edl.transitions].sort((a, b) => a.atFrame - b.atFrame).entries()) {
    const path = `transitions.${k}`;
    const idx = main.findIndex((c) => c.at === t.atFrame);
    const prev = main[idx - 1];
    const next = main[idx];
    if (idx < 1 || !prev || !next || clipEnd(prev, fps) !== next.at) {
      err(
        "transition.cut",
        tr(
          `transition « ${t.id} » is not on a cut of the main track`,
          `la transition « ${t.id} » n'est pas sur une coupe de la piste principale`,
        ),
        path,
      );
      continue;
    }
    const boxed = prev.box ? prev : next.box ? next : undefined;
    if (boxed)
      err(
        "transition.box",
        tr(
          `transition « ${t.id} »: clip « ${boxed.id} » fills a box, cut it without a transition`,
          `transition « ${t.id} » : le plan « ${boxed.id} » est dans une case, à couper sans transition`,
        ),
        path,
      );
    const half = Math.ceil(t.durationFrames / 2);
    if (half > clipFrames(prev, fps) || half > clipFrames(next, fps))
      err(
        "transition.range",
        tr(
          `transition « ${t.id} » longer than the clips it joins`,
          `transition « ${t.id} » plus longue que les clips qu'elle relie`,
        ),
        path,
      );
    if (t.atFrame - half < lastEnd)
      err(
        "transition.overlap",
        tr(
          `transition « ${t.id} » overlaps the previous one`,
          `la transition « ${t.id} » chevauche la précédente`,
        ),
        path,
      );
    lastEnd = t.atFrame + half;
  }

  // Moving framing: keys inside the clip, positions inside the source.
  for (const track of edl.video)
    for (const clip of track.clips) {
      if (!clip.reframe) continue;
      const path = `video.${clip.id}.reframe`;
      const end = clipEnd(clip, fps);
      for (const k of clip.reframe.keys) {
        if (k.frame < clip.at || k.frame > end)
          err(
            "reframe.range",
            tr(`reframe key outside clip « ${clip.id} »`, `clé de recadrage hors du clip « ${clip.id} »`),
            path,
          );
        if (k.value < 0 || k.value > 1)
          err(
            "reframe.range",
            tr("reframe position outside the source (0–1)", "position de recadrage hors de la source (0–1)"),
            path,
          );
        // A path measured on the subject, key after key, is not a move drawn between two points.
        const measured = clip.reframe.why?.kind === "montage-follow";
        if (!measured && isLinearEase(k.ease) && k !== clip.reframe.keys[0])
          err(
            "motion.linear",
            tr(
              `reframe of « ${clip.id} » uses linear interpolation`,
              `recadrage de « ${clip.id} » en interpolation linéaire`,
            ),
            path,
          );
      }
    }

  // Graphics: a non-empty span inside the timeline.
  edl.graphics.forEach((g, k) => {
    if (g.toFrame <= g.fromFrame || g.toFrame > lastFrame)
      err(
        "graphics.range",
        tr(
          `graphic « ${g.id} » empty or past the end of the timeline`,
          `graphique « ${g.id} » vide ou au-delà de la fin de la timeline`,
        ),
        `graphics.${k}`,
      );
    if (
      g.type === "versus" &&
      g.rightFrame !== undefined &&
      (g.rightFrame < g.fromFrame || g.rightFrame >= g.toFrame)
    )
      err(
        "graphics.range",
        tr(
          `graphic « ${g.id} »: rightFrame outside the graphic`,
          `graphique « ${g.id} » : rightFrame hors du graphique`,
        ),
        `graphics.${k}.rightFrame`,
      );
    if (
      g.type === "title" &&
      g.lines.some((l) => l.words.some((w) => w.fromFrame < g.fromFrame || w.fromFrame >= g.toFrame))
    )
      err(
        "graphics.range",
        tr(
          `graphic « ${g.id} »: a word comes in outside the graphic`,
          `graphique « ${g.id} » : un mot arrive hors du graphique`,
        ),
        `graphics.${k}.lines`,
      );
  });

  const captionIds = new Set(edl.captions.map((c) => c.id));
  edl.graphics.forEach((g, k) => {
    const path = `graphics.${k}`;
    const box =
      g.type === "motion" ||
      g.type === "title" ||
      g.type === "lottie" ||
      g.type === "wordmark" ||
      g.type === "viewfinder"
        ? g.box
        : undefined;
    if (box && (box.x + box.w > 1 + 1e-9 || box.y + box.h > 1 + 1e-9))
      err(
        "graphics.box",
        tr(`graphic « ${g.id} »: box outside the frame`, `graphique « ${g.id} » : cadre hors de l'image`),
        `${path}.box`,
      );
    if (g.type === "space")
      for (const [i, { box: b }] of (g.scene.model === "screens" ? g.scene.panels : [g.scene]).entries())
        if (b.x + b.w > 1 + 1e-9 || b.y + b.h > 1 + 1e-9)
          err(
            "graphics.box",
            tr(
              `graphic « ${g.id} »: ${g.scene.model === "screens" ? `screen ${i + 1}` : "its object is"} outside the frame`,
              `graphique « ${g.id} » : ${g.scene.model === "screens" ? `écran ${i + 1}` : "objet"} hors de l'image`,
            ),
            g.scene.model === "screens" ? `${path}.scene.panels.${i}.box` : `${path}.scene.box`,
          );
    if (g.type === "tracker")
      for (const [i, m] of g.marks.entries())
        for (const path_ of m.as === "web" ? m.paths : [m.path])
          if (path_.some((p, j) => j > 0 && p.frame <= (path_[j - 1]?.frame ?? 0)))
            err(
              "graphics.range",
              tr(
                `graphic « ${g.id} »: the frames of its mark ${i + 1} must be in order`,
                `graphique « ${g.id} » : les images de son repère ${i + 1} doivent être dans l'ordre`,
              ),
              `${path}.marks.${i}`,
            );
    if (g.type === "filter" && needsPerson(g.filter, g.on) && !g.stand)
      err(
        "graphics.filter",
        tr(
          `graphic « ${g.id} »: this filter needs the person cut out (place it with « cutkiller filter »)`,
          `graphique « ${g.id} » : ce filtre a besoin du détourage de la personne (le poser avec « cutkiller filter »)`,
        ),
        path,
      );
    const inside =
      g.type === "bars"
        ? g.keys.map((k) => k.frame)
        : g.type === "wordmark"
          ? g.rolls
          : g.type === "cutout"
            ? [g.gone ?? g.fromFrame]
            : [];
    if (inside.some((f, i) => f < g.fromFrame || f > g.toFrame || f < (inside[i - 1] ?? 0)))
      err(
        "graphics.range",
        tr(
          `graphic « ${g.id} »: its frames must be in order, inside the graphic`,
          `graphique « ${g.id} » : ses images doivent être dans l'ordre, pendant le graphique`,
        ),
        path,
      );
    if (g.type === "decor")
      for (const [i, gag] of g.gags.entries()) {
        if (gag.fromFrame < g.fromFrame || gag.toFrame > g.toFrame || gag.toFrame <= gag.fromFrame)
          err(
            "graphics.range",
            tr(
              `graphic « ${g.id} »: gag ${i + 1} is not inside its decor`,
              `graphique « ${g.id} » : le gag ${i + 1} n'est pas pendant son décor`,
            ),
            `${path}.gags.${i}`,
          );
        if (gag.as === "words" ? !gag.text : !gag.src)
          err(
            "graphics.gag",
            tr(
              `graphic « ${g.id} »: gag ${i + 1} has nothing to show`,
              `graphique « ${g.id} » : le gag ${i + 1} n'a rien à montrer`,
            ),
            `${path}.gags.${i}`,
          );
        const { x, y, w, h } = gag.box;
        if (x + w <= 0 || y + h <= 0)
          err(
            "graphics.box",
            tr(
              `graphic « ${g.id} »: gag ${i + 1} is outside the frame`,
              `graphique « ${g.id} » : le gag ${i + 1} est hors de l'image`,
            ),
            `${path}.gags.${i}.box`,
          );
      }
    if (g.type !== "motion") return;
    const c = g.content;
    const expected = cueCount(c);
    if (
      g.cues.length !== expected ||
      g.cues.some((f, i) => f < g.fromFrame || f >= g.toFrame || f <= (g.cues[i - 1] ?? -1))
    )
      err(
        "graphics.cues",
        tr(
          `graphic « ${g.id} »: ${expected} cue(s) expected, in order, inside the graphic`,
          `graphique « ${g.id} » : ${expected} repère(s) attendu(s), dans l'ordre et pendant le graphique`,
        ),
        `${path}.cues`,
      );
    const { of: said, part: emphasis } = cardOf(c).emphasis?.(c) ?? {};
    if (emphasis !== undefined && !said?.includes(emphasis))
      err(
        "graphics.emphasis",
        tr(
          `graphic « ${g.id} »: « ${emphasis} » is not in its text`,
          `graphique « ${g.id} » : « ${emphasis} » absent de son texte`,
        ),
        `${path}.content.emphasis`,
      );
    const item = cardOf(c).item?.(c);
    if (item?.index !== undefined && item.index >= item.of)
      err(
        "graphics.emphasis",
        tr(
          `graphic « ${g.id} »: no item ${item.index} to emphasize`,
          `graphique « ${g.id} » : pas de valeur ${item.index} à mettre en valeur`,
        ),
        `${path}.content.emphasize`,
      );
    for (const id of g.hides)
      if (!captionIds.has(id))
        out.push({
          level: "warning",
          code: "graphics.hides",
          message: tr(
            `graphic « ${g.id} » hides an unknown caption « ${id} »`,
            `le graphique « ${g.id} » masque un sous-titre inconnu « ${id} »`,
          ),
          path: `${path}.hides`,
        });
  });

  // Captions: in order, never overlapping, words inside their caption and in spoken order.
  let captionEnd = 0;
  edl.captions.forEach((c, k) => {
    const path = `captions.${k}`;
    if (c.toFrame <= c.fromFrame)
      err("captions.range", tr(`empty caption « ${c.id} »`, `sous-titre « ${c.id} » vide`), path);
    if (c.fromFrame < captionEnd)
      err(
        "captions.overlap",
        tr(
          `caption « ${c.id} » overlaps the previous one`,
          `le sous-titre « ${c.id} » chevauche le précédent`,
        ),
        path,
      );
    captionEnd = Math.max(captionEnd, c.toFrame);
    let prevFrom = -1;
    let prevLine = 0;
    c.words.forEach((w, i) => {
      const wpath = `${path}.words.${i}`;
      if (w.fromFrame < c.fromFrame || w.fromFrame >= c.toFrame || w.toFrame <= w.fromFrame)
        err(
          "captions.word-range",
          tr(
            `word « ${w.text} » outside its caption « ${c.id} »`,
            `mot « ${w.text} » hors de son sous-titre « ${c.id} »`,
          ),
          wpath,
        );
      if (w.fromFrame < prevFrom)
        err(
          "captions.word-order",
          tr(`words of caption « ${c.id} » out of order`, `mots du sous-titre « ${c.id} » dans le désordre`),
          wpath,
        );
      if (w.line < prevLine || w.line > prevLine + 1)
        err(
          "captions.lines",
          tr(
            `lines of caption « ${c.id} » not consecutive`,
            `lignes du sous-titre « ${c.id} » non consécutives`,
          ),
          wpath,
        );
      prevFrom = w.fromFrame;
      prevLine = w.line;
    });
    if ((c.words[0]?.line ?? 0) !== 0)
      err(
        "captions.lines",
        tr(
          `caption « ${c.id} » must start on line 0`,
          `le sous-titre « ${c.id} » doit commencer à la ligne 0`,
        ),
        path,
      );
  });

  return out;
}
