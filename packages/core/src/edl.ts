import { z } from "zod";
import { EaseSchema } from "./ease";
import { FILTERS, FilterColoursSchema } from "./effects";
import {
  type Box,
  BoxSchema,
  LETTERINGS,
  LetteringSchema,
  MotionContentSchema,
  TitleMarkSchema,
} from "./motion-graphic";
import { PaletteSchema } from "./theme";

export const EDL_VERSION = "1.7.0";

const Id = z.string().regex(/^[A-Za-z0-9_.-]+$/, "identifiant alphanumérique");
const Seconds = z.number().nonnegative();
const Frame = z.number().int().nonnegative();

export const SourceSchema = z.object({
  path: z.string().min(1),
  hash: z.string().optional(),
  durationS: z.number().positive().optional(),
  fps: z.number().positive().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  hasAudio: z.boolean().optional(),
  /** Still image: the renderer holds one frame, repeated frames are expected. */
  still: z.boolean().optional(),
  /** B-roll: illustration footage, shown as cutaways over the speech or cut on the music. */
  role: z.enum(["broll"]).optional(),
});

/** How the person of a shot stands when something is set in it with them. */
const DepthBase = {
  /** Film of the person (white) over these frames: path relative to the EDL. Its name says of which pictures. */
  matte: z.string().min(1).max(1024),
  /** How far the person comes down, as a fraction of the frame's height; less than 0, up, their foot in the dark. */
  shift: z.number().min(-0.2).max(0.5),
  /** Size of the person, from the bottom of the frame: less than 1, they step back. */
  scale: z.number().min(0.4).max(1.2),
  /** Where the words go when they leave, as the next cut does; absent: they fade, or that cut takes them away. */
  leave: z.enum(["left", "right", "up", "down"]).optional(),
};
/**
 * A title set in the depth of the shot: the person steps back and comes down to make room, the strong
 * words stand behind them, the others in front or above. Boxes hold the ink of each line, in
 * fractions of the frame. The person comes from `matte`, a grey film of the same pictures.
 */
export const DepthSchema = z.object({
  ...DepthBase,
  /** The strong words come out of a line drawn by hand, which stays under them; absent: letter after letter. */
  enter: z.literal("stroke").optional(),
  /**
   * In three dimensions: "volume", the strong words are thick letters that turn into place; "camera",
   * the view goes around the person, who comes nearer as the place goes away. Absent: flat.
   */
  space: z.enum(["volume", "camera"]).optional(),
  hero: BoxSchema,
  lead: BoxSchema.optional(),
  tail: BoxSchema.optional(),
});
export type Depth = z.infer<typeof DepthSchema>;

/**
 * A drawing set in the shot: the person steps back and to the side, and it stands in the room
 * this makes, in the place they were filmed in.
 */
export const AsideSchema = z.object({
  ...DepthBase,
  /** How far the person goes sideways, as a fraction of the frame's width; less than 0: to the left. */
  x: z.number().min(-0.4).max(0.4).default(0),
  /** Where the drawing stands. */
  box: BoxSchema,
  /**
   * How it comes in: from behind the person, from the side, from further away, or, for a title,
   * out of a line drawn by hand that stays under it.
   */
  enter: z.enum(["rise", "side", "depth", "stroke"]).default("rise"),
  /**
   * A face that fills the frame leaves no room: the picture shrinks to `box` (fractions of the
   * frame) and shows more of the rush, its part `view` (fractions of the source). `shift`, `scale`
   * and `x` are then those of someone who stays put.
   */
  window: z.object({ box: BoxSchema, view: BoxSchema }).optional(),
});
export type Window = NonNullable<z.infer<typeof AsideSchema>["window"]>;
export type Aside = z.infer<typeof AsideSchema>;

/** The person among things in space: how they stand, with nothing written beside them. */
export const StandSchema = z.object({
  ...DepthBase,
  /** How far the person goes sideways, as a fraction of the frame's width; less than 0: to the left. */
  x: z.number().min(-0.4).max(0.4).default(0),
});
export type Stand = z.infer<typeof StandSchema>;

/** Why a clip exists: kept so a human can audit and override automatic decisions. */
export const ReasonSchema = z.object({
  kind: z.string(),
  note: z.string().optional(),
  wordIds: z.array(z.number().int()).optional(),
});

export const KeyframeSchema = z.object({
  frame: Frame,
  value: z.number(),
  /** Curve used to reach this key from the previous one. */
  ease: EaseSchema.optional(),
});

