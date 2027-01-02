/** `cutkiller motion-check edit.edl.json`: the movement of a finished edit, each fault on its own. */
import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { promisify } from "node:util";
import { checkMotion, type Jolt } from "@cutkiller/analyze";
import { clipEnd, type Edl, edlDurationFrames, type Graphic, sortedClips, tr } from "@cutkiller/core";
import { confinePath, ffmpegBin } from "@cutkiller/media";
import { cutsOf, joinOf, MotionTimeline, moveOf, resolveTransitions } from "@cutkiller/motion";
import { type Ink, inkGraphics } from "@cutkiller/render";
import { PresetRegistry } from "@cutkiller/style";
import { checkVerdict, type Eye, eyeOf } from "./colour-check";
import { type Finding, page, tags } from "./colour-report";
import { lookAcross } from "./joins";
import { doRender, readEdl } from "./pipeline";

const run = promisify(execFile);

/** Width the graphics are drawn at to be measured. */
const WIDTH = 960;
/** A figure or a name said last still has this long to be read. */
const LAST_S = 0.6;
/** Difference between the two sides of the edges, on the film (0-255): under it, nobody reads it. */
const CONTRAST = { bad: 30, look: 50 };
/** How far apart the two sides of an edge are taken, in pixels at `WIDTH`, and how many edges make a measure. */
const REACH = 3;
const FEW = 120;
/** Share of the smaller of two graphics that the other may cover. */
const COVER = 0.03;
/** Pixels of ink in the band along the edge of the frame that say something is cut off, and its width. */
const EDGE = 6;
const CUT_OFF = 12;
const ROUNDS = 3;
/** They change the picture or go around the person: no drawing of their own to measure. */
const NO_INK = new Set(["filter", "space", "decor", "cutout"]);

export type Fault =
  | "no_footage"
  | "join_against"
  | "join_clash"
  | "jump"
  | "stutter"
  | "gone_too_soon"
  | "out_of_frame"
  | "collision"
  | "unreadable";

export interface MotionIssue {
  type: Fault;
  severity: "high" | "medium";
  /** Timeline frame where it is seen. */
  frame: number;
  /** Transition, clip or graphic ids it is about. */
  about: string[];
  /** A measure that goes with it, in its own unit. */
  value?: number;
  /** What is around unreadable words is dark. */
  dark?: boolean;
  /** Times it happens in the same shot, when more than once. */
  times?: number;
  /** Where the ink leaves the frame, or how the two graphics meet. */
  side?: ("left" | "right" | "top" | "bottom")[];
}

const full = (g: Graphic): boolean => g.type === "versus" || ("zone" in g && g.zone === "full");

/** Transitions without rush to blend, and words that leave as soon as they are said. */
export function edlFaults(edl: Edl, registry: PresetRegistry): MotionIssue[] {
  const fps = edl.output.fps;
  const transitions = resolveTransitions(edl, registry);
  const timeline = new MotionTimeline(edl, transitions);
  const clips = sortedClips(edl.video[0]?.clips ?? []);
  const issues: MotionIssue[] = [];
  for (const t of transitions) {
    if (!(t.params.type === "gl" || (t.params.type === "dissolve" && t.params.via === "direct"))) continue;
    const k = clips.findIndex((c) => c.at === t.atFrame);
    const [out, into] = [clips[k - 1], clips[k]];
    if (!out || !into) continue;
    const short =
      (t.window[1] > t.atFrame && timeline.handles(out).tail === 0) ||
      (t.atFrame > t.window[0] && timeline.handles(into).head === 0);
    if (short) issues.push({ type: "no_footage", severity: "high", frame: t.atFrame, about: [t.id] });
  }
  for (const g of edl.graphics) {
    const last = g.type === "motion" ? g.cues.at(-1) : undefined;
    if (last !== undefined && g.toFrame - last < LAST_S * fps)
      issues.push({
        type: "gone_too_soon",
        severity: "high",
        frame: last,
        about: [g.id],
        value: (g.toFrame - last) / fps,
      });
  }
  return issues;
}

