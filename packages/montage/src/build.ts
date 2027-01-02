import {
  type Box,
  type Diagnostic,
  type Edl,
  type EdlInput,
  EdlSchema,
  type Lettering,
  type PassContext,
  profileSafeArea,
  titleOverBox,
  tr,
} from "@cutkiller/core";
import { assembleEdl } from "@cutkiller/cut";
import { clearOf, freeBox, matteName } from "@cutkiller/motion";
import { followKeys, rush } from "./action";
import { cells } from "./layouts";
import { type CueSheet, frameAt } from "./music";
import { frameIn } from "./shots";
import {
  isMade,
  MELT_S,
  type Placement,
  passageFrames,
  placements,
  SLIDE_FRAMES,
  type Step,
  type Storyboard,
} from "./storyboard";

type Clip = EdlInput["video"][number]["clips"][number];

/** A held shot whose camera moves less than this gets a slow push (frame widths per second). */
const STILL_CAMERA = 0.03;
/** How the visible passages are drawn. */
const PASSAGES = {
  center: "gl-circle-open@1",
  squares: "gl-random-squares@1",
  fade: "cross-dissolve@1",
  whip: "whip-pan@1",
  flash: "flash-invert@1",
} as const;
const PUSH = 1.06;
/** How much closer a shot arrives on a thud, and the frames it takes to settle. */
const PUNCH = { scale: 1.1, frames: 7 };
/** What is left of the light behind pictures piled up, and the frames it takes. */
const DIMMED = { to: 0.35, frames: 5 };
/** Share of the picture left between the bars that close in, at the last shot before the black. */
const CLOSED = 0.3;
/** Letters of the title while the bars close, one after the other. */
const LETTERS: Lettering[] = ["display", "poster", "serif", "sans", "italic", "heavy"];
/** Length of a jerk of the bars that close (s). */
const JERK_S = 0.22;
/** A name on black: its length, and its width in a wide and in a tall frame. */
const NAME = { most: 24, wide: 0.5, tall: 0.68 };
/** Sound of the shots under the song, when it is kept. */
const KEPT_SOUND_DB = -20;
const TITLE = { aspect: 2.2, most: 40, least: 0.45, readS: 2 };
const FADE_S = 1.2;

export interface BuildOptions {
  board: Storyboard;
  sheet: CueSheet;
  ctx: PassContext;
  /** Directory the EDL will be written to. */
  edlDir: string;
  keepSound?: boolean;
}

/** Id of the film made for a step (someone multiplied, another sky): without that source, it shows its shot as it is. */
export const madeSource = (step: Step): string => `${step.recipe}-${step.id}`;

/** A shot seen closer in; less when there are fewer pixels to spare. */
const closerBy = (height = 1080) => Math.min(1.5, Math.max(1.25, height / 720));

/** The lines of a title: « A | B », the second in the accent voice, `most` at most. Undefined when one is too long. */
export function titleLines(title: string, most = 2): string[] | undefined {
  const lines = title
    .split("|")
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.length >= 1 && lines.length <= most && lines.every((l) => l.length <= TITLE.most)
    ? lines
    : undefined;
}

/** Share of the height left between the profile's letterbox bars. */
export function visibleBand({ format, texture }: PassContext["profile"]): number {
  return texture.letterbox ? Math.min(1, format.width / format.height / texture.letterbox) : 1;
}