export const VideoClipSchema = z.object({
  id: Id,
  source: Id,
  /** Source in/out in seconds. The clip lasts round((out - in) * fps) output frames. */
  in: Seconds,
  out: Seconds,
  /** Timeline position (output frames). */
  at: Frame,
  /**
   * Audio edit point relative to this clip's video start, in frames.
   * Negative = J-cut (this clip's audio starts early), positive = L-cut
   * (the previous clip's audio lingers over this clip's first frames).
   */
  audioSplitFrames: z.number().int().default(0),
  fit: z.enum(["cover", "contain"]).default("cover"),
  /**
   * Static framing: `scale` > 1 punches in on the fitted frame, `x`/`y` move the
   * framing centre by a fraction of the frame (-0.5…0.5). Applied at decode time,
   * so a punch-in keeps the source's full resolution.
   */
  transform: z
    .object({
      scale: z.number().min(1).max(4).default(1),
      x: z.number().min(-0.5).max(0.5).default(0),
      y: z.number().min(-0.5).max(0.5).default(0),
    })
    .default({ scale: 1, x: 0, y: 0 }),
  /** Rectangle of the frame the picture fills (fractions); absent: the whole frame. */
  box: BoxSchema.optional(),
  /** What is around `box`: the same picture, out of focus and darker (a face filmed too close for a tall frame). */
  surround: z.literal("blur").optional(),
  /**
   * The picture stands this much higher (fraction of the frame), so that captions fit under
   * the mouth in a very close shot. What it leaves at the bottom is its own reflection, in the dark.
   */
  raise: z.number().min(0).max(0.25).optional(),
  /** Shows the picture of `in` for the whole duration of the clip (its sound plays on). */
  freeze: z.boolean().optional(),
  /**
   * Changing speed of the picture: it arrives at `enter` times its speed, settles at `hold`
   * (under 1: slow motion), and rushes into the cut at `leave`. The clip still lasts out - in;
   * what it reads of the source goes further (`rampOffsets`). Its sound is not changed.
   */
  ramp: z
    .object({
      enter: z.number().min(1).max(4).default(1),
      hold: z.number().min(0.25).max(1).default(1),
      leave: z.number().min(1).max(4).default(1),
    })
    .optional(),
  gainDb: z.number().default(0),
  /**
   * Moving framing (9:16 from 16:9, or the reverse): the crop's centre along
   * `axis`, as a fraction of the source's width (x) or height (y), keyed on
   * timeline frames with eased curves (holds, then smooth moves). The crop keeps
   * the output's aspect and the static `transform.scale`.
   */
  reframe: z
    .object({
      axis: z.enum(["x", "y"]),
      keys: z.array(KeyframeSchema).min(1),
      why: ReasonSchema.optional(),
    })
    .optional(),
  /**
   * Grading: exposure and white balance (linear-light gains) matching the shot to
   * the edit's reference skin tone, then the look LUT (preset `look/`).
   */
  color: z
    .object({
      exposureEv: z.number().min(-3).max(3).default(0),
      /** Per-channel linear gains (white balance), luminance-neutral. */
      balance: z
        .tuple([z.number().positive(), z.number().positive(), z.number().positive()])
        .default([1, 1, 1]),
      /** Shadows lifted by this many stops, highlights kept: a face filmed against the light. */
      relightEv: z.number().min(0).max(4).optional(),
      /** Skin hues alone: turned (degrees, towards yellow) and their colour multiplied. */
      skin: z
        .object({ turn: z.number().min(-20).max(20), saturation: z.number().min(0.5).max(1.5) })
        .optional(),
      look: z.string().optional(),
      /**
       * Scene adjustment of the look's S-curve (added to its contrast): a flat scene
       * gets more, a contrasty one less, so that every scene reads with the same
       * tonal range under one look.
       */
      contrast: z.number().min(-0.3).max(0.3).optional(),
      why: ReasonSchema.optional(),
    })
    .optional(),
  why: ReasonSchema.optional(),
});

/** `name@major`, `name@major.minor` or `name@x.y.z`, resolved by the preset registry. */
export const PresetRefSchema = z
  .string()
  .regex(/^[a-z0-9-]+@\d+(\.\d+){0,2}$/, "référence de preset nom@version");

/**
 * Music ducking: from `fromFrame` to `toFrame` the clip plays `depthDb` lower,
 * reached by a raised-cosine ramp of `attackMs` ending at `fromFrame` and left by
 * a ramp of `releaseMs` starting at `toFrame` (no step, no pumping).
 */
export const DuckSchema = z.object({
  fromFrame: Frame,
  toFrame: Frame,
  depthDb: z.number().max(0),
  attackMs: z.number().nonnegative(),
  releaseMs: z.number().nonnegative(),
});

export const AudioClipSchema = z.object({
  id: Id,
  /** A source of the EDL… */
  source: Id.optional(),
  /** …or a generated sound effect (preset `sfx/`), whose `in`/`out` are within the synthesized sound. */
  asset: PresetRefSchema.optional(),
  in: Seconds,
  out: Seconds,
  at: Frame,
  gainDb: z.number().default(0),
  fadeInMs: z.number().nonnegative().default(0),
  fadeOutMs: z.number().nonnegative().default(0),
  duck: z.array(DuckSchema).default([]),
  /** Visual event a sound effect lands on: `transition:<id>` or `keyframes:<target>`. */
  syncTo: z.string().optional(),
  why: ReasonSchema.optional(),
});

/**
 * Animated property of a clip, on top of its static framing. Frames are timeline
 * frames. Values: `scale` multiplies the static framing (1 = unchanged), `x`/`y`
 * move the picture by a fraction of the output frame, `opacity` 0–1, `rotation`
 * in degrees. Before the first key and after the last, the nearest key's value holds.
 */
export const KeyframeTrackSchema = z.object({
  /** `<clipId>.<property>`, e.g. `c001.scale`. */
  target: z.string().regex(/^[A-Za-z0-9_.-]+\.(x|y|scale|opacity|rotation)$/),
  keys: z.array(KeyframeSchema).min(2),
  /** What the animation does, for the quality rules (entries ease out, exits ease in, micro 150–300 ms). */
  role: z.enum(["entry", "exit", "micro", "move"]).optional(),
  /** Preset this track was generated from. */
  preset: PresetRefSchema.optional(),
  why: ReasonSchema.optional(),
});