/** A transition that sweeps the other way than what moves on screen. */
async function joinFaults(edl: Edl, dir: string, registry: PresetRegistry) {
  const issues: MotionIssue[] = [];
  const headings = new Map<string, string>();
  const transitions = resolveTransitions(edl, registry);
  const cuts = cutsOf(sortedClips(edl.video[0]?.clips ?? []), edl.output.fps).filter(([, c]) =>
    transitions.some((t) => t.atFrame === c.at),
  );
  const seen = await lookAcross(edl, dir, cuts);
  const opposite = { left: "right", right: "left", up: "down", down: "up" } as const;
  for (const [before, after] of cuts) {
    const t = transitions.find((x) => x.atFrame === after.at);
    const look = seen.get(after.at);
    if (!t || !look) continue;
    const zoomed = [before.transform.scale, after.transform.scale] as const;
    const way = "direction" in t.params ? (t.params.direction as keyof typeof opposite) : undefined;
    const moves = [moveOf(look.before, "before", zoomed[0]), moveOf(look.after, "after", zoomed[1])];
    const against = way ? moves.filter((m) => m && opposite[m.heading] === way) : [];
    const join = joinOf(look, zoomed);
    if (join.kind === "carry") headings.set(t.id, join.heading);
    if (against.length > 0) {
      const speed = Math.max(...against.map((m) => m?.speed ?? 0));
      issues.push({
        type: "join_against",
        severity: speed >= 0.2 ? "high" : "medium",
        frame: t.atFrame,
        about: [t.id],
        value: speed,
      });
    } else if (join.kind === "clash")
      issues.push({ type: "join_clash", severity: "medium", frame: t.atFrame, about: [t.id] });
  }
  return { issues, headings };
}

/** Stretches of each shot where the shot itself is on screen: no transition, nothing over all of it. */
function spans(edl: Edl, registry: PresetRegistry) {
  const fps = edl.output.fps;
  const hidden: [number, number][] = [
    ...resolveTransitions(edl, registry).map((t) => [t.window[0] - 1, t.window[1] + 1] as [number, number]),
    ...edl.graphics
      .filter((g) => full(g) || g.type === "filter")
      .map((g) => [g.fromFrame - 1, g.toFrame + 1] as [number, number]),
    ...edl.video
      .slice(1)
      .flatMap((t) => t.clips.map((c) => [c.at - 1, clipEnd(c, fps) + 1] as [number, number])),
  ];
  return sortedClips(edl.video[0]?.clips ?? []).flatMap((c) => {
    let free: [number, number][] = [[c.at + 1, clipEnd(c, fps) - 1]];
    for (const [a, b] of hidden)
      free = free.flatMap(([from, to]) =>
        b <= from || a >= to
          ? [[from, to] as [number, number]]
          : ([
              [from, a],
              [b, to],
            ] as [number, number][]),
      );
    const source = edl.sources[c.source];
    return free
      .filter(([from, to]) => to - from >= 8)
      .map(([from, to]) => ({
        id: c.id,
        from,
        to,
        ...(source && !source.still && !c.ramp && !c.freeze
          ? { source: { path: source.path, at: c.in + (from - c.at) / fps } }
          : {}),
      }));
  });
}

/** A jolt a reasoned key asks for (a zoom on a word) is wanted. */
const asked = (edl: Edl, jolt: Jolt): boolean =>
  edl.keyframes.some(
    (k) =>
      k.why &&
      k.target.startsWith(`${jolt.span}.`) &&
      k.keys.some((key) => Math.abs(key.frame - jolt.frame) <= 1),
  );

async function joltFaults(
  edl: Edl,
  dir: string,
  film: string,
  registry: PresetRegistry,
): Promise<MotionIssue[]> {
  const asks = spans(edl, registry).map((s) => ({
    ...s,
    ...(s.source ? { source: { ...s.source, path: resolve(dir, s.source.path) } } : {}),
  }));
  const jolts = await checkMotion({ video: film, fps: edl.output.fps, spans: asks });
  // One line per shot and kind: a rush at another rate hitches all along.
  const found = new Map<string, MotionIssue>();
  for (const j of jolts.filter((j) => !asked(edl, j))) {
    const severity = j.already_there ? "medium" : "high";
    const key = `${j.span} ${j.kind} ${severity}`;
    const known = found.get(key);
    if (known) known.times = (known.times ?? 1) + 1;
    // Already in the rush: to be judged, not a fault of the edit.
    else found.set(key, { type: j.kind, severity, frame: j.frame, about: [j.span], value: j.size });
  }
  return [...found.values()];
}

