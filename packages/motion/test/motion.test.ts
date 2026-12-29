import {
  type Analysis,
  cleanScale,
  type Edl,
  type EdlInput,
  type JoinSide,
  type PassContext,
  parseEdl,
  type Word,
} from "@cutkiller/core";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { beforeAll, describe, expect, it } from "vitest";
import {
  applyGlitch,
  applyInvert,
  emphasisScores,
  MotionTimeline,
  motionPass,
  resolveTransitions,
} from "../src";

let registry: PresetRegistry;
let profile: Awaited<ReturnType<typeof loadProfile>>;
beforeAll(async () => {
  registry = await PresetRegistry.load();
  profile = await loadProfile("short");
});

const base = (transitions: EdlInput["transitions"] = []): EdlInput => ({
  version: "1.1.0",
  output: { format: "short", width: 1080, height: 1920, fps: 30, video: { bitrateMbps: 20 }, audio: {} },
  sources: { a: { path: "a.mp4", durationS: 10 }, b: { path: "b.mp4", durationS: 10 } },
  video: [
    {
      id: "main",
      clips: [
        { id: "A", source: "a", in: 0, out: 2, at: 0 },
        { id: "B", source: "b", in: 0, out: 2, at: 60 },
      ],
    },
  ],
  transitions,
});

const edlOf = (input: EdlInput) => {
  const r = parseEdl(input);
  if (!r.ok) throw new Error(JSON.stringify(r.diagnostics));
  return r.edl;
};

describe("MotionTimeline", () => {
  it("whip-pan : les deux plans bougent ensemble, image figée de l'autre côté de la coupe", () => {
    const edl = edlOf(base([{ id: "t", atFrame: 60, preset: "whip-pan@1", durationFrames: 9 }]));
    const tl = new MotionTimeline(edl, resolveTransitions(edl, registry));
    expect(tl.transitions[0]?.window).toEqual([56, 65]);
    const before = tl.layersAt(58);
    expect(before.map((l) => [l.clip.id, l.image])).toEqual([
      ["A", "live"],
      ["B", "first"],
    ]);
    const after = tl.layersAt(62);
    expect(after.map((l) => [l.clip.id, l.image])).toEqual([
      ["A", "last"],
      ["B", "live"],
    ]);
    // Continuity: the incoming picture always sits exactly one frame width right of the outgoing one.
    for (const t of [56, 58.3, 60, 63.7]) {
      const [a, b] = tl.layersAt(Math.floor(t)).map((l) => l.state(t));
      expect((b?.x ?? 0) - (a?.x ?? 0)).toBeCloseTo(1, 9);
    }
    expect(tl.velocityAt(60)).toBeGreaterThan(100);
    expect(tl.velocityAt(30)).toBe(0);
    expect(tl.layersAt(30).map((l) => l.clip.id)).toEqual(["A"]);
  });

  it("smooth-slide : le plan entrant glisse par-dessus le sortant figé, à partir de la coupe", () => {
    const edl = edlOf(base([{ id: "t", atFrame: 60, preset: "smooth-slide@1", durationFrames: 12 }]));
    const tl = new MotionTimeline(edl, resolveTransitions(edl, registry));
    expect(tl.layersAt(59).map((l) => l.clip.id)).toEqual(["A"]);
    const layers = tl.layersAt(60);
    expect(layers.map((l) => [l.clip.id, l.image])).toEqual([
      ["A", "last"],
      ["B", "live"],
    ]);
    expect(layers[1]?.state(60).x).toBeCloseTo(1, 6);
    expect(layers[1]?.state(72).x).toBeCloseTo(0, 6);
  });

  it("glitch-cut : intensité maximale sur la coupe, déterministe", () => {
    const edl = edlOf(base([{ id: "t", atFrame: 60, preset: "glitch-cut@1", durationFrames: 6 }]));
    const tl = new MotionTimeline(edl, resolveTransitions(edl, registry));
    expect(tl.glitchAt(50)).toBeUndefined();
    const peak = tl.glitchAt(59)?.intensity ?? 0;
    expect(peak).toBeGreaterThan(tl.glitchAt(57)?.intensity ?? 1);
    const frame = () => Buffer.from(Array.from({ length: 64 * 32 * 4 }, (_, i) => (i * 37) % 251));
    const a = frame();
    const b = frame();
    applyGlitch(a, 64, 32, 1, 42);
    applyGlitch(b, 64, 32, 1, 42);
    expect(a.equals(b)).toBe(true);
    expect(a.equals(frame())).toBe(false);
  });
});