/** The storyboard as an ordinary edit, ready for the colour and sound passes. */
export function buildMontage(o: BuildOptions): { edl: Edl; diagnostics: Diagnostic[] } {
  const { board, sheet, ctx } = o;
  const { analysis, profile } = ctx;
  const { fps } = sheet;
  const base = assembleEdl(analysis, profile, { edlDir: o.edlDir });
  const total = sheet.beats.at(-1) as number;
  const full = base.output.width / base.output.height;
  // Cells share the picture left between letterbox bars.
  const band = visibleBand(profile);
  const diagnostics: Diagnostic[] = [];
  const tracks = new Map<string, Clip[]>([["main", []]]);
  const keyframes: NonNullable<EdlInput["keyframes"]> = [];
  const main = tracks.get("main") as Clip[];

  /** Camera move of a source over what is shown of it. */
  const cameraMoves = (source: string, from: number, to: number) => {
    const seen = (analysis.shots?.[source]?.samples ?? []).filter((s) => s.t >= from && s.t <= to);
    return seen.length === 0 ? 0 : seen.reduce((sum, s) => sum + s.motion, 0) / seen.length;
  };
  /** Shots without a face to keep whole, and the axis their frame slides on. */
  const free = new Map<string, "x" | "y">();
  const place = (p: Placement, step: Step): Clip => {
    const id =
      p.shot >= 0 ? `${step.id}-${p.shot + 1}${p.role === "cover" ? "-in" : ""}` : `${step.id}-${p.role}`;
    const still = analysis.sources[p.source]?.still ?? false;
    const length = (p.to - p.from) / fps;
    const cell = p.role === "cell" && step.layout ? cells(step.layout)[p.cell ?? 0] : undefined;
    const left = step.recipe === "close" ? closing(step.shots.length, p.shot) * band : 0;
    const box = cell
      ? { ...cell, y: (1 - band) / 2 + cell.y * band, h: cell.h * band }
      : left > 0 && left < band
        ? { x: 0, y: (1 - left) / 2, w: 1, h: left }
        : undefined;
    const aspect = box ? (full * box.w) / box.h : full;
    // The sliding shot and the same one landed are framed as one: no jump when it lands.
    const lead = p.role === "cover" ? 0 : undefined;
    const run = step.shots[p.shot];
    const from = lead === undefined ? p.in : (run?.in ?? p.in);
    const framed = frameIn(
      { source: p.source, still, in: from, out: from + (p.frozen ? 1 / fps : length) },
      analysis,
      aspect,
      length,
    );
    if (!framed)
      diagnostics.push({
        level: "warning",
        code: "montage.face",
        message: tr(
          `step « ${step.id} »: a face of « ${p.source} » is cut by the frame`,
          `étape « ${step.id} » : un visage de « ${p.source} » est coupé par le cadre`,
        ),
        path: `steps.${step.id}`,
      });
    if (framed?.fill === 0 && !still && !p.frozen) free.set(id, framed.axis);
    if (isMade(step) && analysis.sources[madeSource(step)])
      return {
        id,
        source: madeSource(step),
        in: 0,
        out: length,
        at: p.from,
        why: { kind: `montage-${step.recipe}`, note: step.id },
      };
    return {
      id,
      source: p.source,
      in: still ? 0 : p.in,
      out: (still ? 0 : p.in) + length,
      at: p.from,
      ...(framed && Math.abs(framed.centre - 0.5) > 1e-6
        ? { reframe: { axis: framed.axis, keys: [{ frame: p.from, value: framed.centre }] } }
        : {}),
      ...(box ? { box } : {}),
      ...(run?.tight && !box ? { transform: { scale: closerBy(analysis.sources[p.source]?.height) } } : {}),
      ...(p.frozen ? { freeze: true } : {}),
      ...(o.keepSound ? { gainDb: KEPT_SOUND_DB } : {}),
      why: { kind: `montage-${shownAs(step, board)}`, note: step.id },
    };
  };

  for (const p of placements(board, sheet)) {
    const step = board.steps[p.step] as Step;
    if (p.role === "cell") {
      const id = `${p.layer ? "over" : "cell"}-${(p.cell ?? 0) + 1}`;
      tracks.set(id, [...(tracks.get(id) ?? []), place(p, step)]);
    } else if (p.role === "cover") {
      const clip = place(p, step);
      tracks.set("cover", [...(tracks.get("cover") ?? []), clip]);
      const before = board.steps[p.step - 1]?.layout?.kind;
      keyframes.push({
        target: `${clip.id}.${before === "columns" ? "y" : "x"}`,
        keys: [
          { frame: p.from, value: 1 },
          { frame: p.to, value: 0, ease: "ease-out-cubic" },
        ],
        why: { kind: "montage-cover", note: step.id },
      });
    } else {
      const last = main.at(-1);
      const goesOn =
        p.shot < 0 &&
        !p.frozen &&
        last?.source === p.source &&
        !last.freeze &&
        Math.abs(last.out - p.in) < 0.5 / fps;
      // The shot before a mosaic goes on behind it: one clip.
      if (goesOn) last.out += (p.to - p.from) / fps;
      else main.push(place(p, step));
    }
  }

  if (board.action) {
    const joints = new Set(
      board.steps.filter((s) => s.enter !== "cut").map((s) => sheet.beats[s.fromBeat] as number),
    );
    rush(main, sheet, analysis, (frame) => joints.has(frame));
    for (const clip of [...tracks.values()].flat()) {
      const axis = free.get(clip.id);
      const keys = axis && followKeys(clip, axis, analysis.follow?.[clip.source], fps);
      if (keys) clip.reframe = { axis, keys, why: { kind: "montage-follow" } };
    }
  }

  // The shot behind a pile steps back, or the pictures melt into it.
  for (const step of board.steps) {
    if (step.layout?.kind !== "pile") continue;
    const [from, to] = [frameAt(sheet, step.fromBeat), frameAt(sheet, step.toBeat)];
    const behind = main.find((c) => c.at <= from && c.at + Math.round((c.out - c.in) * fps) >= to);
    if (!behind) continue;
    keyframes.push({
      target: `${behind.id}.opacity`,
      keys: [
        { frame: from, value: 1 },
        { frame: from + DIMMED.frames, value: DIMMED.to, ease: "ease-out" },
        { frame: to, value: DIMMED.to, ease: "ease-out" },
      ],
      why: { kind: "montage-dimmed", note: step.id },
    });
  }
  for (const clip of main) {
    const step = board.steps.find((s) => s.id === clip.why?.note);
    if (
      step?.recipe === "black" ||
      (step?.recipe === "close" && clip.id === `${step.id}-${step.shots.length}`)
    )
      keyframes.push({
        target: `${clip.id}.opacity`,
        keys: [
          { frame: clip.at, value: 0 },
          { frame: clip.at + Math.round((clip.out - clip.in) * fps), value: 0, ease: "ease-out" },
        ],
        why: { kind: "montage-black" },
      });
    if (!step?.punch || clip.freeze || clip.transform) continue;
    keyframes.push({
      target: `${clip.id}.scale`,
      keys: [
        { frame: clip.at, value: PUNCH.scale },
        { frame: clip.at + PUNCH.frames, value: 1, ease: "ease-out-cubic" },
      ],
      why: { kind: "montage-punch" },
    });
  }

  // A slow push on what would sit still.
  let pushed = false;
  for (const clip of main) {
    const frames = Math.round((clip.out - clip.in) * fps);
    const recipe = clip.why?.kind;
    if (clip.freeze) {
      // The held picture keeps the size the push gave it.
      if (pushed && recipe === "montage-freeze")
        keyframes.push({
          target: `${clip.id}.scale`,
          keys: [
            { frame: clip.at, value: PUSH },
            { frame: clip.at + frames, value: PUSH, ease: "ease-out" },
          ],
        });
      continue;
    }
    pushed = false;
    const held = recipe === "montage-long" || recipe === "montage-opening" || recipe === "montage-ending";
    const still = analysis.sources[clip.source]?.still;
    if (
      !held ||
      board.steps.find((s) => s.id === clip.why?.note)?.punch ||
      (!still && cameraMoves(clip.source, clip.in, clip.out) >= STILL_CAMERA)
    )
      continue;
    pushed = true;
    keyframes.push({
      target: `${clip.id}.scale`,
      keys: [
        { frame: clip.at, value: 1 },
        { frame: clip.at + frames, value: PUSH, ease: "ease-out" },
      ],
      why: { kind: "montage-push" },
    });
  }

  const transitions = board.steps.flatMap((step, i) => {
    const durationFrames = passageFrames(step.enter);
    if (durationFrames === 0) return [];
    return [
      {
        id: `t${i}`,
        atFrame: frameAt(sheet, step.fromBeat),
        preset: PASSAGES[step.enter as keyof typeof PASSAGES],
        durationFrames,
        why: { kind: `montage-${step.enter}`, note: step.id },
      },
    ];
  });

  // The song stops on its last beat, or dies away with the picture.
  const end = sheet.sections.at(-1);
  const fades = end !== undefined && (end.trend === "down" || end.level === "calm");
  const ending = main.at(-1);
  if (fades && ending) {
    const from = Math.max(ending.at, total - Math.round(FADE_S * fps));
    keyframes.push({
      target: `${ending.id}.opacity`,
      keys: [
        { frame: from, value: 1 },
        { frame: total, value: 0, ease: "ease-in-out" },
      ],
      why: { kind: "montage-fade" },
    });
  }
  const { music } = board;
  const draft: EdlInput = {
    ...base,
    output: {
      ...base.output,
      fps,
      // A swing goes fast: fewer pictures than this in its blur would show as stripes.
      ...(board.steps.some((s) => s.enter === "whip")
        ? { motionBlur: { ...base.output.motionBlur, maxSamples: 64 } }
        : {}),
    },
    meta: {
      ...base.meta,
      kind: "music-montage",
      ...(board.action ? { ownLight: true } : board.open ? { evenLight: true } : {}),
      ...(board.title ? { title: board.title } : {}),
    },
    sources: Object.fromEntries(
      Object.entries(base.sources).map(([id, s]) => [
        id,
        analysis.sources[id]?.hasVideo && !o.keepSound ? { ...s, hasAudio: false } : s,
      ]),
    ),
    video: [...tracks].sort(([a], [b]) => layer(a) - layer(b)).map(([id, clips]) => ({ id, clips })),
    audio: music
      ? [
          {
            id: "music",
            clips: [
              {
                id: "song",
                source: music.source,
                in: music.in,
                out: music.in + total / fps,
                at: 0,
                fadeInMs: 10,
                fadeOutMs: fades ? FADE_S * 1000 : 60,
                why: { kind: "music" },
              },
            ],
          },
        ]
      : [],
    keyframes,
    transitions,
    markers: { beats: music ? sheet.beats.slice(0, -1) : [] },
  };
  const edl = EdlSchema.parse(draft);
  if (board.steps.some((s) => s.recipe === "black" && s.on))
    edl.graphics = nameOnBlack(edl, board, sheet, diagnostics);
  else if (board.title) {
    edl.graphics = title(edl, board, sheet, ctx, diagnostics);
    edl.graphics.push(...letters(board, sheet, band));
  }
  edl.graphics.push(...barsOver(board, sheet, band), ...inFront(edl, board, sheet));
  return { edl, diagnostics };
}

