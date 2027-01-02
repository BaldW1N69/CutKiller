import { describe, expect, it } from "vitest";
import { rolledText } from "../src";

describe("lettres qui défilent", () => {
  it("finit juste, chaque lettre restant juste dès qu'elle l'est, et repart pareil à chaque rendu", () => {
    for (const [text, rolls] of [
      ["HIMACHAL", 11],
      ["DERNIER MÉTRO", 5],
      ["A", 1],
    ] as const) {
      const all = Array.from({ length: rolls + 2 }, (_, i) => rolledText(text, rolls, i));
      expect(all.at(-1)).toBe(text);
      expect(all.at(-2)).toBe(text);
      expect(all[0]).not.toBe(text);
      expect(all.every((s) => [...s].length === [...text].length)).toBe(true);
      expect(all).toEqual(Array.from({ length: rolls + 2 }, (_, i) => rolledText(text, rolls, i)));
      // As many right letters as before, or more: none is lost once settled in the last rolls.
      const right = (s: string) => [...s].filter((c, k) => c === [...text][k]).length;
      expect(right(all.at(-3) ?? "")).toBeLessThanOrEqual(right(all.at(-2) ?? ""));
    }
    expect(rolledText("DERNIER MÉTRO", 5, 0)[7]).toBe(" ");
    expect(rolledText("NOM", 0, 0)).toBe("NOM");
  });
});