/** Transition at a cut of the main track; its geometry comes from the preset. */
export const TransitionSchema = z.object({
  id: Id,
  /** The cut: timeline frame where the incoming clip starts. */
  atFrame: Frame,
  preset: PresetRefSchema,
  durationFrames: z.number().int().positive(),
  /** Where the pictures travel (`push` and `slide` presets), in place of the preset's own direction. */
  direction: z.enum(["left", "right", "up", "down"]).optional(),
  why: ReasonSchema.optional(),
});

/** A word of a caption, on the timeline: shown highlighted from `fromFrame` until the next word starts. */
export const CaptionWordSchema = z.object({
  /** Text as displayed (case and punctuation already applied by the style). */
  text: z.string().min(1),
  /** First frame of the spoken word (its audio onset on the timeline). */
  fromFrame: Frame,
  /** Frame after the spoken word ends. */
  toFrame: Frame,
  /** Line of the caption the word sits on (0 = top line). */
  line: z.number().int().min(0).max(3).default(0),
  /** The word the sentence leans on: written in the second voice of the style, when it has one. */
  strong: z.boolean().optional(),
  /** Transcript word it comes from, for traceability and QA. */
  source: Id.optional(),
  wordId: z.number().int().nonnegative().optional(),
});

/** One caption screen: a few words shown together, the spoken one highlighted (karaoke). */
export const CaptionSchema = z.object({
  id: Id,
  /** Caption style preset (`kind: captions`): font, colours, outline, entry animation. */
  style: PresetRefSchema,
  fromFrame: Frame,
  /** Frame after the caption disappears. */
  toFrame: Frame,
  words: z.array(CaptionWordSchema).min(1),
  /** Middle of the block, as a fraction of the height, instead of `output.captions.placement`. */
  y: z.number().min(0).max(1).optional(),
  why: ReasonSchema.optional(),
});

const Unit = z.number().min(0).max(1);
const GraphicBase = {
  id: Id,
  fromFrame: Frame,
  /** Frame after the graphic is gone (its exit animation ends there). */
  toFrame: Frame,
  /** Anchor in the frame, as fractions of width and height (0,0 = top left). */
  x: Unit.default(0.5),
  y: Unit.default(0.3),
  /** Main colour (text, stroke). */
  color: z.string().min(1).max(64).default("#FFFFFF"),
  /** Highlight colour (arrow, circle, button). */
  accent: z.string().min(1).max(64).default("#FFE14D"),
  /** Size as a fraction of the frame height (text cap height, arrow length…). */
  sizeRel: z.number().positive().max(0.5).default(0.08),
  why: ReasonSchema.optional(),
};
const GraphicText = z.string().min(1).max(80);

/** Frame of an « over » title that has no `box`, and its mark when it has no `mark`. */
export const TITLE_OVER_BOX = { x: 0.08, y: 0.55, w: 0.84, h: 0.25 } as const;
export const TITLE_MARK = "underline";

/** Frame of an « over » title: its own, else the usual one, clear of what the platforms hide. */
export function titleOverBox(
  g: { box?: Box | undefined },
  hidden: { top: number; bottom: number; left: number; right: number },
): Box {
  if (g.box) return g.box;
  const { x, y, w, h } = TITLE_OVER_BOX;
  const [left, top] = [Math.max(x, hidden.left), Math.max(y, hidden.top)];
  const [right, bottom] = [Math.min(x + w, 1 - hidden.right), Math.min(y + h, 1 - hidden.bottom)];
  // Margins that leave nothing of it are no reason to draw nothing.
  return right > left && bottom > top
    ? { x: left, y: top, w: right - left, h: bottom - top }
    : TITLE_OVER_BOX;
}

/** Place of something followed in the picture: frame of the timeline, fractions of the frame, size against the first. */
const PathSchema = z
  .array(
    z.object({
      frame: z.number().nonnegative(),
      x: z.number(),
      y: z.number(),
      size: z.number().positive().default(1),
    }),
  )
  .min(1)
  .max(2000);
/** Frames after the start of the graphic. */
const Delay = z.number().int().min(0).max(1000).default(0);
const ThingBoxSchema = z.object({ w: z.number().positive().max(1), h: z.number().positive().max(1) });
/** What a `tracker` hangs on what it follows. */
const TrackedMarkSchema = z.discriminatedUnion("as", [
  /** Corners that lock on a thing, a line that leaves it, then its name, typed. */
  z.object({
    as: z.literal("tag"),
    path: PathSchema,
    text: z.string().min(1).max(40),
    /** A smaller line under the name. */
    below: z.string().min(1).max(40).optional(),
    /** After the name, small: 01, 02… */
    number: z.string().min(1).max(6).optional(),
    /** Corners around the thing, centred on the point (fractions of the frame, on the first place of its path). */
    box: ThingBoxSchema.optional(),
    /** Where the name stands from the point (fractions of the frame): to the left of it when `dx` < 0. */
    dx: z.number().min(-0.8).max(0.8).default(0.1),
    dy: z.number().min(-0.8).max(0.8).default(-0.1),
    /** The way of the line: a curve, or straight up (or down) then bent at 45°. */
    line: z.enum(["curve", "drop"]).default("curve"),
    dashed: z.boolean().default(false),
    delay: Delay,
  }),
  /** Corners around a thing, centred on the point; `full`: the whole outline, and a bar that sweeps it once. */
  z.object({
    as: z.literal("frame"),
    path: PathSchema,
    ...ThingBoxSchema.shape,
    full: z.boolean().default(false),
    delay: Delay,
  }),
  /** A dashed curve from a thing to another; `bend`: how high it goes over (or under) the straight line. */
  z.object({
    as: z.literal("link"),
    paths: z.tuple([PathSchema, PathSchema]),
    bend: z.number().min(-1).max(1).default(0.25),
    delay: Delay,
  }),
  /** The view of a machine: squares of all sizes with their numbers, wired together. Each lives as long as its path. */
  z.object({ as: z.literal("web"), paths: z.array(PathSchema).min(2).max(120) }),
]);

