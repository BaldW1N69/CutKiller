/**
 * Motion graphics of the EDL (`graphics`): drawn with Cairo over the pictures,
 * under the captions. Every animation is a pure function of the timeline time,
 * so motion blur samples and re-renders give the same picture.
 */

import { resolve } from "node:path";
import type { CaptionTimeline } from "@cutkiller/captions";
import {
  type Box,
  COUNTER_START_S,
  clipEnd,
  counterLandS,
  type Edl,
  type FontRef,
  type Graphic,
  keysValue,
  type Lettering,
  type Palette,
  type ThemeParams,
  ThemeParamsSchema,
  titleOverBox,
  tr,
} from "@cutkiller/core";
import { confinePath } from "@cutkiller/media";
import { asideLines, isDepthGraphic } from "@cutkiller/motion";
import { type CanvasRenderingContext2D, createCanvas, type Image, loadImage } from "canvas";
import magazine from "../../../presets/theme/magazine@1.0.0.json" with { type: "json" };
import { FilterPainter } from "./filters";
import { LottieFile, type LottieLayer, lottiePicture, lottiePictures } from "./lottie";
import { drawMotion } from "./motion";
import { drawScene, SceneParts, sceneSpeed } from "./motion/around";
import { ground, type Under } from "./motion/backdrop";
import { counterAsked, counterInFrame, drawCounterLabel } from "./motion/counter-label";
import { DecorParts, decorSpeed, drawDecor } from "./motion/decor";
import {
  type Behind,
  behindOf,
  type Decode,
  DepthFilms,
  drawAside,
  drawDepth,
  isBright,
  setSpeed,
} from "./motion/depth";
import {
  BlockCache,
  blockAt,
  capHeight,
  clamp01,
  drawBlock,
  drawLive,
  drawText,
  ease,
  entrance,
  extents,
  fontCss,
  formatNumber,
  hold,
  inkOn,
  registerFonts,
  roundRect,
  textWidth,
  withAlpha,
} from "./motion/kit";
import { drawLabel, drawTracker, drawViewfinder } from "./motion/marks";
import {
  drawTitleOver,
  drawWord,
  type Stage,
  TITLE_COUNT_S,
  type TitleGraphic,
  wordText,
} from "./motion/title-over";
import { drawWordmark } from "./motion/wordmark";
import { Space } from "./space";

const POPPINS: FontRef = {
  file: "assets/fonts/poppins/Poppins-ExtraBold.ttf",
  family: "Poppins",
  weight: 800,
  italic: false,
};
const asset = (path: string, family: string, weight: number, italic = false): FontRef => ({
  file: `assets/fonts/${path}.ttf`,
  family,
  weight,
  italic,
});
/** The letters a headline changes to (`letters`). */
const LETTERINGS: Record<Lettering, FontRef> = {
  poster: asset("bebas-neue/BebasNeue-Regular", "Bebas Neue", 400),
  serif: asset("dm-serif-display/DMSerifDisplay-Regular", "DM Serif Display", 400),
  sans: asset("instrument-sans/InstrumentSans-Medium", "Instrument Sans", 500),
  italic: asset("instrument-serif/InstrumentSerif-Italic", "Instrument Serif", 400, true),
  heavy: asset("bricolage-grotesque/BricolageGrotesque-ExtraBold", "Bricolage Grotesque", 800),
  display: asset("instrument-serif/InstrumentSerif-Regular", "Instrument Serif", 400),
};
/** The hand a signature is written in. */
const SCRIPT = asset("pinyon-script/PinyonScript-Regular", "Pinyon Script", 400);
const lettersOf = (g: Extract<Graphic, { type: "label" }>): FontRef =>
  g.letters === "script" ? SCRIPT : LETTERINGS[g.letters];
/** The theme as those letters want it: there at once, set close. */
/** The letters a title asks for in what it says, rather than from one moment to the next. */
const letteringOf = (g: Graphic): Lettering | undefined =>
  g.type === "motion" && "lettering" in g.content ? g.content.lettering : undefined;

const letteredIn = (theme: ThemeParams, lettering: Lettering): ThemeParams => ({
  ...theme,
  display: LETTERINGS[lettering],
  tracking: -0.01,
  leading: 0.95,
  pace: "still",
});

/** What the newer drawings (label of a counter, title over the shot) use in an edit without a theme. */
const PLAIN: ThemeParams = {
  display: POPPINS,
  accentFont: POPPINS,
  text: "#FFFFFF",
  accent: "#FFE14D",
  ink: "#111111",
  background: "#111111",
  tracking: 0,
  leading: 1,
  marker: true,
  pace: "lively",
};

/** The theme of the `motion` graphics of an edit that has none. */
const MAGAZINE = ThemeParamsSchema.parse(magazine.params);

/** How long a person takes to melt away, white (s). */
const GONE_S = 0.24;
/** Entry and exit lengths (s), shortened for a graphic shorter than three times that. */
const ENTER_S = 0.35;
const EXIT_S = 0.25;

/** Where a graphic is in its life at timeline time t (fractional frame). */
export interface GraphicPhase {
  /** Seconds since it appeared. */
  s: number;
  /** Its length in seconds. */
  d: number;
  /** Entry progress 0 → 1 (linear). */
  enter: number;
  /** Exit progress 0 → 1 (linear): 0 until the exit starts. */
  exit: number;
}

export function graphicPhase(g: Graphic, t: number, fps: number): GraphicPhase | undefined {
  if (t < g.fromFrame || t >= g.toFrame) return undefined;
  const s = (t - g.fromFrame) / fps;
  const d = (g.toFrame - g.fromFrame) / fps;
  const enterS = Math.min(ENTER_S, d / 3);
  const exitS = Math.min(EXIT_S, d / 3);
  return { s, d, enter: clamp01(s / enterS), exit: clamp01((s - (d - exitS)) / exitS) };
}

/** Value a counter shows at a phase: eased count up, landing 0.5 s before the exit. */
export function counterValue(g: Extract<Graphic, { type: "counter" }>, ph: GraphicPhase): number {
  const p = ease("ease-out-expo", (ph.s - COUNTER_START_S) / (counterLandS(ph.d) - COUNTER_START_S));
  const v = g.from + (g.to - g.from) * p;
  return p >= 1 ? g.to : v;
}

/** How much larger a number gets as it lands, in a style that springs. */
const COUNTER_BUMP = 0.14;

type ImageGraphic = Extract<Graphic, { type: "image" }>;
type LottieGraphic = Extract<Graphic, { type: "lottie" }>;
type VersusGraphic = Extract<Graphic, { type: "versus" }>;

/** A half of a versus screen slides in over this long (s). */
const VS_IN_S = 0.35;
/** The side the speaker settles on lights up this long after the second half comes in (s). */
const VS_VERDICT_S = 0.35;
const VS_PANEL = "#14161D";
const VS_STRIKE = "#FF4D4D";

/** A word of a title comes in over this long (s). */
const TITLE_WORD_S = 0.28;
/** Up to this many, a quantity is also shown as that many blocks filling up. */
const TITLE_BLOCKS = 12;
/** The block pushes in slowly: its scale at the start, and what it gains by the end. */
const TITLE_PUSH = [0.985, 0.045] as const;
const TITLE_PANEL = ["#222A40", "#0B0D14"] as const;

/** Whether a title is written in the colours of its theme, and not in some the user gave it. */
const inOwnColours = (g: TitleGraphic, theme: ThemeParams | undefined): boolean =>
  !!theme && g.color === theme.text && g.accent === theme.accent;

/** A theme on the picture: on a bright one, in the dark ink of the edit, its cards light. */
const inkFor = (theme: ThemeParams, palette: Palette | undefined, bright: boolean): ThemeParams =>
  bright && palette ? { ...theme, ...palette.onLight, ink: palette.text, background: palette.text } : theme;

/** Picture paths a graphic draws (image: one; versus: up to two; motion: behind it). */
function sourcesOf(g: Graphic): string[] {
  if (g.type === "image") return [g.src];
  if (g.type === "versus") return [g.leftSrc, g.rightSrc].filter((x): x is string => x !== undefined);
  if (g.type === "motion" && g.zone === "full" && g.background) return [g.background];
  return [];
}

