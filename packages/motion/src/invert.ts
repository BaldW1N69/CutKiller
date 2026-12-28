/**
 * Grey negative of a whole BGRA frame, in place: BT.709 luma, then 255 − v.
 * Alpha is left as it is. `bars`: bytes left alone at each end, the black bars of the picture.
 */
export function applyInvert(frame: Buffer, bars = 0): void {
  for (let i = bars; i < frame.length - bars; i += 4) {
    const luma =
      0.0722 * (frame[i] as number) + 0.7152 * (frame[i + 1] as number) + 0.2126 * (frame[i + 2] as number);
    frame.fill(255 - Math.round(luma), i, i + 3);
  }
}
