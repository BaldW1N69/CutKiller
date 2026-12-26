import { parseEdl } from "@cutkiller/core";
import { loadProfile } from "@cutkiller/style";
import { describe, expect, it } from "vitest";
import { graphicsPass, parseAmount, spokenNumbers } from "../src";

const words = (text: string, step = 10) =>
  text.split(" ").map((t, i) => ({ text: t, fromFrame: i * step, toFrame: i * step + step - 1 }));

/** The profile as it is without a theme: no designed animation, and none of their rhythm. */
const unthemed = async (id: string) => {
  const profile = await loadProfile(id);
  return {
    ...profile,
    graphics: { ...profile.graphics, motion: { ...profile.graphics.motion, theme: undefined } },
  };
};

describe("spoken numbers", () => {
  it("reads thousands separators and decimal commas", () => {
    expect(parseAmount("1,000,000")).toEqual({ value: 1_000_000, decimals: 0 });
    expect(parseAmount("2.5")).toEqual({ value: 2.5, decimals: 1 });
    expect(parseAmount("2,5")).toEqual({ value: 2.5, decimals: 1 });
    expect(parseAmount("1.000")).toEqual({ value: 1000, decimals: 0 });
    expect(parseAmount("abc")).toBeUndefined();
  });

  it("finds amounts, multipliers, units and percentages", () => {
    const found = spokenNumbers(words("WE RAISED $5 MILLION AND 30% MORE , 250 EUROS"));
    expect(found.map((n) => [n.value, n.prefix, n.suffix])).toEqual([
      [5_000_000, "$", ""],
      [30, "", "%"],
      [250, "", " €"],
    ]);
    expect(found[0]?.frame).toBe(20);
    expect(found[0]?.text).toBe("$5 MILLION");
  });

  it("reads « 10 pour cent » and « 3 millions de dollars »", () => {
    expect(spokenNumbers(words("10 POUR CENT"))[0]).toMatchObject({ value: 10, suffix: "%" });
    expect(spokenNumbers(words("3 MILLIONS DOLLARS"))[0]).toMatchObject({ value: 3e6, prefix: "$" });
    // Shown with what is counted; a decade is no figure, a figure taken back neither.
    expect(
      spokenNumbers(words("Dans les années 70, les 31 minutes ont coûté 700, 780 quelques dollars.")).map(
        (n) => [n.value, n.prefix, n.suffix],
      ),
    ).toEqual([
      [31, "", " minutes"],
      [780, "$", ""],
    ]);
  });

  it("skips small bare numbers and years", () => {
    // The sign goes where the language puts it.
    const sum = words("ça coûtait 10$ la minute, 780 dollars");
    expect(spokenNumbers(sum, sum, "fr").map((n) => [n.prefix, n.suffix])).toEqual([
      ["", "\u00a0$"],
      ["", "\u00a0$"],
    ]);
    expect(spokenNumbers(words("I HAVE 2 KIDS SINCE 2019"))).toEqual([]);
    expect(spokenNumbers(words("IN 2019 WE MADE 40 VIDEOS")).map((n) => n.value)).toEqual([40]);
  });
});