/** What is in space around the person. */
export const SceneSchema = z.discriminatedUnion("model", [
  /** Screens that float around them, behind and in front, each with a picture or a film. */
  z.object({
    model: z.literal("screens"),
    panels: z
      .array(
        z.object({
          /** Picture or film: path relative to the EDL, or absolute. */
          src: z.string().min(1).max(1024),
          /** `src` is a film, shown from this time (s). */
          in: Seconds.optional(),
          /** Where it stands once in, in fractions of the frame; the picture fills it. */
          box: BoxSchema,
          /** In front of the person rather than behind. */
          front: z.boolean().default(false),
          /** Author and licence. */
          credit: z.string().max(300).optional(),
        }),
      )
      .min(1)
      .max(4),
  }),
  /** One thing that is spoken of, large, behind their head. */
  z.object({
    model: z.literal("object"),
    object: z.enum(["earth", "rocket", "coin", "clock", "heart"]),
    /** Where it stands, in fractions of the frame: it fits in it, an orbit goes a little past. */
    box: BoxSchema,
    /** Sign on a coin. */
    sign: z.string().min(1).max(2).default("$"),
  }),
]);

/**
 * Motion graphics drawn over the pictures (under the captions): a number that
 * counts up and pops, a word that pops or slides in, an arrow or a hand-drawn
 * circle pointing at something, a call-to-action button.
 */
/** Something set around the person for a gag. */
export const GagSchema = z.object({
  /**
   * "photo": a thing cut out of its picture; "model": a real object in 3D; "panel": a picture on a
   * slab that stands in the place; "words": a word or two in thick letters.
   */
  as: z.enum(["photo", "model", "panel", "words"]).default("photo"),
  /** Transparent picture, model (.glb) or picture of the panel: path relative to the EDL, or absolute. */
  src: z.string().min(1).max(1024).optional(),
  /** What the thick letters say. */
  text: z.string().min(1).max(16).optional(),
  /** Colour of the thick letters; else that of the edit. */
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  /** What a panel is: a card, a printed photo with its white edge, or a phone. */
  frame: z.enum(["card", "photo", "phone"]).default("card"),
  /** How far a model is turned to show its good side (degrees). */
  turn: z.number().min(-360).max(360).default(0),
  /** The words it goes with. */
  says: z.string().max(300).optional(),
  /** Where it stands once in, in fractions of the frame; it may go a little past its edges. */
  box: z.object({
    x: z.number().min(-0.6).max(1),
    y: z.number().min(-0.6).max(1),
    w: z.number().min(0.03).max(1.6),
    h: z.number().min(0.03).max(1.6),
  }),
  /** In front of the person rather than behind. */
  front: z.boolean().default(false),
  /**
   * From below, from the nearest side, growing in place, thrown from beside the camera, or falling
   * from above to bounce where it stands. The last two shake the picture a little.
   */
  enter: z.enum(["rise", "side", "pop", "fly", "drop"]).default("rise"),
  /** What flies off as it arrives. */
  burst: z.enum(["none", "confetti", "sparks", "dust"]).default("none"),
  fromFrame: Frame,
  toFrame: Frame,
  /** Author and licence. */
  credit: z.string().max(300).optional(),
});
export type Gag = z.infer<typeof GagSchema>;

/**
 * Another place around the person, cut out of their shot, and the gags set in it. It stands in for
 * the shot: whatever else is drawn goes over it. Only ever made on request.
 */
const DecorSchema = z.object({
  id: GraphicBase.id,
  fromFrame: GraphicBase.fromFrame,
  toFrame: GraphicBase.toFrame,
  why: GraphicBase.why,
  type: z.literal("decor"),
  stand: StandSchema,
  /** Film or picture of the place: path relative to the EDL, or absolute. */
  src: z.string().min(1).max(1024),
  /** `src` is a film, shown from this time (s); it starts again when it ends. */
  in: Seconds.optional(),
  /**
   * "lift": the place they were filmed in goes up, like a stage set; "whip": the camera swings to
   * it; "cut": at once.
   */
  enter: z.enum(["cut", "lift", "whip"]).default("cut"),
  /** The camera swings away at the end, to what comes next. */
  leave: z.enum(["cut", "whip"]).default("cut"),
  gags: z.array(GagSchema).max(8).default([]),
  /** Author and licence. */
  credit: z.string().max(300).optional(),
});

export const FilterNameSchema = z.enum(FILTERS.map((f) => f.name));
export const FilterOnSchema = z.enum(["all", "person", "background"]);
export type FilterOn = z.infer<typeof FilterOnSchema>;
/** Whether a filter needs the person cut out. */
export const needsPerson = (filter: string, on: FilterOn): boolean =>
  on !== "all" || FILTERS.some((f) => f.name === filter && f.person);

