import { type Analysis, type EdlInput, parseEdl, type VideoClip, type Word } from "@cutkiller/core";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { beforeAll, describe, expect, it } from "vitest";
import { audioPass, envelopePeak, SFX_PREROLL_S, SfxParamsSchema, sfxTiming, synthesize } from "../src";

let registry: PresetRegistry;
let short: Awaited<ReturnType<typeof loadProfile>>;
let sparse: typeof short;
beforeAll(async () => {
  registry = await PresetRegistry.load();
  sparse = await loadProfile("short");
  // Every event has its sound here: what is tested is where each one lands.
  short = { ...sparse, audio: { ...sparse.audio, sfx: { ...sparse.audio.sfx, maxPerMin: undefined } } };
});

describe("effets sonores procéduraux", () => {
  const rate = 48_000;
  const sfx = () => registry.all().filter((p) => p.kind === "sfx" && p.params.type !== "sample");

  it("chaque preset sonne au même endroit à chaque rendu, impact là où il est annoncé", () => {
    expect(
      sfx()
        .map((p) => p.name)
        .sort(),
    ).toEqual([
      "glitch-burst",
      "impact-boom",
      "punch-tick",
      "riser",
      "whoosh",
      "whoosh-deep",
      "whoosh-soft",
      "whoosh-swipe",
    ]);
    for (const preset of sfx()) {
      const params = SfxParamsSchema.parse(preset.params);
      const a = synthesize(params, rate);
      const b = synthesize(params, rate);
      expect(a.samples).toEqual(b.samples);
      // Loudest instant (5 ms RMS) within 5 ms of the declared hit.
      const peak = envelopePeak(a.samples, rate);
      expect(Math.abs(peak - a.hitSample) / rate, preset.name).toBeLessThan(0.005);
      // Silent preroll, faded tail, peak at -1 dBFS.
      const pre = Math.round(SFX_PREROLL_S * rate);
      expect(Math.max(...a.samples.subarray(0, pre * 2).map(Math.abs))).toBe(0);
      expect(Math.abs(a.samples.at(-1) as number)).toBeLessThan(1e-6);
      let max = 0;
      for (const v of a.samples) max = Math.max(max, Math.abs(v));
      expect(20 * Math.log10(max)).toBeCloseTo(-1, 3);
      expect(a.samples.length / 2 / rate).toBeCloseTo(sfxTiming(params).lengthS, 3);
    }
  });
});

