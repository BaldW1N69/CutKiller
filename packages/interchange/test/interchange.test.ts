import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { type Edl, EdlSchema } from "@cutkiller/core";
import { describe, expect, it } from "vitest";
import { editMarkers, leftOut, timelineFrames, toFcp7Xml, toOtio } from "../src/index";

const edl: Edl = EdlSchema.parse({
  version: "1.5.0",
  meta: { title: "Interview" },
  output: {
    format: "short",
    width: 1080,
    height: 1920,
    fps: 30,
    video: { codec: "h264", bitrateMbps: 20, preset: "medium" },
    audio: {
      sampleRate: 48000,
      targetLufs: -14,
      truePeakDbtp: -1.5,
      musicBedLu: -7,
      bitrateKbps: 192,
      cutFadeMs: 7.5,
    },
  },
  sources: {
    talk: { path: "rushes/talk & co.mp4", durationS: 20, fps: 30, width: 1920, height: 1080, hasAudio: true },
    song: { path: "/abs/music.wav", durationS: 60, hasAudio: true },
  },
  video: [
    {
      id: "main",
      clips: [
        { id: "c1", source: "talk", in: 1, out: 3, at: 0 },
        {
          id: "c2",
          source: "talk",
          in: 4,
          out: 6.5,
          at: 60,
          transform: { scale: 1.1, x: 0, y: 0 },
          why: { kind: "speech", note: "cut before: « um » (filler)" },
        },
      ],
    },
  ],
  audio: [
    { id: "music", clips: [{ id: "m1", source: "song", in: 0, out: 4.5, at: 0, gainDb: -6 }] },
    { id: "sfx", clips: [{ id: "fx1", asset: "whoosh@1.0.0", in: 0, out: 0.5, at: 58 }] },
  ],
});

describe("interchange", () => {
  it("timeline length and markers", () => {
    expect(timelineFrames(edl)).toBe(135);
    expect(editMarkers(edl)).toEqual([
      { frame: 58, name: "SFX whoosh@1.0.0" },
      { frame: 60, name: "cut before: « um » (filler)" },
    ]);
  });

  it("OTIO: every cut at frame accuracy, rushes' audio and music, absolute file URLs", () => {
    const otio = JSON.parse(toOtio(edl, { baseDir: "/proj" }));
    const [v1, a1, a2] = otio.tracks.children;
    expect(otio.tracks.children).toHaveLength(3);
    expect(v1.kind).toBe("Video");
    const clips = v1.children.filter((c: { OTIO_SCHEMA: string }) => c.OTIO_SCHEMA.startsWith("Clip"));
    expect(
      clips.map((c: { source_range: { start_time: { value: number }; duration: { value: number } } }) => [
        c.source_range.start_time.value,
        c.source_range.duration.value,
      ]),
    ).toEqual([
      [30, 60],
      [120, 75],
    ]);
    expect(clips[0].media_references.DEFAULT_MEDIA.target_url).toBe(
      pathToFileURL(resolve("/proj/rushes/talk & co.mp4")).href,
    );
    expect(a1.kind).toBe("Audio");
    expect(a1.children).toHaveLength(2);
    expect(a2.children[0].media_references.DEFAULT_MEDIA.target_url).toBe(
      pathToFileURL(resolve("/abs/music.wav")).href,
    );
    expect(otio.tracks.markers).toHaveLength(2);
  });

  it("FCP7 XML: well-formed, one file element per media, punch-in as Basic Motion scale", () => {
    const xml = toFcp7Xml(edl, { baseDir: "/proj" });
    expect(xml).toContain('<xmeml version="5">');
    expect(xml.match(/<file id="file-1">/g)).toHaveLength(1);
    expect(xml).toContain('<file id="file-1"/>');
    expect(xml).toContain("<value>110.00</value>");
    expect(xml).toContain("talk &amp; co.mp4");
    expect(xml).toMatch(/<start>60<\/start><end>135<\/end><in>120<\/in><out>195<\/out>/);
    const lint = spawnSync("xmllint", ["--noout", "-"], { input: xml });
    if (!lint.error) expect(lint.status, lint.stderr?.toString()).toBe(0);
  });

  it("OTIO file opens with the reference implementation (opentimelineio)", async () => {
    if (spawnSync("uvx", ["--version"]).status !== 0) return;
    const dir = await mkdtemp(join(tmpdir(), "ck-otio-"));
    const file = join(dir, "edit.otio");
    await writeFile(file, toOtio(edl, { baseDir: "/proj" }));
    const script = [
      "import sys, opentimelineio as otio",
      "t = otio.adapters.read_from_file(sys.argv[1])",
      "v = t.video_tracks()[0]",
      "print(len(t.video_tracks()), len(t.audio_tracks()), v.duration().value, [c.source_range.start_time.value for c in v.find_clips()])",
    ].join("\n");
    const r = spawnSync(
      "uvx",
      ["--quiet", "--from", "opentimelineio==0.18.1", "python", "-c", script, file],
      {
        encoding: "utf8",
      },
    );
    if (r.status !== 0 && /network|resolve|connect|fetch/i.test(r.stderr)) return; // offline
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe("1 2 135.0 [30.0, 120.0]");
  }, 180_000);
});