/** The shot through a filter, under everything else drawn. Only ever made on request. */
const FilterSchema = z.object({
  id: GraphicBase.id,
  fromFrame: GraphicBase.fromFrame,
  toFrame: GraphicBase.toFrame,
  why: GraphicBase.why,
  type: z.literal("filter"),
  filter: FilterNameSchema,
  on: FilterOnSchema.default("all"),
  /** From 0 (the shot as it is) to 1. */
  amount: z.number().min(0).max(1).default(1),
  /** The two colours of the filters that have some; left out: their own. */
  colours: FilterColoursSchema.optional(),
  /** The person, for the filters that need them. */
  stand: StandSchema.optional(),
});

export const GraphicSchema = z.discriminatedUnion("type", [
  z.object({
    ...GraphicBase,
    type: z.literal("counter"),
    from: z.number().default(0),
    to: z.number(),
    decimals: z.number().int().min(0).max(3).default(0),
    prefix: z.string().max(12).default(""),
    suffix: z.string().max(16).default(""),
    /** What the number counts, shown with it. */
    label: z.string().max(40).optional(),
  }),
  z.object({ ...GraphicBase, type: z.literal("pop"), text: GraphicText }),
  z.object({
    ...GraphicBase,
    type: z.literal("slide"),
    text: GraphicText,
    from: z.enum(["left", "right", "top", "bottom"]).default("left"),
  }),
  z.object({
    ...GraphicBase,
    type: z.literal("arrow"),
    /** Direction the arrow comes from, in degrees (0 = from the right, 90 = from below). */
    angle: z.number().min(-360).max(360).default(135),
  }),
  z.object({
    ...GraphicBase,
    type: z.literal("circle"),
    /** Ellipse aspect (width / height). */ aspect: z.number().positive().max(4).default(1.4),
  }),
  z.object({ ...GraphicBase, type: z.literal("cta"), text: GraphicText }),
  z.object({
    ...GraphicBase,
    type: z.literal("image"),
    /** Still picture (JPEG, PNG, WebP): path relative to the EDL, or absolute. */
    src: z.string().min(1).max(1024),
    /**
     * "full": cutaway over the whole frame, with a slow push-in (the voice goes on);
     * "card": a framed photo that pops in over the shot, tilted, and floats.
     */
    style: z.enum(["full", "card"]).default("full"),
    /** Edge the picture comes in from (it leaves by the opposite one). */
    enter: z.enum(["left", "right", "top", "bottom"]).default("right"),
    /** The keyword shown with it (a tag under the card, a title on a cutaway). */
    label: z.string().min(1).max(40).optional(),
    /** Author and licence of the picture. */
    credit: z.string().max(300).optional(),
  }),
  z.object({
    ...GraphicBase,
    type: z.literal("versus"),
    /**
     * « A vs B » screen when the speaker sets two things against each other
     * (« not a faster car, a boat »): two halves that slide in, side by side in a
     * wide frame and stacked in a vertical one, with a « VS » badge between them.
     */
    left: z.string().min(1).max(32),
    right: z.string().min(1).max(32),
    /** Frame the second half comes in, when its word is said (default: with the first). */
    rightFrame: Frame.optional(),
    /** The side the speaker settles on: lit up, while the other is struck through. */
    winner: z.enum(["left", "right"]).optional(),
    /** Optional pictures behind each half (path relative to the EDL, or absolute). */
    leftSrc: z.string().min(1).max(1024).optional(),
    rightSrc: z.string().min(1).max(1024).optional(),
  }),
  z.object({
    ...GraphicBase,
    type: z.literal("title"),
    /**
     * Animated typography: a phrase the speaker says, set in stacked lines, each word
     * coming in as it is said. "full": on a panel, in place of the speaker; "side": over
     * the shot, in the half of a wide frame the speaker leaves free (`x` ≥ 0.5: right).
     * "over": over the shot, inside `box`.
     * The captions, which would say the same words twice, step aside while it is on.
     */
    style: z.enum(["full", "side", "over"]).default("full"),
    /** Frame of the "over" style (default `TITLE_OVER_BOX`). */
    box: BoxSchema.optional(),
    /** How the accent is drawn on an "over" title (default `TITLE_MARK`). */
    mark: TitleMarkSchema.optional(),
    /** Set behind the person rather than as `style` says, which stays what is drawn without its matte. */
    depth: DepthSchema.optional(),
    /** Set beside the person, in the shot, rather than in place of it: without its matte, as `style` says. */
    aside: AsideSchema.optional(),
    /** Edge the panel comes in from (it leaves by the opposite one). */
    enter: z.enum(["left", "right", "top", "bottom"]).default("right"),
    lines: z
      .array(
        z.object({
          /** The line that matters, in the accent colour. */
          accent: z.boolean().default(false),
          words: z
            .array(
              z.object({
                text: z.string().min(1).max(32),
                /** Frame the word comes in, when it is said. */
                fromFrame: Frame,
                /** The word is a quantity: it counts up to this value (`text` once landed). */
                count: z.number().positive().max(1e12).optional(),
              }),
            )
            .min(1)
            .max(8),
        }),
      )
      .min(1)
      .max(5),
  }),
  /** A designed animation (see `motion-graphic.ts`); it has its own frame, not the anchor and colours above. */
  z.object({
    id: GraphicBase.id,
    fromFrame: GraphicBase.fromFrame,
    toFrame: GraphicBase.toFrame,
    why: GraphicBase.why,
    type: z.literal("motion"),
    content: MotionContentSchema,
    /** Timeline frames something happens on, in order, inside the graphic. */
    cues: z.array(Frame),
    /** "over": over the shot; "full": in place of it. */
    zone: z.enum(["over", "full"]),
    box: BoxSchema,
    /** A headline whose letters change on these frames, at once; it stays put, with no way in or out. */
    letters: z
      .array(z.object({ frame: Frame, in: LetteringSchema }))
      .max(24)
      .optional(),
    /** Still picture behind it: path relative to the EDL, or absolute. */
    background: z.string().min(1).max(1024).optional(),
    origin: z.enum(["rules", "claude", "manual"]),
    /** Ids of the captions not shown while it says the same words. */
    hides: z.array(Id),
    /** A headline set behind the person rather than as `zone` says, which stays what is drawn without its matte. */
    depth: DepthSchema.optional(),
    /** Set beside the person, in the shot, rather than in place of it: without its matte, as `zone` says. */
    aside: AsideSchema.optional(),
  }),
  /** A ready-made Lottie animation over the shot, on a transparent background. */
  /** Things in three dimensions around the person, in the place they were filmed in. */
  z.object({
    id: GraphicBase.id,
    fromFrame: GraphicBase.fromFrame,
    toFrame: GraphicBase.toFrame,
    why: GraphicBase.why,
    type: z.literal("space"),
    stand: StandSchema,
    scene: SceneSchema,
  }),
  DecorSchema,
  FilterSchema,
  /** The person of the shot, kept before the pictures that come to cover it. */
  z.object({
    id: GraphicBase.id,
    fromFrame: GraphicBase.fromFrame,
    toFrame: GraphicBase.toFrame,
    why: GraphicBase.why,
    type: z.literal("cutout"),
    stand: StandSchema,
    /** Frame they turn white on, to melt away in a quarter of a second. */
    gone: Frame.optional(),
  }),
  /** Black bars over the pictures, under what is written: `value` is the share of the height left between them. */
  z.object({
    id: GraphicBase.id,
    fromFrame: GraphicBase.fromFrame,
    toFrame: GraphicBase.toFrame,
    why: GraphicBase.why,
    type: z.literal("bars"),
    keys: z.array(KeyframeSchema).min(1).max(64),
  }),
  /** A name set wide across the frame, small words spread above it; there at once, gone at once. */
  z.object({
    id: GraphicBase.id,
    fromFrame: GraphicBase.fromFrame,
    toFrame: GraphicBase.toFrame,
    why: GraphicBase.why,
    type: z.literal("wordmark"),
    text: z.string().min(1).max(24),
    above: z.string().max(60).optional(),
    box: BoxSchema,
    /** Its letters are drawn at random and change on these frames, as on a departure board: right at the last. */
    rolls: z.array(Frame).max(64).default([]),
  }),
  /** Words set where they are asked, there at once and gone at once: a signature, a corner, a sign in another script. */
  z.object({
    id: GraphicBase.id,
    fromFrame: GraphicBase.fromFrame,
    toFrame: GraphicBase.toFrame,
    why: GraphicBase.why,
    type: z.literal("label"),
    /** A line break starts a new line. */
    text: z.string().min(1).max(160),
    letters: z.enum([...LETTERINGS, "script"]).default("sans"),
    /** Middle of the block in height; `anchor` says which side of it `x` is. */
    x: z.number().min(-0.5).max(1.5).default(0.5),
    y: z.number().min(-0.5).max(1.5).default(0.5),
    anchor: z.enum(["left", "middle", "right"]).default("middle"),
    /** Size of the letters, as a fraction of the height. */
    sizeRel: z.number().positive().max(1).default(0.05),
    color: z.string().min(1).max(64).default("#FFFFFF"),
    tracking: z.number().min(-0.2).max(2).default(0),
    /** Height of a line, in sizes of the letters. */
    leading: z.number().min(0.5).max(3).default(1.1),
    /** Letters one under the other, columns from right to left. */
    vertical: z.boolean().default(false),
    /** Turned by so many degrees. */
    tilt: z.number().min(-180).max(180).default(0),
    /** Its letters come one after the other, over so many frames. */
    typedFrames: z.number().int().min(0).max(1000).default(0),
    /** …in no order. */
    scattered: z.boolean().default(false),
    /** Each letter comes, and the whole leaves, cut in strips that slide into place over so many frames. */
    slicedFrames: z.number().int().min(0).max(60).default(0),
    /** Dark halo that lifts it off the picture, 0 to 1. */
    shadow: z.number().min(0).max(1).default(0.3),
  }),
  /** Names, frames and wires that follow things of the shot. */
  z.object({
    id: GraphicBase.id,
    fromFrame: GraphicBase.fromFrame,
    toFrame: GraphicBase.toFrame,
    why: GraphicBase.why,
    type: z.literal("tracker"),
    marks: z.array(TrackedMarkSchema).min(1).max(24),
    color: z.string().min(1).max(64).default("#FFFFFF"),
    /** The corners and the points. */
    accent: z.string().min(1).max(64).default("#FF2B3D"),
    sizeRel: z.number().positive().max(0.2).default(0.026),
    /** Frames its lines take to be drawn; 0: there at once. */
    drawFrames: z.number().int().min(0).max(200).default(6),
  }),
  /** The lines of a camera's viewfinder: cells, corners, crosses. */
  z.object({
    id: GraphicBase.id,
    fromFrame: GraphicBase.fromFrame,
    toFrame: GraphicBase.toFrame,
    why: GraphicBase.why,
    type: z.literal("viewfinder"),
    box: BoxSchema.default({ x: 0, y: 0, w: 1, h: 1 }),
    /** Cells across and down; 1: no lines inside. */
    cells: z.number().int().min(1).max(12).default(3),
    corners: z.boolean().default(true),
    /** Crosses on either side of the middle. */
    crosses: z.boolean().default(false),
    /** Points where the lines cross. */
    dots: z.boolean().default(false),
    color: z.string().min(1).max(64).default("#FFFFFF"),
    opacity: z.number().min(0).max(1).default(0.5),
  }),
  z.object({
    id: GraphicBase.id,
    fromFrame: GraphicBase.fromFrame,
    toFrame: GraphicBase.toFrame,
    why: GraphicBase.why,
    type: z.literal("lottie"),
    /** Lottie JSON file: path relative to the EDL, or absolute. */
    src: z.string().min(1).max(1024),
    /** It is fitted inside, in the middle, its proportions kept. */
    box: BoxSchema,
    speed: z.number().min(0.1).max(4).default(1),
    /** Starts again when it ends; otherwise its last picture stays. */
    loop: z.boolean().default(false),
    /** Author and licence of the animation. */
    credit: z.string().max(300).optional(),
  }),
]);