export class GraphicsPainter {
  readonly active: boolean;
  private readonly graphics: Graphic[];
  private readonly fps: number;
  /** Fractions of the frame the platform's interface hides (that of the captions). */
  private readonly hidden: Edl["output"]["captions"]["safeArea"];
  private readonly images = new Map<string, Image>();
  private readonly lotties = new Map<Graphic, LottieLayer>();
  private readonly cache = new BlockCache();
  private readonly language: string | undefined;
  /** Whether things spring and breathe: always in the plain style, only « lively » in a theme. */
  private readonly springy: boolean;
  private warn: (m: string, type: "image" | "lottie" | "depth" | "filter") => void = () => {};
  /** The people cut out of the shots titles stand behind of, and what these are drawn with. */
  private films: DepthFilms | undefined;
  private behind: Behind | undefined;
  private space: Space | undefined;
  /** What the screens around a person show. */
  private readonly screens = new Map<Graphic, SceneParts>();
  /** The other places people are set in. */
  private readonly decors = new Map<Graphic, DecorParts>();
  private filters: FilterPainter | undefined;
  /** The titles set beside their person or on a bright picture, as they are drawn there. */
  private readonly asides = new Map<TitleGraphic, TitleGraphic>();
  /** The graphic being drawn, which what is kept in the cache belongs to. */
  private current: object = {};

  /**
   * Build before the first canvas: the fonts must be registered before any canvas exists.
   * `theme` is that of `edl.output.theme`, resolved; without it, the plain style.
   */
  constructor(
    private readonly edl: Edl,
    private readonly W: number,
    private readonly H: number,
    private readonly theme?: ThemeParams,
    /** Where captions are written between two frames: what stands in place of the shot leaves it free. */
    private readonly captions?: Pick<CaptionTimeline, "band">,
    /** What it is drawn over: « shot » the running shot, « veil » nothing, for a layer; else a plain panel. */
    private readonly under?: Under,
  ) {
    // The shot first, in another place, its person kept in front, through a filter, between bars: all the rest goes over it.
    const order = (g: Graphic) =>
      ({ decor: 4, cutout: 3, filter: 2, bars: 1 })[g.type as "decor" | "cutout" | "filter" | "bars"] ?? 0;
    this.graphics = [...edl.graphics].sort((a, b) => order(b) - order(a));
    this.language = edl.output.language;
    this.springy = !theme || theme.pace === "lively";
    this.fps = edl.output.fps;
    this.hidden = edl.output.captions.safeArea;
    this.active = this.graphics.length > 0;
    if (!this.active) return;
    registerFonts(theme ? [theme.display, theme.accentFont] : [POPPINS]);
    if (!theme && this.graphics.some((g) => g.type === "motion"))
      registerFonts([MAGAZINE.display, MAGAZINE.accentFont]);
    const letters = this.graphics.flatMap((g) => (g.type === "motion" ? (g.letters ?? []) : []));
    if (this.graphics.some((g) => g.type === "wordmark" || g.type === "tracker"))
      registerFonts([LETTERINGS.sans]);
    registerFonts([...new Set(this.graphics.flatMap((g) => (g.type === "label" ? [lettersOf(g)] : [])))]);
    if (letters.length > 0) registerFonts([...new Set(letters.map((l) => LETTERINGS[l.in]))]);
    const set = edl.graphics.flatMap((g) => letteringOf(g) ?? []);
    if (set.length > 0) registerFonts([...new Set(set.map((l) => LETTERINGS[l]))]);
  }

  private get stage(): Stage {
    const { W, H, fps, language, hidden, cache } = this;
    const { palette } = this.edl.output;
    return { W, H, fps, language, hidden, cache, palette, space: this.space, theme: this.theme ?? PLAIN };
  }

  /** What a title is drawn with: its strong words in the second colour of the edit, over a dark picture. */
  private stageOf(g: Graphic, bright = false): Stage {
    const { stage } = this;
    // In colours the user gave it, it keeps them, on what they were made for.
    if (g.type === "title" && !inOwnColours(g, this.theme)) return { ...stage, palette: undefined };
    return { ...stage, strong: bright ? undefined : stage.palette?.second };
  }

  /**
   * Loads the pictures of `image` graphics and the `lottie` animations (paths relative
   * to the EDL, confined to the workspace). A file that cannot be read is skipped with a
   * warning: the edit renders without it rather than failing.
   */
  async load(
    baseDir: string,
    warn = this.warn,
    /** Reads the shots people are cut out of: without it, no title stands behind them. */
    pictures?: Decode,
  ): Promise<void> {
    this.warn = warn;
    if (
      pictures &&
      (this.theme ||
        this.graphics.some(
          (g) => g.type === "decor" || (g.type === "filter" && g.stand) || g.type === "cutout",
        ))
    )
      this.films = new DepthFilms(this.edl, baseDir, pictures, (m) => warn(m, "depth"));
    const solid = (g: Graphic) =>
      g.type === "space" ||
      ("depth" in g && g.depth?.space) ||
      (g.type === "decor" && g.gags.some((x) => x.as !== "photo"));
    if (this.films && this.graphics.some(solid)) {
      this.space = await Space.open(this.W, this.H);
      if (!this.space)
        warn(
          tr(
            "no OpenGL here: titles in 3D stay flat, other things in 3D are left out",
            "pas d'OpenGL ici : les titres en 3D restent plats, le reste de la 3D est laissé de côté",
          ),
          "depth",
        );
    }
    if (this.graphics.some((g) => g.type === "filter")) {
      this.filters = FilterPainter.open(this.W, this.H);
      if (!this.filters)
        warn(
          tr("no OpenGL here: filters are left out", "pas d'OpenGL ici : les filtres sont laissés de côté"),
          "filter",
        );
    }
    if (this.space)
      for (const g of this.graphics)
        if (g.type === "space")
          this.screens.set(
            g,
            await SceneParts.open(g, baseDir, this.stage, (src, e) =>
              warn(`image « ${src} » illisible : ${(e as Error).message}`, "image"),
            ),
          );
    if (this.films)
      for (const g of this.graphics)
        if (g.type === "decor")
          this.decors.set(
            g,
            await DecorParts.open(g, baseDir, this.stage, (src, e) =>
              warn(`image « ${src} » illisible : ${(e as Error).message}`, "image"),
            ),
          );
    for (const src of new Set(this.graphics.flatMap(sourcesOf))) {
      try {
        this.images.set(src, await loadImage(confinePath(resolve(baseDir, src))));
      } catch (e) {
        warn(`image « ${src} » illisible : ${(e as Error).message}`, "image");
      }
    }
    const uses = new Map<string, LottieGraphic[]>();
    for (const g of this.graphics) if (g.type === "lottie") uses.set(g.src, [...(uses.get(g.src) ?? []), g]);
    for (const [src, users] of uses) {
      try {
        const file = await LottieFile.read(confinePath(resolve(baseDir, src)));
        const layers = await file.open(
          users.map((g) => ({ ...this.pixels(g.box), pictures: lottiePictures(g, this.fps, file) })),
        );
        for (const [i, g] of users.entries()) {
          this.lotties.set(g, layers[i] as LottieLayer);
          if (file.warning) warn(`animation « ${g.id} » (${src}) : ${file.warning}`, "lottie");
        }
      } catch (e) {
        for (const g of users) this.dropLottie(g, e);
      }
    }
  }

  /** The edit goes on without an animation that cannot be read or drawn. */
  private dropLottie(g: LottieGraphic, e: unknown): void {
    this.lotties.get(g)?.destroy();
    this.lotties.delete(g);
    const why = (e as Error).message;
    this.warn(
      tr(
        `animation « ${g.id} » (${g.src}) left out: ${why}`,
        `animation « ${g.id} » (${g.src}) laissée de côté : ${why}`,
      ),
      "lottie",
    );
  }

  /** Reads what the titles in depth of frame `f` need. Frames come in order. */
  async prepare(f: number): Promise<void> {
    // The place first: whoever stands in it takes its colour.
    for (const d of this.decors.values()) await d.prepare(f);
    await this.films?.prepare(f, (g) => this.decors.get(g)?.tint(f));
    for (const s of this.screens.values()) await s.prepare(f, this.space?.finer ?? 1);
  }