/** The edit above with graphics, two of them on screen together. */
const animated: Edl = {
  ...edl,
  graphics: EdlSchema.parse({
    ...edl,
    graphics: [
      { id: "a", type: "pop", text: "A", fromFrame: 10, toFrame: 70 },
      { id: "b", type: "pop", text: "B", fromFrame: 40, toFrame: 90 },
      { id: "c", type: "pop", text: "C", fromFrame: 90, toFrame: 100 },
      { id: "out", type: "pop", text: "D", fromFrame: 100, toFrame: 120 },
    ],
  }).graphics,
};
const layers = new Map(["a", "b", "c"].map((id) => [id, `/proj/edit-calques/${id}.mov`]));

/** An export without its machine's file roots and line ends. */
const portable = (s: string) =>
  s.replaceAll(pathToFileURL(resolve("/")).href, "file:///").replace(/\r\n/g, "\n");
const before = async (ext: "otio" | "xml") =>
  portable(await readFile(join(import.meta.dirname, `before-layers.${ext}`), "utf8"));

describe("graphic layers", () => {
  it("without layers, the files of before them, byte for byte", async () => {
    for (const [ext, make] of [
      ["otio", toOtio],
      ["xml", toFcp7Xml],
    ] as const)
      for (const o of [{}, { layers: new Map<string, string>() }])
        expect(portable(make(animated, { baseDir: "/proj", ...o }))).toBe(await before(ext));
  });

  it("OTIO: one Motion track per level of overlap, above the shots, each clip at its frame", () => {
    const otio = JSON.parse(toOtio(animated, { baseDir: "/proj", layers }));
    type Item = { OTIO_SCHEMA: string; name: string; source_range: Record<string, { value: number }> };
    const tracks = otio.tracks.children as { name: string; kind: string; children: Item[] }[];
    expect(tracks.map((t) => t.name)).toEqual(["V1", "Motion 1", "Motion 2", "A1", "A2 music"]);
    const placed = (t: (typeof tracks)[number]) => {
      let at = 0;
      return t.children.flatMap((x) => {
        const d = x.source_range.duration?.value as number;
        const here = at;
        at += d;
        return x.OTIO_SCHEMA.startsWith("Clip") ? [[x.name, here, d, x.source_range.start_time?.value]] : [];
      });
    };
    expect(tracks.slice(1, 3).map(placed)).toEqual([
      [
        ["a", 10, 60, 0],
        ["c", 90, 10, 0],
      ],
      [["b", 40, 50, 0]],
    ]);
    expect(JSON.stringify(tracks[1])).toContain(pathToFileURL(resolve("/proj/edit-calques/a.mov")).href);
  });

  it("a graphic stays above those on screen with it that the render draws before it", () => {
    // « late » meets « b » alone, which is already above « a »: the lowest free track would hide it.
    const graphics = animated.graphics.map((g) => (g.id === "c" ? { ...g, fromFrame: 70 } : g));
    const otio = JSON.parse(toOtio({ ...animated, graphics }, { baseDir: "/proj", layers }));
    const names = (otio.tracks.children as { name: string }[]).map((t) => t.name);
    expect(names).toEqual(["V1", "Motion 1", "Motion 2", "Motion 3", "A1", "A2 music"]);
  });

  it("FCP7 XML: the same tracks, straight alpha", () => {
    const xml = toFcp7Xml(animated, { baseDir: "/proj", layers });
    const video = xml.slice(xml.indexOf("<video><format>"), xml.indexOf("</video><audio><track>"));
    const tracks = video.split(/<track[ >]/).slice(1);
    expect(tracks).toHaveLength(3);
    expect(tracks[1]).toContain('MZ.TrackName="Motion 1"');
    expect(tracks[2]).toContain('MZ.TrackName="Motion 2"');
    expect(tracks[1]).toContain("<start>10</start><end>70</end><in>0</in><out>60</out>");
    expect(tracks[1]).toContain("<start>90</start><end>100</end><in>0</in><out>10</out>");
    expect(tracks[2]).toContain("<start>40</start><end>90</end><in>0</in><out>50</out>");
    expect(xml.match(/<alphatype>straight<\/alphatype>/g)).toHaveLength(3);
    const lint = spawnSync("xmllint", ["--noout", "-"], { input: xml });
    if (!lint.error) expect(lint.status, lint.stderr?.toString()).toBe(0);
  });
});