/** Black bars that close by jerks, on the strokes, or open steadily. */
function barsOver(board: Storyboard, sheet: CueSheet, band: number): Edl["graphics"] {
  return board.steps.flatMap((step): Edl["graphics"] => {
    if (!step.bars) return [];
    const [fromFrame, toFrame] = [frameAt(sheet, step.fromBeat), frameAt(sheet, step.toBeat)];
    const id = { id: `bars-${step.id}`, type: "bars" as const, why: { kind: "montage-bars", note: step.id } };
    if (step.bars.way === "open")
      return [
        {
          ...id,
          fromFrame,
          toFrame,
          keys: [
            { frame: fromFrame, value: 0 },
            { frame: toFrame, value: band, ease: "linear" },
          ],
        },
      ];
    const on = (step.bars.on ?? [step.fromBeat]).map((beat) => frameAt(sheet, beat));
    const keys: { frame: number; value: number; ease?: "ease-in-out" }[] = [
      { frame: fromFrame, value: band },
    ];
    on.forEach((frame, k) => {
      const before = keys.at(-1) as (typeof keys)[number];
      const next = on[k + 1] ?? toFrame;
      const land = Math.min(
        next,
        frame + Math.max(1, Math.round((on.length > 1 ? JERK_S : 0.9) * sheet.fps)),
      );
      if (frame > before.frame) keys.push({ frame, value: before.value, ease: "ease-in-out" });
      keys.push({ frame: land, value: band * (1 - ((k + 1) / on.length) ** 1.6), ease: "ease-in-out" });
    });
    return [{ ...id, fromFrame, toFrame, keys }];
  });
}

