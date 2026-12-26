import { writeFile } from "node:fs/promises";
import { createCanvas, loadImage } from "canvas";

/** Pictures side by side, each with its caption. */
export async function contactSheet(
  pictures: { picture: Buffer; label: string }[],
  out: string,
): Promise<string> {
  const [w, h, line, across] = [320, 220, 26, 4];
  const canvas = createCanvas(w * across, (h + line) * Math.ceil(pictures.length / across));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#20252B";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.font = "15px sans-serif";
  for (const [i, { picture, label }] of pictures.entries()) {
    const [x, y] = [w * (i % across), (h + line) * Math.floor(i / across)];
    const image = await loadImage(picture).catch(() => undefined);
    if (image) {
      const k = Math.min(w / image.width, h / image.height);
      ctx.drawImage(image, x + (w - image.width * k) / 2, y, image.width * k, image.height * k);
    }
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText(label, x + 8, y + h + 18, w - 16);
  }
  await writeFile(out, canvas.toBuffer("image/jpeg", { quality: 0.85 }));
  return out;
}

/** Width / height of a picture. */
export async function pictureShape(path: string): Promise<number> {
  const { width, height } = await loadImage(path);
  return width / height;
}
