import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Edl, type StyleProfile, validateEdl } from "@cutkiller/core";
import { ffmpeg, probeSource } from "@cutkiller/media";
import { glUnavailableReason } from "@cutkiller/render";
import { loadProfile } from "@cutkiller/style";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { talk } from "../../motion/test/speech";
import { filterFile, readFilterAsks, setFilters } from "../src/filter";

let short: StyleProfile;
let dir: string;
beforeAll(async () => {
  short = await loadProfile("short");
});
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "ck-filter-"));
  await writeFile(join(dir, "s.mp4"), "");
  vi.spyOn(console, "error").mockImplementation(() => {});
  return () => rm(dir, { recursive: true, force: true });
});

const person = { frames: 60, profiles: [], cover: 0.4, coverMin: 0.38, doubt: 0.02, flicker: 0.001 };
const edit = (): Edl => {
  const { edl } = talk(short, {
    said: [["Nous avons acheté une voiture rouge il y a deux ans déjà.", 1]],
    seconds: 20,
    face: { x: 0.35, y: 0.2, w: 0.3, h: 0.22 },
    graphics: [],
  });
  return edl;
};
const run = (edl: Edl, asks: string[], matte: object = person) =>
  setFilters(edl, join(dir, "edit.edl.json"), readFilterAsks(asks), async () => {
    await mkdir(join(dir, "mattes"), { recursive: true });
    return matte as never;
  });

describe("demande d'un filtre", () => {
  it("se lit d'un trait", () => {
    expect(readFilterAsks(["comic:person@2.3-4.1", "neon", "vhs@5-%60", "duotone=#101040,#FFCC55"])).toEqual([
      { filter: "comic", on: "person", fromS: 2.3, toS: 4.1, amount: 1 },
      { filter: "neon", on: "all", amount: 1 },
      { filter: "vhs", on: "all", fromS: 5, amount: 0.6 },
      { filter: "duotone", on: "all", amount: 1, colours: ["#101040", "#FFCC55"] },
    ]);
  });
  it("dit les filtres qui existent quand elle est mal écrite", () => {
    expect(() => readFilterAsks(["cartoon"])).toThrow(/comic.*silhouette/);
    expect(() => readFilterAsks(["comic:face"])).toThrow(/comic:person@/);
  });
});

describe("filtres d'un montage", () => {
  it("se posent aux secondes demandées, avec la personne quand il la faut", async () => {
    const { edl, placed, refused } = await run(edit(), ["comic@1-2", "outline@2-3.5"]);
    expect(refused).toEqual([]);
    const { fps } = edl.output;
    expect(placed.map((g) => [g.filter, g.fromFrame, g.toFrame, !!g.stand])).toEqual([
      ["comic", fps, 2 * fps, false],
      ["outline", 2 * fps, Math.round(3.5 * fps), true],
    ]);
    expect(validateEdl(edl).filter((d) => d.level === "error")).toEqual([]);
  });

  it("remplacent ceux de la fois d'avant ; une liste vide les retire", async () => {
    const first = await run(edit(), ["comic@1-2"]);
    const second = await run(first.edl, ["neon@3-4"]);
    expect(second.edl.graphics.map((g) => g.type === "filter" && g.filter)).toEqual(["neon"]);
    expect((await run(second.edl, [])).edl.graphics).toEqual([]);
  });

  it("refusent ce qui se chevauche, dépasse, ou n'a personne à détourer", async () => {
    const { placed, refused } = await run(edit(), ["comic@1-3", "neon@2-4", "vhs@500-501"]);
    expect(placed).toHaveLength(1);
    expect(refused).toHaveLength(2);
    const alone = await run(edit(), ["sticker@1-2"], { ...person, cover: 0.001, coverMin: 0.001 });
    expect(alone.placed).toEqual([]);
    expect(alone.refused[0]).toMatch(/personne|nobody/);
  });

  it("un filtre posé à la main sans détourage est une erreur du montage", async () => {
    const { edl } = await run(edit(), ["outline@1-2"]);
    const bare = edl.graphics.map(({ stand: _, ...g }: Record<string, unknown>) => g) as Edl["graphics"];
    expect(validateEdl({ ...edl, graphics: bare }).map((d) => d.code)).toContain("graphics.filter");
  });
});

describe.skipIf(glUnavailableReason() !== undefined)("filtres d'un fichier", () => {
  const film = async () => {
    const path = join(dir, "in.mp4");
    await ffmpeg([
      ...["-v", "error", "-f", "lavfi", "-i", "testsrc=s=160x90:r=25:d=1"],
      ...["-f", "lavfi", "-i", "sine=d=1", "-pix_fmt", "yuv420p", "-shortest", path],
    ]);
    return path;
  };
  /** Stands in for the cut-out: the person takes the left half. */
  const half = async (_: string, request: unknown) => {
    const { out, fps, spans } = request as { out: string; fps: number; spans: { frames: number }[] };
    await mkdir(join(dir, "mattes"), { recursive: true });
    await ffmpeg([
      ...["-v", "error", "-f", "lavfi", "-i", `color=c=black:s=160x90:r=${fps}`],
      ...["-vf", "drawbox=0:0:80:90:white:fill,format=gray", "-frames:v", String(spans[0]?.frames)],
      ...["-c:v", "ffv1", out],
    ]);
    return person as never;
  };

  it("une vidéo garde sa durée, sa taille et son son", async () => {
    const input = await film();
    const out = await filterFile(
      input,
      readFilterAsks(["outline@0.2-0.6"]),
      { out: join(dir, "o.mp4") },
      half,
    );
    const probe = await probeSource(out);
    expect(probe).toMatchObject({ width: 160, height: 90, hasAudio: true });
    expect(Math.abs(probe.durationS - 1)).toBeLessThan(0.08);
  });

  it("sans filtre demandé, la planche ; la vidéo d'origine n'est jamais remplacée", async () => {
    const input = await film();
    expect(await filterFile(input, [], {}, half)).toBe(join(dir, "in-filtres.png"));
    expect(await readdir(dir)).toContain("in-filtres.png");
    await expect(filterFile(input, readFilterAsks(["comic"]), { out: input }, half)).rejects.toThrow(
      /remplacerait|replace/,
    );
  });
});
