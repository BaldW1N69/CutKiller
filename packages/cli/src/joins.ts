/** `cutkiller joins edit.edl.json`: what moves on each side of the cuts, and how each one should join. */
import { resolve } from "node:path";
import { seeJoins } from "@cutkiller/analyze";
import { type Edl, framesToSeconds, type JoinSeen, type PassContext, sortedClips, tr } from "@cutkiller/core";
import { cutsOf, type Join, joinTransitions } from "@cutkiller/motion";

type Cuts = ReturnType<typeof cutsOf>;

/** Two swept cuts closer than this tire the eye, even when asked for by hand. */
const APART_S = 2;
/** Transitions put there by the tool: the others were chosen by someone. */
const OURS = new Set(["join", "section-break"]);

/** Looks at half a second on each side of these cuts. */
export async function lookAcross(
  edl: Edl,
  edlDir: string,
  cuts: Cuts,
): Promise<ReadonlyMap<number, JoinSeen>> {
  const pathOf = new Map(Object.entries(edl.sources).map(([id, s]) => [id, resolve(edlDir, s.path)]));
  const part = (c: Cuts[number][number]) => ({ path: pathOf.get(c.source) as string, in: c.in, out: c.out });
  const seen = await seeJoins(cuts.map(([before, after]) => ({ before: part(before), after: part(after) })));
  return new Map(cuts.map(([, after], i) => [after.at, seen[i] as JoinSeen]));
}

/** Every cut of the main track joined again; the transitions chosen by hand stay. */
export async function rejoin(
  edl: Edl,
  ctx: PassContext,
  edlDir: string,
): Promise<{ edl: Edl; said: string }> {
  if (edl.meta.kind === "music-montage")
    throw new Error(
      tr(
        "the passages of a music montage follow its beat: they are not chosen from the picture",
        "les passages d'un montage en musique suivent ses temps : ils ne se choisissent pas sur l'image",
      ),
    );
  const fps = edl.output.fps;
  const kept = edl.transitions.filter((t) => !OURS.has(t.why?.kind ?? ""));
  const cuts = cutsOf(sortedClips(edl.video[0]?.clips ?? []), fps).filter(([, c]) =>
    kept.every((t) => t.atFrame !== c.at),
  );
  const joins = await lookAcross(edl, edlDir, cuts);
  const read = new Map<number, Join>();
  const base = { ...edl, transitions: kept };
  const placed = joinTransitions(base, { ...ctx, joins }, cuts, APART_S, ([, c], join) =>
    read.set(c.at, join),
  );
  const taken = new Set(kept.map((t) => t.id));
  let n = 0;
  const id = () => {
    do n++;
    while (taken.has(`t${String(n).padStart(3, "0")}`));
    return `t${String(n).padStart(3, "0")}`;
  };
  const transitions = [...kept, ...placed.map((t) => ({ ...t, id: id() }))].sort(
    (a, b) => a.atFrame - b.atFrame,
  );
  const arrow = { left: "←", right: "→", up: "↑", down: "↓" } as const;
  const lines = cuts.map(([, c]) => {
    const t = placed.find((p) => p.atFrame === c.at);
    const what = t
      ? `${t.preset.split("@")[0]}${t.direction ? ` ${arrow[t.direction]}` : ""}`
      : tr("straight cut", "coupe franche");
    return `${framesToSeconds(c.at, fps).toFixed(1).padStart(6)} s  ${what.padEnd(16)}${read.get(c.at)?.why ?? ""}`;
  });
  return { edl: { ...edl, transitions: transitions as Edl["transitions"] }, said: lines.join("\n") };
}
