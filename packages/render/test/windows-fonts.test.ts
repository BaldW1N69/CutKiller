import { expect, it } from "vitest";
import { fontConfig, mustStartAgain } from "../src/windows-fonts";

it("starts again once, on Windows only", () => {
  expect(mustStartAgain("win32", {})).toBe(true);
  expect(mustStartAgain("win32", { PANGOCAIRO_BACKEND: "fontconfig" })).toBe(false);
  expect(mustStartAgain("linux", {})).toBe(false);
});

it("shows the fonts of a folder with any name", () => {
  expect(fontConfig("C:\\Vidéos & co\\fonts", "C:\\c")).toContain("<dir>C:/Vidéos &amp; co/fonts</dir>");
});
