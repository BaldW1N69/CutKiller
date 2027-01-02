import type {
  Box,
  ChoiceContent,
  Diagnostic,
  Edl,
  Graphic,
  Moment,
  MotionChoice,
  PassContext,
  StyleProfile,
} from "@cutkiller/core";
import { firstDrawn, profileSafeArea, validateEdl } from "@cutkiller/core";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { beforeAll, describe, expect, it } from "vitest";
import {
  captionZone,
  choreograph,
  coveredPass,
  faceBoxes,
  graphicsPass,
  modelOf,
  readingS,
  repeated,
} from "../src";
import { CAPTION_GAP, fullBox } from "../src/zone";
import { CENTRE, FPS, meet, type Talk, talk } from "./speech";

const profiles: Record<string, StyleProfile> = {};
let presets: PresetRegistry;
beforeAll(async () => {
  presets = await PresetRegistry.load();
  for (const id of ["short", "long", "cinematic"]) profiles[id] = await loadProfile(id);
});

type Set = { edl: Edl; ctx: PassContext };
const set = (o: Talk & { profile?: string; ctx?: Partial<PassContext> }): Set => {
  const profile = profiles[o.profile ?? "short"] as StyleProfile;
  const { edl, analysis } = talk(profile, o);
  return { edl, ctx: { analysis, profile, presets, ...o.ctx } };
};
const run = ({ edl, ctx }: Set) => graphicsPass.run(edl, ctx);
const refused = (d: readonly Diagnostic[]) =>
  d.filter((x) => x.code === "graphics.motion-refused").map((x) => x.path);
const counted = (graphics: readonly Graphic[]) =>
  graphics
    .filter((g) => ["counter", "versus", "title", "motion"].includes(g.type))
    .sort((a, b) => a.fromFrame - b.fromFrame);
const motionOf = (graphics: readonly Graphic[]) => graphics.flatMap((g) => (g.type === "motion" ? [g] : []));
const byModel = (graphics: readonly Graphic[], model: string) =>
  motionOf(graphics).find((g) => g.content.model === model);

const LIST = "D'abord filmer, ensuite monter, enfin publier.";
const CHECKLIST: ChoiceContent = { model: "checklist", items: ["Filmer", "Monter", "Publier"] };
const choice = (content: ChoiceContent, o: Partial<MotionChoice> = {}): MotionChoice => ({
  content,
  origin: "claude",
  ...o,
});

/** Where a graphic is drawn over the shot, about; undefined when it takes the frame. */
function drawnOver(g: Graphic, H: number, W: number): Box | undefined {
  if (g.type === "motion") return g.zone === "over" ? g.box : undefined;
  if (g.type === "title") return g.style === "over" ? g.box : undefined;
  if (g.type === "lottie") return g.box;
  if (g.type !== "counter") return undefined;
  const px = g.sizeRel * H;
  const digits = `${g.prefix}${g.to.toLocaleString("fr", { minimumFractionDigits: g.decimals })}${g.suffix}`;
  const w = (Math.max(0.6 * digits.length, 0.3 * (g.label?.length ?? 0)) * px) / W;
  const [up, down] = [0.5 * g.sizeRel, (g.label ? 1.8 : 0.5) * g.sizeRel];
  return { x: g.x - w / 2, y: g.y - up, w, h: up + down };
}

/** Every rule of place, checked on the finished edit. */
function wellPlaced({ edl, ctx }: Set, graphics: readonly Graphic[]) {
  const safe = profileSafeArea(ctx.profile);
  const { width: W, height: H } = edl.output;
  const inside = (id: string, box: Box) => {
    expect(box.x, id).toBeGreaterThanOrEqual(safe.left - 1e-9);
    expect(box.y, id).toBeGreaterThanOrEqual(safe.top - 1e-9);
    expect(box.x + box.w, id).toBeLessThanOrEqual(1 - safe.right + 1e-9);
    expect(box.y + box.h, id).toBeLessThanOrEqual(1 - safe.bottom + 1e-9);
  };
  const mine = counted(graphics);
  for (const g of mine) {
    // One at a time, and nothing else on screen meanwhile.
    const during = graphics.filter((x) => x !== g && x.fromFrame < g.toFrame && g.fromFrame < x.toFrame);
    expect(
      during.map((x) => x.id),
      g.id,
    ).toEqual([]);
    if (g.type === "motion" && g.zone === "full") {
      inside(g.id, g.box);
      const left = { ...edl, captions: edl.captions.filter((c) => !g.hides.includes(c.id)) };
      const zone = captionZone(left, ctx, g.fromFrame, g.toFrame);
      expect(zone && meet(g.box, zone), `${g.id} on a caption`).not.toBe(true);
    }
    const box = drawnOver(g, H, W);
    const faces = faceBoxes(edl, ctx.analysis, g.fromFrame, g.toFrame);
    // Faces not known: a counter keeps its usual place.
    if (!box || !faces) continue;
    const hidden = g.type === "title" ? edl.captions.map((c) => c.id) : g.type === "motion" ? g.hides : [];
    const seen = { ...edl, captions: edl.captions.filter((c) => !hidden.includes(c.id)) };
    for (const face of faces) expect(meet(box, face), `${g.id} on a face`).toBe(false);
    const captions = captionZone(seen, ctx, g.fromFrame, g.toFrame);
    expect(captions && meet(box, captions), `${g.id} on a caption`).not.toBe(true);
    inside(g.id, box);
  }
}

describe("animations off", () => {
  it("--no-motion, or a profile without them: the same edit, and no theme", () => {
    const said = [
      [LIST, 1],
      ["On a dépensé 5000 euros en trois mois.", 6],
      ["C'est la chose la plus importante de toute ma vie.", 14],
    ] as const;
    const on = set({ said, seconds: 24, face: CENTRE });
    const motion = { auto: false, maxPerMin: 4, minSpacingS: 6 };
    const plain = {
      ...on.ctx,
      profile: { ...on.ctx.profile, graphics: { ...on.ctx.profile.graphics, motion } },
    };
    const before = run({ edl: on.edl, ctx: plain }).edl;
    expect(before.output.theme).toBeUndefined();
    expect(before.graphics.map((g) => g.type)).toEqual(["counter", "title"]);
    expect(run({ edl: on.edl, ctx: { ...on.ctx, noMotion: true } }).edl).toEqual(before);
    // And with them, the theme is written and its colours are used.
    const after = run(on).edl;
    expect(after.output.theme).toBe("editorial@1");
    expect(byModel(after.graphics, "checklist")).toBeDefined();
  });

  it("counters and titles take the colours of the theme", () => {
    const s = set({ said: [["On a dépensé 5000 euros en trois mois.", 1]], seconds: 8 });
    const g = s.ctx.profile.graphics;
    const profile = { ...s.ctx.profile, graphics: { ...g, motion: { ...g.motion, theme: "cinema@1" } } };
    const { edl } = run({ edl: s.edl, ctx: { ...s.ctx, profile } });
    expect(edl.output.theme).toBe("cinema@1");
    const counter = edl.graphics.find((x) => x.type === "counter");
    expect(counter).toMatchObject({ to: 5000, color: "#F4ECD2", accent: "#F4C95D" });
  });
});