/** The people kept before a mosaic. Their outline is drawn afterwards (`cutPerson`), in the file named here. */
function inFront(edl: Edl, board: Storyboard, sheet: CueSheet): Edl["graphics"] {
  return board.steps.flatMap((step): Edl["graphics"] => {
    if (!step.ahead) return [];
    const [fromFrame, end] = [frameAt(sheet, step.fromBeat), frameAt(sheet, step.toBeat)];
    const gone = step.ahead.gone === undefined ? undefined : frameAt(sheet, step.ahead.gone);
    const toFrame = gone === undefined ? end : Math.min(end, gone + Math.ceil(MELT_S * sheet.fps));
    const matte = matteName(edl, fromFrame, toFrame);
    if (!matte) return [];
    return [
      {
        id: `ahead-${step.id}`,
        type: "cutout",
        fromFrame,
        toFrame,
        stand: { matte: `mattes/${matte}`, shift: 0, scale: 1, x: 0 },
        ...(gone === undefined ? {} : { gone }),
        why: { kind: "montage-ahead", note: step.id },
      },
    ];
  });
}

/** The title on black, « small words | NAME », its letters rolling; it stays over the steps after it that ask for it. */
function nameOnBlack(
  edl: Edl,
  board: Storyboard,
  sheet: CueSheet,
  diagnostics: Diagnostic[],
): Edl["graphics"] {
  const lines = titleLines(board.title ?? "", 2);
  const text = lines?.at(-1);
  if (!lines || !text || text.length > NAME.most) {
    diagnostics.push({
      level: "error",
      code: "montage.title",
      message: tr(
        `title on black: « small words | NAME », the name of ${NAME.most} characters at most`,
        `titre sur noir : « petits mots | NOM », le nom de ${NAME.most} caractères au plus`,
      ),
    });
    return [];
  }
  const i = board.steps.findIndex((s) => s.recipe === "black" && s.on);
  let last = i;
  while (board.steps[last + 1]?.title) last++;
  const on = (board.steps[i]?.on ?? []).map((beat) => frameAt(sheet, beat));
  // As wide on a tall picture as on a wide one, for the eye.
  const w = edl.output.width > edl.output.height ? NAME.wide : NAME.tall;
  return [
    {
      id: "title",
      type: "wordmark",
      fromFrame: on[0] as number,
      toFrame: frameAt(sheet, board.steps[last]?.toBeat ?? 0),
      text,
      ...(lines.length > 1 ? { above: lines[0] } : {}),
      box: { x: (1 - w) / 2, y: 0.35, w, h: 0.3 },
      rolls: on.slice(1),
      why: { kind: "montage-title" },
    },
  ];
}

