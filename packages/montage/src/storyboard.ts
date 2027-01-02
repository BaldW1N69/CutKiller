import { type Analysis, type Diagnostic, tr } from "@cutkiller/core";
import { z } from "zod";
import { type CueSheet, frameAt } from "./music";

export const LayoutSchema = z.union([
  z.object({
    kind: z.enum(["columns", "rows"]),
    count: z.union([z.literal(3), z.literal(4), z.literal(5), z.literal(6)]),
  }),
  z.object({ kind: z.literal("grid"), count: z.literal(4) }),
  z.object({ kind: z.literal("pile"), count: z.union([z.literal(3), z.literal(4), z.literal(5)]) }),
]);

/** `in`: what shows on the beat the shot arrives on (seconds in the file). */
export const ShotSchema = z.object({
  source: z.string(),
  in: z.number().nonnegative(),
  /** Closer in, for a shot just seen whole. */
  tight: z.boolean().optional(),
});

export const StepSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]+$/),
  recipe: z.enum([
    "opening",
    "mosaic",
    "burst",
    "long",
    "freeze",
    "clones",
    "close",
    "black",
    "sky",
    "object",
    "ending",
  ]),
  /** Beats of the cue sheet, halves allowed; any fraction in an edit that follows the strokes of an intro. */
  fromBeat: z.number(),
  toBeat: z.number(),
  /** Shots in order of appearance. */
  shots: z.array(ShotSchema).min(1).max(64),
  /** Mosaic and burst: one shot every beat, or every half beat. */
  every: z.union([z.literal(0.5), z.literal(1)]).default(1),
  /**
   * Burst that follows the drums: the beat each shot arrives on (any fraction), the first on `fromBeat`.
   * Mosaic: the same for its cells. Close: the same, black bars closing in at each shot, the last one
   * black: the breath before the song hits again. Clones: for each person, `shots` being instants of the same file.
   * Black: the beat the title comes on, then those its letters roll on, right at the last.
   * Sky: the beat of each `show`.
   * Object, whose shots are a place and the take of an object: the beat the object comes alone over the place,
   * then the one the rest of its picture comes on.
   */
  on: z.array(z.number().nonnegative()).min(1).max(64).optional(),
  /**
   * Sky, whose shots are a take and another sky: what is seen from each beat of `on`. `own`: the take as filmed.
   * `all`: under the other sky. `first`: the same with the nearest person alone, those who stand before the sky
   * still missing. `sky`: the other sky alone.
   */
  show: z
    .array(z.enum(["own", "all", "first", "sky"]))
    .min(1)
    .max(8)
    .optional(),
  /**
   * Mosaic: the person of the shot behind stays in front of the cells. `gone`: the beat they turn white on and
   * melt away; left out, they stay to the end of the step.
   */
  ahead: z.object({ gone: z.number().nonnegative().optional() }).optional(),
  /**
   * Black bars over the step. `close`: down to black, a part of the way on each beat of `on` (left out: in one go).
   * `open`: from black to the whole picture, steadily, all along the step.
   */
  bars: z
    .object({
      way: z.enum(["close", "open"]),
      on: z.array(z.number().nonnegative()).min(1).max(8).optional(),
    })
    .optional(),
  /**
   * How the step arrives. `cover`: its first shot slides over the picture and lands on the beat. `fade`: melts in.
   * `whip`: the camera swings to it. `flash`: two pictures in negative.
   */
  enter: z.enum(["cut", "cover", "center", "squares", "fade", "whip", "flash"]).default("cut"),
  /** Each full-frame shot of the step arrives a little closer and settles at once: the thud is seen. */
  punch: z.boolean().optional(),
  layout: LayoutSchema.optional(),
  /** Mosaic: the shot seen behind while it fills, when the one before cannot last that long. */
  under: ShotSchema.optional(),
  /** Opening: carries the title. After a black, a step it goes on over. */
  title: z.boolean().optional(),
  /**
   * Opening in one take: the beat the song hits on, while the shot goes on. The title is gone by then.
   * In an edit cut from the start of the song, the held shot that takes the opening up again.
   */
  hit: z.number().int().positive().optional(),
});

