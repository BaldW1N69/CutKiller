import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { FONT_LOOKS } from "@cutkiller/core";
import { describe, expect, it } from "vitest";
import { applyLooks, loadProfile, PresetRegistry, REPO_ROOT, themeOf } from "../src";

const registry = await PresetRegistry.load();
const look = (name: string) => {
  const theme = themeOf(registry, FONT_LOOKS.find((l) => l.name === name)?.theme as string);
  const captions = registry.resolve(theme.captions as string);
  return { theme, captions, font: captions.params.font as { file: string; family: string } };
};

describe("looks: one pair of fonts per video", () => {
  it("ships four, each with its titles, captions and what it is for", () => {
    expect(FONT_LOOKS.map((l) => l.name)).toEqual(["editorial", "modern", "classic", "clean"]);
    const summary = FONT_LOOKS.map(({ name }) => {
      const { theme: t, font } = look(name);
      return [name, t.display.family, t.display.weight, font.family, t.marker, t.pace, t.tracking < -0.03];
    });
    expect(summary).toEqual([
      ["editorial", "Instrument Serif", 400, "Instrument Sans", true, "lively", false],
      ["modern", "Bricolage Grotesque", 800, "Manrope", true, "lively", false],
      ["classic", "DM Serif Display", 400, "IBM Plex Sans", false, "calm", false],
      ["clean", "Geist", 800, "Geist", false, "lively", true],
    ]);
    expect(look("editorial").theme.accentFont).toMatchObject({ family: "Instrument Serif", italic: true });
    for (const { name } of FONT_LOOKS) {
      expect(look(name).theme).toMatchObject({ text: "#FFFFFF", accent: "#FFE14D" });
      expect(look(name).captions.params).toMatchObject({ uppercase: false, strong: { fill: "#FFE14D" } });
    }
  });

  it("ships the caption fonts with their licence", () => {
    for (const { name } of FONT_LOOKS) {
      const file = join(REPO_ROOT, look(name).font.file);
      expect(existsSync(file), file).toBe(true);
      expect(existsSync(join(dirname(file), "OFL.txt")), file).toBe(true);
    }
  });

  it("is editorial by default for short and long", async () => {
    for (const id of ["short", "long"])
      expect((await loadProfile(id)).graphics.motion.theme).toBe("editorial@1");
  });

  it("applyLooks: a font look, an image look, both, or an error naming them", async () => {
    const short = await loadProfile("short");
    const modern = applyLooks(short, registry, "modern");
    expect(modern.graphics.motion).toMatchObject({ theme: "modern@1", themeChosen: true });
    expect(modern.color).toEqual(short.color);
    const both = applyLooks(short, registry, ["neon-80s,classic"]);
    expect(both.color).toMatchObject({ look: "neon-80s@1", lookChosen: true });
    expect(both.graphics.motion.theme).toBe("classic@1");
    // « clean » is both a grade and a pair of fonts.
    const clean = applyLooks(short, registry, "clean");
    expect([clean.color.look, clean.graphics.motion.theme]).toEqual(["clean@1", "clean-type@1"]);
    expect(applyLooks(short, registry, "noir").graphics.motion).toEqual(short.graphics.motion);
    const blue = applyLooks(short, registry, "modern,#0e5a7a").graphics.motion;
    expect(blue).toMatchObject({ theme: "modern@1", palette: "#0e5a7a" });
    expect(applyLooks(short, registry, "#0e5a7a,#ffc436").graphics.motion.palette).toBe("#0e5a7a,#ffc436");
    expect(() => applyLooks(short, registry, "vintage")).toThrow(/vintage.*editorial.*modern.*noir/s);
  });
});
