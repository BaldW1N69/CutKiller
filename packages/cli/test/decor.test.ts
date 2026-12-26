import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { type Edl, type PassContext, type StyleProfile, validateEdl } from "@cutkiller/core";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { talk } from "../../motion/test/speech";
import { type DecorAsk, DecorAskSchema, gagBox, seenOf, setDecors } from "../src/decor";
import type { Matte } from "../src/depth";
import { findObjects, kindsOf } from "../src/objects3d";

let short: StyleProfile;
let presets: PresetRegistry;
let dir: string;
beforeAll(async () => {
  [short, presets] = await Promise.all([loadProfile("short"), PresetRegistry.load()]);
});
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "ck-decor-"));
  await Promise.all(["s.mp4", "place.mp4", "car.jpg"].map((f) => writeFile(join(dir, f), "")));
  vi.spyOn(console, "error").mockImplementation(() => {});
  return () => rm(dir, { recursive: true, force: true });
});

const FACE = { x: 0.35, y: 0.2, w: 0.3, h: 0.22 };
/** A head between 0.35 and 0.65, shoulders below. */
const person: Matte = {
  frames: 60,
  profiles: [0, 30, 59].map((frame) => ({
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

const scene = (): { edl: Edl; ctx: PassContext } => {
  const { edl, analysis } = talk(short, {
    said: [["Nous avons acheté une voiture rouge il y a deux ans déjà.", 1]],
    seconds: 20,
    face: FACE,
    graphics: [],
  });
  edl.output.theme = "editorial@1";
  return { edl, ctx: { analysis, profile: short, presets } };
};
const ask = (gags: Partial<DecorAsk["gags"][number]>[], o: Partial<DecorAsk> = {}): DecorAsk =>
  DecorAskSchema.parse({ fromWord: 0, toWord: 12, src: "place.mp4", gags, ...o });
const run = (edl: Edl, ctx: PassContext, asks: DecorAsk[]) =>
  setDecors(edl, ctx, join(dir, "edit.edl.json"), asks, async (task) => {
    await mkdir(join(dir, "mattes"), { recursive: true });
    return (task === "matte" ? person : { width: 900, height: 600, cut: false }) as never;
  });

describe("decors", () => {
  it("places what was asked for on its words, beside the face, in a valid edit", async () => {
    const { edl, ctx } = scene();
    const out = await run(edl, ctx, [ask([{ fromWord: 3, src: "car.jpg", side: "left" }])]);
    expect(out.refused).toEqual([]);
    const [gag] = out.placed[0]?.gags ?? [];
    expect(gag?.box.x).toBeLessThan(FACE.x);
    expect(gag?.says).toMatch(/voiture/);
    expect(validateEdl(out.edl).filter((i) => i.level === "error")).toEqual([]);
  });

  it("replaces those of the call before, and an empty list removes them", async () => {
    const { edl, ctx } = scene();
    const first = await run(edl, ctx, [ask([])]);
    const again = await run(first.edl, ctx, [ask([])]);
    expect(again.edl.graphics.filter((g) => g.type === "decor")).toHaveLength(1);
    expect((await run(again.edl, ctx, [])).edl.graphics.filter((g) => g.type === "decor")).toEqual([]);
  });

  it("refuses with a reason what has nothing to show, or no time", async () => {
    const { edl, ctx } = scene();
    const out = await run(edl, ctx, [
      ask([
        { fromWord: 2, as: "words", side: "left" },
        { fromWord: 3, toWord: 4, src: "car.jpg", side: "right" },
      ]),
    ]);
    expect(out.placed[0]?.gags).toEqual([]);
    expect(out.refused).toHaveLength(2);
    expect((await run(edl, ctx, [ask([], { src: "none.mp4" })])).refused[0]).toMatch(/none\.mp4/);
  });

  it("never sets a gag in front of the face", () => {
    const { edl, ctx } = scene();
    const at = { side: "right", front: true, size: "large", fromFrame: 30, toFrame: 120 } as const;
    const box = gagBox(edl, ctx, at, 1, [Array.from({ length: 48 }, () => 0.5)]);
    if (typeof box === "string") throw new Error(box);
    const over =
      Math.min(box.x + box.w, FACE.x + FACE.w) > Math.max(box.x, FACE.x) &&
      Math.min(box.y + box.h, FACE.y + FACE.h) > Math.max(box.y, FACE.y);
    expect(over).toBe(false);
  });

  it("measures what the person hides", () => {
    const half = Array.from({ length: 48 }, (_, i) => (i < 24 ? 0 : 1));
    expect(seenOf({ x: 0.25, y: 0.2, w: 0.5, h: 0.5 }, [half])).toBeCloseTo(0.5, 5);
  });
});

describe("free 3D objects", () => {
  it("knows a kind by its name, in the plural too", () => {
    const kinds = ["car_(automobile)", "cart", "piggy_bank", "telephone"];
    expect(kindsOf("cars", kinds)).toEqual(["car_(automobile)"]);
    expect(kindsOf("piggy bank", kinds)[0]).toBe("piggy_bank");
    expect(kindsOf("volcano", kinds)).toEqual([]);
  });

  it("offers only those anyone may use, the best liked first, with their credit", async () => {
    const about = (slug: string, likeCount: number) => ({
      name: `Car ${likeCount}`,
      likeCount,
      license: { slug },
      user: { displayName: "Ann" },
    });
    const models: Record<string, unknown> = { a: about("by", 3), b: about("by-nc", 99), c: about("cc0", 7) };
    const fetchImpl = (async (url: string | URL) => {
      const u = String(url);
      const body = u.endsWith(".gz")
        ? gzipSync(JSON.stringify({ car: Object.keys(models) }))
        : JSON.stringify(models[u.split("/").at(-1) ?? ""]);
      return new Response(body);
    }) as typeof fetch;
    const { found } = await findObjects("car", { fetchImpl, cache: join(dir, "cache") });
    expect(found.map((o) => [o.id, o.licence])).toEqual([
      ["c", "CC0"],
      ["a", "CC BY 4.0"],
    ]);
    expect(found[1]?.credit).toMatch(/« Car 3 », Ann, CC BY 4\.0/);
  });
});