/** The edit in words: what happens on which beats. Claude may rewrite it; `checkStoryboard` has the last word. */
export const StoryboardSchema = z.object({
  version: z.literal(1),
  variant: z.number().int().min(0).default(0),
  /** The model it was planned on, when it is not the usual one. */
  model: z.literal("postcards").optional(),
  /** Pace asked for; left out, the one the song calls for. */
  pace: z.enum(["soft", "moderate", "driving"]).optional(),
  /**
   * For what races, jumps or drifts: the frame follows the subject, the pictures rush from one
   * cut to the next, each shot keeps its own light.
   */
  action: z.boolean().optional(),
  title: z.string().max(126).optional(),
  /** The shot asked for to open on, and the instant of it (seconds) that must fall on the hit of the song. */
  open: ShotSchema.extend({
    /** From the first note of the song: the take stops, the strokes of the intro play, it goes on for the hit. */
    fromStart: z.boolean().optional(),
  }).optional(),
  music: z.object({ source: z.string(), in: z.number(), out: z.number() }).optional(),
  steps: z.array(StepSchema).min(1),
});

export type Shot = z.infer<typeof ShotSchema>;
export type Step = z.infer<typeof StepSchema>;
export type Storyboard = z.infer<typeof StoryboardSchema>;

/** Frames a shot takes to slide over the picture before landing on its beat. */
export const SLIDE_FRAMES = 8;
/** Length of the other visible passages, centred on the beat. */
export const PASSAGE_FRAMES = 10;
const FADE_FRAMES = 20;
const WHIP_FRAMES = 10;
const FLASH_FRAMES = 2;

/** Frames of the passage a step arrives by, centred on its beat; 0 when it has none. */
export const passageFrames = (enter: Step["enter"]): number =>
  ({
    cut: 0,
    cover: 0,
    fade: FADE_FRAMES,
    center: PASSAGE_FRAMES,
    squares: PASSAGE_FRAMES,
    whip: WHIP_FRAMES,
    flash: FLASH_FRAMES,
  })[enter];

/** A shot on the timeline, in output frames; `in` is the file's time at `from`. */
export interface Placement {
  step: number;
  shot: number;
  /**
   * `main`: full frame. `cell`: in a mosaic. `cover`: sliding in, over the rest.
   * `hold`: the main track behind a full mosaic, where nothing shows.
   */
  role: "main" | "cell" | "cover" | "hold";
  source: string;
  from: number;
  to: number;
  in: number;
  /** One picture, held. */
  frozen?: boolean;
  /** Cell number, and the layer: a second mosaic fills over the first. */
  cell?: number;
  layer?: 0 | 1;
}

/** A person kept in front takes this long to melt away (s). */
export const MELT_S = 0.24;

/** Shots one after the other, full frame. */
const isRun = (step: Step): boolean => step.recipe === "burst" || step.recipe === "close";

/** A picture made of several shots, a film of its own. */
export const isMade = (step: Step): boolean => ["clones", "sky", "object"].includes(step.recipe);

const isMosaic = (step: Step | undefined): boolean => step?.recipe === "mosaic";

/** Beat of the last arrival of a mosaic: from there it hides all there is behind. */
const fullBeat = (step: Step): number =>
  step.on?.at(-1) ?? step.fromBeat + (step.shots.length - 1) * step.every;