describe("passe audio", () => {
  const words = (spec: [string, number, number][]): Word[] =>
    spec.map(([text, start, end]) => ({ text, start, end, timing: "forced" }));

  function edlWithSpeech(ws: Word[], extra: Partial<EdlInput> = {}) {
    const edl = parseEdl({
      version: "1.3.0",
      output: { format: "short", width: 1080, height: 1920, fps: 30, video: { bitrateMbps: 20 }, audio: {} },
      sources: { a: { path: "a.mp4", durationS: 20 }, m: { path: "m.wav", durationS: 30, hasAudio: true } },
      video: [
        {
          id: "main",
          clips: [
            {
              id: "A",
              source: "a",
              in: 0,
              out: 10,
              at: 0,
              why: { kind: "speech", wordIds: ws.map((_, i) => i) },
            },
          ],
        },
      ],
      audio: [{ id: "music1", clips: [{ id: "m1", source: "m", in: 0, out: 10, at: 0 }] }],
      ...extra,
    });
    if (!edl.ok) throw new Error(JSON.stringify(edl.diagnostics));
    const analysis: Analysis = {
      sources: {},
      transcripts: { a: { language: "fr", model: "t", durationS: 20, words: ws } },
    };
    return { edl: edl.edl, analysis };
  }

  it("baisse la musique sous la parole et fusionne les pauses courtes", () => {
    // Two phrases 0.3 s apart (merged), then a 3 s pause, then a third phrase.
    const ws = words([
      ["un", 1, 1.4],
      ["deux", 1.7, 2.2],
      ["trois", 5.2, 5.8],
    ]);
    const { edl, analysis } = edlWithSpeech(ws);
    const out = audioPass.run(edl, { analysis, profile: short, presets: registry }).edl;
    const duck = out.audio[0]?.clips[0]?.duck ?? [];
    const hold = Math.round((short.audio.duck.holdMs / 1000) * 30);
    expect(duck.map((d) => [d.fromFrame, d.toFrame])).toEqual([
      [30, 66 + hold],
      [156, 174 + hold],
    ]);
    expect(duck[0]).toMatchObject({ depthDb: -15, attackMs: 100, releaseMs: 300 });
    expect(out.output.audio).toMatchObject({ targetLufs: -14, truePeakDbtp: -1.5, musicBedLu: -5 });
  });

  it("cale l'impact de chaque SFX exactement sur sa transition ou son punch-in", () => {
    const { edl, analysis } = edlWithSpeech([], {
      video: [
        {
          id: "main",
          clips: [
            { id: "A", source: "a", in: 0, out: 3, at: 0 },
            { id: "B", source: "a", in: 4, out: 7, at: 90 },
          ],
        },
      ],
      transitions: [{ id: "t1", atFrame: 90, preset: "whip-pan@1", durationFrames: 9 }],
      keyframes: [
        {
          target: "B.scale",
          role: "micro",
          preset: "zoom-punch@1",
          keys: [
            { frame: 92, value: 1 },
            { frame: 98, value: 1.1, ease: { spring: { stiffness: 1310, damping: 50, mass: 1 } } },
          ],
          why: { kind: "emphasis", wordIds: [0] },
        },
      ],
    });
    const out = audioPass.run(edl, { analysis, profile: short, presets: registry }).edl;
    const fx = out.audio.filter((t) => t.id.startsWith("sfx")).flatMap((t) => t.clips);
    expect(fx.map((c) => [c.asset, c.syncTo])).toEqual([
      ["air-short@1.0.0", "transition:t1"],
      ["soft-drop@1.0.0", "keyframes:B.scale"],
    ]);
    // The whoosh (0.5 s, ends on frame 97) overlaps the punch 2 frames after the cut: second track.
    expect(out.audio.filter((t) => t.id.startsWith("sfx")).map((t) => t.id)).toEqual(["sfx1", "sfx2"]);
    for (const [c, frame] of [
      [fx[0], 90],
      [fx[1], 92],
    ] as const) {
      const { hitS } = sfxTiming(SfxParamsSchema.parse(registry.resolve(c?.asset as string).params));
      expect((c?.at as number) + (hitS - (c?.in as number)) * 30).toBeCloseTo(frame, 3);
      expect(c?.in).toBeGreaterThanOrEqual(0);
      expect(c?.in).toBeLessThan(SFX_PREROLL_S); // only silence is trimmed
    }
  });

  it("pose un riser puis un impact sur chaque changement de section éditoriale", () => {
    const { edl, analysis } = edlWithSpeech([], {
      video: [
        {
          id: "main",
          clips: [
            { id: "s01-001", source: "a", in: 0, out: 3, at: 0 },
            { id: "s01-002", source: "a", in: 3, out: 5, at: 90 },
            { id: "s02-001", source: "a", in: 12, out: 15, at: 150 },
          ],
        },
      ],
    });
    const out = audioPass.run(edl, { analysis, profile: short, presets: registry }).edl;
    const fx = out.audio.filter((t) => t.id.startsWith("sfx")).flatMap((t) => t.clips);
    expect(fx.map((c) => [c.asset, c.syncTo])).toEqual([
      ["rise-short@1.0.0", "cut:s02-001"],
      ["deep-boom@1.0.0", "cut:s02-001"],
    ]);
    for (const c of fx) {
      const { hitS } = sfxTiming(SfxParamsSchema.parse(registry.resolve(c.asset as string).params));
      expect(c.at + (hitS - c.in) * 30).toBeCloseTo(150, 3);
    }
  });

  it("après un cold open, seul le retour au début est un changement de section", () => {
    const { edl, analysis } = edlWithSpeech([], {
      video: [
        {
          id: "main",
          clips: [
            { id: "cold-open-001", source: "a", in: 12, out: 14, at: 0 },
            { id: "s02-001", source: "a", in: 0, out: 3, at: 60 },
            { id: "s03-001", source: "a", in: 4, out: 6, at: 150 },
          ],
        },
      ],
    });
    const out = audioPass.run(edl, { analysis, profile: short, presets: registry }).edl;
    const fx = out.audio.filter((t) => t.id.startsWith("sfx")).flatMap((t) => t.clips);
    expect(fx.map((c) => c.syncTo)).toEqual(["cut:s02-001", "cut:s02-001"]);
  });

  it("les passages gardés par le ménage se raccordent sans SFX de section, sauf le retour du cold open", () => {
    const clips = [
      { id: "t01-001", source: "a", in: 2, out: 5, at: 0 },
      { id: "t02-001", source: "a", in: 9, out: 12, at: 90 },
    ];
    const plain = edlWithSpeech([], { video: [{ id: "main", clips }] });
    const fx = (e: typeof plain) =>
      audioPass
        .run(e.edl, { analysis: e.analysis, profile: short, presets: registry })
        .edl.audio.filter((t) => t.id.startsWith("sfx"))
        .flatMap((t) => t.clips.map((c) => c.syncTo));
    expect(fx(plain)).toEqual([]);
    const teased = edlWithSpeech([], {
      video: [
        {
          id: "main",
          clips: [
            { id: "cold-open-001", source: "a", in: 12, out: 14, at: 0 },
            { id: "t01-001", source: "a", in: 2, out: 5, at: 60 },
            { id: "t02-001", source: "a", in: 9, out: 12, at: 150 },
          ],
        },
      ],
    });
    expect(fx(teased)).toEqual(["cut:t01-001", "cut:t01-001"]);
  });

  it("les images entrent sur des sons qui changent, jamais deux fois le même à la suite", () => {
    const pic = (id: string, from: number) => ({
      id,
      type: "image" as const,
      src: "p.jpg",
      fromFrame: from,
      toFrame: from + 40,
    });
    const { edl, analysis } = edlWithSpeech([], {
      graphics: [pic("i1", 10), pic("i2", 60), pic("i3", 110), pic("i4", 160)],
    });
    const out = audioPass.run(edl, { analysis, profile: short, presets: registry }).edl;
    const fx = out.audio.filter((t) => t.id.startsWith("sfx")).flatMap((t) => t.clips);
    const sounds = [...fx].sort((x, y) => x.at - y.at).map((c) => c.asset);
    expect(sounds).toEqual(["air-short@1.0.0", "air-reverse@1.0.0", "air-quick@1.0.0", "air-short@1.0.0"]);
  });

  it("une vidéo posée sur un mot-clé entre avec un des mêmes sons, à son tour", () => {
    const { edl, analysis } = edlWithSpeech([], {
      graphics: [{ id: "i1", type: "image", src: "p.jpg", fromFrame: 10, toFrame: 50 }],
    });
    const source = Object.keys(edl.sources)[0] as string;
    const withFootage = {
      ...edl,
      video: [
        ...edl.video,
        {
          id: "footage",
          clips: [{ ...(edl.video[0]?.clips[0] as VideoClip), id: "f1", source, at: 90, in: 0, out: 1 }],
        },
      ],
    };
    const out = audioPass.run(withFootage, { analysis, profile: short, presets: registry }).edl;
    const fx = out.audio.filter((t) => t.id.startsWith("sfx")).flatMap((t) => t.clips);
    expect(fx.map((c) => [c.asset, c.syncTo])).toEqual([
      ["air-short@1.0.0", "graphic:i1"],
      ["air-reverse@1.0.0", "cut:f1"],
    ]);
  });

  it("un écran A vs B fait deux whooshs : une moitié, puis l'autre sur son mot", () => {
    const { edl, analysis } = edlWithSpeech([], {
      graphics: [
        { id: "vs", type: "versus", left: "a", right: "b", fromFrame: 30, toFrame: 120, rightFrame: 60 },
      ],
    });
    const out = audioPass.run(edl, { analysis, profile: short, presets: registry }).edl;
    const fx = out.audio.filter((t) => t.id.startsWith("sfx")).flatMap((t) => t.clips);
    expect(fx.map((c) => [c.asset, c.syncTo])).toEqual([
      ["air-short@1.0.0", "graphic:vs"],
      ["air-short@1.0.0", "graphic:vs#right"],
    ]);
    for (const [c, frame] of [
      [fx[0], 30],
      [fx[1], 60],
    ] as const) {
      const { hitS } = sfxTiming(SfxParamsSchema.parse(registry.resolve(c?.asset as string).params));
      expect((c?.at as number) + (hitS - (c?.in as number)) * 30).toBeCloseTo(frame, 3);
    }
  });

  describe("animations (graphismes motion)", () => {
    const swap = (id: string, from: number, cues = [from, from + 45]) => ({
      id,
      type: "motion" as const,
      fromFrame: from,
      toFrame: from + 90,
      content: { model: "swap" as const, options: ["un", "deux", "trois"].slice(0, cues.length) },
      cues,
      zone: "over" as const,
      box: { x: 0.1, y: 0.5, w: 0.8, h: 0.3 },
      origin: "rules" as const,
      hides: [],
    });
    const run = (graphics: NonNullable<EdlInput["graphics"]>, profile = short) => {
      const { edl, analysis } = edlWithSpeech([], { graphics });
      return audioPass.run(edl, { analysis, profile, presets: registry }).edl;
    };
    const fxOf = (out: ReturnType<typeof run>) =>
      out.audio
        .filter((t) => t.id.startsWith("sfx"))
        .flatMap((t) => t.clips)
        .sort((x, y) => x.at - y.at);
    const hitFrame = (c: ReturnType<typeof fxOf>[number]) => {
      const { hitS } = sfxTiming(SfxParamsSchema.parse(registry.resolve(c.asset as string).params));
      return c.at + (hitS - c.in) * 30;
    };
    const withMotionSfx = (motion: typeof short.audio.sfx.motion) => ({
      ...short,
      audio: { ...short.audio, sfx: { ...short.audio.sfx, motion } },
    });

    it("2 sons au plus par animation : à l'entrée puis au temps fort", () => {
      const fx = fxOf(run([swap("m1", 30, [30, 50, 75])]));
      expect(fx.map((c) => c.syncTo)).toEqual(["graphic:m1", "graphic:m1"]);
      expect(fx.map((c) => Math.round(hitFrame(c)))).toEqual([30, 75]);
    });

    it("un seul son quand le temps fort est absent ou trop près de l'entrée", () => {
      const quote = {
        ...swap("m1", 30),
        content: { model: "quote" as const, quote: "a", name: "b" },
        cues: [],
      };
      for (const g of [quote, swap("m1", 30, [30, 33])])
        expect(fxOf(run([g])).map((c) => Math.round(hitFrame(c)))).toEqual([30]);
    });

    it("les sons d'une famille alternent d'une animation à l'autre, dans l'ordre du montage", () => {
      const graphics = [swap("m2", 150), swap("m1", 30)];
      const out = run(graphics);
      const sounds = (id: string) =>
        fxOf(out)
          .filter((c) => c.syncTo === `graphic:${id}`)
          .map((c) => c.asset);
      const family = short.audio.sfx.motion?.text ?? [];
      expect(family.length).toBeGreaterThanOrEqual(2);
      expect(sounds("m1")[0]).not.toBe(sounds("m2")[0]);
      expect(sounds("m1")[1]).not.toBe(sounds("m2")[1]);
      expect(run(graphics)).toEqual(out);
    });

    it("champ ou famille absents : aucun son, et les autres pistes restent celles d'aujourd'hui", () => {
      const pic = { id: "i1", type: "image" as const, src: "p.jpg", fromFrame: 200, toFrame: 240 };
      for (const motion of [undefined, { number: ["punch-tick@1"] }]) {
        const profile = withMotionSfx(motion);
        expect(fxOf(run([swap("m1", 30)], profile))).toEqual([]);
        expect(run([swap("m1", 30), pic], profile).audio).toEqual(run([pic], profile).audio);
      }
      // Without a motion graphic, the field changes nothing.
      expect(run([pic]).audio).toEqual(run([pic], withMotionSfx(undefined)).audio);
    });

    it("les animations ne décalent pas le tour des sons d'image", () => {
      const pic = (id: string, from: number) => ({
        id,
        type: "image" as const,
        src: "p.jpg",
        fromFrame: from,
        toFrame: from + 40,
      });
      const fx = fxOf(run([pic("i1", 10), swap("m1", 60), pic("i2", 200)]));
      expect(fx.filter((c) => /^graphic:i/.test(c.syncTo ?? "")).map((c) => c.asset)).toEqual([
        "air-short@1.0.0",
        "air-reverse@1.0.0",
      ]);
    });
  });

  describe("moments forts seulement", () => {
    /** 40 s: a cut with a transition every 2 s, and words popping in at these frames. */
    const run = (pops: number[], profile = sparse) => {
      const cuts = Array.from({ length: 20 }, (_, k) => k * 60);
      const { edl, analysis } = edlWithSpeech([], {
        sources: { a: { path: "a.mp4", durationS: 60 } },
        audio: [],
        video: [
          {
            id: "main",
            clips: cuts.map((at, k) => ({ id: `c${k}`, source: "a", in: at / 30, out: at / 30 + 2, at })),
          },
        ],
        transitions: cuts
          .slice(1)
          .map((atFrame, k) => ({ id: `t${k}`, preset: "glitch-cut@1", atFrame, durationFrames: 6 })),
        graphics: pops.map((f, k) => ({
          id: `g${k}`,
          type: "pop",
          text: "OUI",
          fromFrame: f,
          toFrame: f + 40,
        })),
      });
      const out = audioPass.run(edl, { analysis, profile, presets: registry }).edl;
      return out.audio
        .filter((t) => t.id.startsWith("sfx"))
        .flatMap((t) => t.clips)
        .sort((x, y) => x.at - y.at);
    };

    it("5 ou 6 sons pour 40 s, à 4 s au moins les uns des autres, au lieu d'un par événement", () => {
      expect(run([], short)).toHaveLength(19);
      const fx = run([]);
      expect(fx.length).toBeGreaterThanOrEqual(4);
      expect(fx.length).toBeLessThanOrEqual(6);
      // When it is heard (transition t<k>, at the (k + 1)th cut), not when its file starts.
      const heard = fx.map((c) => {
        const k = /^transition:t(\d+)$/.exec(c.syncTo ?? "")?.[1];
        expect(k, c.syncTo).toBeDefined();
        return (Number(k) + 1) * 60;
      });
      for (const [k, at] of heard.entries())
        if (k > 0) expect(at - (heard[k - 1] ?? 0)).toBeGreaterThanOrEqual(4 * 30);
    });

    it("jamais deux fois de suite le même souffle, animations et images confondues", () => {
      const image = (id: string, from: number) => ({
        id,
        type: "image" as const,
        src: "i.png",
        fromFrame: from,
        toFrame: from + 45,
      });
      const quote = {
        id: "q",
        type: "motion" as const,
        fromFrame: 200,
        toFrame: 290,
        content: { model: "quote" as const, quote: "Un mot", name: "Lui" },
        cues: [],
        zone: "full" as const,
        box: { x: 0.1, y: 0.2, w: 0.8, h: 0.5 },
        origin: "rules" as const,
        hides: [],
      };
      const { edl, analysis } = edlWithSpeech([], {
        sources: { a: { path: "a.mp4", durationS: 20 } },
        audio: [],
        graphics: [image("i1", 0), quote],
      });
      const [first, second] = sparse.audio.sfx.image as string[];
      const sfx = { ...sparse.audio.sfx, maxPerMin: 20, motion: { card: [first as string] } };
      const profile = { ...sparse, audio: { ...sparse.audio, sfx } };
      const clips = audioPass
        .run(edl, { analysis, profile, presets: registry })
        .edl.audio.flatMap((t) => t.clips)
        .sort((x, y) => x.at - y.at);
      expect(clips.map((c) => c.asset?.split("@")[0])).toEqual([first, second].map((x) => x?.split("@")[0]));
    });

    it("deux titres séparés par un autre son n'ont pas le même", () => {
      const quote = (id: string, from: number) => ({
        id,
        type: "motion" as const,
        fromFrame: from,
        toFrame: from + 60,
        content: { model: "quote" as const, quote: "Un mot", name: "Lui" },
        cues: [],
        zone: "full" as const,
        box: { x: 0.1, y: 0.2, w: 0.8, h: 0.5 },
        origin: "rules" as const,
        hides: [],
      });
      const pop = { id: "g", type: "pop" as const, text: "OUI", fromFrame: 125, toFrame: 160 };
      const { edl, analysis } = edlWithSpeech([], {
        audio: [],
        graphics: [quote("a", 0), pop, quote("b", 239)],
      });
      // A single card is left after the budget each time: its family starts over from its first sound.
      const sfx = {
        ...sparse.audio.sfx,
        maxPerMin: 20,
        minSpacingS: 3,
        motion: { card: ["paper-flip@1", "soft-drop@1"] },
      };
      const refs = audioPass
        .run(edl, { analysis, profile: { ...sparse, audio: { ...sparse.audio, sfx } }, presets: registry })
        .edl.audio.flatMap((t) => t.clips)
        .sort((x, y) => x.at - y.at)
        .map((c) => c.asset?.split("@")[0]);
      expect(refs).toHaveLength(3);
      expect(refs[0]).not.toBe(refs[2]);
    });

    it("ce qui se lit passe avant les mouvements d'image", () => {
      const heard = run([310, 610, 910]).map((c) => c.syncTo);
      expect(heard).toEqual(expect.arrayContaining(["graphic:g0", "graphic:g1", "graphic:g2"]));
      // Too close to another one: the first is heard.
      expect(run([310, 370]).filter((c) => c.syncTo?.startsWith("graphic"))).toHaveLength(1);
    });
  });

  it("refuse un clip audio sans source ni asset", () => {
    const { edl } = edlWithSpeech([]);
    const r = parseEdl({ ...edl, audio: [{ id: "x", clips: [{ id: "x1", in: 0, out: 1, at: 0 }] }] });
    expect(r.ok).toBe(false);
    expect(r.diagnostics.map((d) => d.code)).toContain("audio.source");
  });
});