describe("where", () => {
  it("a face in the middle of a vertical frame: the list and the phrase take the frame", () => {
    const s = set({
      said: [
        [LIST, 1],
        ["C'est la chose la plus importante de toute ma vie.", 9],
        ["Je travaille chez nous avec Marie Curie depuis longtemps.", 18],
      ],
      seconds: 26,
      face: CENTRE,
      ctx: {
        motionChoices: [
          choice({ model: "lower-third", name: "Marie Curie" }, { wordFrom: 20, wordTo: 23 }),
          choice(
            { model: "annotate", text: "Je travaille chez nous", emphasis: "chez nous", note: "" },
            { wordFrom: 16, wordTo: 20 },
          ),
        ],
      },
    });
    const { edl, diagnostics } = run(s);
    expect(byModel(edl.graphics, "checklist")).toMatchObject({ zone: "full", origin: "rules" });
    const title = edl.graphics.find((g) => g.type === "title");
    expect(title).toMatchObject({ style: "full" });
    expect(edl.graphics.filter((g) => g.id.startsWith("claude-"))).toEqual([]);
    expect(refused(diagnostics)).toEqual(["motionChoices.0", "motionChoices.1"]);
    // For want of room, not because of each other or of what is not said.
    expect(diagnostics.filter((d) => d.path && !/visage|face/.test(d.message))).toEqual([]);
    wellPlaced(s, edl.graphics);
  });

  it("a face low in the frame: no lower third over it", () => {
    const face = { x: 0.05, y: 0.4, w: 0.6, h: 0.35 };
    const lower = choice({ model: "lower-third", name: "Marie Curie" }, { wordFrom: 1, wordTo: 3 });
    const said = [["Voici Marie Curie, chercheuse à Paris.", 1]] as const;
    const at = (o: Partial<Talk>) => {
      const s = set({ said, seconds: 8, ...o, ctx: { motionChoices: [lower] } });
      const r = run(s);
      wellPlaced(s, r.edl.graphics);
      return { g: byModel(r.edl.graphics, "lower-third"), no: refused(r.diagnostics) };
    };
    expect(at({ face })).toEqual({ g: undefined, no: ["motionChoices.0"] });
    // Faces not analysed: it may be over one.
    expect(at({})).toEqual({ g: undefined, no: ["motionChoices.0"] });
    const { g } = at({ face: "none" });
    expect(g).toMatchObject({ zone: "over", origin: "claude", cues: [] });
    const safe = profileSafeArea(profiles.short as StyleProfile);
    expect(g?.box.x).toBeCloseTo(safe.left, 5);
    expect((g?.box.y ?? 0) + (g?.box.h ?? 1)).toBeLessThanOrEqual(1 - safe.bottom + 1e-9);
  });

  it("faces not analysed: everything takes the frame", () => {
    const s = set({ said: [[LIST, 1]], seconds: 12 });
    const phrase = choice(
      { model: "phrase", text: "ensuite monter", emphasis: "monter" },
      { atS: 8, durationS: 2, origin: "manual" },
    );
    const { edl } = run({ ...s, ctx: { ...s.ctx, motionChoices: [phrase] } });
    expect(byModel(edl.graphics, "checklist")?.zone).toBe("full");
    expect(edl.graphics.find((g) => g.type === "title")).toMatchObject({ style: "full" });
  });

  it("over the shot when there is room, whatever the format", () => {
    for (const profile of ["short", "long"]) {
      const face = profile === "long" ? { x: 0.1, y: 0.2, w: 0.2, h: 0.4 } : ("none" as const);
      const s = set({ profile, said: [[LIST, 1]], seconds: 12, face });
      const { edl } = run(s);
      expect(byModel(edl.graphics, "checklist")?.zone).toBe("over");
      wellPlaced(s, edl.graphics);
    }
  });

  it("the picture of the subject goes behind what takes the frame", () => {
    const pic = (file: string, topic?: number, video?: boolean) => ({
      term: "studio",
      file,
      ...(topic && { topic }),
      ...(video && { video: { in: 0, out: 4, durationS: 9, width: 1920, height: 1080 } }),
    });
    const s = set({ said: [[LIST, 1]], seconds: 12, face: CENTRE });
    const back = (illustrations: PassContext["illustrations"]) =>
      byModel(
        choreograph(s.edl, { ...s.ctx, illustrations, motionChoices: [listed] }, [], []).graphics,
        "checklist",
      )?.background;
    const listed = choice(CHECKLIST, { wordFrom: 0, wordTo: 6 });
    expect(back([pic("a.jpg", 1), pic("b.jpg", 4), pic("c.mp4", 9, true), pic("d.jpg")])).toBe("b.jpg");
    expect(back([pic("c.mp4", 9, true), pic("d.jpg")])).toBeUndefined();
    expect(back(undefined)).toBeUndefined();
  });

  it("hides only the captions that say what it shows", () => {
    const s = set({
      said: [["Filmer, monter, publier et recommencer encore.", 1]],
      seconds: 12,
      face: "none",
    });
    const { graphics } = choreograph(
      s.edl,
      { ...s.ctx, motionChoices: [choice(CHECKLIST, { wordFrom: 0, wordTo: 3 })] },
      [],
      [],
    );
    expect(byModel(graphics, "checklist")?.hides).toEqual(["cap-1"]);
  });

  it("a caption that mostly repeats the animation goes too", () => {
    const s = set({
      said: [["Filmer, monter, publier, monter encore filmer.", 1]],
      seconds: 12,
      face: "none",
    });
    const motionChoices = [choice(CHECKLIST, { wordFrom: 0, wordTo: 5 })];
    const g = byModel(choreograph(s.edl, { ...s.ctx, motionChoices }, [], []).graphics, "checklist");
    const second = s.edl.captions[1];
    expect(second?.words.map((w) => w.text.toLowerCase())).toContain("encore");
    expect(second?.toFrame).toBeLessThanOrEqual(g?.toFrame ?? 0);
    expect(g?.hides).toEqual(s.edl.captions.map((c) => c.id));
  });

  it("so does one that starts just before the animation, not one that is mostly read before it", () => {
    const { edl } = set({ said: [["been incredibly", 1]], seconds: 12, face: "none" });
    const [c] = edl.captions;
    if (!c) throw new Error("no caption");
    const length = c.toFrame - c.fromFrame;
    const from = (share: number) => ({
      fromFrame: c.fromFrame + Math.round(length * share),
      toFrame: c.toFrame + 60,
    });
    expect(repeated(edl, from(0.3), ["incredibly exciting"])).toEqual([c.id]);
    expect(repeated(edl, from(0.7), ["incredibly exciting"])).toEqual([]);
  });
});

/** A list said at each of these times, as the rules would find it. */
const moments = (
  s: Set,
  times: readonly number[],
  o: (k: number) => Partial<Moment> = () => ({}),
): Moment[] => {
  const words = s.edl.captions.flatMap((c) => c.words);
  return times.map((t, k) => {
    const wordFrom = words.findIndex((w) => w.fromFrame >= t * FPS);
    return {
      id: `moment-${k}`,
      kind: "enumeration" as const,
      wordFrom,
      wordTo: wordFrom + 6,
      score: 6,
      suggestion: CHECKLIST,
      ...o(k),
    };
  });
};

