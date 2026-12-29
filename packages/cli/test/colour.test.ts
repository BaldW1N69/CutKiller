import type { ColourOf } from "@cutkiller/analyze";
import { describe, expect, it } from "vitest";
import { sourceSpace } from "../src/colour";

const seen = (over: Partial<ColourOf> = {}): ColourOf => ({
  space: "rec709",
  sure: true,
  flat: false,
  made: false,
  bits: 10,
  transfer: "bt709",
  primaries: "bt709",
  matrix: "bt709",
  range: "tv",
  ...over,
});

describe("what a film is converted from", () => {
  it("never converts a film already in Rec.709, unless forced", () => {
    expect(() => sourceSpace(seen(), undefined)).toThrow(/Rec\.709/);
    expect(() => sourceSpace(seen(), "slog3")).toThrow(/--force/);
    expect(() => sourceSpace(seen(), undefined, true)).toThrow(/Rec\.709/);
    expect(sourceSpace(seen(), "slog3", true)).toBe("slog3");
  });

  it("asks for the profile of a film that looks like log, and never guesses it", () => {
    expect(() => sourceSpace(seen({ flat: true, sure: false }), undefined)).toThrow(/--from/);
    expect(sourceSpace(seen({ flat: true, sure: false }), "vlog")).toBe("vlog");
  });

  it("follows the tags of an HDR film, against a wrong profile too", () => {
    expect(sourceSpace(seen({ space: "hlg" }), undefined)).toBe("hlg");
    expect(() => sourceSpace(seen({ space: "hlg" }), "slog3")).toThrow(/hlg/);
    expect(() => sourceSpace(seen({ space: "pq" }), "nope")).toThrow(/nope/);
  });

  it("never converts twice, even when forced", () => {
    expect(() => sourceSpace(seen({ made: true }), "slog3", true)).toThrow(/already|déjà/);
  });
});
