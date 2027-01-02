import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const root = resolve(import.meta.dirname, "../../..");
const text = readFileSync(resolve(root, "MEMOIRE.md"), "utf8");

/** Read in full at the start of every session: it had grown to 84 KB, 16 KB of it in five days. */
it("the memory stays one page: details go to docs/memoire/", () => {
  expect(statSync(resolve(root, "MEMOIRE.md")).size).toBeLessThanOrEqual(20_000);
});

it("the memory sends to pages that exist, and to every page of docs/memoire/", () => {
  const pages = [...text.matchAll(/`((?:docs\/|[A-Z_]+(?:\.fr)?\.md)[^`\s<]*)`/g)].map((m) => m[1] as string);
  expect(pages.length).toBeGreaterThan(10);
  for (const page of pages) expect(existsSync(resolve(root, page)), page).toBe(true);
  for (const file of readdirSync(resolve(root, "docs/memoire")))
    expect(pages).toContain(`docs/memoire/${file}`);
});
