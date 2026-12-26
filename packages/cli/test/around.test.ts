import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type Edl, type Graphic, type PassContext, type StyleProfile, validateEdl } from "@cutkiller/core";
import { checkMotionPlacement } from "@cutkiller/qa";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { talk } from "../../motion/test/speech";
import { swaps } from "../src/around";
import { type Matte, setInDepth } from "../src/depth";

let short: StyleProfile;
let presets: PresetRegistry;
let dir: string;
beforeAll(async () => {
  [short, presets] = await Promise.all([loadProfile("short"), PresetRegistry.load()]);
});
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "ck-around-"));
  await writeFile(join(dir, "s.mp4"), "");
  vi.spyOn(console, "error").mockImplementation(() => {});
  return () => rm(dir, { recursive: true, force: true });
});

const FACE = { x: 0.35, y: 0.2, w: 0.3, h: 0.22 };
const video = { in: 1, out: 4, durationS: 7, width: 1920, height: 1080 };
type Pictures = NonNullable<PassContext["illustrations"]>;
const PLANE: Pictures = [
  { term: "boeing", file: "a.mp4", video },
  { term: "boeing", file: "b.jpg", credit: "someone" },
  { term: "paris", file: "c.jpg" },
];

/** A shot of 20 s, the film of a plane over it from frame 90 to frame 180. */
const set = (illustrations: Pictures = PLANE, face = FACE) => {
  const { edl, analysis } = talk(short, {
    said: [["Nous avons été choisis pour voler il y a deux ans déjà.", 1]],
    seconds: 20,
    face,
    graphics: [],
  });
  edl.output.theme = "editorial@1";
  edl.output.captions.placement.y = 0.715;
  edl.sources.f1 = {
    path: "a.mp4",
    durationS: 7,
    width: 1920,
    height: 1080,
    hasAudio: false,
    role: "broll",
  } as never;
  edl.video.push({
    id: "footage",
    clips: [
      {
        ...(edl.video[0]?.clips[0] as object),
        id: "footage-001",
        source: "f1",
        in: 1,
        out: 4,
        at: 90,
      } as never,
    ],
  });
  edl.audio.push({
    ...(edl.audio[0] as object),
    id: "sfx",
    role: "sfx",
    clips: [
      { id: "x1", source: "s", in: 0, out: 0.5, at: 88, duck: [], gainDb: 0, syncTo: "cut:footage-001" },
    ],
  } as never);
  return { edl, ctx: { analysis, profile: short, presets, illustrations } satisfies PassContext };
};
/** Head between 0.35 and 0.65, its top at `top`. */
const outline = (top: number): Matte => ({
  frames: 90,
  profiles: [0, 45, 89].map((frame) => ({
    frame,
    top: Array.from({ length: 96 }, (_, i) => {
      const x = Math.abs((i + 0.5) / 96 - 0.5);
      return x < 0.15 ? top : x < 0.35 ? top + 0.35 : 1;
    }),
  })),
  cover: 0.4,
  coverMin: 0.38,
  doubt: 0.02,
  flicker: 0.001,
});
const run = ({ edl, ctx }: ReturnType<typeof set>, matte = outline(0.17)) =>
  setInDepth(edl, ctx, join(dir, "edit.edl.json"), async (request) => {
    const { out } = request as { out: string };
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, "matte");
    return matte;
  });
const around = ({ graphics }: Edl) =>
  graphics.filter((g): g is Extract<Graphic, { type: "space" }> => g.type === "space");

const screens = (g: ReturnType<typeof around>[number] | undefined) =>
  g?.scene.model === "screens" ? g.scene.panels : [];

describe("screens around the person", () => {
  it("take the place of an illustration that has other pictures of the same thing", async () => {
    const { edl, ctx } = set();
    const out = await run({ edl, ctx });
    const [g] = around(out);
    expect([g?.fromFrame, g?.toFrame]).toEqual([90, 180]);
    expect(screens(g).map((p) => [p.src, p.in, p.front])).toEqual([
      ["a.mp4", 1, false],
      ["b.jpg", undefined, true],
    ]);
    expect(screens(g)[1]?.credit).toBe("someone");
    // Its film left the timeline, its sound goes with the screens.
    expect(out.video.map((t) => t.id)).not.toContain("footage");
    expect(out.sources.f1).toBeUndefined();
    expect(out.audio.flatMap((t) => t.clips.map((c) => c.syncTo))).toContain(`graphic:${g?.id}`);
    expect(validateEdl(out).filter((d) => d.level === "error")).toEqual([]);
    expect(checkMotionPlacement(out, short, ctx.analysis, presets).violations).toEqual([]);
  });

  it("tells a screen in front of the face, or of the captions", async () => {
    const { edl, ctx } = set();
    const out = await run({ edl, ctx });
    const [g] = around(out);
    if (!g) throw new Error("no screens");
    const at = (y: number) => {
      const panels = screens(g).map((p) => (p.front ? { ...p, box: { ...p.box, x: 0.3, y } } : p));
      const moved = { ...out, graphics: [{ ...g, scene: { ...g.scene, panels } }] };
      return checkMotionPlacement(moved, short, ctx.analysis, presets).violations[0]?.message;
    };
    expect(at(0.42)).toContain("visage");
    expect(at(0.68)).toContain("sous-titre");
  });

  it("stay out without a second picture, without room, or on request", async () => {
    const alone = set([PLANE[0] as Pictures[number], PLANE[2] as Pictures[number]]);
    expect(swaps(alone.edl, alone.ctx)).toEqual([]);
    const close = set(PLANE, { x: 0.05, y: 0.02, w: 0.9, h: 0.6 });
    const kept = await run(close, outline(0));
    expect(around(kept)).toEqual([]);
    // The illustration is still there, full frame.
    expect(kept.video.map((t) => t.id)).toContain("footage");
    const asked = set();
    const profile = structuredClone(short);
    profile.graphics.motion.space = false;
    expect(around(await run({ ...asked, ctx: { ...asked.ctx, profile } }))).toEqual([]);
  });
});