describe("when", () => {
  it("never during a transition, a « A vs B » screen, a full-frame picture or footage", () => {
    const full = (type: "versus" | "image"): Talk["graphics"] => [
      {
        id: "mine",
        fromFrame: 60,
        toFrame: 120,
        ...(type === "versus"
          ? { type, left: "a", right: "b" }
          : { type, src: "a.jpg", style: "full" as const }),
      },
    ];
    const cut = [
      { id: "c1", source: "s", in: 0, out: 2.5, at: 0 },
      { id: "c2", source: "s", in: 2.5, out: 12, at: 75 },
    ];
    const cases: Partial<Talk>[] = [
      { graphics: full("versus") },
      { graphics: full("image") },
      { overlays: [{ id: "o1", source: "b", in: 0, out: 2, at: 60 }] },
      { clips: cut, transitions: [{ id: "t1", preset: "whip-pan@1", atFrame: 75, durationFrames: 8 }] },
    ];
    const placed = (o: Partial<Talk>) => {
      const s = set({ said: [[LIST, 1.5]], seconds: 12, face: CENTRE, ...o });
      const mine = choice(CHECKLIST, { wordFrom: 0, wordTo: 6 });
      const [auto, asked] = [
        choreograph(s.edl, s.ctx, moments(s, [1.5]), s.edl.graphics),
        choreograph(s.edl, { ...s.ctx, motionChoices: [mine] }, [], s.edl.graphics),
      ];
      return [auto.graphics.length, asked.graphics.length].map((n) => n - s.edl.graphics.length);
    };
    expect(placed({})).toEqual([1, 1]);
    for (const o of cases) expect(placed(o)).toEqual([0, 0]);
  });

  it("20 moments in 60 s: at most 8, 3 s apart, never the same twice in a row", () => {
    const times = Array.from({ length: 20 }, (_, k) => 0.5 + 2.9 * k);
    const kinds: { content: ChoiceContent; text: string }[] = [
      { content: CHECKLIST, text: LIST },
      { content: { model: "ring", percent: 80 }, text: "Et 80 % de nos clients." },
      {
        content: { model: "number", value: 5000, decimals: 0, prefix: "", suffix: " €" },
        text: "Soit 5000 euros par mois.",
      },
    ];
    const kind = (k: number) => kinds[k % 7 === 0 ? 0 : k % 3] as (typeof kinds)[number];
    const s = set({ said: times.map((t, k) => [kind(k).text, t] as const), seconds: 60, face: "none" });
    const found = moments(s, times, (k) => ({
      wordTo: undefined as never,
      suggestion: kind(k).content,
      score: 4 + (k % 5) / 2,
    })).map((m, k) => ({ ...m, wordTo: m.wordFrom + kind(k).text.split(" ").length }));
    const { graphics } = choreograph(s.edl, s.ctx, found, []);
    const g = counted(graphics);
    expect(g.length).toBeLessThanOrEqual(8);
    expect(g.length).toBeGreaterThanOrEqual(6);
    for (const [k, x] of g.entries()) {
      const prev = g[k - 1];
      if (!prev) continue;
      expect(x.fromFrame - prev.toFrame).toBeGreaterThanOrEqual(3 * FPS);
      expect(modelOf(x)).not.toBe(modelOf(prev));
    }
    expect(motionOf(graphics)[0]?.id).toBe("auto-motion-001");
    wellPlaced(s, graphics);
    // The whole pass keeps to it too, whatever places the graphic.
    const all = counted(run(s).edl.graphics);
    expect(all.length).toBeLessThanOrEqual(8);
    for (const [k, x] of all.entries())
      if (k > 0) expect(x.fromFrame - (all[k - 1]?.toFrame ?? 0)).toBeGreaterThanOrEqual(3 * FPS);
  });

  it("long enough to be read, and gone soon after its sentence", () => {
    const s = set({
      said: [
        [LIST, 1],
        ["Rien.", 9],
      ],
      seconds: 12,
      face: CENTRE,
    });
    const of = (o: MotionChoice) => choreograph(s.edl, { ...s.ctx, motionChoices: [o] }, [], []);
    const g = of(choice(CHECKLIST, { wordFrom: 0, wordTo: 6 })).graphics[0];
    const end = s.edl.captions.flatMap((c) => c.words)[5]?.toFrame ?? 0;
    expect((g?.toFrame ?? 0) - (g?.fromFrame ?? 0)).toBeGreaterThanOrEqual(1.2 * FPS);
    expect(g?.toFrame).toBeLessThanOrEqual(end + 0.6 * FPS);
    // One word is said in 0.2 s, and 9 have to be read.
    const long: ChoiceContent = {
      model: "headline",
      lines: [{ text: "Rien", voice: "display" }],
      caption: "Rien rien rien rien rien rien rien rien",
      align: "center",
    };
    const found = moments(s, [9], () => ({ wordTo: 7, suggestion: long }));
    expect(found[0]?.wordFrom).toBe(6);
    expect(choreograph(s.edl, s.ctx, found, []).graphics).toEqual([]);
    expect(of(choice(long, { wordFrom: 6, wordTo: 7, origin: "manual" })).graphics).toHaveLength(1);
  });

  it("never an empty screen: what waits for its first word comes in just before it", () => {
    const said = [["Cela fait deux ans déjà que je suis choisi pour voler.", 1]] as const;
    const line = (text: string) => ({ text, voice: "display" as const });
    const headline = (caption?: string): ChoiceContent => ({
      model: "headline",
      lines: [line("choisi"), line("pour voler")],
      align: "center",
      ...(caption && { caption }),
    });
    const swap = (prefix: string, suffix = ""): ChoiceContent => ({
      model: "swap",
      prefix,
      options: ["choisi", "pour voler"],
      suffix,
    });
    const of = (content: ChoiceContent, o: Partial<MotionChoice> = {}) => {
      const s = set({ said, seconds: 12, face: CENTRE });
      const asked = choice(content, { wordFrom: 0, wordTo: 11, ...o });
      const { graphics, diagnostics } = choreograph(s.edl, { ...s.ctx, motionChoices: [asked] }, [], []);
      expect(refused(diagnostics)).toEqual([]);
      wellPlaced(s, graphics);
      const g = motionOf(graphics)[0];
      if (!g) throw new Error("not placed");
      expect(g.toFrame - g.fromFrame).toBeGreaterThanOrEqual(readingS(["choisi pour voler"]) * FPS);
      const empty = (firstDrawn(g.content, g.fromFrame, g.cues) - g.fromFrame) / FPS;
      return { g, empty, before: ((g.cues[0] ?? 0) - g.fromFrame) / FPS };
    };
    // Its words are the 9th and the 10th: 2 s after the first one.
    for (const c of [headline(), headline("deux"), swap(""), swap("", ".")]) {
      const { g, empty } = of(c);
      expect(empty).toBeCloseTo(0.2, 1);
      expect(g.cues[0]).toBe(3 * FPS);
    }
    // Read slowly, it comes in sooner, and shows its first line without waiting for the word.
    const slow = of(headline("deux ans"));
    expect(slow.empty).toBeLessThanOrEqual(0.36);
    expect(slow.g.cues[0]).toBeLessThan(3 * FPS);
    // At a time asked for, it is that time.
    const asked = { origin: "manual" as const, atS: 1, durationS: 4, wordFrom: undefined, wordTo: undefined };
    const hand = of(headline(), asked);
    expect(hand.g).toMatchObject({ fromFrame: FPS, toFrame: 5 * FPS });
    expect(hand.empty).toBeLessThanOrEqual(0.36);
    // What shows something at once still comes in sooner.
    expect(of(swap("je suis"))).toMatchObject({ empty: 0, before: 1.2 });
  });

  it("as strong, the moment in a long hole goes first; a hole without a moment stays empty", () => {
    const picture = (id: string, atS: number): NonNullable<Talk["graphics"]>[number] => ({
      id,
      type: "image",
      src: "a.jpg",
      style: "full",
      fromFrame: atS * FPS,
      toFrame: (atS + 1) * FPS,
    });
    // Pictures 4 s apart, then none for 12 s: one graphic a minute, so one of the two.
    const graphics = [0, 5, 9, 21, 26].map((t, k) => picture(`p${k}`, t));
    const s = set({
      said: [
        [LIST, 1.5],
        [LIST, 14],
      ],
      seconds: 28,
      face: CENTRE,
      graphics,
    });
    const g = s.ctx.profile.graphics;
    const once = { ...s.ctx.profile, graphics: { ...g, motion: { ...g.motion, maxPerMin: 1 } } };
    const at = (found: Moment[]) =>
      motionOf(choreograph(s.edl, { ...s.ctx, profile: once }, found, s.edl.graphics).graphics).map((x) =>
        Math.round(x.fromFrame / FPS),
      );
    expect(at(moments(s, [1.5, 14]))).toEqual([14]);
    expect(at(moments(s, [1.5, 14], (k) => ({ score: 6 - k })))).toEqual([1]);
    expect(at(moments(s, [1.5]))).toEqual([1]);
    expect(at([])).toEqual([]);
  });
});

