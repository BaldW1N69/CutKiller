import { createCanvas } from "canvas";
import { expect, it } from "vitest";
import { paintSurround } from "../src/surround";

it("fills the whole frame with the picture, out of focus and darker", () => {
  const [W, H] = [216, 384];
  // Half white, half red, with a hard edge in the middle.
  const picture = createCanvas(216, 226);
  const p = picture.getContext("2d");
  p.fillStyle = "#fff";
  p.fillRect(0, 0, 216, 226);
  p.fillStyle = "#f00";
  p.fillRect(108, 0, 108, 226);
  const frame = createCanvas(W, H);
  const ctx = frame.getContext("2d");
  paintSurround(ctx, picture, { x: 0, y: 0, w: 216, h: 226 }, W, H);
  const { data } = ctx.getImageData(0, 0, W, H);
  const at = (x: number, y: number) => [...data.slice((y * W + x) * 4, (y * W + x) * 4 + 4)];
  for (let i = 3; i < data.length; i += 4) expect(data[i]).toBe(255);
  const [left, middle, right] = [at(2, 200), at(108, 200), at(213, 200)];
  // White text stays readable on the brightest of it.
  expect(left[1]).toBeGreaterThan(80);
  let brightest = 0;
  for (let i = 0; i < data.length; i += 4) brightest = Math.max(brightest, data[i] as number);
  expect(brightest).toBeLessThan(115);
  expect(right[1]).toBeLessThan(20);
  // The edge has become a slope.
  expect(middle[1]).toBeGreaterThan((right[1] as number) + 15);
  expect(middle[1]).toBeLessThan((left[1] as number) - 15);
});
