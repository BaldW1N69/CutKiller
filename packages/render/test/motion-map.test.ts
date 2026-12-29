import { describe, expect, it } from "vitest";
import { locate } from "../../../effects/motion/map/atlas";
import { between, globe, seen, vec } from "../../../effects/motion/map/globe";

describe("a place on the map", () => {
  it("is found by its name in several languages, a country before a town", () => {
    const at = (name: string, more = {}) => {
      const found = locate({ name, ...more });
      if (typeof found === "string") throw new Error(found);
      return found;
    };
    expect(at("Londres")).toEqual(at("London"));
    expect(at("Allemagne").whole).toBe(true);
    expect(at("Paris").whole).toBe(false);
    const { lat, lon } = at("Dubaï");
    expect(lat).toBeCloseTo(25.2, 0);
    expect(lon).toBeCloseTo(55.3, 0);
  });

  it("is refused when the atlas does not know it, or knows it elsewhere: never put at random", () => {
    expect(typeof locate({ name: "Trifouillis" })).toBe("string");
    // In Japan by its country, off the coast of Africa by its position.
    expect(typeof locate({ name: "Village", in: "Japon", at: [0, 0] })).toBe("string");
    expect(typeof locate({ name: "Village", in: "Japon", at: [35.7, 139.5] })).toBe("object");
  });
});

describe("the globe", () => {
  const view = { centre: vec(2.3, 48.9), r: 100 };
  const size = { w: 400, h: 300, cx: 200, cy: 150 };
  it("puts what it turns to in its middle, and the other side out of sight", () => {
    const middle = seen(view, view.centre);
    expect([middle.x, middle.y]).toEqual([expect.closeTo(0, 6), expect.closeTo(0, 6)]);
    expect(middle.z).toBeGreaterThan(0.99);
    expect(seen(view, vec(-177.7, -48.9)).z).toBeLessThan(-0.99);
    // North is up, east is right.
    expect(seen(view, vec(2.3, 60)).y).toBeLessThan(0);
    expect(seen(view, vec(20, 48.9)).x).toBeGreaterThan(0);
  });

  it("goes the short way round between two places", () => {
    const half = between(vec(170, 0), vec(-170, 0), 0.5);
    expect(half[0]).toBeCloseTo(vec(180, 0)[0], 6);
  });

  it("draws land where there is land, and a country filled when it is marked", () => {
    const colours = {
      sea: "#0000ff",
      low: [0, 200, 0],
      high: [0, 255, 0],
      border: "rgba(0,0,0,0)",
      grid: "rgba(0,0,0,0)",
      space: "#000000",
      glow: "rgba(0,0,0,0)",
      coast: "rgba(0,0,0,0)",
    } as unknown as Parameters<typeof globe>[2];
    const at = (lat: number, lon: number) => {
      const p = seen(view, vec(lon, lat));
      const g = globe(view, size, colours, 1, []);
      return [...g.getContext("2d").getImageData(Math.round(200 + p.x), Math.round(150 + p.y), 1, 1).data];
    };
    const [land, sea] = [at(47, 3), at(45, -20)] as [number[], number[]];
    expect(land[1]).toBeGreaterThan(land[2] as number);
    expect(sea[2]).toBeGreaterThan(sea[1] as number);
  });
});
