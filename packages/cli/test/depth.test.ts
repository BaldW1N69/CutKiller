import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  type Edl,
  type Graphic,
  type In3d,
  type PassContext,
  type StyleProfile,
  validateEdl,
} from "@cutkiller/core";
import { checkMotionPlacement } from "@cutkiller/qa";
import { loadProfile, PresetRegistry, themeOf } from "@cutkiller/style";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type Talk, talk } from "../../motion/test/speech";
import { asidePlace, depthPlace, type Matte, setInDepth, spaceBudget, toCut } from "../src/depth";

let short: StyleProfile;
let presets: PresetRegistry;
let dir: string;
beforeAll(async () => {
  [short, presets] = await Promise.all([loadProfile("short"), PresetRegistry.load()]);
});
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "ck-depth-"));
  await writeFile(join(dir, "s.mp4"), "");
  vi.spyOn(console, "error").mockImplementation(() => {});
  return () => rm(dir, { recursive: true, force: true });
});

const FACE = { x: 0.35, y: 0.2, w: 0.3, h: 0.22 };
const title = (id: string, fromFrame: number, toFrame: number, text = "Selected"): Graphic =>
  ({
    id,
    type: "motion",
    fromFrame,
    toFrame,
    zone: "full",
    origin: "claude",
    box: { x: 0.05, y: 0.1, w: 0.8, h: 0.6 },
    cues: [fromFrame + 2, fromFrame + 12],
    hides: [],
    content: {
      model: "headline",
      lines: [
        { text, voice: "accent" },
        { text: "to fly", voice: "display" },
      ],
    },
  }) as never;

/** A head between 0.35 and 0.65, its top at `top`, shoulders below. */
const outline = (top: number, cut: Partial<Matte> = {}): Matte => ({
  frames: 60,
  profiles: [0, 30, 59].map((frame) => ({
    frame,
    top: Array.from({ length: 96 }, (_, i) => {
      const x = (i + 0.5) / 96;
      return Math.abs(x - 0.5) < 0.15 ? top : Math.abs(x - 0.5) < 0.35 ? top + 0.35 : 1;
    }),
  })),
  cover: 0.4,
  coverMin: 0.38,
  doubt: 0.02,
  flicker: 0.001,
  ...cut,
});

const set = (graphics: Graphic[], o: Partial<Talk> = {}) => {
  const { edl, analysis } = talk(short, {
    said: [["Nous avons été choisis pour voler il y a deux ans déjà.", 1]],
    seconds: 20,
    face: FACE,
    graphics: [],
    ...o,
  });
  edl.output.theme = "editorial@1";
  edl.output.captions.placement.y = 0.715;
  edl.graphics = graphics;
  return { edl, ctx: { analysis, profile: short, presets } satisfies PassContext };
};
const run = async (
  { edl, ctx }: { edl: Edl; ctx: PassContext },
  matte: Matte = outline(0.17),
  in3d?: ReadonlyMap<string, In3d>,
) => {
  const asked: { out: string; spans: { start: number; frames: number }[] }[] = [];
  const cut = async (request: unknown) => {
    const r = request as (typeof asked)[number];
    asked.push(r);
    await mkdir(dirname(r.out), { recursive: true });
    await writeFile(r.out, "matte");
    return matte;
  };
  const out = await setInDepth(edl, ctx, join(dir, "edit.edl.json"), cut, in3d);
  return { out, asked };
};
const deep = (edl: Edl) =>
  edl.graphics.filter((g) => (g.type === "motion" || g.type === "title") && g.depth).map((g) => g.id);

const withoutSpace = (): StyleProfile => {
  const profile = structuredClone(short);
  profile.graphics.motion.space = false;
  return profile;
};