/**
 * Upper bounds of what an EDL may ask for: generous for real work (4K UHD in
 * either orientation, 120 fps, 4 h), they keep an EDL from a stranger (shared
 * service, agent) from asking for a render that exhausts memory or disk.
 */
export const LIMITS = {
  side: 4096,
  fps: 120,
  bitrateMbps: 400,
  sampleRate: 192_000,
  durationS: 4 * 3600,
  clips: 20_000,
  captions: 50_000,
  keyframeTracks: 20_000,
  graphics: 5_000,
} as const;

export const OutputSchema = z.object({
  format: z.enum(["short", "long"]),
  /** Theme of the graphics (preset `theme/`). */
  theme: PresetRefSchema.optional(),
  /** Colours of this edit, in place of the theme's. */
  palette: PaletteSchema.optional(),
  /** Spoken language of the edit, ISO 639-1 (a few languages only have a 639-3 code). */
  language: z
    .string()
    .regex(/^[a-z]{2,3}$/)
    .optional(),
  width: z.number().int().positive().multipleOf(2).max(LIMITS.side),
  height: z.number().int().positive().multipleOf(2).max(LIMITS.side),
  fps: z.number().int().positive().max(LIMITS.fps),
  video: z.object({
    codec: z.enum(["h264", "h265"]).default("h264"),
    bitrateMbps: z.number().positive().max(LIMITS.bitrateMbps),
    /**
     * Encoder speed/quality trade-off; `veryfast` for drafts. `faster` for delivery:
     * at the delivery bitrates it matched `medium` (PSNR 37.04 vs 37.01 dB on dense
     * film grain, the hardest case measured) in 57 % of the time.
     */
    preset: z
      .enum(["ultrafast", "superfast", "veryfast", "faster", "fast", "medium", "slow", "slower"])
      .default("faster"),
  }),
  /**
   * Motion blur: frames where something moves faster than the threshold are
   * rendered as the average of sub-frame samples spread over the shutter.
   */
  motionBlur: z
    .object({
      thresholdPxPerFrame: z.number().positive().default(12),
      shutterAngle: z.number().min(0).max(360).default(180),
      /** Spacing of samples along the motion, in pixels: lower is smoother and slower. */
      stepPx: z.number().positive().default(3),
      maxSamples: z.number().int().min(2).max(64).default(32),
    })
    .default({ thresholdPxPerFrame: 12, shutterAngle: 180, stepPx: 3, maxSamples: 32 }),
  /**
   * Film texture, drawn over the pictures and under the captions: grain (fine
   * luma noise blended in overlay, σ ≈ 55 × grain levels on mid-grey, renewed with
   * every new picture),
   * vignette (darkening of the corners, 0–1) and letterbox (black bars down to
   * this aspect ratio, e.g. 2.39). Unset or zero: none.
   */
  texture: z
    .object({
      grain: z.number().min(0).max(0.3).default(0),
      vignette: z.number().min(0).max(1).default(0),
      /** Halation: warm glow bleeding around the brightest areas (0–1). */
      halation: z.number().min(0).max(1).default(0),
      /** Bloom: wide glow of the highlights in their own colours, the neon look (0–1). */
      bloom: z.number().min(0).max(1).default(0),
      letterbox: z.number().min(1).max(4).optional(),
    })
    .optional(),
  /**
   * Where captions go: the area they must stay inside (fractions of the frame
   * hidden by the platforms' interface) and their vertical placement. Filled
   * from the profile, editable here.
   */
  captions: z
    .object({
      safeArea: z
        .object({
          top: z.number().min(0).max(0.5),
          bottom: z.number().min(0).max(0.5),
          left: z.number().min(0).max(0.5),
          right: z.number().min(0).max(0.5),
        })
        .default({ top: 0.05, bottom: 0.05, left: 0.05, right: 0.05 }),
      placement: z
        .object({
          anchor: z.enum(["center", "bottom"]).default("bottom"),
          y: z.number().min(0).max(1).default(0.9),
        })
        .default({ anchor: "bottom", y: 0.9 }),
    })
    .default({
      safeArea: { top: 0.05, bottom: 0.05, left: 0.05, right: 0.05 },
      placement: { anchor: "bottom", y: 0.9 },
    }),
  audio: z.object({
    sampleRate: z.number().int().positive().max(LIMITS.sampleRate).default(48_000),
    /** Integrated loudness of the final mix (EBU R128), LUFS. */
    targetLufs: z.number().default(-14),
    /** True-peak ceiling of the mix before encoding (kept under the delivery limit with a margin for the codec). */
    truePeakDbtp: z.number().max(0).default(-1.5),
    /**
     * Music bed level relative to the dialogue, in LU, before ducking: the
     * renderer measures both and sets the music so that its loudness sits this far
     * under the voice. Unset: the clips' own gains only.
     */
    musicBedLu: z.number().optional(),
    /**
     * Dialogue loudness (LUFS) the gains of the sound effects are written for: a voice
     * recorded quieter or louder moves every effect with it. Unset: the gains only.
     */
    sfxVoiceLufs: z.number().max(0).optional(),
    /**
     * Light compression of the dialogue before the mix, so that the final limiter
     * only catches stray peaks. `thresholdLu` is relative to the dialogue's own
     * integrated loudness (measured at render).
     */
    voiceCompression: z
      .object({
        thresholdLu: z.number(),
        ratio: z.number().min(1).max(20),
        attackMs: z.number().positive(),
        releaseMs: z.number().positive(),
      })
      .optional(),
    /** Dialogue cleanup before compression: high-pass (Hz, 0 = off) and adaptive denoising (dB, 0 = off). */
    voiceCleanup: z
      .object({ highpassHz: z.number().nonnegative().max(200), denoiseDb: z.number().min(0).max(40) })
      .optional(),
    /** YouTube asks for 384 in stereo; every platform encodes it again. */
    bitrateKbps: z.number().int().positive().default(384),
    /** Micro-fade applied at every audio edit point to avoid clicks. */
    cutFadeMs: z.number().nonnegative().default(8),
  }),
});