/** A few instants of a graphic, past its coming in and before its going. */
function instants(edl: Edl, g: Graphic): number[] {
  const fps = edl.output.fps;
  const [a, b] = [g.fromFrame + Math.round(0.5 * fps), g.toFrame - Math.round(0.4 * fps)];
  if (b <= a) return [Math.floor((g.fromFrame + g.toFrame) / 2)];
  const own = Array.from({ length: 6 }, (_, i) => Math.round(a + ((b - a) * i) / 5));
  // And the middle of the time shared with each other graphic.
  for (const other of edl.graphics) {
    const [from, to] = [Math.max(a, other.fromFrame), Math.min(b, other.toFrame)];
    if (other !== g && to > from) own.push(Math.floor((from + to) / 2));
  }
  return [...new Set(own)].sort((x, y) => x - y);
}

async function pictures(film: string, frames: number[], width: number, height: number) {
  const seen = new Map<number, Buffer>();
  if (frames.length === 0) return seen;
  const select = frames.map((f) => `eq(n\\,${f})`).join("+");
  const { stdout } = await run(
    ffmpegBin(),
    [
      ...["-v", "error", "-nostdin", "-i", film, "-an"],
      ...["-vf", `select=${select},scale=${width}:${height},format=gray`, "-fps_mode", "passthrough"],
      ...["-f", "rawvideo", "-"],
    ],
    { encoding: "buffer", maxBuffer: width * height * (frames.length + 2) },
  );
  frames.forEach((f, i) => {
    const one = stdout.subarray(i * width * height, (i + 1) * width * height);
    if (one.length === width * height) seen.set(f, one);
  });
  return seen;
}

/**
 * Median difference, on the film, between the two sides of the edges the graphic draws:
 * the writing against what is around it (or against its panel, when it has one).
 */
export function contrast(
  data: Uint8ClampedArray,
  film: Uint8Array,
  W: number,
  H: number,
): { value: number; under: number } | undefined {
  const alpha = (i: number) => data[i * 4 + 3] as number;
  const luma = (i: number) =>
    0.21 * (data[i * 4] as number) + 0.72 * (data[i * 4 + 1] as number) + 0.07 * (data[i * 4 + 2] as number);
  const inner: number[] = [];
  const outer: number[] = [];
  const around: number[] = [];
  for (let y = 0; y < H - REACH; y++)
    for (let x = 0; x < W - REACH; x++) {
      const i = y * W + x;
      for (const j of [i + REACH, i + REACH * W]) {
        const [a, b] = [alpha(i), alpha(j)];
        const seen = Math.abs((film[i] as number) - (film[j] as number));
        if (a > 200 && b > 200) {
          if (Math.abs(luma(i) - luma(j)) > 90) inner.push(seen);
        } else if ((a > 200 && b < 140) || (b > 200 && a < 140)) {
          outer.push(seen);
          around.push(film[a > 200 ? j : i] as number);
        }
      }
    }
  const middle = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1] as number;
  const found = inner.length >= FEW ? inner : outer;
  if (found.length < FEW) return undefined;
  return { value: middle(found), under: around.length > 0 ? middle(around) : 128 };
}

