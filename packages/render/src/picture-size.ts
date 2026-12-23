/** Size of a picture held in a file as text, read from its header without unpacking it. */
import { tr } from "@cutkiller/core";

type Size = readonly [w: number, h: number];

function pngSize(b: Buffer): Size | undefined {
  if (b.toString("latin1", 0, 8) !== "\x89PNG\r\n\x1a\n" || b.toString("latin1", 12, 16) !== "IHDR") return;
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

function jpegSize(b: Buffer): Size | undefined {
  if (b.readUInt16BE(0) !== 0xffd8) return;
  // From one segment to the next, up to the one that starts a picture.
  for (let at = 2; b[at] === 0xff; ) {
    const marker = b[at + 1] as number;
    if (marker === 0xff) {
      at++;
      continue;
    }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return [b.readUInt16BE(at + 7), b.readUInt16BE(at + 5)];
    if (marker === 0xda || marker === 0xd9) return;
    at += 2 + b.readUInt16BE(at + 2);
  }
}

function webpSize(b: Buffer): Size | undefined {
  if (b.toString("latin1", 0, 4) !== "RIFF" || b.toString("latin1", 8, 12) !== "WEBP") return;
  // The frame says its size, and the header of an extended file another one.
  let size: Size | undefined;
  for (let at = 12; at + 8 <= b.length; ) {
    const kind = b.toString("latin1", at, at + 4);
    const from = at + 8;
    let own: Size | undefined;
    if (kind === "VP8 ") own = [b.readUInt16LE(from + 6) & 0x3fff, b.readUInt16LE(from + 8) & 0x3fff];
    if (kind === "VP8L") {
      const bits = b.readUInt32LE(from + 1);
      own = [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
    }
    if (kind === "VP8X") own = [b.readUIntLE(from + 4, 3) + 1, b.readUIntLE(from + 7, 3) + 1];
    if (own) size = [Math.max(size?.[0] ?? 0, own[0]), Math.max(size?.[1] ?? 0, own[1])];
    const length = b.readUInt32LE(at + 4);
    at = from + length + (length % 2);
  }
  return size;
}

/** Pixels of a `data:` picture. Throws when it is not a PNG, JPEG or WebP that says its size. */
export function pixelsOf(url: string): number {
  const text = /^data:image\/(?:png|jpe?g|webp);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(url)?.[1];
  let size: Size | undefined;
  try {
    const bytes = Buffer.from(text ?? "", "base64");
    size = pngSize(bytes) ?? jpegSize(bytes) ?? webpSize(bytes);
  } catch {
    // Cut before its size.
  }
  if (!size || size[0] === 0 || size[1] === 0)
    throw new Error(
      tr(
        "it holds a picture that is not a readable PNG, JPEG or WebP",
        "elle contient une image qui n'est pas un PNG, JPEG ou WebP lisible",
      ),
    );
  return size[0] * size[1];
}