describe("strong moments in 3D", () => {
  const at = [60, 150, 240, 330, 420, 510, 600].map((f, i) => title(`claude-${i}`, f, f + 60));
  const spaces = ({ graphics }: Edl) =>
    graphics.flatMap((g) => (g.type === "motion" && g.depth ? [g.depth.space] : []));

  it("are one or two in a short, one a minute past the first", () => {
    expect([15, 30, 45, 60, 119, 600].map(spaceBudget)).toEqual([1, 1, 2, 2, 2, 11]);
  });

  it("go to thick letters first, then to a view that moves, clear of the face and the captions", async () => {
    const { edl, ctx } = set(at, { seconds: 45 });
    const { out } = await run({ edl, ctx });
    expect(spaces(out)).toEqual(["volume", "camera", undefined]);
    expect(checkMotionPlacement(out, short, ctx.analysis, presets).violations).toEqual([]);
    expect(validateEdl(out).filter((d) => d.level === "error")).toEqual([]);
  });

  it("go to the titles they are asked for, before any other, still one or two", async () => {
    const wish = new Map<string, In3d>([
      ["claude-0", "none"],
      ["claude-5", "camera"],
    ]);
    const { out } = await run(set(at, { seconds: 45 }), outline(0.17), wish);
    const of = (id: string) => {
      const g = out.graphics.find((x) => x.id === id);
      return g?.type === "motion" ? g.depth?.space : undefined;
    };
    expect(of("claude-5")).toBe("camera");
    expect(of("claude-0")).toBeUndefined();
    expect(spaces(out).filter(Boolean)).toHaveLength(2);
    const three = new Map<string, In3d>(["claude-1", "claude-3", "claude-5"].map((id) => [id, "volume"]));
    expect(spaces((await run(set(at, { seconds: 45 }), outline(0.17), three)).out)).toEqual([
      "volume",
      "volume",
      undefined,
    ]);
  });

  it("one asked for later takes the place of one the tool chose, and the count holds", async () => {
    const { edl, ctx } = set(
      at.map((g, i) => ({ ...g, id: `auto-${i}` })),
      { seconds: 45 },
    );
    const { out } = await run({ edl, ctx });
    expect(spaces(out)).toEqual(["volume", "camera", undefined]);
    const late = { ...title("claude-9", 700, 760) };
    const again = { ...out, graphics: [...out.graphics, late] };
    const wish = new Map<string, In3d>([["claude-9", "volume"]]);
    const after = (await run({ edl: again, ctx }, outline(0.17), wish)).out;
    expect(spaces(after)).toEqual([undefined, "camera", undefined, "volume"]);
    // Nothing asked for: nothing more in 3D than there was.
    expect(spaces((await run({ edl: again, ctx })).out).filter(Boolean)).toHaveLength(2);
  });

  it("are left out on request, and in a still theme", async () => {
    const asked = set(at, { seconds: 45 });
    asked.ctx.profile = withoutSpace();
    expect(spaces((await run(asked)).out)).toEqual([undefined, undefined, undefined]);
    const still = set(at, { seconds: 45 });
    still.edl.output.theme = "cinema@1";
    expect(spaces((await run(still)).out)).toEqual([undefined, undefined, undefined]);
  });
});