/** What is drawn over the shots: cut by the frame, one on another, or lost in the picture. */
async function inkFaults(edl: Edl, dir: string, film: string, registry: PresetRegistry) {
  const inks: (Ink & { count: number })[] = [];
  const size = await inkGraphics(
    edl,
    {
      baseDir: dir,
      registry,
      width: WIDTH,
      frames: (g) => (NO_INK.has(g.type) || g.type === "image" ? [] : instants(edl, g)),
    },
    (ink) => {
      let count = 0;
      for (let i = 3; i < ink.data.length; i += 4) if ((ink.data[i] as number) > 128) count++;
      inks.push({ ...ink, count });
    },
  );
  const { width: W, height: H } = size;
  const films = await pictures(
    film,
    [...new Set(inks.map((i) => i.frame))].sort((a, b) => a - b),
    W,
    H,
  );
  const issues: MotionIssue[] = [];
  const of = (id: string) => inks.filter((i) => i.graphic.id === id);
  for (const g of edl.graphics) {
    const own = of(g.id).filter((i) => i.count > 0);
    if (own.length === 0 || full(g)) continue;
    const sides = new Set<NonNullable<MotionIssue["side"]>[number]>();
    let at = 0;
    for (const ink of own) {
      const on = (x: number, y: number) => ((ink.data[(y * W + x) * 4 + 3] as number) > 128 ? 1 : 0);
      let [l, r, t, b] = [0, 0, 0, 0];
      for (let k = 0; k < EDGE; k++) {
        for (let y = 0; y < H; y++) {
          l += on(k, y);
          r += on(W - 1 - k, y);
        }
        for (let x = 0; x < W; x++) {
          t += on(x, k);
          b += on(x, H - 1 - k);
        }
      }
      for (const [name, n] of [
        ["left", l],
        ["right", r],
        ["top", t],
        ["bottom", b],
      ] as const)
        if (n > CUT_OFF) {
          sides.add(name);
          at = ink.frame;
        }
    }
    if (sides.size > 0)
      issues.push({ type: "out_of_frame", severity: "high", frame: at, about: [g.id], side: [...sides] });
    const read = own
      .flatMap((ink) => {
        const under = films.get(ink.frame);
        const seen = under ? contrast(ink.data, under, W, H) : undefined;
        return seen ? [{ ...seen, frame: ink.frame }] : [];
      })
      .sort((a, b) => a.value - b.value);
    const worst = read[read.length >> 1];
    if (worst && worst.value < CONTRAST.look)
      issues.push({
        type: "unreadable",
        severity: worst.value < CONTRAST.bad ? "high" : "medium",
        frame: worst.frame,
        about: [g.id],
        value: worst.value,
        dark: worst.under < 128,
      });
  }
  for (const [k, a] of edl.graphics.entries())
    for (const b of edl.graphics.slice(k + 1)) {
      if (full(a) || full(b)) continue;
      for (const one of of(a.id)) {
        const two = of(b.id).find((i) => i.frame === one.frame);
        if (!two || one.count === 0 || two.count === 0) continue;
        let both = 0;
        for (let i = 3; i < one.data.length; i += 4)
          if ((one.data[i] as number) > 128 && (two.data[i] as number) > 128) both++;
        const share = both / Math.min(one.count, two.count);
        if (share > COVER) {
          issues.push({
            type: "collision",
            severity: "high",
            frame: one.frame,
            about: [a.id, b.id],
            value: share,
          });
          break;
        }
      }
    }
  return issues;
}

export async function motionFaults(edl: Edl, dir: string, film: string) {
  const registry = await PresetRegistry.load();
  const joins = await joinFaults(edl, dir, registry);
  const issues = [
    ...edlFaults(edl, registry),
    ...joins.issues,
    ...(await joltFaults(edl, dir, film, registry)),
    ...(await inkFaults(edl, dir, film, registry)),
  ].sort((a, b) => a.frame - b.frame);
  return { issues, headings: joins.headings };
}

/** A key that steps in one frame, or a changing speed: what in the edit makes a shot jolt. */
function calm(edl: Edl, issue: MotionIssue): boolean {
  const id = issue.about[0];
  if (issue.type === "stutter") {
    const clip = edl.video[0]?.clips.find((c) => c.id === id);
    if (!clip?.ramp) return false;
    delete clip.ramp;
    return true;
  }
  const steps = (keys: readonly { frame: number; value: number; ease?: unknown }[]) =>
    keys.some((key, i) => {
      const prev = keys[i - 1];
      return (
        prev &&
        (key.ease === "hold" || key.frame - prev.frame <= 1) &&
        key.value !== prev.value &&
        Math.abs(key.frame - issue.frame) <= 2
      );
    });
  const before = edl.keyframes.length;
  edl.keyframes = edl.keyframes.filter((k) => !(k.target.startsWith(`${id}.`) && !k.why && steps(k.keys)));
  return edl.keyframes.length < before;
}

