import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The files of the tests go in one folder, gone with them: left behind, they filled a disk (11 GB). */
export default async function () {
  const dir = await mkdtemp(join(tmpdir(), "ck-tests-"));
  for (const name of ["TMPDIR", "TMP", "TEMP"]) process.env[name] = dir;
  // On Windows a program that is closing may still hold a file.
  return () => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