describe("graphics pass", () => {
  it("puts a spaced counter on each spoken number, inside the timeline", async () => {
    const profile = await loadProfile("short");
    const parsed = parseEdl({
      version: "1.2.0",
      output: {
        format: "short",
        width: 1080,
        height: 1920,
        fps: 30,
        video: { bitrateMbps: 16, preset: "veryfast", crf: 20 },
        audio: {},
      },
      sources: { s: { path: "s.mp4", hasAudio: true } },
      video: [{ id: "main", clips: [{ id: "c1", source: "s", in: 0, out: 10, at: 0 }] }],
      captions: [
        {
          id: "k1",
          style: "karaoke-pop@1",
          fromFrame: 0,
          toFrame: 30,
          words: [{ text: "100", fromFrame: 10, toFrame: 20 }],
        },
        {
          id: "k2",
          style: "karaoke-pop@1",
          fromFrame: 30,
          toFrame: 60,
          words: [{ text: "200", fromFrame: 40, toFrame: 50 }],
        },
        {
          id: "k3",
          style: "karaoke-pop@1",
          fromFrame: 240,
          toFrame: 270,
          words: [{ text: "300%", fromFrame: 250, toFrame: 260 }],
        },
      ],
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const disabled = { ...profile, graphics: { ...profile.graphics, enabled: false } };
    const off = graphicsPass.run(parsed.edl, { analysis: { sources: {} }, profile: disabled });
    expect(off.edl.graphics).toEqual([]);
    const on = { ...profile, graphics: { ...profile.graphics, enabled: true } };
    const { edl } = graphicsPass.run(parsed.edl, { analysis: { sources: {} }, profile: on });
    // 200 comes too soon after 100; 300% is cut short by the end of the timeline.
    expect(edl.graphics.map((g) => (g.type === "counter" ? [g.to, g.suffix, g.fromFrame] : []))).toEqual([
      [100, "", 7],
      [300, "%", 247],
    ]);
    expect(edl.graphics.every((g) => g.toFrame <= 300)).toBe(true);
  });
});

describe("keyword pictures", () => {
  it("puts a counter above the eyes in a vertical frame, where it was otherwise", async () => {
    const profile = await unthemed("short");
    const at = (faceY: number, faceH: number) => {
      const parsed = parseEdl({
        version: "1.2.0",
        output: {
          format: "short",
          width: 1080,
          height: 1920,
          fps: 30,
          video: { bitrateMbps: 16, preset: "veryfast", crf: 20 },
          audio: {},
          captions: { safeArea: { top: 0.14, bottom: 0.25, left: 0.05, right: 0.2 } },
        },
        sources: { s: { path: "s.mp4", width: 1920, height: 1080, hasAudio: true } },
        video: [{ id: "main", clips: [{ id: "c1", source: "s", in: 0, out: 8, at: 0 }] }],
        captions: [
          {
            id: "k1",
            style: "karaoke-pop@1",
            fromFrame: 60,
            toFrame: 90,
            words: [
              { text: "31", fromFrame: 60, toFrame: 70 },
              { text: "MINUTES", fromFrame: 70, toFrame: 90 },
            ],
          },
        ],
      });
      if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
      const rgb = [0.6, 0.4, 0.3] as [number, number, number];
      const samples = Array.from({ length: 40 }, (_, k) => ({
        t: k / 5,
        faces: [{ x: 0.5, y: faceY, w: 0.24, h: faceH, score: 0.9, rgb }],
        rgb,
      }));
      const subjects = { s: { width: 1920, height: 1080, sampleFps: 5, samples } };
      const { edl } = graphicsPass.run(parsed.edl, { analysis: { sources: {}, subjects }, profile });
      const counter = edl.graphics.find((g) => g.type === "counter");
      return counter?.type === "counter" ? counter.y : undefined;
    };
    // Close-up: the eyes are at 0.35–0.57 of the frame, where the counter goes by default.
    const y = at(0.23, 0.62) ?? 1;
    expect(y).toBeGreaterThan(0.14);
    expect(y).toBeLessThan(0.25);
    // A face lower or smaller leaves the place free.
    expect(at(0.1, 0.25)).toBe(profile.graphics.y);
  });

  it("shows each picture on its word, spaced, over the whole of a vertical frame", async () => {
    const profile = await loadProfile("short");
    const parsed = parseEdl({
      version: "1.2.0",
      output: {
        format: "short",
        width: 1080,
        height: 1920,
        fps: 30,
        video: { bitrateMbps: 16, preset: "veryfast", crf: 20 },
        audio: {},
      },
      sources: { s: { path: "s.mp4", hasAudio: true } },
      video: [{ id: "main", clips: [{ id: "c1", source: "s", in: 0, out: 20, at: 0 }] }],
      captions: [
        {
          id: "k1",
          style: "karaoke-pop@1",
          fromFrame: 0,
          toFrame: 600,
          words: [
            { text: "THE", fromFrame: 10, toFrame: 20 },
            { text: "SPACE", fromFrame: 20, toFrame: 30 },
            { text: "SHUTTLE,", fromFrame: 30, toFrame: 40 },
            { text: "DRAGON", fromFrame: 60, toFrame: 70 },
            { text: "SHUTTLE", fromFrame: 200, toFrame: 210 },
            { text: "DRAGON", fromFrame: 300, toFrame: 310 },
          ],
        },
      ],
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const { edl } = graphicsPass.run(parsed.edl, {
      analysis: { sources: {} },
      profile,
      illustrations: [
        { term: "space shuttle", file: "illustrations/01.jpg", credit: "NASA" },
        { term: "dragon", file: "illustrations/02.jpg" },
      ],
    });
    const pics = edl.graphics.filter((g) => g.type === "image");
    // « dragon » at frame 60 is too close to the shuttle (3 s spacing): shown at its next mention.
    expect(
      pics.map((g) => [g.fromFrame, g.type === "image" && g.src, g.type === "image" && g.style]),
    ).toEqual([
      [18, "illustrations/01.jpg", "full"],
      [298, "illustrations/02.jpg", "full"],
    ]);
    expect(pics[0]).toMatchObject({ label: "SPACE SHUTTLE", credit: "NASA", enter: "right" });
    const off = {
      ...profile,
      graphics: { ...profile.graphics, images: { ...profile.graphics.images, enabled: false } },
    };
    expect(
      graphicsPass.run(parsed.edl, { analysis: { sources: {} }, profile: off, illustrations: [] }).edl
        .graphics,
    ).toEqual([]);
  });
  it("shows a blocked picture a little late, and the main subject under a bare hook", async () => {
    const profile = await loadProfile("short");
    const parsed = parseEdl({
      version: "1.2.0",
      output: {
        format: "short",
        width: 1080,
        height: 1920,
        fps: 30,
        video: { bitrateMbps: 16, preset: "veryfast", crf: 20 },
        audio: {},
      },
      sources: { s: { path: "s.mp4", hasAudio: true } },
      video: [{ id: "main", clips: [{ id: "c1", source: "s", in: 0, out: 20, at: 0 }] }],
      captions: [
        {
          id: "k1",
          style: "karaoke-pop@1",
          fromFrame: 0,
          toFrame: 600,
          words: [
            { text: "SHUTTLE", fromFrame: 200, toFrame: 210 },
            { text: "SLEEK", fromFrame: 250, toFrame: 262 },
            { text: "FIGHTERS", fromFrame: 262, toFrame: 290 },
          ],
        },
      ],
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const { edl } = graphicsPass.run(parsed.edl, {
      analysis: { sources: {} },
      profile,
      illustrations: [
        { term: "dragon", file: "illustrations/01.jpg" },
        { term: "shuttle", file: "illustrations/02.jpg" },
        { term: "sleek fighters", file: "illustrations/03.jpg" },
      ],
    });
    const pics = edl.graphics.flatMap((g) => (g.type === "image" ? [[g.fromFrame, g.src]] : []));
    // Nothing concrete before 6.6 s: the best-ranked subject opens; « sleek fighters » waits
    // for the 3 s spacing after the shuttle (288, still while « fighters » is said).
    expect(pics).toEqual([
      [18, "illustrations/01.jpg"],
      [198, "illustrations/02.jpg"],
      [288, "illustrations/03.jpg"],
    ]);
  });

  it("replaces the speaker with footage on the word, then shows the photo at the next mention", async () => {
    const profile = await loadProfile("long");
    const say = (text: string, at: number) => ({ text, fromFrame: at, toFrame: at + 12 });
    const parsed = parseEdl({
      version: "1.2.0",
      output: {
        format: "long",
        width: 1920,
        height: 1080,
        fps: 30,
        video: { bitrateMbps: 16, preset: "veryfast", crf: 20 },
        audio: {},
      },
      sources: { s: { path: "s.mp4", hasAudio: true }, b: { path: "b.mp4", role: "broll" } },
      video: [
        { id: "main", clips: [{ id: "c1", source: "s", in: 0, out: 60, at: 0 }] },
        { id: "broll", clips: [{ id: "b1", source: "b", in: 0, out: 3, at: 900 }] },
      ],
      captions: [
        {
          id: "k1",
          style: "karaoke-pop@1",
          fromFrame: 0,
          toFrame: 1800,
          words: [say("SPACE", 60), say("SHUTTLE", 72), say("SHUTTLES", 400), say("SPACE", 500)]
            .concat([say("SHUTTLE'S", 512), say("DRAGON", 910), say("DRAGON", 1200)])
            .sort((a, b) => a.fromFrame - b.fromFrame),
        },
      ],
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const video = { in: 1.5, out: 4.5, durationS: 7, width: 1920, height: 1080, fps: 25 };
    const { edl } = graphicsPass.run(parsed.edl, {
      analysis: { sources: {} },
      profile,
      illustrations: [
        { term: "space shuttle", file: "illustrations/01.mp4", video },
        { term: "space shuttle", file: "illustrations/02.jpg" },
        { term: "dragon", file: "illustrations/03.jpg" },
      ],
    });
    const [clip, ...others] = edl.video.find((t) => t.id === "footage")?.clips ?? [];
    expect(others).toEqual([]);
    expect(clip).toMatchObject({ at: 58, in: 1.5, out: 4.5, why: { kind: "broll", note: "space shuttle" } });
    expect(edl.sources[clip?.source as string]).toMatchObject({
      path: "illustrations/01.mp4",
      role: "broll",
      hasAudio: false,
    });
    // After a full frame, a card; never over the B-roll cutaway at 900: « dragon » waits for its next mention.
    expect(
      edl.graphics.map((g) => [g.fromFrame, g.type === "image" && g.src, g.type === "image" && g.style]),
    ).toEqual([
      [498, "illustrations/02.jpg", "card"],
      [1198, "illustrations/03.jpg", "full"],
    ]);
    // Run again on its own result: the same edit, not a second layer.
    expect(edl.video.map((t) => t.id)).toEqual(["main", "broll", "footage"]);
  });

  it("opens on the subject and fills long stretches with it, never with a thing named in passing", async () => {
    const { placeImages } = await import("../src/graphics");
    const profile = await loadProfile("long");
    const parsed = parseEdl({
      version: "1.2.0",
      output: {
        format: "long",
        width: 1920,
        height: 1080,
        fps: 30,
        video: { bitrateMbps: 16, preset: "veryfast", crf: 20 },
        audio: {},
      },
      sources: { s: { path: "s.mp4", hasAudio: true } },
      video: [{ id: "main", clips: [{ id: "c1", source: "s", in: 0, out: 60, at: 0 }] }],
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const words = Array.from({ length: 120 }, (_, k) => ({
      text: k === 30 ? "DRAGON" : "word",
      fromFrame: k * 15,
      toFrame: k * 15 + 12,
    }));
    const { pictures } = placeImages(
      parsed.edl,
      words,
      [],
      [
        { term: "los angeles", file: "la.jpg" },
        { term: "crew dragon", file: "d1.jpg", topic: 6 },
        { term: "crew dragon", file: "d2.jpg", topic: 6 },
        { term: "crew dragon", file: "d3.jpg", topic: 6 },
      ],
      profile.graphics,
      8,
    );
    const placed = pictures.map((p) => [p.type === "image" && p.src, p.why?.note]);
    expect(placed).toEqual([
      ["d1.jpg", "crew dragon (hook)"],
      ["d2.jpg", "crew dragon"], // « Dragon » alone names it
      ["d3.jpg", "crew dragon (subject)"],
    ]);
    expect(pictures[1]?.fromFrame).toBe(448);
    // In the longest stretch left (16.7–60 s), around its middle.
    expect(pictures[2]?.fromFrame).toBeGreaterThan(1000);
    expect(pictures[2]?.fromFrame).toBeLessThan(1300);
  });
});