/** Corrects only what is at fault; says what it did, per issue. */
export function repair(edl: Edl, issues: readonly MotionIssue[], headings: ReadonlyMap<string, string>) {
  const next = structuredClone(edl);
  const done: { issue: MotionIssue; how: string }[] = [];
  const fps = next.output.fps;
  const graphic = (id: string | undefined) => next.graphics.find((g) => g.id === id);
  /** Moves a graphic by fractions of the frame, when its place is its own. */
  const move = (g: Graphic, dx: number, dy: number): boolean => {
    const place = ("box" in g && g.box ? g.box : "x" in g && "y" in g ? g : undefined) as
      | { x: number; y: number }
      | undefined;
    if (!place) return false;
    place.x = Math.min(0.98, Math.max(0, place.x + dx));
    place.y = Math.min(0.98, Math.max(0, place.y + dy));
    return true;
  };
  for (const issue of issues.filter((i) => i.severity === "high")) {
    const [first, second] = issue.about;
    if (issue.type === "no_footage" || issue.type === "join_against") {
      const t = next.transitions.find((x) => x.id === first);
      if (!t) continue;
      const way = first ? headings.get(first) : undefined;
      if (issue.type === "join_against" && way && t.direction !== way) {
        t.direction = way as NonNullable<typeof t.direction>;
        done.push({ issue, how: tr("turned the way of the movement", "retourné dans le sens du mouvement") });
      } else {
        next.transitions = next.transitions.filter((x) => x !== t);
        done.push({ issue, how: tr("straight cut instead", "coupe franche à la place") });
      }
    } else if (issue.type === "jump" || issue.type === "stutter") {
      if (calm(next, issue)) done.push({ issue, how: tr("the step taken out", "à-coup retiré") });
    } else if (issue.type === "gone_too_soon") {
      const g = graphic(first);
      if (!g) continue;
      g.toFrame = Math.min(edlDurationFrames(next), issue.frame + Math.round(1.2 * fps));
      done.push({ issue, how: tr("kept on screen longer", "laissé plus longtemps") });
    } else if (issue.type === "out_of_frame") {
      const g = graphic(first);
      const sides = new Set(issue.side);
      const dx = (sides.has("left") ? 0.08 : 0) - (sides.has("right") ? 0.08 : 0);
      const dy = (sides.has("top") ? 0.08 : 0) - (sides.has("bottom") ? 0.08 : 0);
      if (g && move(g, dx, dy)) done.push({ issue, how: tr("moved back in", "ramené dans le cadre") });
    } else if (issue.type === "collision") {
      const g = graphic(second);
      if (!g) continue;
      const y = ("box" in g && g.box ? g.box.y : "y" in g ? (g.y as number) : 0.5) ?? 0.5;
      if (move(g, 0, y > 0.3 ? -0.16 : 0.16)) done.push({ issue, how: tr("moved aside", "écarté") });
    } else if (issue.type === "unreadable") {
      const g = graphic(first);
      // A label's ink is its own: light on a dark picture, dark on a light one.
      if (g?.type === "label") {
        g.color = issue.dark ? "#FFFFFF" : "#111111";
        g.shadow = issue.dark ? 0.8 : 0;
        done.push({
          issue,
          how: issue.dark ? tr("light ink", "encre claire") : tr("dark ink", "encre sombre"),
        });
      }
    }
  }
  return { edl: next, done };
}

const n = (v: number, d = 1) => v.toFixed(d).replace(".", tr(".", ","));

const SAID: Record<Fault, (i: MotionIssue) => string> = {
  no_footage: () =>
    tr(
      "the transition has no rush to blend: it freezes",
      "la transition n'a pas d'image à fondre : elle se fige",
    ),
  join_against: () =>
    tr("the transition sweeps against the movement", "la transition balaie à contre-sens du mouvement"),
  join_clash: () => tr("the two shots pull apart", "les deux plans vont en sens contraires"),
  jump: () => tr("the picture jumps at once", "l'image saute d'un coup"),
  stutter: () =>
    tr("the picture stops for one frame in mid-movement", "l'image s'arrête une image en plein mouvement"),
  gone_too_soon: (i) =>
    tr(`gone ${n(i.value ?? 0)} s after its last word`, `parti ${n(i.value ?? 0)} s après son dernier mot`),
  out_of_frame: () => tr("cut by the edge of the frame", "coupé par le bord du cadre"),
  collision: (i) =>
    tr(
      `one on the other (${n((i.value ?? 0) * 100, 0)} %)`,
      `l'un sur l'autre (${n((i.value ?? 0) * 100, 0)} %)`,
    ),
  unreadable: () => tr("lost in the picture behind", "se perd dans l'image"),
};

const inWords = (edl: Edl, i: MotionIssue): string =>
  `${n(i.frame / edl.output.fps)} s · ${i.about.join(" + ")} : ${SAID[i.type](i)}${
    i.times ? tr(` (${i.times} times)`, ` (${i.times} fois)`) : ""
  }${
    (i.type === "jump" || i.type === "stutter") && i.severity === "medium"
      ? tr(", already in the rush", ", déjà dans le rush")
      : ""
  }`;