describe("flash-invert (négatif)", () => {
  it("applyInvert laisse les bandes noires noires", () => {
    const frame = Buffer.alloc(4 * 4, 0);
    applyInvert(frame, 4);
    expect([0, 4, 8, 12].map((i) => frame[i])).toEqual([0, 255, 255, 0]);
  });

  it("applyInvert : négatif gris exact (BT.709), alpha inchangé", () => {
    // BGRA: white, black, pure red (half transparent).
    const frame = Buffer.from([255, 255, 255, 255, 0, 0, 0, 255, 0, 0, 255, 128]);
    applyInvert(frame);
    expect([...frame.subarray(0, 8)]).toEqual([0, 0, 0, 255, 255, 255, 255, 255]);
    const [b, g, r, a] = frame.subarray(8);
    expect([g, r, a]).toEqual([b, b, 128]);
    expect(Math.abs((b ?? 0) - 201)).toBeLessThanOrEqual(1);
  });

  it("à 24 i/s, 83 ms : la dernière image du plan sortant et la première du suivant, sans mouvement", () => {
    const input = base([{ id: "t", atFrame: 48, preset: "flash-invert@1", durationFrames: 2 }]);
    input.output.fps = 24;
    const clips = input.video[0]?.clips ?? [];
    (clips[1] as { at: number }).at = 48;
    const edl = edlOf(input);
    const tl = new MotionTimeline(edl, resolveTransitions(edl, registry));
    expect(tl.transitions[0]?.params).toEqual({ type: "invert", durationMs: 83 });
    const inverted = Array.from({ length: 96 }, (_, f) => f).filter((f) => tl.invertAt(f));
    expect(inverted).toEqual([47, 48]);
    expect(tl.layersAt(47).map((l) => [l.clip.id, l.image])).toEqual([["A", "live"]]);
    expect(tl.layersAt(48).map((l) => [l.clip.id, l.image])).toEqual([["B", "live"]]);
    expect(tl.velocityAt(47)).toBe(0);
    expect(tl.velocityAt(48)).toBe(0);
  });
});

describe("fondus (profils cinematic)", () => {
  it("cross-dissolve : l'entrant apparaît en fondu par-dessus le sortant, sans mouvement", () => {
    const edl = edlOf(base([{ id: "t", atFrame: 60, preset: "cross-dissolve@1", durationFrames: 15 }]));
    const tl = new MotionTimeline(edl, resolveTransitions(edl, registry));
    expect(tl.transitions[0]?.window).toEqual([53, 68]);
    const opacity = (f: number) => tl.layersAt(f).map((l) => [l.clip.id, l.image, l.state(f).opacity]);
    expect(opacity(53)).toEqual([
      ["A", "live", 1],
      ["B", "first", 0],
    ]);
    // A's rush goes on after its out point (10 s source): A keeps playing (handle);
    // B starts at its rush's first frame: no material before, its first picture holds.
    expect(tl.handles(edl.video[0]?.clips[0] as never)).toEqual({ head: 0, tail: 8 });
    expect(tl.handles(edl.video[0]?.clips[1] as never)).toEqual({ head: 0, tail: 0 });
    const mid = tl.layersAt(60);
    expect(mid.map((l) => [l.clip.id, l.image])).toEqual([
      ["A", "live"],
      ["B", "live"],
    ]);
    expect(mid[1]?.state(60.5).opacity).toBeCloseTo(0.5, 1);
    // Rising monotonically, never moving.
    let prev = -1;
    for (let f = 53; f < 68; f++) {
      const o = tl.layersAt(f)[1]?.state(f).opacity ?? 0;
      expect(o).toBeGreaterThanOrEqual(prev);
      prev = o;
      expect(tl.velocityAt(f)).toBe(0);
    }
    expect(tl.layersAt(68).map((l) => l.clip.id)).toEqual(["B"]);
  });

  it("cross-dissolve : poignées des deux côtés quand les rushes ont la matière, sinon image tenue", () => {
    const input = base([{ id: "t", atFrame: 60, preset: "cross-dissolve@1", durationFrames: 30 }]);
    const clips = input.video[0]?.clips ?? [];
    (clips[1] as { in: number; out: number }).in = 3;
    (clips[1] as { in: number; out: number }).out = 5;
    const edl = edlOf(input);
    const tl = new MotionTimeline(edl, resolveTransitions(edl, registry));
    const [a, b] = edl.video[0]?.clips ?? [];
    expect(tl.handles(a as never)).toEqual({ head: 0, tail: 15 });
    expect(tl.handles(b as never)).toEqual({ head: 15, tail: 0 });
    expect(tl.layersAt(50).map((l) => l.image)).toEqual(["live", "live"]);
    expect(tl.layersAt(70).map((l) => l.image)).toEqual(["live", "live"]);
    // Outgoing rush ending on its out point: no handle, its last picture holds.
    const short = base([{ id: "t", atFrame: 60, preset: "cross-dissolve@1", durationFrames: 30 }]);
    short.sources.a = { path: "a.mp4", durationS: 2 };
    const edl2 = edlOf(short);
    const tl2 = new MotionTimeline(edl2, resolveTransitions(edl2, registry));
    expect(tl2.layersAt(70).map((l) => [l.clip.id, l.image])).toEqual([
      ["A", "last"],
      ["B", "live"],
    ]);
  });

  it("dip-to-black : le sortant s'éteint, noir sur la coupe, l'entrant s'allume", () => {
    const edl = edlOf(base([{ id: "t", atFrame: 60, preset: "dip-to-black@1", durationFrames: 15 }]));
    const tl = new MotionTimeline(edl, resolveTransitions(edl, registry));
    const at = (f: number) =>
      tl.layersAt(f).map((l) => [l.clip.id, Math.round(l.state(f).opacity * 100) / 100]);
    expect(at(53)).toEqual([["A", 1]]);
    expect(at(59)[0]?.[0]).toBe("A");
    expect(at(60)[0]?.[0]).toBe("B");
    expect(at(60)[0]?.[1]).toBeLessThan(0.15);
    expect(at(67)[0]?.[1]).toBeGreaterThan(0.95);
  });
});

