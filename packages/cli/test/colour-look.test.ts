import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ShotColour } from "@cutkiller/analyze";
import { PresetRegistry } from "@cutkiller/style";
import { describe, expect, it } from "vitest";
import { lookSaid } from "../src/colour-correct";
import { creativeLook, looksOf, propose, scenesOf, writeLooks } from "../src/colour-look";

const looks = looksOf(await PresetRegistry.load());
const shot = (over: Record<string, object> = {}, seconds = 2) =>
  ({
    from: 0,
    to: seconds,
    exposure: { status: "balanced" },
    white_balance: { status: "neutral", kind: "none" },
    saturation: { status: "natural", dominant: [] },
    contrast: { status: "normal" },
    skin: null,
    levels: { p50: 0.4 },
    ...over,
  }) as unknown as ShotColour;
const night = shot({ exposure: { status: "low_key" }, levels: { p50: 0.1 } }, 10);
const sunset = shot(
  {
    white_balance: { status: "warm", kind: "natural" },
    saturation: { status: "natural", dominant: [{ hue: "orange", share: 0.8 }] },
  },
  10,
);

describe("the look proposed for a film", () => {
  it("reads the scene in the measures", () => {
    expect(scenesOf(night)).toEqual(["night", "dark"]);
    expect(scenesOf(sunset)).toEqual(["day", "sunset"]);
    expect(scenesOf(shot({ skin: { lightness: 60 } }))).toContain("people");
  });

  it("goes with what the film shows, one for all its shots", () => {
    expect(propose([night, night], looks)[0]?.look).toBe("night-blue");
    const mixed = propose([sunset, shot()], looks);
    expect(new Set(mixed.map((c) => c.look)).size).toBe(1);
    expect(mixed[0]?.options).toHaveLength(4);
  });

  it("is lighter on a shot it does not suit, and softer on one already contrasted", () => {
    const [a, b, c] = propose(
      [night, shot(), shot({ contrast: { status: "strong" } })],
      looks,
      "night-blue:0.8",
    );
    expect([a?.strength, b?.strength]).toEqual([0.8, 0.4]);
    expect(c?.params?.contrast).toBeLessThan(0.1);
    expect(() => propose([night], looks, "sepia")).toThrow(/sepia.*night-blue/);
    expect(() => propose([night], looks, "warm:3")).toThrow();
  });

  it("is written once for the shots that share it, at its strength, or not at all", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ck-look-"));
    try {
      const warm = { look: "warm", strength: 0.5 };
      const out = await writeLooks({ a: warm, b: warm, c: { look: null, strength: 1 } }, looks, dir);
      expect(out.a).toBe(out.b);
      expect(out).not.toHaveProperty("c");
      const lines = (await readFile(out.a as string, "utf8")).trim().split("\n");
      expect(lines).toHaveLength(4 + 33 ** 3);
      expect(() => creativeLook({ look: "nope", strength: 1 }, looks)).toThrow(/nope/);
      expect(creativeLook({ look: "warm", strength: 1, params: { density: 0 } }, looks)?.density).toBe(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("says what a look spoils", () => {
    expect(lookSaid({ look: null, strength: 1 }, undefined)[0]?.level).toBe("fine");
    const said = lookSaid({ look: "low-key", strength: 0.6 }, { shadows: "warning", skin_tones: "pass" });
    expect(said.map((f) => f.level)).toEqual(["done", "look"]);
  });
});
