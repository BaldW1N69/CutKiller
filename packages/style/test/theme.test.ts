import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { type FontRef, StyleProfileSchema, type ThemeParams } from "@cutkiller/core";
import { describe, expect, it } from "vitest";
import { listProfiles, loadProfile, PresetRegistry, REPO_ROOT, themeOf } from "../src";

const THEMES = ["magazine", "minimal", "cinema", "cinema-bold"];
const registry = await PresetRegistry.load();
const theme = (name: string) => themeOf(registry, `${name}@1`);

const luminance = (hex: string) => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/**
 * Whether a TrueType file maps a character to a glyph of its own (`cmap`, format 4).
 * Read from the file: on screen, the system would lend a glyph of another font.
 */
function hasGlyph(font: Buffer, code: number): boolean {
  const table = (tag: string) => {
    for (let i = 0; i < font.readUInt16BE(4); i++)
      if (font.toString("latin1", 12 + i * 16, 16 + i * 16) === tag) return font.readUInt32BE(20 + i * 16);
    throw new Error(`no ${tag} table`);
  };
  const cmap = table("cmap");
  for (let i = 0; i < font.readUInt16BE(cmap + 2); i++) {
    const at = cmap + font.readUInt32BE(cmap + 8 + i * 8);
    if (font.readUInt16BE(at) !== 4) continue;
    const segX2 = font.readUInt16BE(at + 6);
    for (let s = 0; s < segX2; s += 2) {
      if (font.readUInt16BE(at + 14 + s) < code) continue;
      const startAt = at + 16 + segX2 + s;
      const start = font.readUInt16BE(startAt);
      if (start > code) return false;
      const delta = font.readUInt16BE(startAt + segX2);
      const rangeAt = startAt + 2 * segX2;
      const range = font.readUInt16BE(rangeAt);
      if (range === 0) return ((code + delta) & 0xffff) !== 0;
      return font.readUInt16BE(rangeAt + range + 2 * (code - start)) !== 0;
    }
  }
  return false;
}

describe("themes", () => {
  it("ships four themes with their type, colours and pace", () => {
    const summary = (t: ThemeParams) => [
      t.display.family,
      t.display.weight,
      t.accentFont.family,
      t.accentFont.italic,
      t.tracking,
      t.leading,
      t.marker,
      t.pace,
    ];
    expect(Object.fromEntries(THEMES.map((n) => [n, summary(theme(n))]))).toEqual({
      magazine: ["Inter", 800, "Instrument Serif", true, -0.02, 1, true, "lively"],
      minimal: ["Inter", 500, "Inter", false, 0, 1.1, false, "calm"],
      cinema: ["Instrument Serif", 400, "Inter", false, -0.04, 0.9, false, "still"],
      "cinema-bold": ["Bebas Neue", 400, "Inter", false, -0.01, 0.9, false, "still"],
    });
    expect(theme("magazine")).toMatchObject({ text: "#FFFFFF", accent: "#FFE14D", background: "#111111" });
    expect(theme("cinema")).toMatchObject({ text: "#F4ECD2", accent: "#F4C95D", background: "#0B0B0D" });
  });

  it("refuses a preset that is not a theme, and says which", () => {
    expect(() => themeOf(registry, "noir@1")).toThrow(/noir@1/);
    expect(() => themeOf(registry, "nope@1")).toThrow(/nope@1/);
  });

  it("reads well: text on the background, and ink on the accent", () => {
    for (const name of THEMES) {
      const t = theme(name);
      expect(contrast(t.text, t.background), name).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.ink, t.accent), name).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("ships every font with its licence, and all the French characters", async () => {
    const fonts = new Map<string, FontRef>();
    for (const t of THEMES.map(theme)) for (const f of [t.display, t.accentFont]) fonts.set(f.file, f);
    expect(fonts.size).toBe(6);
    for (const file of fonts.keys()) {
      const path = join(REPO_ROOT, file);
      expect(existsSync(path), file).toBe(true);
      expect(await readFile(join(dirname(path), "OFL.txt"), "utf8")).toMatch(/SIL Open Font License/i);
      const bytes = await readFile(path);
      const missing = [..."àâäçéèêëîïôöùûüÿœæ€«»’ÀÉÇŒ0123456789,.%\u00a0"].filter(
        (c) => !hasGlyph(bytes, c.codePointAt(0) as number),
      );
      expect(missing, file).toEqual([]);
      expect(hasGlyph(bytes, 0xffff), file).toBe(false);
    }
  });
});

describe("graphics.motion of the profiles", () => {
  it("is off by default, without a theme", async () => {
    const { graphics, ...rest } = await loadProfile("short");
    expect(graphics.enabled).toBe(true);
    expect(StyleProfileSchema.parse(rest).graphics.motion).toEqual({
      auto: false,
      maxPerMin: 4,
      minSpacingS: 6,
    });
  });

  it("gives each profile its theme, and places animations only in short and long", async () => {
    const motion = Object.fromEntries(
      await Promise.all(
        (await listProfiles()).map(async (id) => [id, (await loadProfile(id)).graphics.motion] as const),
      ),
    );
    expect(motion.short).toEqual({ auto: true, theme: "editorial@1", maxPerMin: 8, minSpacingS: 3 });
    expect(motion.long).toEqual({ auto: true, theme: "editorial@1", maxPerMin: 4, minSpacingS: 6 });
    expect(motion.tutorial).toMatchObject({ auto: false, theme: "minimal@1" });
    expect(motion.cinematic).toMatchObject({ auto: false, theme: "cinema@1" });
    expect(motion["cinematic-short"]).toMatchObject({ auto: false, theme: "cinema@1" });
    for (const [id, m] of Object.entries(motion))
      expect(() => themeOf(registry, m.theme as string), id).not.toThrow();
  });
});