/** Every shot of the storyboard on the output timeline: the only place where beats become frames. */
export function placements(board: Storyboard, sheet: CueSheet): Placement[] {
  const { steps } = board;
  const at = (beat: number) => frameAt(sheet, beat);
  const out: Placement[] = [];
  // What shows full frame at the end of a step: its file's time at a given frame.
  let shown: { source: string; at: (frame: number) => number; frozen: boolean } | undefined;
  let layer: 0 | 1 = 0;

  steps.forEach((step, i) => {
    const base = { step: i };
    const [from, to] = [at(step.fromBeat), at(step.toBeat)];
    const next = steps[i + 1];
    if (step.recipe === "mosaic") {
      layer = isMosaic(steps[i - 1]) && layer === 0 ? 1 : 0;
      // Behind a pile the shot goes on to the end; for its person, as long as they are seen.
      const gone = step.ahead?.gone;
      const seen = gone === undefined ? to : Math.min(to, at(gone) + Math.ceil(MELT_S * sheet.fps));
      const full = step.layout?.kind === "pile" ? to : Math.max(at(fullBeat(step)), step.ahead ? seen : 0);
      // Cells play on while a second mosaic fills over them.
      const end = next && isMosaic(next) && layer === 0 ? at(fullBeat(next)) : to;
      if (layer === 0) {
        const behind = step.under
          ? { source: step.under.source, in: step.under.in, frozen: false }
          : shown && { source: shown.source, in: shown.at(from), frozen: shown.frozen };
        if (behind) {
          const { frozen, ...rest } = behind;
          const time = (frame: number) => (frozen ? rest.in : rest.in + (frame - from) / sheet.fps);
          if (full > from)
            out.push({
              ...base,
              ...rest,
              shot: -1,
              role: "main",
              from,
              to: full,
              ...(frozen ? { frozen } : {}),
            });
          shown = { source: rest.source, at: () => time(Math.max(from, full - 1)), frozen: true };
          if (full < to)
            out.push({
              ...base,
              shot: -1,
              role: "hold",
              source: rest.source,
              in: shown.at(full),
              from: full,
              to,
              frozen: true,
            });
        }
      } else if (shown)
        out.push({
          ...base,
          shot: -1,
          role: "hold",
          source: shown.source,
          in: shown.at(from),
          from,
          to,
          frozen: true,
        });
      step.shots.forEach((shot, cell) => {
        const start = at(step.on?.[cell] ?? step.fromBeat + cell * step.every);
        out.push({
          ...base,
          shot: cell,
          role: "cell",
          source: shot.source,
          in: shot.in,
          from: start,
          to: end,
          cell,
          layer,
        });
      });
      return;
    }
    layer = 0;
    // The people of a clones step are one picture: that of the first, the others come beside.
    const people = isMade(step) ? step.shots.slice(0, 1) : step.shots;
    people.forEach((shot, k) => {
      const arrives = (n: number) =>
        step.on?.[n] !== undefined ? frameAt(sheet, step.on[n]) : at(step.fromBeat + n * step.every);
      const start = isRun(step) && k > 0 ? arrives(k) : from;
      const stop = isRun(step) && k + 1 < step.shots.length ? arrives(k + 1) : to;
      const frozen = step.recipe === "freeze";
      if (k === 0 && step.enter === "cover")
        out.push({
          ...base,
          shot: k,
          role: "cover",
          source: shot.source,
          in: shot.in - SLIDE_FRAMES / sheet.fps,
          from: start - SLIDE_FRAMES,
          to: start,
        });
      out.push({
        ...base,
        shot: k,
        role: "main",
        source: shot.source,
        in: shot.in,
        from: start,
        to: stop,
        ...(frozen ? { frozen } : {}),
      });
      shown = {
        source: shot.source,
        at: (f) => (frozen ? shot.in : shot.in + (f - start) / sheet.fps),
        frozen,
      };
    });
  });
  return out;
}

