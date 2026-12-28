import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import { startAgain, windowsFonts } from "../src/windows-fonts";

it("starts again once, on Windows only", () => {
  expect(startAgain("win32", {})).toBe(true);
  expect(startAgain("win32", { ...windowsFonts })).toBe(false);
  expect(startAgain("linux", {})).toBe(false);
  expect(existsSync(windowsFonts.FONTCONFIG_FILE)).toBe(true);
});