describe("titles set in depth", () => {
  it("places the words around the head: never on the face, nor on the captions, a quarter hidden at most", async () => {
    const { edl, ctx } = set([title("claude-1", 60, 130)]);
    const { out, asked } = await run({ edl, ctx });
    expect(deep(out)).toEqual(["claude-1"]);
    expect(asked[0]?.spans).toEqual([expect.objectContaining({ start: 2, frames: 70 })]);
    const check = checkMotionPlacement(out, short, ctx.analysis, presets);
    expect(check.violations).toEqual([]);
    expect(validateEdl(out).filter((d) => d.level === "error")).toEqual([]);
    const g = out.graphics[0] as Extract<Graphic, { type: "motion" }>;
    expect(g.depth?.scale).toBeGreaterThanOrEqual(0.72);
    expect((g.depth?.hero.y ?? 0) + (g.depth?.hero.h ?? 0)).toBeLessThan(g.depth?.tail?.y ?? 0);
  });

  it("tells a title in front of the face, or on a caption", async () => {
    const { edl, ctx } = set([title("claude-1", 60, 130)]);
    const { out } = await run({ edl, ctx });
    const g = out.graphics[0] as Extract<Graphic, { type: "motion" }>;
    const at = (y: number) => {
      const depth = { ...(g.depth as NonNullable<typeof g.depth>) };
      if (depth.tail) depth.tail = { ...depth.tail, y };
      return checkMotionPlacement({ ...out, graphics: [{ ...g, depth }] }, short, ctx.analysis, presets);
    };
    expect(at(0.3).violations[0]?.message).toContain("visage");
    expect(at(0.7).violations[0]?.message).toContain("sous-titre");
  });

  it("cuts the person out once: planned again, the matte beside the edit serves", async () => {
    const first = await run(set([title("claude-1", 60, 130)]));
    const again = await run(set([title("claude-1", 60, 130)]));
    expect([first.asked.length, again.asked.length]).toEqual([1, 0]);
    expect(again.out).toEqual(first.out);
    const [name] = first.asked.map((a) => a.out);
    expect(JSON.parse(await readFile(`${name}.json`, "utf8")).cover).toBe(0.4);
  });

  it("keeps it for one title in three, never two in a row", async () => {
    const at = [60, 150, 240, 330, 420].map((f, i) => title(`claude-${i}`, f, f + 60));
    const { out } = await run(set(at));
    expect(deep(out)).toEqual(["claude-0", "claude-2"]);
    // The others stand beside the person rather than in place of the shot, never in the same way twice in a row.
    const others = out.graphics.flatMap((g) => (g.type === "motion" && g.aside ? [g.aside.enter] : []));
    expect(others).toEqual(["rise", "depth", "side"]);
  });

  it("lets one title in two at most come out of a line drawn by hand, in a theme that draws", async () => {
    const at = [60, 150, 240, 330].map((f, i) => title(`claude-${i}`, f, f + 60));
    const entered = ({ graphics }: Edl) =>
      graphics.flatMap((g) => (g.type === "motion" ? [(g.depth ?? g.aside)?.enter] : []));
    const flat = set(at);
    flat.ctx.profile = withoutSpace();
    expect(entered((await run(flat)).out)).toEqual(["stroke", "rise", "stroke", "depth"]);
    const plain = set(at);
    plain.edl.output.theme = "classic@1";
    expect(entered((await run(plain)).out)).not.toContain("stroke");
  });

  it("holds the framing of the person under it: the zoom of a jump cut would throw them over the words", async () => {
    const shot = (id: string, at: number, out: number, scale: number) => ({
      ...{ id, source: "s", in: at / 30, out: out / 30, at },
      transform: { scale, x: 0, y: 0 },
    });
    const clips = [
      shot("a", 0, 90, 1.08),
      shot("b", 90, 110, 1),
      shot("c", 110, 200, 1.12),
      shot("d", 200, 540, 1),
    ];
    const scales = (edl: Edl) => edl.video[0]?.clips.map((c) => c.transform.scale);
    const { out } = await run(set([title("claude-1", 60, 130)], { clips }));
    expect(deep(out)).toEqual(["claude-1"]);
    expect(scales(out)).toEqual([1.08, 1.08, 1.08, 1]);
    // The title stays flat: so does the shot.
    await rm(join(dir, "mattes"), { recursive: true });
    const flat = await run(set([title("claude-1", 60, 130)], { clips }), outline(0.17, { doubt: 0.3 }));
    expect(scales(flat.out)).toEqual([1.08, 1, 1.12, 1]);
  });

  it("ends a title on the cut that comes about there", async () => {
    const clips = [
      { id: "a", source: "s", in: 0, out: 4.2, at: 0 },
      { id: "b", source: "s", in: 6, out: 18, at: 126 },
    ];
    const { out } = await run(set([title("claude-1", 60, 122)], { clips }));
    expect(out.graphics[0]?.toFrame).toBe(126);
  });

  it("leaves the title as it was when the outline is in doubt, the person missing, or the worker fails", async () => {
    const one = () => set([title("claude-1", 60, 130)]);
    const before = one().edl;
    expect((await run(one(), outline(0.17, { doubt: 0.3 }))).out).toEqual(before);
    await rm(join(dir, "mattes"), { recursive: true });
    expect((await run(one(), outline(0.17, { flicker: 0.05 }))).out).toEqual(before);
    const nobody = await run(set([title("claude-1", 60, 130)], { face: "none" }));
    expect([nobody.asked.length, deep(nobody.out)]).toEqual([0, []]);
    await rm(join(dir, "mattes"), { recursive: true });
    const { edl, ctx } = one();
    const failed = await setInDepth(edl, ctx, join(dir, "edit.edl.json"), async () => {
      throw new Error("no model");
    });
    expect(failed).toEqual(before);
  });

  it("does nothing without a theme or without animations; words too long to stand behind go beside", async () => {
    const bare = set([title("claude-1", 60, 130)]);
    bare.edl.output.theme = undefined;
    expect((await run(bare)).asked).toEqual([]);
    const { edl, ctx } = set([title("claude-1", 60, 130)]);
    expect((await run({ edl, ctx: { ...ctx, noMotion: true } })).out).toEqual(edl);
    const { out } = await run(set([title("claude-1", 60, 130, "Internationalement")]));
    expect(out.graphics[0]).toMatchObject({ aside: { enter: "rise" } });
    expect(deep(out)).toEqual([]);
  });

  it("never loses a letter behind a head that comes nearer", () => {
    const { edl, ctx } = set([title("claude-1", 60, 130)]);
    const g = edl.graphics[0] as Extract<Graphic, { type: "motion" }>;
    const place = (camera: boolean) => {
      const at = depthPlace(edl, ctx, g, themeOf(presets, "editorial@1"), outline(0.17), camera);
      if (typeof at === "string") throw new Error(at);
      // The top of the head at the end, against the foot of the letters.
      const head = 1 + (0.17 - 1) * at.scale * (camera ? 1.1 : 1.03) + at.shift;
      return (at.hero.y + at.hero.h - head) / at.hero.h;
    };
    expect(place(false)).toBeGreaterThan(0);
    expect(place(true)).toBeGreaterThan(0);
    expect(place(true)).toBeLessThan(0.35);
  });

  it("says why there is no room", () => {
    const { edl, ctx } = set([title("claude-1", 60, 130)], { face: { x: 0.1, y: 0.05, w: 0.8, h: 0.75 } });
    const g = edl.graphics[0] as Extract<Graphic, { type: "motion" }>;
    const theme = themeOf(presets, "editorial@1");
    expect(depthPlace(edl, ctx, g, theme, outline(0.02))).toMatch(/pas de place/);
  });
});