async function thumbnail(film: string, frame: number): Promise<string> {
  const { stdout } = await run(
    ffmpegBin(),
    [
      ...["-v", "error", "-nostdin", "-i", film, "-vf", `select=eq(n\\,${frame}),scale=480:-2`],
      ...["-frames:v", "1", "-f", "image2pipe", "-c:v", "mjpeg", "-"],
    ],
    { encoding: "buffer", maxBuffer: 8_000_000 },
  );
  return `data:image/jpeg;base64,${stdout.toString("base64")}`;
}

/** Checks the edit; with `fix`, corrects only what is at fault, renders again and checks again. */
export async function motionCheckText(
  edit: string,
  ask: {
    video?: string | undefined;
    out?: string | undefined;
    fix?: boolean | undefined;
    eye?: readonly string[] | undefined;
  },
): Promise<string> {
  const edlPath = confinePath(edit);
  const dir = dirname(resolve(edlPath));
  const stem = resolve(edlPath).replace(/(\.edl)?\.json$/i, "");
  const eye: Eye | undefined = eyeOf(ask.eye);
  let edl = await readEdl(edlPath);
  let film = ask.video ? confinePath(ask.video) : `${stem}-controle.mp4`;
  if (!ask.video) await doRender(edl, edlPath, film, false, false);
  let found = await motionFaults(edl, dir, film);
  const revised: { issue: MotionIssue; how: string }[] = [];
  const fixed = `${stem}-repris.edl.json`;
  for (let round = 0; ask.fix && round < ROUNDS; round++) {
    const { edl: next, done } = repair(edl, found.issues, found.headings);
    if (done.length === 0) break;
    edl = next;
    revised.push(...done);
    await writeFile(fixed, `${JSON.stringify(edl, null, 2)}\n`);
    film = `${stem}-repris.mp4`;
    await doRender(edl, fixed, film, false, false);
    found = await motionFaults(edl, dir, film);
  }
  const { issues } = found;
  const verdict = checkVerdict(issues, eye);
  const base = resolve(ask.out ?? `${stem}-mouvement.html`).replace(/\.html?$/i, "");
  const cards = await Promise.all(
    issues.map(async (i) => {
      const said: Finding[] = [{ level: i.severity === "high" ? "fix" : "look", text: inWords(edl, i) }];
      return `<section><img src="${await thumbnail(film, i.frame)}" alt="" style="max-width:480px">${tags(said)}</section>`;
    }),
  );
  const notes: Finding[] = [
    ...revised.map((r) => ({ level: "done" as const, text: `${inWords(edl, r.issue)} → ${r.how}` })),
    ...(eye?.notes ?? []).map((o) => ({ level: "fix" as const, text: o.text })),
    ...(issues.length === 0
      ? [{ level: "fine" as const, text: tr("no fault measured", "aucun défaut mesuré") }]
      : []),
  ];
  await writeFile(
    `${base}.html`,
    page(
      basename(film),
      tr(
        "Red: a fault of the edit. Yellow: to judge. No fault measured is not a verdict: watch the film.",
        "Rouge : un défaut du montage. Jaune : à juger. Aucun défaut mesuré ne vaut pas accord : regarder le film.",
      ),
      [...(notes.length > 0 ? [`<section>${tags(notes)}</section>`] : []), ...cards],
    ),
  );
  await writeFile(
    `${base}.json`,
    `${JSON.stringify({ version: 1, film: basename(film), ...verdict, issues, ...(revised.length ? { revised } : {}), ...(eye ? { eye } : {}) }, null, 2)}\n`,
  );
  // A second push on the same graphic says nothing new.
  const redone = [...new Set(revised.map((r) => `${inWords(edl, r.issue)} → ${r.how}`))];
  const listed = (severity: string) =>
    issues.filter((i) => i.severity === severity).map((i) => `  ${inWords(edl, i)}`);
  const [high, medium] = [listed("high"), listed("medium")];
  return [
    {
      needs_revision: tr("To be revised", "À reprendre"),
      to_look_at: tr(
        "No serious fault measured: watch it, then --eye ok",
        "Aucun défaut grave mesuré : le regarder, puis --eye ok",
      ),
      accepted: tr("Accepted", "Accepté"),
    }[verdict.status],
    ...(revised.length > 0 ? [tr("Redone:", "Repris :"), ...redone.map((line) => `  ${line}`)] : []),
    ...(high.length > 0 ? [tr("Faults:", "Défauts :"), ...high] : []),
    ...(medium.length > 0 ? [tr("To look at:", "À regarder :"), ...medium] : []),
    ...(revised.length > 0 ? [film, fixed] : []),
    `${base}.html`,
  ].join("\n");
}
