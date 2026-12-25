import type { Analysis, Edl } from "@cutkiller/core";

/** Music beats projected onto the output timeline (frames), from the EDL's audio clips. */
export function timelineBeats(edl: Edl, analysis: Pick<Analysis, "beats">): number[] {
  const fps = edl.output.fps;
  const out: number[] = [];
  for (const track of edl.audio)
    for (const clip of track.clips) {
      const grid = clip.source === undefined ? undefined : analysis.beats?.[clip.source];
      if (!grid) continue;
      // An edit cut on music may start in the rise of its song.
      const lead = edl.meta.kind === "music-montage" ? (grid.lead ?? []) : [];
      for (const b of [...lead, ...grid.beats])
        if (b >= clip.in && b <= clip.out) out.push(clip.at + (b - clip.in) * fps);
    }
  return out.sort((a, b) => a - b);
}

/** What the drums strike, projected onto the output timeline (frames), for an edit cut on music. */
export function timelineHits(edl: Edl, analysis: Pick<Analysis, "heard">): number[] {
  if (edl.meta.kind !== "music-montage") return [];
  return edl.audio.flatMap((track) =>
    track.clips.flatMap((clip) =>
      (clip.source === undefined ? [] : (analysis.heard?.[clip.source]?.hits ?? []))
        .filter((h) => h.t >= clip.in && h.t <= clip.out)
        .map((h) => clip.at + (h.t - clip.in) * edl.output.fps),
    ),
  );
}