/** Bottom first: the main track, the cells of a mosaic, those of the next one, what slides over all. */
function layer(id: string): number {
  if (id === "main") return 0;
  if (id === "cover") return 30;
  return (id.startsWith("over") ? 20 : 10) + Number(id.split("-")[1]);
}

/** Blocks of a title set around the frame: the top left corner, the bottom right one, then the middle. */
const BLOCKS = { w: 0.42, h: 0.27, gap: 0.02, big: { w: 0.6, h: 0.34 }, line: 16, letter: 0.03 };

/** Two lines of about the same length when one is too long for a block. */
function twoLines(text: string): string[] {
  const words = text.split(/\s+/);
  if (text.length <= BLOCKS.line || words.length < 2) return [text];
  const cut = words
    .map((_, i) => i)
    .slice(1)
    .reduce((a, b) => {
      const gap = (i: number) =>
        Math.abs(words.slice(0, i).join(" ").length - words.slice(i).join(" ").length);
      return gap(b) < gap(a) ? b : a;
    }, 1);
  return [words.slice(0, cut).join(" "), words.slice(cut).join(" ")];
}

/**
 * The title of an opening the song hits in: a block at a time around the frame while the song waits,
 * all gone when it hits and the place shows. Undefined when a face is in the way.
 */
function blocks(
  edl: Edl,
  hit: number,
  lines: readonly string[],
  ctx: PassContext,
): Edl["graphics"] | undefined {
  const safe = profileSafeArea(ctx.profile);
  const band = (1 - visibleBand(ctx.profile)) / 2;
  const [left, top] = [Math.max(safe.left, 0.05), Math.max(safe.top, band + 0.05)];
  const [right, bottom] = [1 - Math.max(safe.right, 0.05), 1 - Math.max(safe.bottom, band + 0.05)];
  const { w, h, gap } = BLOCKS;
  // Between the two others, which never touch it.
  const big = { w: BLOCKS.big.w, h: Math.min(BLOCKS.big.h, bottom - top - 2 * (h + gap)) };
  const middle = { x: (left + right - big.w) / 2, y: (top + bottom - big.h) / 2, ...big };
  // As wide as its words, so that they reach the corner: `letter` is a share of the width in 16:9.
  const longest = Math.max(...twoLines(lines[1] ?? "").map((t) => t.length));
  const letter = (BLOCKS.letter * (16 / 9) * edl.output.height) / edl.output.width;
  const last = Math.min(w, letter * (longest + 1));
  const spots: Box[] = [{ x: left, y: top, w, h }, { x: right - last, y: bottom - h, w: last, h }, middle];
  const boxes = lines.length === 1 ? [middle] : spots.slice(0, lines.length);
  if (boxes.some((b) => !clearOf(edl, ctx, 0, hit, b))) return undefined;
  return lines.map((text, i) => {
    const parts = twoLines(text);
    const from = Math.round((hit * (i + 0.3)) / (lines.length + 1));
    return {
      id: i ? `title-${i + 1}` : "title",
      type: "motion" as const,
      fromFrame: from,
      toFrame: hit,
      content: {
        model: "headline" as const,
        lines: parts.map((t) => ({ text: t, voice: "display" as const })),
        align: boxes[i] === middle ? ("center" as const) : ("bottom-left" as const),
      },
      cues: parts.map((_, k) => from + 2 * k),
      zone: "over" as const,
      box: boxes[i] as Box,
      origin: "manual" as const,
      hides: [],
      why: { kind: "montage-title" },
    };
  });
}

