import { readdirSync } from "node:fs";
import { expect, it } from "vitest";
import { FONT_WIDTHS, replacedFonts } from "../src/index";
import { ASSETS_ROOT } from "../src/style";

it("draws every font of the program, none in the place of another", () => {
  expect(replacedFonts()).toEqual([]);
});

it("knows the width of every font of the program", () => {
  const files = readdirSync(`${ASSETS_ROOT}/assets/fonts`, { recursive: true }).map(String);
  const fonts = files.filter((f) => f.endsWith(".ttf")).map((f) => f.replaceAll("\\", "/").slice(0, -4));
  expect(Object.keys(FONT_WIDTHS).sort()).toEqual(fonts.sort());
});
