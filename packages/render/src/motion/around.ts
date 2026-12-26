/**
 * Things in three dimensions around the person: they step back, what is behind them goes out of
 * focus, and the scene is drawn in two parts, one behind them and one in front.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { resolve } from "node:path";
import type { Graphic } from "@cutkiller/core";
import { confinePath, ffmpegBin, mediaInput } from "@cutkiller/media";
import { type CanvasRenderingContext2D, createCanvas, type Image, loadImage } from "canvas";
import { FrameReader } from "../frames";
import {
  GROW_S,
  type Panel,
  type Screens,
  type Set3D,
  SLIDE_STEP_S,
  type Space,
  settle,
  slideIn,
} from "../space";
import type { Behind, DepthFilms } from "./depth";
import { setting } from "./depth";
import { clamp01, ease } from "./kit";
import type { Stage } from "./title-over";

export type SpaceGraphic = Extract<Graphic, { type: "space" }>;
type Scene = SpaceGraphic["scene"];
type ScreenPanel = Extract<Scene, { model: "screens" }>["panels"][number];

const screensOf = ({ scene }: SpaceGraphic) => (scene.model === "screens" ? scene.panels : []);

/** How far from the person screens stand (of the frame's height): behind, one after the other, and in front. */
const BEHIND_Z = [-0.09, -0.2, -0.14];
const FRONT_Z = 0.12;
/** The first one comes in this long (s) after the person starts to step back. */
const FIRST_S = 0.1;

/** Where the screens of a scene are, in pixels, each with its rank. */
export function panelsOf(g: SpaceGraphic, W: number, H: number): (Panel & { front: boolean })[] {
  return screensOf(g).map(({ box, front }, i) => ({
    box: { x: box.x * W, y: box.y * H, w: box.w * W, h: box.h * H },
    z: (front ? FRONT_Z : (BEHIND_Z[i % BEHIND_Z.length] as number)) * H,
    side: box.x + box.w / 2 < 0.5 ? -1 : 1,
    at: FIRST_S + i * SLIDE_STEP_S,
    front,
  }));
}

/** How fast the quickest of what is in the scene goes at frame `f` (px a frame). */
export function sceneSpeed(g: SpaceGraphic, f: number, W: number, fps: number): number {
  if (g.scene.model === "object") {
    const [a, b] = [f - 0.5, f + 0.5].map((t) => settle(((t - g.fromFrame) / fps - FIRST_S) / GROW_S));
    return (g.scene.box.w * W * Math.abs((b as number) - (a as number))) / 2;
  }
  return Math.max(
    ...panelsOf(g, W, 1).map(({ at }) => {
      const [a, b] = [f - 0.5, f + 0.5].map((t) => slideIn((t - g.fromFrame) / fps - at));
      return 0.95 * W * Math.abs((b as number) - (a as number));
    }),
  );
}

interface Film {
  process: ChildProcess;
  reader: FrameReader;
  read: number;
}

/** What a scene is made of: its thing, or the pictures of its screens, the films read along with the edit. */
export class SceneParts {
  private readonly films = new Map<ScreenPanel, Film>();
  private readonly now = new Map<ScreenPanel, Uint8Array>();
  private scenes: { back?: Screens; front?: Screens } | undefined;
  private thing: Set3D | undefined;

  private constructor(
    private readonly g: SpaceGraphic,
    private readonly stills: ReadonlyMap<ScreenPanel, Image>,
    private readonly baseDir: string,
    private readonly stage: Pick<Stage, "W" | "H" | "fps">,
  ) {}

  /** Reads what does not move; `fail` is told of what cannot be, and its screen is left out. */
  static async open(
    g: SpaceGraphic,
    baseDir: string,
    stage: Pick<Stage, "W" | "H" | "fps">,
    fail: (src: string, e: unknown) => void,
  ): Promise<SceneParts> {
    const stills = new Map<ScreenPanel, Image>();
    for (const p of screensOf(g)) {
      if (p.in !== undefined) continue;
      try {
        stills.set(p, await loadImage(confinePath(resolve(baseDir, p.src))));
      } catch (e) {
        fail(p.src, e);
      }
    }
    return new SceneParts(g, stills, baseDir, stage);
  }

