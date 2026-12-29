import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, test } from "vitest";
import {
  CARDS,
  ChoiceContentSchema,
  cueCount,
  type EdlInput,
  EdlSchema,
  EFFECTS_DIR,
  firstDrawn,
  GraphicSchema,
  type MotionContent,
  MotionContentSchema,
  type MotionGraphic,
  motionText,
  parseEdl,
  peakFrame,
  soundFamily,
  validateEdl,
} from "../src";

const edl15: EdlInput = {
  version: "1.5.0",
  output: { format: "short", width: 1080, height: 1920, fps: 30, video: { bitrateMbps: 20 }, audio: {} },
  sources: { a: { path: "a.mp4", durationS: 10 } },
  video: [{ id: "main", clips: [{ id: "c1", source: "a", in: 0, out: 5, at: 0 }] }],
  graphics: [
    { id: "n", type: "counter", to: 12, fromFrame: 0, toFrame: 30 },
    {
      id: "t",
      type: "title",
      fromFrame: 30,
      toFrame: 60,
      lines: [{ words: [{ text: "Hi", fromFrame: 30 }] }],
    },
  ],
};

const contents: MotionContent[] = [
  { model: "swap", prefix: "We make", options: ["videos", "photos", "films"], suffix: "fast" },
  { model: "annotate", text: "Cut the boring parts", emphasis: "boring", note: "really" },
  {
    model: "chart",
    kind: "bars",
    items: [
      { label: "Before", value: 20 },
      { label: "After", value: 65 },
    ],
    unit: "%",
    emphasize: 1,
  },
  { model: "ring", percent: 80, label: "give up" },
  { model: "checklist", title: "Plan", items: ["Film", "Edit", "Publish"] },
  { model: "quote", quote: "Life is good", name: "Ada", role: "Engineer", emphasis: "good" },
  { model: "lower-third", name: "Doug Hurley", role: "Astronaut" },
  {
    model: "headline",
    kicker: "New",
    lines: [
      { text: "Launch", voice: "display" },
      { text: "day", voice: "accent" },
    ],
    caption: "May 30",
    align: "center",
  },
  { model: "curve", text: "around the world", shape: "arch" },
  { model: "window", lines: ["Tokyo"], ground: "dark", lettering: "poster" },
  { model: "morph", words: ["Doubt", "Route"] },
  { model: "map", places: [{ name: "Chicago" }, { name: "London" }], route: true },
  {
    model: "timeline",
    items: [
      { when: "1893", label: "Chicago" },
      { when: "2000", label: "London" },
    ],
  },
  { model: "diagram", shape: "chain", parts: ["The motor", "The wheel"] },
];

const motion = (content: MotionContent, patch: Partial<MotionGraphic> = {}): MotionGraphic => ({
  id: `m-${content.model}`,
  type: "motion",
  fromFrame: 30,
  toFrame: 120,
  content,
  cues: Array.from({ length: cueCount(content) }, (_, i) => 30 + 10 * i),
  zone: "over",
  box: { x: 0.1, y: 0.5, w: 0.8, h: 0.3 },
  origin: "manual",
  hides: [],
  ...patch,
});

const withMotion = (...graphics: MotionGraphic[]) => EdlSchema.parse({ ...edl15, graphics });

const of = (model: MotionContent["model"]) => contents.find((c) => c.model === model) as MotionContent;

