import { z } from "zod";
import { FRENCH } from "./lexicon";

const Range = z.tuple([z.number(), z.number()]).refine(([a, b]) => a <= b, "intervalle [min, max]");

/**
 * Style profile: every threshold of the quality standards lives here, never in code.
 * Defaults are the values of <standards_qualite>; profiles/*.yaml override them.
 */
/**
 * A behaviour a passage can take over the profile of the video: how it punches in, joins its shots
 * and how many animations it brings. Format, colour, sound and captions stay those of the video.
 */
export const BehaviourSchema = z.strictObject({
  motion: z
    .strictObject({
      punchPreset: z.string(),
      punchLevels: z.array(z.number().min(1)).min(2),
      punchMinSpacingS: z.number().nonnegative(),
      emphasisMinScore: z.number(),
      transitions: z.strictObject({
        sameSource: z.array(z.string()),
        crossSource: z.array(z.string()),
        minSpacingS: z.number().nonnegative(),
        minRemovedS: z.number().nonnegative(),
      }),
    })
    .partial()
    .default({}),
  graphics: z
    .strictObject({ maxPerMin: z.number().positive(), minSpacingS: z.number().nonnegative() })
    .partial()
    .default({}),
  /** A faster cut: pauses tightened, long shots cut again in alternating framings. */
  montage: z
    .strictObject({
      maxSilenceMs: z.number().int().positive(),
      wordMarginMs: z.tuple([z.number().nonnegative(), z.number().nonnegative()]),
      maxStaticShotS: z.number().positive(),
      minShotS: z.number().positive(),
      zoomCutLevels: z.array(z.number().min(1)).min(2),
    })
    .partial()
    .default({}),
});
export type Behaviour = z.infer<typeof BehaviourSchema>;

