import { parseEdl } from "@cutkiller/core";
import { loadProfile } from "@cutkiller/style";
import { describe, expect, it } from "vitest";
import { graphicsPass, oppositions } from "../src";

const words = (s: string) =>
  s.split(" ").map((text, i) => ({ text, fromFrame: i * 10, toFrame: i * 10 + 8 }));
const found = (lang: string, s: string) =>
  oppositions(words(s), lang, 30).map((o) => [o.left, o.right, o.winner ?? "-"]);

describe("oppositions (« A vs B »)", () => {
  it("reads « not X. It's Y », « X instead of Y » and « X vs Y »", () => {
    expect(found("en", "quantum computers are not faster cars. They're BOATS. A boat is fine.")).toEqual([
      ["faster cars", "boats", "right"],
    ]);
    expect(found("en", "Qubits aren't bits, they're waves of probability.")).toEqual([
      ["bits", "waves of probability", "right"],
    ]);
    expect(found("en", "We'll compare iPhone vs Android today.")).toEqual([["iphone", "android", "-"]]);
    expect(found("en", "I use jazz instead of lo-fi for my edits.")).toEqual([["jazz", "lo-fi", "left"]]);
  });

  it("reads the French turns", () => {
    expect(found("fr", "Ce n'est pas une voiture plus rapide, c'est un bateau.")).toEqual([
      ["voiture plus rapide", "bateau", "right"],
    ]);
    expect(found("fr", "Il ne faut pas couper au hasard mais sur le temps.")).toEqual([
      ["couper au hasard", "sur le temps", "right"],
    ]);
    expect(found("fr", "Je prends du jazz plutôt que du lo-fi.")).toEqual([["jazz", "lo-fi", "left"]]);
  });

  it("leaves sentences, « not only », plain negations and unknown languages alone", () => {
    expect(
      found("en", "Quantum computers aren't super computers. They aren't bigger, faster versions."),
    ).toEqual([]);
    expect(found("en", "This is not a sponsored section where I'm gonna tell you where to buy.")).toEqual([]);
    expect(found("en", "So it works, it's not broken. I swear.")).toEqual([]);
    expect(found("en", "It's not only fast but also cheap.")).toEqual([]);
    expect(found("fr", "Ce n'est pas grave, on continue.")).toEqual([]);
    expect(found("fr", "Ils n'ont pas de connexion satellite. C'est encore coupé du monde.")).toEqual([]);
    expect(found("fr", "Ce n'est pas de la chance, c'est du travail.")).toHaveLength(1);
    expect(found("de", "iPhone vs Android")).toEqual([]);
  });
});

describe("versus placement", () => {
  it("reads the punctuated transcript, times both halves and keeps clear of other graphics", async () => {
    const profile = await loadProfile("long");
    const said = "Quantum computers are not faster cars. They're boats. Later we say 5,000,000 again.".split(
      " ",
    );
    // Captions are styled for display: upper case, no punctuation. The transcript keeps it.
    const tw = said.map((text, i) => ({
      text,
      start: i * 0.5,
      end: i * 0.5 + 0.4,
      timing: "forced" as const,
    }));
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
      video: [{ id: "main", clips: [{ id: "c1", source: "s", in: 0, out: 20, at: 0 }] }],
      captions: [
        {
          id: "k1",
          style: "karaoke-pop@1",
          fromFrame: 0,
          toFrame: 600,
          words: said.map((t, i) => ({
            text: t.toUpperCase().replace(/[.,]/g, ""),
            fromFrame: i * 15,
            toFrame: i * 15 + 12,
            source: "s",
            wordId: i,
          })),
        },
      ],
    });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    const analysis = {
      sources: {},
      transcripts: { s: { language: "en", model: "t", durationS: 20, words: tw } },
    };
    const { edl, diagnostics } = graphicsPass.run(parsed.edl, { analysis, profile });
    const vs = edl.graphics.filter((g) => g.type === "versus");
    expect(
      vs.map((g) => g.type === "versus" && [g.left, g.right, g.winner, g.fromFrame, g.rightFrame]),
    ).toEqual([["faster cars", "boats", "right", 58, 105]]);
    const [g] = vs;
    // Stays a beat after « boats », within the profile's bounds.
    expect(g && (g.toFrame - g.fromFrame) / 30).toBeGreaterThanOrEqual(profile.graphics.versus.minDurationS);
    expect(g && (g.toFrame - g.fromFrame) / 30).toBeLessThanOrEqual(profile.graphics.versus.maxDurationS);
    expect(diagnostics.find((d) => d.code === "graphics.summary")?.message).toMatch(/1 A-vs-B|1 écran/);

    // Off in the profile: none.
    const off = {
      ...profile,
      graphics: { ...profile.graphics, versus: { ...profile.graphics.versus, enabled: false } },
    };
    expect(
      graphicsPass.run(parsed.edl, { analysis, profile: off }).edl.graphics.some((x) => x.type === "versus"),
    ).toBe(false);
    // Over a graphic already there (here a hand-placed one): skipped rather than stacked.
    const mine = parseEdl({
      ...parsed.edl,
      graphics: [{ id: "mine", type: "pop", text: "WOW", fromFrame: 60, toFrame: 80 }],
    });
    if (!mine.ok) throw new Error(JSON.stringify(mine.diagnostics));
    const again = graphicsPass.run(mine.edl, { analysis, profile }).edl;
    expect(again.graphics.filter((x) => x.type === "versus")).toEqual([]);
  });
});