export const EdlSchema = z.object({
  $schema: z.string().optional(),
  version: z.string().regex(/^1\.\d+\.\d+$/, "version d'EDL 1.x.y"),
  meta: z
    .object({
      title: z.string().optional(),
      generator: z.string().optional(),
      profile: z.string().optional(),
      /** An edit cut on a song, without speech. */
      kind: z.enum(["music-montage"]).optional(),
      /** Its shots keep the light they were filmed in, instead of being brought closer to one another. */
      ownLight: z.boolean().optional(),
      /** Places that pass one per beat: their light is brought closer than in other montages. */
      evenLight: z.boolean().optional(),
    })
    .default({}),
  output: OutputSchema,
  /** Stretches that behave otherwise than the profile of the video (`profiles/styles/`). */
  passages: z
    .array(
      z.object({
        fromFrame: z.number().int().nonnegative(),
        toFrame: z.number().int().positive(),
        style: z.string(),
      }),
    )
    .optional(),
  sources: z.record(Id, SourceSchema),
  /** First track is the main (continuous) track; the following ones are overlays. */
  video: z
    .array(z.object({ id: Id, clips: z.array(VideoClipSchema).max(LIMITS.clips) }))
    .min(1)
    .max(16),
  audio: z.array(z.object({ id: Id, clips: z.array(AudioClipSchema) })).default([]),
  keyframes: z.array(KeyframeTrackSchema).max(LIMITS.keyframeTracks).default([]),
  transitions: z.array(TransitionSchema).max(LIMITS.clips).default([]),
  /** Burnt-in captions, in timeline order, never overlapping. */
  captions: z.array(CaptionSchema).max(LIMITS.captions).default([]),
  /** Motion graphics, drawn over the pictures and under the captions; they may overlap. */
  graphics: z.array(GraphicSchema).max(LIMITS.graphics).default([]),
  markers: z.object({ beats: z.array(Frame).optional() }).default({}),
});

export type Edl = z.infer<typeof EdlSchema>;
export type EdlInput = z.input<typeof EdlSchema>;
export type VideoClip = z.infer<typeof VideoClipSchema>;
export type AudioClip = z.infer<typeof AudioClipSchema>;
export type Duck = z.infer<typeof DuckSchema>;
export type Source = z.infer<typeof SourceSchema>;
export type Output = z.infer<typeof OutputSchema>;
export type KeyframeTrack = z.infer<typeof KeyframeTrackSchema>;
export type Transition = z.infer<typeof TransitionSchema>;
export type Caption = z.infer<typeof CaptionSchema>;
export type CaptionWord = z.infer<typeof CaptionWordSchema>;
export type Graphic = z.infer<typeof GraphicSchema>;
export type MotionGraphic = Extract<Graphic, { type: "motion" }>;

/** The strong moment of a motion graphic: its last cue, if it has any. */
export const peakFrame = (g: MotionGraphic): number | undefined => g.cues.at(-1);

export const SPATIAL_PROPERTIES = new Set(["x", "y", "scale", "opacity"]);

export function edlJsonSchema(): unknown {
  return z.toJSONSchema(EdlSchema, { io: "input", target: "draft-2020-12" });
}