describe("motion graphic", () => {
  it("reads a 1.5 EDL back unchanged: no field is added to titles, counters or output", () => {
    const r = parseEdl(edl15);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [counter, title] = r.edl.graphics;
    expect(counter).not.toHaveProperty("label");
    expect(title).not.toHaveProperty("box");
    expect(title).not.toHaveProperty("mark");
    expect(title).toMatchObject({ style: "full" });
    expect(r.edl.output).not.toHaveProperty("theme");
    expect(r.edl.output).not.toHaveProperty("language");
  });

  it("takes the new output, counter and title fields", () => {
    const r = parseEdl({
      ...edl15,
      version: "1.6.0",
      output: { ...edl15.output, theme: "magazine@1", language: "fr" },
      graphics: [
        { id: "n", type: "counter", to: 12, label: "clients", fromFrame: 0, toFrame: 30 },
        {
          id: "t",
          type: "title",
          style: "over",
          box: { x: 0.08, y: 0.55, w: 0.84, h: 0.25 },
          mark: "circle",
          fromFrame: 30,
          toFrame: 60,
          lines: [{ words: [{ text: "Hi", fromFrame: 30 }] }],
        },
      ],
    });
    expect(r.ok).toBe(true);
  });

  it("covers the eleven models", () => {
    expect(contents.map((c) => c.model)).toHaveLength(14);
    expect(MotionContentSchema.options).toHaveLength(14);
  });

  test.each(contents.map((c) => [c.model, motion(c)] as const))("%s: JSON round trip", (_, g) => {
    expect(GraphicSchema.parse(JSON.parse(JSON.stringify(g)))).toEqual(g);
    expect(validateEdl(withMotion(g))).toEqual([]);
  });

  it("counts cues per model", () => {
    expect(contents.map(cueCount)).toEqual([3, 1, 2, 1, 3, 0, 0, 2, 1, 1, 2, 2, 4, 2]);
  });

  it("lists every displayed text, in order", () => {
    expect(contents.map(motionText)).toEqual([
      ["We make", "videos", "photos", "films", "fast"],
      ["Cut the boring parts", "really"],
      ["Before", "20", "After", "65", "%"],
      ["80 %", "give up"],
      ["Plan", "Film", "Edit", "Publish"],
      ["Life is good", "Ada", "Engineer"],
      ["Doug Hurley", "Astronaut"],
      ["New", "Launch", "day", "May 30"],
      ["around the world"],
      ["Tokyo"],
      ["Doubt", "Route"],
      ["Chicago", "London"],
      ["1893", "Chicago", "2000", "London"],
      ["The motor", "The wheel"],
    ]);
  });

  it("peaks on the last cue", () => {
    expect(peakFrame(motion(of("swap")))).toBe(50);
    expect(peakFrame(motion(of("quote")))).toBeUndefined();
  });

  it("sorts models into sound families", () => {
    expect(contents.map((c) => soundFamily(c.model))).toEqual([
      "text",
      "text",
      "number",
      "number",
      "list",
      "card",
      "card",
      "card",
      "text",
      "card",
      "text",
      "card",
      "list",
      "list",
    ]);
  });

  const bad: [string, string, MotionGraphic][] = [
    ["cue past the animation", "graphics.cues", motion(of("ring"), { id: "m1", toFrame: 60, cues: [90] })],
    ["cue before the animation", "graphics.cues", motion(of("ring"), { id: "m1", cues: [10] })],
    ["cues going back", "graphics.cues", motion(of("chart"), { id: "m1", cues: [60, 40] })],
    ["equal cues", "graphics.cues", motion(of("chart"), { id: "m1", cues: [40, 40] })],
    [
      "emphasized item past the chart",
      "graphics.emphasis",
      motion({ ...(of("chart") as Extract<MotionContent, { model: "chart" }>), emphasize: 2 }, { id: "m1" }),
    ],
    ["too few cues", "graphics.cues", motion(of("swap"), { id: "m1", cues: [30] })],
    ["cue on a model without any", "graphics.cues", motion(of("quote"), { id: "m1", cues: [30] })],
    [
      "box past the right edge",
      "graphics.box",
      motion(of("ring"), { id: "m1", box: { x: 0.5, y: 0, w: 0.6, h: 0.5 } }),
    ],
    [
      "box past the bottom",
      "graphics.box",
      motion(of("ring"), { id: "m1", box: { x: 0, y: 0.8, w: 0.5, h: 0.3 } }),
    ],
    [
      "emphasis not in the text",
      "graphics.emphasis",
      motion({ model: "annotate", text: "abc", emphasis: "xyz", note: "" }, { id: "m1" }),
    ],
    [
      "emphasis not in the quote",
      "graphics.emphasis",
      motion({ model: "quote", quote: "abc", name: "n", emphasis: "xyz" }, { id: "m1" }),
    ],
  ];
  test.each(bad)("%s: error naming the graphic", (_, code, g) => {
    expect(validateEdl(withMotion(g))).toContainEqual(
      expect.objectContaining({ level: "error", code, message: expect.stringContaining("m1") }),
    );
  });

  it("checks the box of a title shown over the shot", () => {
    const edl = EdlSchema.parse({
      ...edl15,
      graphics: [
        {
          id: "t1",
          type: "title",
          style: "over",
          box: { x: 0.3, y: 0.5, w: 0.8, h: 0.2 },
          fromFrame: 30,
          toFrame: 60,
          lines: [{ words: [{ text: "Hi", fromFrame: 30 }] }],
        },
      ],
    });
    expect(validateEdl(edl)).toContainEqual(expect.objectContaining({ code: "graphics.box" }));
  });

  it("takes a Lottie animation: once, at its own speed, in a box inside the frame", () => {
    const lottie = {
      id: "l",
      type: "lottie",
      src: "check.json",
      fromFrame: 0,
      toFrame: 60,
      box: { x: 0.3, y: 0.1, w: 0.4, h: 0.2 },
    };
    expect(GraphicSchema.parse(lottie)).toEqual({ ...lottie, speed: 1, loop: false });
    for (const bad of [{ speed: 0 }, { speed: 5 }, { src: "" }, { box: undefined }])
      expect(GraphicSchema.safeParse({ ...lottie, ...bad }).success).toBe(false);
    const r = parseEdl({
      ...edl15,
      graphics: [{ ...lottie, box: { ...lottie.box, x: 0.8 } }],
    });
    expect(r.diagnostics.map((d) => d.code)).toEqual(["graphics.box"]);
    expect(ChoiceContentSchema.parse({ model: "lottie", src: "check.json" })).toEqual({
      model: "lottie",
      src: "check.json",
    });
  });

  it("warns about a hidden caption that does not exist", () => {
    const r = parseEdl({ ...edl15, graphics: [motion(of("ring"), { id: "m1", hides: ["nope"] })] });
    expect(r.ok).toBe(true);
    expect(r.diagnostics).toContainEqual(
      expect.objectContaining({
        level: "warning",
        code: "graphics.hides",
        message: expect.stringContaining("m1"),
      }),
    );
  });

  test.each([
    ["unknown model", { model: "spiral" }],
    ["empty text", { model: "lower-third", name: "" }],
    ["blank text", { ...of("headline"), kicker: " " }],
    ["blank words", { ...of("annotate"), text: "\u00a0 ", emphasis: " " }],
  ])("%s: the schema points at the content", (_, content) => {
    const r = parseEdl({ ...edl15, graphics: [{ ...motion(of("ring")), content }] });
    expect(r.ok).toBe(false);
    expect(r.diagnostics.map((d) => d.path)).toContainEqual(expect.stringMatching(/^graphics\.0\.content\b/));
  });
});

