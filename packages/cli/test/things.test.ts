import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type Edl, type Graphic, type PassContext, type StyleProfile, validateEdl } from "@cutkiller/core";
import { checkMotionPlacement } from "@cutkiller/qa";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { talk } from "../../motion/test/speech";
import { type Matte, setInDepth } from "../src/depth";
import { things } from "../src/things";

let short: StyleProfile;
let presets: PresetRegistry;
let dir: string;
beforeAll(async () => {
  [short, presets] = await Promise.all([loadProfile("short"), PresetRegistry.load()]);
});
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "ck-things-"));
  await writeFile(join(dir, "s.mp4"), "");
  vi.spyOn(console, "error").mockImplementation(() => {});
  return () => rm(dir, { recursive: true, force: true });
});

const FACE = { x: 0.35, y: 0.2, w: 0.3, h: 0.22 };
const set = (text: string, o: { face?: typeof FACE; graphics?: Graphic[] } = {}) => {
  const { edl, analysis } = talk(short, {
    said: [[text, 2]],
    seconds: 20,
    face: o.face ?? FACE,
    graphics: o.graphics ?? [],
  });
  const clip = edl.video[0]?.clips[0];
  if (clip) clip.why = { kind: "said", wordIds: text.split(" ").map((_, i) => i) };
  edl.output.theme = "editorial@1";
  edl.output.captions.placement.y = 0.715;
  return { edl, ctx: { analysis, profile: short, presets } satisfies PassContext };
};
const matte: Matte = {
  frames: 90,
  profiles: [0, 45, 89].map((frame) => ({
    frame,
    top: Array.from({ length: 96 }, (_, i) => {
      const x = Math.abs((i + 0.5) / 96 - 0.5);
      return x < 0.15 ? 0.17 : x < 0.35 ? 0.52 : 1;
    }),
  })),
  cover: 0.4,
  coverMin: 0.38,
  doubt: 0.02,
  flicker: 0.001,
};
const run = ({ edl, ctx }: ReturnType<typeof set>) =>
  setInDepth(edl, ctx, join(dir, "edit.edl.json"), async (request) => {
    const { out } = request as { out: string };
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, "matte");
    return matte;
  });
const objects = ({ graphics }: Edl) =>
  graphics.flatMap((g) =>
    g.type === "space" && g.scene.model === "object" ? [{ ...g, scene: g.scene }] : [],
  );
const found = (text: string) => {
  const { edl, ctx } = set(text);
  return things(edl, ctx).map((g) => g.scene.model === "object" && g.scene.object);
};

describe("a thing that is spoken of", () => {
  it.each([
    ["On voit la Terre entière depuis le hublot.", "earth"],
    ["It is a low-Earth orbit all the way.", "earth"],
    ["Ils ont lancé une fusée ce matin même.", "rocket"],
    ["You are losing money every single day.", "coin"],
    ["Tu perds de l'argent tous les jours.", "coin"],
    ["Arrête de perdre du temps avec ça.", "clock"],
    ["Écoute ton cœur avant de choisir.", "heart"],
  ])("%s → %s", (text, object) => expect(found(text)).toEqual([object]));

  it.each([
    "Tout le monde le sait par cœur ici.",
    "Il est tombé par terre trois fois.",
    "At the heart of the matter, many times.",
    "La planète Mars est très loin d'ici.",
    "C'est au cœur de notre métier depuis longtemps.",
  ])("a figure of speech shows nothing: %s", (text) => expect(found(text)).toEqual([]));

  it("stands large behind their head, on its word, once", async () => {
    const { edl, ctx } = set("On voit la Terre entière depuis le hublot de la fusée.");
    const out = await run({ edl, ctx });
    const all = objects(out);
    expect(all).toHaveLength(1);
    const [g] = all;
    if (!g) throw new Error("no object");
    expect(g.scene.object).toBe("earth");
    // Its words are said from 2.5 s on.
    expect(g.fromFrame).toBeGreaterThan(60);
    expect(g.fromFrame).toBeLessThan(105);
    expect(g.scene.box.w).toBeGreaterThan(0.4);
    // As round in the frame as it is in space.
    expect(g.scene.box.w * 1080).toBeCloseTo(g.scene.box.h * 1920, 0);
    expect(validateEdl(out).filter((d) => d.level === "error")).toEqual([]);
    expect(checkMotionPlacement(out, short, ctx.analysis, presets).violations).toEqual([]);
  });

  it("stays out of a close shot, of the place of something else, and on request", async () => {
    const text = "On voit la Terre entière depuis le hublot.";
    expect(objects(await run(set(text, { face: { x: 0.05, y: 0.02, w: 0.9, h: 0.62 } })))).toEqual([]);
    const pop = { id: "p", type: "pop", text: "oui", x: 0.5, y: 0.5, fromFrame: 60, toFrame: 160 };
    expect(
      things(...(Object.values(set(text, { graphics: [pop as never] })) as Parameters<typeof things>)),
    ).toEqual([]);
    const asked = set(text);
    const profile = structuredClone(short);
    profile.graphics.motion.space = false;
    expect(objects(await run({ ...asked, ctx: { ...asked.ctx, profile } }))).toEqual([]);
  });
});