/** What keeps a storyboard from becoming an edit, each named by its step. */
export function checkStoryboard(b: Storyboard, sheet: CueSheet, a: Analysis): Diagnostic[] {
  const found: Diagnostic[] = [];
  const err = (code: string, step: Step, en: string, fr: string) =>
    found.push({
      level: "error",
      code,
      message: `${tr("step", "étape")} « ${step.id} » : ${tr(en, fr)}`,
      path: `steps.${step.id}`,
    });
  const last = sheet.beats.length - 1;
  const free = b.open?.fromStart === true;
  const onGrid = (beat: number) => (free || Number.isInteger(beat * 2)) && beat >= 0 && beat <= last;
  let end = 0;
  const ids = new Set<string>();
  b.steps.forEach((step, i) => {
    const length = step.toBeat - step.fromBeat;
    if (ids.has(step.id)) err("montage.id", step, "id used twice", "identifiant déjà pris");
    ids.add(step.id);
    if (!onGrid(step.fromBeat) || !onGrid(step.toBeat) || length <= 0) {
      const [en, fr] = [
        `outside the beats (0 to ${last}, halves allowed)`,
        `hors des temps (0 à ${last}, demi-temps admis)`,
      ];
      err("montage.beat", step, en, fr);
      return;
    }
    if (step.fromBeat !== end) {
      const [en, fr] = [
        `must start on beat ${end}, where the step before ends`,
        `doit commencer au temps ${end}, où finit la précédente`,
      ];
      err("montage.beat", step, en, fr);
    }
    end = step.toBeat;
    const n = step.shots.length;
    if (step.recipe === "mosaic") {
      if (!step.layout || step.layout.count !== n)
        err(
          "montage.layout",
          step,
          "needs a layout with one shot per cell",
          "il faut une forme avec un plan par case",
        );
      if (!step.on && (n - 1) * step.every >= length)
        err("montage.beat", step, "too short to fill its cells", "trop courte pour remplir ses cases");
      if (step.enter !== "cut")
        err("montage.enter", step, "a mosaic arrives cell by cell", "une mosaïque arrive case par case");
      if (i === 0 && !step.under)
        err("montage.under", step, "nothing to show behind it", "rien à montrer derrière");
      const before = b.steps[i - 1];
      if (
        before?.layout &&
        before.layout.kind === step.layout?.kind &&
        before.layout.count === step.layout.count
      )
        err("montage.layout", step, "same shape as the mosaic before", "même forme que la mosaïque d'avant");
      if (isMosaic(before) && isMosaic(b.steps[i - 2]))
        err("montage.layout", step, "two mosaics in a row at most", "deux mosaïques de suite au plus");
    } else if (step.recipe === "clones") {
      if (!step.on || n < 2 || n > 5 || step.shots.some((s) => s.source !== step.shots[0]?.source))
        err(
          "montage.shots",
          step,
          "takes 2 to 5 instants of one file, and « on »",
          "prend 2 à 5 instants d'un même fichier, et « on »",
        );
    } else if (step.recipe === "sky") {
      const { on = [], show = [] } = step;
      const grows = on.every((x, k) => k === 0 || x > (on[k - 1] as number));
      if (n !== 2 || show.length === 0 || on.length !== show.length)
        err(
          "montage.shots",
          step,
          "takes a shot and another sky, and as many « show » as « on »",
          "prend un plan et un autre ciel, et autant de « show » que de « on »",
        );
      else if (on[0] !== step.fromBeat || !grows || (on.at(-1) as number) >= step.toBeat)
        err(
          "montage.beat",
          step,
          "« on » needs beats rising from fromBeat and under toBeat",
          "« on » veut des temps croissants, de fromBeat jusqu'avant toBeat",
        );
    } else if (step.recipe === "object") {
      const [alone = -1, whole = -1, ...more] = step.on ?? [];
      if (n !== 2 || more.length > 0 || step.shots[0]?.source === step.shots[1]?.source)
        err(
          "montage.shots",
          step,
          "takes a place and the take of an object, and two beats « on »",
          "prend un lieu et le plan d'un objet, et deux temps « on »",
        );
      else if (alone <= step.fromBeat || whole <= alone || whole >= step.toBeat)
        err(
          "montage.beat",
          step,
          "« on »: the object alone, then its whole picture, inside the step",
          "« on » : l'objet seul, puis toute son image, dans l'étape",
        );
    } else if (step.recipe === "close") {
      if (!step.on || n < 4)
        err("montage.shots", step, "takes 4 shots at least, and « on »", "prend au moins 4 plans, et « on »");
    } else if (step.recipe === "burst") {
      if (!step.on && n * step.every !== length)
        err(
          "montage.beat",
          step,
          `${n} shots do not fill ${length} beats`,
          `${n} plans ne remplissent pas ${length} temps`,
        );
    } else if (n !== 1) err("montage.shots", step, "takes one shot", "prend un seul plan");
    if (step.ahead && (step.recipe !== "mosaic" || (b.steps[i - 1] && isMosaic(b.steps[i - 1]))))
      err(
        "montage.ahead",
        step,
        "« ahead » is for a mosaic with a shot behind it",
        "« ahead » sert à une mosaïque avec un plan derrière",
      );
    const inside = [...(step.bars?.on ?? []), ...(step.ahead?.gone !== undefined ? [step.ahead.gone] : [])];
    const later = (step.bars?.on ?? []).every((x, k, on) => k === 0 || x > (on[k - 1] as number));
    if (!later || inside.some((x) => x < step.fromBeat || x >= step.toBeat))
      err(
        "montage.beat",
        step,
        "« bars » and « ahead » take beats of the step, in order",
        "« bars » et « ahead » prennent des temps de l'étape, dans l'ordre",
      );
    if (step.on && step.recipe === "black") {
      const { on } = step;
      const grows = on.every((x, k) => k === 0 || x > (on[k - 1] as number));
      if (!b.title || !grows || (on[0] as number) < step.fromBeat || (on.at(-1) as number) >= step.toBeat)
        err(
          "montage.beat",
          step,
          "« on » of a black: the beats of a title, rising, inside the step",
          "« on » d'un noir : les temps d'un titre, croissants, dans l'étape",
        );
    } else if (step.on && step.recipe !== "sky" && step.recipe !== "object") {
      const { on } = step;
      const grows = on.every((b, k) => k === 0 || b > (on[k - 1] as number));
      if (on.length !== n || on[0] !== step.fromBeat || !grows || (on.at(-1) as number) >= step.toBeat)
        err(
          "montage.beat",
          step,
          "« on » needs one beat per shot, rising from fromBeat and under toBeat",
          "« on » veut un temps par plan, croissants, de fromBeat jusqu'avant toBeat",
        );
      if (!["burst", "mosaic", "clones", "close"].includes(step.recipe))
        err(
          "montage.beat",
          step,
          "« on » is for a burst, a mosaic, clones, a close or a black",
          "« on » sert à une rafale, une mosaïque, un clonage, une fermeture ou un noir",
        );
    }
    const takesUp = free && step.recipe === "long" && (step.hit ?? 0) >= step.fromBeat;
    const opens = i === 0 && step.recipe === "opening";
    if (step.hit !== undefined && (!(opens || takesUp) || step.hit >= step.toBeat))
      err(
        "montage.beat",
        step,
        "« hit » is a beat inside the opening",
        "« hit » est un temps de l'ouverture",
      );
    if (i === 0 && step.enter !== "cut") err("montage.enter", step, "nothing before it", "rien avant elle");
    for (const { source, in: at } of [...step.shots, ...(step.under ? [step.under] : [])]) {
      const probe = a.sources[source];
      if (!probe?.hasVideo)
        err("montage.source", step, `unknown shot « ${source} »`, `plan inconnu « ${source} »`);
      else if (!probe.still && at >= probe.durationS)
        err(
          "montage.range",
          step,
          `« ${source} » lasts ${probe.durationS} s`,
          `« ${source} » dure ${probe.durationS} s`,
        );
    }
  });
  const final = b.steps.at(-1);
  if (final && end !== last && found.length === 0) {
    const [en, fr] = [`the edit must end on beat ${last}`, `le montage doit finir au temps ${last}`];
    err("montage.beat", final, en, fr);
  }
  if (found.length > 0) return found;

  // Each shot lasts as long as it is shown, and no instant shows twice.
  const spans: { p: Placement; from: number; to: number }[] = [];
  for (const p of placements(b, sheet)) {
    const step = b.steps[p.step] as Step;
    if (p.role === "hold" || p.frozen || step.recipe === "black") continue;
    const probe = a.sources[p.source];
    const to = p.in + (p.to - p.from) / sheet.fps;
    if (p.in < -1e-6 || (!probe?.still && to > (probe?.durationS ?? 0) + 1.5 / sheet.fps)) {
      const [en, fr] = [
        `« ${p.source} » is shown from ${p.in.toFixed(2)} to ${to.toFixed(2)} s, past its ends`,
        `« ${p.source} » est montré de ${p.in.toFixed(2)} à ${to.toFixed(2)} s, au-delà de ses bords`,
      ];
      err("montage.range", step, en, fr);
    }
    spans.push(probe?.still ? { p, from: 0, to: 1 } : { p, from: p.in, to });
  }
  spans.forEach(({ p, from, to }, i) => {
    const twice = spans.slice(0, i).find(
      (q) =>
        q.p.source === p.source &&
        Math.min(to, q.to) - Math.max(from, q.from) > 1.5 / sheet.fps &&
        // The same shot going on: sliding in then full frame, or behind a mosaic.
        !(a.sources[p.source]?.still && q.p.to === p.from),
    );
    if (!twice) return;
    const step = b.steps[p.step] as Step;
    const [en, fr] = [
      `« ${p.source} » at ${p.in.toFixed(2)} s is already shown in « ${b.steps[twice.p.step]?.id} »`,
      `« ${p.source} » à ${p.in.toFixed(2)} s est déjà montré dans « ${b.steps[twice.p.step]?.id} »`,
    ];
    err("montage.repeat", step, en, fr);
  });
  return found;
}