  /** A title behind the person, when its matte can be read; false when it is to be drawn otherwise. */
  private depth(ctx: CanvasRenderingContext2D, g: Graphic, t: number): boolean {
    const person = this.films?.of(g);
    if (!person || (g.type !== "title" && g.type !== "motion" && g.type !== "space" && g.type !== "decor"))
      return false;
    this.behind ??= behindOf(this.W, this.H);
    const { behind } = this;
    const stage = this.stageOf(g);
    const cut = this.films?.cut(g) ?? false;
    const raise = this.films?.raise(g) ?? 0;
    if (g.type === "decor") {
      const parts = this.decors.get(g);
      if (!parts?.seen) return false;
      if (!this.away(g, t)) drawDecor(ctx, g, t, stage, person, behind, parts, raise);
    } else if (g.type === "space") {
      const { space } = this;
      const pictures = this.screens.get(g);
      if (!space || !pictures) return false;
      drawScene(ctx, g, t, stage, person, behind, cut, raise, space, pictures);
    } else if (isDepthGraphic(g) && g.depth) drawDepth(ctx, g, t, stage, person, behind, cut, raise);
    else
      drawAside(
        ctx,
        g,
        t,
        stage,
        person,
        behind,
        cut,
        (area, ground) => {
          const theme = inkFor(this.theme ?? MAGAZINE, stage.palette, ground === "bright");
          const flat = !!stage.palette && ground !== "picture";
          const { strong } = this.stageOf(g, ground === "bright");
          if (g.type === "motion") drawMotion({ ...stage, strong, ctx, g, t, theme, aside: area, flat });
          else {
            const at = (t - g.fromFrame) / this.fps;
            const set = this.beside(g, ground === "bright" ? theme : undefined);
            drawTitleOver(ctx, set, at, ctx.globalAlpha, { ...stage, strong, flat });
          }
        },
        raise,
        this.films?.window(g),
      );
    return true;
  }

  /** The shot already drawn, through its filter. */
  private filter(ctx: CanvasRenderingContext2D, g: Extract<Graphic, { type: "filter" }>, t: number): void {
    const { W, H } = this;
    const person = this.films?.of(g);
    if (!this.filters || (g.stand && (!person || this.away(g, t)))) return;
    const shot = ctx.getImageData(0, 0, W, H);
    let mask: Uint8Array | undefined;
    if (g.stand && person) {
      const cut = createCanvas(W, H).getContext("2d");
      person(cut, t);
      mask = new Uint8Array(cut.getImageData(0, 0, W, H).data.buffer);
    }
    shot.data.set(
      this.filters.paint(
        new Uint8Array(shot.data.buffer),
        {
          ...{ filter: g.filter, on: g.on, amount: g.amount, colours: g.colours, time: t / this.fps },
          age: (t - g.fromFrame) / this.fps,
          life: (t - g.fromFrame) / (g.toFrame - g.fromFrame),
        },
        mask,
      ),
    );
    ctx.putImageData(shot, 0, 0);
  }

  /** The person over what covers their shot; white then clear once `gone`. */
  private cutout(ctx: CanvasRenderingContext2D, g: Extract<Graphic, { type: "cutout" }>, t: number): void {
    const person = this.films?.of(g);
    const s = g.gone === undefined ? -1 : (t - g.gone) / this.fps;
    if (!person || s >= GONE_S) return;
    if (s < 0) {
      person(ctx, t);
      return;
    }
    const white = createCanvas(this.W, this.H).getContext("2d");
    person(white, t);
    white.globalCompositeOperation = "source-in";
    white.fillStyle = "#FBF8F0";
    white.fillRect(0, 0, this.W, this.H);
    ctx.globalAlpha *= 1 - ease("ease-in-out", Math.max(0, s - 0.04) / (GONE_S - 0.04));
    ctx.drawImage(white.canvas, 0, 0);
  }

  /** Whether a cutaway is in place of the shot: the place around the person is not seen then. */
  private away(g: Graphic, t: number): boolean {
    const f = Math.min(g.toFrame - 1, Math.max(g.fromFrame, Math.floor(t)));
    return this.edl.video
      .slice(1)
      .some((track) => track.clips.some((c) => !c.box && f >= c.at && f < clipEnd(c, this.fps)));
  }

  /**
   * How fast the quickest drawing set in the shot goes at frame `f` (px a frame), the person who
   * makes room for it included: they are blurred like anything a camera sees move.
   */
  speedAt(f: number): number {
    if (!this.films) return 0;
    const speeds = this.at(f).map((g) => {
      if (!this.films?.of(g) || (g.type === "space" && !this.space)) return 0;
      if (g.type === "decor") return this.away(g, f) ? 0 : decorSpeed(g, f, this.stage);
      const person = setSpeed(g, f, this.stage, this.films.cut(g));
      return g.type === "space" ? Math.max(person, sceneSpeed(g, f, this.W, this.fps)) : person;
    });
    return Math.max(0, ...speeds);
  }

  /** Whether what is written in a box is over a bright picture, as it was when it came in. */
  private onBright(ctx: CanvasRenderingContext2D, g: Graphic, box: Box): boolean {
    return !!this.stage.palette && this.cache.get(g, "bright", () => isBright(ctx, box));
  }

  /** Where `g` is written straight on the shot, in an ink that depends on it; undefined for the rest. */
  private inkBox(g: Graphic): Box | undefined {
    if (!this.stage.palette) return undefined;
    if (g.type === "title" && g.style === "over" && inOwnColours(g, this.theme))
      return titleOverBox(g, this.hidden);
    return g.type === "motion" && g.zone === "over" ? g.box : undefined;
  }

  /** Whether the ink of `g` depends on the shot under it. */
  readsShot(g: Graphic): boolean {
    return this.inkBox(g) !== undefined;
  }

  /** Picks the ink of `g` on the shot it comes in on (`ctx`), for a drawing then made on nothing. */
  readShot(ctx: CanvasRenderingContext2D, g: Graphic): void {
    const box = this.inkBox(g);
    if (box) this.onBright(ctx, g, box);
  }

  /** A title in the dark ink of the edit when it is on a bright picture, the same object at each frame. */
  private inked(g: TitleGraphic, bright: boolean): TitleGraphic {
    const ink = bright && this.stage.palette?.onLight;
    if (!ink) return g;
    const set = this.asides.get(g) ?? { ...g, color: ink.text, accent: ink.accent };
    this.asides.set(g, set);
    return set;
  }

  /** A title in the box it has beside its person, the same object at each frame: what is made for it is kept. */
  private beside(g: TitleGraphic, ink?: ThemeParams): TitleGraphic {
    let set = this.asides.get(g);
    if (!set) {
      set = { ...g, style: "over", lines: asideLines(g.lines), ...(g.aside && { box: g.aside.box }) };
      if (ink) set = { ...set, color: ink.text, accent: ink.accent };
      this.asides.set(g, set);
    }
    return set;
  }

  /** Frees the animations: nothing is drawn after that. */
  close(): void {
    this.films?.close();
    for (const s of this.screens.values()) s.close();
    for (const d of this.decors.values()) d.close();
    this.filters?.close();
    this.filters = undefined;
    this.space?.dispose();
    this.space = undefined;
    for (const layer of this.lotties.values()) layer.destroy();
    this.lotties.clear();
  }

  /** A box of the frame in whole pixels. */
  private pixels(b: Box): Box {
    const [x, y] = [Math.round(b.x * this.W), Math.round(b.y * this.H)];
    const [right, bottom] = [Math.round((b.x + b.w) * this.W), Math.round((b.y + b.h) * this.H)];
    return { x, y, w: Math.max(1, right - x), h: Math.max(1, bottom - y) };
  }

  /** Graphics on screen at timeline time t (fractional frame). */
  at(t: number): Graphic[] {
    return this.graphics.filter((g) => t >= g.fromFrame && t < g.toFrame);
  }

  /** Whether what a graphic is made of could be read: without it, nothing of it is drawn. */
  canDraw(g: Graphic): boolean {
    if (g.type === "image") return this.images.has(g.src);
    // Among people cut out of the shot only: on its own, a layer has none.
    if (g.type === "space") return this.screens.has(g);
    if (g.type === "decor") return this.decors.has(g);
    if (g.type === "cutout") return !!this.films;
    if (g.type === "filter") return !!this.filters;
    return g.type !== "lottie" || this.lotties.has(g);
  }

  /** Frees what is kept for a graphic while it is on screen. */
  release(g: Graphic): void {
    this.cache.forget(g);
    const beside = this.asides.get(g as TitleGraphic);
    if (beside) this.cache.forget(beside);
    this.lotties.get(g as LottieGraphic)?.close();
  }

