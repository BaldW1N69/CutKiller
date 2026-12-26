import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ffmpeg } from "@cutkiller/media";
import { describe, expect, it } from "vitest";
import {
  aiMade,
  appeal,
  bestFraming,
  changeTimes,
  findFootage,
  framings,
  margin,
  searchNasaVideos,
  shotAround,
  shows,
  standsStill,
  whyNot,
} from "../src/footage";

const look = (matches: number[], other: number, bars = false) => ({ matches, other, otherLabel: "x", bars });

describe("footage framed on the thing", () => {
  it("looks across a clip wider than the edit, never past its edges", () => {
    expect(framings(16 / 9, 9 / 16)).toEqual([0.5, 0.329, 0.671, 0.158, 0.842]);
    expect(framings(16 / 9, 16 / 9)).toEqual([]);
    expect(framings(9 / 16, 9 / 16)).toEqual([]);
  });

  it("goes to the thing, stays in the middle when it is as good, and gives up when it is cut off", () => {
    const [capsule, flag] = [look([0.32], 0.2), look([0.2], 0.27)];
    // A capsule at the left of a hangar: the middle shows a flag.
    expect(
      bestFraming([
        [flag, flag],
        [capsule, flag],
        [flag, flag],
        [capsule, capsule],
      ]),
    ).toBe(3);
    expect(bestFraming([[capsule], [look([0.33], 0.2)]])).toBe(0);
    expect(bestFraming([[flag], [flag]])).toBeUndefined();
  });
});

describe("footage of what is said", () => {
  it("tells why a picture is left out, never a likeness that is not the reason", () => {
    const fine = look([0.3], 0.2);
    expect(whyNot(fine)).toBeUndefined();
    const reasons = [{ bars: true }, { archive: true }, { flat: 0.1 }, { beauty: -0.2 }, { fits: false }];
    const told = reasons.map((r) => whyNot({ ...fine, ...r }));
    expect(new Set(told).size).toBe(5);
    expect(told.every((t) => t && !t.includes("x"))).toBe(true);
    expect(whyNot(look([0.24], 0.27))).toContain("x");
    expect(whyNot(null)).toBeDefined();
  });

  it("shows the thing: more than anything else, and more still with the context alone", () => {
    expect(shows(look([0.3], 0.2))).toBe(true);
    expect(shows(look([0.19], 0.1))).toBe(false); // looks like nothing in particular
    expect(shows(look([0.24], 0.27))).toBe(false); // a car parked in front of the shuttle's hangar
    expect(shows(look([0.19, 0.25], 0.23))).toBe(false);
    expect(shows(look([0.17, 0.25], 0.18))).toBe(true); // « SpaceX commercial crew »: a launch
    expect(shows(look([0.3], 0.2, true))).toBe(false); // black bars
    expect(shows(null)).toBe(false);
    expect(margin(look([0.3, 0.33], 0.2))).toBeCloseTo(0.1);
  });

  it("leaves out what was laid out, not filmed, what is grey, dark, or of another thing", () => {
    const fine = { ...look([0.3], 0.2), flat: -0.03, archive: false, beauty: 0.05, context: 0.25 };
    expect(shows(fine)).toBe(true);
    expect(shows({ ...fine, flat: 0.05 })).toBe(false); // a slate, a split screen
    expect(shows({ ...fine, archive: true })).toBe(false);
    expect(shows({ ...fine, beauty: -0.1 })).toBe(false);
    expect(shows({ ...fine, fits: false })).toBe(false);
    // Among those that show it: the closest to what is said, then the finest.
    expect(appeal({ ...fine, context: 0.3 })).toBeGreaterThan(appeal(fine));
    expect(appeal({ ...fine, beauty: 0.12 })).toBeGreaterThan(appeal(fine));
  });

  it("stays within one shot", () => {
    expect(shotAround(4, [], 8, 3.5)).toMatchObject({ out: expect.closeTo(6.333, 2) });
    // Cuts at 3 and 6 s: the window holds between them, a quarter of a second clear of the second.
    const shot = shotAround(4, [3, 6], 8, 3.5);
    expect(shot?.in).toBeCloseTo(3.05);
    expect(shot?.out).toBeCloseTo(5.7);
    expect(shotAround(4, [3.5, 5], 8, 3.5)).toBeUndefined();
  });

  it("sees a cut and a dissolve", async () => {
    const path = join(await mkdtemp(join(tmpdir(), "ck-footage-")), "a.mp4");
    const src = (s: string) => ["-f", "lavfi", "-t", "3", "-i", s];
    await ffmpeg([
      "-v",
      "error",
      ...src("testsrc=s=320x180:r=25"),
      ...src("mandelbrot=s=320x180:r=25"),
      ...src("color=c=orange:s=320x180:r=25"),
      "-filter_complex",
      "[0]settb=AVTB[a];[1]settb=AVTB[b];[2]settb=AVTB[c];[a][b]xfade=duration=0.4:offset=2.6,settb=AVTB[ab];[ab][c]concat,format=yuv420p",
      "-y",
      path,
    ]);
    const times = await changeTimes(path);
    expect(times.some((t) => t >= 2.6 && t <= 3.3)).toBe(true);
    expect(times.some((t) => t >= 5.6 && t <= 5.9)).toBe(true);
    expect(times.filter((t) => t > 0.3 && t < 2.5)).toEqual([]);
    // A slate is not a shot, wherever it is in the clip.
    expect(await standsStill(path, { in: 0.2, out: 2.5 })).toBe(false);
    expect(await standsStill(path, { in: 6, out: 8.6 })).toBe(true);
  });

  it("knows what a machine made from what was filmed", () => {
    expect(aiMade("Ships-in-coffee", '"Ships-in-coffee" by Sora/OpenAI, Public domain')).toBe(true);
    expect(aiMade("AI-generated harbour", '"AI-generated harbour" by Someone, CC0')).toBe(true);
    expect(aiMade("OpenAI offices", '"OpenAI offices" by Someone, CC0')).toBe(false);
    expect(aiMade("Runway at Dorval", '"Runway at Dorval" by Someone, CC0')).toBe(false);
  });

  it("asks the NASA library over https, and skips people talking about the thing", async () => {
    const urls: string[] = [];
    const item = (title: string) => ({
      href: `http://images-assets.nasa.gov/video/${title}/collection.json`,
      data: [{ title, nasa_id: title }],
    });
    const fetchImpl = (async (url: string) => {
      urls.push(String(url));
      if (String(url).startsWith("https://images-api.nasa.gov/"))
        return Response.json({
          collection: {
            items: [
              item("Dragon News Conference"),
              item("Dragon Update"),
              item("Dragon seen by VOA"),
              item("Dragon Pilot Speaking"),
              item("Captain Dragon (1945), colorized"),
            ],
          },
        });
      return Response.json([]);
    }) as typeof fetch;
    const [clip] = await searchNasaVideos("dragon", { fetchImpl });
    expect(clip).toMatchObject({ provider: "nasa", license: "Public domain" });
    expect(clip?.manifest).toMatch(/^https:/);
    urls.length = 0;
    const found = await findFootage(
      "dragon",
      ["Dragon"],
      "/nowhere.mp4",
      () => 1,
      async () => [],
      {
        fetchImpl,
        videoProviders: ["nasa"],
      },
    );
    expect(found).toBeUndefined();
    expect(urls).toHaveLength(1); // no clip was opened
  });
});