describe("what is asked for", () => {
  const long = [["On passe de 20 % à 65 % de clients fidèles en deux ans.", 1]] as const;

  it("a choice takes the place of what the rules placed, and of nothing else", () => {
    const s = set({ said: [[LIST, 1]], seconds: 12, face: CENTRE });
    const swap = choice(
      { model: "swap", prefix: "", options: ["filmer", "monter", "publier"], suffix: "" },
      { wordFrom: 0, wordTo: 6 },
    );
    const { edl } = run({ ...s, ctx: { ...s.ctx, motionChoices: [swap] } });
    expect(edl.graphics.map((g) => g.id)).toEqual(["claude-001"]);
    const taken = (id: string) =>
      choreograph(
        s.edl,
        { ...s.ctx, motionChoices: [swap] },
        [],
        [...choreograph(s.edl, s.ctx, moments(s, [1]), []).graphics.map((g) => ({ ...g, id }))],
      );
    expect(taken("auto-motion-001").graphics.map((g) => g.id)).toEqual(["claude-001"]);
    const kept = taken("manual-001");
    expect(kept.graphics.map((g) => g.id)).toEqual(["manual-001"]);
    expect(refused(kept.diagnostics)).toEqual(["motionChoices.0"]);
  });

  it("a number that is not said: not from Claude, but by hand it is your call", () => {
    const wrong: ChoiceContent = { model: "ring", percent: 90 };
    const place = (origin: MotionChoice["origin"]) => {
      const s = set({ said: long, seconds: 8, face: "none" });
      const motionChoices = [choice(wrong, { wordFrom: 0, wordTo: 12, origin })];
      const { edl, diagnostics } = run({ ...s, ctx: { ...s.ctx, motionChoices } });
      return { ring: byModel(edl.graphics, "ring"), no: refused(diagnostics) };
    };
    expect(place("claude")).toEqual({ ring: undefined, no: ["motionChoices.0"] });
    expect(place("manual")).toMatchObject({ ring: { id: "manual-001", origin: "manual" }, no: [] });
  });

  it("no « kicker » from Claude in a Short", () => {
    const titled: ChoiceContent = {
      model: "headline",
      lines: [{ text: "clients fidèles", voice: "display" }],
      kicker: "en deux ans",
      align: "center",
    };
    const of = (profile: string, origin: MotionChoice["origin"]) => {
      const s = set({ profile, said: long, seconds: 8, face: "none" });
      const motionChoices = [choice(titled, { wordFrom: 0, wordTo: 12, origin })];
      return choreograph(s.edl, { ...s.ctx, motionChoices }, [], []).graphics.length;
    };
    expect([of("short", "claude"), of("short", "manual"), of("long", "claude")]).toEqual([0, 1, 1]);
  });

  it("without speech: nothing by itself, but a title asked for by hand is there", () => {
    const headline = choice(
      { model: "headline", lines: [{ text: "Mon voyage", voice: "display" }], align: "center" },
      { atS: 0, durationS: 2, origin: "manual" },
    );
    for (const profile of ["short", "long", "cinematic"]) {
      const s = set({ profile, said: [], seconds: 10 });
      const alone = run(s);
      expect(alone.edl.graphics).toEqual([]);
      expect(alone.diagnostics.filter((d) => d.level !== "info")).toEqual([]);
      const { edl } = run({ ...s, ctx: { ...s.ctx, motionChoices: [headline] } });
      expect(edl.graphics).toMatchObject([
        { id: "manual-001", origin: "manual", zone: "full", fromFrame: 0, toFrame: 60 },
      ]);
      expect(validateEdl(edl).filter((d) => d.level === "error")).toEqual([]);
    }
    // From Claude, nothing can be checked against what is said.
    const s = set({ said: [], seconds: 10 });
    const claude = { ...headline, origin: "claude" as const };
    expect(choreograph(s.edl, { ...s.ctx, motionChoices: [claude] }, [], []).graphics).toEqual([]);
  });

  it("the shot seen through letters: the whole frame, and never across a face", () => {
    const seen = choice(
      { model: "window", lines: ["clients"], ground: "dark" },
      { atS: 1, durationS: 3, origin: "manual" },
    );
    const placed = (face?: "none") => {
      const s = set({ profile: "long", said: [], seconds: 8, ...(face && { face }) });
      return run({ ...s, ctx: { ...s.ctx, motionChoices: [seen] } });
    };
    expect(placed("none").edl.graphics).toMatchObject([{ content: { model: "window" }, zone: "full" }]);
    const withFace = placed();
    expect(withFace.edl.graphics).toEqual([]);
    expect(refused(withFace.diagnostics)).toHaveLength(1);
  });

  it("a phrase becomes a title and a number a counter, on their words", () => {
    const s = set({ said: long, seconds: 12, face: "none" });
    const motionChoices = [
      choice(
        { model: "phrase", text: "clients fidèles", emphasis: "fidèles", mark: "circle" },
        { wordFrom: 9, wordTo: 11 },
      ),
      choice(
        { model: "number", value: 12, decimals: 0, prefix: "", suffix: "", label: "vidéos" },
        { atS: 8, durationS: 2, origin: "manual" },
      ),
    ];
    const { edl } = run({ ...s, ctx: { ...s.ctx, motionChoices } });
    const words = s.edl.captions.flatMap((c) => c.words);
    expect(edl.graphics.find((g) => g.id === "claude-001")).toMatchObject({
      type: "title",
      mark: "circle",
      lines: [
        { words: [{ text: "CLIENTS", fromFrame: words[9]?.fromFrame }] },
        { accent: true, words: [{ text: "FIDÈLES", fromFrame: words[10]?.fromFrame }] },
      ],
    });
    expect(edl.graphics.find((g) => g.id === "manual-001")).toMatchObject({
      type: "counter",
      to: 12,
      label: "vidéos",
      fromFrame: 240,
      toFrame: 300,
    });
  });

  it("a Lottie animation goes in a free box, whoever asks, with nothing to check it against", () => {
    const at = { wordFrom: 0, wordTo: 2 };
    const lottie = (src: string, o: Partial<MotionChoice> = {}) =>
      choice({ model: "lottie", src }, { ...at, ...o });
    const place = (choices: MotionChoice[], face?: Box) => {
      const s = set({
        said: [["Voilà c'est réglé pour aujourd'hui.", 2]],
        seconds: 12,
        profile: "long",
        ...(face && { face }),
        ctx: { motionChoices: choices },
      });
      return { s, ...run(s) };
    };
    const face = { x: 0.05, y: 0.2, w: 0.2, h: 0.4 };
    const { s, edl, diagnostics } = place(
      [lottie("a.json"), lottie("b.json", { atS: 9, wordFrom: undefined })],
      face,
    );
    const placed = edl.graphics.flatMap((g) => (g.type === "lottie" ? [g] : []));
    expect(refused(diagnostics)).toEqual([]);
    expect(placed).toMatchObject([
      { id: "claude-001", src: "a.json", speed: 1, loop: false },
      { id: "claude-002", src: "b.json" },
    ]);
    wellPlaced(s, edl.graphics);
    expect(validateEdl(edl)).toEqual([]);
    expect(run({ edl, ctx: s.ctx }).edl).toEqual(edl);

    // Another file at the same moment is another choice, and there is no room for it.
    expect(refused(place([lottie("a.json"), lottie("b.json")], face).diagnostics)).toEqual([
      "motionChoices.1",
    ]);
    // Faces not analysed: nowhere known to be free, by hand either.
    const blind = place([lottie("a.json", { origin: "manual" })]);
    expect(refused(blind.diagnostics)).toEqual(["motionChoices.0"]);
  });
});

