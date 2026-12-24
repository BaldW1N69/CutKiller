import type { Caption, StyleProfile, Transcript } from "@cutkiller/core";
import { parseEdl } from "@cutkiller/core";
import { loadProfile, PresetRegistry } from "@cutkiller/style";
import { createCanvas } from "canvas";
import { beforeAll, describe, expect, it } from "vitest";
import { CaptionTimeline, markStrong } from "../src";

let short: StyleProfile;
let registry: PresetRegistry;
beforeAll(async () => {
  [short, registry] = await Promise.all([loadProfile("short"), PresetRegistry.load()]);
});

const [W, H] = [540, 960];
const STYLE = "look-editorial@2.0.0";
const word = (text: string, fromFrame: number, o: object = {}) => ({
  text,
  fromFrame,
  toFrame: fromFrame + 8,
  line: 0,
  ...o,
});
const timeline = (words: object[], graphics: object[] = []) => {
  const parsed = parseEdl({
    version: "1.7.0",
    output: {
      ...{ format: "short", width: W, height: H, fps: 30, theme: "editorial@1" },
      ...{ video: { bitrateMbps: 8 }, audio: {} },
      captions: { safeArea: { top: 0, bottom: 0, left: 0.05, right: 0.05 }, placement: { x: 0.5, y: 0.5 } },
    },
    sources: { s: { path: "s.mp4", durationS: 9, hasAudio: false } },
    video: [{ id: "main", clips: [{ id: "c", source: "s", in: 0, out: 5, at: 0 }] }],
    captions: [{ id: "k1", style: STYLE, fromFrame: 0, toFrame: 60, words }],
    graphics,
  } as never);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  return new CaptionTimeline(parsed.edl, registry);
};
const picture = (t: CaptionTimeline, f: number, ground = "#ffffff") => {
  const ctx = createCanvas(W, H).getContext("2d");
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, W, H);
  t.draw(ctx, f);
  const { data } = ctx.getImageData(0, 0, W, H);
  return (x: number, y: number) => [...data.subarray(4 * (y * W + x), 4 * (y * W + x) + 3)] as number[];
};
const lum = (c: number[]) => {
  const [r = 0, g = 0, b = 0] = c.map((v) => (v / 255) ** 2.2);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

describe("captions in two voices", () => {
  it("brings each word when it is said, and never moves those already there", () => {
    const t = timeline([word("Bonjour", 0), word("Paris", 20)]);
    const [first, second] = t.placed[0]?.layout.words ?? [];
    const { cx, cy } = t.placed[0]?.layout ?? { cx: 0, cy: 0 };
    const changed = (f: number, w: { x: number; width: number; baseline: number } | undefined) => {
      const at = picture(t, f, "#000000");
      let n = 0;
      if (w)
        for (let x = Math.ceil(cx + w.x); x < cx + w.x + w.width; x++)
          for (let y = Math.round(cy + w.baseline) - 25; y < cy + w.baseline; y++)
            if ((at(x, y)[0] ?? 0) > 200) n++;
      return n;
    };
    expect(changed(12, second)).toBe(0);
    expect(changed(30, second)).toBeGreaterThan(50);
    expect(changed(12, first)).toBeGreaterThan(50);
    expect(changed(30, first)).toBe(changed(12, first));
    // It rises: known to the motion blur and to the checks.
    expect(t.velocityAt(20)).toBeGreaterThan(0.5);
    expect(t.velocityAt(40)).toBe(0);
  });

  it("sets the strong word in the font and the colour of the titles, larger", () => {
    const at = timeline([word("un", 0), word("honneur", 5, { strong: true })]).placed[0];
    expect(at?.layout.words[1]?.strong?.px).toBeGreaterThan(1.3 * (at?.layout.fontPx ?? 0));
    const t = timeline([word("un", 0), word("honneur", 5, { strong: true })]);
    const px = picture(t, 30, "#000000");
    let yellow = 0;
    for (let y = 400; y < 560; y++)
      for (let x = 0; x < W; x++) {
        const [r = 0, , b = 0] = px(x, y);
        if (r > 200 && b < 120) yellow++;
      }
    expect(yellow).toBeGreaterThan(100);
    // The lines of a screen without one stay at the same height.
    const none = timeline([word("un", 0), word("honneur", 5)]).placed[0];
    expect(none?.layout.words[0]?.baseline).toBeCloseTo(at?.layout.words[0]?.baseline ?? 0, 5);
  });

  it("keeps to one accent at a time: plain under an animation", () => {
    const counter = { id: "g", type: "counter", from: 0, to: 5, fromFrame: 10, toFrame: 50 };
    const t = timeline([word("un", 0), word("honneur", 5, { strong: true })], [counter]);
    expect(t.placed[0]?.layout.words.some((w) => w.strong)).toBe(false);
  });

  it("darkens the picture behind the letters, as much as it is bright: readable on white", () => {
    const t = timeline([word("Bonjour", 0)]);
    const { box } = t.placed[0]?.layout ?? { box: { x: 0, y: 0, w: 0, h: 0 } };
    const around = (ground: string) => {
      const px = picture(t, 30, ground);
      const seen: number[] = [];
      for (let y = Math.ceil(box.y); y < box.y + box.h; y++)
        for (let x = Math.ceil(box.x); x < box.x + box.w; x++) {
          // Within 3 px of a letter, not in one.
          if (lum(px(x, y)) > 0.8 || ![-4, 4].some((d) => lum(px(x + d, y)) > 0.95)) continue;
          seen.push(lum(px(x, y)));
        }
      return seen.sort((a, b) => a - b)[Math.floor(seen.length / 2)] ?? 1;
    };
    expect(1.05 / (around("#ffffff") + 0.05)).toBeGreaterThan(4.5);
    // On a dark picture it all but disappears.
    const grey = picture(t, 30, "#303030")(Math.round(box.x) - 12, Math.round(box.y + box.h / 2))[0] ?? 0;
    const white = picture(t, 30)(Math.round(box.x) - 12, Math.round(box.y + box.h / 2))[0] ?? 0;
    expect(0x30 - grey).toBeLessThan(255 - white);
  });
});

describe("the word a sentence leans on", () => {
  const said = (text: string, loud: string[] = []) => {
    const words = text.split(" ").map((t, i) => ({ text: t, start: i * 0.4, end: i * 0.4 + 0.3 }));
    const transcript = { language: "fr", model: "t", durationS: 60, words } as unknown as Transcript;
    const prosody = {
      words: words.map((w) => ({ rmsDb: loud.includes(w.text) ? -10 : -20, pitchSt: 0 })),
    } as never;
    const captions: Pick<Caption, "words">[] = [];
    for (let i = 0; i < words.length; i += 2)
      captions.push({
        words: words.slice(i, i + 2).map((w, k) => ({
          ...{ text: w.text.replace(/[.,]/g, ""), line: 0, source: "s", wordId: i + k },
          ...{ fromFrame: Math.round(w.start * 30), toFrame: Math.round(w.end * 30) },
        })),
      });
    const out = markStrong(captions, { transcripts: { s: transcript }, prosody: { s: prosody } }, short, 30);
    return out.flatMap((c) => c.words.filter((w) => w.strong).map((w) => w.text));
  };

  it("takes the one said louder, one a sentence", () => {
    const text = "Nous avons construit une fusée. Elle part demain matin tôt.";
    expect(said(text, ["construit", "demain"])).toEqual(["construit", "demain"]);
  });

  it("never stresses a filler, however loud", () => {
    expect(said("Alors dans avec pour cette donc.", ["Alors", "cette"])).toEqual([]);
  });

  it("spreads a few over a long sentence, one a screen at most", () => {
    const text = Array.from({ length: 30 }, (_, i) => `mot${i}`).join(" ");
    const found = said(text, ["mot2", "mot3", "mot12", "mot13", "mot24"]);
    expect(found.length).toBeGreaterThan(1);
    expect(found.length).toBeLessThanOrEqual(4);
  });
});