describe("drawings set in the shot", () => {
  const list = (o: object = {}): Graphic =>
    ({
      ...title("claude-1", 60, 150),
      content: { model: "checklist", title: "Leur force", items: ["La vitesse", "Les idées"] },
      ...o,
    }) as never;

  it("stands over the head in a tall frame: clear of the face, the captions and the interface", async () => {
    const { edl, ctx } = set([list()]);
    const { out } = await run({ edl, ctx });
    const g = out.graphics[0] as Extract<Graphic, { type: "motion" }>;
    const { box, scale, shift, x } = g.aside as NonNullable<typeof g.aside>;
    expect(x).toBe(0);
    // Its head, once they have stepped back, is under the list.
    expect(box.y + box.h).toBeLessThan(1 + (0.17 - 1) * scale + shift);
    expect(checkMotionPlacement(out, short, ctx.analysis, presets).violations).toEqual([]);
    expect(validateEdl(out).filter((d) => d.level === "error")).toEqual([]);
    const low = { ...g, aside: { ...g.aside, box: { ...box, y: 0.4 } } } as Graphic;
    const check = checkMotionPlacement({ ...out, graphics: [low] }, short, ctx.analysis, presets);
    expect(check.violations[0]?.message).toContain("visage");
  });

  it("leaves the shot to a face too close for a title nobody asked for, its sound with it", async () => {
    const close = (id: string) => {
      const said = { text: "PLUS HAUT", fromFrame: 62 };
      const lines = [{ words: [said], accent: true }];
      const s = set([{ id, type: "title", style: "full", fromFrame: 60, toFrame: 130, lines } as never], {
        face: { x: 0.1, y: 0.05, w: 0.8, h: 0.75 },
      });
      const sound = { asset: "air-short@1.0.0", in: 0, out: 0.3, at: 58, gainDb: -8, duck: [] };
      const clips = [
        { ...sound, id: "fx1", syncTo: `graphic:${id}` },
        { ...sound, id: "fx2", syncTo: "cut:c1" },
      ];
      s.edl.audio = [...s.edl.audio, { id: "sfx1", clips }] as never;
      return s;
    };
    // They fill the frame, from one side to the other.
    const full = outline(0, { profiles: [{ frame: 0, top: Array(96).fill(0) }] });
    const { out } = await run(close("auto-title-001"), full);
    expect(out.graphics).toEqual([]);
    expect(out.audio.at(-1)?.clips.map((c) => c.id)).toEqual(["fx2"]);
    const chosen = close("claude-1");
    expect((await run(chosen, full)).out).toEqual(chosen.edl);
  });

  it("stands over a very close face, whose picture shrinks to a window on more of the rush", async () => {
    const near = { x: 0.36, y: 0.18, w: 0.28, h: 0.66 };
    const words = ["NOUS", "AVONS", "ÉTÉ", "CHOISIS"].map((text, i) => ({
      text,
      fromFrame: 30 + Math.round(7.5 * i),
    }));
    const lines = [
      { words: words.slice(0, 3), accent: false },
      { words: words.slice(3), accent: true },
    ];
    const g = { id: "auto-title-001", type: "title", style: "full", fromFrame: 24, toFrame: 94, lines };
    const s = set([g] as never, { face: near });
    // A wide rush, whose captions are written in small letters.
    Object.assign(s.edl.sources.s as object, { width: 1920, height: 1080 });
    Object.assign(s.ctx.analysis.subjects?.s as object, { width: 1920, height: 1080 });
    for (const c of s.edl.captions) for (const w of c.words) w.text = w.text.toLowerCase();
    // Hair near the top of the rush, a shoulder cut off by its edge.
    const top = Array.from({ length: 96 }, (_, i) => (i > 30 && i < 66 ? 0.06 : i > 50 ? 0.7 : 1));
    const { out } = await run(s, outline(0, { profiles: [{ frame: 0, top }] }));
    const [made] = out.graphics;
    if (made?.type !== "title" || !made.aside?.window) throw new Error("no window");
    const { box, view } = made.aside.window;
    // More of the rush than the frame shows, undistorted.
    expect(view.w).toBeGreaterThan((9 / 16) * (9 / 16));
    expect((view.w * 16) / (view.h * 9)).toBeCloseTo((box.w * 9) / (box.h * 16), 5);
    // The title over the picture; the whole face, its mouth over the interface.
    expect(made.aside.box.y + made.aside.box.h).toBeLessThan(box.y);
    expect(near.y).toBeGreaterThan(view.y);
    expect(box.y + ((near.y + 0.86 * near.h - view.y) / view.h) * box.h).toBeLessThan(0.75);
    expect(checkMotionPlacement(out, short, s.ctx.analysis, presets).violations).toEqual([]);
    expect(validateEdl(out).filter((d) => d.level === "error")).toEqual([]);
    // Written as it is said, not shouted.
    expect(made.lines.flatMap((l) => l.words.map((w) => w.text))).toEqual([
      "Nous",
      "avons",
      "été",
      "choisis",
    ]);
  });

  it("stands in a shot raised to clear its captions", async () => {
    const clips = [{ id: "a", source: "s", in: 0, out: 18, at: 0, raise: 0.1 }];
    const { out } = await run(set([title("claude-1", 60, 130)], { clips }), outline(0.25));
    const g = out.graphics[0] as Extract<Graphic, { type: "motion" }>;
    expect(g.depth ?? g.aside).toBeDefined();
  });

  it("stands beside a person who steps aside in a wide frame", () => {
    const { edl, ctx } = set([list()]);
    Object.assign(edl.output, { width: 1920, height: 1080 });
    Object.assign(edl.sources.s as object, { width: 1920, height: 1080 });
    const at = asidePlace(edl, { ...ctx }, edl.graphics[0] as never, outline(0.17));
    if (typeof at === "string") throw new Error(at);
    expect(Math.abs(at.x)).toBeGreaterThan(0.1);
    const shoulder = at.x > 0 ? 0.5 - 0.35 * at.scale + at.x : 0.5 + 0.35 * at.scale + at.x;
    if (at.x > 0) expect(at.box.x + at.box.w).toBeLessThan(shoulder);
    else expect(at.box.x).toBeGreaterThan(shoulder);
    // Cut by the frame on one side, they never move away from it: the cut would show.
    const cut = outline(0.17);
    for (const p of cut.profiles) for (let i = 0; i < 48; i++) p.top[i] = 0.4;
    const moved = asidePlace(edl, ctx, edl.graphics[0] as never, cut);
    if (typeof moved !== "string") expect(moved.x).toBeLessThanOrEqual(0);
  });

  it("leaves before a transition, the way its pictures go", () => {
    const clips = [
      { id: "a", source: "s", in: 0, out: 5, at: 0 },
      { id: "b", source: "s", in: 6, out: 18, at: 150 },
    ];
    const { edl } = set([list()], { clips });
    edl.transitions = [{ id: "t", atFrame: 150, preset: "whip-pan@1.0.0", durationFrames: 9 }];
    const g = edl.graphics[0] as never;
    expect(toCut(edl, g, presets)).toMatchObject({ toFrame: 146, leave: "left" });
    edl.transitions = [];
    expect(toCut(edl, g, presets)).toEqual(g);
  });

  it("stays as it was when the face takes the whole frame", async () => {
    const tight = set([list()], { face: { x: 0.1, y: 0.05, w: 0.8, h: 0.75 } });
    const { out } = await run(tight, outline(0.02));
    expect(out).toEqual(tight.edl);
  });
});
