/**
 * Size of a picture held in a file as text, read from its headers without unpacking it. The
 * decoder must find the same one: whatever an ordinary file does not hold there is refused,
 * rather than read in a way that could be another than its own.
 */
import { tr } from "@cutkiller/core";

type Size = readonly [w: number, h: number];

function pngSize(b: Buffer): Size | undefined {
  if (b.toString("latin1", 0, 8) !== "\x89PNG\r\n\x1a\n") return;
  if (b.readUInt32BE(8) !== 13 || b.toString("latin1", 12, 16) !== "IHDR") return;
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

/** Baseline, extended and progressive. */
const isJpegSize = (marker: number) => marker >= 0xc0 && marker <= 0xc2;
/** Tables (DHT, DQT, DRI), APP0 to APP15, comment. */
const isJpegHeader = (marker: number) =>
  [0xc4, 0xdb, 0xdd, 0xfe].includes(marker) || (marker >= 0xe0 && marker <= 0xef);

function jpegSize(b: Buffer): Size | undefined {
  if (b.readUInt16BE(0) !== 0xffd8) return;
  let size: Size | undefined;
  for (let at = 2; ; ) {
    if (b.readUInt8(at) !== 0xff) return;
    while (b.readUInt8(at) === 0xff) at++;
    const marker = b.readUInt8(at++);
    const length = b.readUInt16BE(at);
    if (length < 2 || at + length > b.length) return;
    // The picture itself: a single size came before it.
    if (marker === 0xda) return size;
    if (isJpegSize(marker) && !size && length >= 8) size = [b.readUInt16BE(at + 5), b.readUInt16BE(at + 3)];
    else if (!isJpegHeader(marker)) return;
    at += length;
  }
}

function webpSize(b: Buffer): Size | undefined {
  if (b.toString("latin1", 0, 4) !== "RIFF" || b.toString("latin1", 8, 12) !== "WEBP") return;
  // An extended file says its size, and the picture in it says it again.
  let whole: Size | undefined;
  let picture: Size | undefined;
  for (let at = 12; at < b.length; ) {
    const kind = b.toString("latin1", at, at + 4);
    const length = b.readUInt32LE(at + 4);
    const from = at + 8;
    if (from + length > b.length) return;
    if (kind === "VP8X" && at === 12 && length === 10) {
      const animated = (b.readUInt8(from) & 2) !== 0;
      if (animated) return;
      whole = [b.readUIntLE(from + 4, 3) + 1, b.readUIntLE(from + 7, 3) + 1];
    } else if (kind === "VP8 " && !picture && length >= 10) {
      if (b.readUIntBE(from + 3, 3) !== 0x9d012a) return;
      picture = [b.readUInt16LE(from + 6) & 0x3fff, b.readUInt16LE(from + 8) & 0x3fff];
    } else if (kind === "VP8L" && !picture && length >= 5) {
      if (b.readUInt8(from) !== 0x2f) return;
      const bits = b.readUInt32LE(from + 1);
      picture = [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
    } else if (!["ALPH", "ICCP", "EXIF", "XMP "].includes(kind)) return;
    at = from + length + (length % 2);
  }
  if (whole && (whole[0] !== picture?.[0] || whole[1] !== picture[1])) return;
  return picture;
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