describe("again", () => {
  it("two passes in a row give the same edit, with or without choices", () => {
    const said = [
      [LIST, 1],
      ["On a dépensé 5000 euros en trois mois.", 9],
      ["C'est la chose la plus importante de toute ma vie.", 17],
      ["La navette est prête et la navette décolle.", 26],
      ["On passe de 20 % à 65 % de clients fidèles.", 34],
    ] as const;
    const illustrations = [
      { term: "navette", file: "n.jpg", topic: 2 },
      {
        term: "navette",
        file: "n.mp4",
        topic: 2,
        video: { in: 0, out: 4, durationS: 9, width: 1920, height: 1080 },
      },
    ];
    const motionChoices = [
      choice(CHECKLIST, { wordFrom: 0, wordTo: 6 }),
      choice(
        { model: "headline", lines: [{ text: "Fin", voice: "display" }], align: "center" },
        { atS: 40, durationS: 2, origin: "manual" },
      ),
      choice({ model: "phrase", text: "la plus importante" }, { wordFrom: 14, wordTo: 24 }),
    ];
    for (const profile of ["short", "long"])
      for (const choices of [undefined, motionChoices]) {
        const s = set({ profile, said, seconds: 44, face: CENTRE, ctx: { illustrations } });
        const ctx = { ...s.ctx, ...(choices && { motionChoices: choices }) };
        const once = run({ edl: s.edl, ctx }).edl;
        expect(once.graphics.length).toBeGreaterThanOrEqual(3);
        expect(run({ edl: once, ctx }).edl).toEqual(once);
        expect(validateEdl(once).filter((d) => d.level === "error")).toEqual([]);
        wellPlaced({ edl: once, ctx }, once.graphics);
      }
  });

  it("footage is framed on the thing it shows", () => {
    const video = { in: 0, out: 4, durationS: 9, width: 1920, height: 1080 };
    const said = [["La navette est prête et la navette décolle.", 6]] as const;
    const framed = (focus?: number, darkEdge?: number) => {
      const seen = { ...video, ...(focus && { focus }), ...(darkEdge && { darkEdge }) };
      const illustrations = [{ term: "navette", file: "n.mp4", topic: 2, video: seen }];
      const { edl } = run(set({ profile: "short", said, seconds: 14, face: CENTRE, ctx: { illustrations } }));
      expect(validateEdl(edl).filter((d) => d.level === "error")).toEqual([]);
      return edl.video.find((t) => t.id === "footage")?.clips[0];
    };
    const clip = framed(0.158);
    expect(clip?.reframe?.keys.map((k) => [k.frame, k.value])).toEqual([[clip?.at, 0.158]]);
    expect(framed()?.reframe).toBeUndefined();
    // Inside the black line it keeps along an edge.
    expect(framed()?.transform.scale).toBe(1);
    expect(framed(undefined, 0.01)?.transform.scale).toBeGreaterThan(1 / 0.98);
  });

  it("the rules stop when `auto` is off, not what is asked for", () => {
    const s = set({ profile: "cinematic", said: [[LIST, 1]], seconds: 12, face: "none" });
    expect(run(s).edl.graphics).toEqual([]);
    const motionChoices = [choice(CHECKLIST, { wordFrom: 0, wordTo: 6 })];
    const { edl } = run({ ...s, ctx: { ...s.ctx, motionChoices } });
    expect(edl.graphics.map((g) => g.id)).toEqual(["claude-001"]);
    expect(edl.output.theme).toBe("cinema@1");
  });
});

describe("graphics that stay", () => {
  const V = "Ce n'est pas une voiture, c'est un bateau.";
  const title = (o: Partial<MotionChoice>): MotionChoice => ({
    content: { model: "headline", lines: [{ text: "Oui", voice: "display" }], align: "center" },
    origin: "manual",
    ...o,
  });

  it("a « A vs B » screen near what was asked for is still there the second time", () => {
    for (const atS of [1, 5.2, 9]) {
      const s = set({ said: [[V, 5]], seconds: 14, face: "none" });
      const ctx = { ...s.ctx, motionChoices: [title({ atS, durationS: 2 })] };
      const once = run({ edl: s.edl, ctx }).edl;
      // Covered by what was asked for, it goes; beside it, it stays.
      expect(once.graphics.map((g) => g.type).includes("versus"), `at ${atS}`).toBe(atS !== 5.2);
      expect(run({ edl: once, ctx }).edl).toEqual(once);
    }
  });

  it("a choice already there still takes the place of the automatic graphics it covers", () => {
    const s = set({ said: [[LIST, 1]], seconds: 12, face: "none" });
    const ctx = { ...s.ctx, motionChoices: [title({ atS: 1, durationS: 2 })] };
    const there = choreograph(s.edl, ctx, [], []).graphics;
    const auto = choreograph(s.edl, s.ctx, moments(s, [1]), []).graphics;
    expect(auto.map((g) => g.id)).toEqual(["auto-motion-001"]);
    const { graphics, diagnostics } = choreograph(s.edl, ctx, [], [...auto, ...there]);
    expect(graphics).toEqual(there);
    expect(diagnostics).toEqual([]);
  });

  it("made by hand, it is kept whatever its id", () => {
    const mine: NonNullable<Talk["graphics"]>[number] = {
      id: "auto-motion-001",
      type: "motion",
      origin: "manual",
      zone: "full",
      box: { x: 0.2, y: 0.2, w: 0.6, h: 0.6 },
      hides: [],
      cues: [35],
      fromFrame: 30,
      toFrame: 90,
      content: { model: "ring", percent: 50 },
    };
    const s = set({ said: [[LIST, 1]], seconds: 12, face: "none", graphics: [mine] });
    expect(run(s).edl.graphics).toEqual(s.edl.graphics);
    const motionChoices = [choice(CHECKLIST, { wordFrom: 0, wordTo: 6 })];
    const asked = run({ ...s, ctx: { ...s.ctx, motionChoices } });
    expect(asked.edl.graphics).toEqual(s.edl.graphics);
    expect(refused(asked.diagnostics)).toEqual(["motionChoices.0"]);
  });

  it("no « A vs B » screen during a transition, the teaser or footage", () => {
    const cut = (id: string) => [
      { id, source: "s", in: 0, out: 2.5, at: 0 },
      { id: "c2", source: "s", in: 2.5, out: 20, at: 75 },
    ];
    const versus = (o: Partial<Talk>) =>
      run(set({ said: [[V, 1.5]], seconds: 20, face: "none", ...o })).edl.graphics.filter(
        (g) => g.type === "versus",
      ).length;
    expect(versus({})).toBe(1);
    expect(versus({ clips: cut("cold-open") })).toBe(0);
    expect(versus({ overlays: [{ id: "o1", source: "b", in: 0, out: 2, at: 60 }] })).toBe(0);
    const transitions = [{ id: "t1", preset: "whip-pan@1", atFrame: 75, durationFrames: 8 }];
    expect(versus({ clips: cut("c1"), transitions })).toBe(0);
  });
});

