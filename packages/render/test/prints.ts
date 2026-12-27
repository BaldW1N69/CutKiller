import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Edl } from "@cutkiller/core";
import { PresetRegistry } from "@cutkiller/style";
import { gradeFiles } from "../src/shot";
import { renderVideo } from "../src/video";

/** What each frame of a part of an edit is, before the encoder. */
export async function prints(edl: Edl, baseDir: string, from: number, to: number): Promise<string[]> {
  const registry = await PresetRegistry.load();
  const work = await mkdtemp(join(tmpdir(), "ck-prints-"));
  const out: string[] = [];
  const onFrame = (_: number, frame: Buffer) => out.push(createHash("sha1").update(frame).digest("hex"));
  const looks = await gradeFiles(edl, registry, work);
  const part = { from, to, onFrame };
  await renderVideo(edl, baseDir, undefined, join(work, "p.mp4"), registry, undefined, looks, part);
  await rm(work, { recursive: true, force: true });
  return out;
}