  /** The scenes behind and in front, made once. */
  in(space: Space): { back?: Screens; front?: Screens } {
    if (!this.scenes) {
      const all = panelsOf(this.g, this.stage.W, this.stage.H);
      const [back, front] = [all.filter((p) => !p.front), all.filter((p) => p.front)];
      this.scenes = {
        ...(back.length > 0 && { back: space.screens(back) }),
        ...(front.length > 0 && { front: space.screens(front) }),
      };
    }
    return this.scenes;
  }

  /** Its thing, made once. */
  object(space: Space, scene: Extract<Scene, { model: "object" }>, stage: Stage): Set3D {
    const { W, H } = stage;
    const { x, y, w, h } = scene.box;
    this.thing ??= space.thing(
      scene.object,
      { x: x * W, y: y * H, w: w * W, h: h * H },
      { tint: stage.strong ?? stage.theme.accent, sign: scene.sign, font: stage.theme.display },
    );
    return this.thing;
  }

  /** What each screen shows, those in front or those behind. */
  of(front: boolean): (Uint8Array | undefined)[] {
    return screensOf(this.g)
      .filter((p) => p.front === front)
      .map((p) => this.now.get(p));
  }

  /** Reads the pictures of frame `f`, in time order. */
  async prepare(f: number, finer: number): Promise<void> {
    const { g, stage } = this;
    if (f >= g.toFrame) this.close();
    if (f < g.fromFrame || f >= g.toFrame) return;
    for (const p of screensOf(g)) {
      const w = 2 * Math.round((p.box.w * stage.W * finer) / 2);
      const h = 2 * Math.round((p.box.h * stage.H * finer) / 2);
      const still = this.stills.get(p);
      if (still && !this.now.has(p)) this.now.set(p, filled(still, w, h));
      if (p.in === undefined) continue;
      let film = this.films.get(p);
      if (!film) {
        const path = confinePath(resolve(this.baseDir, p.src));
        const args = ["-v", "error", "-nostdin", "-ss", String(p.in), ...mediaInput(path)];
        const cover = `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}`;
        args.push("-an", "-vf", `fps=${stage.fps},${cover}`, "-pix_fmt", "rgba", "-f", "rawvideo", "-");
        const process = spawn(ffmpegBin(), args, { stdio: ["ignore", "pipe", "ignore"] });
        // It then shows nothing: its screen is left out.
        process.on("error", () => {});
        film = {
          process,
          reader: new FrameReader(process.stdout as NonNullable<ChildProcess["stdout"]>, 4 * w * h),
          read: 0,
        };
        this.films.set(p, film);
      }
      for (; film.read <= f - g.fromFrame; film.read++) {
        // Past its end, its last picture stays.
        const next = await film.reader.next();
        if (next) this.now.set(p, next);
      }
    }
  }

  close(): void {
    for (const { process } of this.films.values()) if (process.exitCode === null) process.kill("SIGTERM");
  }
}

/** A picture that fills this size, as RGBA. */
function filled(image: Image, w: number, h: number): Uint8Array {
  const ctx = createCanvas(w, h).getContext("2d");
  const k = Math.max(w / image.width, h / image.height);
  ctx.quality = "best";
  ctx.drawImage(
    image,
    (w - image.width * k) / 2,
    (h - image.height * k) / 2,
    image.width * k,
    image.height * k,
  );
  return new Uint8Array(ctx.getImageData(0, 0, w, h).data.buffer);
}

/** The person among screens, or in front of a thing. */
export function drawScene(
  ctx: CanvasRenderingContext2D,
  g: SpaceGraphic,
  t: number,
  stage: Stage,
  person: NonNullable<ReturnType<DepthFilms["of"]>>,
  made: Behind,
  cut: boolean,
  raise: number,
  space: Space,
  parts: SceneParts,
): void {
  const { s, drift, leaving, stand } = setting(ctx, g, t, stage, person, made, cut, {
    ...g.stand,
    raise,
    calm: true,
  });
  if (g.scene.model === "object") {
    space.drawThing(ctx, parts.object(space, g.scene, stage), s - FIRST_S, leaving);
    stand();
    return;
  }
  const { back, front } = parts.in(space);
  const turn = ease("ease-in-out", clamp01(drift));
  if (back) space.drawScreens(ctx, back, s, turn, leaving, parts.of(false));
  stand();
  if (front) space.drawScreens(ctx, front, s, turn, leaving, parts.of(true));
}