describe("motionPass", () => {
  const w = (text: string, start: number): Word => ({ text, start, end: start + 0.3, timing: "forced" });

  it("place un punch-in sur le mot le plus marqué, à un niveau différent du punch précédent", () => {
    const words = [
      "Alors",
      "ce",
      "métier",
      "est",
      "vraiment",
      "unique",
      "et",
      "on",
      "le",
      "fait",
      "bien",
    ].map((t, i) => w(t, 0.2 + i * 0.4));
    const flat = { rmsDb: -20, pitchSt: 5 };
    const analysis: Analysis = {
      sources: {},
      transcripts: { a: { language: "fr", model: "t", durationS: 10, words } },
      prosody: {
        a: { words: words.map((x) => (x.text === "vraiment" ? { rmsDb: -12, pitchSt: 9 } : flat)) },
      },
    };
    const edl = edlOf({
      ...base(),
      video: [
        {
          id: "main",
          clips: [
            {
              id: "A",
              source: "a",
              in: 0,
              out: 5,
              at: 0,
              why: { kind: "speech", wordIds: words.map((_, i) => i) },
            },
            { id: "B", source: "b", in: 0, out: 2, at: 150, transform: { scale: 1.06 } },
          ],
        },
      ],
    });
    const scores = emphasisScores(analysis.transcripts!.a!, analysis.prosody!.a, profile);
    expect(scores.indexOf(Math.max(...scores))).toBe(4);
    const { edl: out } = motionPass.run(edl, { analysis, profile, presets: registry });
    expect(out.keyframes).toHaveLength(1);
    const track = out.keyframes[0]!;
    expect(track).toMatchObject({
      target: "A.scale",
      role: "micro",
      why: { kind: "emphasis", wordIds: [4] },
    });
    // « vraiment » starts at 1.8 s = frame 54; the punch starts 2 frames earlier and lasts 200 ms.
    expect(track.keys.map((k) => k.frame)).toEqual([52, 58]);
    // 1.06 is the next static punch: the animated one must use another level.
    expect(track.keys[1]?.value).toBe(1.1);
    // Framed inside the black line of its rush, the shot still comes in on the word, to the same level.
    const lined = { path: "a.mp4", durationS: 10, hasVideo: true, hasAudio: true, darkEdge: 6 / 720 };
    const wide = structuredClone(edl);
    const shot = wide.video[0]!.clips[0]!;
    shot.transform.scale = cleanScale(lined.darkEdge);
    const inside = { ...analysis, sources: { a: lined } };
    const { edl: clean } = motionPass.run(wide, { analysis: inside, profile, presets: registry });
    expect(shot.transform.scale).toBeGreaterThan(1);
    expect(shot.transform.scale * (clean.keyframes[0]?.keys[1]?.value ?? 0)).toBeCloseTo(1.1, 3);
  });

  it("pose une transition à une rupture (changement de source), espacée, preset du profil", () => {
    const edl = edlOf(base());
    const { edl: out } = motionPass.run(edl, { analysis: { sources: {} }, profile, presets: registry });
    expect(out.transitions).toMatchObject([{ atFrame: 60, preset: "whip-pan@1.0.0", durationFrames: 9 }]);
    expect(parseEdl(out).ok).toBe(true);
  });

  it("format long : whip-pan dans une même caméra, slide seulement au changement de source", async () => {
    const long = await loadProfile("long");
    const edl = edlOf({
      ...base(),
      video: [
        {
          id: "main",
          clips: [
            { id: "A", source: "a", in: 0, out: 2, at: 0 },
            { id: "A2", source: "a", in: 4, out: 6, at: 60 },
            { id: "B", source: "b", in: 0, out: 10, at: 120 },
            { id: "C", source: "a", in: 7, out: 9, at: 420 },
          ],
        },
      ],
    });
    const { edl: out } = motionPass.run(edl, { analysis: { sources: {} }, profile: long, presets: registry });
    // Frame 60: same camera, 2 s removed → whip pan. Frame 120: too close (12 s spacing). Frame 420: new source → slide.
    expect(out.transitions.map((t) => [t.atFrame, t.preset])).toEqual([
      [60, "whip-pan@1.0.0"],
      [420, "smooth-slide@1.0.0"],
    ]);
  });
  it("cold open : glitch de retour au début après la phrase d'accroche, même sans rush retiré", async () => {
    const long = await loadProfile("long");
    const edl = edlOf({
      ...base(),
      video: [
        {
          id: "main",
          clips: [
            { id: "cold-open-001", source: "a", in: 6, out: 8, at: 0 },
            // Back to second 0 of the same rush: no « removed » material, too close for a section break.
            { id: "s02-001", source: "a", in: 0, out: 4, at: 60 },
            { id: "s02-002", source: "a", in: 4.5, out: 8, at: 180 },
          ],
        },
      ],
    });
    const { edl: out } = motionPass.run(edl, { analysis: { sources: {} }, profile: long, presets: registry });
    expect(out.transitions.map((t) => [t.atFrame, t.preset, t.why?.kind])).toEqual([
      [60, "glitch-cut@1.0.0", "cold-open"],
    ]);
  });

  describe("chosen from what moves on each side of the cut", () => {
    const side = (x: number): JoinSide => ({ camera: [x, 0], zoom: 0, subject: null });
    const run = async (name: string, seen: [number, number][], ask: Partial<PassContext> = {}) => {
      const shots = seen.length + 1;
      const edl = edlOf({
        ...base(),
        video: [
          {
            id: "main",
            clips: Array.from({ length: shots }, (_, k) => ({
              id: `C${k}`,
              source: k % 2 ? "b" : "a",
              in: 0,
              out: 4,
              at: k * 120,
            })),
          },
        ],
      });
      const joins = new Map(
        seen.map(([a, b], k) => [(k + 1) * 120, { before: side(a), after: side(b) }] as const),
      );
      const ctx = {
        analysis: { sources: {} },
        profile: await loadProfile(name),
        presets: registry,
        joins,
        ...ask,
      };
      return motionPass.run(edl, ctx).edl;
    };
    const placed = (edl: Edl) => edl.transitions.map((t) => [t.atFrame, t.preset.split("@")[0], t.direction]);

    it("passes the way both shots go, and draws it that way", async () => {
      const edl = await run("short", [[0.4, 0.5]]);
      expect(placed(edl)).toEqual([[120, "whip-pan", "right"]]);
      expect(resolveTransitions(edl, registry)[0]?.params).toMatchObject({
        type: "push",
        direction: "right",
      });
      expect(edl.transitions[0]?.why?.kind).toBe("join");
    });

    it("cuts straight between still shots and between opposite moves", async () => {
      expect(placed(await run("short", [[0, 0]]))).toEqual([]);
      expect(placed(await run("short", [[0.6, -0.6]]))).toEqual([]);
    });

    it("keeps the strongest of two that are too close", async () => {
      // 4 s apart, 5 at least in this profile.
      expect(
        placed(
          await run("short", [
            [0.4, 0],
            [-0.9, -0.9],
          ]),
        ),
      ).toEqual([[240, "whip-pan", "left"]]);
    });

    it("still blends the section breaks of a film, unless its two moves clash", async () => {
      expect(placed(await run("cinematic", [[0, 0]]))).toEqual([[120, "cross-dissolve", undefined]]);
      expect(placed(await run("cinematic", [[0.6, -0.6]]))).toEqual([]);
    });
  });
});