/** Share of the picture between the bars at each shot of a step that closes; none at the last, the black. */
const closing = (count: number, k: number): number =>
  k >= count - 1 ? 0 : 1 - ((1 - CLOSED) * k) / Math.max(1, count - 2);

/** The title again while the bars close, in other letters at each shot, gone with the picture. */
function letters(board: Storyboard, sheet: CueSheet, band: number): Edl["graphics"] {
  const text = titleLines(board.title ?? "", 3)?.[0];
  if (!text) return [];
  const h = 0.9 * CLOSED * band;
  return board.steps.flatMap((step) => {
    if (step.recipe !== "close" || !step.on) return [];
    const at = step.on.map((beat) => frameAt(sheet, beat));
    const [fromFrame, toFrame] = [at[0] as number, at.at(-1) as number];
    return [
      {
        id: `letters-${step.id}`,
        type: "motion" as const,
        fromFrame,
        toFrame,
        content: {
          model: "headline" as const,
          lines: [{ text, voice: "display" as const }],
          align: "center" as const,
        },
        cues: [fromFrame],
        letters: at.slice(0, -1).map((frame, k) => ({ frame, in: LETTERS[k % LETTERS.length] as Lettering })),
        zone: "over" as const,
        box: { x: 0.12, y: (1 - h) / 2, w: 0.76, h },
        origin: "manual" as const,
        hides: [],
        why: { kind: "montage-title" },
      },
    ];
  });
}