describe("other languages", () => {
  const said = [["Wir haben heute 80 neue Kunden gewonnen.", 1]] as const;

  it("a number, a name or a quote from Claude that cannot be checked is refused", () => {
    const contents: [ChoiceContent, boolean][] = [
      [{ model: "ring", percent: 80 }, false],
      [{ model: "number", value: 80, decimals: 0, prefix: "", suffix: "" }, false],
      [
        {
          model: "chart",
          kind: "bars",
          unit: "",
          items: [80, 90].map((value) => ({ label: "Kunden", value })),
        },
        false,
      ],
      [{ model: "quote", quote: "neue Kunden", name: "Anna" }, false],
      [{ model: "lower-third", name: "Anna" }, false],
      [{ model: "phrase", text: "80 neue Kunden" }, false],
      [{ model: "phrase", text: "neue Kunden" }, true],
      [{ model: "checklist", items: ["heute", "Kunden"] }, true],
    ];
    const of = (content: ChoiceContent, language: string, origin: MotionChoice["origin"]) => {
      const s = set({ said, language, seconds: 8, face: "none" });
      const motionChoices = [choice(content, { wordFrom: 0, wordTo: 7, origin })];
      return choreograph(s.edl, { ...s.ctx, motionChoices }, [], []);
    };
    for (const [content, fine] of contents) {
      const what = JSON.stringify(content);
      const { graphics, diagnostics } = of(content, "de", "claude");
      expect(graphics.length, what).toBe(fine ? 1 : 0);
      if (!fine) expect(diagnostics[0]?.message, what).toMatch(/« de »/);
      expect(of(content, "de", "manual").graphics.length, what).toBe(1);
    }
    // In a language that is read, the same number is found.
    expect(of({ model: "ring", percent: 80 }, "fr", "manual").graphics).toHaveLength(1);
  });

  it("counters keep to the same rules: beside the face, never twice in a row, long enough", () => {
    const s = set({
      language: "es",
      face: { x: 0.28, y: 0.3, w: 0.44, h: 0.3 },
      seconds: 22,
      said: [
        ["Hemos gastado 5000 euros en total.", 1],
        ["Y luego 3000 euros mas.", 8],
        ["Al final tenemos 80 % de clientes.", 14],
      ],
    });
    const { edl } = run(s);
    expect(edl.graphics.map((g) => [g.id, g.type === "counter" && g.to])).toEqual([
      ["auto-counter-001", 5000],
    ]);
    const [g] = edl.graphics;
    expect((g?.toFrame ?? 0) - (g?.fromFrame ?? 0)).toBeGreaterThanOrEqual(1.2 * FPS);
    expect(g?.toFrame).toBeLessThanOrEqual((s.edl.captions[1]?.toFrame ?? 0) + 0.6 * FPS);
    wellPlaced(s, edl.graphics);
  });
});

describe("an animation that takes the frame", () => {
  const QUOTE = "Il faut filmer tous les jours sans jamais rien lâcher vraiment";
  const BIG = { x: 0.1, y: 0.05, w: 0.8, h: 0.9 };
  const full = (s: Set) => {
    const { edl, diagnostics } = run(s);
    expect(run({ edl, ctx: s.ctx }).edl).toEqual(edl);
    wellPlaced({ edl, ctx: s.ctx }, edl.graphics);
    return { g: motionOf(edl.graphics)[0], refused: refused(diagnostics), diagnostics };
  };
  const asked = (content: ChoiceContent, o: Partial<Talk> & { profile: string }) =>
    set({
      said: [[QUOTE, 1]],
      seconds: 10,
      face: BIG,
      ...o,
      ctx: { motionChoices: [choice(content, { wordFrom: 0, wordTo: 11, origin: "manual" })] },
    });
  const list = (n: number): ChoiceContent => ({
    model: "checklist",
    ...(n > 3 && { title: "Le programme" }),
    items: ["Filmer", "tous les jours", "lâcher", "vraiment", "encore"].slice(0, n),
  });

  it.each(["short", "long"])("%s: beside the captions that stay, on their larger side", (profile) => {
    const s = asked(list(3), { profile });
    const { g } = full(s);
    expect(g).toMatchObject({ zone: "full" });
    if (!g) return;
    const during = s.edl.captions.filter((c) => c.fromFrame < g.toFrame && g.fromFrame < c.toFrame);
    // Some of them only are hidden.
    expect(during.length).toBeGreaterThan(g.hides.length);
    const left = { ...s.edl, captions: during.filter((c) => !g.hides.includes(c.id)) };
    const zone = captionZone(left, s.ctx, g.fromFrame, g.toFrame) as Box;
    const whole = fullBox(s.ctx.profile);
    const above = zone.y - CAPTION_GAP - whole.y;
    const below = whole.y + whole.h - (zone.y + zone.h + CAPTION_GAP);
    expect(g.box.h).toBeCloseTo(Math.max(above, below), 9);
    expect([g.box.x, g.box.w]).toEqual([whole.x, whole.w]);
  });

  it.each(["short", "long"])("%s: no caption stays, the whole height", (profile) => {
    const none = asked(list(3), { profile });
    none.edl.captions = [];
    none.ctx.motionChoices = [choice(list(3), { atS: 1, durationS: 3, origin: "manual" })];
    expect(full(none).g).toMatchObject({ zone: "full", box: fullBox(none.ctx.profile) });
    // All of them hidden: they say what it shows.
    const all = asked({ model: "quote", quote: QUOTE, name: "Anna" }, { profile });
    const { g } = full(all);
    expect(g?.hides).toEqual(all.edl.captions.map((c) => c.id));
    expect(g).toMatchObject({ zone: "full", box: fullBox(all.ctx.profile) });
  });

  it.each(["short", "long"])(
    "%s: as wide as the interface leaves it, bar an eighth, near the middle",
    (profile) => {
      const { profile: p } = asked(list(3), { profile }).ctx;
      const safe = profileSafeArea(p);
      const box = fullBox(p);
      expect(box.w).toBeCloseTo(0.88 * (1 - safe.left - safe.right), 9);
      expect(box.x).toBeGreaterThanOrEqual(safe.left - 1e-9);
      expect(box.x + box.w).toBeLessThanOrEqual(1 - safe.right + 1e-9);
      expect(Math.abs(box.x + box.w / 2 - 0.5)).toBeLessThan(0.025);
    },
  );

  it("too little left beside the captions: refused, and it says so", () => {
    const middle = (content: ChoiceContent) => {
      const s = asked(content, { profile: "short" });
      s.edl.output.captions.placement = { anchor: "center", y: 0.45 };
      return full(s);
    };
    expect(middle(list(3)).g).toMatchObject({ zone: "full" });
    const { g, refused, diagnostics } = middle(list(5));
    expect(g).toBeUndefined();
    expect(refused).toEqual(["motionChoices.0"]);
    expect(diagnostics[0]?.message).toMatch(/captions|sous-titres/);
  });
});

