import { createHash } from "node:crypto";
import { open, stat } from "node:fs/promises";

const SAMPLE = 4 * 1024 * 1024;

/** A file up to this size is read whole by `contentKey`; past it, a change in the middle goes unseen. */
export const CONTENT_KEY_WHOLE = 2 * SAMPLE;

/** Fast content key: size + SHA-256 of the first and last 4 MB. */
export async function contentKey(path: string): Promise<string> {
  const { size } = await stat(path);
  const handle = await open(path, "r");
  try {
    const hash = createHash("sha256").update(String(size));
    const chunk = Math.min(size, SAMPLE);
    const buf = Buffer.alloc(chunk);
    await handle.read(buf, 0, chunk, 0);
    hash.update(buf);
    await handle.read(buf, 0, chunk, Math.max(0, size - chunk));
    hash.update(buf);
    return hash.digest("hex").slice(0, 24);
  } finally {
    await handle.close();
  }
}