describe("the first thing drawn", () => {
  it("is there from the start, unless the content waits for its first cue", () => {
    const at = (c: MotionContent) => firstDrawn(c, 10, [40, 50]);
    const [swap, headline] = [
      contents.find((c) => c.model === "swap"),
      contents.find((c) => c.model === "headline"),
    ] as MotionContent[];
    for (const c of contents) expect(at(c), c.model).toBe(["curve", "morph"].includes(c.model) ? 40 : 10);
    expect(at({ ...headline, kicker: undefined } as MotionContent)).toBe(40);
    expect(at({ ...swap, prefix: "" } as MotionContent)).toBe(10);
    expect(at({ ...swap, prefix: " ", suffix: "" } as MotionContent)).toBe(40);
    // Punctuation alone is drawn with each option.
    for (const suffix of [".", " ", " ?", "…»"])
      expect(at({ ...swap, prefix: "", suffix } as MotionContent), suffix).toBe(40);
    expect(at({ ...swap, prefix: "", suffix: ". Then" } as MotionContent)).toBe(10);
    expect(firstDrawn({ ...headline, kicker: undefined } as MotionContent, 10, [])).toBe(10);
  });
});

describe("une fiche par modèle", () => {
  const folders = readdirSync(join(EFFECTS_DIR, "motion"), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

  it("chaque dossier est branché sous son nom, et décrit dans la documentation", () => {
    const doc = readFileSync(join(EFFECTS_DIR, "../docs/modeles.md"), "utf8");
    expect(Object.keys(CARDS).sort()).toEqual(folders.sort());
    for (const model of folders) expect(doc, model).toContain(`\`${model}\``);
  });

  it("l'exemple de chaque fiche est valable, et se lit", () => {
    for (const [model, { example }] of Object.entries(CARDS)) {
      const read = MotionContentSchema.parse(example);
      expect(read.model).toBe(model);
      expect(motionText(read).length, model).toBeGreaterThan(0);
    }
  });
});