describe("a hold cut short by what follows", () => {
  /** One line, its words at these frames. */
  const line = (text: string, frames: [number, number][], o: Partial<Talk>): Set => {
    const s = set({ said: [[text, 1]], seconds: 12, language: "en", face: CENTRE, ...o });
    const words = s.edl.captions.flatMap((c) => c.words);
    words.forEach((w, i) => {
      [w.fromFrame, w.toFrame] = frames[i] as [number, number];
    });
    for (const c of s.edl.captions) {
      c.fromFrame = c.words[0]?.fromFrame ?? 0;
      c.toFrame = c.words.at(-1)?.toFrame ?? 0;
    }
    return s;
  };
  const spans = (s: Set) => {
    const { edl } = run(s);
    expect(run({ edl, ctx: s.ctx }).edl).toEqual(edl);
    wellPlaced({ edl, ctx: s.ctx }, edl.graphics);
    return counted(edl.graphics).map((g) => [g.type, g.fromFrame, g.toFrame]);
  };
  /** A transition that starts on this frame. */
  const cutAt = (frame: number): Partial<Talk> => ({
    clips: [
      { id: "c1", source: "s", in: 0, out: (frame + 4) / FPS, at: 0 },
      { id: "c2", source: "s", in: (frame + 4) / FPS, out: 12, at: frame + 4 },
    ],
    transitions: [{ id: "t1", preset: "whip-pan@1", atFrame: frame + 4, durationFrames: 9 }],
  });
  const footageAt = (frame: number): Partial<Talk> => ({
    overlays: [{ id: "b1", source: "b", in: 0, out: 2, at: frame }],
  });

  it("a line that ends at a transition is gone when it starts, or hides it", () => {
    const ago = (from: number, to: number): [number, number][] => [
      [131, 136],
      [141, 145],
      [145, 148],
      [from, to],
    ];
    const at = (from: number, to: number) => spans(line("about two years ago.", ago(from, to), cutAt(160)));
    // Whole for 0.7 s before it leaves: the transition goes by behind it (gone at 160, « ago » was never seen).
    expect(at(150, 161)).toEqual([["title", 125, 189]]);
    // Behind it, only the background would move: the shot changes on a plain cut.
    const shown = (s: Set) => coveredPass.run(run(s).edl, s.ctx).edl.transitions;
    expect(shown(line("about two years ago.", ago(150, 161), cutAt(160)))).toEqual([]);
    // The same when it is asked for.
    const asked = line("about two years ago.", ago(150, 161), cutAt(160));
    const phrase = choice({ model: "phrase", text: "two years ago" }, { wordFrom: 0, wordTo: 4 });
    const titles = counted(run({ ...asked, ctx: { ...asked.ctx, motionChoices: [phrase] } }).edl.graphics);
    expect(titles.map((g) => [g.id, g.toFrame])).toEqual([["claude-001", 189]]);
    expect(at(150, 166)).toEqual([["title", 125, 189]]);
    expect(at(154, 160)).toEqual([["title", 125, 193]]);
    // Gone before a transition that leaves it whole long enough, its last words written a little ahead.
    const late = line("about two years ago.", ago(150, 161), cutAt(180));
    expect(spans(late)).toEqual([["title", 125, 180]]);
    expect(shown(late)).toHaveLength(1);
  });

  it("a line before footage leaves the face its time, and is not said across it", () => {
    const said: [number, number][] = [
      [112, 114],
      [121, 134],
      [140, 164],
      [169, 176],
    ];
    const at = (frame: number) => spans(line("it's been incredibly exciting.", said, footageAt(frame)));
    expect(at(260)).toEqual([["title", 106, 208]]);
    // Its last word written a little ahead; closer still, it would leave as soon as it is whole: none.
    expect(at(215)).toEqual([["title", 106, 194]]);
    expect(at(200)).toEqual([]);
    expect(at(172)).toEqual([]);
  });

  it("a counter too, as long as it has landed and can be read", () => {
    const at = (frame: number) =>
      spans(set({ said: [["On a dépensé 5000 euros en trois mois.", 4]], seconds: 12, ...cutAt(frame) }));
    const [[type, from = 0, to] = []] = at(300) as [string, number, number][];
    expect(type).toBe("counter");
    expect(at((to as number) - 10)).toEqual([["counter", from, (to as number) - 10]]);
    // In a little earlier, to be read all the same; then its figure would not be seen, and the
    // amount has its title (a Short has some), whose words come in sooner.
    expect(at(from + 30)).toEqual([["counter", from - 6, from + 30]]);
    expect(at(from + 25).map(([type]) => type)).toEqual(["title"]);
  });
});

/** Speech with an opposition, a list, numbers and strong lines, in an order drawn at random. */
it("60 edits drawn at random, with choices: well placed, and the same the second time", () => {
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const pick = <T>(a: readonly T[]) => a[Math.floor(random() * a.length)] as T;
  const FR = [
    "Ce n'est pas une voiture, c'est un bateau.",
    "Pas un sprint, mais un marathon.",
    LIST,
    "On a dépensé 5000 euros en trois mois.",
    "Et 80 % de nos clients sont fidèles.",
    "C'est la chose la plus importante de toute ma vie.",
    "On passe de 20 % à 65 % de clients fidèles.",
  ];
  const ES = [
    "Hemos gastado 5000 euros en total.",
    "Al final tenemos 80 % de clientes.",
    "Seguimos con calma.",
  ];
  const contents: ChoiceContent[] = [
    { model: "headline", lines: [{ text: "Oui", voice: "display" }], align: "center" },
    { model: "swap", prefix: "", options: ["un", "deux", "trois"], suffix: "" },
    { model: "annotate", text: "la chose", emphasis: "chose", note: "" },
    { model: "ring", percent: 80 },
    CHECKLIST,
    { model: "phrase", text: "la plus importante" },
  ];
  const placed: Record<string, number> = {};
  for (let k = 0; k < 60; k++) {
    const language = k % 6 === 5 ? "es" : "fr";
    const said: [string, number][] = [];
    let t = 0.5;
    while (t < 50) {
      const text = pick(language === "es" ? ES : FR);
      said.push([text, t]);
      t += text.split(" ").length / 4 + random() * 3;
    }
    const total = said.reduce((n, [text]) => n + text.split(" ").length, 0);
    const motionChoices = Array.from({ length: k % 5 }, () => {
      const wordFrom = Math.floor(random() * (total - 8));
      const at =
        random() < 0.4
          ? { atS: random() * 50, ...(random() < 0.6 && { durationS: 0.5 + random() * 3 }) }
          : { wordFrom, wordTo: wordFrom + 1 + Math.floor(random() * 7) };
      return choice(pick(contents), { ...at, origin: random() < 0.4 ? "manual" : "claude" });
    });
    const seconds = Math.ceil(t + 1);
    // Transitions and footage that cut the holds short.
    const cuts = k % 2 ? [8, 22, 36].map((at) => Math.round((at + random() * 6) * FPS)) : [];
    const overlays = [15, 29].map((at, i) => ({
      id: `b${i}`,
      source: "b",
      in: 0,
      out: 2,
      at: Math.round((at + random() * 5) * FPS),
    }));
    const s = set({
      profile: pick(["short", "long"]),
      language,
      said,
      seconds,
      clips: [0, ...cuts].map((at, i) => ({
        id: `c${i}`,
        source: "s",
        in: at / FPS,
        out: (cuts[i] ?? seconds * FPS) / FPS,
        at,
      })),
      transitions: cuts.map((atFrame, i) => ({
        id: `t${i}`,
        preset: "whip-pan@1",
        atFrame,
        durationFrames: 9,
      })),
      ...(k % 2 && { overlays }),
      face: pick([CENTRE, { x: 0.05, y: 0.1, w: 0.25, h: 0.35 }, "none", undefined] as const),
    });
    const ctx = { ...s.ctx, motionChoices };
    const once = run({ edl: s.edl, ctx }).edl;
    for (const g of once.graphics) placed[`${g.id.split("-")[0]} ${g.type}`] = 1;
    expect(run({ edl: once, ctx }).edl, `edit ${k}`).toEqual(once);
    expect(validateEdl(once).filter((d) => d.level === "error")).toEqual([]);
    wellPlaced({ edl: once, ctx }, once.graphics);
    const under = [
      ...cuts.map((f) => [f - 4, f + 5]),
      ...(k % 2 ? overlays.map((b) => [b.at, b.at + 60]) : []),
    ];
    for (const g of counted(once.graphics))
      for (const [from = 0, to = 0] of under) {
        // A title of a Short takes the frame: a transition may start and end behind it.
        const hidden = g.type === "title" && g.style === "full" && g.fromFrame <= from && to <= g.toFrame;
        expect(g.fromFrame < to && from < g.toFrame && !(hidden && to - from === 9), g.id).toBe(false);
      }
    // Choices added to a finished edit: asking again changes nothing either.
    const added = choreograph(once, ctx, [], once.graphics).graphics;
    expect(choreograph(once, ctx, [], added).graphics, `edit ${k}, choices`).toEqual(added);
  }
  // Everything this is about did come out.
  expect(Object.keys(placed)).toEqual(
    expect.arrayContaining(["auto versus", "auto counter", "auto motion", "claude motion", "manual motion"]),
  );
});

/** A title goes over the shot in a wide frame with room for it, in its place in a Short. */
const styleOf = (profile: string) => (profile === "long" ? "over" : "full");