  /** Draws the graphics of time t, or `only` that one of them. */
  draw(ctx: CanvasRenderingContext2D, t: number, only?: Graphic): void {
    if (!this.active) return;
    for (const g of only ? [only] : this.graphics) {
      const ph = graphicPhase(g, t, this.fps);
      if (!ph) {
        this.release(g);
        continue;
      }
      this.current = g;
      ctx.save();
      // Restored even when a drawing throws: its transform and alpha are not those of the next one.
      try {
        if (this.depth(ctx, g, t)) continue;
        switch (g.type) {
          case "filter":
            this.filter(ctx, g, t);
            break;
          case "cutout":
            this.cutout(ctx, g, t);
            break;
          case "bars": {
            const left = Math.min(1, Math.max(0, keysValue(g.keys, t, this.fps)));
            const bar = ((1 - left) / 2) * this.H;
            ctx.fillStyle = "#000000";
            ctx.fillRect(0, 0, this.W, bar);
            ctx.fillRect(0, this.H - bar, this.W, bar);
            break;
          }
          case "wordmark":
            drawWordmark(ctx, g, t, { W: this.W, H: this.H, font: LETTERINGS.sans });
            break;
          case "label":
            drawLabel(ctx, g, t, { W: this.W, H: this.H, font: lettersOf(g) });
            break;
          case "tracker":
            drawTracker(ctx, g, t, { W: this.W, H: this.H, font: LETTERINGS.sans });
            break;
          case "viewfinder":
            drawViewfinder(ctx, g, { W: this.W, H: this.H });
            break;
          case "counter":
            this.counter(ctx, g, ph);
            break;
          case "pop":
            this.pop(ctx, g, ph);
            break;
          case "slide":
            this.slide(ctx, g, ph);
            break;
          case "arrow":
            this.arrow(ctx, g, ph);
            break;
          case "circle":
            this.circle(ctx, g, ph);
            break;
          case "cta":
            this.cta(ctx, g, ph);
            break;
          case "image":
            this.image(ctx, g, ph);
            break;
          case "versus":
            this.versus(ctx, g, ph);
            break;
          case "title":
            if (g.style === "over") {
              const box = titleOverBox(g, this.hidden);
              const flat = inOwnColours(g, this.theme) && this.onBright(ctx, g, box);
              const set = this.inked(g, flat);
              if (this.theme && this.theme.pace !== "still") {
                const { x, y, w, h } = box;
                hold(ctx, { x: x * this.W, y: y * this.H, w: w * this.W, h: h * this.H }, ph.s / ph.d);
              }
              drawTitleOver(ctx, set, ph.s, 1 - ease("ease-in-cubic", ph.exit), {
                ...this.stageOf(g, flat),
                flat,
              });
            } else this.title(ctx, g, ph);
            break;
          case "motion": {
            const image = g.background ? this.images.get(g.background) : undefined;
            const keepOff =
              g.zone === "full"
                ? this.cache.get(g, "captions", () => this.captions?.band(g.fromFrame, g.toFrame))
                : undefined;
            const flat = g.zone === "over" && this.onBright(ctx, g, g.box);
            const own = inkFor(this.theme ?? MAGAZINE, this.stage.palette, flat);
            const lettering = g.letters?.findLast((l) => l.frame <= t)?.in;
            const set = letteringOf(g);
            const theme = lettering
              ? letteredIn(own, lettering)
              : set
                ? { ...own, display: LETTERINGS[set], tracking: -0.01 }
                : own;
            const { under } = this;
            drawMotion({
              ...this.stageOf(g, flat),
              ctx,
              g,
              t,
              theme,
              keepOff,
              under,
              drift: !lettering,
              flat,
              ...(image && { image }),
            });
            break;
          }
          case "lottie":
            this.lottie(ctx, g, t, ph);
            break;
        }
      } finally {
        ctx.restore();
      }
    }
  }

  /** A ready-made animation, which fades away at the end. */
  private lottie(ctx: CanvasRenderingContext2D, g: LottieGraphic, t: number, ph: GraphicPhase): void {
    const layer = this.lotties.get(g);
    if (!layer) return;
    const { x, y } = this.pixels(g.box);
    ctx.globalAlpha *= 1 - ph.exit;
    try {
      layer.draw(ctx, lottiePicture(g, t, this.fps, layer.file), x, y);
    } catch (e) {
      this.dropLottie(g, e);
    }
  }

  private font(px: number): string {
    return this.theme ? fontCss(this.theme.display, px) : fontCss(POPPINS, px, 1);
  }

  /** Width of a text at a size, in the font it is drawn in. */
  private width(ctx: CanvasRenderingContext2D, text: string, px: number): number {
    if (this.theme) return textWidth(ctx, text, this.theme.display, px, this.theme.tracking);
    ctx.font = this.font(px);
    return ctx.measureText(text).width;
  }