/** An edit cut on music: a cell on a portrait of the frame, a frozen shot, a shot that slides in. */
const montage: Edl = EdlSchema.parse({
  version: "1.7.0",
  meta: { title: "Lisbonne", kind: "music-montage" },
  output: { ...edl.output, format: "long", width: 1920, height: 1080 },
  sources: {
    a: { path: "a.mp4", durationS: 10, fps: 30, width: 3840, height: 2160, hasAudio: false },
    b: { path: "b.mp4", durationS: 10, fps: 30, width: 1080, height: 1920, hasAudio: true },
  },
  video: [
    {
      id: "main",
      clips: [
        { id: "full", source: "b", in: 0, out: 2, at: 0 },
        { id: "held", source: "a", in: 3, out: 5, at: 60, freeze: true },
      ],
    },
    {
      id: "cell-1",
      clips: [
        {
          id: "cell",
          source: "a",
          in: 1,
          out: 2,
          at: 60,
          box: { x: 0.25, y: 0, w: 0.25, h: 1 },
          reframe: { axis: "x", keys: [{ frame: 60, value: 0.25 }] },
        },
      ],
    },
  ],
  keyframes: [
    {
      target: "held.y",
      keys: [
        { frame: 60, value: 1 },
        { frame: 68, value: 0, ease: "ease-out-cubic" },
      ],
    },
  ],
});

describe("montage en musique", () => {
  const value = (xml: string, clip: string, name: string) => {
    const item = xml.slice(xml.indexOf(`<name>${clip}</name>`)).split("</clipitem>")[0] as string;
    const found = new RegExp(
      `<parameterid>${name}</parameterid><name>\\w+</name>(?:<valuemin>0</valuemin><valuemax>100</valuemax>)?<value>(.*?)</value>`,
    ).exec(item)?.[1];
    return (found?.match(/-?[\d.]+/g) ?? []).map(Number);
  };

  it("XML : une case est recadrée, mise à l'échelle et placée comme au rendu", () => {
    const xml = toFcp7Xml(montage, { baseDir: "/proj" });
    // 4K in full HD: half the size. The cell shows 480 × 1080, so 960 × 2160 of the source around x = 960.
    expect(value(xml, "cell", "scale")).toEqual([50]);
    expect([value(xml, "cell", "left"), value(xml, "cell", "right")]).toEqual([[12.5], [62.5]]);
    expect([value(xml, "cell", "top"), value(xml, "cell", "bottom")]).toEqual([[0], [0]]);
    // Middle of the cell: 720. The middle of the source is 960 source pixels right of it: 1200, 240 off centre.
    expect(value(xml, "cell", "center")).toEqual([240 / 3840, 0]);
    // A portrait shot fills the width, its middle in the middle.
    expect(value(xml, "full", "scale")).toEqual([177.778]);
    expect(value(xml, "full", "center")).toEqual([0, 0]);
    expect(xml).toContain("<width>3840</width><height>2160</height>");
    const lint = spawnSync("xmllint", ["--noout", "-"], { input: xml });
    if (!lint.error) expect(lint.status, lint.stderr?.toString()).toBe(0);
  });

  it("XML : un plan remonté pour ses sous-titres l'est aussi dans le logiciel, et c'est dit", () => {
    const up = structuredClone(edl);
    const clip = up.video[0]?.clips[0];
    if (!clip) throw new Error("no clip");
    clip.raise = 0.1;
    const source = up.sources[clip.source] as { width?: number; height?: number };
    [source.width, source.height] = [up.output.width, up.output.height];
    const xml = toFcp7Xml(up, { baseDir: "/proj" });
    expect(value(xml, clip.id, "center")[1]).toBeCloseTo(-0.1, 3);
    expect(leftOut(up, "xml").join()).toMatch(/remontés|raised/);
  });

  it("un plan figé est une image fixe de la bonne durée", () => {
    const stills = new Map([["held", "/proj/edit-calques/held.png"]]);
    const xml = toFcp7Xml(montage, { baseDir: "/proj", stills });
    expect(xml).toMatch(/<name>held<\/name>.*?<start>60<\/start><end>120<\/end><in>0<\/in><out>60<\/out>/);
    expect(xml).toContain("held.png</pathurl>");
    const otio = toOtio(montage, { baseDir: "/proj", stills });
    expect(otio).toContain("held.png");
  });

  it("dit ce qui ne passe pas", () => {
    expect(leftOut(montage, "xml")).toHaveLength(1);
    expect(leftOut(montage, "otio")).toHaveLength(2);
    expect(leftOut(edl, "otio")).toEqual([]);
    const rushed = structuredClone(montage);
    for (const c of rushed.video[0]?.clips ?? []) c.ramp = { enter: 2.6, hold: 1, leave: 2.6 };
    expect(leftOut(rushed, "xml").join()).toMatch(/accélèrent|rush/);
  });
});
