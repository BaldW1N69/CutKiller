/**
 * Grey negative of a whole BGRA frame, in place: BT.709 luma, then 255 − v.
 * Alpha is left as it is.
 */
export function applyInvert(frame: Buffer): void {
  for (let i = 0; i < frame.length; i += 4) {
    const luma =
      0.0722 * (frame[i] as number) + 0.7152 * (frame[i + 1] as number) + 0.2126 * (frame[i + 2] as number);
    frame.fill(255 - Math.round(luma), i, i + 3);
  }
}