  /** Bare text in the current fill, centred on (x, y); `dip` (px) sets Poppins right in its button. */
  private label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, px: number, dip: number) {
    if (this.theme) {
      const { display: font, tracking } = this.theme;
      const baseline = y + capHeight(ctx, font, px) / 2;
      const fill = ctx.fillStyle as string;
      drawText(ctx, text, x - this.width(ctx, text, px) / 2, baseline, { font, px, tracking, fill });
      return;
    }
    ctx.font = this.font(px);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y + dip);
  }

  /** Font size (px) for `text` at `sizeRel`, shrunk to fit 86 % of the width. */
  private fit(ctx: CanvasRenderingContext2D, text: string, sizeRel: number): number {
    let px = sizeRel * this.H;
    const w = this.width(ctx, text, px);
    if (w > 0.86 * this.W) px *= (0.86 * this.W) / w;
    return px;
  }

  /**
   * Text centred on (x, y) px, scaled and rotated about that point: outlined and shadowed,
   * or over a soft shadow alone in a theme.
   */
  private text(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    px: number,
    fill: string,
    o: { alpha?: number; scale?: number; rotation?: number; width?: number; outline?: boolean } = {},
  ): void {
    const scale = o.scale ?? 1;
    if (scale <= 0.01 || (o.alpha ?? 1) <= 0) return;
    ctx.save();
    ctx.globalAlpha = clamp01(o.alpha ?? 1);
    ctx.translate(x, y);
    ctx.rotate(((o.rotation ?? 0) * Math.PI) / 180);
    ctx.scale(scale, scale);
    if (this.theme) {
      const { display: font, tracking } = this.theme;
      const shadow = o.outline === false ? {} : { shadow: { cache: this.cache, owner: this.current } };
      const style = { font, tracking, fill, ...shadow };
      const baseline = capHeight(ctx, font, px) / 2;
      if (o.width !== undefined) drawLive(ctx, text, -o.width / 2, baseline, { ...style, px });
      else {
        const block = blockAt(ctx, text, font, px, tracking);
        drawBlock(ctx, block, -block.w / 2, baseline - (block.lines[0]?.baseline ?? 0), style);
      }
      ctx.restore();
      return;
    }
    ctx.font = this.font(px);
    // With a fixed width (a counting number), the left edge stays put while digits change.
    ctx.textAlign = o.width === undefined ? "center" : "left";
    const x0 = o.width === undefined ? 0 : -o.width / 2;
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    // Without outline: dark ink on a bright fill, where a black outline would only blur it.
    if (o.outline !== false) {
      ctx.shadowColor = "rgba(0,0,0,0.55)";
      ctx.shadowBlur = px * 0.12;
      ctx.shadowOffsetY = px * 0.06;
      ctx.strokeStyle = "#000000";
      ctx.lineWidth = px * 0.16;
      ctx.strokeText(text, x0, 0);
      ctx.shadowColor = "transparent";
    }
    ctx.fillStyle = fill;
    ctx.fillText(text, x0, 0);
    ctx.restore();
  }

  /** How a text stands at the theme's pace, on its way in and out; undefined in the plain style. */
  private paced(ph: GraphicPhase): { scale: number; alpha: number; dy: number } | undefined {
    if (!this.theme) return undefined;
    const e = entrance(this.theme.pace, ph.s);
    const leave = this.springy ? 1 - 0.3 * ease("ease-in-cubic", ph.exit) : 1;
    return { scale: e.scale * leave, alpha: e.opacity * (1 - ph.exit), dy: e.dy };
  }

  /**
   * Number that pops in, counts up, then lands with a bump, what it counts written under it.
   * It turns to the accent colour as it lands; in a theme it keeps that colour throughout.
   */
  private counter(ctx: CanvasRenderingContext2D, g: Extract<Graphic, { type: "counter" }>, ph: GraphicPhase) {
    const v = counterValue(g, ph);
    const landed = v === g.to;
    const write = (n: number) => `${g.prefix}${formatNumber(n, g.decimals, this.language)}${g.suffix}`;
    const final = write(g.to);
    const place = this.cache.get(g, "place", () => {
      const px = this.fit(ctx, final, g.sizeRel);
      if (!this.theme) return counterAsked(ctx, g, px, this.stage);
      const grow = this.springy ? 1 + COUNTER_BUMP : 1;
      return counterInFrame(ctx, g, final, { px, width: this.width(ctx, final, px), grow }, this.stage);
    });
    const { px } = place;
    const paced = this.paced(ph);
    let scale = paced?.scale ?? 0.3 + 0.7 * ease("ease-out-back", ph.enter);
    if (landed && this.springy) {
      const k = clamp01((ph.s - counterLandS(ph.d)) / 0.25);
      scale *= 1 + COUNTER_BUMP * Math.sin(k * Math.PI);
    }
    if (!paced) scale *= 1 - 0.4 * ease("ease-in-cubic", ph.exit);
    const width = this.width(ctx, final, px);
    const y = place.y + (paced?.dy ?? 0) * px;
    this.text(ctx, write(v), place.x, y, px, this.theme || landed ? g.accent : g.color, {
      scale,
      alpha: paced?.alpha ?? 1 - ph.exit,
      width,
    });
    if (place.label) drawCounterLabel(ctx, g, place.label, ph, place, this.stage);
  }

  /** Word that pops with an overshoot, slightly tilted, and shrinks away. */
  private pop(ctx: CanvasRenderingContext2D, g: Extract<Graphic, { type: "pop" }>, ph: GraphicPhase) {
    const px = this.fit(ctx, g.text, g.sizeRel);
    const paced = this.paced(ph);
    const scale =
      paced?.scale ??
      (0.2 + 0.8 * ease("ease-out-back", ph.enter)) * (1 - 0.3 * ease("ease-in-cubic", ph.exit));
    const rotation = this.springy ? -3 - 6 * (1 - ease("ease-out-cubic", ph.enter)) : 0;
    const y = g.y * this.H + (paced?.dy ?? 0) * px;
    this.text(ctx, g.text, g.x * this.W, y, px, g.color, {
      scale,
      rotation,
      alpha: paced?.alpha ?? 1 - ph.exit,
    });
  }

  /** Text that slides in from an edge with a speed trail, and leaves the same way. */
  private slide(ctx: CanvasRenderingContext2D, g: Extract<Graphic, { type: "slide" }>, ph: GraphicPhase) {
    const px = this.fit(ctx, g.text, g.sizeRel);
    const [sx, sy] = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] }[g.from] as [
      number,
      number,
    ];
    const off = 1 - ease("ease-out-expo", ph.enter) + ease("ease-in-cubic", ph.exit);
    const at = (o: number) => [(g.x + sx * o) * this.W, (g.y + sy * o) * this.H] as const;
    if (off > 0.03)
      for (const [k, ghost] of [0.08, 0.04].entries()) {
        const [gx, gy] = at(off + ghost);
        this.text(ctx, g.text, gx, gy, px, g.color, { alpha: 0.25 / (k + 1) });
      }
    const [x, y] = at(off);
    // Accent bar wiping in under the text.
    const w = this.width(ctx, g.text, px);
    const bar = ease("ease-out-cubic", (ph.s - 0.15) / 0.3) * (1 - ph.exit);
    if (bar > 0) {
      ctx.fillStyle = g.accent;
      ctx.fillRect(x - w / 2, y + px * 0.55, w * bar, px * 0.14);
    }
    this.text(ctx, g.text, x, y, px, g.color);
  }

  /** Curved arrow drawn towards (x, y), its head bobbing to keep the eye on the target. */
  private arrow(ctx: CanvasRenderingContext2D, g: Extract<Graphic, { type: "arrow" }>, ph: GraphicPhase) {
    const L = g.sizeRel * this.H * 2;
    const a = (g.angle * Math.PI) / 180;
    const [dx, dy] = [Math.cos(a), Math.sin(a)];
    const grow = ease("ease-out-cubic", ph.s / 0.4);
    const bob = ph.enter >= 1 ? 0.05 * L * Math.sin(2 * Math.PI * 1.6 * (ph.s - ENTER_S)) : 0;
    const tx = g.x * this.W + dx * (0.12 * L + bob);
    const ty = g.y * this.H + dy * (0.12 * L + bob);
    const sx = tx + dx * L;
    const sy = ty + dy * L;
    // Control point off to one side: a hand-drawn curve rather than a ruler line.
    const cx = (sx + tx) / 2 - dy * 0.25 * L;
    const cy = (sy + ty) / 2 + dx * 0.25 * L;
    const point = (u: number) => [
      (1 - u) ** 2 * sx + 2 * (1 - u) * u * cx + u ** 2 * tx,
      (1 - u) ** 2 * sy + 2 * (1 - u) * u * cy + u ** 2 * ty,
    ];
    const width = L * 0.09;
    ctx.globalAlpha = 1 - ph.exit;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const path = () => {
      ctx.beginPath();
      const n = 24;
      for (let i = 0; i <= n; i++) {
        const [px, py] = point((i / n) * grow) as [number, number];
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      if (grow > 0.7) {
        const [ex, ey] = point(grow) as [number, number];
        const [bx, by] = point(grow - 0.05) as [number, number];
        const h = Math.atan2(ey - by, ex - bx);
        const head = width * 2.6 * clamp01((grow - 0.7) / 0.3);
        for (const side of [-1, 1]) {
          ctx.moveTo(ex, ey);
          ctx.lineTo(ex - head * Math.cos(h + side * 0.55), ey - head * Math.sin(h + side * 0.55));
        }
      }
    };
    path();
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = width * 1.6;
    ctx.stroke();
    path();
    ctx.strokeStyle = g.accent;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  /** Hand-drawn ellipse around (x, y): drawn in one stroke that overshoots its start. */
  private circle(ctx: CanvasRenderingContext2D, g: Extract<Graphic, { type: "circle" }>, ph: GraphicPhase) {
    const ry = g.sizeRel * this.H;
    const rx = ry * g.aspect;
    const draw = ease("ease-in-out-cubic", ph.s / 0.5);
    const turns = 1.08 * draw;
    const a0 = (-100 * Math.PI) / 180;
    const n = Math.max(2, Math.ceil(64 * turns));
    ctx.globalAlpha = 1 - ph.exit;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const path = () => {
      ctx.beginPath();
      for (let i = 0; i <= n; i++) {
        const u = (i / n) * turns;
        const th = a0 + u * 2 * Math.PI;
        const wobble = 1 + 0.035 * Math.sin(3 * th + 1) + 0.04 * u;
        const px = g.x * this.W + rx * wobble * Math.cos(th);
        const py = g.y * this.H + ry * wobble * Math.sin(th);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
    };
    const width = ry * 0.09;
    path();
    ctx.strokeStyle = "rgba(0,0,0,0.6)";
    ctx.lineWidth = width * 1.5;
    ctx.stroke();
    path();
    ctx.strokeStyle = g.accent;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  /** Offset (px) of an image graphic sliding in from / out to its edge. */
  private slideOffset(g: ImageGraphic, ph: GraphicPhase, span: number): [number, number] {
    const inP = 1 - ease("ease-out-expo", ph.enter);
    const outP = ease("ease-in-cubic", ph.exit);
    const dir = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] }[g.enter] as [number, number];
    // Comes in from its edge, leaves by the opposite one.
    return [(dir[0] * inP - dir[0] * outP) * span, (dir[1] * inP - dir[1] * outP) * span];
  }

  /** A picture of what is said: full-frame cutaway or tilted card. */
  private image(ctx: CanvasRenderingContext2D, g: ImageGraphic, ph: GraphicPhase) {
    const img = this.images.get(g.src);
    if (!img) return;
    // Motion trail while it moves fast: earlier positions, fainter.
    const moving = ph.enter < 1 || ph.exit > 0;
    const ghosts = moving ? 4 : 0;
    for (let k = ghosts; k >= 0; k--) {
      const back = (k * 0.018) / Math.max(0.1, ph.d);
      const at: GraphicPhase = {
        ...ph,
        enter: clamp01(ph.enter - (ph.enter < 1 ? back * 3 : 0)),
        exit: clamp01(ph.exit - (ph.exit > 0 ? back * 4 : 0)),
      };
      ctx.save();
      ctx.globalAlpha = k === 0 ? 1 : 0.22 / k;
      if (g.style === "full") this.fullImage(ctx, g, img, at);
      else this.cardImage(ctx, g, img, at);
      ctx.restore();
    }
    if (g.style === "full") this.fullOverlay(ctx, g, ph);
  }

  /** Cover-fit draw of `img` into a box, zoomed by `zoom` around its centre. */
  private cover(
    ctx: CanvasRenderingContext2D,
    img: Image,
    x: number,
    y: number,
    w: number,
    h: number,
    zoom: number,
    panX = 0,
  ) {
    const scale = Math.max(w / img.width, h / img.height) * zoom;
    const sw = w / scale;
    const sh = h / scale;
    const sx = Math.min(img.width - sw, Math.max(0, (img.width - sw) / 2 + panX * (img.width - sw)));
    const sy = (img.height - sh) / 2;
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  }

  private fullImage(ctx: CanvasRenderingContext2D, g: ImageGraphic, img: Image, ph: GraphicPhase) {
    const [dx, dy] = this.slideOffset(g, ph, g.enter === "top" || g.enter === "bottom" ? this.H : this.W);
    // Slow push-in over the whole cutaway, a little pan toward where it came from.
    const zoom = 1.06 + 0.08 * clamp01(ph.s / ph.d);
    const pan = (g.enter === "left" ? -0.15 : 0.15) * (1 - clamp01(ph.s / ph.d));
    this.cover(ctx, img, dx, dy, this.W, this.H, zoom, pan);
  }

  /** Keyword tag and credit over a cutaway, plus a shade at the bottom for the captions. */
  private fullOverlay(ctx: CanvasRenderingContext2D, g: ImageGraphic, ph: GraphicPhase) {
    const [dx, dy] = this.slideOffset(g, ph, g.enter === "top" || g.enter === "bottom" ? this.H : this.W);
    const shade = ctx.createLinearGradient(0, this.H * 0.55, 0, this.H);
    shade.addColorStop(0, "rgba(0,0,0,0)");
    shade.addColorStop(1, "rgba(0,0,0,0.55)");
    ctx.save();
    ctx.translate(dx, dy);
    ctx.fillStyle = shade;
    ctx.fillRect(0, this.H * 0.55, this.W, this.H * 0.45);
    if (g.label) {
      const tagIn = ease("ease-out-back", clamp01((ph.s - 0.12) / 0.3));
      if (tagIn > 0) this.tag(ctx, g, g.label, this.W / 2, this.H * 0.16, tagIn);
    }
    if (g.credit) this.credit(ctx, g.credit, this.W - this.W * 0.03, this.H * 0.03, "right");
    ctx.restore();
  }

  private cardImage(ctx: CanvasRenderingContext2D, g: ImageGraphic, img: Image, ph: GraphicPhase) {
    const aspect = Math.min(1.4, Math.max(0.75, img.width / img.height));
    // The card stays inside the frame around its centre (x, y), with a margin for its border
    // and its tag: placed under the captions, it is smaller rather than off the edge.
    const margin = this.H * 0.035;
    const maxW = Math.min(this.W * 0.76, 2 * Math.min(g.x, 1 - g.x) * this.W - 2 * margin);
    const maxH = Math.min(this.H * 0.42, 2 * Math.min(g.y, 1 - g.y) * this.H - 2 * margin);
    let cw = Math.max(this.W * 0.2, maxW);
    let ch = cw / aspect;
    if (ch > maxH) {
      ch = Math.max(this.H * 0.1, maxH);
      cw = ch * aspect;
    }
    const [dx, dy] = this.slideOffset(g, ph, this.W * 0.7);
    const side = g.enter === "left" ? -1 : 1;
    const pop = 0.6 + 0.4 * ease("ease-out-back", ph.enter);
    const shrink = 1 - 0.15 * ease("ease-in-cubic", ph.exit);
    const bob = Math.sin(ph.s * 2.4) * this.H * 0.005;
    const tilt =
      ((side * (8 * (1 - ease("ease-out-cubic", ph.enter)) + 3) + Math.sin(ph.s * 1.7) * 0.6) * Math.PI) /
      180;
    const border = this.W * 0.014;
    ctx.translate(g.x * this.W + dx, g.y * this.H + dy + bob);
    ctx.rotate(tilt);
    ctx.scale(pop * shrink, pop * shrink);
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = this.W * 0.04;
    ctx.shadowOffsetY = this.W * 0.015;
    ctx.fillStyle = "#FFFFFF";
    roundRect(ctx, -cw / 2 - border, -ch / 2 - border, cw + 2 * border, ch + 2 * border, this.W * 0.025);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.save();
    roundRect(ctx, -cw / 2, -ch / 2, cw, ch, this.W * 0.016);
    ctx.clip();
    this.cover(ctx, img, -cw / 2, -ch / 2, cw, ch, 1 + 0.08 * clamp01(ph.s / ph.d));
    ctx.restore();
    if (g.label) {
      const tagIn = ease("ease-out-back", clamp01((ph.s - 0.15) / 0.3));
      // Under the card, or on its top edge when the card sits in the lower half of the frame.
      const tagY = g.y > 0.5 ? -(ch / 2 + border) : ch / 2 + border;
      if (tagIn > 0) this.tag(ctx, g, g.label, 0, tagY, tagIn);
    }
    if (g.credit)
      this.credit(ctx, g.credit, cw / 2 - border * 0.5, ch / 2 - border * 1.6, "right", cw - border);
  }

  /**
   * « A vs B »: the first half slides in on its word, the second on its own, a
   * « VS » badge pops on the seam; side by side in a wide frame, stacked in a
   * vertical one. With a winner, its half lights up in the accent colour and
   * the other dims and is struck through. Both halves leave by their own edge.
   */
  private versus(ctx: CanvasRenderingContext2D, g: VersusGraphic, ph: GraphicPhase) {
    const { W, H } = this;
    const wide = W >= H;
    const rightS = ph.s - ((g.rightFrame ?? g.fromFrame) - g.fromFrame) / this.fps;
    const verdict = g.winner ? ease("ease-out-cubic", (rightS - VS_VERDICT_S) / 0.3) : 0;
    const out = ease("ease-in-cubic", ph.exit);
    const base = Math.min(W, H) * (wide ? 0.12 : 0.13);
    const halves = [
      { side: "left" as const, text: g.left, src: g.leftSrc, s: ph.s, dir: -1 },
      { side: "right" as const, text: g.right, src: g.rightSrc, s: rightS, dir: 1 },
    ];
    for (const h of halves) {
      if (h.s < 0) continue;
      const inP = ease("ease-out-expo", h.s / VS_IN_S);
      const travel = (1 - inP + out) * h.dir;
      const [pw, ph2] = wide ? [W / 2, H] : [W, H / 2];
      const x0 = wide ? (h.side === "left" ? 0 : W / 2) + travel * pw : 0;
      const y0 = wide ? 0 : (h.side === "left" ? 0 : H / 2) + travel * ph2;
      const won = g.winner === h.side;
      const lost = g.winner !== undefined && !won;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, y0, pw, ph2);
      ctx.clip();
      const img = h.src ? this.images.get(h.src) : undefined;
      ctx.fillStyle = this.stage.palette?.background ?? VS_PANEL;
      ctx.fillRect(x0, y0, pw, ph2);
      if (img) {
        this.cover(ctx, img, x0, y0, pw, ph2, 1.04 + 0.06 * clamp01(ph.s / ph.d));
        ctx.fillStyle = "rgba(0,0,0,0.45)";
        ctx.fillRect(x0, y0, pw, ph2);
      }
      if (won && verdict > 0) {
        ctx.globalAlpha = 0.88 * verdict;
        ctx.fillStyle = g.accent;
        ctx.fillRect(x0, y0, pw, ph2);
        ctx.globalAlpha = 1;
      }
      if (lost && verdict > 0) {
        ctx.fillStyle = `rgba(0,0,0,${(0.4 * verdict).toFixed(3)})`;
        ctx.fillRect(x0, y0, pw, ph2);
      }
      // Label: in the middle of its half; in a vertical frame, clear of the captions (≈ 2/3 down).
      const label = h.text.toUpperCase();
      let px = base;
      const tw = this.width(ctx, label, px);
      // Side by side, the « VS » badge on the seam takes room from each label.
      const room = wide ? Math.min(0.82 * pw, pw - 2.8 * Math.min(W, H) * 0.075) : 0.82 * pw;
      if (tw > room) px *= room / tw;
      const lx = x0 + pw / 2;
      const ly = wide ? H * 0.5 : h.side === "left" ? y0 + ph2 * 0.5 : y0 + ph2 * 0.62;
      const pop = this.springy ? 0.5 + 0.5 * ease("ease-out-back", (h.s - 0.08) / 0.3) : 1;
      const bump = won && this.springy ? 1 + 0.12 * Math.sin(Math.PI * verdict) : 1;
      const lit = won && verdict > 0.5;
      this.text(ctx, label, lx, ly, px, lit ? inkOn(g.accent) : g.color, {
        alpha: (lost ? 1 - 0.45 * verdict : 1) * clamp01((h.s - 0.05) / 0.12),
        scale: pop * bump,
        outline: !lit || inkOn(g.accent) === "#FFFFFF",
      });
      if (lost && verdict > 0) {
        const half = this.width(ctx, label, px) / 2 + px * 0.15;
        ctx.strokeStyle = VS_STRIKE;
        ctx.lineCap = "round";
        ctx.lineWidth = px * 0.13;
        ctx.beginPath();
        ctx.moveTo(lx - half, ly + px * 0.04);
        ctx.lineTo(lx - half + 2 * half * verdict, ly - px * 0.04);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (rightS < 0) return;
    // Seam and badge, with the second half.
    const badgeIn = ease("ease-out-back", (rightS - 0.12) / 0.3);
    if (badgeIn <= 0) return;
    const cx = W / 2;
    const cy = H / 2;
    ctx.save();
    ctx.globalAlpha = 1 - out;
    ctx.fillStyle = g.accent;
    const seam = Math.max(3, Math.min(W, H) * 0.006);
    if (wide) ctx.fillRect(cx - seam / 2, 0, seam, H * badgeIn);
    else ctx.fillRect(0, cy - seam / 2, W * badgeIn, seam);
    const r = Math.min(W, H) * 0.075;
    ctx.translate(cx, cy);
    ctx.rotate((-25 * (1 - badgeIn) * Math.PI) / 180);
    ctx.scale(badgeIn, badgeIn);
    ctx.shadowColor = "rgba(0,0,0,0.5)";
    ctx.shadowBlur = r * 0.4;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.lineWidth = r * 0.1;
    ctx.strokeStyle = "#FFFFFF";
    ctx.stroke();
    ctx.fillStyle = inkOn(g.accent);
    this.label(ctx, "VS", 0, 0, r * 0.8, r * 0.04);
    ctx.restore();
  }

  /** The plain style's panel under a full-frame title: light drifts across it, the accented words behind. */
  private titlePanel(ctx: CanvasRenderingContext2D, g: TitleGraphic, ph: GraphicPhase) {
    const { W, H } = this;
    const bg = ctx.createRadialGradient(0.5 * W, 0.45 * H, 0, 0.5 * W, 0.45 * H, 0.75 * Math.max(W, H));
    bg.addColorStop(0, TITLE_PANEL[0]);
    bg.addColorStop(1, TITLE_PANEL[1]);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    // Slanted light that drifts across: the panel lives while the words come in.
    const drift = (ph.s / ph.d - 0.5) * 0.35 * W;
    ctx.save();
    ctx.translate(0.5 * W + drift, 0.5 * H);
    ctx.rotate((-24 * Math.PI) / 180);
    const reach = Math.hypot(W, H);
    for (const [k, at] of [-0.34, 0.02, 0.3].entries()) {
      const band = (0.1 + 0.05 * k) * W;
      const light = ctx.createLinearGradient(at * W, 0, at * W + band, 0);
      light.addColorStop(0, withAlpha(g.accent, 0));
      light.addColorStop(0.5, withAlpha(g.accent, 0.07));
      light.addColorStop(1, withAlpha(g.accent, 0));
      ctx.fillStyle = light;
      ctx.fillRect(at * W, -reach, band, 2 * reach);
    }
    ctx.restore();
    // The accented words, huge and barely there, sliding behind.
    const key = (g.lines.find((l) => l.accent) ?? g.lines[0])?.words.map((w) => w.text).join(" ") ?? "";
    const ghost = Math.min(W, H) * 0.62;
    ctx.save();
    ctx.font = this.font(ghost);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.lineWidth = Math.max(1, ghost * 0.008);
    ctx.strokeStyle = withAlpha(g.color, 0.09);
    const slide = (g.enter === "left" ? -1 : 1) * (0.5 - ph.s / ph.d) * 0.22 * W;
    const over = Math.max(0, ctx.measureText(key).width - W);
    ctx.strokeText(key, -over * 0.15 - 0.04 * W + slide, 0.5 * H);
    ctx.restore();
  }

  /**
   * Animated typography: stacked lines set to one width, so the short ones are the big
   * ones; each word rises into its line as it is said, the accented ones pop. A quantity
   * counts up, over as many blocks when they can be counted at a glance. "full": on a
   * panel that sweeps in and out over the shot; "side": on a shade over the half of the
   * frame the speaker leaves free. The whole block pushes in slowly: never a still.
   */
  private title(ctx: CanvasRenderingContext2D, g: TitleGraphic, ph: GraphicPhase) {
    const { W, H } = this;
    const wide = W > H;
    const side = g.style === "side" && wide;
    const inP = ease("ease-out-expo", ph.enter);
    const outP = ease("ease-in-cubic", ph.exit);
    const right = g.x >= 0.5;
    if (side) {
      ctx.globalAlpha = inP * (1 - outP);
      const [x0, x1] = right ? [0.38 * W, 0.6 * W] : [0.62 * W, 0.4 * W];
      const shade = ctx.createLinearGradient(x0, 0, x1, 0);
      shade.addColorStop(0, "rgba(11,13,20,0)");
      shade.addColorStop(1, "rgba(11,13,20,0.92)");
      ctx.fillStyle = shade;
      ctx.fillRect(right ? x0 : 0, 0, right ? W - x0 : x0, H);
    } else {
      const [sx, sy] = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] }[g.enter] as [
        number,
        number,
      ];
      const off = 1 - inP - outP;
      const [dx, dy] = [sx * off * W, sy * off * H];
      // A strip of the accent colour leads the panel in, and follows it out.
      const strip = Math.min(W, H) * 0.045;
      const [mx, my] = [Math.abs(sx) * strip, Math.abs(sy) * strip];
      const { theme, under, cache } = this;
      // With a theme, the shot stays there, blurred, as under the other full-frame drawings.
      const lay = theme && under ? ground({ ctx, g, theme, under, cache, W, H }) : undefined;
      ctx.fillStyle = g.accent;
      ctx.beginPath();
      ctx.rect(dx - mx, dy - my, W + 2 * mx, H + 2 * my);
      // Not under what lets it through.
      if (lay) ctx.rect(dx, dy, W, H);
      ctx.fill("evenodd");
      ctx.beginPath();
      ctx.rect(dx, dy, W, H);
      ctx.clip();
      lay?.();
      ctx.translate(dx, dy);
      if (!lay) this.titlePanel(ctx, g, ph);
    }

    // Layout: every line fills the block's width, within what its weight allows.
    // A tall frame carries the platform's buttons on its right: the block stays clear of
    // them at its largest, centred when its lines allow it (as the captions are).
    const grown = TITLE_PUSH[0] + TITLE_PUSH[1];
    const { left: hidL, right: hidR } = this.hidden;
    const blockW = W * (side ? 0.36 : wide ? 0.68 : Math.min(0.84, (1 - hidL - hidR) / grown));
    const blockH = H * (side ? 0.66 : wide ? 0.76 : 0.5);
    const base = Math.min(W, H);
    const lead = 1.12 * (this.theme?.leading ?? 1);
    const rows = g.lines.map((l) => {
      const text = l.words.map((w) => w.text).join(" ");
      const unit = this.width(ctx, text, 100) / 100;
      // A figure alone on its line is the picture: bigger still.
      const figure = l.accent && l.words.length === 1 && /^\d/.test(l.words[0]?.text ?? "");
      const cap = base * (l.accent ? (side ? 0.2 : 0.3) * (figure ? 1.4 : 1) : side ? 0.095 : 0.14);
      const blocks = l.words.find((w) => w.count !== undefined && w.count <= TITLE_BLOCKS);
      const px = Math.min(cap, blockW / Math.max(unit, 0.01));
      let drop = 0;
      if (this.theme && blocks) {
        // The blocks go lower than the line when the figure does (a comma, in most fonts).
        const { display } = this.theme;
        const low = capHeight(ctx, display, px) / 2 + extents(ctx, [text], display, px).down;
        drop = Math.max(0, low + 0.07 * px - (px * lead) / 2);
      }
      return { line: l, px, unit, blocks, drop };
    });
    const lastAccent = g.lines.findLast((l) => l.accent);
    /** The underline of the accent stays off an accented capital on the line below. */
    const air = (r: (typeof rows)[number]) => {
      const below = r.line === lastAccent && !r.blocks ? rows[rows.indexOf(r) + 1] : undefined;
      return below?.line.words.some((w) => /\p{Lu}\p{M}/u.test(w.text.normalize("NFD")))
        ? below.px * 0.16
        : 0;
    };
    const rowH = (r: (typeof rows)[number]) => r.px * (lead + (r.blocks ? 0.3 : 0)) + r.drop + air(r);
    const height = rows.reduce((s, r) => s + rowH(r), 0);
    const fit = Math.min(1, blockH / height);
    const halfW = (Math.max(...rows.map((r) => (r.blocks ? blockW : r.unit * r.px))) * fit * grown) / 2;
    const free = wide ? 0.5 * W : Math.min(Math.max(0.5 * W, hidL * W + halfW), (1 - hidR) * W - halfW);
    const cx = side ? (right ? 0.755 : 0.245) * W : free;
    const cy = side ? g.y * H : 0.5 * H;
    ctx.translate(cx, cy);
    const push = (TITLE_PUSH[0] + TITLE_PUSH[1] * (ph.s / ph.d)) * fit;
    ctx.scale(push, push);
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    const alpha = side ? 1 - outP : 1;
    let y = -height / 2;
    for (const r of rows) {
      const lineH = r.px * lead;
      const mid = y + lineH / 2;
      const w0 = r.unit * r.px;
      const left = side ? -blockW / 2 : -w0 / 2;
      const space = this.width(ctx, " ", r.px) + 2 * (this.theme?.tracking ?? 0) * r.px;
      let x = left;
      let lastS = 0;
      for (const w of r.line.words) {
        const width = this.width(ctx, w.text, r.px);
        const s = ph.s - (w.fromFrame - g.fromFrame) / this.fps;
        lastS = Math.max(lastS, (w.fromFrame - g.fromFrame) / this.fps);
        if (this.theme) {
          const fill = r.line.accent ? (this.stageOf(g).strong ?? g.accent) : g.color;
          const baseline = mid + capHeight(ctx, this.theme.display, r.px) / 2;
          drawWord(ctx, this.stage, g, w, s, { x, baseline, width, px: r.px }, { fill, alpha, shadow: side });
        } else if (s > 0) {
          const p = s / TITLE_WORD_S;
          const label = wordText(w, s, this.language);
          ctx.save();
          ctx.globalAlpha = alpha * clamp01(p * 2.5);
          ctx.fillStyle = r.line.accent ? g.accent : g.color;
          if (side) {
            ctx.shadowColor = "rgba(0,0,0,0.6)";
            ctx.shadowBlur = r.px * 0.15;
          }
          if (r.line.accent) {
            const k = 0.6 + 0.4 * ease("ease-out-back", p);
            ctx.translate(x + width / 2, mid);
            ctx.scale(k, k);
            ctx.textAlign = w.count === undefined ? "center" : "right";
            ctx.fillText(label, w.count === undefined ? 0 : width / 2, 0);
          } else {
            // Rises from under its line, which hides what is still below it.
            ctx.beginPath();
            ctx.rect(x - r.px, y - r.px * 0.25, width + 2 * r.px, lineH + r.px * 0.25);
            ctx.clip();
            ctx.fillText(label, x, mid + (1 - ease("ease-out-expo", p)) * lineH);
          }
          ctx.restore();
        }
        x += width + space;
      }
      if (r.blocks) {
        const bw = Math.max(w0, blockW * 0.8);
        const top = y + lineH + r.drop;
        this.titleBlocks(ctx, g, r.blocks, ph, side ? left : -bw / 2, top, bw, r.px * 0.16, alpha);
      } else if (r.line === lastAccent) {
        // The accent is underlined in one stroke once it has been said.
        const bar = ease("ease-out-cubic", (ph.s - lastS - TITLE_WORD_S * 0.7) / 0.3);
        if (bar > 0) {
          ctx.globalAlpha = alpha;
          ctx.fillStyle = g.accent;
          ctx.fillRect(left, y + lineH * 0.93, w0 * bar, r.px * 0.06);
        }
      }
      y += rowH(r);
    }
  }

  /** « 8.5 »: nine blocks across `width`, filled as the figure climbs, the last one by half. */
  private titleBlocks(
    ctx: CanvasRenderingContext2D,
    g: TitleGraphic,
    w: TitleGraphic["lines"][number]["words"][number],
    ph: GraphicPhase,
    x: number,
    y: number,
    width: number,
    height: number,
    alpha: number,
  ) {
    const count = w.count ?? 0;
    const n = Math.ceil(count);
    const s = ph.s - (w.fromFrame - g.fromFrame) / this.fps;
    if (s <= 0) return;
    const value = count * ease("ease-out-cubic", s / TITLE_COUNT_S);
    const gap = Math.min(height * 0.45, (width / n) * 0.2);
    const bw = (width - gap * (n - 1)) / n;
    ctx.save();
    ctx.globalAlpha = alpha * clamp01(s / 0.15);
    for (let k = 0; k < n; k++) {
      const bx = x + k * (bw + gap);
      ctx.fillStyle = withAlpha(g.color, 0.16);
      roundRect(ctx, bx, y, bw, height, height * 0.25);
      ctx.fill();
      const full = clamp01(value - k);
      if (full <= 0) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(bx, y, bw * full, height);
      ctx.clip();
      ctx.fillStyle = g.accent;
      roundRect(ctx, bx, y, bw, height, height * 0.25);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  /** Keyword in an accent pill, popping in (`p` 0 → 1). */
  private tag(ctx: CanvasRenderingContext2D, g: ImageGraphic, text: string, x: number, y: number, p: number) {
    const px = this.H * 0.034;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(p, p);
    ctx.rotate((-2 * Math.PI) / 180);
    const w = this.width(ctx, text, px) + px * 1.2;
    const h = px * 1.55;
    ctx.shadowColor = "rgba(0,0,0,0.35)";
    ctx.shadowBlur = px * 0.5;
    ctx.fillStyle = g.accent;
    roundRect(ctx, -w / 2, -h / 2, w, h, h / 2);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.fillStyle = inkOn(g.accent);
    this.label(ctx, text, 0, 0, px, px * 0.06);
    ctx.restore();
  }

  /** Author and licence, small, legible on any picture. */
  private credit(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    align: "left" | "right",
    maxWidth = this.W * 0.94,
  ) {
    const px = Math.max(10, this.H * 0.0105);
    ctx.save();
    ctx.font = this.theme ? fontCss(this.theme.accentFont, px) : `500 ${px.toFixed(1)}px sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "top";
    ctx.lineWidth = px * 0.25;
    ctx.strokeStyle = "rgba(0,0,0,0.6)";
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    // Cut with an ellipsis to the room it has (the card's width), not drawn past it.
    let t = text.length > 90 ? `${text.slice(0, 87)}…` : text;
    while (t.length > 8 && ctx.measureText(t).width > maxWidth) t = `${t.slice(0, -2)}…`;
    ctx.strokeText(t, x, y);
    ctx.fillText(t, x, y);
    ctx.restore();
  }

  /** Call-to-action button: pops in, breathes, gets "pressed" once with a ripple. */
  private cta(ctx: CanvasRenderingContext2D, g: Extract<Graphic, { type: "cta" }>, ph: GraphicPhase) {
    const px = this.fit(ctx, g.text, g.sizeRel * 0.7);
    const w = this.width(ctx, g.text, px) + px * 1.6;
    const h = px * 1.7;
    const press = ph.s > 0.9 && ph.s < 1.1 ? Math.sin(((ph.s - 0.9) / 0.2) * Math.PI) : 0;
    const paced = this.paced(ph);
    const breath = this.springy ? 1 + 0.035 * Math.sin(2 * Math.PI * 1.4 * ph.s) : 1;
    const scale =
      (paced?.scale ?? ease("ease-out-back", ph.enter)) *
      breath *
      (1 - 0.08 * press) *
      (paced ? 1 : 1 - 0.3 * ease("ease-in-cubic", ph.exit));
    const x = g.x * this.W;
    const y = g.y * this.H + (paced?.dy ?? 0) * px;
    ctx.globalAlpha = paced?.alpha ?? 1 - ph.exit;
    // Ripple after the press.
    const r = clamp01((ph.s - 1.0) / 0.5);
    if (r > 0 && r < 1) {
      ctx.save();
      ctx.globalAlpha = (1 - r) * 0.7 * (1 - ph.exit);
      ctx.strokeStyle = g.accent;
      ctx.lineWidth = px * 0.12;
      roundRect(
        ctx,
        x - (w / 2) * (1 + 0.3 * r),
        y - (h / 2) * (1 + 0.6 * r),
        w * (1 + 0.3 * r),
        h * (1 + 0.6 * r),
        h,
      );
      ctx.stroke();
      ctx.restore();
    }
    if (scale <= 0.01) return;
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.shadowColor = "rgba(0,0,0,0.5)";
    ctx.shadowBlur = px * 0.3;
    ctx.shadowOffsetY = px * 0.12;
    ctx.fillStyle = g.accent;
    roundRect(ctx, -w / 2, -h / 2, w, h, h / 2);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.fillStyle = inkOn(g.accent);
    this.label(ctx, g.text, 0, 0, px, px * 0.04);
  }
}