/** What the rules of quality see: a take the song hits in, and the pictures that pass after it, are no effect. */
const shownAs = (step: Step, board: Storyboard) =>
  step.hit !== undefined || (board.open?.fromStart && step === board.steps[0])
    ? "reveal"
    : board.open && step.recipe === "burst"
      ? "passing"
      : step.recipe;

/** The title, over the first shots, clear of the faces. */
function title(
  edl: Edl,
  board: Storyboard,
  sheet: CueSheet,
  ctx: PassContext,
  diagnostics: Diagnostic[],
): Edl["graphics"] {
  const [opening] = board.steps;
  const hit = opening?.hit;
  // Gone when the song hits, or when the take stops for the strokes of the intro.
  const gone = board.open?.fromStart && opening ? frameAt(sheet, opening.toBeat) : hit && sheet.beats[hit];
  const lines = titleLines(board.title ?? "", gone === undefined ? 2 : 3);
  if (!lines) {
    diagnostics.push({
      level: "error",
      code: "montage.title",
      message: tr(
        `title: one line, or two separated by « | », of ${TITLE.most} characters at most`,
        `titre : une ligne, ou deux séparées par « | », de ${TITLE.most} caractères au plus`,
      ),
    });
    return [];
  }
  if (gone !== undefined) {
    const set = blocks(edl, gone, lines, ctx);
    if (set) return set;
    lines.splice(2);
  }
  // Over the next step too, unless pictures pop up under the words; an opening too short to be read has no choice.
  const read = frameAt(sheet, opening?.toBeat ?? 0) >= TITLE.readS * sheet.fps;
  const busy = read && ["mosaic", "burst"].includes(board.steps[1]?.recipe ?? "");
  const ends = board.steps.slice(0, busy || gone !== undefined ? 1 : 2).map((s, i) => {
    if (gone !== undefined) return gone;
    // Gone before the next shot slides over it.
    const covered = board.steps[i + 1]?.enter === "cover" ? SLIDE_FRAMES : 0;
    return (sheet.beats[s.toBeat] as number) - covered;
  });
  const side = Math.min(edl.output.width, edl.output.height);
  let spot: { box: Box; to: number } | undefined;
  for (const to of ends.reverse()) {
    const box = freeBox(edl, ctx, 0, to, TITLE.aspect);
    if (box && box.w * edl.output.width >= TITLE.least * side) {
      spot = { box, to };
      break;
    }
  }
  if (!spot) {
    diagnostics.push({
      level: "warning",
      code: "montage.title-room",
      message: tr(
        "no room for the title clear of the faces: it is at the bottom",
        "pas de place pour le titre à l'écart des visages : il est en bas",
      ),
    });
    spot = { box: titleOverBox({}, profileSafeArea(ctx.profile)), to: ends.at(-1) as number };
  }
  return [
    {
      id: "title",
      type: "motion",
      fromFrame: 0,
      toFrame: spot.to,
      content: {
        model: "headline",
        lines: lines.map((text, i) => ({ text, voice: i === 0 ? "display" : "accent" })),
        align: "center",
      },
      // One line after the other, on the beats.
      cues: lines.map((_, i) => Math.min(sheet.beats[i] as number, Math.round(0.3 * i * spot.to))),
      zone: "over",
      box: spot.box,
      origin: "manual",
      hides: [],
      why: { kind: "montage-title" },
    },
  ];
}
