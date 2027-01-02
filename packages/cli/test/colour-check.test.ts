import type { CheckedShot, ColourIssue, Corrections } from "@cutkiller/analyze";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { advice, checkPage, checkVerdict, eyeOf } from "../src/colour-check";

const issue = (type: string, severity: "high" | "medium", more: Partial<ColourIssue> = {}): ColourIssue => ({
  shot_id: "shot_002",
  type,
  severity,
  status: severity === "high" ? "fail" : "warning",
  value: 0.4,
  limit: 0.1,
  ...more,
});

describe("colour-check", () => {
  beforeAll(() => void vi.stubEnv("LC_ALL", "fr_FR.UTF-8"));
  afterAll(() => void vi.unstubAllEnvs());

  it("never accepts a film on figures alone, and one serious fault is enough to refuse it", () => {
    expect(checkVerdict([], undefined)).toEqual({ status: "to_look_at", next_action: "look" });
    expect(checkVerdict([], eyeOf(["ok"])).status).toBe("accepted");
    expect(checkVerdict([issue("banding", "medium")], eyeOf(["ok"])).status).toBe("accepted");
    // Nobody's « ok » goes over a fault that was measured, nor figures over what someone saw.
    expect(checkVerdict([issue("exposure", "high")], eyeOf(["ok"])).status).toBe("needs_revision");
    expect(checkVerdict([], eyeOf(["2: ciel trop vert"])).status).toBe("needs_revision");
  });

  it("reads what someone saw, shot by shot or on the whole", () => {
    expect(eyeOf(undefined)).toBeUndefined();
    expect(eyeOf(["12: peau orange", "trop froid"])).toEqual({
      verdict: "to_change",
      notes: [
        { shot_id: "shot_012", text: "peau orange" },
        { shot_id: null, text: "trop froid" },
      ],
    });
  });

  it("answers a fault of the file with a new file, a fault of the picture with its settings", () => {
    expect(advice(issue("detail", "high"))).toMatch(/réécrire le film/);
    expect(advice(issue("exposure", "high", { correction: { exposure: 1.5 } }))).toBe(
      "exposition +1,5 diaph.",
    );
    expect(advice(issue("consistency", "high", { correction: { exposure: 0 } }))).toMatch(/refaire/);
  });

  it("shows each fault on its shot, what was redone, and gives no mark", () => {
    const shot = (n: number) =>
      ({ shot_id: `shot_00${n}`, from: n, to: n + 1, quality_report: {} }) as unknown as CheckedShot;
    const page = checkPage(
      "film.mp4",
      [shot(1), shot(2)],
      [issue("highlight_clipping", "high"), issue("range", "high", { shot_id: null })],
      [{ shot_id: "shot_001", because: ["exposure"], corrections: { exposure: 1 } as Corrections }],
      eyeOf(["1: ciel trop vert"]),
    );
    const [, file, first, second] = page.split("<section>");
    expect(file).toContain("plage complète");
    expect(first).toContain("repris : exposition");
    expect(first).toContain("ciel trop vert");
    expect(second).toContain("blancs brûlés par l'étalonnage : 40 %");
    expect(page).not.toMatch(/\/ ?100/);
  });
});