export const StyleProfileSchema = z.object({
  /** Behaviours a passage can take (`--passage 12-20=dynamic`), by name: `profiles/styles/motion.yaml`. */
  styles: z.record(z.string(), BehaviourSchema).default({}),
  id: z.string(),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  description: z.string().optional(),
  format: z.object({
    kind: z.enum(["short", "long"]),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    fps: z.union([z.literal(24), z.literal(25), z.literal(30), z.literal(60)]),
    /**
     * Output at the rushes' own rate when it is one of `export.allowedFps` (within
     * 1 %: 23.976 → 24): 24p rushes converted to 30 fps repeat one picture in four
     * (pulldown judder). Otherwise `fps`.
     */
    matchSourceFps: z.boolean().default(false),
  }),
  export: z.object({
    codec: z.enum(["h264", "h265"]).default("h264"),
    /** Minimum average video bitrate: "30" up to 30 fps (24, 25, 30), "60" above. */
    minBitrateMbps: z.object({ "30": z.number().positive(), "60": z.number().positive() }),
    /** Encoder target as a multiple of the minimum, so VBR undershoot stays above it. */
    targetBitrateFactor: z.number().min(1).default(1.25),
    allowedFps: z.array(z.number().int()).default([30, 60]),
    blackPixelThreshold: z.number().min(0).max(1).default(0.1),
    /**
     * Sharpness: largest enlargement of a source picture (output pixels per source
     * pixel, punch-ins included). A 1080p rush reframed to 9:16 is ×1.78, ×2.1 with
     * a 120 % punch-in; a 720p one ×2.67: the detail is not there to show.
     */
    maxUpscale: z.number().min(1).default(2.2),
    /** Delivered audio: AAC at one of these sample rates, at least this bitrate (all channels). */
    audioSampleRates: z.array(z.number().int().positive()).default([44_100, 48_000]),
    minAudioKbps: z.number().positive().default(128),
  }),
  /**
   * Moving framing when the rush and the output differ in aspect (16:9 → 9:16):
   * a virtual camera that holds still while the subject stays in the dead zone and
   * glides to it when it leaves.
   */
  reframe: z
    .object({
      enabled: z.boolean().default(true),
      /** The subject may drift this far from the crop centre (fraction of the crop) before the camera moves. */
      deadZone: z.number().min(0).max(0.5).default(0.1),
      /** …for at least this long (a glance or a nod does not move the camera). */
      minDriftS: z.number().nonnegative().default(0.5),
      /** Subject positions are median-filtered over this window first. */
      smoothingS: z.number().positive().default(0.8),
      /** Camera moves: as long as the subject's own move, within bounds (the acceleration bound wins). */
      moveS: Range.default([0.4, 2]),
      /** Camera ease: ease-in-out has the lowest peak acceleration of the named curves. */
      ease: z.string().default("ease-in-out"),
      /** QA: share of the face box that must be inside the frame. */
      minFaceInFrame: z.number().min(0).max(1).default(0.95),
      /** QA: largest distance of the face centre from the frame centre (fraction of the frame). */
      maxFaceOffset: z.number().min(0).max(0.5).default(0.25),
      /** QA: largest acceleration of the crop centre, px/frame² (output pixels): no jolt. */
      maxAccelPx: z.number().positive().default(3),
      /**
       * In a tall frame, a face wider than this (fraction of the frame, before any zoom) is too
       * close: the picture stands in a window that shows more of the rush, over itself out of focus.
       */
      tightFace: z.number().min(0.2).max(1).default(0.62),
    })
    .default({
      enabled: true,
      deadZone: 0.1,
      minDriftS: 0.5,
      smoothingS: 0.8,
      moveS: [0.4, 2],
      ease: "ease-in-out",
      minFaceInFrame: 0.95,
      maxFaceOffset: 0.25,
      maxAccelPx: 3,
      tightFace: 0.62,
    }),
  /**
   * Screen recordings (tutorials): zoom on where the screen changes (cursor,
   * typing, a menu), back out when the whole screen changes. Off by default; the
   * `tutorial` profile turns it on.
   */
  screenZoom: z
    .object({
      enabled: z.boolean().default(false),
      /** Zoom level on the active area. */
      scale: z.number().min(1).max(3).default(1.6),
      /** Shortest time spent on one framing (no zoom ping-pong). */
      holdS: z.number().positive().default(2),
      /** Duration of a zoom move. */
      moveS: z.number().positive().default(0.6),
      /** A change covering more than this share of the screen is a new scene: zoom out. */
      maxFraction: z.number().min(0).max(1).default(0.25),
    })
    .default({ enabled: false, scale: 1.6, holdS: 2, moveS: 0.6, maxFraction: 0.25 }),
  /** Grading: every shot's skin tone matched to the edit's reference, then a look LUT. */
  color: z
    .object({
      enabled: z.boolean().default(true),
      /** Look preset (`presets/look/`). */
      look: z.string().default("clean@1"),
      /** The look was asked for by name: no model of edit puts its own instead. */
      lookChosen: z.boolean().optional(),
      maxExposureEv: z.number().positive().default(1.5),
      /** Largest white-balance gain change per channel (fraction). */
      maxBalance: z.number().positive().default(0.3),
      /** Corrections smaller than this are left out (EV, and fraction for balance). */
      minCorrection: z.number().nonnegative().default(0.04),
      /**
       * Skin lightness floor (CIE L*): a darker reference skin is under-exposed whatever
       * the skin type (backlit face) and is lifted, up to maxExposureEv.
       */
      minSkinLightness: z.number().min(0).max(100).default(25),
      /**
       * Floor for a face against the light (the picture behind is bright, the skin far under
       * it): a window at the back fools the camera's meter, whatever the skin type.
       */
      backlitSkinLightness: z.number().min(0).max(100).default(36),
      /**
       * The same, for a face lost in the shade (seen at L* 21 or less). In between, the floor slides
       * from one to the other: a dark skin that is lit is never made lighter than it is.
       */
      shadedSkinLightness: z.number().min(0).max(100).default(52),
      /** Against the light, the shadows alone are lifted, by this many stops at most: the window keeps its detail. */
      maxRelightEv: z.number().min(0).max(4).default(3.5),
      /** A shot whose own skin is further than this (CIE ΔE76) from its source's is matched on its own. */
      shotMatchDeltaE: z.number().positive().default(4),
      /** QA: largest skin difference between a shot and the edit's reference, CIELAB lightness and chroma. */
      maxSkinDeltaL: z.number().positive().default(6),
      maxSkinDeltaAb: z.number().positive().default(6),
      /**
       * Scene-adaptive look: each source's tonal range (median p5–p95 luma span over
       * the kept samples) is brought `strength` of the way to `targetRange` by the
       * look's S-curve, within ±max. Off by default.
       */
      sceneContrast: z
        .object({
          enabled: z.boolean().default(false),
          targetRange: z.number().min(0.2).max(1).default(0.72),
          strength: z.number().min(0).max(1).default(0.5),
          max: z.number().min(0).max(0.3).default(0.12),
        })
        .default({ enabled: false, targetRange: 0.72, strength: 0.5, max: 0.12 }),
    })
    .default({
      enabled: true,
      look: "clean@1",
      maxExposureEv: 1.5,
      maxBalance: 0.3,
      minCorrection: 0.04,
      minSkinLightness: 25,
      backlitSkinLightness: 36,
      shadedSkinLightness: 52,
      maxRelightEv: 3.5,
      shotMatchDeltaE: 4,
      maxSkinDeltaL: 6,
      maxSkinDeltaAb: 6,
      sceneContrast: { enabled: false, targetRange: 0.72, strength: 0.5, max: 0.12 },
    }),
  /**
   * Film texture of the render (copied into the EDL's output): grain strength,
   * vignette, letterbox aspect ratio. Off by default.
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
    .default({ grain: 0, vignette: 0, halation: 0, bloom: 0 }),
  /**
   * B-roll (sources with role broll, or video without speech): cutaways over the
   * speech, on an overlay track (the voice goes on underneath), first over the
   * jump cuts they hide, then over long stretches; without any speech, a montage
   * cut every `beatsPerShot` beats of the music. Off by default.
   */
  broll: z
    .object({
      enabled: z.boolean().default(false),
      /** Length of a cutaway or of a montage shot. */
      shotS: Range.default([2, 4]),
      /** Least time on the speaker between two cutaways. */
      minSpacingS: z.number().nonnegative().default(6),
      /** The speaker opens and closes the edit: no cutaway in the first / last seconds. */
      headS: z.number().nonnegative().default(3),
      tailS: z.number().nonnegative().default(2),
      /** Largest share of the speech covered by cutaways. */
      maxShare: z.number().min(0).max(1).default(0.4),
      /** Montage without speech: one shot every N beats (N = 4: a bar in 4/4). */
      beatsPerShot: z.number().int().positive().default(4),
      /** Seconds skipped at the head of each B-roll rush (camera settling). */
      skipHeadS: z.number().nonnegative().default(0.5),
    })
    .default({
      enabled: false,
      shotS: [2, 4],
      minSpacingS: 6,
      headS: 3,
      tailS: 2,
      maxShare: 0.4,
      beatsPerShot: 4,
      skipHeadS: 0.5,
    }),
  montage: z.object({
    maxSilenceMs: z.number().positive().default(350),
    /**
     * The hook: the voice must be heard within this many seconds of the start
     * (viewers of short videos decide in the first seconds whether to stay).
     */
    hookMaxS: z.number().positive().default(2.5),
    /**
     * The ending: no more than this many seconds after the last word (dead air
     * at the end reads as a mistake and lowers the watch-through rate).
     */
    tailMaxS: z.number().positive().default(1.5),
    wordMarginMs: Range.default([80, 120]),
    jlCutFrames: Range.default([4, 12]),
    /**
     * L-cut at each change of rush on the main track: the picture of the next rush
     * comes in this many frames before its sound, over the end of the previous
     * line (0 = off). Never on a jump cut (same rush: lips would be out of sync),
     * never on a music-cut edit (the picture cut stays on the beat), only where the
     * next rush shows no speech in those frames.
     */
    sourceChangeLCutFrames: z.number().int().nonnegative().default(6),
    beatToleranceFrames: z.number().int().nonnegative().default(1),
    maxStaticShotS: z.number().positive(),
    /**
     * Retention: longest stretch without a new picture (an illustration, a B-roll,
     * a graphic, another shot). Punch-ins and captions do not count: a face that
     * talks with captions for 40 s is a monotonous edit, whatever its zooms.
     */
    maxVisualGapS: z.number().positive().default(6),
    /** Retention: illustrations (images, B-roll, graphics) per minute of edit. */
    illustrationsPerMin: z.number().nonnegative().default(4),
    /**
     * Cold open of a long video: its strongest line, taken from further in, plays
     * first, then a glitch « rewinds » to the start (the line is heard again in its
     * place). Only on full edits, never on a Short or a cut-down (they already open
     * on their hook).
     */
    coldOpen: z
      .object({
        enabled: z.boolean().default(false),
        /** Only for edits at least this long. */
        minVideoS: z.number().positive().default(60),
        /** Length of the teaser line. */
        durationS: Range.default([2.5, 8]),
        /** The line is taken after this many seconds (and after the first 15 % of the video). */
        skipS: z.number().nonnegative().default(20),
        /** Transition back to the start. */
        transition: z.string().default("glitch-cut@1"),
      })
      .default({
        enabled: false,
        minVideoS: 60,
        durationS: [2.5, 8],
        skipS: 20,
        transition: "glitch-cut@1",
      }),
    /**
     * Clean-up of a full edit (no editorial selection): the stretches where the
     * speakers talk about the recording (« can you hear me? », « mic check »,
     * « testing ») are cut whole, the opening skips the small talk (greetings,
     * thanks) up to the first line that hooks, and the end lands on the last line
     * that concludes when only filler follows it.
     */
    cleanup: z
      .object({
        enabled: z.boolean().default(false),
        /** The opening line is looked for within this many seconds (and the first 20 % of the video). */
        openingS: z.number().nonnegative().default(60),
        /** Talk about the recording this close together is one breakdown, cut whole. */
        breakdownGapS: z.number().nonnegative().default(20),
        /** The ending may move back this far to land on a conclusion. */
        endingS: z.number().nonnegative().default(30),
      })
      .default({ enabled: false, openingS: 60, breakdownGapS: 20, endingS: 30 }),
    punchInScale: Range.default([1.05, 1.15]),
    /** Framings used by zoom cuts, alternated with the wide shot (1.0); consecutive punch-ins never repeat a level. */
    zoomCutLevels: z.array(z.number().min(1)).min(2).default([1.08, 1.12, 1.06, 1.1]),
    /** Shortest clip a zoom cut may create. */
    minShotS: z.number().positive().default(1.2),
    /** Always removed: pure hesitations. */
    fillerWords: z.array(z.string()).default([...FRENCH.fillerWords]),
    /** Removed only when isolated by pauses (otherwise they carry meaning). */
    contextualFillers: z.array(z.string()).default([...FRENCH.contextualFillers]),
    /** Pause around a contextual filler that marks it as a hesitation. */
    contextualPauseMs: z.number().nonnegative().default(250),
    /** Longest phrase checked for false starts (« il y a plus… il y a plus d'autres »). */
    repetitionMaxWords: z.number().int().nonnegative().default(4),
  }),
  motion: z.object({
    microDurationMs: Range.default([150, 300]),
    transitionDurationMs: Range.default([200, 500]),
    /**
     * Dissolves (cross-dissolve, dip to black) are not moves: their time is the
     * time a change of place or of chapter takes to read, longer than a whip pan.
     */
    dissolveDurationMs: Range.default([400, 1500]),
    motionBlurThresholdPxPerFrame: z.number().positive().default(12),
    overshoot: Range.default([0.03, 0.08]),
    /** Animated punch-in levels (framing relative to the wide shot), cycled, never repeating the previous punch. */
    punchLevels: z.array(z.number().min(1)).min(2).default([1.06, 1.1, 1.13]),
    punchPreset: z.string().default("zoom-punch@1"),
    punchMinSpacingS: z.number().nonnegative().default(3),
    /** Minimum emphasis score (≈ standard deviations above the speaker's local level) for a punch-in. */
    emphasisMinScore: z.number().default(1.2),
    emphasisWords: z.array(z.string()).default([...FRENCH.emphasisWords]),
    stopWords: z.array(z.string()).default([...FRENCH.stopWords]),
    transitions: z
      .object({
        /**
         * Presets used in turn at a section break within one camera: the picture is
         * the same set, so it must travel (whip pan) rather than slide over itself.
         */
        sameSource: z.array(z.string()).default(["whip-pan@1"]),
        /** Presets used in turn when the next shot comes from another source (B-roll, new scene). */
        crossSource: z.array(z.string()).default(["smooth-slide@1"]),
        minSpacingS: z.number().nonnegative().default(10),
        /** Only at jump cuts that removed at least this much of the rush (a change of topic). */
        minRemovedS: z.number().nonnegative().default(1.2),
      })
      .default({
        sameSource: ["whip-pan@1"],
        crossSource: ["smooth-slide@1"],
        minSpacingS: 10,
        minRemovedS: 1.2,
      }),
  }),
  captions: z.object({
    /** Burn captions into the video. */
    enabled: z.boolean().default(true),
    /** Caption style preset (`presets/captions/`). */
    style: z.string().default("subtitle-clean@1"),
    /** Short-form screens: 1–3 words. Unset: limited by lines and characters only. */
    wordsPerScreen: Range.optional(),
    maxLines: z.number().int().positive().default(2),
    maxCharsPerLine: z.number().int().positive().default(32),
    /**
     * Long form: after a comma, start a new caption once this share of the
     * caption's capacity (lines × characters) is used. Short form breaks at every comma.
     */
    commaBreakFill: z.number().min(0).max(1).default(0.4),
    /** A pause at least this long between two words starts a new caption. */
    pauseBreakMs: z.number().nonnegative().default(400),
    /** Longest a caption stays on screen. */
    maxDurationS: z.number().positive().default(6),
    /** How long a caption lingers after its last word when nothing follows. */
    holdMs: z.number().nonnegative().default(500),
    /** Shortest a caption is shown, if the next one allows it. */
    minDurationMs: z.number().nonnegative().default(700),
    /**
     * Vertical placement: `y` is the caption block's centre (`anchor: center`) or
     * bottom edge (`anchor: bottom`), as a fraction of the frame height. The block
     * is kept inside the safe zone in any case.
     */
    placement: z
      .object({
        anchor: z.enum(["center", "bottom"]).default("bottom"),
        y: z.number().min(0).max(1).default(0.9),
      })
      .default({ anchor: "bottom", y: 0.9 }),
    /**
     * Areas covered by each target platform's interface, as fractions of the frame
     * (top, bottom, left, right). Captions must stay inside the intersection of
     * every listed platform's safe area. Versioned with the profile: platforms move
     * their buttons.
     */
    safeZones: z
      .record(
        z.string(),
        z.object({
          top: z.number().min(0).max(0.5),
          bottom: z.number().min(0).max(0.5),
          left: z.number().min(0).max(0.5),
          right: z.number().min(0).max(0.5),
        }),
      )
      .default({ "title-safe": { top: 0.05, bottom: 0.05, left: 0.05, right: 0.05 } }),
    maxSyncErrorFrames: z.object({ p95: z.number().nonnegative(), max: z.number().nonnegative() }).default({
      p95: 1,
      max: 3,
    }),
    minContrast: z.number().positive().default(4.5),
  }),
  /** Motion graphics placed from the transcript (`graphics` track of the EDL). */
  graphics: z
    .object({
      enabled: z.boolean().default(false),
      /** Every number said with weight (10 and up, an amount, a percentage) counts up on screen. */
      numbers: z.boolean().default(true),
      /** Centre of the graphic, as a fraction of the frame height (between the face and the captions). */
      y: z.number().min(0).max(1).default(0.45),
      sizeRel: z.number().positive().max(0.5).default(0.075),
      durationS: z.number().positive().max(10).default(1.8),
      /** No two graphics closer than this. */
      minSpacingS: z.number().nonnegative().default(4),
      color: z.string().default("#FFFFFF"),
      accent: z.string().default("#FFE14D"),
      /**
       * Pictures of what is talked about (« the shuttle » → a photo of the shuttle),
       * found by `illustrate` (free licences) and shown on the word.
       */
      images: z
        .object({
          enabled: z.boolean().default(false),
          style: z.enum(["full", "card", "mix"]).default("mix"),
          durationS: z.number().positive().max(10).default(2.2),
          /** No two pictures closer than this (start to start). */
          minSpacingS: z.number().nonnegative().default(3),
          /** Most pictures per minute of edit. */
          maxPerMin: z.number().positive().default(12),
          /** Free footage too (a real launch for « space shuttle »): full frame, in place of the speaker. */
          videos: z.boolean().default(true),
          /** Longest time a piece of footage stays on screen. */
          videoS: z.number().min(2).max(10).default(3.5),
        })
        .default({
          enabled: false,
          style: "mix",
          durationS: 2.2,
          minSpacingS: 3,
          maxPerMin: 12,
          videos: true,
          videoS: 3.5,
        }),
      /**
       * « A vs B » screen when the speaker sets two things against each other
       * (« not X but Y », « X versus Y », « pas X, mais Y »).
       */
      versus: z
        .object({
          enabled: z.boolean().default(false),
          /** Shortest time on screen; it stays until the second term has been heard for 1.2 s. */
          minDurationS: z.number().positive().max(10).default(2.4),
          maxDurationS: z.number().positive().max(10).default(4),
          maxPerMin: z.number().positive().default(2),
        })
        .default({ enabled: false, minDurationS: 2.4, maxDurationS: 4, maxPerMin: 2 }),
      /**
       * Animated typography where no picture fits: in a stretch still longer than
       * `montage.maxVisualGapS`, the phrase that says the most (a duration, a date, a
       * strong statement) comes in word by word, in place of the speaker or beside them.
       */
      titles: z
        .object({
          enabled: z.boolean().default(false),
          /** "mix": full frame and beside the speaker in turn (a vertical frame is always full). */
          style: z.enum(["full", "side", "mix"]).default("mix"),
          minDurationS: z.number().positive().max(10).default(1.8),
          maxDurationS: z.number().positive().max(10).default(3.6),
          maxPerMin: z.number().positive().default(4),
        })
        .default({ enabled: false, style: "mix", minDurationS: 1.8, maxDurationS: 3.6, maxPerMin: 4 }),
      /** Designed animations (`motion` graphics) and the theme every graphic is drawn in. */
      motion: z
        .object({
          /** Placed without being asked for, from what is said. */
          auto: z.boolean().default(false),
          /** Theme preset (`presets/theme/`); without one, graphics keep their plain style. */
          theme: z.string().optional(),
          /** The user asked for this look (`--look`): its captions win over the profile's style. */
          themeChosen: z.boolean().optional(),
          /** Colours of the edit: `picture` (the default), those of its images; `theme`, the theme's; `#RRGGBB`, or two of them, the second for the strong words of the titles. */
          palette: z
            .union([z.enum(["picture", "theme"]), z.string().regex(/^#[0-9A-Fa-f]{6}(,#[0-9A-Fa-f]{6})?$/)])
            .optional(),
          /** One or two strong titles of a short in 3D, where the person can be cut out; `false`: none. */
          space: z.boolean().optional(),
          /** Most graphics per minute of edit, counters, titles and « A vs B » included. */
          maxPerMin: z.number().positive().default(4),
          /** No two of them closer than this. */
          minSpacingS: z.number().nonnegative().default(6),
        })
        .default({ auto: false, maxPerMin: 4, minSpacingS: 6 }),
    })
    .default({
      enabled: false,
      numbers: true,
      y: 0.45,
      sizeRel: 0.075,
      durationS: 1.8,
      minSpacingS: 4,
      color: "#FFFFFF",
      accent: "#FFE14D",
      images: {
        enabled: false,
        style: "mix",
        durationS: 2.2,
        minSpacingS: 3,
        maxPerMin: 12,
        videos: true,
        videoS: 3.5,
      },
      versus: { enabled: false, minDurationS: 2.4, maxDurationS: 4, maxPerMin: 2 },
      titles: { enabled: false, style: "mix", minDurationS: 1.8, maxDurationS: 3.6, maxPerMin: 4 },
      motion: { auto: false, maxPerMin: 4, minSpacingS: 6 },
    }),
  audio: z.object({
    integratedLufs: z.number().default(-14),
    lufsTolerance: z.number().nonnegative().default(1),
    /** Loudness range (EBU R128 LRA, LU): speech that keeps one level. Dynamic edits (cinematic) allow more. */
    maxLoudnessRangeLu: z.number().positive().default(10),
    truePeakDbtp: z.number().default(-1),
    duckingDb: Range.default([-18, -12]),
    cutFadeMs: Range.default([5, 10]),
    sfxToleranceFrames: z.number().int().nonnegative().default(1),
    /** True-peak target of the rendered mix: under the delivery limit, with room for the AAC encoder's overshoot. */
    renderTruePeakDbtp: z.number().max(0).default(-1.5),
    /** Music loudness relative to the dialogue before ducking, in LU. */
    musicBedLu: z.number().default(-6),
    /** Dialogue compressor (threshold relative to the dialogue's integrated loudness). */
    voiceCompression: z
      .object({
        thresholdLu: z.number().default(4),
        ratio: z.number().min(1).max(20).default(3),
        attackMs: z.number().positive().default(10),
        releaseMs: z.number().positive().default(150),
      })
      .default({ thresholdLu: 4, ratio: 3, attackMs: 10, releaseMs: 150 }),
    /**
     * Dialogue cleanup before compression: a high-pass under the voice (rumble,
     * handling noise, on by default) and adaptive spectral denoising (room hum, air
     * conditioning; off by default: it softens word attacks, which moved the measured
     * caption sync by about half a frame on clean speech). Turn it on for noisy
     * recordings; above ~15 dB voices start to sound processed.
     */
    voiceCleanup: z
      .object({
        highpassHz: z.number().nonnegative().max(200).default(80),
        denoiseDb: z.number().min(0).max(40).default(0),
      })
      .default({ highpassHz: 80, denoiseDb: 0 }),
    /**
     * Dialogue balance across rushes (a second camera's mic, a lav and a room
     * mic): each rush's clips get the gain that brings its speech level to the
     * median one, up to `maxGainDb`. QA: speech levels within `maxSpreadDb`.
     */
    dialogueBalance: z
      .object({
        enabled: z.boolean().default(true),
        maxGainDb: z.number().positive().default(12),
        maxSpreadDb: z.number().positive().default(3),
      })
      .default({ enabled: true, maxGainDb: 12, maxSpreadDb: 3 }),
    duck: z
      .object({
        /** How far the music goes down under speech. */
        depthDb: z.number().max(0).default(-15),
        /** Ramps (raised cosine): down before speech starts, back up after it ends. */
        attackMs: z.number().positive().default(120),
        releaseMs: z.number().positive().default(350),
        /** Pauses shorter than this keep the music down: no pumping between sentences. */
        mergeGapMs: z.number().nonnegative().default(700),
        /** Extra time kept down after the last word. */
        holdMs: z.number().nonnegative().default(150),
      })
      .default({ depthDb: -15, attackMs: 120, releaseMs: 350, mergeGapMs: 700, holdMs: 150 }),
    sfx: z
      .object({
        /** SFX preset per transition type (push = whip-pan, slide, glitch). */
        transitions: z.record(z.string(), z.string()).default({}),
        /** SFX on animated punch-ins (none if unset). */
        punchIn: z.string().optional(),
        /** SFX when a graphic lands (a counter on its final value, a word popping in). */
        graphic: z.string().optional(),
        /**
         * A picture coming in (`image` graphics); the `graphic` sound when absent.
         * Several presets take turns, so the same sound never plays twice in a row.
         */
        image: z.union([z.string(), z.array(z.string()).min(1)]).optional(),
        /**
         * SFX on a change of section: the first cut into each editorial selection
         * after the first (Shorts, --target cut-downs). Several presets play together,
         * all landing on the cut (a riser, then an impact).
         */
        sectionChange: z.array(z.string()).default([]),
        /**
         * `motion` graphics, per sound family: one sound as they come in, one on
         * their strong moment, taking turns. No sound for an absent family.
         */
        motion: z
          .partialRecord(z.enum(["text", "number", "list", "card"]), z.array(z.string()).min(1))
          .optional(),
        /**
         * Only the strongest moments are heard: at most this many a minute, at least
         * `minSpacingS` apart. Every event has its sound when absent.
         */
        maxPerMin: z.number().positive().optional(),
        minSpacingS: z.number().nonnegative().default(3),
        /** Level of every effect, for a dialogue at -20 LUFS (they follow the voice, louder or quieter). */
        gainDb: z.number().default(-10),
      })
      .default({ transitions: {}, sectionChange: [], minSpacingS: 3, gainDb: -10 }),
  }),
});

export type StyleProfile = z.infer<typeof StyleProfileSchema>;
export type StyleProfileInput = z.input<typeof StyleProfileSchema>;

export function profileJsonSchema(): unknown {
  return z.toJSONSchema(StyleProfileSchema, { io: "input", target: "draft-2020-12" });
}
