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
import { profileSafeArea, validateEdl } from "@cutkiller/core";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { beforeAll, describe, expect, it } from "vitest";
import { captionZone, choreograph, faceBoxes, graphicsPass, modelOf } from "../src";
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

/** Every rule of place, checked on the finished edit. */
function wellPlaced({ edl, ctx }: Set, graphics: readonly Graphic[]) {
  const safe = profileSafeArea(ctx.profile);
  for (const g of graphics) {
    const over =
      (g.type === "motion" && g.zone === "over" && g.box) ||
      (g.type === "title" && g.style === "over" && g.box);
    if (!over) continue;
    const box: Box = over;
    const hidden = g.type === "title" ? edl.captions.map((c) => c.id) : g.type === "motion" ? g.hides : [];
    const seen = { ...edl, captions: edl.captions.filter((c) => !hidden.includes(c.id)) };
    for (const face of faceBoxes(edl, ctx.analysis, g.fromFrame, g.toFrame) ?? [])
      expect(meet(box, face), `${g.id} on a face`).toBe(false);
    const captions = captionZone(seen, ctx, g.fromFrame, g.toFrame);
    expect(captions && meet(box, captions), `${g.id} on a caption`).not.toBe(true);
    expect(box.x).toBeGreaterThanOrEqual(safe.left - 1e-9);
    expect(box.y).toBeGreaterThanOrEqual(safe.top - 1e-9);
    expect(box.x + box.w).toBeLessThanOrEqual(1 - safe.right + 1e-9);
    expect(box.y + box.h).toBeLessThanOrEqual(1 - safe.bottom + 1e-9);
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
    expect(before.graphics.map((g) => g.type)).toEqual(["counter"]);
    expect(run({ edl: on.edl, ctx: { ...on.ctx, noMotion: true } }).edl).toEqual(before);
    // And with them, the theme is written and its colours are used.
    const after = run(on).edl;
    expect(after.output.theme).toBe("magazine@1");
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
  it("a face in the middle of a vertical frame: the list takes the frame, a phrase goes under the face", () => {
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
    expect(title).toMatchObject({ style: "over" });
    expect(title?.type === "title" && title.box?.y).toBeGreaterThan(CENTRE.y + CENTRE.h);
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

  it("the rules stop when `auto` is off, not what is asked for", () => {
    const s = set({ profile: "cinematic", said: [[LIST, 1]], seconds: 12, face: "none" });
    expect(run(s).edl.graphics).toEqual([]);
    const motionChoices = [choice(CHECKLIST, { wordFrom: 0, wordTo: 6 })];
    const { edl } = run({ ...s, ctx: { ...s.ctx, motionChoices } });
    expect(edl.graphics.map((g) => g.id)).toEqual(["claude-001"]);
    expect(edl.output.theme).toBe("cinema@1");
  });
});