describe("figures and titles at both ends, with a theme", () => {
  const MOON = { ctx: { illustrations: [{ term: "moon", file: "moon.jpg", topic: 2 }] } };
  const what = (graphics: readonly Graphic[]) =>
    [...graphics].sort((a, b) => a.fromFrame - b.fromFrame).map((g) => g.type);
  const only = (s: Set, type: Graphic["type"]) => {
    const { edl } = run(s);
    // Placed again, the same.
    expect(run({ edl, ctx: s.ctx }).edl).toEqual(edl);
    return edl.graphics.filter((g) => g.type === type);
  };
  const LEFT: Box = { x: 0.12, y: 0.2, w: 0.2, h: 0.45 };
  const FACES = [
    ["short", CENTRE],
    ["long", LEFT],
  ] as const;

  it.each(FACES)("%s: of two figures that compete, the amount of money", (profile, face) => {
    // The first alone has its counter; so close to the other, one of them must go.
    const at = (text: string) =>
      only(set({ said: [[text, 1]], seconds: 9, profile, face }), "counter").map(
        (g) => g.type === "counter" && `${g.prefix}${g.to}${g.suffix}`,
      );
    expect(at("On avait 300 clients dans cette salle.")).toEqual(["300"]);
    expect(at("On avait 300 clients et ça coûtait 700, 780 quelques dollars.")).toEqual(["780\u00a0$"]);
    expect(at("Ça coûtait 780 dollars et on avait 300 clients.")).toEqual(["780\u00a0$"]);
  });

  it("captions alone: the amount of money too, in the rhythm of the profile", () => {
    const s = set({ said: [["ON A 300 CLIENTS ET 780 EUROS", 1]], seconds: 12, face: CENTRE });
    s.ctx.analysis = { ...s.ctx.analysis, transcripts: undefined };
    for (const c of s.edl.captions) c.words = c.words.map(({ source: _, wordId: __, ...w }) => w);
    const [g, ...rest] = only(s, "counter");
    expect(g).toMatchObject({ id: "auto-counter-001", to: 780, suffix: " €" });
    expect(rest).toEqual([]);
    wellPlaced(s, g ? [g] : []);
  });

  it("writes no number on the forehead of a face shown in a window", () => {
    const face = { x: 0.1, y: 0.2, w: 0.8, h: 0.7 };
    const made = set({ said: [["Ça coûtait 780 dollars la minute.", 1]], seconds: 8, face });
    expect(run(made).edl.graphics.some((g) => g.type === "counter")).toBe(true);
    for (const c of made.edl.video[0]?.clips ?? []) {
      c.box = { x: 0, y: 0.09, w: 1, h: 0.59 };
      c.surround = "blur";
    }
    expect(run(made).edl.graphics.some((g) => g.type === "counter")).toBe(false);
  });

  it("a counter stands above the eyes when a tall frame has no room beside the face", () => {
    const at = (face: Box, text = "Ça coûtait 780 dollars la minute.", profile = "short") =>
      only(set({ said: [[text, 1]], seconds: 8, face, profile }), "counter")[0];
    const close = { x: 0.1, y: 0.2, w: 0.8, h: 0.5 };
    const eyes = close.y + 0.2 * close.h;
    const money = at(close);
    if (money?.type !== "counter") throw new Error("no counter");
    expect([money.x, money.y]).toEqual([0.5, 0.14 + 0.8 * money.sizeRel]);
    expect(money.y + money.sizeRel / 2).toBeLessThan(eyes);
    // With what it counts under it, smaller: still off the eyes.
    const long = at(close, "L'interview a duré 31 minutes.");
    if (long?.type !== "counter") throw new Error("no counter");
    expect(long.label).toBe("minutes");
    expect(long.y + 1.9 * long.sizeRel).toBeLessThanOrEqual(eyes);
    // A face at the very top: under the chin, clear of the captions; when it comes down to them, nothing.
    const high = { ...close, y: 0.02 };
    const under = set({
      said: [["Ça coûtait 780 dollars la minute.", 1]],
      seconds: 8,
      face: high,
      profile: "short",
    });
    const low = only(under, "counter");
    expect(low[0]?.type === "counter" && low[0].y - low[0].sizeRel / 2).toBeGreaterThan(high.y + high.h);
    wellPlaced(under, low);
    expect(at({ ...high, h: 0.62 })).toBeUndefined();
    // A wide frame has its sides.
    const beside = at(LEFT, undefined, "long");
    expect(beside?.type === "counter" && beside.x).toBeGreaterThan(0.5);
  });

  it.each(FACES)(
    "%s: a figure of the first seconds opens the edit, no picture before it",
    (profile, face) => {
      const later = ["Alors on est partis de là avec eux.", 9] as const;
      const opening = (first: string) =>
        set({ said: [[first, 1], later], seconds: 13, profile, face, ...MOON });
      const s = opening("On voit les mêmes 20-25 personnes.");
      const [title] = only(s, "title");
      expect(title).toMatchObject({ style: styleOf(profile), why: { note: "les mêmes 20-25 personnes" } });
      expect(what(run(s).edl.graphics)[0]).toBe("title");
      wellPlaced(s, run(s).edl.graphics);
      // Nothing worth a title there: the picture opens, as before.
      expect(what(run(opening("On était là.")).edl.graphics)[0]).toBe("image");
    },
  );

  it("the picture opens after all when the rhythm keeps that title out", () => {
    // By hand, too close to the title for the profile (3 s), not for the title itself.
    const s = set({
      said: [["On voit les mêmes 20-25 personnes.", 1]],
      seconds: 13,
      face: CENTRE,
      graphics: [{ id: "c", type: "counter", to: 8, fromFrame: 125, toFrame: 170 }],
      ...MOON,
    });
    expect(what(run(s).edl.graphics)).toEqual(["image", "counter"]);
  });

  it.each(FACES)("%s: the last words have their title, to the last frame", (profile, face) => {
    const end = (said: Talk["said"], graphics?: Talk["graphics"]) =>
      set({ said, seconds: 12, profile, face, ...(graphics && { graphics }) });
    const last = end([["On l'a payé deux fois.", 10.4]]);
    const [t] = only(last, "title");
    expect(t).toMatchObject({ style: styleOf(profile), toFrame: 12 * FPS });
    wellPlaced(last, run(last).edl.graphics);
    // Within the rhythm: not right after another animation, nor over a picture; as it leaves, yes.
    const by = (g: object) => only(end([["On l'a payé deux fois.", 9]], [g] as Talk["graphics"]), "title");
    const span = { fromFrame: 200, toFrame: 9 * FPS + 4 };
    expect(by({ id: "c", type: "counter", to: 8, ...span })).toEqual([]);
    expect(by({ id: "p", type: "pop", text: "MATELAS", ...span })[0]?.fromFrame).toBe(span.toFrame);
    expect(by({ id: "p", type: "pop", text: "MATELAS", ...span, toFrame: 300 })).toEqual([]);
  });

  it("in a Short a title takes the frame, whatever room there is off the face", () => {
    const said = [["On l'a payé deux fois.", 2]] as const;
    for (const face of ["none", CENTRE] as const)
      expect(only(set({ said, seconds: 6, face }), "title")).toMatchObject([{ style: "full" }]);
  });

  it("beside the speaker, a transition after the last word would be seen: no title", () => {
    const talk = {
      said: [["On l'a payé deux fois.", 5]] as const,
      seconds: 12,
      face: LEFT,
      profile: "long",
    } as const;
    const cut = (set(talk).edl.captions.at(-1)?.words.at(-1)?.toFrame as number) + 4;
    const clips = [
      { id: "a", source: "s", in: 0, out: cut / FPS, at: 0 },
      { id: "b", source: "s", in: cut / FPS, out: 12, at: cut },
    ];
    const transitions = [{ id: "t1", preset: "whip-pan@1", atFrame: cut, durationFrames: 9 }];
    for (const g of only(set({ ...talk, clips, transitions }), "title"))
      expect(g.toFrame).toBeLessThanOrEqual(cut - 4);
  });

  it("two titles in a row when they are far apart: a hole is worse", () => {
    const at = (second: number) =>
      only(
        set({
          said: [
            ["On l'a payé deux fois.", 1],
            ["On voit les mêmes 20-25 personnes.", second],
          ],
          seconds: 20,
          face: CENTRE,
        }),
        "title",
      );
    // 4.5 s in the profile, from the end of the first.
    expect(at(9)).toHaveLength(2);
    expect(at(6.2)).toHaveLength(1);
  });
});
